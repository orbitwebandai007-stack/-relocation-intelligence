import test from 'node:test';
import assert from 'node:assert/strict';

import {
  lpaToMonthlyInHand,
  getEffectiveTakeHomeRatio,
} from '../src/services/salaryCalculator.ts';
import {
  applyStateUpdateWithInvalidation,
  readPersistedNavigation,
  resolveRestoredScreen,
  sanitizeCompareSelection,
  writePersistedNavigation,
} from '../src/services/stateLifecycle.ts';
import {
  MAX_SAVED_PLANS,
  SAVED_PLANS_STORAGE_KEY,
  deleteWorkspacePlan,
  duplicateWorkspacePlan,
  loadWorkspacePlans,
  upsertSavedPlan,
} from '../src/services/workspaceStorage.ts';
import {
  CITIES,
  calculateNeighbourhoods,
  createFreshJourney,
  estimateExpenses,
  getChosenNeighbourhood,
} from '../src/data/relocationData.ts';
import { AppliedScenario, RelocationState } from '../src/types.ts';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    snapshot: () => Object.fromEntries(map.entries()),
  };
}

function makeSampleAppliedScenario(): AppliedScenario {
  return {
    officeDays: 2,
    baselineOfficeDays: 3,
    housingMode: 'alternative',
    housingLabel: 'Shared 2 BHK Flat',
    annualRentIncreasePct: 5,
    investmentReturnRate: 9,
    adjustedRent: 18000,
    adjustedCommute: 1500,
    adjustedUtilities: 2200,
    adjustedMonthlyExpenses: 40000,
    adjustedMonthlySavings: 75000,
    adjustedSavingsRate: 65,
    adjustedDay1Cash: 120000,
    adjustedNonRecoverableCost: 40000,
    adjustedDeposit: 80000,
    wealth1Yr: 900000,
    wealth3Yr: 3000000,
    monthlyDelta: 12000,
    appliedAt: '2026-12-27T00:00:00.000Z',
  };
}

function makeCompletedJourney(): RelocationState {
  const wp = {
    name: CITIES.blr.hubs[0][0],
    lat: CITIES.blr.hubs[0][1],
    lng: CITIES.blr.hubs[0][2],
  };
  return createFreshJourney({
    from: 'Lucknow',
    originSelected: true,
    city: 'blr',
    destinationSelected: true,
    wp,
    wpConfirmed: true,
    annualLpa: 24,
    sal: 154000,
    currentSal: 90000,
    currentExpenses: 45000,
    com: 5000,
    prop: 'b1',
    acc: 'alone',
    food: 'mix',
    tr: 'combo',
    life: 'mod',
    sel: [0, 1],
    shortlistedIds: [0, 1],
    preferredNeighbourhoodId: 0,
    ov: { rent: 24000, trans: 2600, food: 9000 },
    depositMonthsOverride: 6,
    brokerageOverride: 1,
    moversOverride: 25000,
    setupOverride: 18000,
    utilityDepositOverride: 5000,
    travelTransitOverride: 8000,
    appliedScenario: makeSampleAppliedScenario(),
    lastAssessmentStep: 9,
    isCompleted: true,
    savedPlanId: 'plan_alpha',
  });
}

test('salaryCalculator uses FY 2026-27 marginal tax model (migrated from legacy multiplier in Phase 2B)', () => {
  assert.equal(lpaToMonthlyInHand(0), 0);
  assert.equal(getEffectiveTakeHomeRatio(0), 0);
  assert.equal(lpaToMonthlyInHand(-5), 0);
  assert.equal(getEffectiveTakeHomeRatio(-5), 0);

  const lpaSamples = [3, 7, 12, 15, 18, 25, 40, 50];
  let prevMonthly = 0;
  for (const lpa of lpaSamples) {
    const monthly = lpaToMonthlyInHand(lpa);
    const ratio = getEffectiveTakeHomeRatio(lpa);
    assert.ok(monthly > prevMonthly, `monthly take-home must increase at ${lpa} LPA`);
    assert.ok(ratio > 0 && ratio <= 100, `take-home ratio out of bounds at ${lpa} LPA`);
    prevMonthly = monthly;
  }
});

