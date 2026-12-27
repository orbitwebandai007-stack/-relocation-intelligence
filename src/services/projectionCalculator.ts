export const PROJECTION_MODEL_VERSION = 'projection-v3';

export interface ProjectionAssumptions {
  durationMonths: number;
  annualRentIncreasePct: number;
  annualSalaryGrowthPct: number;
  annualNonRentInflationPct: number;
  annualInvestmentReturnPct: number;
}

export const DEFAULT_PROJECTION_ASSUMPTIONS: Readonly<ProjectionAssumptions> = {
  durationMonths: 36,
  annualRentIncreasePct: 0,
  annualSalaryGrowthPct: 0,
  annualNonRentInflationPct: 0,
  annualInvestmentReturnPct: 0,
};

export interface ProjectionRateBounds {
  min: number;
  max: number;
  label: string;
}

export const PROJECTION_RATE_LIMITS = {
  rentIncrease: {
    min: 0,
    max: 30,
    label: 'Annual rent escalation',
  },
  salaryGrowth: {
    min: -20,
    max: 30,
    label: 'Annual salary growth',
  },
  nonRentInflation: {
    min: 0,
    max: 25,
    label: 'Annual non-rent inflation',
  },
  investmentReturn: {
    min: -50,
    max: 30,
    label: 'Annual investment return',
  },
} as const satisfies Record<string, ProjectionRateBounds>;

export interface ProjectionInputValidationResult {
  valid: boolean;
  value: number | null;
  error: string | null;
}

/**
 * Validates a user-entered percentage string without silently clamping or
 * ignoring blank/invalid input.
 */
export function parseProjectionPercentInput(
  raw: string,
  bounds: ProjectionRateBounds
): ProjectionInputValidationResult {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return {
      valid: false,
      value: null,
      error: `Enter a ${bounds.label.toLowerCase()} between ${bounds.min}% and ${bounds.max}%.`,
    };
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return {
      valid: false,
      value: null,
      error: `Enter a valid number for ${bounds.label.toLowerCase()}.`,
    };
  }

  if (parsed < bounds.min || parsed > bounds.max) {
    return {
      valid: false,
      value: null,
      error: `${bounds.label} must be between ${bounds.min}% and ${bounds.max}%.`,
    };
  }

  return { valid: true, value: parsed, error: null };
}

/**
 * Converts an effective annual return percentage into an effective monthly
 * compounding rate using (1 + r)^(1/12) - 1.
 * Negative annual returns strictly greater than -100% are supported.
 */
export function effectiveMonthlyRateFromAnnual(annualReturnPct: number): number {
  if (!Number.isFinite(annualReturnPct)) {
    throw new RangeError('Annual return percentage must be a finite number.');
  }
  if (annualReturnPct <= -100) {
    throw new RangeError('Annual return percentage must be greater than -100%.');
  }
  if (annualReturnPct === 0) return 0;
  return Math.pow(1 + annualReturnPct / 100, 1 / 12) - 1;
}

export interface ProjectionInput {
  /** Year-1 destination (or scenario) monthly take-home salary. */
  projectedMonthlyTakeHome: number;
  /** Year-1 non-rent monthly living expenses (subject to non-rent inflation). */
  monthlyNonRentExpenses: number;
  /** Fixed monthly financial commitments / EMIs (never escalated by inflation). */
  monthlyCommitments: number;
  /** Year-1 monthly rent (subject to annual rent escalation). */
  monthlyRent: number;
  /** Annual rent escalation percentage (default conservative 0%). */
  annualRentIncreasePct?: number;
  /** Optional annual salary growth percentage (default conservative 0%). */
  annualSalaryGrowthPct?: number;
  /** Optional annual non-rent expense inflation percentage (default conservative 0%). */
  annualNonRentInflationPct?: number;
  /** Optional annual effective investment return percentage (default conservative 0%). */
  annualInvestmentReturnPct?: number;
  /** Total projection duration in months (default 36). */
  durationMonths?: number;
  /** Non-refundable upfront relocation expenses (brokerage, moving, travel, setup). */
  nonRefundableRelocationCost?: number;
  /** Temporarily locked refundable deposit (excluded from permanent cost loss). */
  refundableDepositLocked?: number;
  /** Flags simplified comparison mode (e.g., current city without rent/non-rent split). */
  isSimplifiedComparison?: boolean;
  /** Optional plain-language note explaining any simplification applied. */
  simplificationNote?: string;
}

