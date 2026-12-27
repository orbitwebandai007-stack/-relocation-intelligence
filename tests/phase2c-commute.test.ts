import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COMMUTE_MODEL_VERSION,
  DEFAULT_COMMUTE_ASSUMPTIONS,
  DEFAULT_WORKING_WEEKS_PER_MONTH,
  calculateCommuteCosts,
  computeLegacyTransportMonthly,
  normalizeCommuteAssumptions,
  normalizeOfficeDays,
  resolveOfficeAttendance,
} from '../src/services/commuteCalculator.ts';
import {
  buildBlueprintPdfPayload,
  computeRelocationFinancials,
  resolveCommuteMetrics,
} from '../src/services/financialEngine.ts';
import { applyStateUpdateWithInvalidation } from '../src/services/stateLifecycle.ts';
import {
  SAVED_PLANS_STORAGE_KEY,
  deriveDetailedPlanMetrics,
  loadWorkspacePlans,
} from '../src/services/workspaceStorage.ts';
import {
  CITIES,
  createFreshJourney,
  estimateExpenses,
} from '../src/data/relocationData.ts';
import { RouteInfo } from '../src/services/routingService.ts';
import { AppliedScenario, RelocationState } from '../src/types.ts';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
}

function makeModernCompletedState(
  overrides: Partial<RelocationState> = {}
): RelocationState {
  const area = CITIES.blr.areas[0];
  const wp = {
    name: CITIES.blr.hubs[0][0],
    lat: CITIES.blr.hubs[0][1],
    lng: CITIES.blr.hubs[0][2],
  };
  return createFreshJourney({
    from: 'Pune',
    city: 'blr',
    wp,
    preferredNeighbourhoodId: 0,
    annualLpa: 24,
    sal: 145000,
    salaryInputMode: 'manual_take_home',
    manualMonthlyTakeHome: 145000,
    currentSal: 110000,
    currentExpenses: 48000,
    com: 10000,
    prop: 'b1',
    acc: 'alone',
    tr: 'car',
    food: 'mix',
    life: 'mod',
    maxc: 45,
    officeDaysPerWeek: 3,
    commuteModelVersion: COMMUTE_MODEL_VERSION,
    commuteAssumptions: { ...DEFAULT_COMMUTE_ASSUMPTIONS },
    isCompleted: true,
    st: 9,
    lastAssessmentStep: 9,
    ...overrides,
  });
}

function makeValidRoute(
  state: RelocationState,
  distanceKm: number,
  baselineMin: number
): RouteInfo {
  const area = CITIES[state.city].areas[state.preferredNeighbourhoodId ?? 0];
  const wp = state.wp!;
  return {
    distanceMeters: Math.round(distanceKm * 1000),
    distanceKm,
    roadKm: distanceKm,
    straightLineKm: +(distanceKm / 1.38).toFixed(1),
    durationSeconds: Math.round(baselineMin * 60),
    baselineDurationMin: baselineMin,
    estimatedPeakDurationMin: Math.round(baselineMin * 1.55),
    durationMinutes: Math.round(baselineMin * 1.55),
    geometry: {
      type: 'LineString',
      coordinates: [
        [area[2], area[1]],
        [wp.lng, wp.lat],
      ],
    },
    isFallback: false,
    dataSource: 'OSRM Driving Route',
    trafficNote: 'Modeled peak-hour estimate, not live traffic.',
    confidence: 'high',
  };
}

function makeSampleApplied(state: RelocationState): AppliedScenario {
  return {
    officeDays: 2,
    baselineOfficeDays: state.officeDaysPerWeek ?? 3,
    housingMode: 'alternative',
    housingLabel: 'Shared 2 BHK Flat',
    annualRentIncreasePct: 5,
    investmentReturnRate: 0,
    adjustedRent: 16000,
    adjustedCommute: 3200,
    adjustedCommuteFixed: 1500,
    adjustedCommuteVariable: 1700,
    adjustedCommuteTrips: 17.32,
    adjustedCommuteDistanceKm: 173.2,
    adjustedUtilities: 1200,
    adjustedMonthlyExpenses: 36000,
    adjustedMonthlySavings: 99000,
    adjustedSavingsRate: 68.3,
    adjustedDay1Cash: 90000,
    adjustedNonRecoverableCost: 25000,
    adjustedDeposit: 65000,
    wealth1Yr: 1188000,
    wealth3Yr: 3564000,
    monthlyDelta: 8000,
    appliedAt: '2026-12-27T00:00:00.000Z',
  };
}

