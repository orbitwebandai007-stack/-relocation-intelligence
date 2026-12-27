import { EmployerPfMode, RelocationState, SalaryAssumptions, SalaryInputMode } from '../types';

/**
 * Verified Indian New Tax Regime (default regime) for FY 2026–27 / Tax Year 2026–27 (AY 2027–28)
 * under the Income-tax Act, 2025 (effective 1 April 2026) & Finance Act, 2026.
 *
 * Verification date: 2026-12-27
 * Authoritative government sources consulted:
 * - Income Tax Department of India (Act, rules, slabs): https://www.incometaxindia.gov.in
 * - Income Tax e-Filing Portal (default New Tax Regime guidance): https://www.incometax.gov.in
 * - Union Budget / Finance Bill publications: https://www.indiabudget.gov.in
 * - Press Information Bureau (₹12.75L zero-tax salaried threshold & EPFO ceiling): https://www.pib.gov.in
 * - EPFO (Gazette S.O. 5109(E), ₹25,000/mo wage ceiling eff. 17 Sep 2026): https://www.epfindia.gov.in
 */

export const SALARY_FINANCIAL_YEAR = 'FY 2026–27';
export const SALARY_ASSESSMENT_YEAR = 'AY 2027–28';
export const SALARY_TAX_REGIME = 'New Tax Regime (default, Section 202(1), Income-tax Act, 2025)';
export const SALARY_MODEL_VERSION = 'fy2026-27-v2';
export const SALARY_VERIFICATION_DATE = '2026-12-27';

export const SALARY_TAX_SOURCES = [
  { label: 'Income Tax Department of India', url: 'https://www.incometaxindia.gov.in' },
  { label: 'Income Tax e-Filing Portal', url: 'https://www.incometax.gov.in' },
  { label: 'Union Budget Portal', url: 'https://www.indiabudget.gov.in' },
  { label: 'Press Information Bureau', url: 'https://www.pib.gov.in' },
  { label: 'EPFO (Gazette S.O. 5109(E))', url: 'https://www.epfindia.gov.in' },
] as const;

export const FY2627_STANDARD_DEDUCTION = 75_000; // Section 19, Income-tax Act, 2025 (ex-Sec 16(ia))
export const FY2627_REBATE_INCOME_LIMIT = 1_200_000; // Section 156, Income-tax Act, 2025 (ex-Sec 87A)
export const FY2627_MAX_REBATE_AMOUNT = 60_000;
export const FY2627_CESS_RATE = 0.04; // 4% Health & Education Cess

export const EPFO_WAGE_CEILING_2026 = 25_000; // ₹25,000/mo eff. 17 Sep 2026 (S.O. 5109(E))
export const EPFO_WAGE_CEILING_LEGACY = 15_000; // ₹15,000/mo pre-Sep 2026 statutory cap
export const EPFO_RATE = 0.12;
export const MAX_ANNUAL_PROFESSIONAL_TAX = 2_500; // Article 276(2), Constitution of India

export interface TaxSlab {
  upto: number; // Infinity for top slab
  rate: number;
}

export const FY2627_NEW_REGIME_SLABS: ReadonlyArray<TaxSlab> = [
  { upto: 400_000, rate: 0 },
  { upto: 800_000, rate: 0.05 },
  { upto: 1_200_000, rate: 0.10 },
  { upto: 1_600_000, rate: 0.15 },
  { upto: 2_000_000, rate: 0.20 },
  { upto: 2_400_000, rate: 0.25 },
  { upto: Infinity, rate: 0.30 },
];

export interface SurchargeBracket {
  threshold: number; // Applies strictly above threshold
  rate: number;
}

// New Tax Regime caps individual surcharge on normal salary income at 25%
export const FY2627_SURCHARGE_BRACKETS: ReadonlyArray<SurchargeBracket> = [
  { threshold: 5_000_000, rate: 0.10 },
  { threshold: 10_000_000, rate: 0.15 },
  { threshold: 20_000_000, rate: 0.25 },
];