export interface ProjectionMonthPoint {
  month: number; // 0..durationMonths
  yearNumber: number; // 0 for start, 1..N for completed/active year
  takeHome: number;
  rent: number;
  nonRentExpenses: number;
  commitments: number;
  totalLivingExpenses: number;
  monthlySavings: number;
  monthlyInvestmentReturn: number;
  cumulativeContributions: number;
  hypotheticalInvestmentGrowth: number;
  /** Total projected balance: cumulativeContributions + hypotheticalInvestmentGrowth. */
  endingBalance: number;
}

export interface ProjectionAnnualSummary {
  yearNumber: number;
  startMonth: number;
  endMonth: number;
  averageMonthlyTakeHome: number;
  averageMonthlyRent: number;
  averageMonthlyNonRentExpenses: number;
  monthlyCommitments: number;
  annualSavingsContributions: number;
  annualHypotheticalGrowth: number;
  endingCumulativeContributions: number;
  endingHypotheticalInvestmentGrowth: number;
  endingBalance: number;
  endingNetAfterNonRefundableCost: number;
}

export interface ProjectionResult {
  modelVersion: string;
  durationMonths: number;
  assumptions: ProjectionAssumptions & {
    effectiveMonthlyReturnRate: number;
    contributionTiming: 'end_of_month';
    annualAdjustmentTiming: 'after_each_12_months';
    upfrontCostTiming: 'month_0_cashflow_funded';
  };
  /** Month-0 starting balance (-nonRefundableRelocationCost under cashflow-funded model). */
  startingBalance: number;
  monthlySeries: ProjectionMonthPoint[];
  annualSummaries: ProjectionAnnualSummary[];
  /** Sum of all monthly savings (take-home - living - commitments). Preserves negative values. */
  cumulativeContributions: number;
  /** Hypothetical compounding return applied strictly to positive accumulated balances. */
  hypotheticalInvestmentGrowth: number;
  /** Final cashflow-funded balance: cumulativeContributions + hypotheticalInvestmentGrowth - nonRefundableRelocationCost. */
  endingBalance: number;
  /** Non-refundable upfront relocation expenses deducted once at Month 0 (never deducted again at the end). */
  nonRefundableRelocationCost: number;
  /** Refundable deposit locked during tenancy (not treated as permanent loss or assumed returned). */
  refundableDepositLocked: number;
  /** Net balance after upfront non-refundable relocation expenses (equals endingBalance under projection-v3; never double-deducted). */
  netAfterNonRefundableCost: number;
  hasDeficitMonths: boolean;
  endsNegative: boolean;
  isSimplifiedComparison: boolean;
  simplificationNote?: string;
}

export function normalizeProjectionAssumptions(
  input?: Partial<ProjectionAssumptions> | null
): ProjectionAssumptions {
  const durationRaw = input?.durationMonths ?? DEFAULT_PROJECTION_ASSUMPTIONS.durationMonths;
  const durationMonths =
    Number.isFinite(durationRaw) && durationRaw >= 0 ? Math.floor(durationRaw) : 36;

  const toFiniteOrDefault = (val: number | undefined, fallback: number): number =>
    val !== undefined && Number.isFinite(val) ? val : fallback;

  return {
    durationMonths,
    annualRentIncreasePct: toFiniteOrDefault(
      input?.annualRentIncreasePct,
      DEFAULT_PROJECTION_ASSUMPTIONS.annualRentIncreasePct
    ),
    annualSalaryGrowthPct: toFiniteOrDefault(
      input?.annualSalaryGrowthPct,
      DEFAULT_PROJECTION_ASSUMPTIONS.annualSalaryGrowthPct
    ),
    annualNonRentInflationPct: toFiniteOrDefault(
      input?.annualNonRentInflationPct,
      DEFAULT_PROJECTION_ASSUMPTIONS.annualNonRentInflationPct
    ),
    annualInvestmentReturnPct: toFiniteOrDefault(
      input?.annualInvestmentReturnPct,
      DEFAULT_PROJECTION_ASSUMPTIONS.annualInvestmentReturnPct
    ),
  };
}