test('1. Zero office attendance (fully remote): 0 trips, 0 km, ₹0 variable, fixed preserved, duration N/A', () => {
  const res = calculateCommuteCosts({
    oneWayRoadKm: 12,
    oneWayDurationMin: 38,
    baselineDurationMin: 24,
    transportMode: 'car',
    officeDaysPerWeek: 0,
  });

  assert.equal(res.isFullyRemote, true);
  assert.equal(res.monthlyOfficeDays, 0);
  assert.equal(res.monthlyCommuteTrips, 0);
  assert.equal(res.monthlyCommuteDistanceKm, 0);
  assert.equal(res.variableMonthlyCost, 0);
  assert.equal(res.fixedMonthlyCost, DEFAULT_COMMUTE_ASSUMPTIONS.carFixedOwnershipMonthly);
  assert.equal(res.totalMonthlyCost, DEFAULT_COMMUTE_ASSUMPTIONS.carFixedOwnershipMonthly);
  assert.equal(res.durationApplicable, false);
  assert.equal(res.oneWayDurationMin, null);
  assert.equal(res.baselineDurationMin, null);
});

test('2. Attendance 1, 3, and 5 days/week scales variable linearly while keeping fixed constant', () => {
  const d1 = calculateCommuteCosts({ oneWayRoadKm: 10, transportMode: 'car', officeDaysPerWeek: 1 });
  const d3 = calculateCommuteCosts({ oneWayRoadKm: 10, transportMode: 'car', officeDaysPerWeek: 3 });
  const d5 = calculateCommuteCosts({ oneWayRoadKm: 10, transportMode: 'car', officeDaysPerWeek: 5 });

  assert.equal(d1.fixedMonthlyCost, d3.fixedMonthlyCost);
  assert.equal(d3.fixedMonthlyCost, d5.fixedMonthlyCost);
  assert.ok(d1.variableMonthlyCost < d3.variableMonthlyCost);
  assert.ok(d3.variableMonthlyCost < d5.variableMonthlyCost);
  assert.ok(Math.abs(d5.variableMonthlyCost - d1.variableMonthlyCost * 5) <= 5);
});

test('3. Custom attendance (6 and 7 days/week) calculates accurate trips and distance', () => {
  const d6 = calculateCommuteCosts({ oneWayRoadKm: 8, transportMode: 'cab', officeDaysPerWeek: 6 });
  const d7 = calculateCommuteCosts({ oneWayRoadKm: 8, transportMode: 'cab', officeDaysPerWeek: 7 });

  assert.equal(d6.officeDaysPerWeek, 6);
  assert.equal(d7.officeDaysPerWeek, 7);
  assert.equal(d6.monthlyOfficeDays, +(6 * DEFAULT_WORKING_WEEKS_PER_MONTH).toFixed(2));
  assert.equal(d7.monthlyOfficeDays, +(7 * DEFAULT_WORKING_WEEKS_PER_MONTH).toFixed(2));
  assert.ok(d7.variableMonthlyCost > d6.variableMonthlyCost);
});

test('4. Round-trip distance equals oneWayRoadKm × monthlyCommuteTrips', () => {
  const res = calculateCommuteCosts({
    oneWayRoadKm: 11.5,
    transportMode: 'two',
    officeDaysPerWeek: 4,
    workingWeeksPerMonth: 4.33,
  });
  const expectedTrips = +(4 * 4.33 * 2).toFixed(2);
  const expectedDist = +(11.5 * expectedTrips).toFixed(1);
  assert.equal(res.monthlyCommuteTrips, expectedTrips);
  assert.equal(res.monthlyCommuteDistanceKm, expectedDist);
});

