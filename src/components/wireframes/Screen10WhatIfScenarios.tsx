import React, { useMemo, useState } from 'react';
import {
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
import { AppliedScenario, PropertyType } from '../../types';

type HousingMode = 'current' | 'alternative';

const BASELINE_RENT_INCREASE_PCT = 5;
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

/**
 * Month-by-month 36-month cumulative savings projection with actual annual lease
 * renewal escalation in Year 2 and Year 3 and optional positive-balance compounding.
 */
function simulate36Months(
  inHand: number,
  commitments: number,
  nonRentExpenses: number,
  year1Rent: number,
  annualRentIncreasePct: number,
  annualReturnPct: number
): number[] {
  const r = Math.max(0, annualRentIncreasePct) / 100;
  const monthlyRate =
    annualReturnPct > 0 ? Math.pow(1 + annualReturnPct / 100, 1 / 12) - 1 : 0;

  const series: number[] = [0];
  let cumulative = 0;

  for (let m = 1; m <= 36; m++) {
    const yearIdx = Math.floor((m - 1) / 12); // 0 = Year 1, 1 = Year 2, 2 = Year 3
    const rentForMonth = year1Rent * Math.pow(1 + r, yearIdx);
    const monthlySavings = inHand - commitments - (nonRentExpenses + rentForMonth);
    const growth = cumulative > 0 ? cumulative * monthlyRate : 0;
    cumulative = cumulative + growth + monthlySavings;
    series.push(Math.round(cumulative));
  }

  return series;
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
  const activeWp = state.wp || {
    name: currentCityData.hubs[0][0],
    lat: currentCityData.hubs[0][1],
    lng: currentCityData.hubs[0][2],
  };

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

  // Initialise controls from an already-applied scenario if one exists; otherwise Step 04 baseline
  const initialApplied = state.appliedScenario;
  const [officeDays, setOfficeDays] = useState<number>(
    initialApplied?.officeDays ?? baselineOfficeDays
  );
  const [showCustomOfficeDays, setShowCustomOfficeDays] = useState<boolean>(() => {
    const startDays = initialApplied?.officeDays ?? baselineOfficeDays;
    return ![0, 2, 3, 5].includes(startDays);
  });
  // Explicit conflict resolution when a manual Step 07 transportation budget override exists
  const [useCalculatedDespiteOverride, setUseCalculatedDespiteOverride] =
    useState<boolean>(false);
  const [housingMode, setHousingMode] = useState<HousingMode>(
    initialApplied?.housingMode ?? 'current'
  );
  const [annualRentIncreasePct, setAnnualRentIncreasePct] = useState<number>(
    initialApplied?.annualRentIncreasePct ?? BASELINE_RENT_INCREASE_PCT
  );
  const [isCustomRentOpen, setIsCustomRentOpen] = useState<boolean>(() => {
    const startVal = initialApplied?.annualRentIncreasePct ?? BASELINE_RENT_INCREASE_PCT;
    return !PRESET_RENT_INCREASES.includes(startVal as (typeof PRESET_RENT_INCREASES)[number]);
  });
  const [customRentText, setCustomRentText] = useState<string>(
    String(initialApplied?.annualRentIncreasePct ?? 8)
  );
  const [investmentReturnRate, setInvestmentReturnRate] = useState<number>(
    initialApplied?.investmentReturnRate ?? 0
  );
  const [assumptionsOpen, setAssumptionsOpen] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  // Baseline financial numbers (centralized exact match with Step 07)
  const inHand = baselineCore.projectedTakeHome;
  const commitments = baselineCore.commitments;
  const baseRent = baselineExpenseBreakdown.rent;
  const baseCommute = baselineExpenseBreakdown.trans;
  const baseUtilities = baselineExpenseBreakdown.util;
  const baseLivingExpenses = baselineCore.projectedLiving;
  const baselineMonthlySavings = baselineCore.projectedSavings;
  const baselineSavingsRate = baselineCore.projectedSavingsRate;

  // Origin-city baseline savings (for updated non-refundable recovery period, matching Step 07)
  const originSavings = baselineCore.currentSavings;

  // Compute neighbourhood-specific alternative housing rent & utility delta
  const benchmarkCurrentRent = calculateRent(
    state.city,
    chosenNeighbourhood.a[3],
    state.prop
  );
  const benchmarkAltRent = calculateRent(
    state.city,
    chosenNeighbourhood.a[3],
    alternativeProp
  );

  // Scale proportionally if the user overrode rent in Step 07 so toggling stays realistic
  const altRentEstimate = useMemo(() => {
    if (state.ov?.rent !== undefined && benchmarkCurrentRent > 0) {
      return Math.round(baseRent * (benchmarkAltRent / benchmarkCurrentRent));
    }
    return Math.round(benchmarkAltRent);
  }, [state.ov?.rent, baseRent, benchmarkAltRent, benchmarkCurrentRent]);

  // Shared Phase 2D inclusion-aware utility, food, and internet calculations
  const activeInclusions = useMemo(
    () => normalizeAccommodationInclusions(state.accommodationInclusions),
    [state.accommodationInclusions]
  );
  const altInclusionsApplicable = isInclusionRelevantProperty(alternativeProp);
  const baseUtilCalc = useMemo(
    () =>
      calculateUtilitiesCost({
        cityKey: state.city,
        propType: state.prop,
        utilitiesIncluded: activeInclusions.utilitiesIncluded,
        separateUtilityBudget: activeInclusions.separateUtilityBudget,
        inclusionsApplicable: isInclusionRelevantProperty(state.prop),
        acMonthlyModifierOverride: currentCityData.acMonthlyModifier,
      }),
    [state.city, state.prop, activeInclusions, currentCityData.acMonthlyModifier]
  );
  const altUtilCalc = useMemo(
    () =>
      calculateUtilitiesCost({
        cityKey: state.city,
        propType: alternativeProp,
        utilitiesIncluded: altInclusionsApplicable ? activeInclusions.utilitiesIncluded : false,
        separateUtilityBudget: altInclusionsApplicable ? activeInclusions.separateUtilityBudget : undefined,
        inclusionsApplicable: altInclusionsApplicable,
        acMonthlyModifierOverride: currentCityData.acMonthlyModifier,
      }),
    [state.city, alternativeProp, altInclusionsApplicable, activeInclusions, currentCityData.acMonthlyModifier]
  );
  const altUtilitiesEstimate =
    state.ov?.util !== undefined
      ? Math.max(0, baseUtilities + (altUtilCalc.amount - baseUtilCalc.amount))
      : altUtilCalc.amount;

  const baseFood = baselineExpenseBreakdown.food;
  const baseNet = baselineExpenseBreakdown.net;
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
  const altFoodEstimate =
    state.ov?.food !== undefined ? baseFood : altFoodCalc.amount;

  const altNetCalc = useMemo(
    () =>
      calculateInternetCost({
        propType: alternativeProp,
        internetIncluded: altInclusionsApplicable ? activeInclusions.internetIncluded : false,
        inclusionsApplicable: altInclusionsApplicable,
      }),
    [alternativeProp, altInclusionsApplicable, activeInclusions]
  );
  const altNetEstimate =
    state.ov?.net !== undefined ? baseNet : altNetCalc.amount;

  // Active adjusted commute calculation via centralised commuteCalculator (no fixed 30/70 scaling!)
  const hasManualTransOverride = baselineCommuteEstimate.isManualOverride;
  const hasOverrideAttendanceConflict =
    hasManualTransOverride && officeDays !== baselineOfficeDays;

  const scenarioCommuteEstimate = useMemo(() => {
    const respectManualOverride =
      hasManualTransOverride &&
      (!hasOverrideAttendanceConflict || !useCalculatedDespiteOverride);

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
    useCalculatedDespiteOverride,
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

  // Adjusted upfront relocation costs (deposit, brokerage, movers scale with housing choice)
  const adjustedMovingCosts = useMemo(
    () =>
      calculateMovingCosts(
        state.from,
        state.city,
        adjustedRent,
        effectiveProp,
        state
      ),
    [state, adjustedRent, effectiveProp]
  );

  // Use centralized core formulas for adjusted savings, unrounded savings rate, and recovery period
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
    [baselineCore.currentTakeHome, baselineCore.currentLiving, commitments, inHand, adjustedLivingExpenses, adjustedMovingCosts]
  );

  const adjustedMonthlySavings = adjustedCore.projectedSavings;
  const monthlyDelta = adjustedMonthlySavings - baselineMonthlySavings;
  const adjustedSavingsRate = adjustedCore.projectedSavingsRate;

  const depositDelta =
    adjustedMovingCosts.securityDeposit - baselineMovingCosts.securityDeposit;

  // Updated non-refundable cost recovery period vs. origin city savings
  const netGainVsOrigin = adjustedCore.additionalMonthlySavings;
  const recoveryMonths = adjustedCore.economicRecoveryMonths;

  // 36-month cumulative projections (month-by-month, real Year 2 & Year 3 rent escalation)
  const baselineSeries = useMemo(
    () =>
      simulate36Months(
        inHand,
        commitments,
        baseLivingExpenses - baseRent,
        baseRent,
        BASELINE_RENT_INCREASE_PCT,
        investmentReturnRate
      ),
    [inHand, commitments, baseLivingExpenses, baseRent, investmentReturnRate]
  );

  const adjustedSeries = useMemo(
    () =>
      simulate36Months(
        inHand,
        commitments,
        adjustedLivingExpenses - adjustedRent,
        adjustedRent,
        annualRentIncreasePct,
        investmentReturnRate
      ),
    [
      inHand,
      commitments,
      adjustedLivingExpenses,
      adjustedRent,
      annualRentIncreasePct,
      investmentReturnRate,
    ]
  );

  const year1Savings = adjustedSeries[12];
  const baseline36m = baselineSeries[36];
  const adjusted36m = adjustedSeries[36];
  const diff36m = adjusted36m - baseline36m;

  // Determine state relative to baseline and applied scenario
  const isAtBaseline =
    officeDays === baselineOfficeDays &&
    housingMode === 'current' &&
    annualRentIncreasePct === BASELINE_RENT_INCREASE_PCT &&
    investmentReturnRate === 0 &&
    adjustedCommute === baseCommute;

  const matchesApplied = Boolean(
    state.appliedScenario &&
      state.appliedScenario.officeDays === officeDays &&
      state.appliedScenario.housingMode === housingMode &&
      state.appliedScenario.annualRentIncreasePct === annualRentIncreasePct &&
      state.appliedScenario.investmentReturnRate === investmentReturnRate &&
      state.appliedScenario.adjustedCommute === adjustedCommute
  );

  const canApply = !isAtBaseline && !matchesApplied;
  const isDeficit = adjustedMonthlySavings < 0;

  const handleSelectRentPreset = (val: number) => {
    setIsCustomRentOpen(false);
    setAnnualRentIncreasePct(val);
  };

  const handleOpenCustomRent = () => {
    setIsCustomRentOpen(true);
    const parsed = parseFloat(customRentText);
    if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 30) {
      setAnnualRentIncreasePct(parsed);
    }
  };

  const handleCustomRentChange = (raw: string) => {
    setCustomRentText(raw);
    const parsed = parseFloat(raw);
    if (!Number.isNaN(parsed)) {
      const clamped = Math.min(30, Math.max(0, parsed));
      setAnnualRentIncreasePct(clamped);
    }
  };

  const handleApplyScenario = () => {
    if (!canApply) return;
    const payload: AppliedScenario = {
      officeDays,
      baselineOfficeDays,
      housingMode,
      housingLabel:
        housingMode === 'alternative' ? altHousingLabel : currentHousingLabel,
      annualRentIncreasePct,
      investmentReturnRate,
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
      wealth1Yr: year1Savings,
      wealth3Yr: adjusted36m,
      monthlyDelta,
      appliedAt: new Date().toISOString(),
    };
    onUpdateState({ appliedScenario: payload });
  };

  const handleResetToBaseline = () => {
    setOfficeDays(baselineOfficeDays);
    setShowCustomOfficeDays(![0, 2, 3, 5].includes(baselineOfficeDays));
    setUseCalculatedDespiteOverride(false);
    setHousingMode('current');
    setAnnualRentIncreasePct(BASELINE_RENT_INCREASE_PCT);
    setIsCustomRentOpen(false);
    setInvestmentReturnRate(0);
    if (state.appliedScenario) {
      onUpdateState({ appliedScenario: null });
    }
  };

  // Explanation sentence inside results card
  const officeText = formatOfficeAttendanceLabel(officeDays, {
    short: true,
    isLegacyDefault: officeDays === baselineOfficeDays && isLegacyDefaultAttendance,
  }).toLowerCase();
  const housingText =
    housingMode === 'alternative' ? altHousingShort : currentHousingShort;

  const explanationText = isAtBaseline
    ? `Showing your original assessment: ${officeText}, ${housingText}, and ${BASELINE_RENT_INCREASE_PCT}% annual rent increase.`
    : isDeficit
    ? `With ${officeText}, ${housingText}, and ${annualRentIncreasePct}% annual rent increase, projected expenses exceed your take-home pay by ${formatINR(Math.abs(adjustedMonthlySavings))}/mo.`
    : `With ${officeText}, ${housingText}, and ${annualRentIncreasePct}% annual rent increase, your projected monthly savings change by ${formatSignedINR(monthlyDelta)} and 36-month savings shift by ${formatSignedINR(diff36m)}.`;

  // Chart geometry (SVG viewBox 600 × 220)
  const chartW = 600;
  const chartH = 220;
  const padL = 56;
  const padR = 18;
  const padT = 16;
  const padB = 34;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const allValues = [...baselineSeries, ...adjustedSeries];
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

  return (
    <div className="ww-scope min-h-screen w-full bg-white text-[#162117] flex flex-col">
      <AssessmentHeader
        currentStep={8}
        totalSteps={9}
        stepLabel="What-if scenarios"
        onLogoClick={() => onNavigate(1)}
        onSavedPlansClick={() => onNavigate(12)}
      />

      {/* Subtle notice when an upstream edit cleared a previously applied What-if scenario */}
      {!state.appliedScenario && state.scenarioInvalidatedNotice && (
        <div
          role="status"
          aria-live="polite"
          className="w-full bg-[#F4F5F0] border-b border-[#EAEDE8]"
        >
          <div className="max-w-[1160px] mx-auto px-6 sm:px-8 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px] text-[#162117]">
            <span className="min-w-0">
              {state.scenarioInvalidatedNotice.reason}
            </span>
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

      {/* State 08.06 — Applied confirmation banner */}
      {state.appliedScenario && (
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
              Explore different scenarios and see how they affect your expenses and savings.
            </p>
          </div>
          <p className="text-[12.5px] text-[#626B60] md:text-right shrink-0">
            {chosenNeighbourhood.a[0]}, {currentCityData.name} · Projections are estimates, not guarantees
          </p>
        </div>

        {/* Two-column workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 pt-8 items-start">
          {/* Left Column: Scenario Controls */}
          <section
            aria-label="Scenario adjustments"
            className="lg:col-span-5 space-y-6"
          >
            {/* 1. Office attendance */}
            <div className="pb-6 border-b border-[#EAEDE8]">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[14.5px] font-semibold text-[#162117]">
                  Office attendance
                </h2>
                <span className="text-[11.5px] text-[#626B60] tabular-nums">
                  Baseline: {formatOfficeAttendanceLabel(baselineOfficeDays, { short: true, isLegacyDefault: isLegacyDefaultAttendance })}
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

              {/* Custom office days (1, 4, 6, 7) */}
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

              {/* Manual transportation budget override conflict banner */}
              {hasOverrideAttendanceConflict && (
                <div
                  role="alert"
                  className="mt-3 rounded-xl bg-[#FEF6DF] border border-[#F2DDA4] p-3 space-y-2 text-[12px] text-[#7A4F01]"
                >
                  <p className="leading-relaxed">
                    You entered a manual transport budget of{' '}
                    <strong className="tabular-nums">{formatINR(baselineCommuteEstimate.manualOverrideAmount ?? 0)}/mo</strong>{' '}
                    in Step 07. Changing attendance will not silently scale your manual budget.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setUseCalculatedDespiteOverride(false)}
                      className={`px-3 py-1 rounded-full text-[11.5px] font-semibold border cursor-pointer ${
                        !useCalculatedDespiteOverride
                          ? 'bg-[#7A4F01] text-white border-[#7A4F01]'
                          : 'bg-white text-[#7A4F01] border-[#D5B567]'
                      }`}
                    >
                      Keep manual budget ({formatINR(baselineCommuteEstimate.manualOverrideAmount ?? 0)})
                    </button>
                    <button
                      type="button"
                      onClick={() => setUseCalculatedDespiteOverride(true)}
                      className={`px-3 py-1 rounded-full text-[11.5px] font-semibold border cursor-pointer ${
                        useCalculatedDespiteOverride
                          ? 'bg-[#163300] text-white border-[#163300]'
                          : 'bg-white text-[#163300] border-[#163300]/40'
                      }`}
                    >
                      Use calculated estimate ({formatINR(scenarioCommuteEstimate.calculatedMonthlyTotal)})
                    </button>
                  </div>
                </div>
              )}

              {(officeDays !== baselineOfficeDays || useCalculatedDespiteOverride) && (
                <p className="text-[12px] text-[#163300] mt-2.5 tabular-nums">
                  Commute estimate: {formatINR(adjustedCommute)}/mo ({formatSignedINR(adjustedCommute - baseCommute)} vs. baseline)
                  {officeDays === 0 && !scenarioCommuteEstimate.isManualOverride
                    ? ' · ₹0 variable office commute'
                    : ` · ${scenarioCommuteEstimate.monthlyCommuteTrips.toFixed(1)} trips/mo`}
                </p>
              )}
            </div>

            {/* 2. Accommodation */}
            <div className="pb-6 border-b border-[#EAEDE8]">
              <h2 className="text-[14.5px] font-semibold text-[#162117]">
                Accommodation
              </h2>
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
            </div>

            {/* 3. Annual rent increase */}
            <div className="pb-6 border-b border-[#EAEDE8]">
              <h2 className="text-[14.5px] font-semibold text-[#162117]">
                Annual rent increase
              </h2>
              <p className="text-[12.5px] text-[#626B60] mt-1 leading-relaxed">
                Compounds yearly on lease renewal, affecting your projected savings in Year 2 and Year 3.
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
                <div className="mt-3 flex items-center gap-2.5">
                  <label
                    htmlFor="ww-custom-rent-pct"
                    className="text-[12.5px] text-[#626B60]"
                  >
                    Custom annual increase:
                  </label>
                  <div className="inline-flex items-center rounded-lg border border-[#C5CCC0] bg-white px-2.5 py-1.5 focus-within:border-[#163300]">
                    <input
                      id="ww-custom-rent-pct"
                      type="number"
                      min={0}
                      max={30}
                      step={0.5}
                      value={customRentText}
                      onChange={(e) => handleCustomRentChange(e.target.value)}
                      className="w-14 text-[13px] font-medium text-[#162117] tabular-nums focus:outline-none bg-transparent"
                    />
                    <span className="text-[12px] text-[#626B60] ml-1">% / yr</span>
                  </div>
                </div>
              )}
            </div>

            {/* 4. Investment return (optional compounding) */}
            <div className="pb-6 border-b border-[#EAEDE8]">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[14.5px] font-semibold text-[#162117]">
                  Savings return assumption
                </h2>
                <span className="text-[11.5px] text-[#626B60] tabular-nums">
                  {investmentReturnRate === 0 ? 'Cash savings' : `${investmentReturnRate}% p.a.`}
                </span>
              </div>
              <p className="text-[12.5px] text-[#626B60] mt-1 leading-relaxed">
                Keep at 0% for pure cash savings, or apply an estimated annual return to your 3-year chart.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2 mt-3">
                {RETURN_RATE_OPTIONS.map((opt) => {
                  const selected = investmentReturnRate === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setInvestmentReturnRate(opt.value)}
                      className={`px-3 py-2 rounded-xl border text-[12.5px] font-medium tabular-nums transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#ECF9E0] text-[#163300] border-[#163300]'
                          : 'bg-white text-[#626B60] border-[#EAEDE8] hover:border-[#C5CCC0] hover:text-[#162117]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Actions */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={!canApply}
                  onClick={handleApplyScenario}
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
                {isAtBaseline
                  ? 'Baseline scenario active'
                  : matchesApplied
                  ? `Adjusted scenario applied (${formatSignedINR(monthlyDelta)}/mo vs. baseline)`
                  : `Adjusted scenario preview (${formatSignedINR(monthlyDelta)}/mo vs. baseline) — not yet applied`}
              </p>
            </div>

            {/* Expandable calculation assumptions */}
            <div className="border border-[#EAEDE8] rounded-xl bg-white overflow-hidden">
              <button
                type="button"
                aria-expanded={assumptionsOpen}
                onClick={() => setAssumptionsOpen((v) => !v)}
                className="w-full px-4 py-3.5 flex items-center justify-between text-left text-[13.5px] font-semibold text-[#162117] hover:bg-[#FAFBF9] transition-colors cursor-pointer"
              >
                <span>Calculation assumptions</span>
                <ChevronDown
                  className={`w-4 h-4 text-[#626B60] transition-transform duration-200 ${
                    assumptionsOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {assumptionsOpen && (
                <div className="px-4 pb-4 pt-1 border-t border-[#EAEDE8] space-y-2.5 text-[12.5px] text-[#626B60] leading-relaxed">
                  <p>
                    <strong className="text-[#162117] font-medium">Commute calculation:</strong>{' '}
                    Uses your actual route distance ({scenarioCommuteEstimate.oneWayRoadKm} km one-way · {scenarioCommuteEstimate.routeSource}) with{' '}
                    {scenarioCommuteEstimate.monthlyCommuteTrips.toFixed(1)} round-trip trips ({scenarioCommuteEstimate.monthlyCommuteDistanceKm} km/month) at{' '}
                    {scenarioCommuteEstimate.assumptionsUsed.workingWeeksPerMonth} working weeks/month. Fixed costs ({formatINR(scenarioCommuteEstimate.fixedMonthlyCost)}/mo) never scale with attendance; only variable trip/distance costs ({formatINR(scenarioCommuteEstimate.variableMonthlyCost)}/mo) change. {scenarioCommuteEstimate.modeSpecificRoutingNote}
                  </p>
                  <p>
                    <strong className="text-[#162117] font-medium">Accommodation shift:</strong>{' '}
                    {isBaselineSolo
                      ? `Switching to shared accommodation uses the neighbourhood Shared 2 BHK planning estimate (${formatINR(altRentEstimate)}/mo individual rent share), recalculates utilities & seasonal AC modifier using the shared expense engine (${formatSignedINR(altUtilitiesEstimate - baseUtilities)}/mo), respects any active PG/shared inclusions, and updates deposit and brokerage.`
                      : `Switching to independent living uses the neighbourhood 1 BHK planning estimate (${formatINR(altRentEstimate)}/mo rent), applies household utilities and ${currentCityData.name} seasonal AC adjustment (${formatSignedINR(altUtilitiesEstimate - baseUtilities)}/mo), removes PG/shared inclusions for meals, utilities & Wi-Fi where applicable, and updates deposit and brokerage.`}
                  </p>
                  <p>
                    <strong className="text-[#162117] font-medium">Annual rent escalation:</strong>{' '}
                    Month 1 reflects your current lease rent. Year 2 (months 13–24) and Year 3 (months 25–36) compound annually at the selected rate. The baseline comparison uses {BASELINE_RENT_INCREASE_PCT}% annual rent escalation.
                  </p>
                  <p>
                    <strong className="text-[#162117] font-medium">3-year chart &amp; returns:</strong>{' '}
                    Monthly savings are accumulated month-by-month across 36 months. When a return rate above 0% is chosen, only positive cumulative balances compound monthly. Upfront relocation costs are excluded from the curve and shown separately below.
                  </p>
                  <p>
                    <strong className="text-[#162117] font-medium">Fixed commitments:</strong>{' '}
                    Monthly savings equal take-home pay ({formatINR(inHand)}) minus living expenses minus fixed commitments ({formatINR(commitments)}). Your Step 07 baseline overrides remain untouched while previewing.
                  </p>
                </div>
              )}
            </div>
          </section>

          {/* Right Column: Live Results & 3-Year Chart */}
          <section
            aria-label="Projected scenario results"
            className="lg:col-span-7 space-y-5 lg:sticky lg:top-[84px]"
          >
            {/* Light-green (or deficit) summary panel */}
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
                    12-month savings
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
                    3-year cumulative savings outlook
                  </h2>
                  <p className="text-[12.5px] text-[#626B60] mt-0.5">
                    Estimated savings over 36 months: baseline vs. adjusted scenario
                    {investmentReturnRate > 0 ? ` (${investmentReturnRate}% p.a. est.)` : ''}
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
                  aria-label={`3-year cumulative savings projection chart comparing original baseline (${formatINR(baseline36m)}) and adjusted scenario (${formatINR(adjusted36m)}).`}
                  onMouseLeave={() => setHoveredIdx(null)}
                >
                  <title>3-year cumulative savings projection</title>
                  <desc>
                    Monthly cumulative savings from Start to Year 3 (36 months) accounting for annual rent escalation.
                  </desc>

                  {/* Horizontal gridlines + Y-axis labels */}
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

                  {/* X-axis milestone labels */}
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

                  {/* Hover guide line */}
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

                  {/* Original baseline (dashed neutral) */}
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

                  {/* Milestone dots for adjusted scenario */}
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

                  {/* Interactive hover hit zones */}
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
                      aria-label={`Month ${m}: baseline ${formatINR(baselineSeries[m])}, adjusted ${formatINR(adjustedSeries[m])}`}
                    />
                  ))}
                </svg>

                {/* Crisp hover tooltip */}
                {activeHoverMonth !== null && (
                  <div
                    className="pointer-events-none absolute top-1 z-10 rounded-xl border border-[#EAEDE8] bg-white px-3 py-2 text-[11.5px] shadow-sm tabular-nums"
                    style={{
                      left:
                        activeHoverMonth >= 24
                          ? 'auto'
                          : `${Math.min(72, Math.max(10, (xForMonth(activeHoverMonth) / chartW) * 100))}%`,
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
                      <span className="font-semibold">{formatINR(adjustedSeries[activeHoverMonth])}</span>
                    </div>
                    <div className="flex items-center justify-between gap-4 text-[#626B60]">
                      <span>Baseline:</span>
                      <span>{formatINR(baselineSeries[activeHoverMonth])}</span>
                    </div>
                    <div className="flex items-center justify-between gap-4 pt-1 mt-1 border-t border-[#EAEDE8] text-[#162117]">
                      <span>Difference:</span>
                      <span className="font-semibold">
                        {formatSignedINR(
                          adjustedSeries[activeHoverMonth] - baselineSeries[activeHoverMonth]
                        )}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Legend row */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 mt-2 border-t border-[#EAEDE8] text-[12px]">
                <div className="flex flex-wrap items-center gap-5">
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
                    Original baseline ({formatINR(baseline36m)})
                  </span>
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
                  Difference: {formatSignedINR(diff36m)}
                </span>
              </div>

              <p className="text-[11.5px] text-[#626B60] mt-3 tabular-nums">
                Excludes upfront relocation costs ({formatINR(adjustedMovingCosts.totalNonRecoverableCost)} non-refundable, {formatINR(adjustedMovingCosts.securityDeposit)} refundable deposit). Baseline assumes {BASELINE_RENT_INCREASE_PCT}% annual rent increase.
              </p>
            </div>
          </section>
        </div>
      </main>

      {/* Non-overlapping anchored bottom navigation bar */}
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
