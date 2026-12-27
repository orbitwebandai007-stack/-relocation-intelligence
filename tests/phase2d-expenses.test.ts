import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BENCHMARK_VERSION,
  CITY_AC_MONTHLY_MODIFIERS,
  CITY_DEPOSIT_LEGAL_CONTEXT,
  PLANNING_ESTIMATE_SOURCE_LABEL,
  classifyRelocationMove,
  getSymmetricIntercityMoversBase,
  resolveCityAlias,
} from '../src/data/benchmarks';
import {
  DEFAULT_ACCOMMODATION_INCLUSIONS,
  calculateFoodCost,
  calculateInternetCost,
  calculateLivingExpenses,
  calculateSymmetricMovingCosts,
  calculateUtilitiesCost,
} from '../src/services/expenseCalculator';
import {
  CITIES,
  calculateMovingCosts,
  calculateRent,
  createFreshJourney,
  estimateExpenses,
} from '../src/data/relocationData';
import { applyStateUpdateWithInvalidation } from '../src/services/stateLifecycle';
import {
  buildBlueprintPdfPayload,
  computeRelocationFinancials,
} from '../src/services/financialEngine';
import {
  deriveDetailedPlanMetrics,
  loadWorkspacePlans,
} from '../src/services/workspaceStorage';
import { AppliedScenario, PropertyType, RelocationState } from '../src/types';

function makeBaseState(overrides: Partial<RelocationState> = {}): RelocationState {
  return createFreshJourney({
    from: 'Pune',
    city: 'blr',
    originSelected: true,
    destinationSelected: true,
    wp: { name: 'Outer Ring Road · Bellandur', lat: 12.9387, lng: 77.722 },
    wpConfirmed: true,
    annualLpa: 24,
    salaryInputMode: 'manual_take_home',
    manualMonthlyTakeHome: 130000,
    sal: 130000,
    currentSal: 95000,
    currentExpenses: 40000,
    com: 10000,
    officeDaysPerWeek: 3,
    prop: 'b1',
    acc: 'alone',
    food: 'mix',
    tr: 'combo',
    life: 'mod',
    sel: [0],
    preferredNeighbourhoodId: 0,
    isCompleted: true,
    lastAssessmentStep: 9,
    ...overrides,
  });
}

// 1. Housing type calculations
test('housing types compute distinct rent planning estimates across PG, shared, studio, 1 BHK, and 2 BHK', () => {
  const props: PropertyType[] = ['pg3', 'pg2', 'pg1', 'sr', 'pr', 's2', 'studio', 'b1', 'b2'];
  const rents = props.map((p) => calculateRent('blr', 1.0, p));
  assert.ok(rents.every((r) => Number.isFinite(r) && r > 0));
  assert.ok(calculateRent('blr', 1.0, 'pg3') < calculateRent('blr', 1.0, 'pg2'));
  assert.ok(calculateRent('blr', 1.0, 'pg2') < calculateRent('blr', 1.0, 'pg1'));
  assert.ok(calculateRent('blr', 1.0, 'studio') < calculateRent('blr', 1.0, 'b1'));
  assert.ok(calculateRent('blr', 1.0, 'b1') < calculateRent('blr', 1.0, 'b2'));
});

// 2. Individual shared accommodation costs
test('shared 2 BHK uses individual share (50%) rather than full apartment rent', () => {
  const full2Bhk = calculateRent('blr', 1.0, 'b2');
  const shared2Bhk = calculateRent('blr', 1.0, 's2');
  assert.equal(shared2Bhk, Math.round(full2Bhk * 0.5));
});

// 3. Rent override precedence (including ₹0)
test('manual rent override takes precedence including explicit zero', () => {
  const area = CITIES.blr.areas[0];
  const wp = { name: CITIES.blr.hubs[0][0], lat: CITIES.blr.hubs[0][1], lng: CITIES.blr.hubs[0][2] };
  const sCustom = makeBaseState({ ov: { rent: 24500 } });
  const sZero = makeBaseState({ ov: { rent: 0 } });
  assert.equal(estimateExpenses('blr', area, wp, true, sCustom).e.rent, 24500);
  assert.equal(estimateExpenses('blr', area, wp, true, sZero).e.rent, 0);
});

// 4. Deposit calculations using effective rent (including overridden rent)
test('security deposit and brokerage calculate from effective rent including overridden rent', () => {
  const s = makeBaseState({ ov: { rent: 30000 } });
  const fin = computeRelocationFinancials(s);
  assert.equal(fin.baseline.expenseBreakdown.rent, 30000);
  assert.equal(fin.baseline.movingCosts.securityDeposit, 30000 * CITIES.blr.defaultDepositMonths);
  assert.equal(fin.baseline.movingCosts.brokerageFee, 30000 * CITIES.blr.standardBrokerageMonths);
});