test('changing salary invalidates applied scenario and completion status', () => {
  const prev = makeCompletedJourney();
  const next = applyStateUpdateWithInvalidation(prev, {
    annualLpa: 28,
    sal: lpaToMonthlyInHand(28),
  });

  assert.equal(next.appliedScenario, null);
  assert.ok(next.scenarioInvalidatedNotice?.reason.includes('salary'));
  assert.equal(next.isCompleted, false);
  // Unrelated selections & overrides remain preserved
  assert.equal(next.from, 'Lucknow');
  assert.equal(next.city, 'blr');
  assert.deepEqual(next.ov, prev.ov);
  assert.equal(next.preferredNeighbourhoodId, 0);
});

test('changing neighbourhood clears rent/trans overrides but keeps unrelated overrides', () => {
  const prev = makeCompletedJourney();
  const next = applyStateUpdateWithInvalidation(prev, {
    preferredNeighbourhoodId: 2,
    sel: [2, 1],
  });

  assert.equal(next.ov.rent, undefined);
  assert.equal(next.ov.trans, undefined);
  assert.equal(next.ov.food, 9000);
  assert.equal(next.appliedScenario, null);
  assert.ok(next.scenarioInvalidatedNotice);
  assert.equal(next.isCompleted, false);
});

test('changing destination clears workplace, neighbourhood, and city-specific overrides', () => {
  const prev = makeCompletedJourney();
  const next = applyStateUpdateWithInvalidation(prev, {
    city: 'pun',
    destinationSelected: true,
  });

  assert.equal(next.city, 'pun');
  assert.equal(next.wp, null);
  assert.equal(next.wpConfirmed, false);
  assert.deepEqual(next.sel, []);
  assert.equal(next.preferredNeighbourhoodId, null);
  assert.deepEqual(next.shortlistedIds, []);
  assert.deepEqual(next.ov, {});
  assert.equal(next.depositMonthsOverride, undefined);
  assert.equal(next.brokerageOverride, undefined);
  assert.equal(next.utilityDepositOverride, undefined);
  assert.equal(next.moversOverride, undefined);
  assert.equal(next.travelTransitOverride, undefined);
  assert.equal(next.setupOverride, undefined);
  assert.equal(next.appliedScenario, null);
  assert.equal(next.isCompleted, false);
  // Preserves unrelated user-entered info
  assert.equal(next.from, 'Lucknow');
  assert.equal(next.annualLpa, 24);
  assert.equal(next.sal, 154000);
  assert.equal(next.prop, 'b1');
});

test('clearing origin resets both originSelected and from and clears distance overrides', () => {
  const prev = makeCompletedJourney();
  const next = applyStateUpdateWithInvalidation(prev, {
    originSelected: false,
    from: '',
  });

  assert.equal(next.originSelected, false);
  assert.equal(next.from, '');
  assert.equal(next.moversOverride, undefined);
  assert.equal(next.travelTransitOverride, undefined);
  assert.equal(next.appliedScenario, null);
  assert.equal(next.isCompleted, false);
  // Preserves destination & non-distance overrides
  assert.equal(next.city, 'blr');
  assert.equal(next.ov.rent, 24000);
});