export const DEFAULT_SALARY_ASSUMPTIONS: SalaryAssumptions = {
  variablePayPct: 10,
  basicPctOfFixed: 40,
  pfMode: 'capped',
  includeGratuity: true,
  gratuityPctOfBasic: 4.81,
  professionalTaxMonthly: 200,
};

export const PF_MODE_LABELS: Record<EmployerPfMode, string> = {
  capped: 'Statutory cap (₹25,000 wage base · ₹3,000/mo)',
  capped_15k: 'Legacy cap (₹15,000 wage base · ₹1,800/mo)',
  actual_basic: '12% of full Basic salary',
  none: 'No EPF / exempt (₹0)',
};

export interface SlabTaxLine {
  from: number;
  to: number | null;
  rate: number;
  taxableAmount: number;
  tax: number;
}

export interface TaxCalculationResult {
  taxableIncome: number;
  slabBreakdown: SlabTaxLine[];
  slabTax: number;
  rebateAmount: number;
  rebateMarginalRelief: number;
  taxAfterRebateAndRelief: number;
  surchargeRate: number;
  surchargeBeforeRelief: number;
  surchargeMarginalRelief: number;
  surchargeAfterRelief: number;
  taxBeforeCess: number;
  healthAndEducationCess: number;
  totalAnnualTax: number;
  effectiveTaxRatePct: number;
}

export interface SalaryEstimateBreakdown {
  financialYear: string;
  assessmentYear: string;
  regimeLabel: string;
  modelVersion: string;
  verificationDate: string;
  assumptions: SalaryAssumptions;

  // Annual CTC decomposition (employer-side vs cash compensation)
  annualCtc: number;
  variablePayAnnual: number;
  fixedCtcAnnual: number;
  employerPfAnnual: number;
  gratuityAnnual: number;
  annualFixedGrossCash: number;
  basicSalaryAnnual: number;

  // Taxable salary & tax computation
  standardDeduction: number;
  taxableIncome: number;
  tax: TaxCalculationResult;

  // Employee-side annual deductions
  employeePfAnnual: number;
  professionalTaxAnnual: number;
  totalEmployeeAnnualDeductions: number;
  annualFixedTakeHome: number;

  // Monthly cash flow (conservative: excludes variable bonus from guaranteed monthly cash)
  monthlyCtcEquivalent: number;
  monthlyGrossFixed: number;
  monthlyIncomeTax: number;
  monthlyEmployeePf: number;
  monthlyProfessionalTax: number;
  monthlyTotalDeductions: number;
  estimatedMonthlyTakeHome: number;
  effectiveTakeHomePctOfCtc: number;
  effectiveTakeHomePctOfGross: number;
}

export type AuthoritativeSalarySource =
  | 'estimate_from_ctc'
  | 'manual_take_home'
  | 'legacy_multiplier'
  | 'unconfirmed';

export interface AuthoritativeSalaryResult {
  source: AuthoritativeSalarySource;
  inputMode: SalaryInputMode;
  authoritativeMonthlyTakeHome: number;
  isUserProvided: boolean;
  isLegacyEstimate: boolean;
  financialYear: string | null;
  modelVersion: string | null;
  annualCtcLpa: number | null;
  assumptions: SalaryAssumptions | null;
  estimateBreakdown: SalaryEstimateBreakdown | null;
  label: string;
  shortTag: string;
}

export const SALARY_ASSUMPTION_LIMITS = {
  variablePayPct: { min: 0, max: 50, label: 'Variable pay (%)' },
  basicPctOfFixed: { min: 25, max: 70, label: 'Basic salary (% of fixed)' },
  gratuityPctOfBasic: { min: 0, max: 10, label: 'Gratuity (% of Basic)' },
  professionalTaxMonthly: {
    min: 0,
    max: Math.floor(MAX_ANNUAL_PROFESSIONAL_TAX / 12),
    label: 'Monthly professional tax (₹)',
  },
} as const;

export type NumericSalaryAssumptionKey = keyof typeof SALARY_ASSUMPTION_LIMITS;

