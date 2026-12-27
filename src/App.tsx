import React, { useState, useEffect, useMemo, useRef } from 'react';
import { CityKey, MapLayersState, RelocationState, ScoredNeighbourhood, WorkplaceHub } from './types';
import {
  CITIES,
  INITIAL_STATE,
  createFreshJourney,
  generateJourneyId,
  calculateNeighbourhoods,
  getChosenNeighbourhood,
} from './data/relocationData';
import {
  computeRelocationFinancials,
  createResolvedRouteSnapshot,
} from './services/financialEngine';
import { resolveAuthoritativeSalary } from './services/salaryCalculator';
import { RouteInfo, getDrivingRoute } from './services/routingService';
import { makeWorkplaceRouteScopeKey } from './services/mapUtils';
import {
  applyStateUpdateWithInvalidation,
  readCompareSelection,
  readPersistedNavigation,
  resolveRestoredScreen,
  writePersistedNavigation,
} from './services/stateLifecycle';
import {
  SavePlanResult,
  loadWorkspacePlans,
  upsertSavedPlan,
} from './services/workspaceStorage';

// Wireframe Screen Suite
import { Screen01Landing } from './components/wireframes/Screen01Landing';
import { Screen02Dashboard } from './components/wireframes/Screen02Dashboard';
import { Screen03CitySelect } from './components/wireframes/Screen03CitySelect';
import { Screen04WorkplaceSelect } from './components/wireframes/Screen04WorkplaceSelect';
import { Screen05SalaryInputs } from './components/wireframes/Screen05SalaryInputs';
import { Screen06LifestylePreferences } from './components/wireframes/Screen06LifestylePreferences';
import { Screen07NeighbourhoodDiscovery } from './components/wireframes/Screen07NeighbourhoodDiscovery';
import { Screen08AffordabilityCompare } from './components/wireframes/Screen08AffordabilityCompare';
import { Screen09FinancialAnalysis } from './components/wireframes/Screen09FinancialAnalysis';
import { Screen10WhatIfScenarios } from './components/wireframes/Screen10WhatIfScenarios';
import { Screen11BlueprintReport } from './components/wireframes/Screen11BlueprintReport';
import { Screen12SavedPlans } from './components/wireframes/Screen12SavedPlans';
import { Screen13ComparePlans } from './components/wireframes/Screen13ComparePlans';
import { WireframeGallery } from './components/wireframes/WireframeGallery';
import { WireframeScreenProps } from './components/wireframes/wireframeTypes';

// Legacy Views & Components for Fallback
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { LandingPage } from './components/LandingPage';
import { MapComponent } from './components/MapComponent';
import { PlannerPanel } from './components/PlannerPanel';
import { OnboardingExperience } from './components/OnboardingExperience';

import {
  Compass,
  Edit3,
  Layers,
  Layout,
  Maximize2,
  ChevronUp,
  ChevronDown,
  Sparkles,
  ExternalLink,
  MapPin,
} from 'lucide-react';