test('5. Monthly commute trips equals officeDays × workingWeeksPerMonth × 2', () => {
  const res = calculateCommuteCosts({
    oneWayRoadKm: 7,
    transportMode: 'pub',
    officeDaysPerWeek: 3,
    workingWeeksPerMonth: 4,
  });
  assert.equal(res.monthlyOfficeDays, 12);
  assert.equal(res.monthlyCommuteTrips, 24);
});

test('6. Public transit per-trip fare vs monthly pass avoids double-counting', () => {
  const perTrip = calculateCommuteCosts({
    oneWayRoadKm: 10,
    transportMode: 'pub',
    officeDaysPerWeek: 3,
    assumptions: { publicMonthlyPassCost: 0 },
  });
  assert.equal(perTrip.fixedMonthlyCost, 0);
  assert.ok(perTrip.variableMonthlyCost > 0);

  const withPass = calculateCommuteCosts({
    oneWayRoadKm: 10,
    transportMode: 'pub',
    officeDaysPerWeek: 5,
    assumptions: { publicMonthlyPassCost: 1500 },
  });
  assert.equal(withPass.fixedMonthlyCost, 1500);
  assert.equal(withPass.variableMonthlyCost, 0);
  assert.equal(withPass.totalMonthlyCost, 1500);
});

test('7. Two-wheeler separates fuel + maintenance (variable) from parking + ownership (fixed, excl. EMI)', () => {
  const res = calculateCommuteCosts({
    oneWayRoadKm: 10,
    transportMode: 'two',
    officeDaysPerWeek: 5,
    assumptions: {
      twoWheelerFuelPricePerLitre: 100,
      twoWheelerMileageKmPerLitre: 50,
      twoWheelerMaintenancePerKm: 1.5,
      twoWheelerMonthlyParking: 300,
      twoWheelerFixedOwnershipMonthly: 400,
    },
  });
  assert.equal(res.fixedMonthlyCost, 700);
  const expectedFuel = Math.round(res.monthlyCommuteDistanceKm * 2);
  const expectedMaint = Math.round(res.monthlyCommuteDistanceKm * 1.5);
  assert.equal(res.variableMonthlyCost, expectedFuel + expectedMaint);
  assert.ok(res.disclosureNotes.some((n) => n.toLowerCase().includes('emi')));
});

test('8. Personal car accounts for fuel, maintenance, office-day parking/tolls, and fixed ownership excl. EMI', () => {
  const res = calculateCommuteCosts({
    oneWayRoadKm: 10,
    transportMode: 'car',
    officeDaysPerWeek: 5,
    assumptions: {
      carFuelPricePerLitre: 100,
      carMileageKmPerLitre: 10,
      carMaintenancePerKm: 3,
      carParkingAndTollsPerDay: 100,
      carFixedOwnershipMonthly: 2000,
    },
  });
  assert.equal(res.fixedMonthlyCost, 2000);
  const expectedFuel = Math.round(res.monthlyCommuteDistanceKm * 10);
  const expectedMaint = Math.round(res.monthlyCommuteDistanceKm * 3);
  const expectedParking = Math.round(res.monthlyOfficeDays * 100);
  assert.equal(res.variableMonthlyCost, expectedFuel + expectedMaint + expectedParking);
  assert.ok(res.disclosureNotes.some((n) => n.toLowerCase().includes('emi')));
});

test('9. Cab / ride-hailing computes base + per-km and discloses surge is not modeled', () => {
  const res = calculateCommuteCosts({
    oneWayRoadKm: 6,
    transportMode: 'cab',
    officeDaysPerWeek: 3,
    assumptions: { cabBaseFarePerTrip: 50, cabFarePerKm: 20 },
  });
  const perTrip = 50 + 6 * 20;
  assert.equal(res.fixedMonthlyCost, 0);
  assert.equal(res.variableMonthlyCost, Math.round(res.monthlyCommuteTrips * perTrip));
  assert.ok(res.disclosureNotes.some((n) => n.toLowerCase().includes('surge')));
});

