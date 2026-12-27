import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  RotateCcw,
} from 'lucide-react';
import { AssessmentHeader } from '../assessment/AssessmentHeader';
import { WireframeScreenProps } from './wireframeTypes';
import {
  CITIES,
  PROPERTIES,
  calculateMovingCosts,
  calculateRent,
  formatINR,
} from '../../data/relocationData';
import {
  computeFinancialCore,
  computeRelocationFinancials,
  formatDisplayRate,
} from '../../services/financialEngine';
import {
  COMMUTE_MODEL_VERSION,
  calculateCommuteCosts,
  formatOfficeAttendanceLabel,
  resolveOfficeAttendance,
} from '../../services/commuteCalculator';
import {
  calculateFoodCost,
  calculateInternetCost,
  calculateUtilitiesCost,
  isInclusionRelevantProperty,
  normalizeAccommodationInclusions,
} from '../../services/expenseCalculator';
import {
  DEFAULT_PROJECTION_ASSUMPTIONS,
  PROJECTION_MODEL_VERSION,
  PROJECTION_RATE_LIMITS,
  calculateCurrentCityProjection,
  calculateMultiYearProjection,
  getProjectionCalculationDisclosures,
  isCurrentProjectionModel,
  parseProjectionPercentInput,
} from '../../services/projectionCalculator';
import {
  AppliedScenario,
  PropertyType,
  ScenarioOverrideDecisions,
} from '../../types';

type HousingMode = 'current' | 'alternative';

const PRESET_RENT_INCREASES = [0, 5, 10, 15] as const;
const RETURN_RATE_OPTIONS = [
  { value: 0, label: '0% (Cash)' },
  { value: 6, label: '6% (FD / Debt)' },
  { value: 10, label: '10% (Index)' },
  { value: 12, label: '12% (Equity)' },
] as const;

const SHORT_HOUSING: Record<string, string> = {
  b1: '1 BHK',
  b2: '2 BHK',
  studio: 'Studio',
  sr: 'Shared flat',
  s2: 'Shared 2 BHK',
  pr: 'Private room',
  pg1: 'PG single',
  pg2: 'PG double',
  pg3: 'PG triple',
};

const OFFICE_OPTIONS: { days: number; label: string; summaryLabel: string }[] = [
  { days: 0, label: 'Fully remote', summaryLabel: 'fully remote work' },
  { days: 2, label: '2 days / week', summaryLabel: '2 office days/week' },
  { days: 3, label: '3 days / week', summaryLabel: '3 office days/week' },
  { days: 5, label: '5 days / week', summaryLabel: '5 office days/week' },
];

function formatSignedINR(amount: number): string {
  const rounded = Math.round(amount);
  if (rounded > 0) return `+${formatINR(rounded)}`;
  if (rounded < 0) return `−${formatINR(Math.abs(rounded))}`;
  return formatINR(0);
}

function formatCompactINR(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '−' : '';
  if (abs === 0) return '₹0';
  if (abs >= 10000000) {
    const cr = abs / 10000000;
    return `${sign}₹${cr % 1 === 0 ? cr.toFixed(0) : cr.toFixed(1)}Cr`;
  }
  if (abs >= 100000) {
    const lk = abs / 100000;
    return `${sign}₹${lk >= 10 || lk % 1 === 0 ? Math.round(lk) : lk.toFixed(1)}L`;
  }
  if (abs >= 1000) {
    return `${sign}₹${Math.round(abs / 1000)}k`;
  }
  return `${sign}₹${Math.round(abs)}`;
}

function getNiceScale(minVal: number, maxVal: number): {
  min: number;
  max: number;
  ticks: number[];
} {
  const lo = Math.min(0, minVal);
  const hi = Math.max(0, maxVal);
  if (lo === 0 && hi === 0) {
    return { min: 0, max: 100000, ticks: [0, 50000, 100000] };
  }

  const rawRange = hi - lo || 100000;
  const rawStep = rawRange / 3;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const normalized = rawStep / magnitude;
  let niceNormalized = 1;
  if (normalized <= 1) niceNormalized = 1;
  else if (normalized <= 2) niceNormalized = 2;
  else if (normalized <= 2.5) niceNormalized = 2.5;
  else if (normalized <= 5) niceNormalized = 5;
  else niceNormalized = 10;

  const step = niceNormalized * magnitude;
  const niceMin = Math.floor(lo / step) * step;
  const niceMax = Math.ceil(hi / step) * step;

  const ticks: number[] = [];
  for (let v = niceMin; v <= niceMax + step * 0.01; v += step) {
    ticks.push(Math.round(v));
  }
  return { min: niceMin, max: niceMax, ticks };
}

