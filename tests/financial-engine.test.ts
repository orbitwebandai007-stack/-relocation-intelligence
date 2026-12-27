import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CITIES,
  calculateMovingCosts,
  calculateNeighbourhoods,
  createFreshJourney,
  estimateExpenses,
  evaluateRelocationVerdict,
  getChosenNeighbourhood,
} from '../src/data/relocationData';
import {
  buildBlueprintPdfPayload,
  buildRouteMapFromSnapshot,
  computeFinancialCore,
  computeRelocationFinancials,
  createResolvedRouteSnapshot,
  formatDisplayPts,
  formatDisplayRate,
  parseUserOverrideInput,
  resolveCommuteMetrics,
  resolveEffectivePropertyType,
  sanitizeExpenseOverrides,
  sanitizeMovingOverrides,
} from '../src/services/financialEngine';
import { applyStateUpdateWithInvalidation } from '../src/services/stateLifecycle';
import {
  SAVED_PLANS_STORAGE_KEY,
  deriveDetailedPlanMetrics,
  loadWorkspacePlans,
} from '../src/services/workspaceStorage';
import { AppliedScenario, RelocationState, ResolvedRouteSnapshot } from '../src/types';
import { RouteInfo } from '../src/services/routingService';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
}

function makeBaseState(overrides: Partial<RelocationState> = {}): RelocationState {
  const blr = CITIES.blr;
  return createFreshJourney({
    city: 'blr',
    from: 'Lucknow',
    originSelected: true,
    destinationSelected: true,
    wp: { name: blr.hubs[0][0], lat: blr.hubs[0][1], lng: blr.hubs[0][2] },
    wpConfirmed: true,
    annualLpa: 24,
    sal: 145000,
    currentSal: 80000,
    currentExpenses: 42000,
    com: 5000,
    prop: 'b1',
    acc: 'alone',
    food: 'mix',
    tr: 'combo',
    life: 'mod',
    maxc: 35,
    sel: [0],
    preferredNeighbourhoodId: 0,
    ov: {},
    isCompleted: true,
    lastAssessmentStep: 9,
    ...overrides,
  });
}

test('1. Core reconciliation formula balances take-home, living, commitments, and savings', () => {
  const core = computeFinancialCore({
    currentTakeHome: 80000,
    currentLiving: 42000,
    commitments: 5000,
    projectedTakeHome: 145000,
    projectedLiving: 58400,
    refundableDeposit: 168000,
    refundableUtilityDeposit: 5000,
    nonRefundableCost: 39000,
  });
  assert.equal(core.currentSavings, 33000);
  assert.equal(core.projectedSavings, 81600);
  assert.equal(core.additionalMonthlySavings, 48600);
  assert.equal(core.totalRecoverableCapital, 173000);
  assert.equal(core.totalUpfrontCash, 212000);
});

test('2. Handles positive, zero, and negative monthly savings deltas accurately', () => {
  const pos = computeFinancialCore({
    currentTakeHome: 60000,
    currentLiving: 30000,
    commitments: 0,
    projectedTakeHome: 90000,
    projectedLiving: 40000,
    refundableDeposit: 100000,
    refundableUtilityDeposit: 5000,
    nonRefundableCost: 25000,
  });
  assert.equal(pos.additionalMonthlySavings, 20000);

  const zero = computeFinancialCore({
    currentTakeHome: 60000,
    currentLiving: 30000,
    commitments: 0,
    projectedTakeHome: 70000,
    projectedLiving: 40000,
    refundableDeposit: 100000,
    refundableUtilityDeposit: 5000,
    nonRefundableCost: 25000,
  });
  assert.equal(zero.additionalMonthlySavings, 0);

  const neg = computeFinancialCore({
    currentTakeHome: 60000,
    currentLiving: 20000,
    commitments: 5000,
    projectedTakeHome: 55000,
    projectedLiving: 40000,
    refundableDeposit: 100000,
    refundableUtilityDeposit: 5000,
    nonRefundableCost: 25000,
  });
  assert.equal(neg.additionalMonthlySavings, -25000);
});

test('3. Annual savings difference equals 12x monthly savings delta', () => {
  const core = computeFinancialCore({
    currentTakeHome: 80000,
    currentLiving: 45000,
    commitments: 10000,
    projectedTakeHome: 130000,
    projectedLiving: 60000,
    refundableDeposit: 120000,
    refundableUtilityDeposit: 5000,
    nonRefundableCost: 40000,
  });
  assert.equal(core.annualSavingsDiff, core.additionalMonthlySavings * 12);
  assert.equal(core.annualSavingsDiff, 35000 * 12);
});

