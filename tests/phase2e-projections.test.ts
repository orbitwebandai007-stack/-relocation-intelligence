import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PROJECTION_ASSUMPTIONS,
  PROJECTION_MODEL_VERSION,
  PROJECTION_RATE_LIMITS,
  areProjectionAssumptionsEqual,
  calculateCurrentCityProjection,
  calculateMultiYearProjection,
  calculateSimpleSavingsProjection,
  compareProjectionAssumptions,
  effectiveMonthlyRateFromAnnual,
  getProjectionCalculationDisclosures,
  isCurrentProjectionModel,
  parseProjectionPercentInput,
} from '../src/services/projectionCalculator';
import {
  calculateWealthProjection,
  createFreshJourney,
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
import { generateBlueprintPdf } from '../src/services/blueprintPdfService';
import { AppliedScenario, RelocationState } from '../src/types';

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

function approxEqual(actual: number, expected: number, tolerance = 1e-6, message?: string) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    message ?? `Expected ${actual} to be within ${tolerance} of ${expected} (diff=${Math.abs(actual - expected)})`
  );
}

// 1. Constant monthly savings over 36 months with conservative 0% defaults
test('constant monthly savings over 36 months with 0% defaults equals 36x monthly savings', () => {
  const result = calculateMultiYearProjection({
    projectedMonthlyTakeHome: 120000,
    monthlyNonRentExpenses: 25000,
    monthlyCommitments: 15000,
    monthlyRent: 30000,
  });

  // Monthly savings = 120000 - 25000 - 15000 - 30000 = 50000
  assert.equal(result.modelVersion, PROJECTION_MODEL_VERSION);
  assert.equal(result.durationMonths, 36);
  assert.equal(result.assumptions.annualRentIncreasePct, 0);
  assert.equal(result.assumptions.annualSalaryGrowthPct, 0);
  assert.equal(result.assumptions.annualNonRentInflationPct, 0);
  assert.equal(result.assumptions.annualInvestmentReturnPct, 0);
  assert.equal(result.assumptions.contributionTiming, 'end_of_month');
  assert.equal(result.assumptions.annualAdjustmentTiming, 'after_each_12_months');
  assert.equal(result.monthlySeries.length, 37); // month 0..36
  assert.equal(result.annualSummaries.length, 3);
  approxEqual(result.cumulativeContributions, 1800000);
  approxEqual(result.hypotheticalInvestmentGrowth, 0);
  approxEqual(result.endingBalance, 1800000);
  assert.equal(result.hasDeficitMonths, false);
  assert.equal(result.endsNegative, false);
});

// 2. Effective annual-to-monthly conversion (not nominal r/12)
test('effectiveMonthlyRateFromAnnual uses (1 + r)^(1/12) - 1 and rejects <= -100% or non-finite', () => {
  const r = 12;
  const eff = effectiveMonthlyRateFromAnnual(r);
  const expected = Math.pow(1.12, 1 / 12) - 1;
  approxEqual(eff, expected, 1e-12);
  assert.ok(Math.abs(eff - 0.01) > 0.0004, 'Must differ from nominal 12%/12 = 1% monthly rate');

  // Verify 12 months of compounding recovers exact annual factor
  approxEqual(Math.pow(1 + eff, 12), 1.12, 1e-12);

  // Zero return
  assert.equal(effectiveMonthlyRateFromAnnual(0), 0);

  // Negative return > -100%
  const neg = effectiveMonthlyRateFromAnnual(-20);
  approxEqual(neg, Math.pow(0.8, 1 / 12) - 1, 1e-12);
  approxEqual(Math.pow(1 + neg, 12), 0.8, 1e-12);

  // Invalid bounds throw RangeError
  assert.throws(() => effectiveMonthlyRateFromAnnual(-100), RangeError);
  assert.throws(() => effectiveMonthlyRateFromAnnual(-120), RangeError);
  assert.throws(() => effectiveMonthlyRateFromAnnual(Number.NaN), RangeError);
  assert.throws(() => effectiveMonthlyRateFromAnnual(Number.POSITIVE_INFINITY), RangeError);
});