/**
 * Pure, single-source-of-truth month-by-month financial projection engine.
 *
 * Methodology:
 * - Full floating-point precision is retained internally (round only for display).
 * - Contributions occur at the end of each month.
 * - Annual rent escalation, salary growth, and non-rent expense inflation apply
 *   after each completed 12-month period (yearIndex = Math.floor((m - 1) / 12)).
 * - Fixed financial commitments / EMIs are unaffected by inflation.
 * - Negative monthly savings and negative cumulative balances are preserved.
 * - Investment return uses effective monthly compounding: (1 + r)^(1/12) - 1,
 *   and is applied ONLY to positive accumulated balances.
 * - Non-refundable relocation expenses are deducted at Month 0 (conservative
 *   cashflow-funded model), allowing the initial net balance to start negative.
 *   Monthly savings recover the upfront cost before positive compounding begins.
 *   Upfront relocation costs are NEVER deducted again at the end of the horizon.
 * - Refundable deposits are reported separately and never treated as permanent loss
 *   or assumed returned inside the projection window.
 */
export function calculateMultiYearProjection(input: ProjectionInput): ProjectionResult {
  const assumptions = normalizeProjectionAssumptions(input);
  const {
    durationMonths,
    annualRentIncreasePct,
    annualSalaryGrowthPct,
    annualNonRentInflationPct,
    annualInvestmentReturnPct,
  } = assumptions;

  const safeTakeHomeY1 = Number.isFinite(input.projectedMonthlyTakeHome)
    ? input.projectedMonthlyTakeHome
    : 0;
  const safeNonRentY1 = Number.isFinite(input.monthlyNonRentExpenses)
    ? input.monthlyNonRentExpenses
    : 0;
  const safeCommitments = Number.isFinite(input.monthlyCommitments)
    ? input.monthlyCommitments
    : 0;
  const safeRentY1 = Number.isFinite(input.monthlyRent) ? input.monthlyRent : 0;
  const safeNonRefundable =
    input.nonRefundableRelocationCost !== undefined &&
    Number.isFinite(input.nonRefundableRelocationCost)
      ? Math.max(0, input.nonRefundableRelocationCost)
      : 0;
  const safeDepositLocked =
    input.refundableDepositLocked !== undefined &&
    Number.isFinite(input.refundableDepositLocked)
      ? Math.max(0, input.refundableDepositLocked)
      : 0;

  const rentEsc = annualRentIncreasePct / 100;
  const salGrowth = annualSalaryGrowthPct / 100;
  const nonRentInfl = annualNonRentInflationPct / 100;
  const monthlyRate = effectiveMonthlyRateFromAnnual(annualInvestmentReturnPct);

  const startingBalance = safeNonRefundable > 0 ? -safeNonRefundable : 0;

  const monthlySeries: ProjectionMonthPoint[] = [
    {
      month: 0,
      yearNumber: 0,
      takeHome: safeTakeHomeY1,
      rent: safeRentY1,
      nonRentExpenses: safeNonRentY1,
      commitments: safeCommitments,
      totalLivingExpenses: safeRentY1 + safeNonRentY1,
      monthlySavings: 0,
      monthlyInvestmentReturn: 0,
      cumulativeContributions: 0,
      hypotheticalInvestmentGrowth: 0,
      endingBalance: startingBalance,
    },
  ];

  let cumulativeContributions = 0;
  let hypotheticalInvestmentGrowth = 0;
  let currentBalance = startingBalance;
  let hasDeficitMonths = false;

  for (let m = 1; m <= durationMonths; m++) {
    const yearIndex = Math.floor((m - 1) / 12); // 0 = Year 1 (months 1-12), 1 = Year 2, 2 = Year 3
    const takeHome = safeTakeHomeY1 * Math.pow(1 + salGrowth, yearIndex);
    const rent = safeRentY1 * Math.pow(1 + rentEsc, yearIndex);
    const nonRentExpenses = safeNonRentY1 * Math.pow(1 + nonRentInfl, yearIndex);
    const commitments = safeCommitments;
    const totalLivingExpenses = rent + nonRentExpenses;
    const monthlySavings = takeHome - commitments - totalLivingExpenses;

    if (monthlySavings < 0) {
      hasDeficitMonths = true;
    }

    // Apply return strictly to positive accumulated balances prior to end-of-month contribution
    const monthlyInvestmentReturn =
      currentBalance > 0 ? currentBalance * monthlyRate : 0;

    cumulativeContributions += monthlySavings;
    hypotheticalInvestmentGrowth += monthlyInvestmentReturn;
    currentBalance = currentBalance + monthlyInvestmentReturn + monthlySavings;

    monthlySeries.push({
      month: m,
      yearNumber: yearIndex + 1,
      takeHome,
      rent,
      nonRentExpenses,
      commitments,
      totalLivingExpenses,
      monthlySavings,
      monthlyInvestmentReturn,
      cumulativeContributions,
      hypotheticalInvestmentGrowth,
      endingBalance: currentBalance,
    });
  }

  // Group into annual summaries (including a partial final year if durationMonths % 12 !== 0)
  const annualSummaries: ProjectionAnnualSummary[] = [];
  const totalYears = Math.ceil(durationMonths / 12);
  for (let y = 1; y <= totalYears; y++) {
    const startMonth = (y - 1) * 12 + 1;
    const endMonth = Math.min(durationMonths, y * 12);
    const slice = monthlySeries.slice(startMonth, endMonth + 1);
    if (slice.length === 0) continue;

    const count = slice.length;
    const last = slice[slice.length - 1];
    const annualSavingsContributions = slice.reduce(
      (sum, pt) => sum + pt.monthlySavings,
      0
    );
    const annualHypotheticalGrowth = slice.reduce(
      (sum, pt) => sum + pt.monthlyInvestmentReturn,
      0
    );

    annualSummaries.push({
      yearNumber: y,
      startMonth,
      endMonth,
      averageMonthlyTakeHome: slice.reduce((s, p) => s + p.takeHome, 0) / count,
      averageMonthlyRent: slice.reduce((s, p) => s + p.rent, 0) / count,
      averageMonthlyNonRentExpenses:
        slice.reduce((s, p) => s + p.nonRentExpenses, 0) / count,
      monthlyCommitments: safeCommitments,
      annualSavingsContributions,
      annualHypotheticalGrowth,
      endingCumulativeContributions: last.cumulativeContributions,
      endingHypotheticalInvestmentGrowth: last.hypotheticalInvestmentGrowth,
      endingBalance: last.endingBalance,
      // Non-refundable cost is already deducted at Month 0 — do not deduct again
      endingNetAfterNonRefundableCost: last.endingBalance,
    });
  }

  // Non-refundable cost is already deducted at Month 0 — never double-deducted at the end
  const netAfterNonRefundableCost = currentBalance;

  return {
    modelVersion: PROJECTION_MODEL_VERSION,
    durationMonths,
    assumptions: {
      ...assumptions,
      effectiveMonthlyReturnRate: monthlyRate,
      contributionTiming: 'end_of_month',
      annualAdjustmentTiming: 'after_each_12_months',
      upfrontCostTiming: 'month_0_cashflow_funded',
    },
    startingBalance,
    monthlySeries,
    annualSummaries,
    cumulativeContributions,
    hypotheticalInvestmentGrowth,
    endingBalance: currentBalance,
    nonRefundableRelocationCost: safeNonRefundable,
    refundableDepositLocked: safeDepositLocked,
    netAfterNonRefundableCost,
    hasDeficitMonths,
    endsNegative: currentBalance < 0,
    isSimplifiedComparison: Boolean(input.isSimplifiedComparison),
    simplificationNote: input.simplificationNote,
  };
}

