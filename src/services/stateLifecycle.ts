import { ExpenseCategory, RelocationState, WorkplaceHub } from '../types';
import {
  areSalaryAssumptionsEqual,
  resolveAuthoritativeSalary,
} from './salaryCalculator';
import { areCommuteAssumptionsEqual } from './commuteCalculator';
import { areAccommodationInclusionsEqual } from './expenseCalculator';
import { areEmergencyBufferPreferencesEqual } from './verdictCalculator';

export const NAV_STORAGE_KEY = 'ri_nav_state';
export const COMPARE_SELECTION_STORAGE_KEY = 'ri_compare_selection';

export interface PersistedNavigationState {
  activeScreen: number; // 1..13
  activeJourneyId: string | null;
  activePlanId: string | null;
  comparePlanIds: string[];
  updatedAt: string;
}

const MIN_SCREEN = 1;
const MAX_SCREEN = 13;

function areWorkplacesEqual(
  a: WorkplaceHub | null | undefined,
  b: WorkplaceHub | null | undefined
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    Math.abs(a.lat - b.lat) <= 0.00001 &&
    Math.abs(a.lng - b.lng) <= 0.00001
  );
}

function getPrimaryNeighbourhoodId(s: {
  preferredNeighbourhoodId?: number | null;
  sel?: number[];
}): number | null {
  if (s.preferredNeighbourhoodId !== undefined && s.preferredNeighbourhoodId !== null) {
    return s.preferredNeighbourhoodId;
  }
  if (Array.isArray(s.sel) && s.sel.length > 0 && typeof s.sel[0] === 'number') {
    return s.sel[0];
  }
  return null;
}

function normalizeOverrideValue(v: number | undefined): number | undefined {
  return v === undefined || v === null || Number.isNaN(v) ? undefined : v;
}

