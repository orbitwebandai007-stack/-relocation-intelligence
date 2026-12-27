import { CITIES } from '../data/relocationData';
import {
  buildRouteMapFromSnapshot,
  computeRelocationFinancials,
} from './financialEngine';
import { RelocationState } from '../types';
import { ProjectionAssumptions } from './projectionCalculator';

export const SAVED_PLANS_STORAGE_KEY = 'ri_completed_reports';
export const MAX_SAVED_PLANS = 25;

export type SavePlanResult =
  | { ok: true; plans: any[]; savedId: string; isUpdate: boolean }
  | {
      ok: false;
      code: 'limit_reached' | 'storage_error' | 'invalid_data';
      message: string;
      limit: number;
      count: number;
    };

export interface WorkspacePlanSummary {
  id: string;
  title?: string;
  origin: string;
  city: string;
  cityKey: string;
  workplace: string;
  neighbourhood: string;
  annualLpa: number | null;
  isCompleted: boolean;
  lastStep: number; // 1..9
  stepName: string;
  resumeScreen: number; // 3..11
  updatedAt: string;
  updatedLabel: string;
  isActiveJourney: boolean;
  stateSnapshot: RelocationState;
  // Computed financials for completed plans (null for incomplete)
  currentTakeHome: number | null;
  currentLiving: number | null;
  currentSavings: number | null;
  destTakeHome: number | null;
  destLiving: number | null;
  commitments: number | null;
  destSavings: number | null;
  savingsDeltaMonthly: number | null;
  savingsRate: number | null;
  day1Cash: number | null;
  refundableDeposit: number | null;
  nonRecoverableCost: number | null;
  recoveryMonths: number | null;
  commuteMin: number | null;
  verdictTone: 'favourable' | 'balanced' | 'challenging' | 'unavailable' | null;
  verdictLabel: string | null;
  verdictModelVersion?: string;
  hasLegacyVerdict?: boolean;
  legacyVerdictLabel?: string | null;
  cashReadinessStatus?: 'ready' | 'limited_buffer' | 'shortfall' | 'unknown' | null;
  cashReadinessLabel?: string | null;
  fundingShortfall?: number | null;
  availableFunds?: number | null;
  bufferAssessed?: boolean;
  bufferShortfall?: number | null;
  hasAppliedScenario: boolean;
  salarySourceShortTag?: string;
  salaryIsUserProvided?: boolean;
  salaryIsLegacyEstimate?: boolean;
  // Phase 2E 3-year projection fields (null for incomplete or unavailable legacy plans)
  projection3YrBalance: number | null;
  projection3YrContributions: number | null;
  projection3YrGrowth: number | null;
  projection3YrNetAfterRelocationCost: number | null;
  projectionCurrentCity3YrBalance: number | null;
  projectionModelVersion?: string;
  projectionAssumptions?: ProjectionAssumptions | null;
  hasLegacyProjection?: boolean;
}

export const ASSESSMENT_STEP_NAMES: Record<number, string> = {
  1: 'Destination selection',
  2: 'Workplace location',
  3: 'Salary & finances',
  4: 'Lifestyle & housing',
  5: 'Neighbourhood discovery',
  6: 'Neighbourhood comparison',
  7: 'Financial analysis',
  8: 'What-if scenarios',
  9: 'Relocation verdict',
};

export function stepNumberToScreen(step: number): number {
  const clamped = Math.min(9, Math.max(1, Math.round(step)));
  return clamped + 2; // Step 1 -> screen 3, ..., Step 9 -> screen 11
}

export function screenToStepNumber(screen: number): number | null {
  if (screen >= 3 && screen <= 11) {
    return screen - 2;
  }
  return null;
}