// 3. End-of-month contribution timing verified against closed-form ordinary annuity FV
test('positive and negative investment returns match closed-form end-of-month ordinary annuity FV', () => {
  const P = 40000;
  const n = 36;

  for (const annualPct of [0, 8, 12, -10]) {
    const result = calculateMultiYearProjection({
      projectedMonthlyTakeHome: P,
      monthlyNonRentExpenses: 0,
      monthlyCommitments: 0,
      monthlyRent: 0,
      annualInvestmentReturnPct: annualPct,
      durationMonths: n,
    });

    const i = effectiveMonthlyRateFromAnnual(annualPct);
    const analyticalFV =
      annualPct === 0 ? P * n : P * ((Math.pow(1 + i, n) - 1) / i);

    approxEqual(result.cumulativeContributions, P * n, 1e-6);
    approxEqual(result.endingBalance, analyticalFV, 1e-4, `FV mismatch at ${annualPct}%`);
    approxEqual(
      result.hypotheticalInvestmentGrowth,
      analyticalFV - P * n,
      1e-4,
      `Growth mismatch at ${annualPct}%`
    );

    // Month 1 has zero return because balance before month 1 end-of-month contribution is 0
    assert.equal(result.monthlySeries[1].monthlyInvestmentReturn, 0);
    approxEqual(result.monthlySeries[1].endingBalance, P, 1e-9);
  }
});

// 4. Independent analytical reference case with rent escalation, salary growth, non-rent inflation, fixed commitments, and return
test('matches independent analytical calculation with all annual adjustments and fixed commitments', () => {
  const takeHomeY1 = 150000;
  const rentY1 = 30000;
  const nonRentY1 = 20000;
  const commitments = 15000;
  const rentPct = 10;
  const salPct = 8;
  const inflPct = 6;
  const retPct = 9;

  const result = calculateMultiYearProjection({
    projectedMonthlyTakeHome: takeHomeY1,
    monthlyNonRentExpenses: nonRentY1,
    monthlyCommitments: commitments,
    monthlyRent: rentY1,
    annualRentIncreasePct: rentPct,
    annualSalaryGrowthPct: salPct,
    annualNonRentInflationPct: inflPct,
    annualInvestmentReturnPct: retPct,
    durationMonths: 36,
    nonRefundableRelocationCost: 65000,
    refundableDepositLocked: 150000,
  });

  // Independent hand calculation
  const i = Math.pow(1 + retPct / 100, 1 / 12) - 1;
  let expectedContrib = 0;
  let expectedGrowth = 0;
  let expectedBal = 0;
  for (let m = 1; m <= 36; m++) {
    const y = Math.floor((m - 1) / 12);
    const th = takeHomeY1 * Math.pow(1 + salPct / 100, y);
    const rent = rentY1 * Math.pow(1 + rentPct / 100, y);
    const nr = nonRentY1 * Math.pow(1 + inflPct / 100, y);
    const s = th - rent - nr - commitments;
    const g = expectedBal > 0 ? expectedBal * i : 0;
    expectedContrib += s;
    expectedGrowth += g;
    expectedBal += g + s;
  }

  approxEqual(result.cumulativeContributions, expectedContrib, 1e-6);
  approxEqual(result.hypotheticalInvestmentGrowth, expectedGrowth, 1e-6);
  approxEqual(result.endingBalance, expectedBal, 1e-6);
  approxEqual(result.netAfterNonRefundableCost, expectedBal - 65000, 1e-6);
  assert.equal(result.refundableDepositLocked, 150000);
});

// 5. Timing of annual adjustments & fixed commitments invariant
test('annual adjustments apply only after each completed 12-month period and commitments stay flat', () => {
  const result = calculateMultiYearProjection({
    projectedMonthlyTakeHome: 100000,
    monthlyNonRentExpenses: 20000,
    monthlyCommitments: 12000,
    monthlyRent: 25000,
    annualRentIncreasePct: 10,
    annualSalaryGrowthPct: 5,
    annualNonRentInflationPct: 4,
    durationMonths: 36,
  });

  // Months 1..12 strictly Year 1
  for (let m = 1; m <= 12; m++) {
    const pt = result.monthlySeries[m];
    approxEqual(pt.takeHome, 100000);
    approxEqual(pt.rent, 25000);
    approxEqual(pt.nonRentExpenses, 20000);
    approxEqual(pt.commitments, 12000);
  }
  // Months 13..24 strictly Year 2
  for (let m = 13; m <= 24; m++) {
    const pt = result.monthlySeries[m];
    approxEqual(pt.takeHome, 105000);
    approxEqual(pt.rent, 27500);
    approxEqual(pt.nonRentExpenses, 20800);
    approxEqual(pt.commitments, 12000);
  }
  // Months 25..36 strictly Year 3
  for (let m = 25; m <= 36; m++) {
    const pt = result.monthlySeries[m];
    approxEqual(pt.takeHome, 110250);
    approxEqual(pt.rent, 30250);
    approxEqual(pt.nonRentExpenses, 21632);
    approxEqual(pt.commitments, 12000);
  }
});