test('navigating or writing unchanged values preserves valid scenario and calculations', () => {
  const prev = makeCompletedJourney();

  const afterNav = applyStateUpdateWithInvalidation(prev, {
    lastAssessmentStep: 5,
    st: 4,
  });
  assert.deepEqual(afterNav.appliedScenario, prev.appliedScenario);
  assert.equal(afterNav.isCompleted, true);
  assert.deepEqual(afterNav.ov, prev.ov);

  const afterNoOp = applyStateUpdateWithInvalidation(prev, {
    sal: prev.sal,
    wp: { ...prev.wp! },
    ov: { ...prev.ov },
    shortlistedIds: [0, 1, 2], // shortlist changed, primary stayed 0
  });
  assert.deepEqual(afterNoOp.appliedScenario, prev.appliedScenario);
  assert.equal(afterNoOp.isCompleted, true);
  assert.equal(afterNoOp.ov.rent, 24000);
});

test('editing a monthly expense override updates downstream financials and clears stale scenario', () => {
  const prev = makeCompletedJourney();
  const scored = calculateNeighbourhoods(prev.city, prev.wp, prev, new Map());
  const chosen = getChosenNeighbourhood(prev, scored);
  const beforeEst = estimateExpenses(prev.city, chosen.a, prev.wp!, true, prev);

  const updated = applyStateUpdateWithInvalidation(prev, {
    ov: { ...prev.ov, rent: 32000 },
  });
  const afterEst = estimateExpenses(updated.city, chosen.a, updated.wp!, true, updated);

  assert.equal(updated.appliedScenario, null);
  assert.equal(afterEst.e.rent, 32000);
  assert.equal(afterEst.tot - beforeEst.tot, 8000);
  assert.equal(afterEst.sav, beforeEst.sav - 8000);
  assert.ok(updated.scenarioInvalidatedNotice?.reason.includes('expense'));
});

test('navigation persistence restores valid screens, guards mismatches, and keeps first-time users on landing', () => {
  const storage = createMemoryStorage();
  // First-time visitor -> Landing
  assert.equal(readPersistedNavigation(storage), null);
  assert.equal(resolveRestoredScreen(null, createFreshJourney(), false), 1);

  const active = makeCompletedJourney();
  writePersistedNavigation(
    {
      activeScreen: 9,
      activeJourneyId: active.journeyId!,
      activePlanId: active.savedPlanId!,
      comparePlanIds: ['plan_a', 'plan_b'],
      updatedAt: '2026-12-27T00:00:00.000Z',
    },
    storage
  );
  const restoredNav = readPersistedNavigation(storage);
  assert.equal(resolveRestoredScreen(restoredNav, active, true), 9);

  // Workspace screens always restore cleanly
  for (const scr of [2, 12, 13]) {
    writePersistedNavigation(
      {
        activeScreen: scr,
        activeJourneyId: active.journeyId!,
        activePlanId: active.savedPlanId!,
        comparePlanIds: ['p1', 'p2'],
        updatedAt: '2026-12-27T00:00:00.000Z',
      },
      storage
    );
    assert.equal(resolveRestoredScreen(readPersistedNavigation(storage), active, true), scr);
  }

  // Prerequisite redirect when cities missing
  const emptyJourney = createFreshJourney();
  writePersistedNavigation(
    {
      activeScreen: 10,
      activeJourneyId: emptyJourney.journeyId!,
      activePlanId: null,
      comparePlanIds: [],
      updatedAt: '2026-12-27T00:00:00.000Z',
    },
    storage
  );
  assert.equal(resolveRestoredScreen(readPersistedNavigation(storage), emptyJourney, false), 3);

  // Mismatched journey never opens an unrelated assessment step
  writePersistedNavigation(
    {
      activeScreen: 9,
      activeJourneyId: 'journey_other',
      activePlanId: 'plan_other',
      comparePlanIds: [],
      updatedAt: '2026-12-27T00:00:00.000Z',
    },
    storage
  );
  assert.equal(resolveRestoredScreen(readPersistedNavigation(storage), active, true), 2);
  assert.equal(resolveRestoredScreen(readPersistedNavigation(storage), active, false), 1);

  // Compare selection sanitization drops deleted IDs
  assert.deepEqual(
    sanitizeCompareSelection(['p1', 'deleted', 'p2', 'p3', 'p4'], ['p1', 'p2', 'p3']),
    ['p1', 'p2', 'p3']
  );
});