export const Screen10WhatIfScenarios: React.FC<WireframeScreenProps> = ({
  state,
  onUpdateState,
  onNavigate,
  chosenNeighbourhood,
}) => {
  const currentCityData = CITIES[state.city] || CITIES.blr;

  const baselineFinancials = useMemo(
    () =>
      computeRelocationFinancials(state, chosenNeighbourhood, {
        forceBaseline: true,
      }),
    [state, chosenNeighbourhood]
  );

  const baselineExpenseBreakdown = baselineFinancials.baseline.expenseBreakdown;
  const baselineMovingCosts = baselineFinancials.baseline.movingCosts;
  const baselineCore = baselineFinancials.baseline.core;
  const baselineCommuteEstimate = baselineFinancials.baseline.commuteEstimate;

  const { officeDaysPerWeek: baselineOfficeDays, isLegacyDefaultAttendance } =
    resolveOfficeAttendance(state);
  const isLegacyCommuteEstimate =
    baselineCommuteEstimate.isLegacyEstimate ||
    state.commuteModelVersion !== COMMUTE_MODEL_VERSION;

  const baselineRentEsc =
    state.annualRentIncreasePct !== undefined && Number.isFinite(state.annualRentIncreasePct)
      ? state.annualRentIncreasePct
      : DEFAULT_PROJECTION_ASSUMPTIONS.annualRentIncreasePct;
  const baselineSalaryGrowth =
    state.annualSalaryGrowthPct !== undefined && Number.isFinite(state.annualSalaryGrowthPct)
      ? state.annualSalaryGrowthPct
      : DEFAULT_PROJECTION_ASSUMPTIONS.annualSalaryGrowthPct;
  const baselineNonRentInfl =
    state.annualNonRentInflationPct !== undefined && Number.isFinite(state.annualNonRentInflationPct)
      ? state.annualNonRentInflationPct
      : DEFAULT_PROJECTION_ASSUMPTIONS.annualNonRentInflationPct;
  const baselineReturnRate =
    state.investmentReturnRate !== undefined && Number.isFinite(state.investmentReturnRate)
      ? state.investmentReturnRate
      : DEFAULT_PROJECTION_ASSUMPTIONS.annualInvestmentReturnPct;

  const baselineAccCategory = PROPERTIES[state.prop]?.[1] || 'alone';
  const isBaselineSolo = baselineAccCategory === 'alone';
  const alternativeProp: PropertyType = isBaselineSolo ? 's2' : 'b1';

  const currentHousingLabel = isBaselineSolo
    ? 'Living independently'
    : `Current housing (${SHORT_HOUSING[state.prop] || 'Shared'})`;
  const altHousingLabel = isBaselineSolo
    ? 'Shared accommodation'
    : 'Living independently (1 BHK)';

  const currentHousingShort = isBaselineSolo
    ? `independent ${SHORT_HOUSING[state.prop] || 'flat'}`
    : (SHORT_HOUSING[state.prop] || 'shared housing').toLowerCase();
  const altHousingShort = isBaselineSolo
    ? 'shared accommodation'
    : 'independent 1 BHK';

  const initialApplied = state.appliedScenario ?? null;
  const hasLegacyAppliedProjection = Boolean(
    initialApplied && !isCurrentProjectionModel(initialApplied.projectionModelVersion)
  );

  // Local control state (transient preview; never mutates baseline until Apply is clicked)
  const [officeDays, setOfficeDays] = useState<number>(
    initialApplied?.officeDays ?? baselineOfficeDays
  );
  const [showCustomOfficeDays, setShowCustomOfficeDays] = useState<boolean>(() => {
    const startDays = initialApplied?.officeDays ?? baselineOfficeDays;
    return ![0, 2, 3, 5].includes(startDays);
  });
  const [housingMode, setHousingMode] = useState<HousingMode>(
    initialApplied?.housingMode ?? 'current'
  );

  // Explicit per-category override conflict decisions ('manual' = keep user override, 'calculated' = use model estimate)
  const [overrideDecisions, setOverrideDecisions] = useState<ScenarioOverrideDecisions>(
    () => ({
      trans: initialApplied?.overrideDecisions?.trans ?? 'manual',
      rent: initialApplied?.overrideDecisions?.rent ?? 'manual',
      util: initialApplied?.overrideDecisions?.util ?? 'manual',
      food: initialApplied?.overrideDecisions?.food ?? 'manual',
      net: initialApplied?.overrideDecisions?.net ?? 'manual',
    })
  );

  // Primary projection rate: annual rent escalation
  const [annualRentIncreasePct, setAnnualRentIncreasePct] = useState<number>(
    initialApplied?.annualRentIncreasePct ?? baselineRentEsc
  );
  const [isCustomRentOpen, setIsCustomRentOpen] = useState<boolean>(() => {
    const startVal = initialApplied?.annualRentIncreasePct ?? baselineRentEsc;
    return !PRESET_RENT_INCREASES.includes(
      startVal as (typeof PRESET_RENT_INCREASES)[number]
    );
  });
  const [customRentText, setCustomRentText] = useState<string>(
    String(initialApplied?.annualRentIncreasePct ?? baselineRentEsc)
  );
  const [rentError, setRentError] = useState<string | null>(null);

  // Advanced projection assumptions (collapsed by default)
  const [advancedOpen, setAdvancedOpen] = useState<boolean>(false);
  const [salaryGrowthPct, setSalaryGrowthPct] = useState<number>(
    initialApplied?.annualSalaryGrowthPct ?? baselineSalaryGrowth
  );
  const [salaryGrowthText, setSalaryGrowthText] = useState<string>(
    String(initialApplied?.annualSalaryGrowthPct ?? baselineSalaryGrowth)
  );
  const [salaryGrowthError, setSalaryGrowthError] = useState<string | null>(null);

  const [nonRentInflationPct, setNonRentInflationPct] = useState<number>(
    initialApplied?.annualNonRentInflationPct ?? baselineNonRentInfl
  );
  const [nonRentInflationText, setNonRentInflationText] = useState<string>(
    String(initialApplied?.annualNonRentInflationPct ?? baselineNonRentInfl)
  );
  const [nonRentInflationError, setNonRentInflationError] = useState<string | null>(null);

  const [investmentReturnRate, setInvestmentReturnRate] = useState<number>(
    initialApplied?.investmentReturnRate ?? baselineReturnRate
  );
  const [isCustomReturnOpen, setIsCustomReturnOpen] = useState<boolean>(() => {
    const startVal = initialApplied?.investmentReturnRate ?? baselineReturnRate;
    return !RETURN_RATE_OPTIONS.some((o) => o.value === startVal);
  });
  const [customReturnText, setCustomReturnText] = useState<string>(
    String(initialApplied?.investmentReturnRate ?? baselineReturnRate)
  );
  const [returnError, setReturnError] = useState<string | null>(null);

  const [methodologyOpen, setMethodologyOpen] = useState<boolean>(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  // Re-sync local controls cleanly when switching assessments or when appliedScenario is changed externally
  const syncSignature = `${state.journeyId || ''}|${state.savedPlanId || ''}|${
    state.appliedScenario?.appliedAt || 'none'
  }`;
  useEffect(() => {
    const app = state.appliedScenario ?? null;
    const nextDays = app?.officeDays ?? baselineOfficeDays;
    const nextRent = app?.annualRentIncreasePct ?? baselineRentEsc;
    const nextSalG = app?.annualSalaryGrowthPct ?? baselineSalaryGrowth;
    const nextNri = app?.annualNonRentInflationPct ?? baselineNonRentInfl;
    const nextRet = app?.investmentReturnRate ?? baselineReturnRate;

    setOfficeDays(nextDays);
    setShowCustomOfficeDays(![0, 2, 3, 5].includes(nextDays));
    setHousingMode(app?.housingMode ?? 'current');
    setOverrideDecisions({
      trans: app?.overrideDecisions?.trans ?? 'manual',
      rent: app?.overrideDecisions?.rent ?? 'manual',
      util: app?.overrideDecisions?.util ?? 'manual',
      food: app?.overrideDecisions?.food ?? 'manual',
      net: app?.overrideDecisions?.net ?? 'manual',
    });

    setAnnualRentIncreasePct(nextRent);
    setIsCustomRentOpen(
      !PRESET_RENT_INCREASES.includes(nextRent as (typeof PRESET_RENT_INCREASES)[number])
    );
    setCustomRentText(String(nextRent));
    setRentError(null);

    setSalaryGrowthPct(nextSalG);
    setSalaryGrowthText(String(nextSalG));
    setSalaryGrowthError(null);

    setNonRentInflationPct(nextNri);
    setNonRentInflationText(String(nextNri));
    setNonRentInflationError(null);

    setInvestmentReturnRate(nextRet);
    setIsCustomReturnOpen(!RETURN_RATE_OPTIONS.some((o) => o.value === nextRet));
    setCustomReturnText(String(nextRet));
    setReturnError(null);
    setHoveredIdx(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncSignature]);

  // Baseline financial numbers (centralised exact match with Step 07)
  const inHand = baselineCore.projectedTakeHome;
  const commitments = baselineCore.commitments;
  const baseRent = baselineExpenseBreakdown.rent;
  const baseCommute = baselineExpenseBreakdown.trans;
  const baseUtilities = baselineExpenseBreakdown.util;
  const baseFood = baselineExpenseBreakdown.food;
  const baseNet = baselineExpenseBreakdown.net;
  const baseLivingExpenses = baselineCore.projectedLiving;
  const baselineMonthlySavings = baselineCore.projectedSavings;

  // Detect explicit manual overrides (preserving ₹0 as a valid manual override!)
  const hasManualRentOverride = state.ov?.rent !== undefined && Number.isFinite(state.ov.rent);
  const hasManualUtilOverride = state.ov?.util !== undefined && Number.isFinite(state.ov.util);
  const hasManualFoodOverride = state.ov?.food !== undefined && Number.isFinite(state.ov.food);
  const hasManualNetOverride = state.ov?.net !== undefined && Number.isFinite(state.ov.net);
  const hasManualTransOverride = baselineCommuteEstimate.isManualOverride;

  // Calculated neighbourhood-specific alternative housing estimates (NEVER silently scaled from manual override!)
  const benchmarkAltRent = useMemo(
    () => Math.round(calculateRent(state.city, chosenNeighbourhood.a[3], alternativeProp)),
    [state.city, chosenNeighbourhood.a, alternativeProp]
  );

  const activeInclusions = useMemo(
    () => normalizeAccommodationInclusions(state.accommodationInclusions),
    [state.accommodationInclusions]
  );
  const altInclusionsApplicable = isInclusionRelevantProperty(alternativeProp);

  const altUtilCalc = useMemo(
    () =>
      calculateUtilitiesCost({
        cityKey: state.city,
        propType: alternativeProp,
        utilitiesIncluded: altInclusionsApplicable ? activeInclusions.utilitiesIncluded : false,
        separateUtilityBudget: altInclusionsApplicable
          ? activeInclusions.separateUtilityBudget
          : undefined,
        inclusionsApplicable: altInclusionsApplicable,
        acMonthlyModifierOverride: currentCityData.acMonthlyModifier,
      }),
    [state.city, alternativeProp, altInclusionsApplicable, activeInclusions, currentCityData.acMonthlyModifier]
  );

  const altFoodCalc = useMemo(
    () =>
      calculateFoodCost({
        foodHabit: state.food,
        lifestyleTier: state.life,
        mealsIncluded: altInclusionsApplicable ? activeInclusions.mealsIncluded : false,
        separateFoodBudget: altInclusionsApplicable ? activeInclusions.separateFoodBudget : undefined,
        inclusionsApplicable: altInclusionsApplicable,
      }),
    [state.food, state.life, altInclusionsApplicable, activeInclusions]
  );

  const altNetCalc = useMemo(
    () =>
      calculateInternetCost({
        propType: alternativeProp,
        internetIncluded: altInclusionsApplicable ? activeInclusions.internetIncluded : false,
        inclusionsApplicable: altInclusionsApplicable,
      }),
    [alternativeProp, altInclusionsApplicable, activeInclusions]
  );

  // Conflict flags (only surface when the user actively shifts away from baseline)
  const hasOverrideAttendanceConflict =
    hasManualTransOverride && officeDays !== baselineOfficeDays;
  const hasRentConflict = hasManualRentOverride && housingMode === 'alternative';
  const hasUtilConflict = hasManualUtilOverride && housingMode === 'alternative';
  const hasFoodConflict = hasManualFoodOverride && housingMode === 'alternative';
  const hasNetConflict = hasManualNetOverride && housingMode === 'alternative';

  const altRentEstimate =
    hasRentConflict && overrideDecisions.rent !== 'calculated'
      ? (state.ov!.rent as number)
      : benchmarkAltRent;
  const altUtilitiesEstimate =
    hasUtilConflict && overrideDecisions.util !== 'calculated'
      ? (state.ov!.util as number)
      : altUtilCalc.amount;
  const altFoodEstimate =
    hasFoodConflict && overrideDecisions.food !== 'calculated'
      ? (state.ov!.food as number)
      : altFoodCalc.amount;
  const altNetEstimate =
    hasNetConflict && overrideDecisions.net !== 'calculated'
      ? (state.ov!.net as number)
      : altNetCalc.amount;

  const scenarioCommuteEstimate = useMemo(() => {
    const respectManualOverride =
      hasManualTransOverride &&
      (!hasOverrideAttendanceConflict || overrideDecisions.trans !== 'calculated');

    return calculateCommuteCosts({
      oneWayRoadKm: baselineFinancials.commute.roadKm,
      oneWayDurationMin: baselineFinancials.commute.effectiveMin,
      baselineDurationMin: baselineFinancials.commute.baselineMin,
      transportMode: state.tr,
      officeDaysPerWeek: officeDays,
      assumptions: state.commuteAssumptions,
      manualMonthlyOverride: respectManualOverride
        ? baselineCommuteEstimate.manualOverrideAmount ?? undefined
        : undefined,
      routeSource: baselineFinancials.commute.routeSource,
      isModeledFallback: !baselineFinancials.commute.hasValidRoute,
      isLegacyDefaultAttendance:
        officeDays === baselineOfficeDays && isLegacyDefaultAttendance,
      isLegacyEstimate:
        officeDays === baselineOfficeDays && isLegacyCommuteEstimate,
    });
  }, [
    baselineFinancials.commute.roadKm,
    baselineFinancials.commute.effectiveMin,
    baselineFinancials.commute.baselineMin,
    baselineFinancials.commute.routeSource,
    baselineFinancials.commute.hasValidRoute,
    state.tr,
    state.commuteAssumptions,
    officeDays,
    baselineOfficeDays,
    hasManualTransOverride,
    hasOverrideAttendanceConflict,
    overrideDecisions.trans,
    baselineCommuteEstimate.manualOverrideAmount,
    isLegacyDefaultAttendance,
    isLegacyCommuteEstimate,
  ]);

  // Active adjusted monthly values
  const adjustedRent = housingMode === 'alternative' ? altRentEstimate : baseRent;
  const adjustedUtilities =
    housingMode === 'alternative' ? altUtilitiesEstimate : baseUtilities;
  const adjustedFood = housingMode === 'alternative' ? altFoodEstimate : baseFood;
  const adjustedNet = housingMode === 'alternative' ? altNetEstimate : baseNet;
  const adjustedCommute = scenarioCommuteEstimate.totalMonthlyCost;
  const effectiveProp: PropertyType =
    housingMode === 'alternative' ? alternativeProp : state.prop;

  const fixedOtherLivingExpenses =
    baseLivingExpenses - baseRent - baseCommute - baseUtilities - baseFood - baseNet;
  const adjustedLivingExpenses =
    adjustedRent +
    adjustedCommute +
    adjustedUtilities +
    adjustedFood +
    adjustedNet +
    fixedOtherLivingExpenses;

  const adjustedMovingCosts = useMemo(
    () =>
      calculateMovingCosts(state.from, state.city, adjustedRent, effectiveProp, state),
    [state, adjustedRent, effectiveProp]
  );

  const adjustedCore = useMemo(
    () =>
      computeFinancialCore({
        currentTakeHome: baselineCore.currentTakeHome,
        currentLiving: baselineCore.currentLiving,
        commitments,
        projectedTakeHome: inHand,
        projectedLiving: adjustedLivingExpenses,
        refundableDeposit: adjustedMovingCosts.securityDeposit,
        refundableUtilityDeposit: adjustedMovingCosts.refundableUtilityDeposit,
        nonRefundableCost: adjustedMovingCosts.totalNonRecoverableCost,
        totalUpfrontCashOverride: adjustedMovingCosts.totalDay1CashRequired,
      }),
    [
      baselineCore.currentTakeHome,
      baselineCore.currentLiving,
      commitments,
      inHand,
      adjustedLivingExpenses,
      adjustedMovingCosts,
    ]
  );

  const adjustedMonthlySavings = adjustedCore.projectedSavings;
  const monthlyDelta = adjustedMonthlySavings - baselineMonthlySavings;
  const adjustedSavingsRate = adjustedCore.projectedSavingsRate;
  const depositDelta =
    adjustedMovingCosts.securityDeposit - baselineMovingCosts.securityDeposit;
  const recoveryMonths = adjustedCore.economicRecoveryMonths;

  // Centralized 36-month projections (single source of truth!)
  const hasAnyValidationError = Boolean(
    rentError || salaryGrowthError || nonRentInflationError || returnError
  );

  const baselineProjection = useMemo(
    () =>
      calculateMultiYearProjection({
        projectedMonthlyTakeHome: inHand,
        monthlyNonRentExpenses: baseLivingExpenses - baseRent,
        monthlyCommitments: commitments,
        monthlyRent: baseRent,
        annualRentIncreasePct: baselineRentEsc,
        annualSalaryGrowthPct: baselineSalaryGrowth,
        annualNonRentInflationPct: baselineNonRentInfl,
        annualInvestmentReturnPct: baselineReturnRate,
        durationMonths: DEFAULT_PROJECTION_ASSUMPTIONS.durationMonths,
        nonRefundableRelocationCost: baselineMovingCosts.totalNonRecoverableCost,
        refundableDepositLocked: baselineMovingCosts.securityDeposit,
      }),
    [
      inHand,
      baseLivingExpenses,
      baseRent,
      commitments,
      baselineRentEsc,
      baselineSalaryGrowth,
      baselineNonRentInfl,
      baselineReturnRate,
      baselineMovingCosts.totalNonRecoverableCost,
      baselineMovingCosts.securityDeposit,
    ]
  );

  const adjustedProjection = useMemo(
    () =>
      calculateMultiYearProjection({
        projectedMonthlyTakeHome: inHand,
        monthlyNonRentExpenses: adjustedLivingExpenses - adjustedRent,
        monthlyCommitments: commitments,
        monthlyRent: adjustedRent,
        annualRentIncreasePct,
        annualSalaryGrowthPct: salaryGrowthPct,
        annualNonRentInflationPct: nonRentInflationPct,
        annualInvestmentReturnPct: investmentReturnRate,
        durationMonths: DEFAULT_PROJECTION_ASSUMPTIONS.durationMonths,
        nonRefundableRelocationCost: adjustedMovingCosts.totalNonRecoverableCost,
        refundableDepositLocked: adjustedMovingCosts.securityDeposit,
      }),
    [
      inHand,
      adjustedLivingExpenses,
      adjustedRent,
      commitments,
      annualRentIncreasePct,
      salaryGrowthPct,
      nonRentInflationPct,
      investmentReturnRate,
      adjustedMovingCosts.totalNonRecoverableCost,
      adjustedMovingCosts.securityDeposit,
    ]
  );

  const currentCityProjection = useMemo(
    () =>
      calculateCurrentCityProjection({
        currentMonthlyTakeHome: baselineCore.currentTakeHome,
        currentMonthlyLivingExpenses: baselineCore.currentLiving,
        monthlyCommitments: commitments,
        annualRentIncreasePct,
        annualSalaryGrowthPct: salaryGrowthPct,
        annualNonRentInflationPct: nonRentInflationPct,
        annualInvestmentReturnPct: investmentReturnRate,
        durationMonths: DEFAULT_PROJECTION_ASSUMPTIONS.durationMonths,
      }),
    [
      baselineCore.currentTakeHome,
      baselineCore.currentLiving,
      commitments,
      annualRentIncreasePct,
      salaryGrowthPct,
      nonRentInflationPct,
      investmentReturnRate,
    ]
  );

  const hasCurrentCityCurve = baselineCore.currentTakeHome > 0;
  const baselineSeries = baselineProjection.monthlySeries.map((p) => p.endingBalance);
  const adjustedSeries = adjustedProjection.monthlySeries.map((p) => p.endingBalance);
  const currentCitySeries = currentCityProjection.monthlySeries.map((p) => p.endingBalance);

  const year1Savings = adjustedSeries[12];
  const baseline36m = baselineProjection.endingBalance;
  const adjusted36m = adjustedProjection.endingBalance;
  const diff36m = adjusted36m - baseline36m;
  const currentCity36m = currentCityProjection.endingBalance;

  const isAtBaseline =
    officeDays === baselineOfficeDays &&
    housingMode === 'current' &&
    annualRentIncreasePct === baselineRentEsc &&
    salaryGrowthPct === baselineSalaryGrowth &&
    nonRentInflationPct === baselineNonRentInfl &&
    investmentReturnRate === baselineReturnRate &&
    adjustedCommute === baseCommute &&
    !hasLegacyAppliedProjection;

  const matchesApplied = Boolean(
    state.appliedScenario &&
      !hasLegacyAppliedProjection &&
      state.appliedScenario.officeDays === officeDays &&
      state.appliedScenario.housingMode === housingMode &&
      state.appliedScenario.annualRentIncreasePct === annualRentIncreasePct &&
      (state.appliedScenario.annualSalaryGrowthPct ?? 0) === salaryGrowthPct &&
      (state.appliedScenario.annualNonRentInflationPct ?? 0) === nonRentInflationPct &&
      state.appliedScenario.investmentReturnRate === investmentReturnRate &&
      state.appliedScenario.adjustedCommute === adjustedCommute &&
      state.appliedScenario.adjustedRent === adjustedRent &&
      state.appliedScenario.adjustedUtilities === adjustedUtilities &&
      (state.appliedScenario.adjustedFood ?? baseFood) === adjustedFood &&
      (state.appliedScenario.adjustedInternet ?? baseNet) === adjustedNet
  );

  const canApply = !hasAnyValidationError && !isAtBaseline && !matchesApplied;
  const isDeficit = adjustedMonthlySavings < 0;

  const hasAdvancedChanges =
    salaryGrowthPct !== baselineSalaryGrowth ||
    nonRentInflationPct !== baselineNonRentInfl ||
    investmentReturnRate !== baselineReturnRate;

  const disclosures = useMemo(
    () =>
      getProjectionCalculationDisclosures({
        durationMonths: DEFAULT_PROJECTION_ASSUMPTIONS.durationMonths,
        annualRentIncreasePct,
        annualSalaryGrowthPct: salaryGrowthPct,
        annualNonRentInflationPct: nonRentInflationPct,
        annualInvestmentReturnPct: investmentReturnRate,
      }),
    [annualRentIncreasePct, salaryGrowthPct, nonRentInflationPct, investmentReturnRate]
  );

  // Input handlers with honest inline validation (never silently clamping!)
  const handleSelectRentPreset = (val: number) => {
    setIsCustomRentOpen(false);
    setCustomRentText(String(val));
    setRentError(null);
    setAnnualRentIncreasePct(val);
  };

  const handleOpenCustomRent = () => {
    setIsCustomRentOpen(true);
    const check = parseProjectionPercentInput(
      customRentText,
      PROJECTION_RATE_LIMITS.rentIncrease
    );
    if (check.valid && check.value !== null) {
      setRentError(null);
      setAnnualRentIncreasePct(check.value);
    } else {
      setRentError(check.error);
    }
  };

  const handleCustomRentChange = (raw: string) => {
    setCustomRentText(raw);
    const check = parseProjectionPercentInput(raw, PROJECTION_RATE_LIMITS.rentIncrease);
    if (check.valid && check.value !== null) {
      setRentError(null);
      setAnnualRentIncreasePct(check.value);
    } else {
      setRentError(check.error);
    }
  };

  const handleSalaryGrowthChange = (raw: string) => {
    setSalaryGrowthText(raw);
    const check = parseProjectionPercentInput(raw, PROJECTION_RATE_LIMITS.salaryGrowth);
    if (check.valid && check.value !== null) {
      setSalaryGrowthError(null);
      setSalaryGrowthPct(check.value);
    } else {
      setSalaryGrowthError(check.error);
    }
  };

  const handleNonRentInflationChange = (raw: string) => {
    setNonRentInflationText(raw);
    const check = parseProjectionPercentInput(
      raw,
      PROJECTION_RATE_LIMITS.nonRentInflation
    );
    if (check.valid && check.value !== null) {
      setNonRentInflationError(null);
      setNonRentInflationPct(check.value);
    } else {
      setNonRentInflationError(check.error);
    }
  };

  const handleSelectReturnPreset = (val: number) => {
    setIsCustomReturnOpen(false);
    setCustomReturnText(String(val));
    setReturnError(null);
    setInvestmentReturnRate(val);
  };

  const handleOpenCustomReturn = () => {
    setIsCustomReturnOpen(true);
    const check = parseProjectionPercentInput(
      customReturnText,
      PROJECTION_RATE_LIMITS.investmentReturn
    );
    if (check.valid && check.value !== null) {
      setReturnError(null);
      setInvestmentReturnRate(check.value);
    } else {
      setReturnError(check.error);
    }
  };

  const handleCustomReturnChange = (raw: string) => {
    setCustomReturnText(raw);
    const check = parseProjectionPercentInput(
      raw,
      PROJECTION_RATE_LIMITS.investmentReturn
    );
    if (check.valid && check.value !== null) {
      setReturnError(null);
      setInvestmentReturnRate(check.value);
    } else {
      setReturnError(check.error);
    }
  };

  const setCategoryDecision = (
    cat: keyof ScenarioOverrideDecisions,
    decision: 'manual' | 'calculated'
  ) => {
    setOverrideDecisions((prev) => ({ ...prev, [cat]: decision }));
  };

  const commitScenario = (forceUpgradeLegacy = false) => {
    if (hasAnyValidationError) return;
    if (!forceUpgradeLegacy && !canApply) return;

    const payload: AppliedScenario = {
      officeDays,
      baselineOfficeDays,
      housingMode,
      housingLabel:
        housingMode === 'alternative' ? altHousingLabel : currentHousingLabel,
      annualRentIncreasePct,
      annualSalaryGrowthPct: salaryGrowthPct,
      annualNonRentInflationPct: nonRentInflationPct,
      investmentReturnRate,
      projectionDurationMonths: DEFAULT_PROJECTION_ASSUMPTIONS.durationMonths,
      projectionModelVersion: PROJECTION_MODEL_VERSION,
      accommodationInclusions: state.accommodationInclusions,
      baselineSnapshot: {
        officeDays: baselineOfficeDays,
        prop: state.prop,
        rent: baseRent,
        commute: baseCommute,
        utilities: baseUtilities,
        food: baseFood,
        internet: baseNet,
        livingExpenses: baseLivingExpenses,
        monthlySavings: baselineMonthlySavings,
        deposit: baselineMovingCosts.securityDeposit,
        nonRecoverableCost: baselineMovingCosts.totalNonRecoverableCost,
      },
      overrideDecisions,
      adjustedRent,
      adjustedCommute,
      adjustedCommuteFixed: scenarioCommuteEstimate.fixedMonthlyCost,
      adjustedCommuteVariable: scenarioCommuteEstimate.variableMonthlyCost,
      adjustedCommuteTrips: scenarioCommuteEstimate.monthlyCommuteTrips,
      adjustedCommuteDistanceKm: scenarioCommuteEstimate.monthlyCommuteDistanceKm,
      adjustedUtilities,
      adjustedFood,
      adjustedInternet: adjustedNet,
      housingInclusionsApplied:
        isInclusionRelevantProperty(effectiveProp) &&
        (activeInclusions.mealsIncluded ||
          activeInclusions.utilitiesIncluded ||
          activeInclusions.internetIncluded),
      adjustedMonthlyExpenses: adjustedLivingExpenses,
      adjustedMonthlySavings,
      adjustedSavingsRate: adjustedSavingsRate !== null ? adjustedSavingsRate : 0,
      adjustedDay1Cash: adjustedMovingCosts.totalDay1CashRequired,
      adjustedNonRecoverableCost: adjustedMovingCosts.totalNonRecoverableCost,
      adjustedDeposit: adjustedMovingCosts.securityDeposit,
      wealth1Yr: Math.round(year1Savings),
      wealth3Yr: Math.round(adjusted36m),
      cumulativeContributions3Yr: Math.round(adjustedProjection.cumulativeContributions),
      hypotheticalInvestmentGrowth3Yr: Math.round(
        adjustedProjection.hypotheticalInvestmentGrowth
      ),
      netBenefitAfterRelocationCost3Yr: Math.round(
        adjustedProjection.netAfterNonRefundableCost
      ),
      monthlyDelta,
      appliedAt: new Date().toISOString(),
    };
    onUpdateState({ appliedScenario: payload });
  };

  const handleResetToBaseline = () => {
    setOfficeDays(baselineOfficeDays);
    setShowCustomOfficeDays(![0, 2, 3, 5].includes(baselineOfficeDays));
    setHousingMode('current');
    setOverrideDecisions({
      trans: 'manual',
      rent: 'manual',
      util: 'manual',
      food: 'manual',
      net: 'manual',
    });
    setAnnualRentIncreasePct(baselineRentEsc);
    setIsCustomRentOpen(
      !PRESET_RENT_INCREASES.includes(
        baselineRentEsc as (typeof PRESET_RENT_INCREASES)[number]
      )
    );
    setCustomRentText(String(baselineRentEsc));
    setRentError(null);
    setSalaryGrowthPct(baselineSalaryGrowth);
    setSalaryGrowthText(String(baselineSalaryGrowth));
    setSalaryGrowthError(null);
    setNonRentInflationPct(baselineNonRentInfl);
    setNonRentInflationText(String(baselineNonRentInfl));
    setNonRentInflationError(null);
    setInvestmentReturnRate(baselineReturnRate);
    setIsCustomReturnOpen(
      !RETURN_RATE_OPTIONS.some((o) => o.value === baselineReturnRate)
    );
    setCustomReturnText(String(baselineReturnRate));
    setReturnError(null);
    if (state.appliedScenario) {
      onUpdateState({ appliedScenario: null });
    }
  };

  const officeText = formatOfficeAttendanceLabel(officeDays, {
    short: true,
    isLegacyDefault: officeDays === baselineOfficeDays && isLegacyDefaultAttendance,
  }).toLowerCase();
  const housingText =
    housingMode === 'alternative' ? altHousingShort : currentHousingShort;

  const explanationText = isAtBaseline
    ? `Showing your original assessment: ${officeText}, ${housingText}, and ${baselineRentEsc}% annual rent escalation.`
    : isDeficit
    ? `With ${officeText}, ${housingText}, and ${annualRentIncreasePct}% annual rent escalation, projected expenses exceed your take-home pay by ${formatINR(Math.abs(adjustedMonthlySavings))}/mo.`
    : `With ${officeText}, ${housingText}, and ${annualRentIncreasePct}% annual rent escalation, projected monthly savings shift by ${formatSignedINR(monthlyDelta)} and 36-month balance shifts by ${formatSignedINR(diff36m)} vs. baseline.`;

  // Chart geometry (SVG viewBox 600 × 220)
  const chartW = 600;
  const chartH = 220;
  const padL = 56;
  const padR = 18;
  const padT = 16;
  const padB = 34;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const allValues = hasCurrentCityCurve
    ? [...baselineSeries, ...adjustedSeries, ...currentCitySeries]
    : [...baselineSeries, ...adjustedSeries];
  const scale = getNiceScale(Math.min(...allValues), Math.max(...allValues));
  const ySpan = scale.max - scale.min || 1;
  const xForMonth = (m: number) => padL + (m / 36) * plotW;
  const yForVal = (v: number) => padT + (1 - (v - scale.min) / ySpan) * plotH;

  const makePath = (vals: number[]) =>
    vals
      .map((v, m) => `${m === 0 ? 'M' : 'L'}${xForMonth(m).toFixed(1)},${yForVal(v).toFixed(1)}`)
      .join(' ');

  const milestoneMonths = [0, 12, 24, 36];
  const milestoneLabels = ['Start', 'Year 1 (12m)', 'Year 2 (24m)', 'Year 3 (36m)'];
  const activeHoverMonth = hoveredIdx !== null ? hoveredIdx : null;

  const housingConflicts = [
    hasRentConflict
      ? {
          key: 'rent' as const,
          label: 'Rent',
          manualAmount: state.ov!.rent as number,
          calculatedAmount: benchmarkAltRent,
        }
      : null,
    hasUtilConflict
      ? {
          key: 'util' as const,
          label: 'Utilities',
          manualAmount: state.ov!.util as number,
          calculatedAmount: altUtilCalc.amount,
        }
      : null,
    hasFoodConflict
      ? {
          key: 'food' as const,
          label: 'Food',
          manualAmount: state.ov!.food as number,
          calculatedAmount: altFoodCalc.amount,
        }
      : null,
    hasNetConflict
      ? {
          key: 'net' as const,
          label: 'Internet',
          manualAmount: state.ov!.net as number,
          calculatedAmount: altNetCalc.amount,
        }
      : null,
  ].filter(Boolean) as Array<{
    key: 'rent' | 'util' | 'food' | 'net';
    label: string;
    manualAmount: number;
    calculatedAmount: number;
  }>;

  return (
    <div className="ww-scope min-h-screen w-full bg-white text-[#162117] flex flex-col">
      <AssessmentHeader
        currentStep={8}
        totalSteps={9}
        stepLabel="What-if scenarios"
        onLogoClick={() => onNavigate(1)}
        onSavedPlansClick={() => onNavigate(12)}
      />

      {/* Legacy saved projection opt-in notice */}
      {hasLegacyAppliedProjection && initialApplied && (
        <div
          role="status"
          className="w-full bg-[#FEF6DF] border-b border-[#F2DDA4]"
        >
          <div className="max-w-[1160px] mx-auto px-6 sm:px-8 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12.5px] text-[#7A4F01]">
            <div className="flex items-start sm:items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
              <span>
                This saved scenario uses an older projection model (saved 3-year total:{' '}
                <strong className="tabular-nums">{formatINR(initialApplied.wealth3Yr)}</strong>).
                Your saved figure is preserved until you choose to update it.
              </span>
            </div>
            <button
              type="button"
              disabled={hasAnyValidationError}
              onClick={() => commitScenario(true)}
              className="px-3.5 py-1.5 rounded-full bg-[#7A4F01] text-white text-[12px] font-semibold hover:bg-[#5F3D01] transition-colors cursor-pointer shrink-0 self-start sm:self-auto disabled:opacity-50"
            >
              Update to latest projection model
            </button>
          </div>
        </div>
      )}

      {/* Subtle notice when an upstream edit cleared a previously applied What-if scenario */}
      {!state.appliedScenario && state.scenarioInvalidatedNotice && (
        <div
          role="status"
          aria-live="polite"
          className="w-full bg-[#F4F5F0] border-b border-[#EAEDE8]"
        >
          <div className="max-w-[1160px] mx-auto px-6 sm:px-8 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px] text-[#162117]">
            <span className="min-w-0">{state.scenarioInvalidatedNotice.reason}</span>
            <button
              type="button"
              onClick={() => onUpdateState({ scenarioInvalidatedNotice: null })}
              className="text-[#626B60] hover:text-[#162117] whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Applied confirmation banner */}
      {state.appliedScenario && !hasLegacyAppliedProjection && (
        <div
          role="status"
          aria-live="polite"
          className="w-full bg-[#ECF9E0] border-b border-[#163300]"
        >
          <div className="max-w-[1160px] mx-auto px-6 sm:px-8 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-[13.5px] font-medium text-[#163300]">
              <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={2.2} />
              <span>
                Adjusted scenario applied — your Relocation Verdict &amp; Blueprint now reflect these assumptions.
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={handleResetToBaseline}
                className="text-[12.5px] font-medium text-[#163300] underline underline-offset-2 hover:opacity-75 transition-opacity cursor-pointer"
              >
                Restore original plan
              </button>
              <button
                type="button"
                onClick={() => onNavigate(11)}
                className="px-4 py-1.5 rounded-full bg-[#163300] text-white text-[12.5px] font-semibold hover:bg-[#1E4400] transition-colors cursor-pointer whitespace-nowrap"
              >
                View updated verdict
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1160px] mx-auto px-6 sm:px-8 pt-8 sm:pt-10 pb-12">
        {/* Page Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 pb-6 border-b border-[#EAEDE8]">
          <div>
            <h1 className="text-[30px] sm:text-[36px] font-bold tracking-[-0.025em] leading-[1.12] text-[#163300]">
              What if your plans change?
            </h1>
            <p className="text-[14.5px] text-[#626B60] mt-2 leading-relaxed">
              Explore different scenarios and see how they affect your expenses and 3-year savings outlook.
            </p>
          </div>
          <p className="text-[12.5px] text-[#626B60] md:text-right shrink-0">
            {chosenNeighbourhood.a[0]}, {currentCityData.name} · Projections are estimates, not guarantees
          </p>
        </div>

        {/* Two-column workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 pt-8 items-start">
          {/* Left Column: Scenario Controls */}
          <section aria-label="Scenario adjustments" className="lg:col-span-5 space-y-6">
            {/* 1. Office attendance */}
            <div className="pb-6 border-b border-[#EAEDE8]">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[14.5px] font-semibold text-[#162117]">
                  Office attendance
                </h2>
                <span className="text-[11.5px] text-[#626B60] tabular-nums">
                  Baseline:{' '}
                  {formatOfficeAttendanceLabel(baselineOfficeDays, {
                    short: true,
                    isLegacyDefault: isLegacyDefaultAttendance,
                  })}
                </span>
              </div>
              <p className="text-[12.5px] text-[#626B60] mt-1 leading-relaxed">
                Scales only trip- and distance-based variable commute costs relative to your baseline while keeping fixed costs unchanged.
              </p>
              <div
                role="radiogroup"
                aria-label="Office attendance per week"
                className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2.5 mt-3.5"
              >
                {OFFICE_OPTIONS.map((opt) => {
                  const selected = !showCustomOfficeDays && officeDays === opt.days;
                  return (
                    <button
                      key={opt.days}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        setShowCustomOfficeDays(false);
                        setOfficeDays(opt.days);
                      }}
                      className={`px-3.5 py-2.5 rounded-xl border text-[13px] font-medium transition-colors cursor-pointer text-center ${
                        selected
                          ? 'bg-[#163300] text-white border-[#163300]'
                          : 'bg-white text-[#162117] border-[#EAEDE8] hover:border-[#C5CCC0] hover:bg-[#FAFBF9]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="mt-2.5 flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowCustomOfficeDays((v) => !v)}
                  className="text-[12px] font-medium text-[#163300] underline underline-offset-2 hover:opacity-75 cursor-pointer"
                >
                  {showCustomOfficeDays ? 'Hide custom days' : 'Choose exact days (0–7)'}
                </button>
                {showCustomOfficeDays && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {[0, 1, 2, 3, 4, 5, 6, 7].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setOfficeDays(d)}
                        className={`h-7 px-2.5 rounded-lg border text-[12px] font-medium tabular-nums cursor-pointer ${
                          officeDays === d
                            ? 'bg-[#163300] text-white border-[#163300]'
                            : 'bg-white text-[#162117] border-[#D5DBD2] hover:border-[#9CA698]'
                        }`}
                      >
                        {d}d
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Manual transportation override conflict */}
              {hasOverrideAttendanceConflict && (
                <div
                  role="alert"
                  className="mt-3 rounded-xl bg-[#FEF6DF] border border-[#F2DDA4] p-3 space-y-2 text-[12px] text-[#7A4F01]"
                >
                  <p className="leading-relaxed">
                    You entered a manual transport budget of{' '}
                    <strong className="tabular-nums">
                      {formatINR(baselineCommuteEstimate.manualOverrideAmount ?? 0)}/mo
                    </strong>{' '}
                    in Step 07. Changing attendance will not silently scale your manual budget.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setCategoryDecision('trans', 'manual')}
                      className={`px-3 py-1 rounded-full text-[11.5px] font-semibold border cursor-pointer ${
                        overrideDecisions.trans !== 'calculated'
                          ? 'bg-[#7A4F01] text-white border-[#7A4F01]'
                          : 'bg-white text-[#7A4F01] border-[#D5B567]'
                      }`}
                    >
                      Keep manual budget ({formatINR(baselineCommuteEstimate.manualOverrideAmount ?? 0)})
                    </button>
                    <button
                      type="button"
                      onClick={() => setCategoryDecision('trans', 'calculated')}
                      className={`px-3 py-1 rounded-full text-[11.5px] font-semibold border cursor-pointer ${
                        overrideDecisions.trans === 'calculated'
                          ? 'bg-[#163300] text-white border-[#163300]'
                          : 'bg-white text-[#163300] border-[#163300]/40'
                      }`}
                    >
                      Use calculated estimate ({formatINR(scenarioCommuteEstimate.calculatedMonthlyTotal)})
                    </button>
                  </div>
                </div>
              )}

              {(officeDays !== baselineOfficeDays ||
                overrideDecisions.trans === 'calculated') && (
                <p className="text-[12px] text-[#163300] mt-2.5 tabular-nums">
                  Commute estimate: {formatINR(adjustedCommute)}/mo (
                  {formatSignedINR(adjustedCommute - baseCommute)} vs. baseline)
                  {officeDays === 0 && !scenarioCommuteEstimate.isManualOverride
                    ? ' · ₹0 variable office commute'
                    : ` · ${scenarioCommuteEstimate.monthlyCommuteTrips.toFixed(1)} trips/mo`}
                </p>
              )}
            </div>

            {/* 2. Accommodation */}
            <div className="pb-6 border-b border-[#EAEDE8]">
              <h2 className="text-[14.5px] font-semibold text-[#162117]">Accommodation</h2>
              <p className="text-[12.5px] text-[#626B60] mt-1 leading-relaxed">
                {isBaselineSolo
                  ? `Sharing a 2 BHK lowers monthly rent and utility bills compared to living independently in a ${SHORT_HOUSING[state.prop] || 'flat'}.`
                  : `Compare your current ${currentHousingShort} with living independently in a 1 BHK in ${chosenNeighbourhood.a[0]}.`}
              </p>
              <div
                role="radiogroup"
                aria-label="Accommodation option"
                className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-3.5"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={housingMode === 'current'}
                  onClick={() => setHousingMode('current')}
                  className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    housingMode === 'current'
                      ? 'bg-[#163300] text-white border-[#163300]'
                      : 'bg-white text-[#162117] border-[#EAEDE8] hover:border-[#C5CCC0] hover:bg-[#FAFBF9]'
                  }`}
                >
                  <div className="text-[13px] font-semibold leading-snug">
                    {currentHousingLabel}
                  </div>
                  <div
                    className={`text-[12px] mt-1 tabular-nums ${
                      housingMode === 'current' ? 'text-white/80' : 'text-[#626B60]'
                    }`}
                  >
                    {formatINR(baseRent)} rent / mo
                  </div>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={housingMode === 'alternative'}
                  onClick={() => setHousingMode('alternative')}
                  className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    housingMode === 'alternative'
                      ? 'bg-[#163300] text-white border-[#163300]'
                      : 'bg-white text-[#162117] border-[#EAEDE8] hover:border-[#C5CCC0] hover:bg-[#FAFBF9]'
                  }`}
                >
                  <div className="text-[13px] font-semibold leading-snug">
                    {altHousingLabel}
                  </div>
                  <div
                    className={`text-[12px] mt-1 tabular-nums ${
                      housingMode === 'alternative' ? 'text-white/80' : 'text-[#626B60]'
                    }`}
                  >
                    {formatINR(altRentEstimate)} rent / mo
                  </div>
                </button>
              </div>

              {/* Explicit manual override conflict controls for rent, utilities, food, internet */}
              {housingConflicts.length > 0 && (
                <div
                  role="alert"
                  className="mt-3 rounded-xl bg-[#FEF6DF] border border-[#F2DDA4] p-3 space-y-2.5 text-[12px] text-[#7A4F01]"
                >
                  <p className="leading-relaxed">
                    You have manual Step 07 budget entries. Switching accommodation will not silently scale or overwrite them — choose which value to use for this scenario:
                  </p>
                  <div className="space-y-2">
                    {housingConflicts.map((item) => {
                      const decision = overrideDecisions[item.key] ?? 'manual';
                      return (
                        <div
                          key={item.key}
                          className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#F2DDA4]/70"
                        >
                          <span className="font-semibold text-[#5F3D01]">{item.label}</span>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => setCategoryDecision(item.key, 'manual')}
                              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer tabular-nums ${
                                decision !== 'calculated'
                                  ? 'bg-[#7A4F01] text-white border-[#7A4F01]'
                                  : 'bg-white text-[#7A4F01] border-[#D5B567]'
                              }`}
                            >
                              Keep manual ({formatINR(item.manualAmount)})
                            </button>
                            <button
                              type="button"
                              onClick={() => setCategoryDecision(item.key, 'calculated')}
                              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer tabular-nums ${
                                decision === 'calculated'
                                  ? 'bg-[#163300] text-white border-[#163300]'
                                  : 'bg-white text-[#163300] border-[#163300]/40'
                              }`}
                            >
                              Use calculated ({formatINR(item.calculatedAmount)})
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 3. Annual rent escalation */}
            <div className="pb-6 border-b border-[#EAEDE8]">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[14.5px] font-semibold text-[#162117]">
                  Annual rent escalation
                </h2>
                <span className="text-[11.5px] text-[#626B60] tabular-nums">
                  {annualRentIncreasePct}% / yr
                </span>
              </div>
              <p className="text-[12.5px] text-[#626B60] mt-1 leading-relaxed">
                Compounds yearly on lease renewal (Year 2 and Year 3). Default is a conservative 0%.
              </p>
              <div
                role="radiogroup"
                aria-label="Annual rent increase percentage"
                className="grid grid-cols-5 gap-2 mt-3.5"
              >
                {PRESET_RENT_INCREASES.map((pct) => {
                  const selected = !isCustomRentOpen && annualRentIncreasePct === pct;
                  return (
                    <button
                      key={pct}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => handleSelectRentPreset(pct)}
                      className={`py-2.5 rounded-xl border text-[13px] font-medium tabular-nums transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#163300] text-white border-[#163300]'
                          : 'bg-white text-[#162117] border-[#EAEDE8] hover:border-[#C5CCC0] hover:bg-[#FAFBF9]'
                      }`}
                    >
                      {pct}%
                    </button>
                  );
                })}
                <button
                  type="button"
                  role="radio"
                  aria-checked={isCustomRentOpen}
                  onClick={handleOpenCustomRent}
                  className={`py-2.5 rounded-xl border text-[12.5px] font-medium transition-colors cursor-pointer ${
                    isCustomRentOpen
                      ? 'bg-[#163300] text-white border-[#163300]'
                      : 'bg-white text-[#162117] border-[#EAEDE8] hover:border-[#C5CCC0] hover:bg-[#FAFBF9]'
                  }`}
                >
                  Custom
                </button>
              </div>

              {isCustomRentOpen && (
                <div className="mt-3 space-y-1.5">
                  <div className="flex items-center gap-2.5">
                    <label
                      htmlFor="ww-custom-rent-pct"
                      className="text-[12.5px] text-[#626B60]"
                    >
                      Custom annual increase:
                    </label>
                    <div
                      className={`inline-flex items-center rounded-lg border bg-white px-2.5 py-1.5 ${
                        rentError
                          ? 'border-[#B42318]'
                          : 'border-[#C5CCC0] focus-within:border-[#163300]'
                      }`}
                    >
                      <input
                        id="ww-custom-rent-pct"
                        type="number"
                        step="0.5"
                        value={customRentText}
                        onChange={(e) => handleCustomRentChange(e.target.value)}
                        aria-invalid={Boolean(rentError)}
                        className="w-16 text-[13px] font-medium text-[#162117] tabular-nums focus:outline-none bg-transparent"
                      />
                      <span className="text-[12px] text-[#626B60] ml-1">% / yr</span>
                    </div>
                  </div>
                  {rentError && (
                    <p role="alert" className="text-[11.5px] text-[#B42318]">
                      {rentError}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* 4. Collapsible Advanced Projection Assumptions (collapsed by default) */}
            <div className="border border-[#EAEDE8] rounded-xl bg-white overflow-hidden">
              <button
                type="button"
                aria-expanded={advancedOpen}
                onClick={() => setAdvancedOpen((v) => !v)}
                className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#FAFBF9] transition-colors cursor-pointer"
              >
                <div>
                  <span className="text-[13.5px] font-semibold text-[#162117] block">
                    Advanced projection assumptions
                  </span>
                  <span className="text-[11.5px] text-[#626B60] tabular-nums">
                    {hasAdvancedChanges
                      ? `Salary ${salaryGrowthPct}% · Non-rent infl ${nonRentInflationPct}% · Return ${investmentReturnRate}%`
                      : 'Optional · Defaults to conservative 0%'}
                  </span>
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-[#626B60] shrink-0 transition-transform duration-200 ${
                    advancedOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {advancedOpen && (
                <div className="px-4 pb-4 pt-3 border-t border-[#EAEDE8] space-y-5">
                  {/* Annual salary growth */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="ww-salary-growth-pct"
                        className="text-[13px] font-medium text-[#162117]"
                      >
                        Annual salary growth
                      </label>
                      <div
                        className={`inline-flex items-center rounded-lg border bg-white px-2.5 py-1 ${
                          salaryGrowthError
                            ? 'border-[#B42318]'
                            : 'border-[#C5CCC0] focus-within:border-[#163300]'
                        }`}
                      >
                        <input
                          id="ww-salary-growth-pct"
                          type="number"
                          step="0.5"
                          value={salaryGrowthText}
                          onChange={(e) => handleSalaryGrowthChange(e.target.value)}
                          aria-invalid={Boolean(salaryGrowthError)}
                          className="w-16 text-[13px] font-medium text-[#162117] tabular-nums focus:outline-none bg-transparent text-right"
                        />
                        <span className="text-[12px] text-[#626B60] ml-1">% / yr</span>
                      </div>
                    </div>
                    <p className="text-[11.5px] text-[#626B60]">
                      Applies after each completed 12-month period. Default is 0% (no assumed raises).
                    </p>
                    {salaryGrowthError && (
                      <p role="alert" className="text-[11.5px] text-[#B42318]">
                        {salaryGrowthError}
                      </p>
                    )}
                  </div>

                  {/* Annual non-rent expense inflation */}
                  <div className="space-y-1.5 pt-3 border-t border-[#EAEDE8]">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="ww-nonrent-infl-pct"
                        className="text-[13px] font-medium text-[#162117]"
                      >
                        Annual non-rent expense inflation
                      </label>
                      <div
                        className={`inline-flex items-center rounded-lg border bg-white px-2.5 py-1 ${
                          nonRentInflationError
                            ? 'border-[#B42318]'
                            : 'border-[#C5CCC0] focus-within:border-[#163300]'
                        }`}
                      >
                        <input
                          id="ww-nonrent-infl-pct"
                          type="number"
                          step="0.5"
                          value={nonRentInflationText}
                          onChange={(e) => handleNonRentInflationChange(e.target.value)}
                          aria-invalid={Boolean(nonRentInflationError)}
                          className="w-16 text-[13px] font-medium text-[#162117] tabular-nums focus:outline-none bg-transparent text-right"
                        />
                        <span className="text-[12px] text-[#626B60] ml-1">% / yr</span>
                      </div>
                    </div>
                    <p className="text-[11.5px] text-[#626B60]">
                      Applies only to non-rent living costs. Fixed EMIs and rent are unaffected.
                    </p>
                    {nonRentInflationError && (
                      <p role="alert" className="text-[11.5px] text-[#B42318]">
                        {nonRentInflationError}
                      </p>
                    )}
                  </div>

                  {/* Hypothetical investment return */}
                  <div className="space-y-2.5 pt-3 border-t border-[#EAEDE8]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-medium text-[#162117]">
                        Hypothetical investment return
                      </span>
                      <span className="text-[11.5px] text-[#626B60] tabular-nums">
                        {investmentReturnRate === 0
                          ? 'Cash (0%)'
                          : `${investmentReturnRate}% p.a.`}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-[#626B60]">
                      Compounds positive balances only using effective monthly rate (1 + r)^(1/12) − 1. Negative returns supported.
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2">
                      {RETURN_RATE_OPTIONS.map((opt) => {
                        const selected =
                          !isCustomReturnOpen && investmentReturnRate === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => handleSelectReturnPreset(opt.value)}
                            className={`px-3 py-2 rounded-xl border text-[12px] font-medium tabular-nums transition-colors cursor-pointer ${
                              selected
                                ? 'bg-[#ECF9E0] text-[#163300] border-[#163300]'
                                : 'bg-white text-[#626B60] border-[#EAEDE8] hover:border-[#C5CCC0] hover:text-[#162117]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={handleOpenCustomReturn}
                        className={`px-3 py-2 rounded-xl border text-[12px] font-medium transition-colors cursor-pointer ${
                          isCustomReturnOpen
                            ? 'bg-[#ECF9E0] text-[#163300] border-[#163300]'
                            : 'bg-white text-[#626B60] border-[#EAEDE8] hover:border-[#C5CCC0] hover:text-[#162117]'
                        }`}
                      >
                        Custom %
                      </button>
                    </div>

                    {isCustomReturnOpen && (
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <label
                            htmlFor="ww-custom-return-pct"
                            className="text-[12px] text-[#626B60]"
                          >
                            Custom annual return:
                          </label>
                          <div
                            className={`inline-flex items-center rounded-lg border bg-white px-2.5 py-1 ${
                              returnError
                                ? 'border-[#B42318]'
                                : 'border-[#C5CCC0] focus-within:border-[#163300]'
                            }`}
                          >
                            <input
                              id="ww-custom-return-pct"
                              type="number"
                              step="0.5"
                              value={customReturnText}
                              onChange={(e) => handleCustomReturnChange(e.target.value)}
                              aria-invalid={Boolean(returnError)}
                              className="w-16 text-[13px] font-medium text-[#162117] tabular-nums focus:outline-none bg-transparent text-right"
                            />
                            <span className="text-[12px] text-[#626B60] ml-1">% p.a.</span>
                          </div>
                        </div>
                        {returnError && (
                          <p role="alert" className="text-[11.5px] text-[#B42318]">
                            {returnError}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={!canApply}
                  onClick={() => commitScenario(false)}
                  className={`px-5 py-2.5 rounded-full text-[13.5px] font-semibold transition-colors ${
                    canApply
                      ? 'bg-[#163300] text-white hover:bg-[#1E4400] cursor-pointer'
                      : 'bg-[#EAEDE8] text-[#8A9387] cursor-not-allowed'
                  }`}
                >
                  Apply adjusted scenario
                </button>

                <button
                  type="button"
                  onClick={handleResetToBaseline}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-[#D4DAD0] bg-white text-[13px] font-medium text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[#626B60]" />
                  <span>Retain original assessment</span>
                </button>
              </div>

              <p className="text-[12.5px] font-medium text-[#162117]">
                {hasAnyValidationError
                  ? 'Fix the highlighted assumption input above to apply this scenario.'
                  : isAtBaseline
                  ? 'Baseline scenario active'
                  : matchesApplied
                  ? `Adjusted scenario applied (${formatSignedINR(monthlyDelta)}/mo vs. baseline)`
                  : `Adjusted scenario preview (${formatSignedINR(monthlyDelta)}/mo vs. baseline) — not yet applied`}
              </p>
            </div>

            {/* Expandable "How are these projections calculated?" */}
            <div className="border border-[#EAEDE8] rounded-xl bg-white overflow-hidden">
              <button
                type="button"
                aria-expanded={methodologyOpen}
                onClick={() => setMethodologyOpen((v) => !v)}
                className="w-full px-4 py-3.5 flex items-center justify-between text-left text-[13.5px] font-semibold text-[#162117] hover:bg-[#FAFBF9] transition-colors cursor-pointer"
              >
                <span>How are these projections calculated?</span>
                <ChevronDown
                  className={`w-4 h-4 text-[#626B60] transition-transform duration-200 ${
                    methodologyOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {methodologyOpen && (
                <div className="px-4 pb-4 pt-2 border-t border-[#EAEDE8] space-y-2.5 text-[12.5px] text-[#626B60] leading-relaxed">
                  {disclosures.map((item) => (
                    <p key={item.title}>
                      <strong className="text-[#162117] font-medium">
                        {item.title}:
                      </strong>{' '}
                      {item.body}
                    </p>
                  ))}
                  {currentCityProjection.isSimplifiedComparison &&
                    currentCityProjection.simplificationNote && (
                      <p>
                        <strong className="text-[#162117] font-medium">
                          Current city comparison:
                        </strong>{' '}
                        {currentCityProjection.simplificationNote}
                      </p>
                    )}
                </div>
              )}
            </div>
          </section>

          {/* Right Column: Live Results & 3-Year Chart */}
          <section
            aria-label="Projected scenario results"
            className="lg:col-span-7 space-y-5 lg:sticky lg:top-[84px]"
          >
            {/* Summary panel */}
            <div
              className={`rounded-2xl border p-6 sm:p-7 transition-colors ${
                isDeficit
                  ? 'bg-[#FEF3F2] border-[#B42318]'
                  : 'bg-[#ECF9E0] border-[#163300]'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div>
                  <span
                    className={`text-[11px] font-semibold uppercase tracking-[0.06em] block ${
                      isDeficit ? 'text-[#B42318]' : 'text-[#3F5928]'
                    }`}
                  >
                    {isDeficit ? 'ADJUSTED MONTHLY SHORTFALL' : 'ADJUSTED MONTHLY SAVINGS'}
                  </span>
                  <div className="flex items-baseline gap-2 mt-1.5 flex-wrap">
                    <span
                      className={`text-[36px] sm:text-[42px] font-bold tracking-[-0.03em] leading-none tabular-nums ${
                        isDeficit ? 'text-[#B42318]' : 'text-[#162117]'
                      }`}
                    >
                      {formatINR(adjustedMonthlySavings)}
                    </span>
                    <span className="text-[14px] text-[#626B60] font-normal">
                      / month
                    </span>
                  </div>
                </div>

                <div className="sm:text-right shrink-0">
                  <span className="text-[12px] text-[#626B60] block">
                    Monthly difference
                  </span>
                  <span
                    className={`text-[20px] font-bold tabular-nums mt-0.5 block ${
                      monthlyDelta < 0
                        ? 'text-[#B42318]'
                        : monthlyDelta > 0
                        ? 'text-[#163300]'
                        : 'text-[#162117]'
                    }`}
                  >
                    {formatSignedINR(monthlyDelta)}
                  </span>
                </div>
              </div>

              <p className="text-[13.5px] text-[#4B5847] mt-4 leading-relaxed">
                {explanationText}
              </p>

              <div
                className={`grid grid-cols-2 sm:grid-cols-4 gap-4 pt-5 mt-5 border-t ${
                  isDeficit ? 'border-[#FECDCA]' : 'border-[#CFE3BC]'
                }`}
              >
                <div>
                  <span className="text-[11.5px] text-[#626B60] block">
                    Original savings
                  </span>
                  <span className="text-[13.5px] font-semibold text-[#162117] tabular-nums mt-0.5 block">
                    {formatINR(baselineMonthlySavings)}/mo
                  </span>
                </div>
                <div>
                  <span className="text-[11.5px] text-[#626B60] block">
                    Adjusted expenses
                  </span>
                  <span className="text-[13.5px] font-semibold text-[#162117] tabular-nums mt-0.5 block">
                    {formatINR(adjustedLivingExpenses)}/mo
                  </span>
                </div>
                <div>
                  <span className="text-[11.5px] text-[#626B60] block">
                    Adjusted rate
                  </span>
                  <span
                    className={`text-[13.5px] font-semibold tabular-nums mt-0.5 block ${
                      isDeficit ? 'text-[#B42318]' : 'text-[#162117]'
                    }`}
                  >
                    {formatDisplayRate(adjustedSavingsRate)}
                  </span>
                </div>
                <div>
                  <span className="text-[11.5px] text-[#626B60] block">
                    12-month projected
                  </span>
                  <span
                    className={`text-[13.5px] font-semibold tabular-nums mt-0.5 block ${
                      year1Savings < 0 ? 'text-[#B42318]' : 'text-[#162117]'
                    }`}
                  >
                    {formatINR(year1Savings)}
                  </span>
                </div>
              </div>

              {(recoveryMonths !== null || depositDelta !== 0) && (
                <div
                  className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 pt-3.5 mt-4 border-t text-[12px] text-[#4B5847] tabular-nums ${
                    isDeficit ? 'border-[#FECDCA]' : 'border-[#CFE3BC]'
                  }`}
                >
                  {recoveryMonths !== null && (
                    <span>
                      Non-refundable cost recovery:{' '}
                      <strong className="text-[#162117] font-semibold">
                        ~{recoveryMonths} months
                      </strong>
                    </span>
                  )}
                  {depositDelta !== 0 && (
                    <span>
                      Deposit change:{' '}
                      <strong className="text-[#162117] font-semibold">
                        {formatSignedINR(depositDelta)}
                      </strong>
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* 3-year cumulative savings outlook chart */}
            <div className="bg-white border border-[#EAEDE8] rounded-2xl p-6 sm:p-7">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 mb-5">
                <div>
                  <h2 className="text-[16px] font-semibold text-[#162117]">
                    3-year projected savings outlook
                  </h2>
                  <p className="text-[12.5px] text-[#626B60] mt-0.5">
                    36-month cumulative estimate: adjusted vs. baseline
                    {hasCurrentCityCurve ? ' vs. staying in current city' : ''}
                    {investmentReturnRate !== 0
                      ? ` (${investmentReturnRate}% p.a. hypothetical)`
                      : ''}
                  </p>
                </div>
                <div className="sm:text-right shrink-0">
                  <span className="text-[11.5px] text-[#626B60] block">
                    36-month total (adjusted)
                  </span>
                  <span
                    className={`text-[19px] font-bold tabular-nums mt-0.5 block ${
                      adjusted36m < 0 ? 'text-[#B42318]' : 'text-[#162117]'
                    }`}
                  >
                    {formatINR(adjusted36m)}
                  </span>
                </div>
              </div>

              <div className="relative w-full">
                <svg
                  viewBox={`0 0 ${chartW} ${chartH}`}
                  className="w-full h-auto overflow-visible"
                  role="img"
                  aria-label={`3-year projected savings chart comparing original baseline (${formatINR(
                    baseline36m
                  )}) and adjusted scenario (${formatINR(adjusted36m)}).`}
                  onMouseLeave={() => setHoveredIdx(null)}
                >
                  <title>3-year projected savings outlook</title>
                  <desc>
                    Monthly cumulative balance from Start to Year 3 (36 months) separating savings contributions from hypothetical investment growth.
                  </desc>

                  {scale.ticks.map((tick) => {
                    const y = yForVal(tick);
                    const isZero = tick === 0;
                    return (
                      <g key={tick}>
                        <line
                          x1={padL}
                          y1={y}
                          x2={chartW - padR}
                          y2={y}
                          stroke={isZero ? '#C5CCC0' : '#EAEDE8'}
                          strokeWidth={isZero ? 1.2 : 1}
                        />
                        <text
                          x={padL - 10}
                          y={y + 4}
                          textAnchor="end"
                          fontSize="11"
                          fill="#626B60"
                          className="tabular-nums"
                        >
                          {formatCompactINR(tick)}
                        </text>
                      </g>
                    );
                  })}

                  {milestoneMonths.map((m, idx) => (
                    <text
                      key={m}
                      x={xForMonth(m)}
                      y={chartH - 10}
                      textAnchor={idx === 0 ? 'start' : idx === 3 ? 'end' : 'middle'}
                      fontSize="11"
                      fill="#626B60"
                    >
                      {milestoneLabels[idx]}
                    </text>
                  ))}

                  {activeHoverMonth !== null && (
                    <line
                      x1={xForMonth(activeHoverMonth)}
                      y1={padT}
                      x2={xForMonth(activeHoverMonth)}
                      y2={padT + plotH}
                      stroke="#D4DAD0"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                  )}

                  {/* Current city comparison (dotted muted) */}
                  {hasCurrentCityCurve && (
                    <path
                      d={makePath(currentCitySeries)}
                      fill="none"
                      stroke="#626B60"
                      strokeWidth="1.6"
                      strokeDasharray="2 4"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  )}

                  {/* Original destination baseline (dashed neutral) */}
                  <path
                    d={makePath(baselineSeries)}
                    fill="none"
                    stroke="#9CA698"
                    strokeWidth="2"
                    strokeDasharray="5 5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />

                  {/* Adjusted scenario (solid forest green or crimson on deficit) */}
                  <path
                    d={makePath(adjustedSeries)}
                    fill="none"
                    stroke={adjusted36m < 0 ? '#B42318' : '#163300'}
                    strokeWidth="2.4"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />

                  {milestoneMonths.map((m) => (
                    <circle
                      key={`adj-${m}`}
                      cx={xForMonth(m)}
                      cy={yForVal(adjustedSeries[m])}
                      r={activeHoverMonth === m ? 5.5 : 4}
                      fill={adjusted36m < 0 ? '#B42318' : '#163300'}
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                    />
                  ))}

                  {milestoneMonths.map((m) => (
                    <rect
                      key={`hit-${m}`}
                      x={xForMonth(m) - 36}
                      y={padT}
                      width={72}
                      height={plotH + 20}
                      fill="transparent"
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredIdx(m)}
                      onFocus={() => setHoveredIdx(m)}
                      onBlur={() => setHoveredIdx(null)}
                      tabIndex={0}
                      aria-label={`Month ${m}: baseline ${formatINR(
                        baselineSeries[m]
                      )}, adjusted ${formatINR(adjustedSeries[m])}`}
                    />
                  ))}
                </svg>

                {activeHoverMonth !== null && (
                  <div
                    className="pointer-events-none absolute top-1 z-10 rounded-xl border border-[#EAEDE8] bg-white px-3 py-2 text-[11.5px] shadow-sm tabular-nums"
                    style={{
                      left:
                        activeHoverMonth >= 24
                          ? 'auto'
                          : `${Math.min(
                              72,
                              Math.max(10, (xForMonth(activeHoverMonth) / chartW) * 100)
                            )}%`,
                      right: activeHoverMonth >= 24 ? '18px' : 'auto',
                    }}
                  >
                    <div className="font-semibold text-[#162117] mb-1">
                      {activeHoverMonth === 0
                        ? 'Start'
                        : `Year ${activeHoverMonth / 12} (Month ${activeHoverMonth})`}
                    </div>
                    <div className="flex items-center justify-between gap-4 text-[#163300]">
                      <span>Adjusted:</span>
                      <span className="font-semibold">
                        {formatINR(adjustedSeries[activeHoverMonth])}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4 text-[#626B60]">
                      <span>Baseline:</span>
                      <span>{formatINR(baselineSeries[activeHoverMonth])}</span>
                    </div>
                    {hasCurrentCityCurve && (
                      <div className="flex items-center justify-between gap-4 text-[#626B60]">
                        <span>Current city:</span>
                        <span>{formatINR(currentCitySeries[activeHoverMonth])}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-4 pt-1 mt-1 border-t border-[#EAEDE8] text-[#162117]">
                      <span>vs. Baseline:</span>
                      <span className="font-semibold">
                        {formatSignedINR(
                          adjustedSeries[activeHoverMonth] -
                            baselineSeries[activeHoverMonth]
                        )}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Legend row */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 mt-2 border-t border-[#EAEDE8] text-[12px]">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="inline-flex items-center gap-2 font-medium text-[#162117]">
                    <span
                      className={`inline-block w-3.5 h-[2.5px] rounded-full ${
                        adjusted36m < 0 ? 'bg-[#B42318]' : 'bg-[#163300]'
                      }`}
                    />
                    Adjusted scenario
                  </span>
                  <span className="inline-flex items-center gap-2 text-[#626B60] tabular-nums">
                    <span className="inline-block w-4 border-t-2 border-dashed border-[#9CA698]" />
                    Baseline ({formatINR(baseline36m)})
                  </span>
                  {hasCurrentCityCurve && (
                    <span className="inline-flex items-center gap-2 text-[#626B60] tabular-nums">
                      <span className="inline-block w-4 border-t-2 border-dotted border-[#626B60]" />
                      Current city ({formatINR(currentCity36m)})
                    </span>
                  )}
                </div>
                <span
                  className={`font-semibold tabular-nums ${
                    diff36m < 0
                      ? 'text-[#B42318]'
                      : diff36m > 0
                      ? 'text-[#163300]'
                      : 'text-[#162117]'
                  }`}
                >
                  vs. Baseline: {formatSignedINR(diff36m)}
                </span>
              </div>

              {/* Transparent breakdown: Contributions vs Hypothetical Growth vs Relocation Costs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 mt-4 border-t border-[#EAEDE8] text-[12px] tabular-nums">
                <div className="rounded-xl bg-[#F4F5F0] p-3 space-y-1">
                  <span className="text-[#626B60] block">
                    Cumulative savings contributions (36m)
                  </span>
                  <span className="text-[14px] font-semibold text-[#162117] block">
                    {formatINR(adjustedProjection.cumulativeContributions)}
                  </span>
                  {investmentReturnRate !== 0 && (
                    <span className="text-[11.5px] text-[#626B60] block">
                      + Hypothetical growth ({investmentReturnRate}% p.a., not guaranteed):{' '}
                      <strong className="text-[#162117]">
                        {formatSignedINR(adjustedProjection.hypotheticalInvestmentGrowth)}
                      </strong>
                    </span>
                  )}
                </div>

                <div className="rounded-xl bg-[#F4F5F0] p-3 space-y-1">
                  <span className="text-[#626B60] block">
                    Net after non-refundable relocation costs
                  </span>
                  <span
                    className={`text-[14px] font-semibold block ${
                      adjustedProjection.netAfterNonRefundableCost < 0
                        ? 'text-[#B42318]'
                        : 'text-[#163300]'
                    }`}
                  >
                    {formatINR(adjustedProjection.netAfterNonRefundableCost)}
                  </span>
                  <span className="text-[11.5px] text-[#626B60] block">
                    Subtracted once: {formatINR(adjustedProjection.nonRefundableRelocationCost)} ·
                    Refundable deposit locked: {formatINR(adjustedProjection.refundableDepositLocked)}
                  </span>
                </div>
              </div>

              {currentCityProjection.isSimplifiedComparison &&
                hasCurrentCityCurve &&
                currentCityProjection.simplificationNote && (
                  <p className="text-[11.5px] text-[#626B60] mt-3">
                    {currentCityProjection.simplificationNote}
                  </p>
                )}
            </div>
          </section>
        </div>
      </main>

      {/* Anchored bottom navigation bar */}
      <footer className="mt-auto w-full bg-white border-t border-[#EAEDE8]">
        <div className="max-w-[1160px] mx-auto px-6 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onNavigate(9)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-[#D4DAD0] bg-white text-[13.5px] font-medium text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to financial analysis</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate(11)}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#163300] text-white text-[13.5px] font-semibold hover:bg-[#1E4400] transition-colors cursor-pointer"
          >
            <span>Continue to Relocation Verdict</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </footer>
    </div>
  );
};