// 6. Negative monthly savings & negative balances preserved; no return applied on negative balance
test('preserves negative monthly savings and negative balances without applying return to deficits', () => {
  const result = calculateMultiYearProjection({
    projectedMonthlyTakeHome: 60000,
    monthlyNonRentExpenses: 30000,
    monthlyCommitments: 15000,
    monthlyRent: 30000,
    annualInvestmentReturnPct: 12,
    durationMonths: 24,
  });

  // Monthly deficit = -15000
  assert.equal(result.hasDeficitMonths, true);
  assert.equal(result.endsNegative, true);
  approxEqual(result.cumulativeContributions, -360000);
  approxEqual(result.hypotheticalInvestmentGrowth, 0);
  approxEqual(result.endingBalance, -360000);

  // Even negative investment return must NOT amplify a negative balance
  const negRet = calculateMultiYearProjection({
    projectedMonthlyTakeHome: 60000,
    monthlyNonRentExpenses: 30000,
    monthlyCommitments: 15000,
    monthlyRent: 30000,
    annualInvestmentReturnPct: -20,
    durationMonths: 24,
  });
  approxEqual(negRet.hypotheticalInvestmentGrowth, 0);
  approxEqual(negRet.endingBalance, -360000);
});

// 7. Deposit vs non-refundable cost separation (never double-counted)
test('non-refundable relocation cost subtracted once and refundable deposit tracked separately', () => {
  const withoutCost = calculateMultiYearProjection({
    projectedMonthlyTakeHome: 100000,
    monthlyNonRentExpenses: 20000,
    monthlyCommitments: 10000,
    monthlyRent: 20000,
    durationMonths: 36,
  });

  const withCost = calculateMultiYearProjection({
    projectedMonthlyTakeHome: 100000,
    monthlyNonRentExpenses: 20000,
    monthlyCommitments: 10000,
    monthlyRent: 20000,
    durationMonths: 36,
    nonRefundableRelocationCost: 50000,
    refundableDepositLocked: 120000,
  });

  // Monthly series & endingBalance unaffected by upfront cost or deposit
  approxEqual(withCost.endingBalance, withoutCost.endingBalance);
  approxEqual(withCost.cumulativeContributions, withoutCost.cumulativeContributions);
  approxEqual(withCost.netAfterNonRefundableCost, withoutCost.endingBalance - 50000);
  assert.equal(withCost.refundableDepositLocked, 120000);
  approxEqual(
    withCost.annualSummaries[2].endingNetAfterNonRefundableCost,
    withCost.endingBalance - 50000
  );
});

// 8. Input validation never silently clamps or accepts blanks/NaN/out-of-range
test('parseProjectionPercentInput strictly validates inputs without silent clamping', () => {
  assert.equal(parseProjectionPercentInput('', PROJECTION_RATE_LIMITS.rentIncrease).valid, false);
  assert.equal(parseProjectionPercentInput('   ', PROJECTION_RATE_LIMITS.salaryGrowth).valid, false);
  assert.equal(parseProjectionPercentInput('abc', PROJECTION_RATE_LIMITS.investmentReturn).valid, false);
  assert.equal(parseProjectionPercentInput('Infinity', PROJECTION_RATE_LIMITS.investmentReturn).valid, false);
  assert.equal(parseProjectionPercentInput('NaN', PROJECTION_RATE_LIMITS.nonRentInflation).valid, false);
  assert.equal(parseProjectionPercentInput('35', PROJECTION_RATE_LIMITS.rentIncrease).valid, false);
  assert.equal(parseProjectionPercentInput('-1', PROJECTION_RATE_LIMITS.rentIncrease).valid, false);
  assert.equal(parseProjectionPercentInput('-60', PROJECTION_RATE_LIMITS.investmentReturn).valid, false);

  // Boundary values and negative investment returns accepted
  const negReturn = parseProjectionPercentInput('-12.5', PROJECTION_RATE_LIMITS.investmentReturn);
  assert.equal(negReturn.valid, true);
  assert.equal(negReturn.value, -12.5);

  const minRent = parseProjectionPercentInput('0', PROJECTION_RATE_LIMITS.rentIncrease);
  assert.equal(minRent.valid, true);
  assert.equal(minRent.value, 0);

  const maxRent = parseProjectionPercentInput('30', PROJECTION_RATE_LIMITS.rentIncrease);
  assert.equal(maxRent.valid, true);
  assert.equal(maxRent.value, 30);

  const negSalary = parseProjectionPercentInput('-5', PROJECTION_RATE_LIMITS.salaryGrowth);
  assert.equal(negSalary.valid, true);
  assert.equal(negSalary.value, -5);
});