test('10. Mixed / combo mode uses explicit public/cab split percentage', () => {
  const res = calculateCommuteCosts({
    oneWayRoadKm: 10,
    transportMode: 'combo',
    officeDaysPerWeek: 3,
    assumptions: { comboPublicSharePct: 50, publicMonthlyPassCost: 0 },
  });
  const pubOnly = calculateCommuteCosts({
    oneWayRoadKm: 10,
    transportMode: 'pub',
    officeDaysPerWeek: 3,
    assumptions: { publicMonthlyPassCost: 0 },
  });
  const cabOnly = calculateCommuteCosts({
    oneWayRoadKm: 10,
    transportMode: 'cab',
    officeDaysPerWeek: 3,
  });
  const expectedMid = Math.round(pubOnly.variableMonthlyCost * 0.5 + cabOnly.variableMonthlyCost * 0.5);
  assert.ok(Math.abs(res.variableMonthlyCost - expectedMid) <= 2);
});

test('11. Fixed expenses never scale with office attendance across modes', () => {
  const remoteCar = calculateCommuteCosts({ oneWayRoadKm: 15, transportMode: 'car', officeDaysPerWeek: 0 });
  const dailyCar = calculateCommuteCosts({ oneWayRoadKm: 15, transportMode: 'car', officeDaysPerWeek: 5 });
  assert.equal(remoteCar.fixedMonthlyCost, dailyCar.fixedMonthlyCost);

  const remotePass = calculateCommuteCosts({
    oneWayRoadKm: 15,
    transportMode: 'pub',
    officeDaysPerWeek: 0,
    assumptions: { publicMonthlyPassCost: 1800 },
  });
  const dailyPass = calculateCommuteCosts({
    oneWayRoadKm: 15,
    transportMode: 'pub',
    officeDaysPerWeek: 5,
    assumptions: { publicMonthlyPassCost: 1800 },
  });
  assert.equal(remotePass.fixedMonthlyCost, 1800);
  assert.equal(dailyPass.fixedMonthlyCost, 1800);
});

test('12. Zero-distance journeys produce ₹0 variable commute cost and preserve fixed costs', () => {
  const res = calculateCommuteCosts({
    oneWayRoadKm: 0,
    transportMode: 'cab',
    officeDaysPerWeek: 5,
  });
  assert.equal(res.monthlyCommuteDistanceKm, 0);
  assert.equal(res.variableMonthlyCost, 0);
  assert.equal(res.totalMonthlyCost, 0);

  const carZero = calculateCommuteCosts({
    oneWayRoadKm: 0,
    transportMode: 'car',
    officeDaysPerWeek: 5,
    assumptions: { carFixedOwnershipMonthly: 1500, carParkingAndTollsPerDay: 60 },
  });
  assert.equal(carZero.fixedMonthlyCost, 1500);
  assert.equal(carZero.monthlyCommuteDistanceKm, 0);
});

test('13. Invalid and negative inputs are safely normalized/clamped', () => {
  assert.equal(normalizeOfficeDays(-5), 0);
  assert.equal(normalizeOfficeDays(12), 7);
  assert.equal(normalizeOfficeDays(Number.NaN, 3), 3);

  const norm = normalizeCommuteAssumptions({
    workingWeeksPerMonth: -1,
    carMileageKmPerLitre: 0,
    comboPublicSharePct: 180,
    publicMonthlyPassCost: -500,
  });
  assert.equal(norm.workingWeeksPerMonth, 1);
  assert.equal(norm.carMileageKmPerLitre, 3);
  assert.equal(norm.comboPublicSharePct, 100);
  assert.equal(norm.publicMonthlyPassCost, 0);

  const res = calculateCommuteCosts({
    oneWayRoadKm: -10,
    transportMode: 'cab',
    officeDaysPerWeek: 3,
  });
  assert.equal(res.oneWayRoadKm, 0);
  assert.equal(res.variableMonthlyCost, 0);
});

test('14. Valid OSRM live route takes precedence over haversine fallback', () => {
  const state = makeModernCompletedState({ tr: 'cab', officeDaysPerWeek: 3 });
  const area = CITIES.blr.areas[0];
  const osrmRoute = makeValidRoute(state, 22.5, 42);
  const withOsrm = estimateExpenses(state.city, area, state.wp!, false, state, osrmRoute);
  const withoutOsrm = estimateExpenses(state.city, area, state.wp!, false, state, null);

  assert.notEqual(withOsrm.e.trans, withoutOsrm.e.trans);
});

