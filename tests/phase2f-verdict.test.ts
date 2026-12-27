import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VERDICT_MODEL_VERSION,
  VERDICT_THRESHOLDS,
  calculateRelocationVerdict,
  evaluateCashReadiness,
  isCurrentVerdictModel,
  parseAvailableFundsInput,
  parseEmergencyBufferInput,
} from '../src/services/verdictCalculator';
import {
  createFreshJourney,
  calculateMovingCosts,
  calculateNeighbourhoods,
  getChosenNeighbourhood,
  evaluateRelocationVerdict,
} from '../src/data/relocationData';
import {
  buildBlueprintPdfPayload,
  computeRelocationFinancials,
} from '../src/services/financialEngine';
import { computeFinancialCore } from '../src/services/financialCore';
import { applyStateUpdateWithInvalidation } from '../src/services/stateLifecycle';
import {
  deriveDetailedPlanMetrics,
  loadWorkspacePlans,
} from '../src/services/workspaceStorage';
import { generateBlueprintPdf } from '../src/services/blueprintPdfService';
import { AppliedScenario, ExpenseBreakdown, MovingCostBreakdown, RelocationState } from '../src/types';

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
    currentSal: 90000,
    currentExpenses: 40000,
    com: 10000,
    officeDaysPerWeek: 3,
    prop: 'b1',
    acc: 'alone',
    food: 'mix',
    tr: 'combo',
    life: 'mod',
    maxc: 45,
    sel: [0],
    preferredNeighbourhoodId: 0,
    isCompleted: true,
    lastAssessmentStep: 9,
    ...overrides,
  });
}

function makeMovingCosts(overrides: Partial<MovingCostBreakdown> = {}): MovingCostBreakdown {
  return {
    depositMonths: 4,
    securityDeposit: 100000,
    refundableUtilityDeposit: 5000,
    totalRecoverableCapital: 105000,
    brokerageMonths: 1,
    brokerageFee: 25000,
    moversPackers: 15000,
    travelAndTransit: 5000,
    initialSetupReserve: 10000,
    totalNonRecoverableCost: 55000,
    totalDay1CashRequired: 160000,
    totalMovingOutlay: 160000,
    assumptions: {
      depositRule: '4 months',
      brokerageRule: '1 month',
      movingDistanceTier: 'Standard',
      setupRule: 'Standard setup reserve',
      recoverableNote: 'Security and utility deposits are refundable.',
    },
    ...overrides,
  };
}

function makeBreakdown(overrides: Partial<ExpenseBreakdown> = {}): ExpenseBreakdown {
  return {
    rent: 25000,
    food: 10000,
    trans: 5000,
    util: 3000,
    net: 1000,
    pers: 3000,
    ent: 3000,
    oth: 2000,
    ...overrides,
  };
}

function callVerdict(opts: {
  currentTakeHome?: number;
  currentLiving?: number;
  commitments?: number;
  projectedTakeHome?: number;
  projectedLiving?: number;
  movingCosts?: MovingCostBreakdown;
  expenseBreakdown?: ExpenseBreakdown;
  effectiveMin?: number | null;
  isFullyRemote?: boolean;
  durationApplicable?: boolean;
  maxAcceptableCommute?: number;
  availableFunds?: number | null;
  bufferPreference?: RelocationState['emergencyBufferPreference'];
}) {
  const moving = opts.movingCosts ?? makeMovingCosts();
  const core = computeFinancialCore({
    currentTakeHome: opts.currentTakeHome ?? 90000,
    currentLiving: opts.currentLiving ?? 40000,
    commitments: opts.commitments ?? 10000,
    projectedTakeHome: opts.projectedTakeHome ?? 140000,
    projectedLiving: opts.projectedLiving ?? 52000,
    refundableDeposit: moving.securityDeposit,
    refundableUtilityDeposit: moving.refundableUtilityDeposit,
    nonRefundableCost: moving.totalNonRecoverableCost,
    totalUpfrontCashOverride: moving.totalDay1CashRequired,
  });
  return calculateRelocationVerdict({
    originCity: 'Pune',
    destCityName: 'Bengaluru',
    neighbourhoodName: 'HSR Layout',
    workplaceName: 'Outer Ring Road',
    core,
    expenseBreakdown: opts.expenseBreakdown ?? makeBreakdown(),
    movingCosts: moving,
    commute: {
      effectiveMin: opts.effectiveMin === undefined ? 30 : opts.effectiveMin,
      roadKm: 8,
      isFullyRemote: opts.isFullyRemote ?? false,
      durationApplicable: opts.durationApplicable ?? !(opts.isFullyRemote ?? false),
      isModeledFallback: false,
      maxAcceptableCommute: opts.maxAcceptableCommute ?? 45,
    },
    availableFunds: opts.availableFunds,
    bufferPreference: opts.bufferPreference,
    salaryIsEstimated: false,
    hasManualExpenseOverrides: false,
    hasAppliedScenario: false,
  });
}