test('incomplete active drafts stay synchronized when sharing an existing savedPlanId', () => {
  const savedDraft = createFreshJourney({
    savedPlanId: 'draft_1',
    from: 'Lucknow',
    originSelected: true,
    city: 'blr',
    destinationSelected: true,
    annualLpa: 18,
    lastAssessmentStep: 2,
    isCompleted: false,
    lastUpdatedAt: '2026-12-26T10:00:00.000Z',
  });

  const storage = createMemoryStorage({
    [SAVED_PLANS_STORAGE_KEY]: JSON.stringify([
      {
        id: 'draft_1',
        origin: 'Lucknow',
        city: 'Bengaluru',
        cityKey: 'blr',
        annualLpa: 18,
        isCompleted: false,
        finalStep: 2,
        updatedAt: '2026-12-26T10:00:00.000Z',
        stateSnapshot: savedDraft,
      },
    ]),
  });

  const liveEditedDraft: RelocationState = {
    ...savedDraft,
    city: 'pun',
    annualLpa: 26,
    lastAssessmentStep: 5,
    lastUpdatedAt: '2026-12-27T01:00:00.000Z',
  };

  const { plans, incompletePlans, completedPlans } = loadWorkspacePlans(
    liveEditedDraft,
    storage
  );

  assert.equal(plans.length, 1);
  assert.equal(completedPlans.length, 0);
  assert.equal(incompletePlans.length, 1);
  assert.equal(incompletePlans[0].cityKey, 'pun');
  assert.equal(incompletePlans[0].annualLpa, 26);
  assert.equal(incompletePlans[0].lastStep, 5);
  assert.equal(incompletePlans[0].updatedAt, '2026-12-27T01:00:00.000Z');
  assert.equal(incompletePlans[0].isCompleted, false);
});

test('editing an active completed plan removes stale verdict in workspace summaries', () => {
  const completed = makeCompletedJourney();
  const storage = createMemoryStorage({
    [SAVED_PLANS_STORAGE_KEY]: JSON.stringify([
      {
        id: completed.savedPlanId,
        origin: completed.from,
        city: 'Bengaluru',
        cityKey: 'blr',
        isCompleted: true,
        updatedAt: completed.lastUpdatedAt,
        stateSnapshot: completed,
      },
    ]),
  });

  const edited = applyStateUpdateWithInvalidation(completed, {
    annualLpa: 30,
    sal: lpaToMonthlyInHand(30),
  });

  const ws = loadWorkspacePlans(edited, storage);
  assert.equal(ws.plans.length, 1);
  assert.equal(ws.completedPlans.length, 0);
  assert.equal(ws.incompletePlans.length, 1);
  assert.equal(ws.incompletePlans[0].verdictLabel, null);
  assert.equal(ws.incompletePlans[0].annualLpa, 30);
});

test('createFreshJourney produces unique metadata and preserves existing saved plans', () => {
  const a = createFreshJourney();
  const b = createFreshJourney();

  assert.ok(a.journeyId && b.journeyId);
  assert.notEqual(a.journeyId, b.journeyId);
  assert.equal(a.savedPlanId, null);
  assert.equal(a.lastAssessmentStep, 1);
  assert.equal(a.isCompleted, false);
  assert.equal(a.appliedScenario, null);
  assert.equal(a.scenarioInvalidatedNotice, null);
  assert.equal(a.from, '');
  assert.ok(a.lastUpdatedAt);
});