export function formatRelativeTime(isoOrFallback?: string): string {
  if (!isoOrFallback) return 'Recently';
  const date = new Date(isoOrFallback);
  if (Number.isNaN(date.getTime())) return isoOrFallback;

  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 2) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;

  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return 'Today';

  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;
  if (diffDays < 14) return '1 week ago';
  const weeks = Math.floor(diffDays / 7);
  if (weeks < 5) return `${weeks} weeks ago`;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function hasUserStartedAssessment(s: RelocationState): boolean {
  return Boolean(
    s.originSelected ||
      s.destinationSelected ||
      s.wpConfirmed ||
      (s.lastAssessmentStep && s.lastAssessmentStep >= 1 && (s.from?.trim() || s.destinationSelected || s.wpConfirmed || s.isCompleted || s.savedPlanId)) ||
      s.isCompleted ||
      s.savedPlanId ||
      (s.sel && s.sel.length > 0) ||
      s.journeyStartedAt
  );
}

/**
 * Safely inserts or updates a plan record in localStorage under the centralized
 * capacity policy. Updating an existing plan ID is always permitted. When adding
 * a new plan at MAX_SAVED_PLANS capacity, it refuses instead of silently
 * deleting an older plan.
 */
export function upsertSavedPlan(
  record: any,
  storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage
): SavePlanResult {
  if (!record || typeof record.id !== 'string' || !record.id.trim()) {
    return {
      ok: false,
      code: 'invalid_data',
      message: 'Could not save this plan because its identifier is invalid.',
      limit: MAX_SAVED_PLANS,
      count: 0,
    };
  }

  let existing: any[] = [];
  try {
    const raw = storage.getItem(SAVED_PLANS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return {
          ok: false,
          code: 'invalid_data',
          message: 'Saved plans data appears corrupted and could not be updated safely.',
          limit: MAX_SAVED_PLANS,
          count: 0,
        };
      }
      existing = parsed;
    }
  } catch {
    return {
      ok: false,
      code: 'storage_error',
      message: 'Could not read existing saved plans from browser storage.',
      limit: MAX_SAVED_PLANS,
      count: 0,
    };
  }

  const existingIdx = existing.findIndex((p) => p && p.id === record.id);
  const isUpdate = existingIdx >= 0;

  if (!isUpdate && existing.length >= MAX_SAVED_PLANS) {
    return {
      ok: false,
      code: 'limit_reached',
      message: `You have reached the limit of ${MAX_SAVED_PLANS} saved plans. Delete an existing plan in Saved plans before saving a new one.`,
      limit: MAX_SAVED_PLANS,
      count: existing.length,
    };
  }

  const nextList = isUpdate
    ? existing.map((p, idx) => (idx === existingIdx ? { ...p, ...record } : p))
    : [record, ...existing];

  try {
    storage.setItem(SAVED_PLANS_STORAGE_KEY, JSON.stringify(nextList));
  } catch {
    return {
      ok: false,
      code: 'storage_error',
      message:
        'Could not save your plan because browser storage is full or unavailable. Free up space by deleting older plans and try again.',
      limit: MAX_SAVED_PLANS,
      count: existing.length,
    };
  }

  return { ok: true, plans: nextList, savedId: record.id, isUpdate };
}