test('4. Zero income yields null savings rates and Unavailable display text', () => {
  const core = computeFinancialCore({
    currentTakeHome: 0,
    currentLiving: 20000,
    commitments: 0,
    projectedTakeHome: 0,
    projectedLiving: 35000,
    refundableDeposit: 100000,
    refundableUtilityDeposit: 5000,
    nonRefundableCost: 20000,
  });
  assert.equal(core.currentSavingsRate, null);
  assert.equal(core.projectedSavingsRate, null);
  assert.equal(core.savingsRateChangePts, null);
  assert.equal(formatDisplayRate(core.projectedSavingsRate), 'Unavailable');
  assert.equal(formatDisplayPts(core.savingsRateChangePts), 'Unavailable');
});

test('5. Negative savings and negative savings rate are preserved without clamping', () => {
  const core = computeFinancialCore({
    currentTakeHome: 50000,
    currentLiving: 60000,
    commitments: 5000,
    projectedTakeHome: 50000,
    projectedLiving: 70000,
    refundableDeposit: 80000,
    refundableUtilityDeposit: 5000,
    nonRefundableCost: 25000,
  });
  assert.equal(core.currentSavings, -15000);
  assert.equal(core.projectedSavings, -25000);
  assert.ok(core.currentSavingsRate !== null && core.currentSavingsRate === -30);
  assert.ok(core.projectedSavingsRate !== null && core.projectedSavingsRate === -50);
  assert.equal(core.savingsRateChangePts, -20);
});

test('6. Savings rate change in pts avoids premature rounding errors', () => {
  // current: 104 / 1000 = 10.4% (rounds to 10%)
  // projected: 106 / 1000 = 10.6% (rounds to 11%) -> rounded diff would be 1 pt, exact diff is 0.2 pts (rounds to 0 pts!)
  const core = computeFinancialCore({
    currentTakeHome: 1000,
    currentLiving: 896,
    commitments: 0,
    projectedTakeHome: 1000,
    projectedLiving: 894,
    refundableDeposit: 0,
    refundableUtilityDeposit: 0,
    nonRefundableCost: 0,
  });
  assert.ok(core.currentSavingsRate !== null && Math.abs(core.currentSavingsRate - 10.4) < 1e-9);
  assert.ok(core.projectedSavingsRate !== null && Math.abs(core.projectedSavingsRate - 10.6) < 1e-9);
  assert.ok(core.savingsRateChangePts !== null && Math.abs(core.savingsRateChangePts - 0.2) < 1e-9);
  assert.equal(formatDisplayPts(core.savingsRateChangePts), '0 pts');
});

test('7. Zero or negative monthly delta produces null recovery periods and never 999 sentinel', () => {
  const state = makeBaseState({
    currentSal: 150000,
    currentExpenses: 30000,
    sal: 90000,
  });
  const scored = calculateNeighbourhoods(state.city, state.wp, state, new Map());
  const chosen = getChosenNeighbourhood(state, scored);
  const moving = calculateMovingCosts(state.from, state.city, chosen.x.e.rent, state.prop, state);
  const verdict = evaluateRelocationVerdict(state.city, chosen, state, moving);

  assert.equal(verdict.economicPaybackMonths, null);
  assert.equal(verdict.liquidityPaybackMonths, null);
  assert.equal(verdict.paybackMonths, null);
  assert.notEqual(verdict.paybackMonths, 999);
});

test('8. Refundable deposits remain strictly separated from non-refundable moving costs', () => {
  const state = makeBaseState({
    depositMonthsOverride: 6,
    brokerageOverride: 1,
    utilityDepositOverride: 5000,
    moversOverride: 20000,
    travelTransitOverride: 8000,
    setupOverride: 15000,
  });
  const moving = calculateMovingCosts(state.from, state.city, 25000, state.prop, state);
  assert.equal(moving.securityDeposit, 150000);
  assert.equal(moving.refundableUtilityDeposit, 5000);
  assert.equal(moving.totalRecoverableCapital, 155000);
  assert.equal(moving.brokerageFee, 25000);
  assert.equal(moving.totalNonRecoverableCost, 68000);
  assert.equal(
    moving.totalRecoverableCapital + moving.totalNonRecoverableCost,
    moving.totalDay1CashRequired
  );
});

