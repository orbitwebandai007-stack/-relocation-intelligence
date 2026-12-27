import {
  CITIES,
  LIFESTYLE_TIERS,
  PROPERTIES,
  TRANSPORT_MODES,
  calculateMovingCosts,
  calculateNeighbourhoods,
  estimateExpenses,
  getChosenNeighbourhood,
} from '../data/relocationData';
import {
  AppliedScenario,
  CityKey,
  ExpenseBreakdown,
  MovingCostBreakdown,
  PropertyType,
  RelocationState,
  RelocationVerdict,
  ScoredNeighbourhood,
} from '../types';
import {
  EvaluatedRelocationVerdict,
  VERDICT_MODEL_VERSION,
  VerdictTone as VerdictCalcTone,
  calculateRelocationVerdict,
  isCurrentVerdictModel,
  mapAttractivenessStatusToMeta,
} from './verdictCalculator';
import { RouteInfo } from './routingService';
import type { BlueprintPdfPayload } from './blueprintPdfService';
import {
  AuthoritativeSalaryResult,
  PF_MODE_LABELS,
  resolveAuthoritativeSalary,
} from './salaryCalculator';
import {
  COMMUTE_MODEL_VERSION,
  CommuteCalculationResult,
  calculateCommuteCosts,
  formatOfficeAttendanceLabel,
  resolveOfficeAttendance,
} from './commuteCalculator';
import {
  FinancialCoreMetrics,
  ResolvedCommuteMetrics,
  buildRouteMapFromSnapshot,
  computeFinancialCore,
  createResolvedRouteSnapshot,
  formatDisplayPts,
  formatDisplayRate,
  formatRecoveryMonths,
  parseUserOverrideInput,
  resolveCommuteMetrics,
  sanitizeExpenseOverrides,
  sanitizeMovingOverrides,
  validateNumericOverride,
} from './financialCore';
import {
  BENCHMARK_VERSION,
  PLANNING_ESTIMATE_SOURCE_LABEL,
} from '../data/benchmarks';
import {
  ExpenseItemMeta,
  calculateLivingExpenses,
} from './expenseCalculator';
import {
  DEFAULT_PROJECTION_ASSUMPTIONS,
  PROJECTION_MODEL_VERSION,
  ProjectionAssumptions,
  ProjectionResult,
  calculateCurrentCityProjection,
  calculateMultiYearProjection,
  getProjectionCalculationDisclosures,
  isCurrentProjectionModel,
} from './projectionCalculator';

export {
  buildRouteMapFromSnapshot,
  computeFinancialCore,
  createResolvedRouteSnapshot,
  formatDisplayPts,
  formatDisplayRate,
  formatRecoveryMonths,
  parseUserOverrideInput,
  resolveCommuteMetrics,
  sanitizeExpenseOverrides,
  sanitizeMovingOverrides,
  validateNumericOverride,
};

export type {
  ExpenseOverridesSanitized,
  FinancialCoreInput,
  FinancialCoreMetrics,
  MovingOverridesSanitized,
  OverrideValidationResult,
  ResolvedCommuteMetrics,
} from './financialCore';

export type VerdictTone = Exclude<VerdictCalcTone, 'unavailable'>;

export interface DerivedScenarioView {
  core: FinancialCoreMetrics;
  expenseBreakdown: ExpenseBreakdown;
  movingCosts: MovingCostBreakdown;
  commuteEstimate: CommuteCalculationResult;
  housingLabel: string;
  officeDaysLabel: string;
  annualRentIncreasePct: number;
  projection: ProjectionResult;
}