// 9. Current-city projection simplified comparison note
test('calculateCurrentCityProjection flags simplified comparison when rent split is absent', () => {
  const simplified = calculateCurrentCityProjection({
    currentMonthlyTakeHome: 95000,
    currentMonthlyLivingExpenses: 40000,
    monthlyCommitments: 10000,
    annualRentIncreasePct: 8,
    annualNonRentInflationPct: 4,
    durationMonths: 36,
  });

  assert.equal(simplified.isSimplifiedComparison, true);
  assert.ok(simplified.simplificationNote && simplified.simplificationNote.includes('without a separate rent split'));

  const detailed = calculateCurrentCityProjection({
    currentMonthlyTakeHome: 95000,
    currentMonthlyLivingExpenses: 40000,
    monthlyCommitments: 10000,
    currentMonthlyRent: 18000,
    annualRentIncreasePct: 8,
    annualNonRentInflationPct: 4,
    durationMonths: 36,
  });

  assert.equal(detailed.isSimplifiedComparison, false);
  assert.equal(detailed.simplificationNote, undefined);
});

// 10. calculateWealthProjection delegates to single shared engine and preserves negative savings
test('relocationData calculateWealthProjection matches calculateSimpleSavingsProjection', () => {
  const pos = calculateWealthProjection(35000, 36, 10);
  const sharedPos = calculateSimpleSavingsProjection(35000, 36, 10);
  assert.equal(pos.uninvestedPrincipal, Math.round(sharedPos.uninvestedPrincipal));
  assert.equal(pos.investmentReturns, Math.round(sharedPos.investmentReturns));
  assert.equal(pos.totalWealth, Math.round(sharedPos.totalWealth));

  // Negative monthly savings preserved (no clamping to 0)
  const neg = calculateWealthProjection(-12000, 36, 8);
  assert.equal(neg.uninvestedPrincipal, -432000);
  assert.equal(neg.investmentReturns, 0);
  assert.equal(neg.totalWealth, -432000);
});

// 11. Partial year duration (e.g. 18 months) produces accurate annual summaries
test('supports non-multiple-of-12 durations cleanly', () => {
  const res = calculateMultiYearProjection({
    projectedMonthlyTakeHome: 100000,
    monthlyNonRentExpenses: 20000,
    monthlyCommitments: 10000,
    monthlyRent: 20000,
    durationMonths: 18,
  });

  assert.equal(res.monthlySeries.length, 19);
  assert.equal(res.annualSummaries.length, 2);
  assert.equal(res.annualSummaries[0].startMonth, 1);
  assert.equal(res.annualSummaries[0].endMonth, 12);
  assert.equal(res.annualSummaries[1].startMonth, 13);
  assert.equal(res.annualSummaries[1].endMonth, 18);
  approxEqual(res.cumulativeContributions, 18 * 50000);
});

// 12. Manual expense override (including ₹0) preservation and non-scaling in financialEngine
test('manual expense overrides including zero are never silently scaled by projection engine', () => {
  const base = makeBaseState({
    ov: { rent: 0, util: 0 },
    annualRentIncreasePct: 12,
    annualNonRentInflationPct: 8,
  });
  const fin = computeRelocationFinancials(base);
  assert.equal(fin.baseline.expenseBreakdown.rent, 0);
  assert.equal(fin.baseline.expenseBreakdown.util, 0);
  // Rent stays 0 across all 36 months even with 12% escalation
  for (const pt of fin.projections.baseline.monthlySeries) {
    assert.equal(pt.rent, 0);
  }
});

