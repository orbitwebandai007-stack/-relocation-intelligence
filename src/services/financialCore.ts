import {
  ExpenseCategory,
  RelocationState,
  ResolvedRouteSnapshot,
  ScoredNeighbourhood,
} from '../types';
import { RouteInfo } from './routingService';
import { estimateModeledCommuteFromRoadKm } from './commuteCalculator';

export interface OverrideValidationResult {
  valid: boolean;
  value: number | undefined;
  error: string | null;
}

export interface MovingOverridesSanitized {
  depositMonthsOverride: number | undefined;
  brokerageOverride: number | undefined;
  moversOverride: number | undefined;
  setupOverride: number | undefined;
  utilityDepositOverride: number | undefined;
  travelTransitOverride: number | undefined;
  warnings: string[];
}

export interface ExpenseOverridesSanitized {
  overrides: Partial<Record<ExpenseCategory, number>>;
  warnings: string[];
}

export interface ResolvedCommuteMetrics {
  straightLineKm: number;
  roadKm: number;
  baselineMin: number;
  peakMin: number;
  effectiveMin: number;
  hasValidRoute: boolean;
  isModeledFallback: boolean;
  routeSource: string;
  routeConfidence: 'high' | 'modeled';
}

export interface FinancialCoreInput {
  currentTakeHome: number;
  currentLiving: number;
  commitments: number;
  projectedTakeHome: number;
  projectedLiving: number;
  refundableDeposit: number;
  refundableUtilityDeposit: number;
  nonRefundableCost: number;
  /** Optional explicit total upfront cash (defaults to refundable + non-refundable) */
  totalUpfrontCashOverride?: number;
}

export interface FinancialCoreMetrics {
  currentTakeHome: number;
  currentLiving: number;
  commitments: number;
  currentSavings: number;
  projectedTakeHome: number;
  projectedLiving: number;
  projectedSavings: number;
  additionalMonthlySavings: number;
  annualSavingsDiff: number;
  /** Exact unrounded percentage (0–100 scale), or null if currentTakeHome <= 0 */
  currentSavingsRate: number | null;
  /** Exact unrounded percentage (0–100 scale), or null if projectedTakeHome <= 0 */
  projectedSavingsRate: number | null;
  /** Exact unrounded percentage-point difference (projected - current), or null if either rate is null */
  savingsRateChangePts: number | null;
  refundableDeposit: number;
  refundableUtilityDeposit: number;
  totalRecoverableCapital: number;
  nonRefundableCost: number;
  totalUpfrontCash: number;
  /** Non-refundable relocation cost / additional monthly savings, or null if delta <= 0 */
  economicRecoveryMonths: number | null;
  /** Total upfront cash / additional monthly savings, or null if delta <= 0 */
  liquidityRecoveryMonths: number | null;
}

/**
 * Validates a numeric override value without silently coercing negative or invalid
 * inputs into plausible numbers. Legitimate zero values (e.g., 0 brokerage) are valid.
 */
export function validateNumericOverride(
  raw: unknown,
  options: {
    label?: string;
    min?: number;
    max?: number;
    allowDecimal?: boolean;
  } = {}
): OverrideValidationResult {
  const { label = 'Override value', min = 0, max, allowDecimal = false } = options;

  if (raw === undefined || raw === null) {
    return { valid: true, value: undefined, error: null };
  }

  let num: number;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      return { valid: false, value: undefined, error: `${label} cannot be empty.` };
    }
    num = Number(trimmed);
  } else if (typeof raw === 'number') {
    num = raw;
  } else {
    return {
      valid: false,
      value: undefined,
      error: `${label} must be a valid number.`,
    };
  }

  if (!Number.isFinite(num)) {
    return {
      valid: false,
      value: undefined,
      error: `${label} must be a finite number.`,
    };
  }

  if (num < min) {
    return {
      valid: false,
      value: undefined,
      error:
        min === 0
          ? `${label} cannot be negative. Enter 0 or a positive amount.`
          : `${label} must be at least ${min}.`,
    };
  }

  if (max !== undefined && num > max) {
    return {
      valid: false,
      value: undefined,
      error: `${label} must be ${max} or less.`,
    };
  }

  const normalized = allowDecimal ? +num.toFixed(2) : Math.round(num);
  return { valid: true, value: normalized, error: null };
}