test('9. depositMonthsOverride updates both calculateMovingCosts and calculateNeighbourhoods labels', () => {
  const state = makeBaseState({ depositMonthsOverride: 4 });
  const scored = calculateNeighbourhoods(state.city, state.wp, state, new Map());
  const chosen = getChosenNeighbourhood(state, scored);
  const expectedDeposit = Math.round(chosen.x.e.rent * 4);
  assert.equal(chosen.depositRequired, expectedDeposit);
  assert.match(chosen.factors.depositText, /4 mo custom/);

  const moving = calculateMovingCosts(state.from, state.city, chosen.x.e.rent, state.prop, state);
  assert.equal(moving.securityDeposit, expectedDeposit);
  assert.equal(moving.depositMonths, 4);
});

test('10. Rent override (ov.rent) flows into security deposit and brokerage calculation', () => {
  const state = makeBaseState({
    ov: { rent: 40000 },
    depositMonthsOverride: 5,
    brokerageOverride: 1,
  });
  const financials = computeRelocationFinancials(state);
  assert.equal(financials.baseline.expenseBreakdown.rent, 40000);
  assert.equal(financials.baseline.movingCosts.securityDeposit, 200000);
  assert.equal(financials.baseline.movingCosts.brokerageFee, 40000);
});

test('11. Invalid, negative, and non-finite overrides are rejected while 0 overrides remain valid', () => {
  const badMoving = sanitizeMovingOverrides({
    depositMonthsOverride: -2,
    brokerageOverride: Number.NaN,
    moversOverride: Number.POSITIVE_INFINITY,
    setupOverride: 0,
    utilityDepositOverride: -500,
    travelTransitOverride: 0,
  });
  assert.equal(badMoving.depositMonthsOverride, undefined);
  assert.equal(badMoving.brokerageOverride, undefined);
  assert.equal(badMoving.moversOverride, undefined);
  assert.equal(badMoving.utilityDepositOverride, undefined);
  assert.equal(badMoving.setupOverride, 0);
  assert.equal(badMoving.travelTransitOverride, 0);
  assert.equal(badMoving.warnings.length, 4);

  const badExp = sanitizeExpenseOverrides({ rent: -1000, food: 0, trans: Number.NaN });
  assert.equal(badExp.overrides.rent, undefined);
  assert.equal(badExp.overrides.trans, undefined);
  assert.equal(badExp.overrides.food, 0);
  assert.equal(badExp.warnings.length, 2);

  const stateWithBadPersisted = makeBaseState({
    ov: { rent: -99999, food: 0 },
    depositMonthsOverride: -3,
  });
  const moving = calculateMovingCosts(
    stateWithBadPersisted.from,
    stateWithBadPersisted.city,
    25000,
    stateWithBadPersisted.prop,
    stateWithBadPersisted
  );
  assert.equal(moving.depositMonths, CITIES.blr.defaultDepositMonths);
  assert.ok(moving.securityDeposit > 0);
  const est = estimateExpenses(
    stateWithBadPersisted.city,
    CITIES.blr.areas[0],
    stateWithBadPersisted.wp!,
    true,
    stateWithBadPersisted
  );
  assert.ok(est.e.rent > 0);
  assert.equal(est.e.food, 0);

  const uiNeg = parseUserOverrideInput('-500', { label: 'Monthly amount', min: 0 });
  assert.equal(uiNeg.valid, false);
  assert.ok(uiNeg.error && uiNeg.error.toLowerCase().includes('negative'));

  const uiZero = parseUserOverrideInput('0', { label: 'Brokerage', min: 0 });
  assert.equal(uiZero.valid, true);
  assert.equal(uiZero.value, 0);
});

test('12. Commute resolution prefers live valid route -> persisted snapshot -> modeled fallback', () => {
  const state = makeBaseState();
  const areaName = CITIES.blr.areas[0][0];

  const liveRoute: RouteInfo = {
    distanceMeters: 11400,
    distanceKm: 11.4,
    roadKm: 11.4,
    straightLineKm: 8.2,
    durationSeconds: 1440,
    baselineDurationMin: 24,
    estimatedPeakDurationMin: 39,
    durationMinutes: 39,
    geometry: null,
    isFallback: false,
    confidence: 'high',
    dataSource: 'OSRM Live Routing',
    trafficNote: 'Test live route',
  };
  const liveMap = new Map<string, RouteInfo>([[areaName, liveRoute]]);
  const liveScored = calculateNeighbourhoods(state.city, state.wp, state, liveMap);
  const liveChosen = getChosenNeighbourhood(state, liveScored);
  const resolvedLive = resolveCommuteMetrics(liveChosen);
  assert.equal(resolvedLive.hasValidRoute, true);
  assert.equal(resolvedLive.isModeledFallback, false);
  assert.equal(resolvedLive.roadKm, 11.4);
  assert.equal(resolvedLive.peakMin, 39);
  assert.equal(resolvedLive.routeSource, 'OSRM Live Routing');

  const persistedSnap: ResolvedRouteSnapshot = {
    areaName,
    straightLineKm: 8.2,
    roadKm: 12.1,
    baselineMin: 26,
    peakMin: 41,
    hasValidRoute: true,
    routeSource: 'Saved OSRM Snapshot',
    routeConfidence: 'high',
  };
  const fallbackScored = calculateNeighbourhoods(state.city, state.wp, state, new Map());
  const fallbackChosen = getChosenNeighbourhood(state, fallbackScored);
  const resolvedFromSnap = resolveCommuteMetrics(fallbackChosen, persistedSnap);
  assert.equal(resolvedFromSnap.hasValidRoute, true);
  assert.equal(resolvedFromSnap.isModeledFallback, false);
  assert.equal(resolvedFromSnap.roadKm, 12.1);
  assert.equal(resolvedFromSnap.peakMin, 41);

  const resolvedFallback = resolveCommuteMetrics(fallbackChosen, null);
  assert.equal(resolvedFallback.hasValidRoute, false);
  assert.equal(resolvedFallback.isModeledFallback, true);
  assert.ok(resolvedFallback.peakMin > 0);
});