export interface SalaryAssumptionValidationResult {
  valid: boolean;
  value: number | null;
  error: string | null;
}

/**
 * Validates an active user salary assumption input without silently clamping.
 * Preserves legitimate zero values where min === 0 and rejects NaN, Infinity, or out-of-range entries.
 */
export function parseSalaryAssumptionInput(
  key: NumericSalaryAssumptionKey,
  raw: string | number
): SalaryAssumptionValidationResult {
  const bounds = SALARY_ASSUMPTION_LIMITS[key];
  const str = typeof raw === 'string' ? raw.trim() : String(raw);
  if (str === '') {
    return { valid: false, value: null, error: `${bounds.label} is required (${bounds.min}–${bounds.max}).` };
  }
  const num = Number(str);
  if (!Number.isFinite(num)) {
    return { valid: false, value: null, error: `Enter a finite number for ${bounds.label.toLowerCase()}.` };
  }
  if (num < bounds.min || num > bounds.max) {
    return {
      valid: false,
      value: null,
      error: `${bounds.label} must be between ${bounds.min} and ${bounds.max}.`,
    };
  }
  return { valid: true, value: num, error: null };
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Defensive sanitisation for historical/persisted salary assumptions.
 * Active UI inputs should validate using `parseSalaryAssumptionInput`.
 */
export function normalizeSalaryAssumptions(
  input?: Partial<SalaryAssumptions> | null
): SalaryAssumptions {
  const base = DEFAULT_SALARY_ASSUMPTIONS;
  if (!input) return { ...base };
  const pfMode: EmployerPfMode =
    input.pfMode === 'capped' ||
    input.pfMode === 'capped_15k' ||
    input.pfMode === 'actual_basic' ||
    input.pfMode === 'none'
      ? input.pfMode
      : base.pfMode;

  return {
    variablePayPct: clamp(input.variablePayPct ?? base.variablePayPct, 0, 50),
    basicPctOfFixed: clamp(input.basicPctOfFixed ?? base.basicPctOfFixed, 25, 70),
    pfMode,
    includeGratuity:
      typeof input.includeGratuity === 'boolean'
        ? input.includeGratuity
        : base.includeGratuity,
    gratuityPctOfBasic: clamp(input.gratuityPctOfBasic ?? base.gratuityPctOfBasic, 0, 10),
    professionalTaxMonthly: clamp(
      input.professionalTaxMonthly ?? base.professionalTaxMonthly,
      0,
      Math.floor(MAX_ANNUAL_PROFESSIONAL_TAX / 12)
    ),
  };
}

export function areSalaryAssumptionsEqual(
  a?: Partial<SalaryAssumptions> | null,
  b?: Partial<SalaryAssumptions> | null
): boolean {
  const na = normalizeSalaryAssumptions(a);
  const nb = normalizeSalaryAssumptions(b);
  return (
    na.variablePayPct === nb.variablePayPct &&
    na.basicPctOfFixed === nb.basicPctOfFixed &&
    na.pfMode === nb.pfMode &&
    na.includeGratuity === nb.includeGratuity &&
    na.gratuityPctOfBasic === nb.gratuityPctOfBasic &&
    na.professionalTaxMonthly === nb.professionalTaxMonthly
  );
}

function computeSlabTax(taxableIncome: number): { total: number; lines: SlabTaxLine[] } {
  const lines: SlabTaxLine[] = [];
  let prevCap = 0;
  let total = 0;

  for (const slab of FY2627_NEW_REGIME_SLABS) {
    if (taxableIncome <= prevCap) break;
    const upper = slab.upto;
    const span = upper === Infinity ? taxableIncome - prevCap : Math.min(taxableIncome, upper) - prevCap;
    const tax = span * slab.rate;
    lines.push({
      from: prevCap,
      to: upper === Infinity ? null : upper,
      rate: slab.rate,
      taxableAmount: span,
      tax,
    });
    total += tax;
    prevCap = upper;
  }

  return { total, lines };
}

function getSurchargeRate(taxableIncome: number): number {
  let rate = 0;
  for (const bracket of FY2627_SURCHARGE_BRACKETS) {
    if (taxableIncome > bracket.threshold) {
      rate = bracket.rate;
    }
  }
  return rate;
}

/**
 * Pure statutory tax+surcharge computation before Health & Education Cess.
 * Applies Section 156 (ex-87A) rebate, rebate marginal relief, surcharge,
 * and surcharge marginal relief at ₹50L / ₹1Cr / ₹2Cr thresholds.
 */
function computeTaxPlusSurchargeBeforeCess(taxableIncome: number): {
  slabTax: number;
  lines: SlabTaxLine[];
  rebateAmount: number;
  rebateMarginalRelief: number;
  taxAfterRebateAndRelief: number;
  surchargeRate: number;
  surchargeBeforeRelief: number;
  surchargeMarginalRelief: number;
  surchargeAfterRelief: number;
} {
  if (taxableIncome <= 0) {
    return {
      slabTax: 0,
      lines: [],
      rebateAmount: 0,
      rebateMarginalRelief: 0,
      taxAfterRebateAndRelief: 0,
      surchargeRate: 0,
      surchargeBeforeRelief: 0,
      surchargeMarginalRelief: 0,
      surchargeAfterRelief: 0,
    };
  }

  const { total: slabTax, lines } = computeSlabTax(taxableIncome);

  let rebateAmount = 0;
  let rebateMarginalRelief = 0;
  let taxAfterRebateAndRelief = slabTax;

  if (taxableIncome <= FY2627_REBATE_INCOME_LIMIT) {
    rebateAmount = Math.min(slabTax, FY2627_MAX_REBATE_AMOUNT);
    taxAfterRebateAndRelief = Math.max(0, slabTax - rebateAmount);
  } else {
    // Marginal relief on rebate: tax before cess cannot exceed income exceeding ₹12,00,000
    const excessAboveRebateLimit = taxableIncome - FY2627_REBATE_INCOME_LIMIT;
    if (slabTax > excessAboveRebateLimit) {
      rebateMarginalRelief = slabTax - excessAboveRebateLimit;
      taxAfterRebateAndRelief = excessAboveRebateLimit;
    }
  }

  const surchargeRate = getSurchargeRate(taxableIncome);
  const surchargeBeforeRelief = taxAfterRebateAndRelief * surchargeRate;
  let surchargeMarginalRelief = 0;
  let surchargeAfterRelief = surchargeBeforeRelief;

  if (surchargeRate > 0) {
    // Identify active threshold (₹50L, ₹1Cr, or ₹2Cr) and cap tax+surcharge by
    // (tax+surcharge at threshold) + (taxableIncome - threshold).
    let activeThreshold = 0;
    for (const bracket of FY2627_SURCHARGE_BRACKETS) {
      if (taxableIncome > bracket.threshold) {
        activeThreshold = bracket.threshold;
      }
    }
    if (activeThreshold > 0) {
      const atThreshold = computeTaxPlusSurchargeBeforeCess(activeThreshold);
      const maxAllowedTotal =
        atThreshold.taxAfterRebateAndRelief +
        atThreshold.surchargeAfterRelief +
        (taxableIncome - activeThreshold);
      const rawTotal = taxAfterRebateAndRelief + surchargeBeforeRelief;
      if (rawTotal > maxAllowedTotal) {
        surchargeMarginalRelief = rawTotal - maxAllowedTotal;
        surchargeAfterRelief = Math.max(0, surchargeBeforeRelief - surchargeMarginalRelief);
      }
    }
  }

  return {
    slabTax,
    lines,
    rebateAmount,
    rebateMarginalRelief,
    taxAfterRebateAndRelief,
    surchargeRate,
    surchargeBeforeRelief,
    surchargeMarginalRelief,
    surchargeAfterRelief,
  };
}

/**
 * Calculates Indian New Tax Regime (FY 2026–27 / AY 2027–28) annual income tax
 * for a resident salaried individual with normal salary taxable income.
 */
export function calculateNewRegimeTaxFY2627(taxableIncomeInput: number): TaxCalculationResult {
  const taxableIncome =
    typeof taxableIncomeInput === 'number' && Number.isFinite(taxableIncomeInput) && taxableIncomeInput > 0
      ? Math.floor(taxableIncomeInput)
      : 0;

  const core = computeTaxPlusSurchargeBeforeCess(taxableIncome);
  const taxBeforeCess = core.taxAfterRebateAndRelief + core.surchargeAfterRelief;
  const healthAndEducationCess = taxBeforeCess * FY2627_CESS_RATE;
  // Section 288B-style nearest-rupee rounding for final displayed annual tax
  const totalAnnualTax = Math.round(taxBeforeCess + healthAndEducationCess);

  return {
    taxableIncome,
    slabBreakdown: core.lines.map((l) => ({ ...l, tax: Math.round(l.tax) })),
    slabTax: Math.round(core.slabTax),
    rebateAmount: Math.round(core.rebateAmount),
    rebateMarginalRelief: Math.round(core.rebateMarginalRelief),
    taxAfterRebateAndRelief: Math.round(core.taxAfterRebateAndRelief),
    surchargeRate: core.surchargeRate,
    surchargeBeforeRelief: Math.round(core.surchargeBeforeRelief),
    surchargeMarginalRelief: Math.round(core.surchargeMarginalRelief),
    surchargeAfterRelief: Math.round(core.surchargeAfterRelief),
    taxBeforeCess: Math.round(taxBeforeCess),
    healthAndEducationCess: Math.round(healthAndEducationCess),
    totalAnnualTax,
    effectiveTaxRatePct:
      taxableIncome > 0 ? (totalAnnualTax / taxableIncome) * 100 : 0,
  };
}

function getAnnualPfCap(pfMode: EmployerPfMode): number | null {
  if (pfMode === 'capped') return EPFO_WAGE_CEILING_2026 * EPFO_RATE * 12; // ₹36,000/yr
  if (pfMode === 'capped_15k') return EPFO_WAGE_CEILING_LEGACY * EPFO_RATE * 12; // ₹21,600/yr
  if (pfMode === 'none') return 0;
  return null; // uncapped (12% of full basic)
}

/**
 * Estimates fixed monthly take-home pay from annual CTC (in INR) under the
 * verified FY 2026–27 New Tax Regime, clearly separating employer-side CTC
 * components (employer PF, gratuity, variable pay) from taxable gross cash
 * salary and employee-side deductions (income tax, cess, employee PF, PT).
 */
export function estimateSalaryFromCtc(
  annualCtcInput: number,
  assumptionsInput?: Partial<SalaryAssumptions> | null
): SalaryEstimateBreakdown {
  const assumptions = normalizeSalaryAssumptions(assumptionsInput);
  const annualCtc =
    typeof annualCtcInput === 'number' && Number.isFinite(annualCtcInput) && annualCtcInput > 0
      ? annualCtcInput
      : 0;

  if (annualCtc === 0) {
    return {
      financialYear: SALARY_FINANCIAL_YEAR,
      assessmentYear: SALARY_ASSESSMENT_YEAR,
      regimeLabel: SALARY_TAX_REGIME,
      modelVersion: SALARY_MODEL_VERSION,
      verificationDate: SALARY_VERIFICATION_DATE,
      assumptions,
      annualCtc: 0,
      variablePayAnnual: 0,
      fixedCtcAnnual: 0,
      employerPfAnnual: 0,
      gratuityAnnual: 0,
      annualFixedGrossCash: 0,
      basicSalaryAnnual: 0,
      standardDeduction: 0,
      taxableIncome: 0,
      tax: calculateNewRegimeTaxFY2627(0),
      employeePfAnnual: 0,
      professionalTaxAnnual: 0,
      totalEmployeeAnnualDeductions: 0,
      annualFixedTakeHome: 0,
      monthlyCtcEquivalent: 0,
      monthlyGrossFixed: 0,
      monthlyIncomeTax: 0,
      monthlyEmployeePf: 0,
      monthlyProfessionalTax: 0,
      monthlyTotalDeductions: 0,
      estimatedMonthlyTakeHome: 0,
      effectiveTakeHomePctOfCtc: 0,
      effectiveTakeHomePctOfGross: 0,
    };
  }

  const variablePayAnnual = Math.round(annualCtc * (assumptions.variablePayPct / 100));
  const fixedCtcAnnual = Math.max(0, annualCtc - variablePayAnnual);

  const basicRatio = assumptions.basicPctOfFixed / 100;
  const gratuityRateOfGross = assumptions.includeGratuity
    ? (assumptions.gratuityPctOfBasic / 100) * basicRatio
    : 0;
  const pfCapAnnual = getAnnualPfCap(assumptions.pfMode);

  let annualFixedGrossCash = 0;
  let employerPfAnnual = 0;

  if (pfCapAnnual === 0) {
    annualFixedGrossCash = fixedCtcAnnual / (1 + gratuityRateOfGross);
    employerPfAnnual = 0;
  } else if (pfCapAnnual === null) {
    const pfRateOfGross = EPFO_RATE * basicRatio;
    annualFixedGrossCash = fixedCtcAnnual / (1 + pfRateOfGross + gratuityRateOfGross);
    employerPfAnnual = annualFixedGrossCash * pfRateOfGross;
  } else {
    // Piecewise continuous exact solve: uncapped until 12% of basic hits the annual cap
    const pfRateOfGross = EPFO_RATE * basicRatio;
    const trialGross = fixedCtcAnnual / (1 + pfRateOfGross + gratuityRateOfGross);
    if (trialGross * pfRateOfGross <= pfCapAnnual) {
      annualFixedGrossCash = trialGross;
      employerPfAnnual = trialGross * pfRateOfGross;
    } else {
      employerPfAnnual = pfCapAnnual;
      annualFixedGrossCash = Math.max(0, (fixedCtcAnnual - pfCapAnnual) / (1 + gratuityRateOfGross));
    }
  }

  const roundedEmployerPfAnnual = Math.round(employerPfAnnual);
  const roundedGratuityAnnual = Math.round(annualFixedGrossCash * gratuityRateOfGross);
  const roundedFixedGrossCash = Math.max(
    0,
    Math.round(fixedCtcAnnual - roundedEmployerPfAnnual - roundedGratuityAnnual)
  );
  const basicSalaryAnnual = Math.round(roundedFixedGrossCash * basicRatio);

  // Standard deduction under Section 19, Income-tax Act, 2025 (cannot exceed salary)
  const standardDeduction = Math.min(FY2627_STANDARD_DEDUCTION, roundedFixedGrossCash);
  const taxableIncome = Math.max(0, roundedFixedGrossCash - standardDeduction);
  const tax = calculateNewRegimeTaxFY2627(taxableIncome);

  // Employee-side deductions
  const employeePfAnnual = roundedEmployerPfAnnual;
  const maxAllowedAnnualPt = Math.min(
    MAX_ANNUAL_PROFESSIONAL_TAX,
    Math.round(assumptions.professionalTaxMonthly * 12)
  );
  const professionalTaxAnnual = Math.min(
    maxAllowedAnnualPt,
    Math.max(0, roundedFixedGrossCash - tax.totalAnnualTax - employeePfAnnual)
  );

  const totalEmployeeAnnualDeductions =
    tax.totalAnnualTax + employeePfAnnual + professionalTaxAnnual;
  const annualFixedTakeHome = Math.max(
    0,
    roundedFixedGrossCash - totalEmployeeAnnualDeductions
  );

  const monthlyCtcEquivalent = Math.round(annualCtc / 12);
  const monthlyGrossFixed = Math.round(roundedFixedGrossCash / 12);
  const monthlyIncomeTax = Math.round(tax.totalAnnualTax / 12);
  const monthlyEmployeePf = Math.round(employeePfAnnual / 12);
  const monthlyProfessionalTax = Math.round(professionalTaxAnnual / 12);
  const monthlyTotalDeductions =
    monthlyIncomeTax + monthlyEmployeePf + monthlyProfessionalTax;
  const estimatedMonthlyTakeHome = Math.max(0, Math.round(annualFixedTakeHome / 12));

  return {
    financialYear: SALARY_FINANCIAL_YEAR,
    assessmentYear: SALARY_ASSESSMENT_YEAR,
    regimeLabel: SALARY_TAX_REGIME,
    modelVersion: SALARY_MODEL_VERSION,
    verificationDate: SALARY_VERIFICATION_DATE,
    assumptions,
    annualCtc: Math.round(annualCtc),
    variablePayAnnual,
    fixedCtcAnnual: Math.round(fixedCtcAnnual),
    employerPfAnnual: roundedEmployerPfAnnual,
    gratuityAnnual: roundedGratuityAnnual,
    annualFixedGrossCash: roundedFixedGrossCash,
    basicSalaryAnnual,
    standardDeduction,
    taxableIncome,
    tax,
    employeePfAnnual,
    professionalTaxAnnual,
    totalEmployeeAnnualDeductions,
    annualFixedTakeHome,
    monthlyCtcEquivalent,
    monthlyGrossFixed,
    monthlyIncomeTax,
    monthlyEmployeePf,
    monthlyProfessionalTax,
    monthlyTotalDeductions,
    estimatedMonthlyTakeHome,
    effectiveTakeHomePctOfCtc:
      annualCtc > 0 ? (annualFixedTakeHome / annualCtc) * 100 : 0,
    effectiveTakeHomePctOfGross:
      roundedFixedGrossCash > 0 ? (annualFixedTakeHome / roundedFixedGrossCash) * 100 : 0,
  };
}

/**
 * Single authoritative salary resolver across all screens, workspace summaries,
 * comparisons, and PDF exports.
 *
 * Rules:
 * 1. manual_take_home: returns user-provided monthly in-hand untouched (never re-deducts tax/PF).
 * 2. estimate_from_ctc (current model version): returns FY 2026–27 marginal tax estimate.
 * 3. Legacy saved assessments (missing mode or older model version): preserves original stored `state.sal`
 *    without silent recalculation and marks `isLegacyEstimate: true`.
 */
export function resolveAuthoritativeSalary(
  state: Partial<RelocationState>
): AuthoritativeSalaryResult {
  const mode: SalaryInputMode =
    state.salaryInputMode === 'manual_take_home' ? 'manual_take_home' : 'estimate_from_ctc';
  const storedSal =
    typeof state.sal === 'number' && Number.isFinite(state.sal) && state.sal > 0
      ? Math.round(state.sal)
      : 0;
  const annualLpa =
    typeof state.annualLpa === 'number' && Number.isFinite(state.annualLpa) && state.annualLpa > 0
      ? state.annualLpa
      : null;

  // Mode B: Direct user-provided monthly take-home always takes precedence
  if (mode === 'manual_take_home') {
    const manualValue =
      typeof state.manualMonthlyTakeHome === 'number' &&
      Number.isFinite(state.manualMonthlyTakeHome) &&
      state.manualMonthlyTakeHome > 0
        ? Math.round(state.manualMonthlyTakeHome)
        : storedSal;
    return {
      source: manualValue > 0 ? 'manual_take_home' : 'unconfirmed',
      inputMode: 'manual_take_home',
      authoritativeMonthlyTakeHome: manualValue,
      isUserProvided: true,
      isLegacyEstimate: false,
      financialYear: null,
      modelVersion: SALARY_MODEL_VERSION,
      annualCtcLpa: annualLpa,
      assumptions: null,
      estimateBreakdown: null,
      label: 'User-provided monthly take-home',
      shortTag: 'User-provided',
    };
  }

  // Mode A with current FY 2026–27 model version
  if (
    state.salaryInputMode === 'estimate_from_ctc' &&
    state.salaryModelVersion === SALARY_MODEL_VERSION
  ) {
    if (annualLpa !== null && annualLpa > 0) {
      const assumptions = normalizeSalaryAssumptions(state.salaryAssumptions);
      const breakdown = estimateSalaryFromCtc(annualLpa * 100_000, assumptions);
      return {
        source: 'estimate_from_ctc',
        inputMode: 'estimate_from_ctc',
        authoritativeMonthlyTakeHome: breakdown.estimatedMonthlyTakeHome,
        isUserProvided: false,
        isLegacyEstimate: false,
        financialYear: SALARY_FINANCIAL_YEAR,
        modelVersion: SALARY_MODEL_VERSION,
        annualCtcLpa: annualLpa,
        assumptions,
        estimateBreakdown: breakdown,
        label: `Estimated take-home (${SALARY_FINANCIAL_YEAR} New Regime)`,
        shortTag: `${SALARY_FINANCIAL_YEAR} est.`,
      };
    }
    return {
      source: 'unconfirmed',
      inputMode: 'estimate_from_ctc',
      authoritativeMonthlyTakeHome: 0,
      isUserProvided: false,
      isLegacyEstimate: false,
      financialYear: SALARY_FINANCIAL_YEAR,
      modelVersion: SALARY_MODEL_VERSION,
      annualCtcLpa: null,
      assumptions: normalizeSalaryAssumptions(state.salaryAssumptions),
      estimateBreakdown: null,
      label: `Estimated take-home (${SALARY_FINANCIAL_YEAR} New Regime)`,
      shortTag: `${SALARY_FINANCIAL_YEAR} est.`,
    };
  }

  // Legacy saved assessment (no Phase 2B mode/modelVersion) -> preserve stored `sal` untouched!
  if (storedSal > 0) {
    return {
      source: 'legacy_multiplier',
      inputMode: 'estimate_from_ctc',
      authoritativeMonthlyTakeHome: storedSal,
      isUserProvided: false,
      isLegacyEstimate: true,
      financialYear: state.salaryFinancialYear ?? null,
      modelVersion: state.salaryModelVersion ?? 'legacy-multiplier-v1',
      annualCtcLpa: annualLpa,
      assumptions: null,
      estimateBreakdown: null,
      label: 'Legacy saved estimate (pre-FY 2026–27 model)',
      shortTag: 'Legacy estimate',
    };
  }

  return {
    source: 'unconfirmed',
    inputMode: 'estimate_from_ctc',
    authoritativeMonthlyTakeHome: 0,
    isUserProvided: false,
    isLegacyEstimate: false,
    financialYear: SALARY_FINANCIAL_YEAR,
    modelVersion: SALARY_MODEL_VERSION,
    annualCtcLpa: annualLpa,
    assumptions: normalizeSalaryAssumptions(state.salaryAssumptions),
    estimateBreakdown: null,
    label: `Estimated take-home (${SALARY_FINANCIAL_YEAR} New Regime)`,
    shortTag: `${SALARY_FINANCIAL_YEAR} est.`,
  };
}

/**
 * Convenience wrapper returning estimated monthly fixed take-home from LPA
 * using the FY 2026–27 marginal tax model (replaces the old multiplier table).
 */
export const lpaToMonthlyInHand = (
  lpa: number,
  assumptions?: Partial<SalaryAssumptions> | null
): number => {
  if (!Number.isFinite(lpa) || lpa <= 0) return 0;
  return estimateSalaryFromCtc(lpa * 100_000, assumptions).estimatedMonthlyTakeHome;
};

/**
 * Effective fixed monthly take-home as a rounded percentage of total annual CTC.
 */
export const getEffectiveTakeHomeRatio = (
  lpa: number,
  assumptions?: Partial<SalaryAssumptions> | null
): number => {
  if (!Number.isFinite(lpa) || lpa <= 0) return 0;
  return Math.round(estimateSalaryFromCtc(lpa * 100_000, assumptions).effectiveTakeHomePctOfCtc);
};
