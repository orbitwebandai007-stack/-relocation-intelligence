import {
  EmergencyBufferPreference,
  ExpenseBreakdown,
  MovingCostBreakdown,
  RelocationVerdict,
  VerdictPillar,
} from '../types';
import {
  FinancialCoreMetrics,
  formatDisplayRate,
} from './financialCore';

export const VERDICT_MODEL_VERSION = 'verdict-v3';

/**
 * Centralised Worthwhile decision heuristics for evaluating relocation verdicts.
 *
 * IMPORTANT: These thresholds are product decision heuristics used to provide
 * consistent, interpretable guidance. They are NOT scientifically validated or
 * universally accepted financial standards.
 */
export const VERDICT_THRESHOLDS = {
  surplus: {
    strongMonthlyGain: 12000, // INR/mo additional savings for "pass"
    challengingMonthlyLoss: -5000, // INR/mo reduction triggering challenging risk
  },
  savingsRate: {
    strongPct: 28, // % of projected take-home (rounded integer boundary)
    adequatePct: 18, // % of projected take-home (rounded integer boundary)
  },
  recovery: {
    fastMonths: 6, // non-refundable cost / additional monthly savings
    moderateMonths: 14,
  },
  commute: {
    warningOverToleranceMin: 15, // minutes above user's stated tolerance
  },
  overall: {
    highlyFavourableMinPass: 3, // out of 4 pillars (or 2+ of 3 with strong surplus if remote)
    challengingMinFail: 2, // excluding not_applicable / unassessed
  },
} as const;

export type FinancialAttractivenessStatus =
  | 'highly_favourable'
  | 'favourable_tradeoffs'
  | 'marginal_gain'
  | 'financially_challenging'
  | 'high_financial_risk'
  | 'incomplete';

export type VerdictTone = 'favourable' | 'balanced' | 'challenging' | 'unavailable';

export type CashReadinessStatus =
  | 'ready'
  | 'limited_buffer'
  | 'shortfall'
  | 'unknown';

export type PillarStatus =
  | 'pass'
  | 'warning'
  | 'fail'
  | 'not_applicable'
  | 'unassessed';

export interface CashReadinessAssessment {
  status: CashReadinessStatus;
  label: string;
  headline: string;
  detail: string;
  availableFunds: number | null; // null = unknown (never coerced to 0)
  totalUpfrontCash: number;
  refundableDeposit: number;
  refundableUtilityDeposit: number;
  totalRecoverableCapital: number;
  nonRefundableCost: number;
  fundingShortfall: number | null; // null if availableFunds unknown
  remainingAfterUpfront: number | null; // negative when shortfall exists
  bufferPreference: EmergencyBufferPreference;
  bufferAssessed: boolean;
  bufferTargetAmount: number | null;
  bufferShortfall: number | null;
  bufferRemainingDelta: number | null; // remainingAfterUpfront - bufferTargetAmount
  essentialMonthlyExpenses: number;
  bufferExpenseBasisNote: string;
  upfrontScopeDisclosure: string;
  depositDisclosure: string;
}

export interface VerdictRecommendation {
  id: string;
  title: string;
  detail: string;
  targetScreen?: number;
  actionLabel?: string;
}

export interface EvaluatedRelocationVerdict extends RelocationVerdict {
  modelVersion: string;
  attractivenessStatus: FinancialAttractivenessStatus;
  attractivenessTone: VerdictTone;
  attractivenessLabel: string;
  cashReadiness: CashReadinessAssessment;
  advantages: string[];
  tradeOffs: string[];
  mostSignificantAdvantage: string;
  mostSignificantTradeOff: string;
  recommendations: VerdictRecommendation[];
  heuristicNote: string;
}

export interface VerdictInputValidation<T> {
  valid: boolean;
  value: T | undefined;
  error: string | null;
}

function inr(amount: number): string {
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded).toLocaleString('en-IN');
  return rounded < 0 ? `−₹${abs}` : `₹${abs}`;
}

function signedInr(amount: number): string {
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded).toLocaleString('en-IN');
  if (rounded > 0) return `+₹${abs}`;
  if (rounded < 0) return `−₹${abs}`;
  return '₹0';
}

/**
 * Validates optional user-provided available relocation funds.
 * - Blank / null / undefined -> unknown (`undefined`), NOT `0`.
 * - Legitimate `0` -> `{ valid: true, value: 0 }`.
 * - Negative / NaN / Infinity / non-numeric -> invalid.
 */
export function parseAvailableFundsInput(raw: unknown): VerdictInputValidation<number> {
  if (raw === undefined || raw === null) {
    return { valid: true, value: undefined, error: null };
  }
  if (typeof raw === 'string') {
    const trimmed = raw.replace(/,/g, '').trim();
    if (trimmed === '') {
      return { valid: true, value: undefined, error: null };
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      return {
        valid: false,
        value: undefined,
        error: 'Enter a valid amount for available relocation funds.',
      };
    }
    if (parsed < 0) {
      return {
        valid: false,
        value: undefined,
        error: 'Available relocation funds cannot be negative.',
      };
    }
    return { valid: true, value: Math.round(parsed), error: null };
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return {
        valid: false,
        value: undefined,
        error: 'Enter a valid amount for available relocation funds.',
      };
    }
    if (raw < 0) {
      return {
        valid: false,
        value: undefined,
        error: 'Available relocation funds cannot be negative.',
      };
    }
    return { valid: true, value: Math.round(raw), error: null };
  }
  return {
    valid: false,
    value: undefined,
    error: 'Enter a valid amount for available relocation funds.',
  };
}

/**
 * Validates optional emergency buffer preference (monetary amount OR months of essential expenses).
 */
export function parseEmergencyBufferInput(
  mode: EmergencyBufferPreference['mode'],
  rawValue: unknown
): VerdictInputValidation<EmergencyBufferPreference> {
  if (mode === 'none') {
    return { valid: true, value: { mode: 'none' }, error: null };
  }
  if (rawValue === undefined || rawValue === null) {
    return { valid: true, value: { mode: 'none' }, error: null };
  }
  const str = typeof rawValue === 'string' ? rawValue.replace(/,/g, '').trim() : String(rawValue);
  if (str === '') {
    return { valid: true, value: { mode: 'none' }, error: null };
  }
  const num = Number(str);
  if (!Number.isFinite(num)) {
    return {
      valid: false,
      value: undefined,
      error:
        mode === 'months'
          ? 'Enter a valid number of months for your emergency buffer.'
          : 'Enter a valid amount for your emergency buffer.',
    };
  }
  if (num < 0) {
    return {
      valid: false,
      value: undefined,
      error: 'Emergency buffer cannot be negative.',
    };
  }
  if (mode === 'months') {
    if (num > 36) {
      return {
        valid: false,
        value: undefined,
        error: 'Emergency buffer months must be between 0 and 36.',
      };
    }
    return {
      valid: true,
      value: { mode: 'months', months: Number(num.toFixed(1)) },
      error: null,
    };
  }
  return {
    valid: true,
    value: { mode: 'amount', amount: Math.round(num) },
    error: null,
  };
}