function buildIncompleteSummary(
  id: string,
  snap: RelocationState,
  updatedAt: string,
  isActiveJourney: boolean,
  fallbackOrigin?: string,
  fallbackCity?: string,
  title?: string,
  fallbackNeighbourhood?: string
): WorkspacePlanSummary {
  const lastStep = inferStepFromState(snap);
  const cityKey = snap.city || 'blr';
  const cityData = CITIES[cityKey] || CITIES.blr;
  const originLabel = (snap.from || '').trim() || fallbackOrigin || 'Origin city';
  const workplaceLabel = snap.wpConfirmed
    ? snap.wp?.name || 'Workplace hub'
    : snap.wp?.name || 'Workplace not set';

  let neighbourhoodLabel = fallbackNeighbourhood || 'Not selected';
  if (
    Array.isArray(snap.sel) &&
    snap.sel.length > 0 &&
    cityData.areas[snap.sel[0]]
  ) {
    neighbourhoodLabel = cityData.areas[snap.sel[0]][0];
  } else if (
    snap.preferredNeighbourhoodId !== undefined &&
    snap.preferredNeighbourhoodId !== null &&
    cityData.areas[snap.preferredNeighbourhoodId]
  ) {
    neighbourhoodLabel = cityData.areas[snap.preferredNeighbourhoodId][0];
  }

  return {
    id,
    title,
    origin: originLabel,
    city: cityData.name || fallbackCity || 'Destination',
    cityKey,
    workplace: workplaceLabel,
    neighbourhood: neighbourhoodLabel,
    annualLpa: snap.annualLpa ?? null,
    isCompleted: false,
    lastStep,
    stepName: ASSESSMENT_STEP_NAMES[lastStep] || 'Assessment',
    resumeScreen: stepNumberToScreen(lastStep),
    updatedAt,
    updatedLabel: formatRelativeTime(updatedAt),
    isActiveJourney,
    stateSnapshot: {
      ...snap,
      savedPlanId: id === '__active_draft__' ? snap.savedPlanId : snap.savedPlanId || id,
      isCompleted: false,
    },
    currentTakeHome: null,
    currentLiving: null,
    currentSavings: null,
    destTakeHome: null,
    destLiving: null,
    commitments: null,
    destSavings: null,
    savingsDeltaMonthly: null,
    savingsRate: null,
    day1Cash: null,
    refundableDeposit: null,
    nonRecoverableCost: null,
    recoveryMonths: null,
    commuteMin: null,
    verdictTone: null,
    verdictLabel: null,
    cashReadinessStatus: null,
    cashReadinessLabel: null,
    fundingShortfall: null,
    availableFunds: null,
    bufferAssessed: false,
    bufferShortfall: null,
    hasAppliedScenario: Boolean(snap.appliedScenario),
    projection3YrBalance: null,
    projection3YrContributions: null,
    projection3YrGrowth: null,
    projection3YrNetAfterRelocationCost: null,
    projectionCurrentCity3YrBalance: null,
    projectionAssumptions: null,
  };
}

function deriveCompletedSummary(
  id: string,
  snap: RelocationState,
  updatedAt: string,
  isActiveJourney: boolean,
  fallbackOrigin?: string,
  fallbackCity?: string,
  title?: string
): WorkspacePlanSummary {
  const routeMap = buildRouteMapFromSnapshot(snap.resolvedRoute);
  const financials = computeRelocationFinancials(snap, null, {
    routeMap,
    fallbackOrigin,
  });
  const { core } = financials.effective;

  return {
    id,
    title,
    origin: snap.from || fallbackOrigin || 'Current city',
    city: financials.cityName || fallbackCity || 'Destination',
    cityKey: financials.cityKey,
    workplace: financials.workplaceName,
    neighbourhood: financials.neighbourhoodName,
    annualLpa: snap.annualLpa ?? null,
    isCompleted: true,
    lastStep: 9,
    stepName: ASSESSMENT_STEP_NAMES[9],
    resumeScreen: 11,
    updatedAt,
    updatedLabel: formatRelativeTime(updatedAt),
    isActiveJourney,
    stateSnapshot: { ...snap, savedPlanId: snap.savedPlanId || id, isCompleted: true },
    currentTakeHome: core.currentTakeHome,
    currentLiving: core.currentLiving,
    currentSavings: core.currentSavings,
    destTakeHome: core.projectedTakeHome,
    destLiving: core.projectedLiving,
    commitments: core.commitments,
    destSavings: core.projectedSavings,
    savingsDeltaMonthly: core.additionalMonthlySavings,
    savingsRate: core.projectedSavingsRate,
    day1Cash: core.totalUpfrontCash,
    refundableDeposit: core.refundableDeposit,
    nonRecoverableCost: core.nonRefundableCost,
    recoveryMonths: core.economicRecoveryMonths,
    commuteMin: financials.effective.commuteEstimate.durationApplicable
      ? financials.commute.effectiveMin
      : null,
    verdictTone: financials.verdictTone,
    verdictLabel: financials.verdictLabel,
    verdictModelVersion: financials.verdictModelVersion,
    hasLegacyVerdict: financials.hasLegacyVerdict,
    legacyVerdictLabel: financials.legacyVerdictLabel,
    cashReadinessStatus: financials.verdict?.cashReadiness.status ?? 'unknown',
    cashReadinessLabel: financials.verdict?.cashReadiness.label ?? 'Cash readiness unknown',
    fundingShortfall: financials.verdict?.cashReadiness.fundingShortfall ?? null,
    availableFunds: financials.verdict?.cashReadiness.availableFunds ?? null,
    bufferAssessed: financials.verdict?.cashReadiness.bufferAssessed ?? false,
    bufferShortfall: financials.verdict?.cashReadiness.bufferShortfall ?? null,
    hasAppliedScenario: financials.hasAppliedScenario,
    salarySourceShortTag: financials.salary.shortTag,
    salaryIsUserProvided: financials.salary.isUserProvided,
    salaryIsLegacyEstimate: financials.salary.isLegacyEstimate,
    projection3YrBalance:
      financials.projections.hasLegacyProjection &&
      financials.projections.legacyWealth3Yr !== null
        ? financials.projections.legacyWealth3Yr
        : financials.projections.effective.endingBalance,
    projection3YrContributions: financials.projections.hasLegacyProjection
      ? financials.appliedScenario?.cumulativeContributions3Yr ?? null
      : financials.projections.effective.cumulativeContributions,
    projection3YrGrowth: financials.projections.hasLegacyProjection
      ? financials.appliedScenario?.hypotheticalInvestmentGrowth3Yr ?? null
      : financials.projections.effective.hypotheticalInvestmentGrowth,
    projection3YrNetAfterRelocationCost: financials.projections.hasLegacyProjection
      ? financials.appliedScenario?.netBenefitAfterRelocationCost3Yr ?? null
      : financials.projections.effective.netAfterNonRefundableCost,
    projectionCurrentCity3YrBalance: financials.projections.hasLegacyProjection
      ? null
      : financials.projections.currentCity.endingBalance,
    projectionModelVersion: financials.projections.modelVersion,
    projectionAssumptions: financials.projections.assumptions,
    hasLegacyProjection: financials.projections.hasLegacyProjection,
  };
}