// 5. Zero-deposit and zero-brokerage arrangements
test('zero-deposit and zero-brokerage arrangements are fully supported without clamping to 1', () => {
  const s = makeBaseState({ depositMonthsOverride: 0, brokerageOverride: 0 });
  const moving = calculateMovingCosts('Pune', 'blr', 20000, 'b1', s);
  assert.equal(moving.depositMonths, 0);
  assert.equal(moving.securityDeposit, 0);
  assert.equal(moving.brokerageMonths, 0);
  assert.equal(moving.brokerageFee, 0);
  assert.equal(moving.assumptions.brokerageRule, '0 brokerage (direct owner)');
});

// 6. PG accommodation with meals included (+ optional separate food budget)
test('PG with meals included prevents food double-counting and honours optional separate food budget', () => {
  const withoutMeals = calculateFoodCost({
    foodHabit: 'mix',
    lifestyleTier: 'mod',
    mealsIncluded: false,
    inclusionsApplicable: true,
  });
  const withMealsNoExtra = calculateFoodCost({
    foodHabit: 'mix',
    lifestyleTier: 'mod',
    mealsIncluded: true,
    inclusionsApplicable: true,
  });
  const withMealsAndExtra = calculateFoodCost({
    foodHabit: 'mix',
    lifestyleTier: 'mod',
    mealsIncluded: true,
    separateFoodBudget: 2500,
    inclusionsApplicable: true,
  });
  assert.equal(withoutMeals.amount, 9000);
  assert.equal(withMealsNoExtra.amount, 0);
  assert.equal(withMealsNoExtra.includedInRent, true);
  assert.equal(withMealsAndExtra.amount, 2500);
});

// 7. PG accommodation with utilities included (+ optional separate utility budget)
test('PG with utilities included zeros base utilities and allows separate AC sub-meter budget', () => {
  const noExtra = calculateUtilitiesCost({
    cityKey: 'ncr',
    propType: 'pg1',
    utilitiesIncluded: true,
    inclusionsApplicable: true,
  });
  const withAcExtra = calculateUtilitiesCost({
    cityKey: 'ncr',
    propType: 'pg1',
    utilitiesIncluded: true,
    separateUtilityBudget: 1800,
    inclusionsApplicable: true,
  });
  assert.equal(noExtra.amount, 0);
  assert.equal(noExtra.includedInRent, true);
  assert.equal(withAcExtra.amount, 1800);
});

// 8. Internet inclusion
test('internet inclusion sets broadband cost to ₹0 to avoid double-counting', () => {
  const excluded = calculateInternetCost({
    propType: 'pg2',
    internetIncluded: false,
    inclusionsApplicable: true,
  });
  const included = calculateInternetCost({
    propType: 'pg2',
    internetIncluded: true,
    inclusionsApplicable: true,
  });
  assert.equal(excluded.amount, 700);
  assert.equal(included.amount, 0);
  assert.equal(included.includedInRent, true);
});

// 9. Prevention of expense double-counting (default PG never assumes inclusions true)
test('default PG inclusions are all false and active inclusions eliminate duplicate charges', () => {
  assert.deepEqual(DEFAULT_ACCOMMODATION_INCLUSIONS, {
    mealsIncluded: false,
    utilitiesIncluded: false,
    internetIncluded: false,
    separateFoodBudget: undefined,
    separateUtilityBudget: undefined,
  });
  const resDefault = calculateLivingExpenses({
    cityKey: 'blr',
    propType: 'pg1',
    rentMonthly: 12000,
    commuteMonthly: 1500,
    foodHabit: 'mix',
    lifestyleTier: 'mod',
    benchmarkVersion: BENCHMARK_VERSION,
  });
  assert.equal(resDefault.breakdown.food, 9000);
  assert.equal(resDefault.breakdown.util, 500);
  assert.equal(resDefault.breakdown.net, 700);

  const resIncluded = calculateLivingExpenses({
    cityKey: 'blr',
    propType: 'pg1',
    rentMonthly: 15000,
    commuteMonthly: 1500,
    foodHabit: 'mix',
    lifestyleTier: 'mod',
    accommodationInclusions: {
      mealsIncluded: true,
      utilitiesIncluded: true,
      internetIncluded: true,
      separateFoodBudget: 1500,
    },
    benchmarkVersion: BENCHMARK_VERSION,
  });
  assert.equal(resIncluded.breakdown.food, 1500);
  assert.equal(resIncluded.breakdown.util, 0);
  assert.equal(resIncluded.breakdown.net, 0);
  assert.equal(resIncluded.inclusionsApplied, true);
});