test('13. Persisted route snapshot restores cleanly and clears on upstream location change', () => {
  const state = makeBaseState();
  const areaName = CITIES.blr.areas[0][0];
  const liveRoute: RouteInfo = {
    distanceMeters: 9800,
    distanceKm: 9.8,
    roadKm: 9.8,
    straightLineKm: 7.1,
    durationSeconds: 1260,
    baselineDurationMin: 21,
    estimatedPeakDurationMin: 34,
    durationMinutes: 34,
    geometry: null,
    isFallback: false,
    confidence: 'high',
    dataSource: 'OSRM Test',
    trafficNote: 'Test route snapshot',
  };
  const scored = calculateNeighbourhoods(
    state.city,
    state.wp,
    state,
    new Map([[areaName, liveRoute]])
  );
  const chosen = getChosenNeighbourhood(state, scored);
  const snap = createResolvedRouteSnapshot(chosen);
  assert.ok(snap);
  const restoredMap = buildRouteMapFromSnapshot(snap);
  assert.equal(restoredMap.get(areaName)?.distanceKm, 9.8);

  const withSnap = makeBaseState({ resolvedRoute: snap });
  const afterCityChange = applyStateUpdateWithInvalidation(withSnap, { city: 'pun' });
  assert.equal(afterCityChange.resolvedRoute, null);

  const afterWpChange = applyStateUpdateWithInvalidation(withSnap, {
    wp: { name: 'New Hub', lat: 13.1, lng: 77.7 },
  });
  assert.equal(afterWpChange.resolvedRoute, null);

  const afterNeighChange = applyStateUpdateWithInvalidation(withSnap, {
    sel: [2],
    preferredNeighbourhoodId: 2,
  });
  assert.equal(afterNeighChange.resolvedRoute, null);
});

test('14. Backward compatibility: legacy saved plans without resolvedRoute remain readable', () => {
  const legacyState = makeBaseState({ savedPlanId: 'legacy_1' });
  delete (legacyState as Partial<RelocationState>).resolvedRoute;

  const storage = createMemoryStorage({
    [SAVED_PLANS_STORAGE_KEY]: JSON.stringify([
      {
        id: 'legacy_1',
        origin: 'Lucknow',
        city: 'Bengaluru',
        cityKey: 'blr',
        isCompleted: true,
        stateSnapshot: legacyState,
      },
    ]),
  });

  const ws = loadWorkspacePlans(createFreshJourney(), storage);
  assert.equal(ws.completedPlans.length, 1);
  const plan = ws.completedPlans[0];
  assert.equal(plan.id, 'legacy_1');
  assert.equal(plan.commuteMin !== null && plan.commuteMin > 0, true);
  const detailed = deriveDetailedPlanMetrics(plan);
  assert.ok(detailed.rent > 0);
  assert.equal(detailed.summary.id, 'legacy_1');
});