// 13. Remote work (0 office days) and accommodation shift flow through computeRelocationFinancials
test('remote work (0 office days) zeroes commute and feeds consistent scenario projection', () => {
  const base = makeBaseState({ officeDaysPerWeek: 0 });
  const baseFin = computeRelocationFinancials(base);
  const applied: AppliedScenario = {
    officeDays: 0,
    baselineOfficeDays: 0,
    housingMode: 'current',
    housingLabel: '1 BHK Independent',
    annualRentIncreasePct: 5,
    investmentReturnRate: 0,
    annualSalaryGrowthPct: 4,
    annualNonRentInflationPct: 3,
    projectionDurationMonths: 36,
    projectionModelVersion: PROJECTION_MODEL_VERSION,
    adjustedRent: baseFin.baseline.expenseBreakdown.rent,
    adjustedCommute: 0,
    adjustedUtilities: baseFin.baseline.expenseBreakdown.util,
    adjustedFood: baseFin.baseline.expenseBreakdown.food,
    adjustedInternet: baseFin.baseline.expenseBreakdown.net,
    adjustedMonthlyExpenses: baseFin.baseline.core.projectedLiving,
    adjustedMonthlySavings: baseFin.baseline.core.projectedSavings,
    adjustedSavingsRate: baseFin.baseline.core.projectedSavingsRate ?? 0,
    adjustedDay1Cash: baseFin.baseline.movingCosts.totalDay1CashRequired,
    adjustedNonRecoverableCost: baseFin.baseline.movingCosts.totalNonRecoverableCost,
    adjustedDeposit: baseFin.baseline.movingCosts.securityDeposit,
    wealth1Yr: Math.round(baseFin.projections.baseline.annualSummaries[0].endingBalance),
    wealth3Yr: Math.round(baseFin.projections.baseline.endingBalance),
    cumulativeContributions3Yr: Math.round(baseFin.projections.baseline.cumulativeContributions),
    hypotheticalInvestmentGrowth3Yr: Math.round(
      baseFin.projections.baseline.hypotheticalInvestmentGrowth
    ),
    netBenefitAfterRelocationCost3Yr: Math.round(
      baseFin.projections.baseline.netAfterNonRefundableCost
    ),
    monthlyDelta: 0,
    appliedAt: '2026-12-01T00:00:00.000Z',
  };

  const fin = computeRelocationFinancials({ ...base, appliedScenario: applied });
  assert.equal(fin.effective.expenseBreakdown.trans, 0);
  assert.equal(fin.projections.effective.assumptions.annualRentIncreasePct, 5);
  assert.equal(fin.projections.effective.assumptions.annualSalaryGrowthPct, 4);
  assert.equal(fin.projections.effective.assumptions.annualNonRentInflationPct, 3);
  assert.equal(fin.projections.hasLegacyProjection, false);
  assert.equal(fin.projections.modelVersion, PROJECTION_MODEL_VERSION);
});

// 14. PG/shared inclusions preserved when computing baseline & projections
test('PG meals and Wi-Fi inclusion are preserved in financialEngine baseline projection', () => {
  const pgState = makeBaseState({
    prop: 'pg2',
    acc: 'share',
    accommodationInclusions: {
      mealsIncluded: true,
      utilitiesIncluded: false,
      internetIncluded: true,
      separateFoodBudget: 0,
    },
  });
  const fin = computeRelocationFinancials(pgState);
  assert.equal(fin.baseline.expenseBreakdown.food, 0);
  assert.equal(fin.baseline.expenseBreakdown.net, 0);
  assert.equal(fin.projections.baseline.modelVersion, PROJECTION_MODEL_VERSION);
  // Ensure baseline defaults to conservative 0% rent escalation
  assert.equal(fin.projections.baseline.assumptions.annualRentIncreasePct, 0);
});

// 15. State invalidation tracks projection assumption updates without false positives
test('applyStateUpdateWithInvalidation detects projection assumption updates cleanly', () => {
  const baseFin = computeRelocationFinancials(makeBaseState());
  const prev = makeBaseState({
    appliedScenario: {
      officeDays: 3,
      baselineOfficeDays: 3,
      housingMode: 'current',
      housingLabel: '1 BHK Independent',
      annualRentIncreasePct: 0,
      investmentReturnRate: 0,
      projectionDurationMonths: 36,
      projectionModelVersion: PROJECTION_MODEL_VERSION,
      adjustedRent: baseFin.baseline.expenseBreakdown.rent,
      adjustedCommute: baseFin.baseline.expenseBreakdown.trans,
      adjustedUtilities: baseFin.baseline.expenseBreakdown.util,
      adjustedMonthlyExpenses: baseFin.baseline.core.projectedLiving,
      adjustedMonthlySavings: baseFin.baseline.core.projectedSavings,
      adjustedSavingsRate: baseFin.baseline.core.projectedSavingsRate ?? 0,
      adjustedDay1Cash: baseFin.baseline.movingCosts.totalDay1CashRequired,
      adjustedNonRecoverableCost: baseFin.baseline.movingCosts.totalNonRecoverableCost,
      adjustedDeposit: baseFin.baseline.movingCosts.securityDeposit,
      wealth1Yr: Math.round(baseFin.projections.baseline.annualSummaries[0].endingBalance),
      wealth3Yr: Math.round(baseFin.projections.baseline.endingBalance),
      monthlyDelta: 0,
      appliedAt: '2026-12-01T00:00:00.000Z',
    },
  });

  // No-op update keeps applied scenario intact
  const noop = applyStateUpdateWithInvalidation(prev, {
    annualRentIncreasePct: prev.annualRentIncreasePct,
  });
  assert.ok(noop.appliedScenario);
  assert.equal(noop.scenarioInvalidatedNotice ?? null, null);

  // Changing projection assumptions clears stale appliedScenario with accurate notice
  const updated = applyStateUpdateWithInvalidation(prev, {
    annualRentIncreasePct: 7,
    annualSalaryGrowthPct: 5,
  });
  assert.equal(updated.appliedScenario, null);
  assert.ok(updated.scenarioInvalidatedNotice);
  assert.ok(
    updated.scenarioInvalidatedNotice.reason.includes('projection assumptions were updated')
  );
  assert.equal(updated.isCompleted, false);
});