/**
 * Parses and validates user text input for an inline override field.
 * Rejects empty, negative, or non-finite values with actionable feedback.
 */
export function parseUserOverrideInput(
  rawText: string,
  options: {
    label?: string;
    min?: number;
    max?: number;
    allowDecimal?: boolean;
  } = {}
): OverrideValidationResult {
  const { label = 'Amount', min = 0, max, allowDecimal = false } = options;
  const cleaned = rawText.replace(/,/g, '').replace(/₹/g, '').trim();
  if (!cleaned) {
    return { valid: false, value: undefined, error: `Please enter a valid ${label.toLowerCase()}.` };
  }
  return validateNumericOverride(cleaned, { label, min, max, allowDecimal });
}

/**
 * Validates all moving/upfront overrides at the calculation boundary.
 * Invalid persisted overrides are excluded (falling back to modeled defaults)
 * and surfaced in `warnings` rather than silently coerced to positive numbers.
 */
export function sanitizeMovingOverrides(
  state: Pick<
    RelocationState,
    | 'depositMonthsOverride'
    | 'brokerageOverride'
    | 'moversOverride'
    | 'setupOverride'
    | 'utilityDepositOverride'
    | 'travelTransitOverride'
  >
): MovingOverridesSanitized {
  const warnings: string[] = [];

  const check = (
    raw: unknown,
    label: string,
    allowDecimal: boolean,
    max?: number
  ): number | undefined => {
    const res = validateNumericOverride(raw, { label, min: 0, max, allowDecimal });
    if (!res.valid && res.error) {
      warnings.push(`Ignored invalid ${label}: ${res.error}`);
      return undefined;
    }
    return res.value;
  };

  return {
    depositMonthsOverride: check(
      state.depositMonthsOverride,
      'deposit months override',
      true,
      24
    ),
    brokerageOverride: check(state.brokerageOverride, 'brokerage months override', true, 12),
    moversOverride: check(state.moversOverride, 'movers & packers override', false),
    setupOverride: check(state.setupOverride, 'setup reserve override', false),
    utilityDepositOverride: check(
      state.utilityDepositOverride,
      'utility deposit override',
      false
    ),
    travelTransitOverride: check(
      state.travelTransitOverride,
      'relocation travel override',
      false
    ),
    warnings,
  };
}

/**
 * Validates monthly living expense overrides at the calculation boundary.
 * Allows 0 (e.g., living rent-free) and rejects negative or non-finite values.
 */
export function sanitizeExpenseOverrides(
  ov: Partial<Record<ExpenseCategory, number>> | undefined
): ExpenseOverridesSanitized {
  const warnings: string[] = [];
  const overrides: Partial<Record<ExpenseCategory, number>> = {};
  if (!ov) return { overrides, warnings };

  const labels: Record<ExpenseCategory, string> = {
    rent: 'monthly rent override',
    food: 'food expense override',
    trans: 'transport expense override',
    util: 'utilities expense override',
    net: 'internet & mobile override',
    pers: 'personal care override',
    ent: 'entertainment override',
    oth: 'other essentials override',
  };

  (Object.keys(ov) as ExpenseCategory[]).forEach((key) => {
    const raw = ov[key];
    if (raw === undefined || raw === null) return;
    const res = validateNumericOverride(raw, {
      label: labels[key] || `${key} override`,
      min: 0,
      allowDecimal: false,
    });
    if (!res.valid && res.error) {
      warnings.push(`Ignored invalid ${labels[key] || key}: ${res.error}`);
      return;
    }
    if (res.value !== undefined) {
      overrides[key] = res.value;
    }
  });

  return { overrides, warnings };
}

/**
 * Pure core financial reconciliation formulas.
 * Preserves full floating-point precision for savings rates and percentage-point deltas.
 * Negative savings are preserved verbatim (never clamped to zero).
 */