// 1. Strong positive savings improvement
test('strong positive savings improvement yields highly_favourable attractiveness', () => {
  // Current savings = 90k - 40k - 10k = 40k. Dest = 140k - 52k - 10k = 78k (+38k/mo, 56% rate, 1.4 mo recovery, 30 min commute)
  const v = callVerdict({});
  assert.equal(v.modelVersion, VERDICT_MODEL_VERSION);
  assert.equal(v.attractivenessStatus, 'highly_favourable');
  assert.equal(v.attractivenessTone, 'favourable');
  assert.equal(v.pillars.surplus.status, 'pass');
  assert.equal(v.pillars.savingsRate.status, 'pass');
  assert.equal(v.pillars.liquidity.status, 'pass');
  assert.equal(v.pillars.commute.status, 'pass');
  assert.ok(v.economicPaybackMonths !== null && v.economicPaybackMonths > 0);
});

// 2. Zero savings improvement never described as growth
test('zero savings improvement reports no change and no recovery without claiming growth', () => {
  const v = callVerdict({
    currentTakeHome: 100000,
    currentLiving: 40000,
    commitments: 10000,
    projectedTakeHome: 112000,
    projectedLiving: 52000,
  });
  assert.equal(v.savingsDeltaMonthly, 0);
  assert.equal(v.pillars.surplus.status, 'warning');
  assert.equal(v.pillars.surplus.metric, '₹0/mo');
  assert.ok(v.pillars.surplus.detail.toLowerCase().includes('no change'));
  assert.ok(!v.pillars.surplus.detail.toLowerCase().includes('growth'));
  assert.equal(v.economicPaybackMonths, null);
  assert.equal(v.pillars.liquidity.metric, 'No recovery');
});

// 3. Negative savings improvement & higher salary with lower savings
test('higher salary with lower savings produces financially_challenging with accurate cause', () => {
  const v = callVerdict({
    currentTakeHome: 90000,
    currentLiving: 30000,
    commitments: 10000,
    projectedTakeHome: 105000,
    projectedLiving: 60000, // savings drop from 50k to 35k (-15k/mo)
  });
  assert.equal(v.attractivenessStatus, 'financially_challenging');
  assert.ok(v.headline.toLowerCase().includes('salary increases'));
  assert.equal(v.pillars.surplus.status, 'fail');
  assert.equal(v.economicPaybackMonths, null);
  assert.notEqual(v.economicPaybackMonths, 999);
});

// 4. Negative projected monthly surplus -> high_financial_risk
test('negative projected monthly surplus triggers high_financial_risk regardless of available funds', () => {
  const v = callVerdict({
    currentTakeHome: 80000,
    currentLiving: 40000,
    commitments: 20000,
    projectedTakeHome: 75000,
    projectedLiving: 70000, // -15k/mo shortfall!
    availableFunds: 500000, // plenty of cash must NOT rescue financial attractiveness!
    bufferPreference: { mode: 'amount', amount: 150000 },
  });
  assert.equal(v.destSavings, -15000);
  assert.equal(v.attractivenessStatus, 'high_financial_risk');
  assert.equal(v.cashReadiness.status, 'ready'); // independent Dimension B!
});

// 5. Zero-income / missing salary yields incomplete assessment (never favourable/balanced)
test('zero destination take-home income yields incomplete assessment with unassessed savings rate', () => {
  const v = callVerdict({
    projectedTakeHome: 0,
    projectedLiving: 40000,
  });
  assert.equal(v.attractivenessStatus, 'incomplete');
  assert.equal(v.attractivenessTone, 'unavailable');
  assert.equal(v.destSavingsRate, null);
  assert.equal(v.pillars.savingsRate.status, 'unassessed');
  assert.equal(v.pillars.savingsRate.metric, 'Unavailable');

  const incompleteState = makeBaseState({
    salaryInputMode: 'manual_take_home',
    manualMonthlyTakeHome: 0,
    sal: 0,
    annualLpa: 0,
  });
  const fin = computeRelocationFinancials(incompleteState);
  assert.equal(fin.verdict, null);
  assert.equal(fin.verdictTone, null);
});