// 10. PG-to-flat utility & AC transition
test('PG to 1 BHK transition adds independent base utility and city seasonal AC modifier', () => {
  const pg = calculateUtilitiesCost({ cityKey: 'ncr', propType: 'pg1', utilitiesIncluded: false });
  const flat = calculateUtilitiesCost({ cityKey: 'ncr', propType: 'b1', utilitiesIncluded: false });
  assert.equal(pg.amount, 500);
  assert.equal(pg.acModifierApplied, 0);
  assert.equal(flat.amount, 2200 + CITY_AC_MONTHLY_MODIFIERS.ncr.value);
  assert.equal(flat.acModifierApplied, 6500);
});

// 11. Flat-to-PG utility & AC transition
test('2 BHK to PG transition removes flat base and seasonal AC modifier cleanly', () => {
  const flat2 = calculateUtilitiesCost({ cityKey: 'che', propType: 'b2', utilitiesIncluded: false });
  const pg = calculateUtilitiesCost({ cityKey: 'che', propType: 'pg2', utilitiesIncluded: false });
  assert.equal(flat2.amount, 3200 + CITY_AC_MONTHLY_MODIFIERS.che.value);
  assert.equal(pg.amount, 500);
  assert.equal(pg.acModifierApplied, 0);
});

// 12. Seasonal AC adjustments per city
test('seasonal AC modifiers vary per supported metropolitan region', () => {
  assert.ok(CITY_AC_MONTHLY_MODIFIERS.ncr.value > CITY_AC_MONTHLY_MODIFIERS.blr.value);
  assert.ok(CITY_AC_MONTHLY_MODIFIERS.che.value > CITY_AC_MONTHLY_MODIFIERS.pun.value);
  for (const key of ['blr', 'ncr', 'bom', 'pun', 'hyd', 'che'] as const) {
    assert.equal(CITY_AC_MONTHLY_MODIFIERS[key].sourceType, 'configured_planning_estimate');
  }
});

// 13. Canonical city aliases
test('canonical city alias resolution handles spelling and locality variants', () => {
  assert.equal(resolveCityAlias('Bangalore')?.metroKey, 'blr');
  assert.equal(resolveCityAlias('Bengaluru')?.metroKey, 'blr');
  assert.equal(resolveCityAlias('Gurgaon')?.metroKey, 'ncr');
  assert.equal(resolveCityAlias('Gurugram')?.metroKey, 'ncr');
  assert.equal(resolveCityAlias('Delhi')?.metroKey, 'ncr');
  assert.equal(resolveCityAlias('Greater Noida')?.metroKey, 'ncr');
  assert.equal(resolveCityAlias('Thane')?.metroKey, 'bom');
  assert.equal(resolveCityAlias('Navi Mumbai')?.metroKey, 'bom');
});

// 14. Same-city & intra-metropolitan relocation classification
test('same-city and intra-metro moves classify accurately using aliases and workplace sub-city', () => {
  assert.equal(classifyRelocationMove('Bangalore', 'blr', 'Whitefield · ITPL').category, 'same_city');
  assert.equal(classifyRelocationMove('Noida', 'ncr', 'Noida Sector 62').category, 'same_city');
  assert.equal(classifyRelocationMove('Noida', 'ncr', 'Cyber City · Gurugram').category, 'intra_metro');
  assert.equal(classifyRelocationMove('Thane', 'bom', 'Lower Parel / Worli').category, 'intra_metro');
  assert.equal(classifyRelocationMove('Pune', 'blr', 'Whitefield · ITPL').category, 'intercity');
});