test('15. Applied scenario vs baseline stay strictly separated', () => {
  const applied: AppliedScenario = {
    officeDays: 2,
    baselineOfficeDays: 3,
    housingMode: 'alternative',
    housingLabel: 'Shared accommodation',
    annualRentIncreasePct: 5,
    investmentReturnRate: 0,
    adjustedRent: 12000,
    adjustedCommute: 2500,
    adjustedUtilities: 1200,
    adjustedMonthlyExpenses: 32000,
    adjustedMonthlySavings: 108000,
    adjustedSavingsRate: 74.48,
    adjustedDay1Cash: 110000,
    adjustedNonRecoverableCost: 35000,
    adjustedDeposit: 72000,
    wealth1Yr: 1296000,
    wealth3Yr: 3800000,
    monthlyDelta: 15000,
    appliedAt: '2026-01-01T00:00:00.000Z',
  };
  const state = makeBaseState({ appliedScenario: applied });
  const effective = computeRelocationFinancials(state);
  const forcedBaseline = computeRelocationFinancials(state, null, { forceBaseline: true });

  assert.equal(effective.hasAppliedScenario, true);
  assert.equal(effective.effective.expenseBreakdown.rent, 12000);
  assert.equal(effective.effectiveProp, resolveEffectivePropertyType(state.prop, applied));
  assert.equal(forcedBaseline.hasAppliedScenario, false);
  assert.notEqual(forcedBaseline.effective.expenseBreakdown.rent, 12000);
  assert.equal(effective.baseline.expenseBreakdown.rent, forcedBaseline.baseline.expenseBreakdown.rent);
});

test('16. Cross-screen derived outputs match identically across engine, summary, and comparison metrics', () => {
  const state = makeBaseState({
    savedPlanId: 'sync_1',
    ov: { rent: 28000 },
    depositMonthsOverride: 6,
    brokerageOverride: 1,
  });
  const engine = computeRelocationFinancials(state);

  const storage = createMemoryStorage({
    [SAVED_PLANS_STORAGE_KEY]: JSON.stringify([
      {
        id: 'sync_1',
        origin: 'Lucknow',
        city: 'Bengaluru',
        cityKey: 'blr',
        isCompleted: true,
        stateSnapshot: state,
      },
    ]),
  });
  const ws = loadWorkspacePlans(createFreshJourney(), storage);
  const summary = ws.completedPlans[0];
  const detailed = deriveDetailedPlanMetrics(summary);

  assert.equal(summary.destSavings, engine.effective.core.projectedSavings);
  assert.equal(summary.savingsDeltaMonthly, engine.effective.core.additionalMonthlySavings);
  assert.equal(summary.savingsRate, engine.effective.core.projectedSavingsRate);
  assert.equal(summary.day1Cash, engine.effective.core.totalUpfrontCash);
  assert.equal(summary.refundableDeposit, engine.effective.core.refundableDeposit);
  assert.equal(summary.nonRecoverableCost, engine.effective.core.nonRefundableCost);
  assert.equal(summary.recoveryMonths, engine.effective.core.economicRecoveryMonths);
  assert.equal(summary.commuteMin, engine.commute.effectiveMin);
  assert.equal(summary.verdictLabel, engine.verdictLabel);
  assert.equal(detailed.currentSavingsRate, engine.effective.core.currentSavingsRate);
  assert.equal(detailed.savingsRateDeltaPts, engine.effective.core.savingsRateChangePts);
  assert.equal(detailed.depositMonths, engine.effective.movingCosts.depositMonths);
});

test('17. PDF payload builder yields identical financial output for live blueprint and saved plan export', () => {
  const state = makeBaseState({
    savedPlanId: 'pdf_1',
    ov: { rent: 26000 },
    depositMonthsOverride: 5,
  });
  const areaName = CITIES.blr.areas[0][0];
  const routeSnap: ResolvedRouteSnapshot = {
    areaName,
    straightLineKm: 7.5,
    roadKm: 10.2,
    baselineMin: 22,
    peakMin: 35,
    hasValidRoute: true,
    routeSource: 'OSRM Snapshot',
    routeConfidence: 'high',
  };
  const stateWithRoute = { ...state, resolvedRoute: routeSnap };
  const liveRouteMap = buildRouteMapFromSnapshot(routeSnap);

  const liveFinancials = computeRelocationFinancials(stateWithRoute, null, {
    routeMap: liveRouteMap,
    fallbackOrigin: stateWithRoute.from,
  });
  const savedFinancials = computeRelocationFinancials(stateWithRoute, null, {
    routeMap: buildRouteMapFromSnapshot(stateWithRoute.resolvedRoute),
    fallbackOrigin: stateWithRoute.from,
  });

  const livePayload = buildBlueprintPdfPayload(stateWithRoute, liveFinancials, {
    generatedAt: '27 Dec 2026',
  });
  const savedPayload = buildBlueprintPdfPayload(stateWithRoute, savedFinancials, {
    generatedAt: '27 Dec 2026',
  });

  assert.deepEqual(
    {
      ...livePayload,
      state: undefined,
    },
    {
      ...savedPayload,
      state: undefined,
    }
  );
});