export function computeFinancialCore(input: FinancialCoreInput): FinancialCoreMetrics {
  const currentTakeHome = Number.isFinite(input.currentTakeHome) ? input.currentTakeHome : 0;
  const currentLiving = Number.isFinite(input.currentLiving) ? input.currentLiving : 0;
  const commitments = Number.isFinite(input.commitments) ? input.commitments : 0;
  const projectedTakeHome = Number.isFinite(input.projectedTakeHome) ? input.projectedTakeHome : 0;
  const projectedLiving = Number.isFinite(input.projectedLiving) ? input.projectedLiving : 0;

  const refundableDeposit = Number.isFinite(input.refundableDeposit) ? input.refundableDeposit : 0;
  const refundableUtilityDeposit = Number.isFinite(input.refundableUtilityDeposit)
    ? input.refundableUtilityDeposit
    : 0;
  const nonRefundableCost = Number.isFinite(input.nonRefundableCost) ? input.nonRefundableCost : 0;

  const currentSavings = currentTakeHome - currentLiving - commitments;
  const projectedSavings = projectedTakeHome - projectedLiving - commitments;
  const additionalMonthlySavings = projectedSavings - currentSavings;
  const annualSavingsDiff = additionalMonthlySavings * 12;

  const currentSavingsRate =
    currentTakeHome > 0 ? (currentSavings / currentTakeHome) * 100 : null;
  const projectedSavingsRate =
    projectedTakeHome > 0 ? (projectedSavings / projectedTakeHome) * 100 : null;
  const savingsRateChangePts =
    currentSavingsRate !== null && projectedSavingsRate !== null
      ? projectedSavingsRate - currentSavingsRate
      : null;

  const totalRecoverableCapital = refundableDeposit + refundableUtilityDeposit;
  const totalUpfrontCash =
    input.totalUpfrontCashOverride !== undefined && Number.isFinite(input.totalUpfrontCashOverride)
      ? input.totalUpfrontCashOverride
      : totalRecoverableCapital + nonRefundableCost;

  const economicRecoveryMonths =
    additionalMonthlySavings > 0
      ? +(nonRefundableCost / additionalMonthlySavings).toFixed(1)
      : null;
  const liquidityRecoveryMonths =
    additionalMonthlySavings > 0
      ? +(totalUpfrontCash / additionalMonthlySavings).toFixed(1)
      : null;

  return {
    currentTakeHome,
    currentLiving,
    commitments,
    currentSavings,
    projectedTakeHome,
    projectedLiving,
    projectedSavings,
    additionalMonthlySavings,
    annualSavingsDiff,
    currentSavingsRate,
    projectedSavingsRate,
    savingsRateChangePts,
    refundableDeposit,
    refundableUtilityDeposit,
    totalRecoverableCapital,
    nonRefundableCost,
    totalUpfrontCash,
    economicRecoveryMonths,
    liquidityRecoveryMonths,
  };
}

/**
 * Display-only rounding helpers. Always keep unrounded numbers internally and call
 * these exclusively when formatting text for UI or PDF output.
 */
export function formatDisplayRate(rate: number | null | undefined, fallback = 'Unavailable'): string {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return fallback;
  return `${Math.round(rate)}%`;
}

export function formatDisplayPts(pts: number | null | undefined, fallback = 'Unavailable'): string {
  if (pts === null || pts === undefined || !Number.isFinite(pts)) return fallback;
  const rounded = Math.round(pts);
  if (rounded > 0) return `+${rounded} pts`;
  if (rounded < 0) return `${rounded} pts`;
  return '0 pts';
}