test('15. Persisted route snapshot is restored and used consistently when live routeMap is empty', () => {
  const state = makeModernCompletedState({ tr: 'cab', officeDaysPerWeek: 4 });
  const chosen = computeRelocationFinancials(state, null).chosenArea;
  const withSnapshot: RelocationState = {
    ...state,
    resolvedRoute: {
      areaName: chosen.a[0],
      straightLineKm: 13.9,
      roadKm: 19.2,
      baselineMin: 36,
      peakMin: Math.round(36 * 1.55),
      hasValidRoute: true,
      routeSource: 'OSRM Driving Route (snapshot)',
      routeConfidence: 'high',
    },
  };
  const fin = computeRelocationFinancials(withSnapshot, chosen);
  assert.equal(fin.commute.roadKm, 19.2);
  assert.equal(fin.commute.hasValidRoute, true);
  assert.equal(fin.baseline.commuteEstimate.oneWayRoadKm, 19.2);
});

test('16. Modeled fallback estimate is clearly disclosed when no live or snapshot route exists', () => {
  const state = makeModernCompletedState({ resolvedRoute: null });
  const fin = computeRelocationFinancials(state, null);
  assert.equal(fin.commute.hasValidRoute, false);
  assert.equal(fin.baseline.commuteEstimate.isModeledFallback, true);
  assert.match(fin.baseline.commuteEstimate.routeSource.toLowerCase(), /fallback|modeled/);
});

test('17. Manual trans override takes precedence, is never scaled by attendance, and preserves ₹0', () => {
  const resZero = calculateCommuteCosts({
    oneWayRoadKm: 15,
    transportMode: 'cab',
    officeDaysPerWeek: 5,
    manualMonthlyOverride: 0,
  });
  assert.equal(resZero.isManualOverride, true);
  assert.equal(resZero.manualOverrideAmount, 0);
  assert.equal(resZero.totalMonthlyCost, 0);
  assert.ok(resZero.calculatedMonthlyTotal > 0);

  const s1 = makeModernCompletedState({ ov: { trans: 2500 }, officeDaysPerWeek: 1 });
  const s5 = makeModernCompletedState({ ov: { trans: 2500 }, officeDaysPerWeek: 5 });
  assert.equal(computeRelocationFinancials(s1, null).baseline.expenseBreakdown.trans, 2500);
  assert.equal(computeRelocationFinancials(s5, null).baseline.expenseBreakdown.trans, 2500);
});

test('18. Applied scenario stores commute metadata and reset restores baseline', () => {
  const base = makeModernCompletedState({ officeDaysPerWeek: 3 });
  const applied = makeSampleApplied(base);
  const withApplied: RelocationState = { ...base, appliedScenario: applied };
  const finApplied = computeRelocationFinancials(withApplied, null);
  assert.equal(finApplied.hasAppliedScenario, true);
  assert.equal(finApplied.effective.expenseBreakdown.trans, applied.adjustedCommute);

  const reset: RelocationState = { ...withApplied, appliedScenario: null };
  const finReset = computeRelocationFinancials(reset, null);
  assert.equal(finReset.hasAppliedScenario, false);
  assert.equal(finReset.effective.expenseBreakdown.trans, finReset.baseline.expenseBreakdown.trans);
});

test('19. State lifecycle invalidates applied scenario on attendance/mode/assumption changes, NOT on no-op', () => {
  const base = makeModernCompletedState({ officeDaysPerWeek: 3 });
  const withApplied: RelocationState = { ...base, appliedScenario: makeSampleApplied(base) };

  // No-op update: keep applied scenario & completion
  const noop = applyStateUpdateWithInvalidation(withApplied, { officeDaysPerWeek: 3 });
  assert.ok(noop.appliedScenario !== null);
  assert.equal(noop.isCompleted, true);

  // Change attendance: invalidate applied scenario & completion, keep manual ov.trans
  const withManual: RelocationState = { ...withApplied, ov: { trans: 2200 } };
  const attChanged = applyStateUpdateWithInvalidation(withManual, { officeDaysPerWeek: 5 });
  assert.equal(attChanged.appliedScenario, null);
  assert.equal(attChanged.isCompleted, false);
  assert.equal(attChanged.ov.trans, 2200);

  // Change transport mode: invalidate
  const modeChanged = applyStateUpdateWithInvalidation(withApplied, { tr: 'pub' });
  assert.equal(modeChanged.appliedScenario, null);

  // Change commute assumptions: invalidate
  const assumptionChanged = applyStateUpdateWithInvalidation(withApplied, {
    commuteAssumptions: { ...DEFAULT_COMMUTE_ASSUMPTIONS, carParkingAndTollsPerDay: 120 },
  });
  assert.equal(assumptionChanged.appliedScenario, null);
});