export interface DerivedFinancialResult {
  cityKey: CityKey;
  cityName: string;
  workplaceName: string;
  neighbourhoodName: string;
  chosenArea: ScoredNeighbourhood;
  hasAppliedScenario: boolean;
  appliedScenario: AppliedScenario | null;
  effectiveProp: PropertyType;
  /** Baseline figures (Step 07 overrides, ignoring any applied Step 08 What-if scenario) */
  baseline: DerivedScenarioView;
  /** Effective figures (honors applied Step 08 What-if scenario when present, else equals baseline) */
  effective: DerivedScenarioView;
  /** Centralized commute metrics (live route -> persisted snapshot -> modeled fallback) */
  commute: ResolvedCommuteMetrics;
  /** Centralised authoritative salary resolution (FY 2026-27 CTC estimate, user-provided, or legacy snapshot) */
  salary: AuthoritativeSalaryResult;
  /** Centralized 36-month projections for current city, baseline destination, and effective scenario */
  projections: {
    currentCity: ProjectionResult;
    baseline: ProjectionResult;
    effective: ProjectionResult;
    assumptions: ProjectionAssumptions;
    modelVersion: string;
    hasLegacyProjection: boolean;
    legacyWealth3Yr: number | null;
    disclosures: ReturnType<typeof getProjectionCalculationDisclosures>;
  };
  /** Automated relocation verdict (verdict-v2) when sufficient financial inputs exist, otherwise null */
  verdict: EvaluatedRelocationVerdict | null;
  verdictTone: VerdictTone | 'unavailable' | null;
  verdictLabel: string | null;
  verdictModelVersion: string;
  hasLegacyVerdict: boolean;
  legacyVerdictLabel: string | null;
  /** Non-fatal validation warnings for invalid persisted overrides ignored at calculation boundary */
  validationWarnings: string[];
  /** Transparent assumptions active for the effective calculation */
  assumptions: {
    depositMonths: number;
    brokerageMonths: number;
    isCustomDepositMonths: boolean;
    annualRentIncreasePct: number;
    annualSalaryGrowthPct: number;
    annualNonRentInflationPct: number;
    annualInvestmentReturnPct: number;
    projectionModelVersion: string;
    hasLegacyProjection: boolean;
    officeDaysLabel: string;
    housingLabel: string;
    transportLabel: string;
    lifestyleLabel: string;
    isModeledCommute: boolean;
    routeSource: string;
    benchmarkVersion: string;
    isLegacyBenchmark: boolean;
    benchmarkSourceLabel: string;
    depositLegalNote: string;
    moveCategory: string;
    inclusionsApplied: boolean;
  };
  /** Itemized source metadata per living expense category */
  expenseItemMeta: Record<keyof ExpenseBreakdown, ExpenseItemMeta>;
  /** Pre-formatted display strings rounded solely at presentation time */
  display: {
    currentSavingsRate: string;
    projectedSavingsRate: string;
    savingsRateChangePts: string;
    economicRecovery: string;
    liquidityRecovery: string;
  };
}

/**
 * Single source of truth for resolving the effective property type under an applied
 * What-if scenario's housing adjustment (replaces duplicated inline checks across screens).
 */
export function resolveEffectivePropertyType(
  prop: PropertyType,
  appliedScenario?: AppliedScenario | null
): PropertyType {
  if (appliedScenario && appliedScenario.housingMode === 'alternative') {
    const category = PROPERTIES[prop]?.[1];
    return category === 'alone' ? 's2' : 'b1';
  }
  return prop;
}

export function mapVerdictStatusToTone(
  status: RelocationVerdict['status'] | EvaluatedRelocationVerdict['attractivenessStatus']
): { tone: VerdictTone | 'unavailable'; label: string } {
  if (status === 'incomplete') {
    return mapAttractivenessStatusToMeta('incomplete');
  }
  return mapAttractivenessStatusToMeta(status);
}

export function hasSufficientDataForVerdict(
  state: RelocationState,
  chosenArea: ScoredNeighbourhood | null | undefined
): boolean {
  if (!chosenArea) return false;
  const auth = resolveAuthoritativeSalary(state);
  return auth.authoritativeMonthlyTakeHome > 0;
}

/**
 * Centralised, pure, strongly typed financial calculation engine for Worthwhile.
 * Used identically across Neighbourhood Discovery, Comparison, Financial Analysis,
 * What-if Scenarios, Relocation Verdict & Blueprint, Personal Dashboard, Saved Plans,
 * Compare Plans, and PDF exports.
 */