export interface CurrentCityProjectionInput {
  currentMonthlyTakeHome: number;
  currentMonthlyLivingExpenses: number;
  monthlyCommitments: number;
  /** Optional explicit rent portion if known; otherwise total living expenses are escalated at non-rent inflation. */
  currentMonthlyRent?: number;
  annualRentIncreasePct?: number;
  annualSalaryGrowthPct?: number;
  annualNonRentInflationPct?: number;
  annualInvestmentReturnPct?: number;
  durationMonths?: number;
}

/**
 * Simplified current-city projection helper for comparing staying vs. relocating
 * over the same horizon and economic assumptions.
 */
export function calculateCurrentCityProjection(
  input: CurrentCityProjectionInput
): ProjectionResult {
  const assumptions = normalizeProjectionAssumptions(input);
  const hasExplicitRentSplit =
    input.currentMonthlyRent !== undefined &&
    Number.isFinite(input.currentMonthlyRent) &&
    input.currentMonthlyRent >= 0 &&
    input.currentMonthlyRent <= input.currentMonthlyLivingExpenses;

  const monthlyRent = hasExplicitRentSplit ? (input.currentMonthlyRent as number) : 0;
  const monthlyNonRentExpenses = hasExplicitRentSplit
    ? input.currentMonthlyLivingExpenses - monthlyRent
    : input.currentMonthlyLivingExpenses;

  const rentDiffersFromInflation =
    !hasExplicitRentSplit &&
    assumptions.annualRentIncreasePct !== assumptions.annualNonRentInflationPct;

  const simplificationNote = hasExplicitRentSplit
    ? undefined
    : rentDiffersFromInflation
    ? 'Current city uses total monthly living expenses without a separate rent split, so non-rent inflation applies to all current living expenses.'
    : 'Current city comparison uses total monthly living expenses without a separate rent breakdown.';

  return calculateMultiYearProjection({
    projectedMonthlyTakeHome: input.currentMonthlyTakeHome,
    monthlyNonRentExpenses,
    monthlyCommitments: input.monthlyCommitments,
    monthlyRent,
    annualRentIncreasePct: assumptions.annualRentIncreasePct,
    annualSalaryGrowthPct: assumptions.annualSalaryGrowthPct,
    annualNonRentInflationPct: assumptions.annualNonRentInflationPct,
    annualInvestmentReturnPct: assumptions.annualInvestmentReturnPct,
    durationMonths: assumptions.durationMonths,
    nonRefundableRelocationCost: 0,
    refundableDepositLocked: 0,
    isSimplifiedComparison: !hasExplicitRentSplit,
    simplificationNote,
  });
}