export default function App() {
  // Application view mode: 'app' (live responsive 13-screen wireframe flow), 'studio' (1440x1000 PNG exporter), or 'legacy' (original view)
  const [appMode, setAppMode] = useState<'app' | 'studio' | 'legacy'>('app');
  const [isDockCollapsed, setIsDockCollapsed] = useState<boolean>(false);
  const [archiveNotice, setArchiveNotice] = useState<string | null>(null);

  const [state, setState] = useState<RelocationState>(() => {
    try {
      const stored = localStorage.getItem('ri_active_journey') || localStorage.getItem('ri_v2');
      if (stored) {
        const parsed = JSON.parse(stored);
        return {
          ...INITIAL_STATE,
          ...parsed,
          journeyId: parsed.journeyId || generateJourneyId(),
        };
      }
    } catch (e) {
      console.warn('LocalStorage error on init', e);
    }
    return INITIAL_STATE;
  });

  const [activeScreen, setActiveScreen] = useState<number>(() => {
    const persistedNav = readPersistedNavigation();
    if (!persistedNav) return 1;
    let hasPlans = false;
    try {
      const ws = loadWorkspacePlans(state);
      hasPlans = ws.plans.length > 0;
    } catch {
      hasPlans = false;
    }
    return resolveRestoredScreen(persistedNav, state, hasPlans);
  });

  // Candidate workplace for Phase 2 selection before user confirmation
  const [candidateWp, setCandidateWp] = useState<WorkplaceHub | null>(null);

  // In-memory route dictionary for OSRM driving routes (scoped to active city+workplace)
  const [routeMap, setRouteMap] = useState<Map<string, RouteInfo>>(new Map());
  const routeMapRef = useRef(routeMap);
  routeMapRef.current = routeMap;
  const activeRouteScopeRef = useRef<string>('');

  // Save state to localStorage on state changes
  useEffect(() => {
    try {
      localStorage.setItem('ri_active_journey', JSON.stringify(state));
      localStorage.setItem('ri_v2', JSON.stringify(state));
    } catch (e) {
      console.warn('LocalStorage save failed', e);
    }
  }, [state]);

  // Persist current navigation context so refresh restores the right screen & plan
  useEffect(() => {
    writePersistedNavigation({
      activeScreen,
      activeJourneyId: state.journeyId ?? null,
      activePlanId: state.savedPlanId ?? null,
      comparePlanIds: readCompareSelection(),
      updatedAt: new Date().toISOString(),
    });
  }, [activeScreen, state.journeyId, state.savedPlanId]);

  const updateState = (updates: Partial<RelocationState>) => {
    setState((prev) => applyStateUpdateWithInvalidation(prev, updates));
  };

  // Replace active journey cleanly when loading/restoring a saved or draft plan
  // without triggering upstream invalidation on its own valid snapshot.
  const restoreState = (snapshot: RelocationState) => {
    setArchiveNotice(null);
    setCandidateWp(null);
    setRouteMap(new Map());
    setState({
      ...INITIAL_STATE,
      ...snapshot,
      journeyId: snapshot.journeyId || generateJourneyId(),
      scenarioInvalidatedNotice: null,
    });
  };

  // Safely archive an existing completed or in-progress plan without overwriting or silently deleting another plan
  const archiveCompletedReport = (prevJourney: RelocationState): SavePlanResult | null => {
    const hasProgress = Boolean(
      prevJourney.originSelected ||
        prevJourney.destinationSelected ||
        prevJourney.wpConfirmed ||
        prevJourney.isCompleted ||
        prevJourney.savedPlanId ||
        (prevJourney.sel && prevJourney.sel.length > 0)
    );
    if (!hasProgress) return null;

    const cityData = CITIES[prevJourney.city] || CITIES.blr;
    const nowIso = prevJourney.lastUpdatedAt || new Date().toISOString();
    const planId =
      prevJourney.savedPlanId ||
      `draft_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const isCompleted = Boolean(prevJourney.isCompleted);

    const resolvedSnapshot = createResolvedRouteSnapshot(
      chosenNeighbourhood,
      prevJourney.resolvedRoute
    );

    const snapshotWithId: RelocationState = {
      ...prevJourney,
      journeyId: prevJourney.journeyId || generateJourneyId(),
      savedPlanId: planId,
      lastUpdatedAt: nowIso,
      isCompleted,
      resolvedRoute: resolvedSnapshot,
    };

    const reportArchive = {
      id: planId,
      archivedAt: nowIso,
      updatedAt: nowIso,
      origin: prevJourney.from,
      city: cityData.name,
      cityKey: prevJourney.city,
      workplace: prevJourney.wp?.name || 'Unspecified',
      annualLpa: prevJourney.annualLpa,
      inHandSalary: resolveAuthoritativeSalary(prevJourney).authoritativeMonthlyTakeHome,
      finalStep: prevJourney.lastAssessmentStep ?? 1,
      isCompleted,
      stateSnapshot: snapshotWithId,
    };

    return upsertSavedPlan(reportArchive);
  };

  // 1. Start Relocation Plan: Preserve existing plans/drafts, then initiate a fresh journey
  const handleStartNewPlan = () => {
    const archiveResult = archiveCompletedReport(state);
    if (archiveResult && !archiveResult.ok) {
      setArchiveNotice(archiveResult.message);
      return;
    }
    setArchiveNotice(null);
    const fresh = createFreshJourney();
    setCandidateWp(null);
    setRouteMap(new Map());
    setState(fresh);
    setActiveScreen(3); // Navigate to Stage 01 (City Select)
  };

  // 2. Resume Plan: Resume the user's most recent active relocation journey
  const handleResumePlan = () => {
    setArchiveNotice(null);
    setActiveScreen(2); // Jump directly to Main Relocation Dashboard
  };

  // 3. Landing City Card Selection: Preserve any prior active journey in archives, then open Step 01 with destination preselected and origin empty
  const handleSelectDestinationFromLanding = (cityKey: CityKey) => {
    const archiveResult = archiveCompletedReport(state);
    if (archiveResult && !archiveResult.ok) {
      setArchiveNotice(archiveResult.message);
      return;
    }
    setArchiveNotice(null);
    const chosenCityData = CITIES[cityKey] || CITIES.blr;
    const defaultHub = chosenCityData.hubs[0];
    const freshWithDest = createFreshJourney({
      city: cityKey,
      destinationSelected: true,
      originSelected: false,
      from: '',
      wp: {
        name: defaultHub[0],
        lat: defaultHub[1],
        lng: defaultHub[2],
      },
      wpConfirmed: false,
      sel: [],
      flowPhase: 'onboarding',
    });
    setCandidateWp(null);
    setRouteMap(new Map());
    setState(freshWithDest);
    setActiveScreen(3);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleReset = () => {
    if (confirm('Reset your relocation plan to initial defaults?')) {
      const resetState: RelocationState = {
        ...INITIAL_STATE,
        v: 'land',
        journeyStartedAt: undefined,
        isCompleted: false,
      };
      setState(resetState);
      setCandidateWp(null);
      setRouteMap(new Map());
      setActiveScreen(1);
      try {
        localStorage.removeItem('ri_active_journey');
        localStorage.removeItem('ri_v2');
      } catch (e) {}
    }
  };

  const handleRouteLoaded = (areaName: string, route: RouteInfo) => {
    const wp = state.wp;
    if (!wp) return;
    const expectedScope = makeWorkplaceRouteScopeKey(state.city, wp.lat, wp.lng);
    if (activeRouteScopeRef.current && activeRouteScopeRef.current !== expectedScope) {
      return;
    }
    setRouteMap((prev) => {
      const existing = prev.get(areaName);
      // Never overwrite a valid OSRM route with a fallback result
      if (existing && !existing.isFallback && route.isFallback) {
        return prev;
      }
      const next = new Map(prev);
      next.set(areaName, route);
      return next;
    });
  };

  // Clear stale routes & prefetch OSRM driving routes cleanly whenever city or workplace changes
  useEffect(() => {
    const currentWp = state.wp;
    if (!currentWp) {
      activeRouteScopeRef.current = '';
      setRouteMap(new Map());
      return;
    }

    const nextScope = makeWorkplaceRouteScopeKey(state.city, currentWp.lat, currentWp.lng);
    if (activeRouteScopeRef.current !== nextScope) {
      activeRouteScopeRef.current = nextScope;
      setRouteMap(new Map());
    }

    const cityData = CITIES[state.city] || CITIES.blr;
    const areas = cityData.areas;
    const abortController = new AbortController();
    let isCancelled = false;

    const prefetch = async () => {
      for (const area of areas) {
        if (isCancelled || activeRouteScopeRef.current !== nextScope) break;
        const cached = routeMapRef.current.get(area[0]);
        if (cached && !cached.isFallback) continue;
        try {
          const route = await getDrivingRoute(
            currentWp.lng,
            currentWp.lat,
            area[2],
            area[1],
            { signal: abortController.signal }
          );
          if (isCancelled || activeRouteScopeRef.current !== nextScope) break;
          if (!route.isFallback) {
            setRouteMap((prev) => {
              const next = new Map(prev);
              next.set(area[0], route);
              return next;
            });
          }
          await new Promise((r) => setTimeout(r, 180));
        } catch {
          // Ignore aborted/failed prefetch cleanly; user can still trigger active route fetch
        }
      }
    };

    void prefetch();

    return () => {
      isCancelled = true;
      abortController.abort();
    };
  }, [state.wp?.lat, state.wp?.lng, state.city]);

  // Live scored neighbourhoods calculation
  const scoredNeighbourhoods = useMemo(() => {
    return calculateNeighbourhoods(state.city, state.wp, state, routeMap);
  }, [
    state.city,
    state.wp,
    state.sal,
    state.tgt,
    state.tm,
    state.com,
    state.prop,
    state.food,
    state.tr,
    state.life,
    state.maxc,
    state.f,
    state.weights,
    routeMap,
  ]);

  const chosenNeighbourhood = useMemo(() => {
    return getChosenNeighbourhood(state, scoredNeighbourhoods);
  }, [state.sel, scoredNeighbourhoods]);

  // Sync resolved non-fallback route snapshot for the chosen neighbourhood without invalidating assessment state
  useEffect(() => {
    const nextSnap = createResolvedRouteSnapshot(chosenNeighbourhood, state.resolvedRoute);
    if (!nextSnap || !nextSnap.hasValidRoute) return;
    const prev = state.resolvedRoute;
    const changed =
      !prev ||
      prev.areaName !== nextSnap.areaName ||
      prev.roadKm !== nextSnap.roadKm ||
      prev.baselineMin !== nextSnap.baselineMin ||
      prev.peakMin !== nextSnap.peakMin ||
      prev.routeSource !== nextSnap.routeSource;
    if (changed) {
      setState((current) => ({ ...current, resolvedRoute: nextSnap }));
    }
  }, [
    chosenNeighbourhood.a[0],
    chosenNeighbourhood.hasValidRoute,
    chosenNeighbourhood.roadKm,
    chosenNeighbourhood.baselineMin,
    chosenNeighbourhood.peakMin,
    chosenNeighbourhood.routeSource,
  ]);

  // Centralized financial engine (baseline & effective scenario, moving costs, verdict)
  const financials = useMemo(() => {
    return computeRelocationFinancials(state, chosenNeighbourhood, { routeMap });
  }, [state, chosenNeighbourhood, routeMap]);

  const movingCosts = financials.effective.movingCosts;
  const verdict = financials.verdict;

  // Standard Wireframe Screen Props passed to each screen
  const screenProps: WireframeScreenProps = {
    state,
    onUpdateState: updateState,
    onNavigate: (scr) => {
      if (scr >= 3 && scr <= 11) {
        const stepNum = scr - 2;
        setState((prev) => ({
          ...prev,
          lastAssessmentStep: stepNum,
          lastUpdatedAt: new Date().toISOString(),
          isCompleted: prev.isCompleted || stepNum === 9,
        }));
      }
      setActiveScreen(scr);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    scoredNeighbourhoods,
    chosenNeighbourhood,
    movingCosts,
    verdict,
    routeMap,
    onRouteLoaded: handleRouteLoaded,
    candidateWp,
    onSelectCandidateWp: (wp) => setCandidateWp(wp),
    onStartNewPlan: handleStartNewPlan,
    onResumePlan: handleResumePlan,
    onSelectDestination: handleSelectDestinationFromLanding,
    onRestoreState: restoreState,
  };

  const screensInfo = [
    { id: 1, title: 'Landing' },
    { id: 2, title: 'Dashboard' },
    { id: 3, title: 'City Select' },
    { id: 4, title: 'Workplace' },
    { id: 5, title: 'Salary' },
    { id: 6, title: 'Lifestyle' },
    { id: 7, title: 'Corridors' },
    { id: 8, title: 'Compare' },
    { id: 9, title: 'Waterfall' },
    { id: 10, title: 'What-If' },
    { id: 11, title: 'Blueprint' },
    { id: 12, title: 'Saved Plans' },
    { id: 13, title: 'Compare Plans' },
  ];

  // Render the active screen in production full-width app mode
  const renderActiveAppScreen = () => {
    switch (activeScreen) {
      case 1:
        return <Screen01Landing {...screenProps} />;
      case 2:
        return <Screen02Dashboard {...screenProps} />;
      case 3:
        return <Screen03CitySelect {...screenProps} />;
      case 4:
        return <Screen04WorkplaceSelect {...screenProps} />;
      case 5:
        return <Screen05SalaryInputs {...screenProps} />;
      case 6:
        return <Screen06LifestylePreferences {...screenProps} />;
      case 7:
        return <Screen07NeighbourhoodDiscovery {...screenProps} />;
      case 8:
        return <Screen08AffordabilityCompare {...screenProps} />;
      case 9:
        return <Screen09FinancialAnalysis {...screenProps} />;
      case 10:
        return (
          <Screen10WhatIfScenarios
            key={`s10-${state.journeyId || 'new'}-${state.savedPlanId || 'draft'}`}
            {...screenProps}
          />
        );
      case 11:
        return (
          <Screen11BlueprintReport
            key={`s11-${state.journeyId || 'new'}-${state.savedPlanId || 'draft'}`}
            {...screenProps}
          />
        );
      case 12:
        return <Screen12SavedPlans {...screenProps} />;
      case 13:
        return <Screen13ComparePlans {...screenProps} />;
      default:
        return <Screen01Landing {...screenProps} />;
    }
  };

  // 1. Studio Mode (1440×1000 Canvas with 2x PNG Exporter)
  if (appMode === 'studio') {
    return (
      <WireframeGallery
        {...screenProps}
        activeScreenIndex={activeScreen}
        onScreenChange={(idx) => setActiveScreen(idx)}
        onSwitchToLiveApp={() => setAppMode('app')}
      />
    );
  }

  // 2. Legacy Map & Split Panel Interface
  if (appMode === 'legacy') {
    const isLanding = state.v === 'land';
    return (
      <div className="min-h-screen flex flex-col bg-[#F8F9F7] text-[#18231E]">
        <Header
          fromCity={state.from}
          city={state.city}
          workplace={state.wp}
          currentStep={state.st}
          maxStep={state.max}
          isLanding={isLanding}
          hasUnfinishedPlan={Boolean(state.wpConfirmed || state.st > 0)}
          onGoLanding={() => updateState({ v: 'land' })}
          onGoStep={(step) => updateState({ v: 'step', st: step })}
          onStartNewPlan={handleStartNewPlan}
          onResumePlan={handleResumePlan}
          onSelectCity={(cityKey) => updateState({ city: cityKey })}
          onReset={handleReset}
          onOpenWireframes={() => setAppMode('app')}
        />

        {isLanding ? (
          <main className="flex-1 w-full mx-auto">
            <LandingPage
              state={state}
              hasUnfinishedPlan={Boolean(state.wpConfirmed || state.st > 0)}
              onStartNewPlan={handleStartNewPlan}
              onResumePlan={handleResumePlan}
              onStartPlanning={handleStartNewPlan}
              onResumePlanning={handleResumePlan}
            />
            <Footer onStartNewPlan={handleStartNewPlan} onReset={handleReset} />
          </main>
        ) : (
          <div className="relative w-full h-[calc(100vh-4rem)] overflow-hidden">
            <MapComponent
              city={state.city}
              workplace={state.wp}
              candidateWp={candidateWp}
              flowPhase={state.flowPhase || 'recommendations'}
              neighbourhoods={scoredNeighbourhoods}
              selectedId={chosenNeighbourhood.i}
              shortlist={state.sel}
              propType={state.prop}
              layers={{ n: true, w: true, c: true, r: true, t: true }}
              currentStep={state.st}
              onSelectNeighbourhood={(id) => {
                updateState({
                  sel: [id, ...state.sel.filter((x) => x !== id)].slice(0, 3),
                });
              }}
              onRouteLoaded={handleRouteLoaded}
              className="h-full w-full"
            />
          </div>
        )}

        <div className="fixed bottom-4 left-4 z-50">
          <button
            type="button"
            onClick={() => setAppMode('app')}
            className="px-4 py-2 rounded-lg bg-[#18231E] text-white text-xs font-semibold shadow-xl flex items-center gap-2 cursor-pointer"
          >
            <Layout className="w-4 h-4 text-[#C8E6A0]" />
            <span>Switch to 12 Wireframes Experience</span>
          </button>
        </div>
      </div>
    );
  }

  // 3. Primary Production Mode: Live Experimental Redesign with all 13 Connected Wireframe Screens
  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#18231E] flex flex-col relative">
      {archiveNotice && (
        <div
          role="alert"
          className="w-full bg-[#FEF6DF] border-b border-[#F2DDA4] text-[#7A4F01]"
        >
          <div className="max-w-[1160px] mx-auto px-5 sm:px-8 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[13px]">
            <span>{archiveNotice}</span>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setArchiveNotice(null);
                  setActiveScreen(12);
                }}
                className="font-semibold underline underline-offset-2 hover:text-[#162117] cursor-pointer"
              >
                Manage saved plans
              </button>
              <button
                type="button"
                onClick={() => setArchiveNotice(null)}
                className="font-medium hover:text-[#162117] cursor-pointer"
                aria-label="Dismiss notice"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Active Wireframe Screen Content */}
      <main className="flex-1 w-full">
        {renderActiveAppScreen()}
      </main>
    </div>
  );
}