export function computeRelocationFinancials(
  state: RelocationState,
  chosenAreaInput?: ScoredNeighbourhood | null,
  options: {
    routeMap?: Map<string, RouteInfo>;
    fallbackOrigin?: string;
    /** When true, ignores `state.appliedScenario` for `effective` (still returns baseline). */
    forceBaseline?: boolean;
  } = {}
): DerivedFinancialResult {
  const cityKey: CityKey = state.city || 'blr';
  const cityData = CITIES[cityKey] || CITIES.blr;
  const activeWp = state.wp || {
    name: cityData.hubs[0][0],
    lat: cityData.hubs[0][1],
    lng: cityData.hubs[0][2],
  };

  // Build route map preferring live routeMap, falling back to persisted route snapshot
  const effectiveRouteMap =
    options.routeMap && options.routeMap.size > 0
      ? options.routeMap
      : buildRouteMapFromSnapshot(state.resolvedRoute);

  const chosenArea =
    chosenAreaInput ??
    getChosenNeighbourhood(
      state,
      calculateNeighbourhoods(cityKey, activeWp, state, effectiveRouteMap)
    );

  // Collect validation warnings for any corrupted/negative persisted overrides
  const movingCheck = sanitizeMovingOverrides(state);
  const expenseCheck = sanitizeExpenseOverrides(state.ov);
  const validationWarnings = [...movingCheck.warnings, ...expenseCheck.warnings];

  const originLabel = (state.from || '').trim() || options.fallbackOrigin || 'Current city';
  const commute = resolveCommuteMetrics(chosenArea, state.resolvedRoute);
  const resolvedRouteForCalc = effectiveRouteMap.get(chosenArea.a[0]) ?? chosenArea.route ?? null;
  const baselineEstimate = estimateExpenses(
    cityKey,
    chosenArea.a,
    activeWp,
    true,
    state,
    resolvedRouteForCalc
  );

  const resolvedSalary = resolveAuthoritativeSalary(state);
  const commitments = Number.isFinite(state.com) ? state.com : 0;
  const currentTakeHome = Number.isFinite(state.currentSal) ? state.currentSal : 0;
  const currentLiving = Number.isFinite(state.currentExpenses) ? state.currentExpenses : 0;
  const projectedTakeHome = resolvedSalary.authoritativeMonthlyTakeHome;
  const effectiveStateForCalc: RelocationState =
    state.sal === projectedTakeHome ? state : { ...state, sal: projectedTakeHome };

  const baselineExpenseCheck = sanitizeExpenseOverrides(state.ov);
  const { officeDaysPerWeek: baselineOfficeDays, isLegacyDefaultAttendance } =
    resolveOfficeAttendance(state);
  const isLegacyCommute = state.commuteModelVersion !== COMMUTE_MODEL_VERSION;
  const baselineCommuteEstimate = calculateCommuteCosts({
    oneWayRoadKm: commute.roadKm,
    oneWayDurationMin: commute.effectiveMin,
    baselineDurationMin: commute.baselineMin,
    transportMode: state.tr,
    officeDaysPerWeek: baselineOfficeDays,
    assumptions: state.commuteAssumptions,
    manualMonthlyOverride: baselineExpenseCheck.overrides.trans,
    routeSource: commute.routeSource,
    isModeledFallback: commute.isModeledFallback,
    isLegacyDefaultAttendance,
    isLegacyEstimate: isLegacyCommute,
  });

  const baselineMovingCosts = calculateMovingCosts(
    originLabel,
    cityKey,
    baselineEstimate.e.rent,
    state.prop,
    state
  );

  const baselineCore = computeFinancialCore({
    currentTakeHome,
    currentLiving,
    commitments,
    projectedTakeHome,
    projectedLiving: baselineEstimate.tot,
    refundableDeposit: baselineMovingCosts.securityDeposit,
    refundableUtilityDeposit: baselineMovingCosts.refundableUtilityDeposit,
    nonRefundableCost: baselineMovingCosts.totalNonRecoverableCost,
    totalUpfrontCashOverride: baselineMovingCosts.totalDay1CashRequired,
  });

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

  const baselineProjection = calculateMultiYearProjection({
    projectedMonthlyTakeHome: projectedTakeHome,
    monthlyNonRentExpenses: baselineEstimate.tot - baselineEstimate.e.rent,
    monthlyCommitments: commitments,
    monthlyRent: baselineEstimate.e.rent,
    annualRentIncreasePct: baselineRentEsc,
    annualSalaryGrowthPct: baselineSalaryGrowth,
    annualNonRentInflationPct: baselineNonRentInfl,
    annualInvestmentReturnPct: baselineReturnRate,
    durationMonths: DEFAULT_PROJECTION_ASSUMPTIONS.durationMonths,
    nonRefundableRelocationCost: baselineMovingCosts.totalNonRecoverableCost,
    refundableDepositLocked: baselineMovingCosts.securityDeposit,
  });

  const baselineHousingLabel = PROPERTIES[state.prop]?.[0] || 'Flat';
  const baselineOfficeLabel = `${formatOfficeAttendanceLabel(baselineOfficeDays, {
    short: true,
    isLegacyDefault: isLegacyDefaultAttendance,
  })} (baseline)`;
  const baselineView: DerivedScenarioView = {
    core: baselineCore,
    expenseBreakdown: baselineEstimate.e,
    movingCosts: baselineMovingCosts,
    commuteEstimate: baselineCommuteEstimate,
    housingLabel: baselineHousingLabel,
    officeDaysLabel: baselineOfficeLabel,
    annualRentIncreasePct: baselineRentEsc,
    projection: baselineProjection,
  };

  const applied = options.forceBaseline ? null : state.appliedScenario ?? null;
  const effectiveProp = resolveEffectivePropertyType(state.prop, applied);

  let effectiveView: DerivedScenarioView;
  let effectiveProjectionAssumptions: ProjectionAssumptions = {
    durationMonths: DEFAULT_PROJECTION_ASSUMPTIONS.durationMonths,
    annualRentIncreasePct: baselineRentEsc,
    annualSalaryGrowthPct: baselineSalaryGrowth,
    annualNonRentInflationPct: baselineNonRentInfl,
    annualInvestmentReturnPct: baselineReturnRate,
  };
  let hasLegacyProjection = false;
  let legacyWealth3Yr: number | null = null;

  if (applied) {
    const effectiveBreakdown: ExpenseBreakdown = {
      ...baselineEstimate.e,
      rent: applied.adjustedRent,
      trans: applied.adjustedCommute,
      util: applied.adjustedUtilities,
      food:
        applied.adjustedFood !== undefined
          ? applied.adjustedFood
          : baselineEstimate.e.food,
      net:
        applied.adjustedInternet !== undefined
          ? applied.adjustedInternet
          : baselineEstimate.e.net,
    };
    const effectiveMovingCosts = calculateMovingCosts(
      originLabel,
      cityKey,
      applied.adjustedRent,
      effectiveProp,
      state
    );
    const effectiveCore = computeFinancialCore({
      currentTakeHome,
      currentLiving,
      commitments,
      projectedTakeHome,
      projectedLiving: applied.adjustedMonthlyExpenses,
      refundableDeposit: applied.adjustedDeposit,
      refundableUtilityDeposit: effectiveMovingCosts.refundableUtilityDeposit,
      nonRefundableCost: applied.adjustedNonRecoverableCost,
      totalUpfrontCashOverride: applied.adjustedDay1Cash,
    });
    const officeDaysLabel = formatOfficeAttendanceLabel(applied.officeDays, {
      short: true,
    });
    const effectiveCommuteEstimate = calculateCommuteCosts({
      oneWayRoadKm: commute.roadKm,
      oneWayDurationMin: commute.effectiveMin,
      baselineDurationMin: commute.baselineMin,
      transportMode: state.tr,
      officeDaysPerWeek: applied.officeDays,
      assumptions: state.commuteAssumptions,
      manualMonthlyOverride:
        baselineCommuteEstimate.isManualOverride &&
        applied.adjustedCommute === baselineCommuteEstimate.totalMonthlyCost
          ? baselineCommuteEstimate.manualOverrideAmount ?? undefined
          : undefined,
      routeSource: commute.routeSource,
      isModeledFallback: commute.isModeledFallback,
      isLegacyDefaultAttendance: false,
      isLegacyEstimate: false,
    });

    effectiveProjectionAssumptions = {
      durationMonths:
        applied.projectionDurationMonths ?? DEFAULT_PROJECTION_ASSUMPTIONS.durationMonths,
      annualRentIncreasePct:
        applied.annualRentIncreasePct ?? DEFAULT_PROJECTION_ASSUMPTIONS.annualRentIncreasePct,
      annualSalaryGrowthPct:
        applied.annualSalaryGrowthPct ?? DEFAULT_PROJECTION_ASSUMPTIONS.annualSalaryGrowthPct,
      annualNonRentInflationPct:
        applied.annualNonRentInflationPct ??
        DEFAULT_PROJECTION_ASSUMPTIONS.annualNonRentInflationPct,
      annualInvestmentReturnPct:
        applied.investmentReturnRate ??
        DEFAULT_PROJECTION_ASSUMPTIONS.annualInvestmentReturnPct,
    };

    hasLegacyProjection = !isCurrentProjectionModel(applied.projectionModelVersion);
    if (hasLegacyProjection && Number.isFinite(applied.wealth3Yr)) {
      legacyWealth3Yr = applied.wealth3Yr;
    }

    const effectiveProjection = calculateMultiYearProjection({
      projectedMonthlyTakeHome: projectedTakeHome,
      monthlyNonRentExpenses: applied.adjustedMonthlyExpenses - applied.adjustedRent,
      monthlyCommitments: commitments,
      monthlyRent: applied.adjustedRent,
      annualRentIncreasePct: effectiveProjectionAssumptions.annualRentIncreasePct,
      annualSalaryGrowthPct: effectiveProjectionAssumptions.annualSalaryGrowthPct,
      annualNonRentInflationPct: effectiveProjectionAssumptions.annualNonRentInflationPct,
      annualInvestmentReturnPct: effectiveProjectionAssumptions.annualInvestmentReturnPct,
      durationMonths: effectiveProjectionAssumptions.durationMonths,
      nonRefundableRelocationCost: applied.adjustedNonRecoverableCost,
      refundableDepositLocked: applied.adjustedDeposit,
    });

    effectiveView = {
      core: effectiveCore,
      expenseBreakdown: effectiveBreakdown,
      movingCosts: effectiveMovingCosts,
      commuteEstimate: effectiveCommuteEstimate,
      housingLabel: applied.housingLabel || baselineHousingLabel,
      officeDaysLabel,
      annualRentIncreasePct: effectiveProjectionAssumptions.annualRentIncreasePct,
      projection: effectiveProjection,
    };
  } else {
    hasLegacyProjection = Boolean(
      state.projectionModelVersion && !isCurrentProjectionModel(state.projectionModelVersion)
    );
    effectiveView = baselineView;
  }

  const currentCityProjection = calculateCurrentCityProjection({
    currentMonthlyTakeHome: currentTakeHome,
    currentMonthlyLivingExpenses: currentLiving,
    monthlyCommitments: commitments,
    annualRentIncreasePct: effectiveProjectionAssumptions.annualRentIncreasePct,
    annualSalaryGrowthPct: effectiveProjectionAssumptions.annualSalaryGrowthPct,
    annualNonRentInflationPct: effectiveProjectionAssumptions.annualNonRentInflationPct,
    annualInvestmentReturnPct: effectiveProjectionAssumptions.annualInvestmentReturnPct,
    durationMonths: effectiveProjectionAssumptions.durationMonths,
  });

  const activeProjectionModelVersion = applied?.projectionModelVersion
    ? applied.projectionModelVersion
    : hasLegacyProjection
    ? state.projectionModelVersion || 'legacy'
    : PROJECTION_MODEL_VERSION;

  const projectionDisclosures = getProjectionCalculationDisclosures(
    effectiveProjectionAssumptions
  );

  const hasManualExpenseOverrides = Object.values(baselineExpenseCheck.overrides || {}).some(
    (v) => v !== undefined && Number.isFinite(v)
  );
  const effectiveOfficeDays = applied ? applied.officeDays : baselineOfficeDays;
  const effectiveIsFullyRemote = effectiveOfficeDays === 0;
  const canEvaluateVerdict = hasSufficientDataForVerdict(effectiveStateForCalc, chosenArea);
  const verdict: EvaluatedRelocationVerdict | null = canEvaluateVerdict
    ? calculateRelocationVerdict({
        originCity: originLabel,
        destCityName: cityData.name,
        neighbourhoodName: chosenArea.a[0],
        workplaceName: activeWp.name,
        core: effectiveView.core,
        expenseBreakdown: effectiveView.expenseBreakdown,
        movingCosts: effectiveView.movingCosts,
        commute: {
          effectiveMin: Number.isFinite(commute.effectiveMin) ? commute.effectiveMin : null,
          roadKm: Number.isFinite(commute.roadKm) ? commute.roadKm : null,
          isFullyRemote: effectiveIsFullyRemote,
          durationApplicable: !effectiveIsFullyRemote,
          isModeledFallback: commute.isModeledFallback,
          maxAcceptableCommute: state.maxc ?? 45,
        },
        availableFunds: state.availableSavings,
        bufferPreference: state.emergencyBufferPreference,
        salaryIsEstimated: !resolvedSalary.isUserProvided,
        hasManualExpenseOverrides,
        hasAppliedScenario: Boolean(applied),
        appliedScenarioMonthlyDelta: applied?.monthlyDelta,
      })
    : null;
  const hasLegacyVerdict = Boolean(
    state.legacyVerdictSnapshot ||
      (state.verdictModelVersion && !isCurrentVerdictModel(state.verdictModelVersion))
  );
  const mappedVerdict = verdict
    ? { tone: verdict.attractivenessTone, label: verdict.attractivenessLabel }
    : null;

  const baselineLivingMeta = calculateLivingExpenses({
    cityKey,
    propType: state.prop,
    rentMonthly: baselineEstimate.e.rent,
    commuteMonthly: baselineEstimate.e.trans,
    foodHabit: state.food,
    lifestyleTier: state.life,
    acMonthlyModifier: cityData.acMonthlyModifier,
    accommodationInclusions: state.accommodationInclusions,
    overrides: baselineExpenseCheck.overrides,
    useOverrides: true,
    benchmarkVersion: state.benchmarkVersion,
    commuteIsOverride: baselineCommuteEstimate.isManualOverride,
  });

  return {
    cityKey,
    cityName: cityData.name,
    workplaceName: activeWp.name,
    neighbourhoodName: chosenArea.a[0],
    chosenArea,
    hasAppliedScenario: Boolean(applied),
    appliedScenario: applied,
    effectiveProp,
    baseline: baselineView,
    effective: effectiveView,
    commute,
    salary: resolvedSalary,
    projections: {
      currentCity: currentCityProjection,
      baseline: baselineProjection,
      effective: effectiveView.projection,
      assumptions: effectiveProjectionAssumptions,
      modelVersion: activeProjectionModelVersion,
      hasLegacyProjection,
      legacyWealth3Yr,
      disclosures: projectionDisclosures,
    },
    verdict,
    verdictTone: mappedVerdict?.tone ?? null,
    verdictLabel: mappedVerdict?.label ?? null,
    verdictModelVersion: hasLegacyVerdict
      ? state.verdictModelVersion || 'legacy'
      : VERDICT_MODEL_VERSION,
    hasLegacyVerdict,
    legacyVerdictLabel: state.legacyVerdictSnapshot?.badgeLabel ?? null,
    validationWarnings,
    assumptions: {
      depositMonths: effectiveView.movingCosts.depositMonths,
      brokerageMonths: effectiveView.movingCosts.brokerageMonths,
      isCustomDepositMonths: movingCheck.depositMonthsOverride !== undefined,
      annualRentIncreasePct: effectiveView.annualRentIncreasePct,
      annualSalaryGrowthPct: effectiveProjectionAssumptions.annualSalaryGrowthPct,
      annualNonRentInflationPct: effectiveProjectionAssumptions.annualNonRentInflationPct,
      annualInvestmentReturnPct: effectiveProjectionAssumptions.annualInvestmentReturnPct,
      projectionModelVersion: activeProjectionModelVersion,
      hasLegacyProjection,
      officeDaysLabel: effectiveView.officeDaysLabel,
      housingLabel: effectiveView.housingLabel,
      transportLabel: TRANSPORT_MODES[state.tr] || 'Transit',
      lifestyleLabel: LIFESTYLE_TIERS[state.life]?.label || 'Balanced',
      isModeledCommute: commute.isModeledFallback,
      routeSource: commute.routeSource,
      benchmarkVersion: baselineLivingMeta.benchmarkVersion,
      isLegacyBenchmark: baselineLivingMeta.isLegacyEstimate,
      benchmarkSourceLabel: PLANNING_ESTIMATE_SOURCE_LABEL,
      depositLegalNote:
        effectiveView.movingCosts.assumptions.depositLegalNote ||
        'Common market practice; editable to match your lease terms.',
      moveCategory:
        effectiveView.movingCosts.assumptions.moveCategory || 'intercity',
      inclusionsApplied: applied?.housingInclusionsApplied ?? baselineLivingMeta.inclusionsApplied,
    },
    expenseItemMeta: baselineLivingMeta.itemMeta,
    display: {
      currentSavingsRate: formatDisplayRate(effectiveView.core.currentSavingsRate),
      projectedSavingsRate: formatDisplayRate(effectiveView.core.projectedSavingsRate),
      savingsRateChangePts: formatDisplayPts(effectiveView.core.savingsRateChangePts),
      economicRecovery: formatRecoveryMonths(effectiveView.core.economicRecoveryMonths),
      liquidityRecovery: formatRecoveryMonths(effectiveView.core.liquidityRecoveryMonths),
    },
  };
}