export function normalizeEmergencyBufferPreference(
  pref?: EmergencyBufferPreference | null
): EmergencyBufferPreference {
  if (!pref || pref.mode === 'none') return { mode: 'none' };
  if (pref.mode === 'amount') {
    if (typeof pref.amount === 'number' && Number.isFinite(pref.amount) && pref.amount >= 0) {
      return { mode: 'amount', amount: Math.round(pref.amount) };
    }
    return { mode: 'none' };
  }
  if (pref.mode === 'months') {
    if (
      typeof pref.months === 'number' &&
      Number.isFinite(pref.months) &&
      pref.months >= 0 &&
      pref.months <= 36
    ) {
      return { mode: 'months', months: pref.months };
    }
    return { mode: 'none' };
  }
  return { mode: 'none' };
}

export function areEmergencyBufferPreferencesEqual(
  a?: EmergencyBufferPreference | null,
  b?: EmergencyBufferPreference | null
): boolean {
  const na = normalizeEmergencyBufferPreference(a);
  const nb = normalizeEmergencyBufferPreference(b);
  if (na.mode !== nb.mode) return false;
  if (na.mode === 'amount' && nb.mode === 'amount') return na.amount === nb.amount;
  if (na.mode === 'months' && nb.mode === 'months') return na.months === nb.months;
  return true;
}

export function mapAttractivenessStatusToMeta(
  status: FinancialAttractivenessStatus
): { tone: VerdictTone; label: string } {
  switch (status) {
    case 'highly_favourable':
      return { tone: 'favourable', label: 'Highly favourable' };
    case 'favourable_tradeoffs':
      return { tone: 'balanced', label: 'Favourable with trade-offs' };
    case 'marginal_gain':
      return { tone: 'balanced', label: 'Marginal improvement' };
    case 'financially_challenging':
      return { tone: 'challenging', label: 'Financially challenging' };
    case 'high_financial_risk':
      return { tone: 'challenging', label: 'High financial risk' };
    case 'incomplete':
    default:
      return { tone: 'unavailable', label: 'Incomplete assessment' };
  }
}

export function isCurrentVerdictModel(version?: string | null): boolean {
  return version === VERDICT_MODEL_VERSION;
}

export interface CashReadinessInput {
  availableFunds?: number | null;
  bufferPreference?: EmergencyBufferPreference | null;
  movingCosts: MovingCostBreakdown;
  expenseBreakdown?: ExpenseBreakdown | null;
  totalLivingExpenses: number;
  commitments: number;
  /** Optional explicit overrides matching financialCore totals (e.g., applied scenario) */
  totalUpfrontCash: number;
  refundableDeposit: number;
  refundableUtilityDeposit: number;
  nonRefundableCost: number;
}

/**
 * Pure, independent Cash Readiness evaluator (Dimension B).
 * Never uses hypothetical investment returns or assumes unknown funds equal ₹0.
 */