// 6. Financial commitments affecting savings are properly attributed (not blamed on living expenses)
test('fixed commitments larger than living expenses are attributed as primary driver', () => {
  const v = callVerdict({
    currentTakeHome: 120000,
    currentLiving: 30000,
    commitments: 60000, // EMIs larger than living expenses
    projectedTakeHome: 125000,
    projectedLiving: 35000, // savings = 30k (24% rate)
  });
  assert.equal(v.pillars.savingsRate.status, 'warning');
  assert.ok(v.pillars.savingsRate.detail.toLowerCase().includes('fixed financial commitments'));
});

// 7. Zero non-refundable moving expenses -> ₹0 to recover (even when savings delta <= 0)
test('zero non-refundable moving expenses reports no non-refundable expenses to recover', () => {
  const zeroSunk = makeMovingCosts({
    brokerageFee: 0,
    moversPackers: 0,
    travelAndTransit: 0,
    initialSetupReserve: 0,
    totalNonRecoverableCost: 0,
    totalDay1CashRequired: 105000, // only refundable deposit
  });
  const v = callVerdict({
    currentTakeHome: 100000,
    currentLiving: 40000,
    commitments: 10000,
    projectedTakeHome: 100000,
    projectedLiving: 40000,
    movingCosts: zeroSunk,
  });
  assert.equal(v.economicPaybackMonths, 0);
  assert.equal(v.pillars.liquidity.status, 'pass');
  assert.equal(v.pillars.liquidity.metric, '₹0 to recover');
  assert.ok(v.paybackStatusText.toLowerCase().includes('no non-refundable relocation expenses'));
});

// 8. Positive recovery period & refundable deposit separation
test('recovery period uses non-refundable expenses only and excludes refundable deposit', () => {
  const moving = makeMovingCosts({
    securityDeposit: 200000,
    refundableUtilityDeposit: 10000,
    totalRecoverableCapital: 210000,
    totalNonRecoverableCost: 50000,
    totalDay1CashRequired: 260000,
  });
  // Monthly savings gain = 25,000 -> economic recovery = 50,000 / 25,000 = 2.0 months (NOT 260k/25k)
  const v = callVerdict({
    currentTakeHome: 90000,
    currentLiving: 40000,
    commitments: 0,
    projectedTakeHome: 115000,
    projectedLiving: 40000,
    movingCosts: moving,
  });
  assert.equal(v.economicPaybackMonths, 2);
  assert.equal(v.cashReadiness.totalRecoverableCapital, 210000);
  assert.equal(v.cashReadiness.nonRefundableCost, 50000);
  assert.ok(v.cashReadiness.depositDisclosure.toLowerCase().includes('not a permanent financial loss'));
});

// 9. Fully remote commute classification & missing commute information
test('fully remote marks commute as not_applicable and missing commute as unassessed', () => {
  const remote = callVerdict({ isFullyRemote: true, durationApplicable: false });
  assert.equal(remote.pillars.commute.status, 'not_applicable');
  assert.equal(remote.pillars.commute.metric, 'Not applicable (remote)');
  assert.equal(remote.attractivenessStatus, 'highly_favourable');

  const missing = callVerdict({ effectiveMin: null, isFullyRemote: false, durationApplicable: true });
  assert.equal(missing.pillars.commute.status, 'unassessed');
  assert.equal(missing.pillars.commute.metric, 'Unassessed');
});

// 10. Commute exceeding tolerance triggers favourable_tradeoffs when surplus is strong
test('strong savings gain with unacceptable commute yields favourable_tradeoffs', () => {
  const v = callVerdict({ effectiveMin: 75, maxAcceptableCommute: 45 });
  assert.equal(v.pillars.surplus.status, 'pass');
  assert.equal(v.pillars.commute.status, 'fail');
  assert.equal(v.attractivenessStatus, 'favourable_tradeoffs');
  assert.ok(v.headline.toLowerCase().includes('commute'));
  assert.ok(v.recommendations.some((r) => r.id === 'evaluate-hybrid'));
});