/**
 * Shared narrative builder for advantages & trade-offs used identically by both
 * Step 09 (Screen11BlueprintReport) and Saved Plans PDF exports (Screen12SavedPlans).
 */
export function buildVerdictHighlights(
  _state: RelocationState,
  financials: DerivedFinancialResult
): {
  advantages: string[];
  tradeOffs: string[];
  mostSignificantAdvantage: string;
  mostSignificantTradeOff: string;
} {
  if (financials.verdict) {
    return {
      advantages: financials.verdict.advantages,
      tradeOffs: financials.verdict.tradeOffs,
      mostSignificantAdvantage: financials.verdict.mostSignificantAdvantage,
      mostSignificantTradeOff: financials.verdict.mostSignificantTradeOff,
    };
  }
  return {
    advantages: ['Assessment is incomplete — no financial advantages are assumed yet.'],
    tradeOffs: ['Complete salary and expense details to evaluate trade-offs.'],
    mostSignificantAdvantage:
      'Complete salary details in Step 03 to identify potential financial advantages.',
    mostSignificantTradeOff: 'Complete salary and expense details to evaluate trade-offs.',
  };
}

/**
 * Shared Blueprint PDF payload builder guaranteeing identical financial outputs
 * whether exported from Step 09 (Screen11BlueprintReport) or Saved Plans (Screen12SavedPlans).
 */