// 16. Legacy projection compatibility: preserves saved wealth3Yr without fabricating breakdown
test('legacy appliedScenario flags hasLegacyProjection and preserves legacyWealth3Yr', () => {
  const base = makeBaseState({ savedPlanId: 'legacy-1' });
  const baseFin = computeRelocationFinancials(base);
  const legacyScenario: AppliedScenario = {
    officeDays: 3,
    baselineOfficeDays: 3,
    housingMode: 'current',
    housingLabel: '1 BHK Independent',
    annualRentIncreasePct: 5,
    investmentReturnRate: 0,
    adjustedRent: baseFin.baseline.expenseBreakdown.rent,
    adjustedCommute: baseFin.baseline.expenseBreakdown.trans,
    adjustedUtilities: baseFin.baseline.expenseBreakdown.util,
    adjustedMonthlyExpenses: baseFin.baseline.core.projectedLiving,
    adjustedMonthlySavings: baseFin.baseline.core.projectedSavings,
    adjustedSavingsRate: baseFin.baseline.core.projectedSavingsRate ?? 0,
    adjustedDay1Cash: baseFin.baseline.movingCosts.totalDay1CashRequired,
    adjustedNonRecoverableCost: baseFin.baseline.movingCosts.totalNonRecoverableCost,
    adjustedDeposit: baseFin.baseline.movingCosts.securityDeposit,
    wealth1Yr: 480000,
    wealth3Yr: 1450000,
    monthlyDelta: 0,
    appliedAt: '2026-06-01T00:00:00.000Z',
    // No projectionModelVersion -> legacy
  };

  const state = { ...base, appliedScenario: legacyScenario };
  const fin = computeRelocationFinancials(state);
  assert.equal(isCurrentProjectionModel(legacyScenario.projectionModelVersion), false);
  assert.equal(fin.projections.hasLegacyProjection, true);
  assert.equal(fin.projections.legacyWealth3Yr, 1450000);

  const memoryStorage = {
    getItem: () => null,
  };
  const loaded = loadWorkspacePlans(state, memoryStorage);
  const summary = loaded.completedPlans.find((p) => p.id === 'legacy-1');
  assert.ok(summary);

  const metrics = deriveDetailedPlanMetrics(summary);
  assert.equal(metrics.hasLegacyProjection, true);
  assert.equal(metrics.projection3YrBalance, 1450000);
  // Missing v2 breakdown fields must NOT be fabricated
  assert.equal(metrics.projection3YrContributions, null);
  assert.equal(metrics.projection3YrGrowth, null);
  assert.equal(metrics.projection3YrNetAfterRelocationCost, null);
});

// 17. compareProjectionAssumptions detects mismatches across assumptions and model version
test('compareProjectionAssumptions detects differing assumptions and model versions', () => {
  const same = compareProjectionAssumptions([
    { id: 'a', label: 'Plan A', assumptions: DEFAULT_PROJECTION_ASSUMPTIONS, modelVersion: PROJECTION_MODEL_VERSION },
    { id: 'b', label: 'Plan B', assumptions: DEFAULT_PROJECTION_ASSUMPTIONS, modelVersion: PROJECTION_MODEL_VERSION },
  ]);
  assert.equal(same.hasMismatch, false);
  assert.equal(same.summary, null);

  const diff = compareProjectionAssumptions([
    {
      id: 'a',
      label: 'Plan A',
      assumptions: { ...DEFAULT_PROJECTION_ASSUMPTIONS, annualRentIncreasePct: 0, annualSalaryGrowthPct: 0 },
      modelVersion: PROJECTION_MODEL_VERSION,
    },
    {
      id: 'b',
      label: 'Plan B',
      assumptions: { ...DEFAULT_PROJECTION_ASSUMPTIONS, annualRentIncreasePct: 8, annualSalaryGrowthPct: 6, annualInvestmentReturnPct: 10 },
      modelVersion: 'legacy',
    },
  ]);
  assert.equal(diff.hasMismatch, true);
  assert.ok(diff.differingFields.includes('annual rent escalation'));
  assert.ok(diff.differingFields.includes('annual salary growth'));
  assert.ok(diff.differingFields.includes('investment return rate'));
  assert.ok(diff.differingFields.includes('projection model version'));
  assert.ok(diff.summary && diff.summary.length > 0);
});