// 11. Cash readiness cases: unknown, ₹0, below, exact, limited buffer, covered
test('cash readiness distinguishes unknown, zero, shortfall, exact match, limited buffer, and ready', () => {
  const moving = makeMovingCosts({ totalDay1CashRequired: 160000 });
  const baseArgs = {
    movingCosts: moving,
    expenseBreakdown: makeBreakdown(),
    totalLivingExpenses: 52000,
    commitments: 10000,
    totalUpfrontCash: 160000,
    refundableDeposit: 100000,
    refundableUtilityDeposit: 5000,
    nonRefundableCost: 55000,
  };

  // Unknown (not provided)
  const unk = evaluateCashReadiness({ ...baseArgs, availableFunds: undefined });
  assert.equal(unk.status, 'unknown');
  assert.equal(unk.availableFunds, null);
  assert.equal(unk.fundingShortfall, null);

  // Legitimate ₹0
  const zero = evaluateCashReadiness({ ...baseArgs, availableFunds: 0 });
  assert.equal(zero.status, 'shortfall');
  assert.equal(zero.availableFunds, 0);
  assert.equal(zero.fundingShortfall, 160000);
  assert.equal(zero.remainingAfterUpfront, -160000);

  // Below requirement
  const low = evaluateCashReadiness({ ...baseArgs, availableFunds: 100000 });
  assert.equal(low.status, 'shortfall');
  assert.equal(low.fundingShortfall, 60000);
  assert.equal(low.remainingAfterUpfront, -60000);

  // Exact match, no buffer preference -> covered, buffer NOT assessed
  const exact = evaluateCashReadiness({ ...baseArgs, availableFunds: 160000 });
  assert.equal(exact.status, 'ready');
  assert.equal(exact.fundingShortfall, 0);
  assert.equal(exact.remainingAfterUpfront, 0);
  assert.equal(exact.bufferAssessed, false);
  assert.ok(exact.detail.toLowerCase().includes('not been assessed'));

  // Covers upfront, below fixed amount buffer -> limited_buffer
  const limited = evaluateCashReadiness({
    ...baseArgs,
    availableFunds: 200000,
    bufferPreference: { mode: 'amount', amount: 100000 },
  });
  assert.equal(limited.status, 'limited_buffer');
  assert.equal(limited.remainingAfterUpfront, 40000);
  assert.equal(limited.bufferShortfall, 60000);

  // Covers upfront + months-based buffer -> ready
  // essential = 25000 + round(10000*0.75) + 5000 + 3000 + 10000 = 50500; 2 months = 101000
  const covered = evaluateCashReadiness({
    ...baseArgs,
    availableFunds: 270000,
    bufferPreference: { mode: 'months', months: 2 },
  });
  assert.equal(covered.status, 'ready');
  assert.equal(covered.bufferAssessed, true);
  assert.equal(covered.bufferTargetAmount, 101000);
  assert.equal(covered.bufferShortfall, 0);
  assert.equal(covered.bufferRemainingDelta, 9000);
});

// 12. Input validation strictly rejects negative and non-finite funds/buffer without clamping
test('parseAvailableFundsInput and parseEmergencyBufferInput validate strictly', () => {
  assert.deepEqual(parseAvailableFundsInput(''), { valid: true, value: undefined, error: null });
  assert.deepEqual(parseAvailableFundsInput('0'), { valid: true, value: 0, error: null });
  assert.deepEqual(parseAvailableFundsInput('150000'), { valid: true, value: 150000, error: null });
  assert.equal(parseAvailableFundsInput('-100').valid, false);
  assert.equal(parseAvailableFundsInput('Infinity').valid, false);
  assert.equal(parseAvailableFundsInput('abc').valid, false);

  assert.deepEqual(parseEmergencyBufferInput('months', ''), {
    valid: true,
    value: { mode: 'none' },
    error: null,
  });
  assert.deepEqual(parseEmergencyBufferInput('months', '3'), {
    valid: true,
    value: { mode: 'months', months: 3 },
    error: null,
  });
  assert.equal(parseEmergencyBufferInput('months', '-1').valid, false);
  assert.equal(parseEmergencyBufferInput('months', '40').valid, false);
  assert.equal(parseEmergencyBufferInput('amount', '-5000').valid, false);
});

// 13. Financially favourable relocation with funding shortfall stays highly_favourable
test('financially favourable move with funding shortfall preserves both signals separately', () => {
  const v = callVerdict({ availableFunds: 50000 });
  assert.equal(v.attractivenessStatus, 'highly_favourable');
  assert.equal(v.cashReadiness.status, 'shortfall');
  assert.equal(v.cashReadiness.fundingShortfall, 110000);
  assert.ok(v.rationale.toLowerCase().includes('funding shortfall'));
  assert.ok(v.recommendations.some((r) => r.id === 'build-relocation-funds'));
});