test('legacy saved assessments without journeyId remain readable', () => {
  const legacySnap = {
    ...makeCompletedJourney(),
    journeyId: undefined,
    scenarioInvalidatedNotice: undefined,
  };
  const storage = createMemoryStorage({
    [SAVED_PLANS_STORAGE_KEY]: JSON.stringify([
      {
        id: 'legacy_plan_1',
        origin: 'Jaipur',
        city: 'Hyderabad',
        cityKey: 'hyd',
        isCompleted: true,
        archivedAt: '2026-10-01T00:00:00.000Z',
        stateSnapshot: { ...legacySnap, city: 'hyd', from: 'Jaipur', savedPlanId: 'legacy_plan_1' },
      },
    ]),
  });

  const ws = loadWorkspacePlans(createFreshJourney(), storage);
  assert.equal(ws.storageError, null);
  assert.equal(ws.completedPlans.length, 1);
  assert.equal(ws.completedPlans[0].id, 'legacy_plan_1');
  assert.equal(ws.completedPlans[0].origin, 'Jaipur');
});

test('saving and duplicating never silently delete existing plans and report storage errors honestly', () => {
  const storage = createMemoryStorage();
  const seed = Array.from({ length: MAX_SAVED_PLANS }, (_, idx) => ({
    id: `plan_${idx}`,
    origin: 'Lucknow',
    city: 'Bengaluru',
    cityKey: 'blr',
    isCompleted: true,
    updatedAt: '2026-12-27T00:00:00.000Z',
    stateSnapshot: createFreshJourney({ savedPlanId: `plan_${idx}`, isCompleted: true }),
  }));
  storage.setItem(SAVED_PLANS_STORAGE_KEY, JSON.stringify(seed));

  // New plan refused at capacity (no silent deletion!)
  const newSave = upsertSavedPlan(
    {
      id: 'plan_overflow',
      stateSnapshot: createFreshJourney({ savedPlanId: 'plan_overflow' }),
    },
    storage
  );
  assert.equal(newSave.ok, false);
  if (!newSave.ok) {
    assert.equal(newSave.code, 'limit_reached');
    assert.equal(newSave.limit, MAX_SAVED_PLANS);
  }
  assert.equal(JSON.parse(storage.getItem(SAVED_PLANS_STORAGE_KEY)!).length, MAX_SAVED_PLANS);

  // Updating an existing plan ID succeeds even at capacity
  const updateExisting = upsertSavedPlan(
    {
      id: 'plan_0',
      origin: 'Delhi',
      stateSnapshot: createFreshJourney({ savedPlanId: 'plan_0', from: 'Delhi' }),
    },
    storage
  );
  assert.equal(updateExisting.ok, true);
  assert.equal(JSON.parse(storage.getItem(SAVED_PLANS_STORAGE_KEY)!).length, MAX_SAVED_PLANS);

  // Duplicating at capacity refuses cleanly instead of deleting the oldest plan
  const ws = loadWorkspacePlans(createFreshJourney(), storage);
  const dupRes = duplicateWorkspacePlan(ws.plans[0], storage);
  assert.equal(dupRes.ok, false);
  if (!dupRes.ok) {
    assert.equal(dupRes.code, 'limit_reached');
  }
  assert.equal(JSON.parse(storage.getItem(SAVED_PLANS_STORAGE_KEY)!).length, MAX_SAVED_PLANS);

  // Deleting frees one slot so duplication succeeds
  deleteWorkspacePlan('plan_0', storage);
  const dupAfterDelete = duplicateWorkspacePlan(ws.plans[0], storage);
  assert.equal(dupAfterDelete.ok, true);
  assert.equal(JSON.parse(storage.getItem(SAVED_PLANS_STORAGE_KEY)!).length, MAX_SAVED_PLANS);

  // Storage write failure is surfaced honestly
  const failingStorage = {
    getItem: (k: string) => storage.getItem(k),
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  };
  const failedSave = upsertSavedPlan(
    {
      id: 'plan_1',
      stateSnapshot: createFreshJourney({ savedPlanId: 'plan_1' }),
    },
    failingStorage
  );
  assert.equal(failedSave.ok, false);
  if (!failedSave.ok) {
    assert.equal(failedSave.code, 'storage_error');
  }
});