export function evaluateCashReadiness(input: CashReadinessInput): CashReadinessAssessment {
  const availableCheck = parseAvailableFundsInput(input.availableFunds);
  const availableFunds =
    availableCheck.valid && availableCheck.value !== undefined
      ? availableCheck.value
      : null;

  const bufferPreference = normalizeEmergencyBufferPreference(input.bufferPreference);
  const totalUpfrontCash = Math.max(0, Math.round(input.totalUpfrontCash));
  const refundableDeposit = Math.max(0, Math.round(input.refundableDeposit));
  const refundableUtilityDeposit = Math.max(0, Math.round(input.refundableUtilityDeposit));
  const totalRecoverableCapital = refundableDeposit + refundableUtilityDeposit;
  const nonRefundableCost = Math.max(0, Math.round(input.nonRefundableCost));

  const hasItemizedExpenses = Boolean(input.expenseBreakdown);
  const essentialMonthlyExpenses = hasItemizedExpenses && input.expenseBreakdown
    ? Math.max(
        0,
        Math.round(
          input.expenseBreakdown.rent +
            Math.round(input.expenseBreakdown.food * 0.75) +
            input.expenseBreakdown.trans +
            input.expenseBreakdown.util +
            Math.max(0, input.commitments)
        )
      )
    : Math.max(0, Math.round(input.totalLivingExpenses + Math.max(0, input.commitments)));

  const bufferExpenseBasisNote = hasItemizedExpenses
    ? 'Worthwhile planning heuristic (not a universal standard): estimated essential monthly expenses include rent, 75% of food, commute/transport, utilities, and fixed financial commitments. Excluded: 25% of food (discretionary dining estimate), internet/mobile, personal care, entertainment, and household misc. Actual essential expenses vary by household.'
    : 'Worthwhile planning heuristic (not a universal standard): essential expenses cannot be separated from discretionary spending here, so the buffer uses total monthly living expenses plus fixed commitments. Actual essential expenses vary by household.';

  const upfrontScopeDisclosure =
    'Includes refundable rental & utility deposits, brokerage, moving, travel, and setup costs. Excludes first-month recurring rent, first-month living expenses, and other unrecorded initial expenses.';

  const depositDisclosure =
    totalRecoverableCapital > 0
      ? `${inr(totalRecoverableCapital)} in refundable deposits is temporarily locked capital, not a permanent financial loss.`
      : 'No refundable deposit capital is currently modeled for this move.';

  const bufferAssessed = bufferPreference.mode !== 'none';
  const bufferTargetAmount =
    bufferPreference.mode === 'amount'
      ? bufferPreference.amount
      : bufferPreference.mode === 'months'
      ? Math.round(essentialMonthlyExpenses * bufferPreference.months)
      : null;

  if (availableFunds === null) {
    return {
      status: 'unknown',
      label: 'Cash readiness unknown',
      headline: 'Available relocation funds have not been provided',
      detail: `You need an estimated ${inr(totalUpfrontCash)} upfront (${inr(
        totalRecoverableCapital
      )} refundable deposits and ${inr(
        nonRefundableCost
      )} non-refundable expenses). Add your accessible relocation funds in Step 03 to assess readiness.`,
      availableFunds: null,
      totalUpfrontCash,
      refundableDeposit,
      refundableUtilityDeposit,
      totalRecoverableCapital,
      nonRefundableCost,
      fundingShortfall: null,
      remainingAfterUpfront: null,
      bufferPreference,
      bufferAssessed,
      bufferTargetAmount,
      bufferShortfall: null,
      bufferRemainingDelta: null,
      essentialMonthlyExpenses,
      bufferExpenseBasisNote,
      upfrontScopeDisclosure,
      depositDisclosure,
    };
  }

  const remainingAfterUpfront = availableFunds - totalUpfrontCash;
  const fundingShortfall = Math.max(0, totalUpfrontCash - availableFunds);

  if (fundingShortfall > 0) {
    return {
      status: 'shortfall',
      label: 'Funding shortfall',
      headline: `Additional ${inr(fundingShortfall)} needed for upfront relocation costs`,
      detail: `Your accessible relocation funds (${inr(
        availableFunds
      )}) are ${inr(fundingShortfall)} below the estimated immediate requirement of ${inr(
        totalUpfrontCash
      )}.${
        bufferAssessed && bufferTargetAmount !== null && bufferTargetAmount > 0
          ? ` That leaves no room yet for your ${inr(bufferTargetAmount)} emergency buffer preference.`
          : ''
      }`,
      availableFunds,
      totalUpfrontCash,
      refundableDeposit,
      refundableUtilityDeposit,
      totalRecoverableCapital,
      nonRefundableCost,
      fundingShortfall,
      remainingAfterUpfront,
      bufferPreference,
      bufferAssessed,
      bufferTargetAmount,
      bufferShortfall:
        bufferAssessed && bufferTargetAmount !== null ? bufferTargetAmount : null,
      bufferRemainingDelta:
        bufferAssessed && bufferTargetAmount !== null
          ? remainingAfterUpfront - bufferTargetAmount
          : null,
      essentialMonthlyExpenses,
      bufferExpenseBasisNote,
      upfrontScopeDisclosure,
      depositDisclosure,
    };
  }

  if (bufferAssessed && bufferTargetAmount !== null) {
    const bufferRemainingDelta = remainingAfterUpfront - bufferTargetAmount;
    const bufferShortfall = Math.max(0, bufferTargetAmount - remainingAfterUpfront);
    if (bufferShortfall > 0) {
      return {
        status: 'limited_buffer',
        label: 'Estimated upfront costs covered (limited buffer)',
        headline: 'Estimated upfront costs are covered, but buffer falls below your target',
        detail: `Your funds cover the ${inr(
          totalUpfrontCash
        )} upfront requirement with ${inr(
          remainingAfterUpfront
        )} remaining—${inr(
          bufferShortfall
        )} below your ${inr(bufferTargetAmount)} emergency buffer preference.`,
        availableFunds,
        totalUpfrontCash,
        refundableDeposit,
        refundableUtilityDeposit,
        totalRecoverableCapital,
        nonRefundableCost,
        fundingShortfall: 0,
        remainingAfterUpfront,
        bufferPreference,
        bufferAssessed: true,
        bufferTargetAmount,
        bufferShortfall,
        bufferRemainingDelta,
        essentialMonthlyExpenses,
        bufferExpenseBasisNote,
        upfrontScopeDisclosure,
        depositDisclosure,
      };
    }

    return {
      status: 'ready',
      label: 'Estimated upfront costs covered',
      headline: 'Estimated upfront costs and your preferred emergency buffer are covered',
      detail: `Your accessible funds (${inr(
        availableFunds
      )}) cover the ${inr(
        totalUpfrontCash
      )} upfront requirement and your ${inr(
        bufferTargetAmount
      )} emergency buffer, with ${inr(bufferRemainingDelta)} left over.`,
      availableFunds,
      totalUpfrontCash,
      refundableDeposit,
      refundableUtilityDeposit,
      totalRecoverableCapital,
      nonRefundableCost,
      fundingShortfall: 0,
      remainingAfterUpfront,
      bufferPreference,
      bufferAssessed: true,
      bufferTargetAmount,
      bufferShortfall: 0,
      bufferRemainingDelta,
      essentialMonthlyExpenses,
      bufferExpenseBasisNote,
      upfrontScopeDisclosure,
      depositDisclosure,
    };
  }

  // Funds cover upfront requirement, no emergency buffer preference set
  return {
    status: 'ready',
    label: 'Estimated upfront costs covered',
    headline: 'Estimated upfront costs are covered; buffer not assessed',
    detail: `Your accessible funds (${inr(
      availableFunds
    )}) cover the ${inr(
      totalUpfrontCash
    )} upfront requirement with ${inr(
      remainingAfterUpfront
    )} remaining. Emergency buffer adequacy has not been assessed because no buffer preference was set.`,
    availableFunds,
    totalUpfrontCash,
    refundableDeposit,
    refundableUtilityDeposit,
    totalRecoverableCapital,
    nonRefundableCost,
    fundingShortfall: 0,
    remainingAfterUpfront,
    bufferPreference: { mode: 'none' },
    bufferAssessed: false,
    bufferTargetAmount: null,
    bufferShortfall: null,
    bufferRemainingDelta: null,
    essentialMonthlyExpenses,
    bufferExpenseBasisNote,
    upfrontScopeDisclosure,
    depositDisclosure,
  };
}

export interface VerdictEngineInput {
  originCity: string;
  destCityName: string;
  neighbourhoodName: string;
  workplaceName: string;
  core: FinancialCoreMetrics;
  expenseBreakdown: ExpenseBreakdown;
  movingCosts: MovingCostBreakdown;
  commute: {
    effectiveMin: number | null;
    roadKm: number | null;
    isFullyRemote: boolean;
    durationApplicable: boolean;
    isModeledFallback: boolean;
    maxAcceptableCommute: number;
  };
  availableFunds?: number | null;
  bufferPreference?: EmergencyBufferPreference | null;
  salaryIsEstimated: boolean;
  hasManualExpenseOverrides: boolean;
  hasAppliedScenario: boolean;
  appliedScenarioMonthlyDelta?: number;
}

/**
 * Pure, centralised relocation verdict engine (verdict-v2).
 * Reuses outputs from financialCore, commuteCalculator, and expenseCalculator
 * without independently recalculating salary, expenses, transport, or projections.
 */