function inferStepFromState(s: RelocationState): number {
  if (s.lastAssessmentStep && s.lastAssessmentStep >= 1 && s.lastAssessmentStep <= 9) {
    return s.lastAssessmentStep;
  }
  if (s.isCompleted) return 9;
  if (s.appliedScenario) return 8;
  if (s.preferredNeighbourhoodId !== undefined && s.preferredNeighbourhoodId !== null) return 5;
  if (s.sal > 0 && s.wpConfirmed) return 4;
  if (s.wpConfirmed) return 3;
  if (s.originSelected && s.destinationSelected) return 2;
  return 1;
}

/**
 * Loads all real completed and incomplete assessments from localStorage without
 * fabricating fictional plans. Combines `ri_completed_reports` with the active
 * journey if started and not already duplicated.
 */
export function loadWorkspacePlans(
  activeState: RelocationState,
  storage: Pick<Storage, 'getItem'> = localStorage
): {
  plans: WorkspacePlanSummary[];
  completedPlans: WorkspacePlanSummary[];
  incompletePlans: WorkspacePlanSummary[];
  storageError: string | null;
} {
  let storageError: string | null = null;
  const rawList: any[] = [];

  try {
    const stored = storage.getItem(SAVED_PLANS_STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) {
        rawList.push(...parsed);
      }
    }
  } catch (err) {
    console.warn('Failed to read saved relocation plans:', err);
    storageError = 'Could not read saved plans from browser storage.';
  }

  const byId = new Map<string, WorkspacePlanSummary>();

  for (const item of rawList) {
    if (!item || !item.id || !item.stateSnapshot) continue;
    const snap: RelocationState = item.stateSnapshot;
    const isCompleted = Boolean(
      item.isCompleted ||
        snap.isCompleted ||
        (snap.lastAssessmentStep && snap.lastAssessmentStep >= 9) ||
        item.verdictStatus ||
        item.blueprint
    );
    const updatedAt =
      item.updatedAt ||
      item.archivedAt ||
      snap.lastUpdatedAt ||
      new Date(snap.journeyStartedAt || Date.now()).toISOString();

    if (isCompleted) {
      byId.set(
        item.id,
        deriveCompletedSummary(
          item.id,
          snap,
          updatedAt,
          Boolean(activeState.savedPlanId && activeState.savedPlanId === item.id),
          item.origin,
          item.city,
          item.title
        )
      );
    } else {
      byId.set(
        item.id,
        buildIncompleteSummary(
          item.id,
          snap,
          updatedAt,
          Boolean(activeState.savedPlanId && activeState.savedPlanId === item.id),
          item.origin,
          item.city,
          item.title,
          item.corridor
        )
      );
    }
  }

  // Include current active journey if the user has started it and it isn't already represented by id
  if (hasUserStartedAssessment(activeState)) {
    const activeId = activeState.savedPlanId || '__active_draft__';
    if (!byId.has(activeId)) {
      const updatedAt =
        activeState.lastUpdatedAt ||
        new Date(activeState.journeyStartedAt || Date.now()).toISOString();
      const isCompleted = Boolean(
        activeState.isCompleted ||
          (activeState.lastAssessmentStep && activeState.lastAssessmentStep >= 9)
      );
      if (isCompleted) {
        byId.set(
          activeId,
          deriveCompletedSummary(activeId, activeState, updatedAt, true)
        );
      } else {
        byId.set(
          activeId,
          buildIncompleteSummary(activeId, activeState, updatedAt, true)
        );
      }
    } else {
      // Always refresh active entry (completed OR incomplete) with live in-memory state
      // so edits to drafts or invalidated completed plans never show stale data/verdicts.
      const existing = byId.get(activeId)!;
      if (existing.isActiveJourney) {
        const updatedAt = activeState.lastUpdatedAt || existing.updatedAt;
        if (activeState.isCompleted) {
          byId.set(
            activeId,
            deriveCompletedSummary(
              activeId,
              activeState,
              updatedAt,
              true,
              undefined,
              undefined,
              existing.title
            )
          );
        } else {
          byId.set(
            activeId,
            buildIncompleteSummary(
              activeId,
              activeState,
              updatedAt,
              true,
              existing.origin,
              existing.city,
              existing.title,
              existing.neighbourhood
            )
          );
        }
      }
    }
  }

  const plans = Array.from(byId.values()).sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
  const completedPlans = plans.filter((p) => p.isCompleted);
  const incompletePlans = plans.filter((p) => !p.isCompleted);

  return { plans, completedPlans, incompletePlans, storageError };
}