// 18. areProjectionAssumptionsEqual & disclosures helper
test('areProjectionAssumptionsEqual and getProjectionCalculationDisclosures work accurately', () => {
  assert.equal(
    areProjectionAssumptionsEqual(
      { annualRentIncreasePct: 0 },
      { ...DEFAULT_PROJECTION_ASSUMPTIONS }
    ),
    true
  );
  assert.equal(
    areProjectionAssumptionsEqual(
      { annualInvestmentReturnPct: 8 },
      { annualInvestmentReturnPct: 0 }
    ),
    false
  );

  const disclosures = getProjectionCalculationDisclosures({
    durationMonths: 36,
    annualRentIncreasePct: 5,
    annualSalaryGrowthPct: 4,
    annualNonRentInflationPct: 3,
    annualInvestmentReturnPct: 8,
  });
  assert.ok(disclosures.length >= 5);
  assert.ok(disclosures.some((d) => d.title.toLowerCase().includes('investment')));
  assert.ok(disclosures.some((d) => d.body.includes('(1 + r)^(1/12)')));
});

// 19. Cross-screen consistency: financialEngine === workspaceStorage === blueprintPdfPayload
test('projection outputs stay consistent across financialEngine, workspaceStorage, and PDF payload', () => {
  const base = makeBaseState({
    savedPlanId: 'plan-consistency',
    annualRentIncreasePct: 5,
    annualSalaryGrowthPct: 6,
    annualNonRentInflationPct: 4,
    investmentReturnRate: 8,
  });
  const baseFin = computeRelocationFinancials(base);
  const state: RelocationState = {
    ...base,
    appliedScenario: {
      officeDays: 3,
      baselineOfficeDays: 3,
      housingMode: 'current',
      housingLabel: '1 BHK Independent',
      annualRentIncreasePct: 5,
      investmentReturnRate: 8,
      annualSalaryGrowthPct: 6,
      annualNonRentInflationPct: 4,
      projectionDurationMonths: 36,
      projectionModelVersion: PROJECTION_MODEL_VERSION,
      adjustedRent: baseFin.baseline.expenseBreakdown.rent,
      adjustedCommute: baseFin.baseline.expenseBreakdown.trans,
      adjustedUtilities: baseFin.baseline.expenseBreakdown.util,
      adjustedMonthlyExpenses: baseFin.baseline.core.projectedLiving,
      adjustedMonthlySavings: baseFin.baseline.core.projectedSavings,
      adjustedSavingsRate: baseFin.baseline.core.projectedSavingsRate ?? 0,
      adjustedDay1Cash: baseFin.baseline.movingCosts.totalDay1CashRequired,
      adjustedNonRecoverableCost: baseFin.baseline.movingCosts.totalNonRecoverableCost,
      adjustedDeposit: baseFin.baseline.movingCosts.securityDeposit,
      wealth1Yr: Math.round(baseFin.projections.baseline.annualSummaries[0].endingBalance),
      wealth3Yr: Math.round(baseFin.projections.baseline.endingBalance),
      cumulativeContributions3Yr: Math.round(baseFin.projections.baseline.cumulativeContributions),
      hypotheticalInvestmentGrowth3Yr: Math.round(
        baseFin.projections.baseline.hypotheticalInvestmentGrowth
      ),
      netBenefitAfterRelocationCost3Yr: Math.round(
        baseFin.projections.baseline.netAfterNonRefundableCost
      ),
      monthlyDelta: 0,
      appliedAt: '2026-12-10T00:00:00.000Z',
    },
  };

  const memoryStorage = { getItem: () => null };
  const fin = computeRelocationFinancials(state);
  const loaded = loadWorkspacePlans(state, memoryStorage);
  const summary = loaded.completedPlans.find((p) => p.id === 'plan-consistency');
  assert.ok(summary);
  const metrics = deriveDetailedPlanMetrics(summary);
  const payload = buildBlueprintPdfPayload(state, fin);

  approxEqual(
    metrics.projection3YrBalance ?? Number.NaN,
    Math.round(fin.projections.effective.endingBalance),
    1
  );
  approxEqual(
    metrics.projection3YrContributions ?? Number.NaN,
    Math.round(fin.projections.effective.cumulativeContributions),
    1
  );
  approxEqual(
    metrics.projection3YrGrowth ?? Number.NaN,
    Math.round(fin.projections.effective.hypotheticalInvestmentGrowth),
    1
  );
  approxEqual(
    metrics.projection3YrNetAfterRelocationCost ?? Number.NaN,
    Math.round(fin.projections.effective.netAfterNonRefundableCost),
    1
  );

  assert.ok(payload.projectionSummary);
  assert.equal(payload.projectionSummary.modelVersion, PROJECTION_MODEL_VERSION);
  assert.equal(payload.projectionSummary.hasLegacyProjection, false);
  approxEqual(
    payload.projectionSummary.effective3YrBalance,
    fin.projections.effective.endingBalance,
    1
  );
  approxEqual(
    payload.projectionSummary.effective3YrContributions,
    fin.projections.effective.cumulativeContributions,
    1
  );
  approxEqual(
    payload.projectionSummary.effective3YrGrowth,
    fin.projections.effective.hypotheticalInvestmentGrowth,
    1
  );
  approxEqual(
    payload.projectionSummary.netAfterNonRefundableCost,
    fin.projections.effective.netAfterNonRefundableCost,
    1
  );

  // Incomplete plan summary returns null projections without crashing
  const incomplete = makeBaseState({ isCompleted: false, lastAssessmentStep: 3, savedPlanId: 'draft-1' });
  const loadedIncomplete = loadWorkspacePlans(incomplete, memoryStorage);
  const draft = loadedIncomplete.incompletePlans.find((p) => p.id === 'draft-1');
  assert.ok(draft);
  assert.equal(draft.projection3YrBalance, null);
  assert.equal(draft.projection3YrContributions, null);
  assert.equal(draft.projection3YrGrowth, null);
});