export function calculateRelocationVerdict(
  input: VerdictEngineInput
): EvaluatedRelocationVerdict {
  const {
    originCity,
    destCityName,
    neighbourhoodName,
    workplaceName,
    core,
    expenseBreakdown,
    movingCosts,
    commute,
    availableFunds,
    bufferPreference,
    salaryIsEstimated,
    hasManualExpenseOverrides,
    hasAppliedScenario,
    appliedScenarioMonthlyDelta,
  } = input;

  const heuristicNote =
    'Verdict labels and pillar boundaries are Worthwhile decision heuristics for structured planning, not universal financial standards or advice.';

  const cashReadiness = evaluateCashReadiness({
    availableFunds,
    bufferPreference,
    movingCosts,
    expenseBreakdown,
    totalLivingExpenses: core.projectedLiving,
    commitments: core.commitments,
    totalUpfrontCash: core.totalUpfrontCash,
    refundableDeposit: core.refundableDeposit,
    refundableUtilityDeposit: core.refundableUtilityDeposit,
    nonRefundableCost: core.nonRefundableCost,
  });

  const currentSavings = core.currentSavings;
  const destSavings = core.projectedSavings;
  const savingsDeltaMonthly = core.additionalMonthlySavings;
  const netAnnualRelocationGain = core.annualSavingsDiff;
  const currentSavingsRate = core.currentSavingsRate;
  const destSavingsRate = core.projectedSavingsRate;
  const destSavingsRateLabel = formatDisplayRate(destSavingsRate);
  const effectiveNonRecoverable = core.nonRefundableCost;
  const effectiveDay1Cash = core.totalUpfrontCash;

  const takeHomeDelta = core.projectedTakeHome - core.currentTakeHome;
  const livingDelta = core.projectedLiving - core.currentLiving;
  const commitmentsSharePct =
    core.projectedTakeHome > 0
      ? Math.round((core.commitments / core.projectedTakeHome) * 100)
      : 0;
  const livingSharePct =
    core.projectedTakeHome > 0
      ? Math.round((core.projectedLiving / core.projectedTakeHome) * 100)
      : 0;

  // Correct non-refundable relocation expense recovery (no 999 / Infinity sentinels)
  const economicPaybackMonths =
    effectiveNonRecoverable === 0
      ? 0
      : savingsDeltaMonthly > 0
      ? +(effectiveNonRecoverable / savingsDeltaMonthly).toFixed(1)
      : null;

  const liquidityPaybackMonths =
    effectiveDay1Cash === 0
      ? 0
      : savingsDeltaMonthly > 0
      ? +(effectiveDay1Cash / savingsDeltaMonthly).toFixed(1)
      : null;

  const paybackStatusText =
    effectiveNonRecoverable === 0
      ? 'No non-refundable relocation expenses need to be recovered.'
      : savingsDeltaMonthly > 0 && economicPaybackMonths !== null
      ? `Simple recovery estimate: non-refundable expenses (${inr(
          effectiveNonRecoverable
        )}) are recovered in ~${economicPaybackMonths} months through additional monthly savings based on current monthly assumptions.${
          cashReadiness.totalRecoverableCapital > 0
            ? ` Refundable deposits (${inr(
                cashReadiness.totalRecoverableCapital
              )}) are excluded as temporarily locked capital.`
            : ''
        }`
      : 'No recovery through additional monthly savings under current monthly assumptions.';

  const emergencyFund3Months = Math.round(cashReadiness.essentialMonthlyExpenses * 3);
  const emergencyFund6Months = Math.round(cashReadiness.essentialMonthlyExpenses * 6);
  const safeRelocationRunwayRequired =
    effectiveDay1Cash + (cashReadiness.bufferTargetAmount ?? 0);
  const readinessGap = cashReadiness.fundingShortfall ?? 0;

  // Handle incomplete financial data cleanly — never invent favourable/balanced verdict
  if (core.projectedTakeHome <= 0 || !Number.isFinite(core.projectedTakeHome)) {
    const unavailablePillar: VerdictPillar = {
      label: 'Unavailable',
      status: 'unassessed',
      metric: 'Unavailable',
      detail: 'Complete salary details to evaluate this pillar.',
    };
    const meta = mapAttractivenessStatusToMeta('incomplete');
    return {
      modelVersion: VERDICT_MODEL_VERSION,
      status: 'marginal_gain',
      attractivenessStatus: 'incomplete',
      attractivenessTone: meta.tone,
      attractivenessLabel: meta.label,
      badgeLabel: meta.label,
      headline: 'Complete your salary details to generate a relocation verdict',
      rationale:
        'Destination monthly take-home pay is missing or zero, so savings, savings rate, and expense recovery cannot be reliably assessed.',
      pillars: {
        surplus: { ...unavailablePillar, label: 'Monthly savings improvement' },
        savingsRate: { ...unavailablePillar, label: 'Savings rate' },
        liquidity: { ...unavailablePillar, label: 'Relocation expense recovery' },
        commute: { ...unavailablePillar, label: 'Commute suitability' },
      },
      economicPaybackMonths: null,
      liquidityPaybackMonths: null,
      paybackStatusText: 'Recovery cannot be assessed without destination take-home income.',
      paybackMonths: null,
      netAnnualRelocationGain: 0,
      currentSavings,
      destSavings,
      savingsDeltaMonthly,
      currentSavingsRate,
      destSavingsRate: null,
      essentialMonthlyExpenses: cashReadiness.essentialMonthlyExpenses,
      emergencyFund3Months,
      emergencyFund6Months,
      safeRelocationRunwayRequired,
      readinessGap,
      cashReadiness,
      advantages: ['Assessment is incomplete — no financial advantages are assumed yet.'],
      tradeOffs: ['Destination monthly take-home income is missing or zero.'],
      mostSignificantAdvantage:
        'Complete salary details in Step 03 to identify potential financial advantages.',
      mostSignificantTradeOff: 'Destination monthly take-home income is missing or zero.',
      recommendations: [
        {
          id: 'confirm-salary',
          title: 'Confirm your monthly take-home salary',
          detail: 'Enter your offered CTC or expected in-hand pay in Step 03 to generate a complete assessment.',
          targetScreen: 5,
          actionLabel: 'Review salary',
        },
      ],
      heuristicNote,
    };
  }

  // --- PILLAR 1: Monthly savings improvement ---
  let surplusPillar: VerdictPillar;
  const savingsCausePhrase = (() => {
    if (takeHomeDelta < 0 && livingDelta > 0) {
      return 'lower take-home pay and higher estimated living expenses';
    }
    if (takeHomeDelta < 0) return 'lower projected take-home pay';
    if (livingDelta > 0 && core.commitments > 0 && commitmentsSharePct >= 20) {
      return 'higher estimated living expenses and fixed financial commitments';
    }
    if (livingDelta > 0) return 'higher estimated living expenses';
    if (core.commitments > 0) return 'your ongoing fixed financial commitments';
    return 'your current income and expense assumptions';
  })();

  if (destSavings < 0) {
    surplusPillar = {
      label: 'Monthly savings improvement',
      status: 'fail',
      metric: `${signedInr(savingsDeltaMonthly)}/mo`,
      detail: `Projected monthly deficit of ${inr(Math.abs(destSavings))}/mo. Total living expenses (${inr(
        core.projectedLiving
      )}) and commitments (${inr(core.commitments)}) exceed your take-home pay (${inr(
        core.projectedTakeHome
      )}).`,
    };
  } else if (savingsDeltaMonthly >= VERDICT_THRESHOLDS.surplus.strongMonthlyGain) {
    surplusPillar = {
      label: 'Monthly savings improvement',
      status: 'pass',
      metric: `${signedInr(savingsDeltaMonthly)}/mo`,
      detail: `Estimated monthly savings increase by ${inr(savingsDeltaMonthly)}/mo, from ${inr(
        currentSavings
      )}/mo to ${inr(destSavings)}/mo (${signedInr(netAnnualRelocationGain)}/yr est.).`,
    };
  } else if (savingsDeltaMonthly > 0) {
    surplusPillar = {
      label: 'Monthly savings improvement',
      status: 'warning',
      metric: `${signedInr(savingsDeltaMonthly)}/mo`,
      detail: `Modest monthly savings increase of ${inr(savingsDeltaMonthly)}/mo (${signedInr(
        netAnnualRelocationGain
      )}/yr est.), below Worthwhile's ${inr(
        VERDICT_THRESHOLDS.surplus.strongMonthlyGain
      )}/mo heuristic for a strong gain.`,
    };
  } else if (savingsDeltaMonthly === 0) {
    surplusPillar = {
      label: 'Monthly savings improvement',
      status: 'warning',
      metric: '₹0/mo',
      detail: `No change in monthly savings compared with ${originCity} (${inr(
        destSavings
      )}/mo in both locations).`,
    };
  } else {
    surplusPillar = {
      label: 'Monthly savings improvement',
      status: 'fail',
      metric: `${signedInr(savingsDeltaMonthly)}/mo`,
      detail: `Monthly savings decrease by ${inr(
        Math.abs(savingsDeltaMonthly)
      )}/mo compared with ${originCity}, driven by ${savingsCausePhrase}.`,
    };
  }

  // --- PILLAR 2: Savings rate ---
  const destSavingsRateRounded =
    destSavingsRate !== null ? Math.round(destSavingsRate) : null;
  let ratePillar: VerdictPillar;
  if (destSavingsRateRounded === null) {
    ratePillar = {
      label: 'Savings rate',
      status: 'unassessed',
      metric: 'Unavailable',
      detail:
        'Savings rate cannot be calculated because destination take-home income is zero or missing.',
    };
  } else {
    const allocationNote =
      core.commitments > 0
        ? `Living expenses use ${livingSharePct}% and fixed commitments use ${commitmentsSharePct}% of take-home pay.`
        : `Living expenses use ${livingSharePct}% of take-home pay (no fixed commitments entered).`;
    const primaryDriverNote =
      core.commitments > core.projectedLiving
        ? 'Fixed financial commitments are the primary draw on your take-home pay.'
        : allocationNote;

    if (destSavingsRateRounded >= VERDICT_THRESHOLDS.savingsRate.strongPct) {
      ratePillar = {
        label: 'Savings rate',
        status: 'pass',
        metric: `${destSavingsRateLabel} net`,
        detail: `Projected surplus is ${destSavingsRateLabel} of take-home pay, meeting Worthwhile's ${VERDICT_THRESHOLDS.savingsRate.strongPct}% strong-savings heuristic. ${allocationNote}`,
      };
    } else if (destSavingsRateRounded >= VERDICT_THRESHOLDS.savingsRate.adequatePct) {
      ratePillar = {
        label: 'Savings rate',
        status: 'warning',
        metric: `${destSavingsRateLabel} net`,
        detail: `Moderate monthly cushion at ${destSavingsRateLabel} of take-home pay. ${primaryDriverNote}`,
      };
    } else if (destSavings < 0) {
      ratePillar = {
        label: 'Savings rate',
        status: 'fail',
        metric: `${destSavingsRateLabel} net`,
        detail: `Negative savings rate indicating a monthly shortfall of ${inr(
          Math.abs(destSavings)
        )}/mo. ${primaryDriverNote}`,
      };
    } else {
      ratePillar = {
        label: 'Savings rate',
        status: 'fail',
        metric: `${destSavingsRateLabel} net`,
        detail: `Thin monthly cushion (${destSavingsRateLabel} of take-home pay), below Worthwhile's ${VERDICT_THRESHOLDS.savingsRate.adequatePct}% heuristic. ${primaryDriverNote}`,
      };
    }
  }

  // --- PILLAR 3: Relocation expense recovery ---
  let liquidityPillar: VerdictPillar;
  if (effectiveNonRecoverable === 0) {
    liquidityPillar = {
      label: 'Relocation expense recovery',
      status: 'pass',
      metric: '₹0 to recover',
      detail: `No non-refundable relocation expenses need to be recovered.${
        cashReadiness.totalRecoverableCapital > 0
          ? ` ${inr(cashReadiness.totalRecoverableCapital)} in refundable deposits is tracked separately as locked capital.`
          : ''
      }`,
    };
  } else if (savingsDeltaMonthly <= 0 || economicPaybackMonths === null) {
    liquidityPillar = {
      label: 'Relocation expense recovery',
      status: 'fail',
      metric: 'No recovery',
      detail: `No recovery through additional monthly savings. Non-refundable expenses (${inr(
        effectiveNonRecoverable
      )}) are not offset by higher monthly savings.`,
    };
  } else if (economicPaybackMonths <= VERDICT_THRESHOLDS.recovery.fastMonths) {
    liquidityPillar = {
      label: 'Relocation expense recovery',
      status: 'pass',
      metric: `~${economicPaybackMonths} mo`,
      detail: `Non-refundable expenses (${inr(
        effectiveNonRecoverable
      )}) are estimated to be recovered in ~${economicPaybackMonths} months through additional monthly savings. Refundable deposits (${inr(
        cashReadiness.totalRecoverableCapital
      )}) are not treated as losses.`,
    };
  } else if (economicPaybackMonths <= VERDICT_THRESHOLDS.recovery.moderateMonths) {
    liquidityPillar = {
      label: 'Relocation expense recovery',
      status: 'warning',
      metric: `~${economicPaybackMonths} mo`,
      detail: `Moderate recovery period: ~${economicPaybackMonths} months to recoup ${inr(
        effectiveNonRecoverable
      )} in non-refundable expenses through additional monthly savings. Refundable deposits (${inr(
        cashReadiness.totalRecoverableCapital
      )}) are tracked separately.`,
    };
  } else {
    liquidityPillar = {
      label: 'Relocation expense recovery',
      status: 'fail',
      metric: `~${economicPaybackMonths} mo`,
      detail: `Long recovery period: ~${economicPaybackMonths} months to recoup ${inr(
        effectiveNonRecoverable
      )} in non-refundable expenses at your current monthly savings gain.`,
    };
  }

  // --- PILLAR 4: Commute suitability ---
  let commutePillar: VerdictPillar;
  if (commute.isFullyRemote || !commute.durationApplicable) {
    commutePillar = {
      label: 'Commute suitability',
      status: 'not_applicable',
      metric: 'Not applicable (remote)',
      detail:
        'Fully remote work arrangement requires no regular office commute, so commute suitability is not applicable.',
    };
  } else if (
    commute.effectiveMin === null ||
    !Number.isFinite(commute.effectiveMin)
  ) {
    commutePillar = {
      label: 'Commute suitability',
      status: 'unassessed',
      metric: 'Unassessed',
      detail:
        'Estimated commute duration is unavailable for this neighbourhood and workplace pair.',
    };
  } else if (commute.effectiveMin <= commute.maxAcceptableCommute) {
    commutePillar = {
      label: 'Commute suitability',
      status: 'pass',
      metric: `~${commute.effectiveMin} min`,
      detail: `Estimated ~${commute.effectiveMin}-minute one-way commute fits within your ${commute.maxAcceptableCommute}-minute limit${
        commute.isModeledFallback ? ' (modeled corridor estimate).' : '.'
      }`,
    };
  } else if (
    commute.effectiveMin <=
    commute.maxAcceptableCommute + VERDICT_THRESHOLDS.commute.warningOverToleranceMin
  ) {
    const overBy = commute.effectiveMin - commute.maxAcceptableCommute;
    commutePillar = {
      label: 'Commute suitability',
      status: 'warning',
      metric: `~${commute.effectiveMin} min`,
      detail: `Estimated ~${commute.effectiveMin}-minute one-way commute is ${overBy} min above your ${commute.maxAcceptableCommute}-minute preference.`,
    };
  } else {
    const overBy = commute.effectiveMin - commute.maxAcceptableCommute;
    commutePillar = {
      label: 'Commute suitability',
      status: 'fail',
      metric: `~${commute.effectiveMin} min`,
      detail: `Estimated ~${commute.effectiveMin}-minute one-way commute exceeds your ${commute.maxAcceptableCommute}-minute tolerance by ${overBy} min.`,
    };
  }

  // --- OVERALL DIMENSION A: FINANCIAL ATTRACTIVENESS ---
  // Never downgrade long-term financial attractiveness solely because of a cash funding shortfall.
  const allPillars = [surplusPillar, ratePillar, liquidityPillar, commutePillar];
  const assessedPillars = allPillars.filter(
    (p) => p.status !== 'not_applicable' && p.status !== 'unassessed'
  );
  const passCount = assessedPillars.filter((p) => p.status === 'pass').length;
  const failCount = assessedPillars.filter((p) => p.status === 'fail').length;
  const remoteAllClear =
    commutePillar.status === 'not_applicable' &&
    assessedPillars.length === 3 &&
    failCount === 0 &&
    passCount >= 2 &&
    surplusPillar.status === 'pass' &&
    savingsDeltaMonthly > 0;

  let attractivenessStatus: FinancialAttractivenessStatus;
  let legacyCompatStatus: RelocationVerdict['status'];
  let headline: string;
  let rationale: string;

  const cashShortfallSuffix =
    cashReadiness.status === 'shortfall' && cashReadiness.fundingShortfall !== null
      ? ` Separately, cash readiness shows a ${inr(
          cashReadiness.fundingShortfall
        )} funding shortfall for upfront relocation costs.`
      : '';

  if (destSavings < 0) {
    attractivenessStatus = 'high_financial_risk';
    legacyCompatStatus = 'high_financial_risk';
    headline = `Projected monthly shortfall of ${inr(Math.abs(destSavings))}/mo in ${destCityName}`;
    rationale = `Living expenses (${inr(core.projectedLiving)}/mo) and commitments (${inr(
      core.commitments
    )}/mo) exceed estimated take-home pay (${inr(
      core.projectedTakeHome
    )}/mo) in ${neighbourhoodName}. Explore lower-cost housing, neighbourhoods, or higher compensation before moving.${cashShortfallSuffix}`;
  } else if (
    savingsDeltaMonthly < VERDICT_THRESHOLDS.surplus.challengingMonthlyLoss ||
    failCount >= VERDICT_THRESHOLDS.overall.challengingMinFail
  ) {
    attractivenessStatus = 'financially_challenging';
    legacyCompatStatus = 'high_financial_risk';
    headline =
      takeHomeDelta > 0 && savingsDeltaMonthly < 0
        ? 'Take-home salary increases, but monthly savings fall'
        : `Relocation reduces financial flexibility in ${destCityName}`;
    rationale =
      takeHomeDelta > 0 && savingsDeltaMonthly < 0
        ? `Your take-home salary rises by ${inr(takeHomeDelta)}/mo, but ${savingsCausePhrase} reduce estimated monthly savings by ${inr(
            Math.abs(savingsDeltaMonthly)
          )}/mo compared with ${originCity}.${cashShortfallSuffix}`
        : `Moving to ${neighbourhoodName}, ${destCityName} results in estimated monthly savings of ${inr(
            destSavings
          )}/mo (${signedInr(savingsDeltaMonthly)}/mo vs. ${originCity}).${cashShortfallSuffix}`;
  } else if (
    savingsDeltaMonthly > 0 &&
    ((passCount >= VERDICT_THRESHOLDS.overall.highlyFavourableMinPass &&
      failCount === 0) ||
      remoteAllClear)
  ) {
    attractivenessStatus = 'highly_favourable';
    legacyCompatStatus = 'highly_favourable';
    headline = `Strong financial improvement: ${signedInr(savingsDeltaMonthly)}/mo in estimated savings`;
    const commuteSnippet = commute.isFullyRemote
      ? 'with fully remote work (no regular office commute)'
      : commute.effectiveMin !== null
      ? `with an estimated ~${commute.effectiveMin}-minute one-way commute`
      : 'with commute time unassessed';
    rationale = `Moving to ${neighbourhoodName}, ${destCityName} lifts estimated monthly savings to ${inr(
      destSavings
    )}/mo (${destSavingsRateLabel} savings rate) ${commuteSnippet}.${
      effectiveNonRecoverable === 0
        ? ' No non-refundable relocation expenses need to be recovered.'
        : economicPaybackMonths !== null
        ? ` Non-refundable expenses (${inr(
            effectiveNonRecoverable
          )}) are estimated to be recovered in ~${economicPaybackMonths} months.`
        : ''
    }${cashShortfallSuffix}`;
  } else if (
    savingsDeltaMonthly > 0 &&
    surplusPillar.status === 'pass' &&
    (commutePillar.status === 'fail' || liquidityPillar.status === 'fail')
  ) {
    attractivenessStatus = 'favourable_tradeoffs';
    legacyCompatStatus = 'favourable_tradeoffs';
    if (commutePillar.status === 'fail' && commute.effectiveMin !== null) {
      headline = 'Projected savings improve, but the commute exceeds your preference';
      rationale = `Estimated monthly savings increase by ${inr(
        savingsDeltaMonthly
      )}/mo (${signedInr(netAnnualRelocationGain)}/yr est.), but the ~${
        commute.effectiveMin
      }-minute one-way commute exceeds your ${commute.maxAcceptableCommute}-minute limit.${cashShortfallSuffix}`;
    } else {
      headline = 'Strong monthly savings gain with high upfront relocation costs';
      rationale = `Estimated monthly savings increase by ${inr(
        savingsDeltaMonthly
      )}/mo (${signedInr(netAnnualRelocationGain)}/yr est.), while recovering ${inr(
        effectiveNonRecoverable
      )} in non-refundable expenses takes ~${economicPaybackMonths} months.${cashShortfallSuffix}`;
    }
  } else {
    attractivenessStatus = 'marginal_gain';
    legacyCompatStatus = 'marginal_gain';
    headline =
      savingsDeltaMonthly === 0
        ? 'Savings remain unchanged under current assumptions'
        : savingsDeltaMonthly > 0
        ? 'Modest financial improvement with manageable trade-offs'
        : 'Slight dip in monthly savings requiring careful review';
    rationale = `Estimated monthly savings change by ${signedInr(
      savingsDeltaMonthly
    )}/mo (${inr(currentSavings)} → ${inr(
      destSavings
    )}/mo).${
      effectiveDay1Cash > 0
        ? ` Upfront relocation requires ${inr(effectiveDay1Cash)} (${inr(
            cashReadiness.totalRecoverableCapital
          )} refundable deposits).`
        : ''
    }${cashShortfallSuffix}`;
  }

  const meta = mapAttractivenessStatusToMeta(attractivenessStatus);

  // --- DYNAMIC ADVANTAGES & TRADE-OFFS ---
  const advantages: string[] = [];
  if (savingsDeltaMonthly > 0) {
    advantages.push(
      `Estimated monthly savings increase by ${inr(savingsDeltaMonthly)}/mo (${signedInr(
        netAnnualRelocationGain
      )}/year est.).`
    );
  }
  if (
    core.savingsRateChangePts !== null &&
    core.savingsRateChangePts > 0 &&
    destSavingsRate !== null
  ) {
    advantages.push(
      `Projected savings rate improves from ${formatDisplayRate(
        currentSavingsRate
      )} to ${destSavingsRateLabel} (+${Math.round(core.savingsRateChangePts)} pts).`
    );
  } else if (
    destSavingsRateRounded !== null &&
    destSavingsRateRounded >= VERDICT_THRESHOLDS.savingsRate.strongPct &&
    savingsDeltaMonthly >= 0
  ) {
    advantages.push(
      `Strong ${destSavingsRateLabel} projected savings rate preserves monthly financial headroom.`
    );
  }
  if (takeHomeDelta > 0) {
    advantages.push(
      `Monthly take-home income grows by ${inr(takeHomeDelta)}/mo compared with ${originCity}.`
    );
  }
  if (commute.isFullyRemote) {
    advantages.push('Fully remote work arrangement eliminates regular office commute trips.');
  } else if (
    commute.effectiveMin !== null &&
    commute.effectiveMin <= commute.maxAcceptableCommute
  ) {
    advantages.push(
      `Estimated ~${commute.effectiveMin}-minute one-way commute fits within your ${commute.maxAcceptableCommute}-minute limit.`
    );
  }
  if (effectiveNonRecoverable === 0) {
    advantages.push('No non-refundable relocation expenses need to be recovered.');
  }
  if (hasAppliedScenario && (appliedScenarioMonthlyDelta ?? 0) > 0) {
    advantages.push(
      `Your applied What-if scenario improves monthly savings by ${signedInr(
        appliedScenarioMonthlyDelta!
      )}/mo compared with your original baseline.`
    );
  }
  if (advantages.length === 0) {
    advantages.push(
      `Projected take-home income near ${workplaceName} in ${destCityName} is ${inr(
        core.projectedTakeHome
      )}/mo.`
    );
  }

  const tradeOffs: string[] = [];
  if (destSavings < 0) {
    tradeOffs.push(
      `Projected monthly deficit of ${inr(Math.abs(destSavings))}/mo — costs exceed take-home pay.`
    );
  } else if (savingsDeltaMonthly < 0) {
    tradeOffs.push(
      `Estimated monthly savings fall by ${inr(Math.abs(savingsDeltaMonthly))}/mo (${inr(
        Math.abs(netAnnualRelocationGain)
      )}/year est.) vs. ${originCity}.`
    );
  } else if (savingsDeltaMonthly === 0) {
    tradeOffs.push(`Estimated monthly savings show no improvement over ${originCity}.`);
  }
  if (livingDelta > 0) {
    tradeOffs.push(
      `Monthly living expenses rise by ${inr(livingDelta)}/mo compared with ${originCity}.`
    );
  }
  if (cashReadiness.status === 'shortfall' && cashReadiness.fundingShortfall !== null) {
    tradeOffs.push(
      `Cash readiness shortfall of ${inr(
        cashReadiness.fundingShortfall
      )} for immediate upfront relocation costs.`
    );
  }
  if (
    !commute.isFullyRemote &&
    commute.effectiveMin !== null &&
    commute.effectiveMin > commute.maxAcceptableCommute
  ) {
    tradeOffs.push(
      `Estimated ~${commute.effectiveMin}-minute one-way commute exceeds your ${commute.maxAcceptableCommute}-minute limit.`
    );
  }
  if (cashReadiness.totalRecoverableCapital > 0) {
    tradeOffs.push(
      `${inr(cashReadiness.totalRecoverableCapital)} remains temporarily locked in refundable deposits (${movingCosts.depositMonths}-month rental deposit).`
    );
  }
  if (effectiveNonRecoverable > 0 && economicPaybackMonths === null) {
    tradeOffs.push(
      `Non-refundable expenses (${inr(
        effectiveNonRecoverable
      )}) have no recovery through additional monthly savings.`
    );
  } else if (economicPaybackMonths !== null && economicPaybackMonths > 12) {
    tradeOffs.push(
      `Non-refundable expenses (${inr(
        effectiveNonRecoverable
      )}) take ~${economicPaybackMonths} months to recover.`
    );
  }
  if (tradeOffs.length === 0) {
    tradeOffs.push(
      'Estimated rents, deposits, and peak commute times may vary from actual market conditions.'
    );
  }

  // --- CONTEXT-SPECIFIC RECOMMENDATIONS (no invented savings figures) ---
  const recommendations: VerdictRecommendation[] = [];
  if (cashReadiness.status === 'unknown') {
    recommendations.push({
      id: 'add-relocation-funds',
      title: 'Add your available relocation funds',
      detail:
        'Record the accessible savings you can allocate to moving in Step 03 to assess upfront funding readiness and optional emergency buffer coverage.',
      targetScreen: 5,
      actionLabel: 'Update funds',
    });
  } else if (cashReadiness.status === 'shortfall' && cashReadiness.fundingShortfall !== null) {
    recommendations.push({
      id: 'build-relocation-funds',
      title: `Build ${inr(cashReadiness.fundingShortfall)} before relocating`,
      detail:
        'Consider building your accessible relocation fund, negotiating a joining bonus/relocation allowance, or reviewing deposit terms before committing to move.',
      targetScreen: 5,
      actionLabel: 'Review funds',
    });
  } else if (cashReadiness.status === 'limited_buffer') {
    recommendations.push({
      id: 'buffer-gap',
      title: 'Strengthen your post-move emergency buffer',
      detail:
        'Upfront relocation costs are covered, but remaining accessible funds fall below your stated buffer preference.',
      targetScreen: 5,
      actionLabel: 'Review buffer',
    });
  }

  if (destSavings < 0 || savingsDeltaMonthly < 0 || (destSavingsRateRounded !== null && destSavingsRateRounded < VERDICT_THRESHOLDS.savingsRate.adequatePct)) {
    recommendations.push({
      id: 'explore-neighbourhoods',
      title: 'Explore more affordable neighbourhoods',
      detail:
        'Compare nearby localities in Step 06 to evaluate lower-rent options within your commute tolerance.',
      targetScreen: 8,
      actionLabel: 'Compare areas',
    });
    recommendations.push({
      id: 'consider-shared-housing',
      title: 'Consider shared or alternative accommodation',
      detail:
        'Test a shared flat or alternative housing option inside What-if Scenarios (Step 08) to see how monthly surplus and deposit lock-up respond.',
      targetScreen: 10,
      actionLabel: 'Open What-if',
    });
  }

  if (movingCosts.depositMonths >= 4 || movingCosts.brokerageFee > 0) {
    recommendations.push({
      id: 'review-deposit-terms',
      title: 'Review security deposit and brokerage terms',
      detail:
        'Standard market practices are editable in Step 07. Negotiating a lower deposit or direct-owner listing can materially reduce upfront cash lock-up.',
      targetScreen: 9,
      actionLabel: 'Review costs',
    });
  }

  if (
    !commute.isFullyRemote &&
    commute.effectiveMin !== null &&
    commute.effectiveMin > commute.maxAcceptableCommute
  ) {
    recommendations.push({
      id: 'evaluate-hybrid',
      title: 'Evaluate hybrid work arrangements',
      detail:
        'Test fewer weekly office days in What-if Scenarios (Step 08) to see how reduced travel frequency affects commute load and monthly transport cost.',
      targetScreen: 10,
      actionLabel: 'Test hybrid',
    });
  }

  if (hasManualExpenseOverrides) {
    recommendations.push({
      id: 'review-overrides',
      title: 'Review your manually entered expense figures',
      detail:
        'One or more monthly categories use manual overrides. Double-check them against recent bills or rental quotes.',
      targetScreen: 9,
      actionLabel: 'Review expenses',
    });
  }

  if (salaryIsEstimated) {
    recommendations.push({
      id: 'confirm-take-home',
      title: 'Confirm actual monthly take-home salary',
      detail:
        'This assessment uses an estimated in-hand figure derived from annual CTC. Verify against your offer annexure for exact fixed pay and deductions.',
      targetScreen: 5,
      actionLabel: 'Confirm salary',
    });
  }

  if (recommendations.length < 2) {
    recommendations.push({
      id: 'compare-alternatives',
      title: 'Compare alternative job offers or plans',
      detail:
        'Save this plan and compare it side by side with another city, neighbourhood, or offer in Compare Plans.',
      targetScreen: 13,
      actionLabel: 'Compare plans',
    });
  }

  return {
    modelVersion: VERDICT_MODEL_VERSION,
    status: legacyCompatStatus,
    attractivenessStatus,
    attractivenessTone: meta.tone,
    attractivenessLabel: meta.label,
    badgeLabel: meta.label,
    headline,
    rationale,
    pillars: {
      surplus: surplusPillar,
      savingsRate: ratePillar,
      liquidity: liquidityPillar,
      commute: commutePillar,
    },
    economicPaybackMonths,
    liquidityPaybackMonths,
    paybackStatusText,
    paybackMonths: economicPaybackMonths,
    netAnnualRelocationGain,
    currentSavings,
    destSavings,
    savingsDeltaMonthly,
    currentSavingsRate,
    destSavingsRate,
    essentialMonthlyExpenses: cashReadiness.essentialMonthlyExpenses,
    emergencyFund3Months,
    emergencyFund6Months,
    safeRelocationRunwayRequired,
    readinessGap,
    cashReadiness,
    advantages: advantages.slice(0, 4),
    tradeOffs: tradeOffs.slice(0, 4),
    mostSignificantAdvantage: advantages[0],
    mostSignificantTradeOff: tradeOffs[0],
    recommendations: recommendations.slice(0, 4),
    heuristicNote,
  };
}