// 14. Threshold boundary conditions
test('verdict thresholds behave cleanly at exact boundary values', () => {
  // Surplus exactly at strongMonthlyGain (12,000) -> pass
  const atGain = callVerdict({
    currentTakeHome: 100000,
    currentLiving: 40000,
    commitments: 0,
    projectedTakeHome: 112000,
    projectedLiving: 40000,
  });
  assert.equal(atGain.savingsDeltaMonthly, VERDICT_THRESHOLDS.surplus.strongMonthlyGain);
  assert.equal(atGain.pillars.surplus.status, 'pass');

  // Surplus just below (-5001) -> financially_challenging
  const belowLoss = callVerdict({
    currentTakeHome: 100000,
    currentLiving: 40000,
    commitments: 0,
    projectedTakeHome: 94999,
    projectedLiving: 40000,
  });
  assert.equal(belowLoss.attractivenessStatus, 'financially_challenging');

  // Recovery exactly at 6 months -> pass
  const moving6 = makeMovingCosts({ totalNonRecoverableCost: 72000, totalDay1CashRequired: 172000 });
  const at6 = callVerdict({
    currentTakeHome: 100000,
    currentLiving: 40000,
    commitments: 0,
    projectedTakeHome: 112000,
    projectedLiving: 40000,
    movingCosts: moving6,
  });
  assert.equal(at6.economicPaybackMonths, 6);
  assert.equal(at6.pillars.liquidity.status, 'pass');

  // Commute exactly at max tolerance -> pass
  const atMax = callVerdict({ effectiveMin: 45, maxAcceptableCommute: 45 });
  assert.equal(atMax.pillars.commute.status, 'pass');
  // Commute 1 min over -> warning
  const over1 = callVerdict({ effectiveMin: 46, maxAcceptableCommute: 45 });
  assert.equal(over1.pillars.commute.status, 'warning');
  // Commute 16 min over -> fail
  const over16 = callVerdict({ effectiveMin: 61, maxAcceptableCommute: 45 });
  assert.equal(over16.pillars.commute.status, 'fail');
});

// 15. Available funds / buffer changes do NOT invalidate applied What-if scenario
test('updating availableSavings or emergencyBufferPreference keeps appliedScenario intact', () => {
  const base = makeBaseState();
  const baseFin = computeRelocationFinancials(base);
  const scenario: AppliedScenario = {
    officeDays: 0,
    baselineOfficeDays: 3,
    housingMode: 'current',
    housingLabel: '1 BHK Independent',
    annualRentIncreasePct: 0,
    investmentReturnRate: 0,
    adjustedRent: baseFin.baseline.expenseBreakdown.rent,
    adjustedCommute: 0,
    adjustedUtilities: baseFin.baseline.expenseBreakdown.util,
    adjustedMonthlyExpenses: baseFin.baseline.core.projectedLiving - baseFin.baseline.expenseBreakdown.trans,
    adjustedMonthlySavings: baseFin.baseline.core.projectedSavings + baseFin.baseline.expenseBreakdown.trans,
    adjustedSavingsRate: 30,
    adjustedDay1Cash: baseFin.baseline.movingCosts.totalDay1CashRequired,
    adjustedNonRecoverableCost: baseFin.baseline.movingCosts.totalNonRecoverableCost,
    adjustedDeposit: baseFin.baseline.movingCosts.securityDeposit,
    wealth1Yr: 500000,
    wealth3Yr: 1500000,
    monthlyDelta: baseFin.baseline.expenseBreakdown.trans,
    appliedAt: '2026-12-20T00:00:00.000Z',
  };
  const withScenario = { ...base, appliedScenario: scenario };

  const updated = applyStateUpdateWithInvalidation(withScenario, {
    availableSavings: 200000,
    emergencyBufferPreference: { mode: 'months', months: 3 },
  });
  assert.ok(updated.appliedScenario, 'Changing funds/buffer must NOT clear applied What-if scenario');
  assert.equal(updated.scenarioInvalidatedNotice ?? null, null);
  assert.equal(updated.availableSavings, 200000);
});

// 16. Legacy verdict preservation & explicit model check
test('legacy verdict snapshot is flagged without silently erasing historical label', () => {
  const legacyState = makeBaseState({
    verdictModelVersion: 'legacy-v1',
    legacyVerdictSnapshot: {
      status: 'marginal_gain',
      badgeLabel: 'Balanced outcome',
      headline: 'Original legacy headline',
      rationale: 'Original legacy rationale',
    },
    availableSavings: undefined,
  });
  assert.equal(isCurrentVerdictModel(legacyState.verdictModelVersion), false);
  const fin = computeRelocationFinancials(legacyState);
  assert.equal(fin.hasLegacyVerdict, true);
  assert.equal(fin.legacyVerdictLabel, 'Balanced outcome');
  assert.equal(fin.verdict?.cashReadiness.status, 'unknown');
});