// 20. PDF export smoke check for both v2 and legacy payloads
test('generateBlueprintPdf succeeds for both projection-v2 and legacy projection payloads', () => {
  const base = makeBaseState();
  const baseFin = computeRelocationFinancials(base);
  const v2State: RelocationState = {
    ...base,
    appliedScenario: {
      officeDays: 3,
      baselineOfficeDays: 3,
      housingMode: 'current',
      housingLabel: '1 BHK Independent',
      annualRentIncreasePct: 5,
      investmentReturnRate: 8,
      annualSalaryGrowthPct: 4,
      annualNonRentInflationPct: 3,
      projectionDurationMonths: 36,
      projectionModelVersion: PROJECTION_MODEL_VERSION,
      adjustedRent: baseFin.baseline.expenseBreakdown.rent,
      adjustedCommute: baseFin.baseline.expenseBreakdown.trans,
      adjustedUtilities: baseFin.baseline.expenseBreakdown.util,
      adjustedMonthlyExpenses: baseFin.baseline.core.projectedLiving,
      adjustedMonthlySavings: baseFin.baseline.core.projectedSavings,
      adjustedSavingsRate: baseFin.baseline.core.projectedSavingsRate ?? 0,
      adjustedDay1Cash: baseFin.baseline.movingCosts.totalDay1CashRequired,
      adjustedNonRecoverableCost: baseFin.baseline.movingCosts.totalNonRecoverableCost,
      adjustedDeposit: baseFin.baseline.movingCosts.securityDeposit,
      wealth1Yr: Math.round(baseFin.projections.baseline.annualSummaries[0].endingBalance),
      wealth3Yr: Math.round(baseFin.projections.baseline.endingBalance),
      monthlyDelta: 0,
      appliedAt: '2026-12-10T00:00:00.000Z',
    },
  };
  const v2Pdf = generateBlueprintPdf(buildBlueprintPdfPayload(v2State, computeRelocationFinancials(v2State)));
  assert.ok(v2Pdf.blob.size > 500);
  assert.ok(v2Pdf.filename.endsWith('.pdf'));

  const legacyState: RelocationState = {
    ...base,
    appliedScenario: {
      officeDays: 3,
      baselineOfficeDays: 3,
      housingMode: 'current',
      housingLabel: '1 BHK Independent',
      annualRentIncreasePct: 5,
      investmentReturnRate: 0,
      adjustedRent: baseFin.baseline.expenseBreakdown.rent,
      adjustedCommute: baseFin.baseline.expenseBreakdown.trans,
      adjustedUtilities: baseFin.baseline.expenseBreakdown.util,
      adjustedMonthlyExpenses: baseFin.baseline.core.projectedLiving,
      adjustedMonthlySavings: baseFin.baseline.core.projectedSavings,
      adjustedSavingsRate: baseFin.baseline.core.projectedSavingsRate ?? 0,
      adjustedDay1Cash: baseFin.baseline.movingCosts.totalDay1CashRequired,
      adjustedNonRecoverableCost: baseFin.baseline.movingCosts.totalNonRecoverableCost,
      adjustedDeposit: baseFin.baseline.movingCosts.securityDeposit,
      wealth1Yr: 400000,
      wealth3Yr: 1200000,
      monthlyDelta: 0,
      appliedAt: '2026-05-01T00:00:00.000Z',
    },
  };
  const legacyPdf = generateBlueprintPdf(buildBlueprintPdfPayload(legacyState, computeRelocationFinancials(legacyState)));
  assert.ok(legacyPdf.blob.size > 500);
  assert.ok(legacyPdf.filename.endsWith('.pdf'));
});