test('20. Legacy saved assessment preserves legacy transport estimate without silent recalculation', () => {
  const wp = {
    name: CITIES.blr.hubs[0][0],
    lat: CITIES.blr.hubs[0][1],
    lng: CITIES.blr.hubs[0][2],
  };
  // Legacy state fixture created before Phase 2B/2C (sal > 0, no commuteModelVersion/officeDaysPerWeek)
  const legacyState = createFreshJourney({
    from: 'Lucknow',
    city: 'blr',
    wp,
    preferredNeighbourhoodId: 0,
    sal: 130000,
    currentSal: 95000,
    currentExpenses: 40000,
    com: 10000,
    tr: 'cab',
    prop: 'b1',
    isCompleted: true,
    st: 9,
  });
  assert.equal(legacyState.commuteModelVersion, undefined);
  const att = resolveOfficeAttendance(legacyState);
  assert.equal(att.isLegacyDefaultAttendance, true);

  const fin = computeRelocationFinancials(legacyState, null);
  const expectedLegacy = computeLegacyTransportMonthly('cab', fin.commute.roadKm);
  assert.equal(fin.baseline.commuteEstimate.isLegacyEstimate, true);
  assert.equal(fin.baseline.expenseBreakdown.trans, expectedLegacy);
});

test('21. Identical transportation figures across financialEngine and workspaceStorage summary/detailed metrics', () => {
  const state = makeModernCompletedState({
    tr: 'car',
    officeDaysPerWeek: 4,
    savedPlanId: 'plan_p2c',
  });
  const storage = createMemoryStorage({
    [SAVED_PLANS_STORAGE_KEY]: JSON.stringify([
      {
        id: 'plan_p2c',
        origin: state.from,
        city: 'Bengaluru',
        area: CITIES.blr.areas[0][0],
        stateSnapshot: state,
        updatedAt: '2026-12-27T00:00:00.000Z',
        createdAt: '2026-12-27T00:00:00.000Z',
      },
    ]),
  });

  const ws = loadWorkspacePlans(state, storage);
  assert.equal(ws.completedPlans.length, 1);
  const summary = ws.completedPlans[0];
  const detailed = deriveDetailedPlanMetrics(summary);
  const directFin = computeRelocationFinancials(state, null);

  assert.equal(detailed.trans, directFin.effective.expenseBreakdown.trans);
  assert.equal(detailed.monthlyCommuteTrips, directFin.effective.commuteEstimate.monthlyCommuteTrips);
  assert.equal(
    detailed.monthlyCommuteDistanceKm,
    directFin.effective.commuteEstimate.monthlyCommuteDistanceKm
  );
  assert.equal(summary.commuteMin, directFin.commute.effectiveMin);
});

test('22. PDF export payload matches financialEngine commute & remote figures exactly', () => {
  const remoteState = makeModernCompletedState({ tr: 'car', officeDaysPerWeek: 0 });
  const fin = computeRelocationFinancials(remoteState, null);
  const payload = buildBlueprintPdfPayload(remoteState, fin, { generatedAt: '27 Dec 2026' });

  assert.equal(payload.commuteDurationApplicable, false);
  assert.equal(payload.monthlyCommuteTrips, 0);
  assert.equal(payload.monthlyCommuteDistanceKm, 0);
  assert.equal(payload.commuteFixedMonthly, DEFAULT_COMMUTE_ASSUMPTIONS.carFixedOwnershipMonthly);
  assert.equal(payload.commuteVariableMonthly, 0);
  assert.equal(payload.expenseBreakdown.trans, fin.effective.expenseBreakdown.trans);
});