// 15. Symmetric moving cost assumptions (A -> B === B -> A)
test('intercity moving costs are strictly symmetric across all city pairs', () => {
  const pairs: Array<[string, 'blr' | 'ncr' | 'bom' | 'pun' | 'hyd' | 'che', string, 'blr' | 'ncr' | 'bom' | 'pun' | 'hyd' | 'che']> = [
    ['Bengaluru', 'blr', 'Pune', 'pun'],
    ['Bengaluru', 'blr', 'Chennai', 'che'],
    ['Bengaluru', 'blr', 'Hyderabad', 'hyd'],
    ['Delhi NCR', 'ncr', 'Mumbai', 'bom'],
    ['Hyderabad', 'hyd', 'Pune', 'pun'],
    ['Chennai', 'che', 'Delhi', 'ncr'],
  ];
  for (const [nameA, keyA, nameB, keyB] of pairs) {
    assert.equal(getSymmetricIntercityMoversBase(keyA, keyB), getSymmetricIntercityMoversBase(keyB, keyA));
    const sAtoB = makeBaseState({ from: nameA, city: keyB });
    const sBtoA = makeBaseState({ from: nameB, city: keyA });
    const mAtoB = calculateMovingCosts(nameA, keyB, 20000, 'b1', sAtoB);
    const mBtoA = calculateMovingCosts(nameB, keyA, 20000, 'b1', sBtoA);
    assert.equal(mAtoB.moversPackers, mBtoA.moversPackers);
    assert.equal(mAtoB.travelAndTransit, mBtoA.travelAndTransit);
  }
});

// 16. User-provided moving cost overrides (including ₹0)
test('user moving cost overrides take precedence including zero values', () => {
  const s = makeBaseState({
    moversOverride: 0,
    travelTransitOverride: 0,
    setupOverride: 5000,
    utilityDepositOverride: 0,
  });
  const m = calculateMovingCosts('Pune', 'blr', 20000, 'b1', s);
  assert.equal(m.moversPackers, 0);
  assert.equal(m.travelAndTransit, 0);
  assert.equal(m.initialSetupReserve, 5000);
  assert.equal(m.refundableUtilityDeposit, 0);
});

// 17. Invalid/negative expense values rejected/sanitized safely
test('negative and non-finite expense overrides and moving overrides are ignored safely', () => {
  const res = calculateLivingExpenses({
    cityKey: 'blr',
    propType: 'b1',
    rentMonthly: 20000,
    commuteMonthly: 2000,
    foodHabit: 'mix',
    lifestyleTier: 'mod',
    overrides: { rent: -5000, food: Number.NaN, util: -1 },
    useOverrides: true,
    benchmarkVersion: BENCHMARK_VERSION,
  });
  assert.equal(res.breakdown.rent, 20000);
  assert.equal(res.breakdown.food, 9000);
  assert.ok(res.breakdown.util > 0);

  const m = calculateSymmetricMovingCosts({
    fromCityName: 'Pune',
    destCityKey: 'blr',
    destCityName: 'Bengaluru',
    rentMonthly: -1000,
    propType: 'b1',
    defaultDepositMonths: 8,
    depositMonthsRange: [6, 10],
    standardBrokerageMonths: 1,
    state: makeBaseState({ depositMonthsOverride: -2, brokerageOverride: -1 }),
  });
  assert.equal(m.securityDeposit, 0);
  assert.equal(m.brokerageFee, 0);
  assert.equal(m.depositMonths, 8);
  assert.equal(m.brokerageMonths, 1);
});

// 18. Benchmark metadata & source classifications (no unsupported vendor claims)
test('all six cities use honest planning estimate source classification with no unsupported third-party claims', () => {
  for (const key of ['blr', 'ncr', 'bom', 'pun', 'hyd', 'che'] as const) {
    const city = CITIES[key];
    assert.equal(city.sourceName, PLANNING_ESTIMATE_SOURCE_LABEL);
    assert.ok(!/MagicBricks|99acres|RBI/i.test(city.sourceName));
    assert.ok(CITY_DEPOSIT_LEGAL_CONTEXT[key].shortNote.length > 0);
  }
});

// 19. Legacy saved assessment compatibility
test('legacy saved plan without benchmarkVersion preserves pre-Phase-2D calculation without silent inclusion changes', () => {
  const legacyState = createFreshJourney({
    sal: 120000,
    from: 'Pune',
    city: 'blr',
    prop: 'pg1',
    acc: 'pg',
    food: 'mix',
    accommodationInclusions: {
      mealsIncluded: true,
      utilitiesIncluded: true,
      internetIncluded: true,
    },
    // benchmarkVersion intentionally omitted -> legacy snapshot
  });
  const fin = computeRelocationFinancials(legacyState);
  assert.equal(fin.assumptions.isLegacyBenchmark, true);
  assert.equal(fin.baseline.expenseBreakdown.food, 9000);
  assert.equal(fin.baseline.expenseBreakdown.util, 500);
  assert.equal(fin.baseline.expenseBreakdown.net, 700);
});