function haveOverridesChanged(
  prevOv: Partial<Record<ExpenseCategory, number>> | undefined,
  nextOv: Partial<Record<ExpenseCategory, number>> | undefined
): boolean {
  const a = prevOv || {};
  const b = nextOv || {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<ExpenseCategory>;
  for (const key of keys) {
    if (normalizeOverrideValue(a[key]) !== normalizeOverrideValue(b[key])) {
      return true;
    }
  }
  return false;
}

function deleteOverrideKeys(
  ov: Partial<Record<ExpenseCategory, number>>,
  keys: ExpenseCategory[]
): Partial<Record<ExpenseCategory, number>> {
  const next = { ...ov };
  for (const k of keys) {
    delete next[k];
  }
  return next;
}

/**
 * Pure, centralized state transition function that enforces upstream/downstream
 * invalidation dependencies across the entire 9-step assessment.
 *
 * Only invalidates when an actual value changes — never on mounts or navigation.
 */
export function applyStateUpdateWithInvalidation(
  prev: RelocationState,
  updates: Partial<RelocationState>,
  nowIso: string = new Date().toISOString()
): RelocationState {
  const next: RelocationState = {
    ...prev,
    ...updates,
    lastUpdatedAt: updates.lastUpdatedAt ?? nowIso,
  };

  const callerExplicitlySetApplied = Object.prototype.hasOwnProperty.call(
    updates,
    'appliedScenario'
  );
  const callerExplicitlySetCompleted = Object.prototype.hasOwnProperty.call(
    updates,
    'isCompleted'
  );

  // Track reasons why an applied What-if scenario should be invalidated
  const invalidationReasons: string[] = [];
  let shouldResetCompletion = false;
  let nextOv: Partial<Record<ExpenseCategory, number>> = {
    ...(updates.ov !== undefined ? updates.ov : prev.ov || {}),
  };

  // 1. Destination city changed
  const cityChanged = updates.city !== undefined && updates.city !== prev.city;
  if (cityChanged) {
    // Clear incompatible workplace selection unless caller supplied a fresh confirmed one
    if (!Object.prototype.hasOwnProperty.call(updates, 'wp')) {
      next.wp = null;
    }
    if (!Object.prototype.hasOwnProperty.call(updates, 'wpConfirmed')) {
      next.wpConfirmed = false;
    }
    // Clear neighbourhood selections
    next.sel = [];
    next.preferredNeighbourhoodId = null;
    next.shortlistedIds = [];
    next.lastDiscoveryStep = undefined;
    next.resolvedRoute = null;
    // Clear all city-specific overrides
    nextOv = {};
    next.depositMonthsOverride = undefined;
    next.brokerageOverride = undefined;
    next.utilityDepositOverride = undefined;
    next.moversOverride = undefined;
    next.travelTransitOverride = undefined;
    next.setupOverride = undefined;

    invalidationReasons.push('destination city changed');
    shouldResetCompletion = true;
  }

  // 2. Origin city changed (including clearing to '')
  const prevFrom = (prev.from || '').trim();
  const nextFrom =
    updates.from !== undefined ? (updates.from || '').trim() : prevFrom;
  const originChanged = updates.from !== undefined && nextFrom !== prevFrom;
  if (originChanged) {
    next.moversOverride = undefined;
    next.travelTransitOverride = undefined;
    invalidationReasons.push('origin city changed');
    shouldResetCompletion = true;
  }

  // 3. Workplace location coordinates changed
  const wpProvided = Object.prototype.hasOwnProperty.call(updates, 'wp');
  const wpMoved =
    !cityChanged &&
    wpProvided &&
    !areWorkplacesEqual(prev.wp, updates.wp);
  if (wpMoved) {
    // Clear neighbourhood selections when workplace moves to a different spot
    next.sel = [];
    next.preferredNeighbourhoodId = null;
    next.shortlistedIds = [];
    next.lastDiscoveryStep = undefined;
    next.resolvedRoute = null;
    // Clear neighbourhood/commute-dependent overrides, preserve unrelated lifestyle overrides
    nextOv = deleteOverrideKeys(nextOv, ['rent', 'trans']);
    invalidationReasons.push('workplace location changed');
    shouldResetCompletion = true;
  }

  // 4. Salary, input mode, compensation assumptions, commitments, or current-city baseline changed
  const salaryModeChanged =
    updates.salaryInputMode !== undefined &&
    updates.salaryInputMode !== prev.salaryInputMode;
  const manualTakeHomeChanged =
    updates.manualMonthlyTakeHome !== undefined &&
    updates.manualMonthlyTakeHome !== prev.manualMonthlyTakeHome;
  const assumptionsChanged =
    updates.salaryAssumptions !== undefined &&
    !areSalaryAssumptionsEqual(prev.salaryAssumptions, updates.salaryAssumptions);
  const modelVersionChanged =
    updates.salaryModelVersion !== undefined &&
    updates.salaryModelVersion !== prev.salaryModelVersion;

  const salaryOrCommitmentsChanged =
    (updates.annualLpa !== undefined && updates.annualLpa !== prev.annualLpa) ||
    (updates.sal !== undefined && updates.sal !== prev.sal) ||
    salaryModeChanged ||
    manualTakeHomeChanged ||
    assumptionsChanged ||
    modelVersionChanged ||
    (updates.com !== undefined && updates.com !== prev.com) ||
    (updates.currentSal !== undefined && updates.currentSal !== prev.currentSal) ||
    (updates.currentExpenses !== undefined &&
      updates.currentExpenses !== prev.currentExpenses) ||
    (updates.tgt !== undefined && updates.tgt !== prev.tgt) ||
    (updates.tm !== undefined && updates.tm !== prev.tm);
  if (salaryOrCommitmentsChanged) {
    invalidationReasons.push('salary or financial details changed');
    shouldResetCompletion = true;
  }

  // 5. Lifestyle & housing preferences changed
  const housingChanged =
    (updates.prop !== undefined && updates.prop !== prev.prop) ||
    (updates.acc !== undefined && updates.acc !== prev.acc);
  const foodChanged = updates.food !== undefined && updates.food !== prev.food;
  const transportChanged = updates.tr !== undefined && updates.tr !== prev.tr;
  const officeDaysChanged =
    updates.officeDaysPerWeek !== undefined &&
    updates.officeDaysPerWeek !== prev.officeDaysPerWeek;
  const commuteAssumptionsChanged =
    updates.commuteAssumptions !== undefined &&
    !areCommuteAssumptionsEqual(prev.commuteAssumptions, updates.commuteAssumptions);
  const commuteModelChanged =
    updates.commuteModelVersion !== undefined &&
    updates.commuteModelVersion !== prev.commuteModelVersion;
  const lifeChanged = updates.life !== undefined && updates.life !== prev.life;
  const maxCommuteChanged =
    updates.maxc !== undefined && updates.maxc !== prev.maxc;
  const inclusionsChanged =
    Object.prototype.hasOwnProperty.call(updates, 'accommodationInclusions') &&
    !areAccommodationInclusionsEqual(
      prev.accommodationInclusions,
      updates.accommodationInclusions
    );
  const benchmarkVersionChanged =
    updates.benchmarkVersion !== undefined &&
    updates.benchmarkVersion !== prev.benchmarkVersion;

  if (housingChanged) {
    nextOv = deleteOverrideKeys(nextOv, ['rent']);
    next.setupOverride = undefined;
    invalidationReasons.push('housing preference changed');
    shouldResetCompletion = true;
  }
  if (inclusionsChanged) {
    invalidationReasons.push('accommodation inclusions changed');
    shouldResetCompletion = true;
  }
  if (benchmarkVersionChanged) {
    invalidationReasons.push('living expense assumptions were updated');
    shouldResetCompletion = true;
  }
  if (foodChanged) {
    nextOv = deleteOverrideKeys(nextOv, ['food']);
    invalidationReasons.push('food preference changed');
    shouldResetCompletion = true;
  }
  if (transportChanged) {
    nextOv = deleteOverrideKeys(nextOv, ['trans']);
    invalidationReasons.push('transport preference changed');
    shouldResetCompletion = true;
  }
  if (officeDaysChanged || commuteAssumptionsChanged || commuteModelChanged) {
    // Do NOT silently delete manual `trans` override — surface conflict in UI instead
    invalidationReasons.push('office attendance or commute assumptions changed');
    shouldResetCompletion = true;
  }
  if (lifeChanged) {
    nextOv = deleteOverrideKeys(nextOv, ['pers', 'ent', 'oth']);
    invalidationReasons.push('lifestyle preference changed');
    shouldResetCompletion = true;
  }
  if (maxCommuteChanged) {
    invalidationReasons.push('commute limit changed');
    shouldResetCompletion = true;
  }

  // 6. Selected / preferred neighbourhood changed (not mere shortlist edits)
  const touchesNeighbourhood =
    Object.prototype.hasOwnProperty.call(updates, 'preferredNeighbourhoodId') ||
    Object.prototype.hasOwnProperty.call(updates, 'sel');
  if (!cityChanged && !wpMoved && touchesNeighbourhood) {
    const prevPrimary = getPrimaryNeighbourhoodId(prev);
    const nextPrimary = getPrimaryNeighbourhoodId({
      preferredNeighbourhoodId:
        Object.prototype.hasOwnProperty.call(updates, 'preferredNeighbourhoodId')
          ? updates.preferredNeighbourhoodId
          : prev.preferredNeighbourhoodId,
      sel: Object.prototype.hasOwnProperty.call(updates, 'sel')
        ? updates.sel
        : prev.sel,
    });
    if (prevPrimary !== null && nextPrimary !== prevPrimary) {
      nextOv = deleteOverrideKeys(nextOv, ['rent', 'trans']);
      next.resolvedRoute = null;
      invalidationReasons.push('selected neighbourhood changed');
      shouldResetCompletion = true;
    }
  }

  // 7. Monthly expense overrides changed directly
  if (
    !cityChanged &&
    updates.ov !== undefined &&
    haveOverridesChanged(prev.ov, updates.ov)
  ) {
    invalidationReasons.push('monthly expense estimates were updated');
    shouldResetCompletion = true;
  }

  // 8. Upfront relocation overrides & projection assumptions changed directly
  // Note: availableSavings & emergencyBufferPreference update Cash Readiness independently
  // without invalidating unrelated What-if scenarios (Phase 2F).
  const upfrontOverrideKeys: Array<keyof RelocationState> = [
    'depositMonthsOverride',
    'brokerageOverride',
    'moversOverride',
    'setupOverride',
    'utilityDepositOverride',
    'travelTransitOverride',
    'investmentReturnRate',
    'annualRentIncreasePct',
    'annualSalaryGrowthPct',
    'annualNonRentInflationPct',
    'projectionModelVersion',
  ];
  const upfrontChanged =
    !cityChanged &&
    upfrontOverrideKeys.some(
      (key) =>
        Object.prototype.hasOwnProperty.call(updates, key) &&
        updates[key] !== prev[key]
    );
  if (upfrontChanged) {
    const onlyProjectionChanged =
      !upfrontOverrideKeys
        .slice(0, 6)
        .some(
          (key) =>
            Object.prototype.hasOwnProperty.call(updates, key) &&
            updates[key] !== prev[key]
        );
    invalidationReasons.push(
      onlyProjectionChanged
        ? 'projection assumptions were updated'
        : 'upfront relocation costs were updated'
    );
    shouldResetCompletion = true;
  }

  // Track non-scenario-invalidating cash readiness edits cleanly
  const bufferPrefChanged =
    Object.prototype.hasOwnProperty.call(updates, 'emergencyBufferPreference') &&
    !areEmergencyBufferPreferencesEqual(
      prev.emergencyBufferPreference,
      updates.emergencyBufferPreference
    );
  const fundsChanged =
    Object.prototype.hasOwnProperty.call(updates, 'availableSavings') &&
    updates.availableSavings !== prev.availableSavings;
  if (bufferPrefChanged || fundsChanged) {
    // Cash readiness recomputes live without clearing appliedScenario
    next.lastUpdatedAt = nowIso;
  }

  next.ov = nextOv;

  // Apply scenario invalidation or explicit scenario updates
  if (callerExplicitlySetApplied) {
    next.appliedScenario = updates.appliedScenario;
    next.scenarioInvalidatedNotice = null;
  } else if (invalidationReasons.length > 0 && prev.appliedScenario) {
    next.appliedScenario = null;
    next.scenarioInvalidatedNotice = {
      invalidatedAt: nowIso,
      reason: `Your previous What-if scenario was cleared because your ${invalidationReasons[0]}. Review Step 08 to apply a new scenario if needed.`,
    };
  }

  // Invalidate completion status when financial/assessment inputs actually changed
  if (shouldResetCompletion && !callerExplicitlySetCompleted && prev.isCompleted) {
    next.isCompleted = false;
  }

  return next;
}

export function readPersistedNavigation(
  storage: Pick<Storage, 'getItem'> = localStorage
): PersistedNavigationState | null {
  try {
    const raw = storage.getItem(NAV_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.activeScreen !== 'number') return null;
    const screen = Math.round(parsed.activeScreen);
    if (screen < MIN_SCREEN || screen > MAX_SCREEN) return null;
    return {
      activeScreen: screen,
      activeJourneyId:
        typeof parsed.activeJourneyId === 'string' ? parsed.activeJourneyId : null,
      activePlanId:
        typeof parsed.activePlanId === 'string' ? parsed.activePlanId : null,
      comparePlanIds: Array.isArray(parsed.comparePlanIds)
        ? parsed.comparePlanIds.filter((x: unknown): x is string => typeof x === 'string').slice(0, 3)
        : [],
      updatedAt:
        typeof parsed.updatedAt === 'string'
          ? parsed.updatedAt
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function writePersistedNavigation(
  nav: PersistedNavigationState,
  storage: Pick<Storage, 'setItem'> = localStorage
): boolean {
  try {
    storage.setItem(NAV_STORAGE_KEY, JSON.stringify(nav));
    return true;
  } catch {
    return false;
  }
}

export function readCompareSelection(
  storage: Pick<Storage, 'getItem'> = localStorage
): string[] {
  try {
    const raw = storage.getItem(COMPARE_SELECTION_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 3)
      : [];
  } catch {
    return [];
  }
}

export function sanitizeCompareSelection(
  ids: string[],
  validCompletedPlanIds: Iterable<string>
): string[] {
  const validSet = new Set(validCompletedPlanIds);
  return Array.from(new Set(ids)).filter((id) => validSet.has(id)).slice(0, 3);
}

/**
 * Checks whether persisted navigation points to the same active assessment
 * journey so reloading never opens an unrelated assessment step.
 */
function doesNavigationMatchJourney(
  nav: PersistedNavigationState,
  state: RelocationState
): boolean {
  if (nav.activeJourneyId) {
    return Boolean(state.journeyId && nav.activeJourneyId === state.journeyId);
  }
  // Legacy journeys without journeyId fall back to savedPlanId matching
  const navPlan = nav.activePlanId ?? null;
  const statePlan = state.savedPlanId ?? null;
  return navPlan === statePlan;
}

/**
 * Validates restored screen prerequisites and redirects to the nearest valid
 * screen when necessary. First-time visitors (no persisted nav) land on 1.
 */
export function resolveRestoredScreen(
  nav: PersistedNavigationState | null,
  activeState: RelocationState,
  hasAnyWorkspacePlans: boolean
): number {
  if (!nav) return 1;

  const target = nav.activeScreen;
  if (!Number.isFinite(target) || target < MIN_SCREEN || target > MAX_SCREEN) {
    return 1;
  }

  // Landing & workspace views are always accessible
  if (target === 1 || target === 2 || target === 12 || target === 13) {
    return target;
  }

  // Assessment steps (3..11) must belong to the active journey
  if (!doesNavigationMatchJourney(nav, activeState)) {
    return hasAnyWorkspacePlans ? 2 : 1;
  }

  const hasCities = Boolean(
    activeState.originSelected &&
      activeState.destinationSelected &&
      activeState.from?.trim()
  );
  const hasWorkplace = Boolean(activeState.wp);
  const hasSalary =
    resolveAuthoritativeSalary(activeState).authoritativeMonthlyTakeHome > 0;

  if (target === 3) return 3;
  if (!hasCities) return 3;

  if (target === 4) return 4;
  if (!hasWorkplace) return 4;

  if (target === 5) return 5;
  if (!hasSalary) return 5;

  return target;
}