// 17. Applied scenario recalculates verdict & commute consistently vs baseline
test('applied remote scenario recalculates verdict commute pillar to not_applicable', () => {
  const base = makeBaseState({ officeDaysPerWeek: 5 });
  const baseFin = computeRelocationFinancials(base);
  const remoteScenario: AppliedScenario = {
    officeDays: 0,
    baselineOfficeDays: 5,
    housingMode: 'current',
    housingLabel: '1 BHK Independent',
    annualRentIncreasePct: 0,
    investmentReturnRate: 0,
    adjustedRent: baseFin.baseline.expenseBreakdown.rent,
    adjustedCommute: 0,
    adjustedUtilities: baseFin.baseline.expenseBreakdown.util,
    adjustedMonthlyExpenses: baseFin.baseline.core.projectedLiving - baseFin.baseline.expenseBreakdown.trans,
    adjustedMonthlySavings: baseFin.baseline.core.projectedSavings + baseFin.baseline.expenseBreakdown.trans,
    adjustedSavingsRate: 30,
    adjustedDay1Cash: baseFin.baseline.movingCosts.totalDay1CashRequired,
    adjustedNonRecoverableCost: baseFin.baseline.movingCosts.totalNonRecoverableCost,
    adjustedDeposit: baseFin.baseline.movingCosts.securityDeposit,
    wealth1Yr: 500000,
    wealth3Yr: 1500000,
    monthlyDelta: baseFin.baseline.expenseBreakdown.trans,
    appliedAt: '2026-12-20T00:00:00.000Z',
  };
  const withRemote = computeRelocationFinancials({ ...base, appliedScenario: remoteScenario });
  assert.equal(withRemote.verdict?.pillars.commute.status, 'not_applicable');
  // Baseline remains unchanged (temporary isolation preserved)
  assert.notEqual(baseFin.verdict?.pillars.commute.status, 'not_applicable');
});

// 18. Cross-screen consistency & PDF export with Cash Readiness + Recommendations
test('verdict and cash readiness remain identical across engine, storage, evaluateRelocationVerdict, and PDF', () => {
  const state = makeBaseState({
    savedPlanId: 'p2f-sync',
    availableSavings: 220000,
    emergencyBufferPreference: { mode: 'amount', amount: 150000 },
  });
  const fin = computeRelocationFinancials(state);
  const scored = calculateNeighbourhoods(state.city, state.wp, state, new Map());
  const chosen = getChosenNeighbourhood(state, scored);
  const moving = calculateMovingCosts(state.from, state.city, chosen.x.e.rent, state.prop, state);
  const direct = evaluateRelocationVerdict(state.city, chosen, state, moving);

  assert.equal(direct.attractivenessStatus, fin.verdict?.attractivenessStatus);
  assert.equal(direct.cashReadiness.status, fin.verdict?.cashReadiness.status);

  const memoryStorage = { getItem: () => null };
  const loaded = loadWorkspacePlans(state, memoryStorage);
  const summary = loaded.completedPlans.find((p) => p.id === 'p2f-sync');
  assert.ok(summary);
  assert.equal(summary.verdictLabel, fin.verdictLabel);
  assert.equal(summary.cashReadinessStatus, fin.verdict?.cashReadiness.status);
  assert.equal(summary.cashReadinessLabel, fin.verdict?.cashReadiness.label);

  const details = deriveDetailedPlanMetrics(summary);
  assert.equal(details.verdictModelVersion, VERDICT_MODEL_VERSION);
  assert.equal(details.cashReadinessStatus, fin.verdict?.cashReadiness.status);
  assert.equal(details.availableFunds, 220000);

  const payload = buildBlueprintPdfPayload(state, fin);
  assert.equal(payload.verdictLabel, fin.verdictLabel);
  assert.equal(payload.cashReadiness?.status, fin.verdict?.cashReadiness.status);
  assert.ok(payload.recommendations && payload.recommendations.length > 0);
  const pdf = generateBlueprintPdf(payload);
  assert.ok(pdf.blob.size > 500);
  assert.ok(pdf.filename.endsWith('.pdf'));
});