export function formatRecoveryMonths(
  months: number | null | undefined,
  options:
    | string
    | {
        nonRefundableCost?: number | null;
        long?: boolean;
        ascii?: boolean;
        unavailableLabel?: string;
        noRecoveryLabel?: string;
      } = 'No recovery through additional savings'
): string {
  const opts =
    typeof options === 'string'
      ? { noRecoveryLabel: options }
      : options;
  const zeroLabel = opts.ascii ? 'Rs. 0 to recover' : '₹0 to recover';
  const noRecoveryLabel =
    opts.noRecoveryLabel ?? 'No recovery through additional savings';
  const unavailableLabel = opts.unavailableLabel ?? 'Unavailable';

  if (
    opts.nonRefundableCost !== undefined &&
    opts.nonRefundableCost !== null &&
    Number.isFinite(opts.nonRefundableCost) &&
    opts.nonRefundableCost === 0
  ) {
    return zeroLabel;
  }
  if (months === 0 && (opts.nonRefundableCost === undefined || opts.nonRefundableCost === null)) {
    return zeroLabel;
  }
  if (months === null || months === undefined || !Number.isFinite(months)) {
    if (
      opts.nonRefundableCost !== undefined &&
      opts.nonRefundableCost !== null &&
      opts.nonRefundableCost > 0
    ) {
      return noRecoveryLabel;
    }
    return opts.nonRefundableCost === undefined ? noRecoveryLabel : unavailableLabel;
  }
  return opts.long ? `~${months} months` : `~${months} mo`;
}

/**
 * Centralized commute metric resolution following a single consistent fallback hierarchy:
 * 1. Valid non-fallback live route on `area` (`area.route`)
 * 2. Matching valid persisted route snapshot (`persistedRoute`)
 * 3. Modeled fallback metrics on `area` (peakMin -> drivingMin -> baselineMin -> x.min)
 */
export function resolveCommuteMetrics(
  area: ScoredNeighbourhood,
  persistedRoute?: ResolvedRouteSnapshot | null
): ResolvedCommuteMetrics {
  const areaName = area.a[0];
  const fallbackStraightKm = Number.isFinite(area.straightLineKm)
    ? area.straightLineKm
    : Number.isFinite(area.x?.km)
    ? area.x.km
    : 0;
  const fallbackRoadKm =
    typeof area.roadKm === 'number' && Number.isFinite(area.roadKm) && area.roadKm > 0
      ? area.roadKm
      : typeof area.x?.rd === 'number' && Number.isFinite(area.x.rd) && area.x.rd > 0
      ? area.x.rd
      : +(fallbackStraightKm * 1.38).toFixed(1);

  const liveRoute = area.route;
  if (
    liveRoute &&
    !liveRoute.isFallback &&
    typeof liveRoute.distanceKm === 'number' &&
    Number.isFinite(liveRoute.distanceKm) &&
    liveRoute.distanceKm >= 0
  ) {
    const roadKm = liveRoute.distanceKm;
    const baselineMin =
      typeof liveRoute.baselineDurationMin === 'number' &&
      Number.isFinite(liveRoute.baselineDurationMin)
        ? liveRoute.baselineDurationMin
        : Math.max(10, Math.round(roadKm * 2.2));
    const peakMin =
      typeof liveRoute.estimatedPeakDurationMin === 'number' &&
      Number.isFinite(liveRoute.estimatedPeakDurationMin)
        ? liveRoute.estimatedPeakDurationMin
        : Math.round(baselineMin * 1.55);

    return {
      straightLineKm: fallbackStraightKm,
      roadKm,
      baselineMin,
      peakMin,
      effectiveMin: peakMin,
      hasValidRoute: true,
      isModeledFallback: false,
      routeSource: liveRoute.dataSource || 'Resolved road routing',
      routeConfidence: liveRoute.confidence === 'high' ? 'high' : 'modeled',
    };
  }

  // Fallback 2: Valid persisted route snapshot matching this neighbourhood
  if (
    persistedRoute &&
    persistedRoute.hasValidRoute &&
    persistedRoute.areaName === areaName &&
    Number.isFinite(persistedRoute.roadKm) &&
    Number.isFinite(persistedRoute.peakMin)
  ) {
    const baselineMin = Number.isFinite(persistedRoute.baselineMin)
      ? persistedRoute.baselineMin
      : Math.max(10, Math.round(persistedRoute.roadKm * 2.2));
    return {
      straightLineKm: Number.isFinite(persistedRoute.straightLineKm)
        ? persistedRoute.straightLineKm
        : fallbackStraightKm,
      roadKm: persistedRoute.roadKm,
      baselineMin,
      peakMin: persistedRoute.peakMin,
      effectiveMin: persistedRoute.peakMin,
      hasValidRoute: true,
      isModeledFallback: false,
      routeSource: persistedRoute.routeSource || 'Saved road route snapshot',
      routeConfidence: persistedRoute.routeConfidence === 'high' ? 'high' : 'modeled',
    };
  }

  // Fallback 3: Consistent modeled corridor estimate (shared single source of truth)
  const modeled = estimateModeledCommuteFromRoadKm(fallbackRoadKm);
  const baselineMin =
    typeof area.baselineMin === 'number' && Number.isFinite(area.baselineMin)
      ? area.baselineMin
      : modeled.baselineMin;
  const peakMin =
    typeof area.peakMin === 'number' && Number.isFinite(area.peakMin)
      ? area.peakMin
      : typeof area.drivingMin === 'number' && Number.isFinite(area.drivingMin)
      ? area.drivingMin
      : modeled.peakMin;
  const effectiveMin =
    typeof peakMin === 'number' && Number.isFinite(peakMin)
      ? peakMin
      : typeof area.x?.min === 'number' && Number.isFinite(area.x.min)
      ? area.x.min
      : baselineMin;

  return {
    straightLineKm: fallbackStraightKm,
    roadKm: fallbackRoadKm,
    baselineMin,
    peakMin: effectiveMin,
    effectiveMin,
    hasValidRoute: false,
    isModeledFallback: true,
    routeSource: area.routeSource || 'Modeled fallback estimate',
    routeConfidence: 'modeled',
  };
}