/**
 * Convenience helper computing a simple monthly-savings projection when rent
 * vs. non-rent split is not separately tracked (e.g., legacy callers).
 * Preserves negative monthly savings and uses effective monthly compounding.
 */
export function calculateSimpleSavingsProjection(
  monthlySavings: number,
  months: number,
  annualReturnRatePct: number
): {
  uninvestedPrincipal: number;
  investmentReturns: number;
  totalWealth: number;
  effectiveMonthlyReturnRate: number;
} {
  const result = calculateMultiYearProjection({
    projectedMonthlyTakeHome: monthlySavings,
    monthlyNonRentExpenses: 0,
    monthlyCommitments: 0,
    monthlyRent: 0,
    annualRentIncreasePct: 0,
    annualSalaryGrowthPct: 0,
    annualNonRentInflationPct: 0,
    annualInvestmentReturnPct: annualReturnRatePct,
    durationMonths: months,
    nonRefundableRelocationCost: 0,
    refundableDepositLocked: 0,
  });

  return {
    uninvestedPrincipal: result.cumulativeContributions,
    investmentReturns: result.hypotheticalInvestmentGrowth,
    totalWealth: result.endingBalance,
    effectiveMonthlyReturnRate: result.assumptions.effectiveMonthlyReturnRate,
  };
}

export function isCurrentProjectionModel(version?: string | null): boolean {
  return version === PROJECTION_MODEL_VERSION;
}

export function areProjectionAssumptionsEqual(
  a?: Partial<ProjectionAssumptions> | null,
  b?: Partial<ProjectionAssumptions> | null
): boolean {
  const na = normalizeProjectionAssumptions(a);
  const nb = normalizeProjectionAssumptions(b);
  return (
    na.durationMonths === nb.durationMonths &&
    na.annualRentIncreasePct === nb.annualRentIncreasePct &&
    na.annualSalaryGrowthPct === nb.annualSalaryGrowthPct &&
    na.annualNonRentInflationPct === nb.annualNonRentInflationPct &&
    na.annualInvestmentReturnPct === nb.annualInvestmentReturnPct
  );
}

export interface ProjectionAssumptionComparison {
  hasMismatch: boolean;
  differingFields: string[];
  summary: string | null;
}

/**
 * Detects whether two or more saved plans use materially different projection
 * assumptions or projection model versions (for Compare Plans disclosures).
 */