/**
 * Duplicates a saved or in-progress plan as a completely independent record
 * with a fresh unique identifier, without modifying or silently deleting any
 * existing plan.
 */
export function duplicateWorkspacePlan(
  plan: WorkspacePlanSummary,
  storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage
): SavePlanResult {
  const nowIso = new Date().toISOString();
  const newId = `plan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const clonedState: RelocationState = {
    ...JSON.parse(JSON.stringify(plan.stateSnapshot)),
    journeyId: `journey_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    savedPlanId: newId,
    lastUpdatedAt: nowIso,
  };

  const baseTitle = plan.title || `${plan.origin} → ${plan.city}`;
  const newRecord = {
    id: newId,
    title: `${baseTitle} (Copy)`,
    archivedAt: nowIso,
    updatedAt: nowIso,
    updated: 'Just now',
    origin: plan.origin,
    city: plan.city,
    cityKey: plan.cityKey,
    workplace: plan.workplace,
    corridor: plan.neighbourhood,
    annualLpa: plan.annualLpa,
    inHandSalary: plan.destTakeHome ?? clonedState.sal ?? 0,
    monthlySurplus: plan.destSavings,
    savingsRate: plan.savingsRate,
    day1Cash: plan.day1Cash,
    sunkCost: plan.nonRecoverableCost,
    deposit: plan.refundableDeposit,
    recoveryMonths: plan.recoveryMonths,
    verdictLabel: plan.verdictLabel,
    isCompleted: plan.isCompleted,
    finalStep: plan.lastStep,
    appliedScenario: clonedState.appliedScenario ?? null,
    customOverrides: clonedState.ov ?? {},
    stateSnapshot: clonedState,
  };

  return upsertSavedPlan(newRecord, storage);
}