// 20. Scenario invalidation on inclusions / benchmark version changes (and NOT on no-op)
test('state lifecycle invalidates applied scenario on inclusion or benchmark version change, not on no-op', () => {
  const applied: AppliedScenario = {
    officeDays: 2,
    baselineOfficeDays: 3,
    housingMode: 'current',
    housingLabel: 'PG Single',
    annualRentIncreasePct: 5,
    investmentReturnRate: 0,
    adjustedRent: 10000,
    adjustedCommute: 1200,
    adjustedUtilities: 500,
    adjustedMonthlyExpenses: 22000,
    adjustedMonthlySavings: 80000,
    adjustedSavingsRate: 60,
    adjustedDay1Cash: 80000,
    adjustedNonRecoverableCost: 20000,
    adjustedDeposit: 50000,
    wealth1Yr: 960000,
    wealth3Yr: 2880000,
    monthlyDelta: 500,
    appliedAt: '2026-12-27T00:00:00.000Z',
  };
  const s = makeBaseState({
    prop: 'pg1',
    acc: 'pg',
    appliedScenario: applied,
    accommodationInclusions: { mealsIncluded: false, utilitiesIncluded: false, internetIncluded: false },
  });

  // No-op update must NOT invalidate
  const afterNoOp = applyStateUpdateWithInvalidation(s, {
    accommodationInclusions: { mealsIncluded: false, utilitiesIncluded: false, internetIncluded: false },
  });
  assert.ok(afterNoOp.appliedScenario);
  assert.equal(afterNoOp.isCompleted, true);

  // Inclusion change MUST invalidate
  const afterInclusion = applyStateUpdateWithInvalidation(s, {
    accommodationInclusions: { mealsIncluded: true, utilitiesIncluded: false, internetIncluded: false },
  });
  assert.equal(afterInclusion.appliedScenario, null);
  assert.equal(afterInclusion.isCompleted, false);

  // Benchmark version change MUST invalidate
  const afterVersion = applyStateUpdateWithInvalidation(s, {
    benchmarkVersion: 'bench-v3-test',
  });
  assert.equal(afterVersion.appliedScenario, null);
  assert.equal(afterVersion.isCompleted, false);
});

// 21. Cross-screen consistency (financialEngine vs workspaceStorage)
test('financialEngine and workspaceStorage produce identical living, deposit, and savings figures', () => {
  const s = makeBaseState({
    prop: 'pg2',
    acc: 'pg',
    accommodationInclusions: {
      mealsIncluded: true,
      utilitiesIncluded: true,
      internetIncluded: true,
      separateFoodBudget: 1200,
    },
    depositMonthsOverride: 2,
    brokerageOverride: 0,
  });
  const fin = computeRelocationFinancials(s);
  const storage = {
    getItem: () => null,
  };
  const { completedPlans } = loadWorkspacePlans(s, storage);
  assert.equal(completedPlans.length, 1);
  const plan = completedPlans[0];
  const detailed = deriveDetailedPlanMetrics(plan);

  assert.equal(plan.destLiving, fin.effective.core.projectedLiving);
  assert.equal(plan.refundableDeposit, fin.effective.core.refundableDeposit);
  assert.equal(plan.day1Cash, fin.effective.core.totalUpfrontCash);
  assert.equal(detailed.food, fin.effective.expenseBreakdown.food);
  assert.equal(detailed.util, fin.effective.expenseBreakdown.util);
  assert.equal(detailed.otherRecurring, fin.effective.expenseBreakdown.net + fin.effective.expenseBreakdown.oth);
  assert.equal(detailed.inclusionsApplied, true);
});

// 22. PDF export consistency
test('buildBlueprintPdfPayload matches financialEngine metrics and includes Phase 2D disclosures', () => {
  const s = makeBaseState({
    prop: 'pg1',
    acc: 'pg',
    accommodationInclusions: {
      mealsIncluded: true,
      utilitiesIncluded: false,
      internetIncluded: true,
    },
  });
  const fin = computeRelocationFinancials(s);
  const pdf = buildBlueprintPdfPayload(s, fin, { generatedAt: '27 Dec 2026' });

  assert.equal(pdf.destLiving, fin.effective.core.projectedLiving);
  assert.equal(pdf.expenseBreakdown.food, 0);
  assert.equal(pdf.expenseBreakdown.net, 0);
  assert.equal(pdf.benchmarkSourceLabel, PLANNING_ESTIMATE_SOURCE_LABEL);
  assert.equal(pdf.inclusionsSummary, 'Meals included · Wi-Fi included');
  assert.ok(pdf.depositLegalNote && pdf.depositLegalNote.length > 0);
});