export function compareProjectionAssumptions(
  plans: Array<{
    id: string;
    label: string;
    assumptions: Partial<ProjectionAssumptions> | null;
    modelVersion?: string | null;
  }>
): ProjectionAssumptionComparison {
  if (plans.length < 2) {
    return { hasMismatch: false, differingFields: [], summary: null };
  }

  const normalized = plans.map((p) => ({
    ...p,
    norm: normalizeProjectionAssumptions(p.assumptions),
  }));

  const differingFields: string[] = [];
  const rentSet = new Set(normalized.map((p) => p.norm.annualRentIncreasePct));
  const salarySet = new Set(normalized.map((p) => p.norm.annualSalaryGrowthPct));
  const inflSet = new Set(normalized.map((p) => p.norm.annualNonRentInflationPct));
  const returnSet = new Set(normalized.map((p) => p.norm.annualInvestmentReturnPct));
  const durSet = new Set(normalized.map((p) => p.norm.durationMonths));
  const verSet = new Set(normalized.map((p) => p.modelVersion || 'legacy'));

  if (rentSet.size > 1) differingFields.push('annual rent escalation');
  if (salarySet.size > 1) differingFields.push('annual salary growth');
  if (inflSet.size > 1) differingFields.push('non-rent expense inflation');
  if (returnSet.size > 1) differingFields.push('investment return rate');
  if (durSet.size > 1) differingFields.push('projection duration');
  if (verSet.size > 1) differingFields.push('projection model version');

  if (differingFields.length === 0) {
    return { hasMismatch: false, differingFields: [], summary: null };
  }

  return {
    hasMismatch: true,
    differingFields,
    summary: `These plans use different projection assumptions (${differingFields.join(
      ', '
    )}). Review their 3-year figures alongside the assumption rows below before comparing directly.`,
  };
}

export interface ProjectionDisclosureItem {
  title: string;
  body: string;
}

/**
 * Shared plain-language methodology disclosures used across What-if Scenarios,
 * Relocation Verdict & Blueprint, and exported PDF reports.
 */
export function getProjectionCalculationDisclosures(
  input?: Partial<ProjectionAssumptions> | null
): ProjectionDisclosureItem[] {
  const a = normalizeProjectionAssumptions(input);
  return [
    {
      title: 'Projection duration & monthly timing',
      body: `Projects ${a.durationMonths} months (${(a.durationMonths / 12).toFixed(
        a.durationMonths % 12 === 0 ? 0 : 1
      )} years) month-by-month. Savings are contributed at the end of each month, and annual rate adjustments apply after each completed 12-month period (Months 1–12 remain at Year 1 values).`,
    },
    {
      title: 'Rent escalation',
      body: `Annual rent escalation (${a.annualRentIncreasePct}%/yr) compounds solely on monthly housing rent at each lease renewal (Year 2 and Year 3). Default is a conservative 0%.`,
    },
    {
      title: 'Salary growth & non-rent inflation',
      body: `Annual salary growth (${a.annualSalaryGrowthPct}%/yr) adjusts take-home pay once per year. Non-rent expense inflation (${a.annualNonRentInflationPct}%/yr) applies only to non-rent living expenses and never to rent or fixed EMIs/commitments.`,
    },
    {
      title: 'Hypothetical investment return',
      body: `When an annual return rate (${a.annualInvestmentReturnPct}% p.a.) is entered, it converts to an effective monthly rate of (1 + r)^(1/12) − 1 and applies only to positive accumulated balances. Cumulative savings contributions are separated from hypothetical investment growth, and negative monthly or cumulative balances are preserved.`,
    },
    {
      title: 'Relocation costs & refundable deposits (cashflow-funded model)',
      body: 'Upfront non-refundable relocation expenses (brokerage, moving, travel, setup) are deducted at Month 0 and assumed to be recovered through future monthly savings before hypothetical investment returns begin compounding. A negative initial balance does not imply actual borrowing. Non-refundable costs are not deducted again at the end of the projection. Refundable security deposits are shown separately as temporarily locked capital—neither treated as a permanent loss nor assumed returned within the projection horizon.',
    },
    {
      title: 'Limitations',
      body: 'All projections are illustrative planning estimates—not guarantees or financial advice. Capital gains taxes, fund fees, market volatility, job changes, and unexpected expenses are not modeled.',
    },
  ];
}