/**
 * Deletes a single plan record from localStorage without touching unrelated plans.
 */
export function deleteWorkspacePlan(
  planId: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage
): void {
  if (planId === '__active_draft__') return;
  const existingStr = storage.getItem(SAVED_PLANS_STORAGE_KEY);
  if (!existingStr) return;
  const existing: any[] = JSON.parse(existingStr);
  if (!Array.isArray(existing)) return;
  const next = existing.filter((p) => p && p.id !== planId);
  storage.setItem(SAVED_PLANS_STORAGE_KEY, JSON.stringify(next));
}

export interface DetailedPlanMetrics {
  summary: WorkspacePlanSummary;
  grossMonthly: number | null;
  estTaxesMonthly: number | null;
  salarySourceLabel: string;
  salaryIsUserProvided: boolean;
  salaryIsLegacyEstimate: boolean;
  rent: number;
  food: number;
  trans: number;
  util: number;
  lifestyle: number; // pers + ent
  otherRecurring: number; // net + oth
  currentSavingsRate: number | null;
  savingsRateDeltaPts: number | null;
  brokerageFee: number;
  moversPackers: number;
  setupReserve: number;
  otherUpfront: number; // refundableUtilityDeposit + travelAndTransit
  depositMonths: number;
  housingLabel: string;
  transportLabel: string;
  commuteKm: number;
  officeDaysLabel: string;
  commuteDurationApplicable: boolean;
  monthlyCommuteTrips: number;
  monthlyCommuteDistanceKm: number;
  commuteIsManualOverride: boolean;
  commuteIsLegacyEstimate: boolean;
  maxAcceptableCommute: number;
  annualRentIncreasePct: number;
  accommodationAdjustment: string;
  officeAdjustment: string;
  customOverridesLabel: string;
  advantageText: string;
  tradeOffText: string;
  isLegacyBenchmark?: boolean;
  benchmarkVersion?: string;
  inclusionsApplied?: boolean;
  depositLegalNote?: string;
  // Phase 2E projection metadata
  annualSalaryGrowthPct: number;
  annualNonRentInflationPct: number;
  annualInvestmentReturnPct: number;
  projectionDurationMonths: number;
  projectionModelVersion: string;
  hasLegacyProjection: boolean;
  projection3YrBalance: number | null;
  projection3YrContributions: number | null;
  projection3YrGrowth: number | null;
  projection3YrNetAfterRelocationCost: number | null;
  projectionCurrentCity3YrBalance: number | null;
  projectionAssumptions: ProjectionAssumptions | null;
  // Phase 2F verdict & cash readiness metadata
  verdictModelVersion: string;
  hasLegacyVerdict: boolean;
  legacyVerdictLabel: string | null;
  cashReadinessStatus: 'ready' | 'limited_buffer' | 'shortfall' | 'unknown';
  cashReadinessLabel: string;
  fundingShortfall: number | null;
  availableFunds: number | null;
  bufferAssessed: boolean;
  bufferTargetAmount: number | null;
  bufferShortfall: number | null;
}

const COMPARE_HOUSING_LABELS: Record<string, string> = {
  b1: '1 BHK Independent',
  b2: '2 BHK Independent',
  studio: 'Studio Apartment',
  pr: 'Private Room in Flat',
  sr: 'Shared Bedroom',
  s2: 'Shared 2 BHK Flat',
  pg1: 'PG Single',
  pg2: 'PG Double',
  pg3: 'PG Triple',
};

const COMPARE_TRANSPORT_LABELS: Record<string, string> = {
  pub: 'Public transit',
  two: 'Two-wheeler',
  car: 'Personal car',
  cab: 'Cab or auto',
  combo: 'Metro + auto',
};

/**
 * Recomputes full reconciled breakdown metrics strictly from a completed plan's
 * saved snapshot, custom expense overrides, and applied What-if scenario.
 */