export function buildBlueprintPdfPayload(
  state: RelocationState,
  financials: DerivedFinancialResult,
  options: {
    generatedAt?: string;
    originCity?: string;
  } = {}
): BlueprintPdfPayload {
  const { core, expenseBreakdown, movingCosts, housingLabel, officeDaysLabel, annualRentIncreasePct } =
    financials.effective;
  const highlights = buildVerdictHighlights(state, financials);
  const originCity = (options.originCity || state.from || '').trim() || 'Current city';
  const verdict = financials.verdict;
  const generatedAt =
    options.generatedAt ||
    new Date().toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

  return {
    originCity,
    destCityName: financials.cityName,
    workplaceName: financials.workplaceName,
    neighbourhoodName: financials.neighbourhoodName,
    housingLabel,
    transportLabel: financials.assumptions.transportLabel,
    lifestyleLabel: financials.assumptions.lifestyleLabel,
    officeDaysLabel,
    annualLpa: state.annualLpa ?? null,
    salarySourceLabel: financials.salary.label,
    salaryIsUserProvided: financials.salary.isUserProvided,
    salaryIsLegacyEstimate: financials.salary.isLegacyEstimate,
    salaryFinancialYear: financials.salary.financialYear,
    salaryAssumptionsSummary: financials.salary.assumptions
      ? `Variable pay ${financials.salary.assumptions.variablePayPct}%, Basic ${financials.salary.assumptions.basicPctOfFixed}% of fixed gross, EPF: ${
          PF_MODE_LABELS[financials.salary.assumptions.pfMode]
        }, Gratuity ${
          financials.salary.assumptions.includeGratuity
            ? `${financials.salary.assumptions.gratuityPctOfBasic}% of Basic`
            : 'excluded'
        }, PT Rs. ${financials.salary.assumptions.professionalTaxMonthly}/mo.`
      : undefined,
    currentTakeHome: core.currentTakeHome,
    currentLiving: core.currentLiving,
    commitments: core.commitments,
    currentSavings: core.currentSavings,
    currentSavingsRate: core.currentSavingsRate,
    destTakeHome: core.projectedTakeHome,
    destLiving: core.projectedLiving,
    destSavings: core.projectedSavings,
    destSavingsRate: core.projectedSavingsRate,
    savingsDeltaMonthly: core.additionalMonthlySavings,
    savingsRateDeltaPts: core.savingsRateChangePts,
    commuteMin: financials.commute.effectiveMin,
    commuteKm: financials.commute.roadKm,
    commuteDurationApplicable: financials.effective.commuteEstimate.durationApplicable,
    monthlyCommuteTrips: financials.effective.commuteEstimate.monthlyCommuteTrips,
    monthlyCommuteDistanceKm: financials.effective.commuteEstimate.monthlyCommuteDistanceKm,
    commuteFixedMonthly: financials.effective.commuteEstimate.fixedMonthlyCost,
    commuteVariableMonthly: financials.effective.commuteEstimate.variableMonthlyCost,
    commuteIsManualOverride: financials.effective.commuteEstimate.isManualOverride,
    commuteIsLegacyEstimate: financials.effective.commuteEstimate.isLegacyEstimate,
    routeSource: financials.commute.routeSource,
    isRouteFallback: financials.commute.isModeledFallback,
    maxAcceptableCommute: state.maxc ?? 45,
    expenseBreakdown,
    depositMonths: movingCosts.depositMonths,
    refundableDeposit: core.refundableDeposit,
    refundableUtilityDeposit: core.refundableUtilityDeposit,
    brokerageFee: movingCosts.brokerageFee,
    moversPackers: movingCosts.moversPackers,
    travelAndTransit: movingCosts.travelAndTransit,
    initialSetupReserve: movingCosts.initialSetupReserve,
    nonRecoverableCost: core.nonRefundableCost,
    totalDay1Cash: core.totalUpfrontCash,
    recoveryMonths: core.economicRecoveryMonths,
    liquidityRecoveryMonths: core.liquidityRecoveryMonths,
    annualRentIncreasePct,
    projectionSummary: {
      modelVersion: financials.projections.modelVersion,
      hasLegacyProjection: financials.projections.hasLegacyProjection,
      legacyWealth3Yr: financials.projections.legacyWealth3Yr,
      durationMonths: financials.projections.assumptions.durationMonths,
      annualRentIncreasePct: financials.projections.assumptions.annualRentIncreasePct,
      annualSalaryGrowthPct: financials.projections.assumptions.annualSalaryGrowthPct,
      annualNonRentInflationPct: financials.projections.assumptions.annualNonRentInflationPct,
      annualInvestmentReturnPct: financials.projections.assumptions.annualInvestmentReturnPct,
      currentCity3YrBalance: financials.projections.currentCity.endingBalance,
      currentCity3YrContributions: financials.projections.currentCity.cumulativeContributions,
      currentCity3YrGrowth: financials.projections.currentCity.hypotheticalInvestmentGrowth,
      baseline3YrBalance: financials.projections.baseline.endingBalance,
      effective3YrBalance: financials.projections.effective.endingBalance,
      effective3YrContributions: financials.projections.effective.cumulativeContributions,
      effective3YrGrowth: financials.projections.effective.hypotheticalInvestmentGrowth,
      nonRefundableRelocationCost: financials.projections.effective.nonRefundableRelocationCost,
      refundableDepositLocked: financials.projections.effective.refundableDepositLocked,
      netAfterNonRefundableCost: financials.projections.effective.netAfterNonRefundableCost,
      isCurrentCitySimplified: financials.projections.currentCity.isSimplifiedComparison,
      currentCitySimplificationNote: financials.projections.currentCity.simplificationNote,
      disclosures: financials.projections.disclosures,
    },
    verdictLabel: financials.verdictLabel ?? 'Incomplete assessment',
    verdictHeadline: verdict?.headline ?? 'Insufficient financial data to compute a relocation verdict.',
    verdictRationale:
      verdict?.rationale ??
      'Complete salary and living-expense inputs to generate a full financial verdict.',
    verdictTone: financials.verdictTone ?? 'unavailable',
    verdictModelVersion: financials.verdictModelVersion,
    hasLegacyVerdict: financials.hasLegacyVerdict,
    legacyVerdictLabel: financials.legacyVerdictLabel,
    cashReadiness: verdict?.cashReadiness ?? null,
    recommendations: verdict?.recommendations ?? [],
    verdictHeuristicNote: verdict?.heuristicNote,
    mostSignificantAdvantage: highlights.mostSignificantAdvantage,
    mostSignificantTradeOff: highlights.mostSignificantTradeOff,
    advantages: highlights.advantages,
    tradeOffs: highlights.tradeOffs,
    appliedScenario: financials.appliedScenario,
    movingCosts,
    verdict,
    state,
    generatedAt,
    benchmarkSourceLabel: financials.assumptions.benchmarkSourceLabel,
    isLegacyBenchmark: financials.assumptions.isLegacyBenchmark,
    depositLegalNote: financials.assumptions.depositLegalNote,
    moveCategory: financials.assumptions.moveCategory,
    inclusionsSummary: (() => {
      const inc = state.accommodationInclusions;
      if (!financials.assumptions.inclusionsApplied || !inc) return undefined;
      const items: string[] = [];
      if (inc.mealsIncluded) items.push('Meals included');
      if (inc.utilitiesIncluded) items.push('Utilities included');
      if (inc.internetIncluded) items.push('Wi-Fi included');
      return items.length > 0 ? items.join(' · ') : undefined;
    })(),
  };
}