/**
 * Extracts a minimal, serializable route snapshot suitable for persisting inside
 * a saved assessment's `stateSnapshot.resolvedRoute`. Returns null if no valid
 * non-fallback route is available.
 */
export function createResolvedRouteSnapshot(
  area: ScoredNeighbourhood | null | undefined,
  existingSnapshot?: ResolvedRouteSnapshot | null
): ResolvedRouteSnapshot | null {
  if (!area) return existingSnapshot ?? null;
  const resolved = resolveCommuteMetrics(area, existingSnapshot);
  if (!resolved.hasValidRoute) {
    return existingSnapshot && existingSnapshot.areaName === area.a[0]
      ? existingSnapshot
      : null;
  }
  return {
    areaName: area.a[0],
    straightLineKm: resolved.straightLineKm,
    roadKm: resolved.roadKm,
    baselineMin: resolved.baselineMin,
    peakMin: resolved.peakMin,
    hasValidRoute: true,
    routeSource: resolved.routeSource,
    routeConfidence: resolved.routeConfidence,
  };
}

/**
 * Converts a persisted `ResolvedRouteSnapshot` into a complete `RouteInfo` object.
 */
export function routeInfoFromSnapshot(snapshot: ResolvedRouteSnapshot): RouteInfo {
  return {
    distanceMeters: Math.round(snapshot.roadKm * 1000),
    distanceKm: snapshot.roadKm,
    roadKm: snapshot.roadKm,
    straightLineKm: snapshot.straightLineKm,
    durationSeconds: Math.round(snapshot.baselineMin * 60),
    baselineDurationMin: snapshot.baselineMin,
    estimatedPeakDurationMin: snapshot.peakMin,
    durationMinutes: snapshot.peakMin,
    geometry: null,
    isFallback: !snapshot.hasValidRoute,
    confidence: snapshot.routeConfidence,
    dataSource: snapshot.routeSource,
    trafficNote: snapshot.hasValidRoute
      ? 'Restored from saved road route snapshot'
      : 'Modeled fallback estimate',
  };
}

/**
 * Reconstructs a single-entry route map from a persisted `ResolvedRouteSnapshot`
 * so saved plan summaries and comparisons reuse resolved route metrics instead of
 * silently reverting to empty modeled estimates.
 */
export function buildRouteMapFromSnapshot(
  snapshot?: ResolvedRouteSnapshot | null
): Map<string, RouteInfo> {
  const map = new Map<string, RouteInfo>();
  if (!snapshot || !snapshot.hasValidRoute || !snapshot.areaName) {
    return map;
  }
  map.set(snapshot.areaName, routeInfoFromSnapshot(snapshot));
  return map;
}