export function deriveDetailedPlanMetrics(
  plan: WorkspacePlanSummary
): DetailedPlanMetrics {
  const snap = plan.stateSnapshot;
  const routeMap = buildRouteMapFromSnapshot(snap.resolvedRoute);
  const financials = computeRelocationFinancials(snap, null, {
    routeMap,
    fallbackOrigin: plan.origin,
  });
  const { core, expenseBreakdown, movingCosts, officeDaysLabel, annualRentIncreasePct } =
    financials.effective;
  const applied = financials.appliedScenario;

  const rent = expenseBreakdown.rent;
  const trans = expenseBreakdown.trans;
  const util = expenseBreakdown.util;
  const food = expenseBreakdown.food;
  const lifestyle = expenseBreakdown.pers + expenseBreakdown.ent;
  const otherRecurring = expenseBreakdown.net + expenseBreakdown.oth;

  const salaryBreakdown = financials.salary.estimateBreakdown;
  const destTakeHome = core.projectedTakeHome;
  const grossMonthly = salaryBreakdown ? salaryBreakdown.monthlyGrossFixed : null;
  const estTaxesMonthly = salaryBreakdown ? salaryBreakdown.monthlyTotalDeductions : null;

  const currentSavingsRate = core.currentSavingsRate;
  const savingsRateDeltaPts = core.savingsRateChangePts;

  const commuteEstimate = financials.effective.commuteEstimate;
  const isFullyRemote = commuteEstimate.isFullyRemote;
  const commuteMin = financials.commute.effectiveMin;
  const commuteKm = financials.commute.roadKm;
  const maxAcceptableCommute = snap.maxc ?? 45;

  const housingLabel = applied
    ? applied.housingLabel
    : COMPARE_HOUSING_LABELS[snap.prop] || 'Flat';
  const transportLabel = COMPARE_TRANSPORT_LABELS[snap.tr] || 'Transit';

  const overrideKeys = Object.entries(snap.ov || {})
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k]) => k);
  const customOverridesLabel =
    overrideKeys.length > 0
      ? `${overrideKeys.length} edited (${overrideKeys.join(', ')})`
      : 'None';

  const delta = core.additionalMonthlySavings;
  const advantageText =
    delta > 0
      ? `+₹${Math.abs(Math.round(delta)).toLocaleString('en-IN')}/mo estimated savings${
          isFullyRemote
            ? ' (fully remote).'
            : commuteMin <= maxAcceptableCommute
            ? ` with ~${commuteMin}-min commute.`
            : '.'
        }`
      : isFullyRemote
      ? 'Fully remote setup with ₹0 variable office commute.'
      : commuteMin <= maxAcceptableCommute
      ? `~${commuteMin}-min commute fits within your ${maxAcceptableCommute}-min limit.`
      : `Est. take-home of ₹${Math.round(destTakeHome).toLocaleString('en-IN')}/mo in ${plan.city}.`;

  const deposit = core.refundableDeposit;
  const tradeOffText =
    core.projectedSavings < 0
      ? `Monthly shortfall of ₹${Math.abs(Math.round(core.projectedSavings)).toLocaleString('en-IN')}/mo.`
      : delta < 0
      ? `₹${Math.abs(Math.round(delta)).toLocaleString('en-IN')}/mo lower savings vs. ${plan.origin}.`
      : !isFullyRemote && commuteMin > maxAcceptableCommute
      ? `~${commuteMin}-min commute exceeds your ${maxAcceptableCommute}-min limit.`
      : `₹${Math.round(core.totalUpfrontCash).toLocaleString('en-IN')} upfront (₹${Math.round(
          deposit
        ).toLocaleString('en-IN')} refundable deposit).`;

  return {
    summary: plan,
    grossMonthly,
    estTaxesMonthly,
    salarySourceLabel: financials.salary.label,
    salaryIsUserProvided: financials.salary.isUserProvided,
    salaryIsLegacyEstimate: financials.salary.isLegacyEstimate,
    rent,
    food,
    trans,
    util,
    lifestyle,
    otherRecurring,
    currentSavingsRate,
    savingsRateDeltaPts,
    brokerageFee: movingCosts.brokerageFee,
    moversPackers: movingCosts.moversPackers,
    setupReserve: movingCosts.initialSetupReserve,
    otherUpfront:
      movingCosts.refundableUtilityDeposit + movingCosts.travelAndTransit,
    depositMonths: movingCosts.depositMonths,
    housingLabel,
    transportLabel,
    commuteKm,
    officeDaysLabel,
    commuteDurationApplicable: commuteEstimate.durationApplicable,
    monthlyCommuteTrips: commuteEstimate.monthlyCommuteTrips,
    monthlyCommuteDistanceKm: commuteEstimate.monthlyCommuteDistanceKm,
    commuteIsManualOverride: commuteEstimate.isManualOverride,
    commuteIsLegacyEstimate: commuteEstimate.isLegacyEstimate,
    maxAcceptableCommute,
    annualRentIncreasePct,
    accommodationAdjustment: applied
      ? applied.housingMode === 'alternative'
        ? applied.housingLabel
        : 'Original housing'
      : 'None (baseline)',
    officeAdjustment: applied ? officeDaysLabel : 'None (baseline)',
    customOverridesLabel,
    advantageText,
    tradeOffText,
    isLegacyBenchmark: financials.assumptions.isLegacyBenchmark,
    benchmarkVersion: financials.assumptions.benchmarkVersion,
    inclusionsApplied: financials.assumptions.inclusionsApplied,
    depositLegalNote: financials.assumptions.depositLegalNote,
    annualSalaryGrowthPct: financials.projections.assumptions.annualSalaryGrowthPct,
    annualNonRentInflationPct: financials.projections.assumptions.annualNonRentInflationPct,
    annualInvestmentReturnPct: financials.projections.assumptions.annualInvestmentReturnPct,
    projectionDurationMonths: financials.projections.assumptions.durationMonths,
    projectionModelVersion: financials.projections.modelVersion,
    hasLegacyProjection: financials.projections.hasLegacyProjection,
    projection3YrBalance:
      financials.projections.hasLegacyProjection &&
      financials.projections.legacyWealth3Yr !== null
        ? financials.projections.legacyWealth3Yr
        : financials.projections.effective.endingBalance,
    projection3YrContributions: financials.projections.hasLegacyProjection
      ? financials.appliedScenario?.cumulativeContributions3Yr ?? null
      : financials.projections.effective.cumulativeContributions,
    projection3YrGrowth: financials.projections.hasLegacyProjection
      ? financials.appliedScenario?.hypotheticalInvestmentGrowth3Yr ?? null
      : financials.projections.effective.hypotheticalInvestmentGrowth,
    projection3YrNetAfterRelocationCost: financials.projections.hasLegacyProjection
      ? financials.appliedScenario?.netBenefitAfterRelocationCost3Yr ?? null
      : financials.projections.effective.netAfterNonRefundableCost,
    projectionCurrentCity3YrBalance: financials.projections.hasLegacyProjection
      ? null
      : financials.projections.currentCity.endingBalance,
    projectionAssumptions: financials.projections.assumptions,
    verdictModelVersion: financials.verdictModelVersion,
    hasLegacyVerdict: financials.hasLegacyVerdict,
    legacyVerdictLabel: financials.legacyVerdictLabel,
    cashReadinessStatus: financials.verdict?.cashReadiness.status ?? 'unknown',
    cashReadinessLabel: financials.verdict?.cashReadiness.label ?? 'Cash readiness unknown',
    fundingShortfall: financials.verdict?.cashReadiness.fundingShortfall ?? null,
    availableFunds: financials.verdict?.cashReadiness.availableFunds ?? null,
    bufferAssessed: financials.verdict?.cashReadiness.bufferAssessed ?? false,
    bufferTargetAmount: financials.verdict?.cashReadiness.bufferTargetAmount ?? null,
    bufferShortfall: financials.verdict?.cashReadiness.bufferShortfall ?? null,
  };
}
