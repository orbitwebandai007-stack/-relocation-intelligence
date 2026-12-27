import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  ChevronDown,
  Check,
  Loader2,
  Map as MapIcon,
  List as ListIcon,
  Minimize2,
  X,
} from 'lucide-react';
import { AssessmentHeader } from '../assessment/AssessmentHeader';
import { ActiveRouteStatus, DiscoveryMap } from '../assessment/DiscoveryMap';
import { WireframeScreenProps } from './wireframeTypes';
import {
  CITIES,
  PROPERTIES,
  calculateMovingCosts,
  formatINR,
  getTarget,
} from '../../data/relocationData';
import {
  resolveCommuteMetrics,
  sanitizeExpenseOverrides,
} from '../../services/financialEngine';
import { ScoredNeighbourhood, SortPriority, TransportMode, PropertyType } from '../../types';

const SHORT_HOUSING_LABELS: Partial<Record<PropertyType, string>> = {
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

const SHORT_TRANSPORT_LABELS: Record<TransportMode, string> = {
  pub: 'Public transit',
  two: 'Two-wheeler',
  car: 'Personal car',
  cab: 'Cab or auto',
  combo: 'Metro + auto',
};

const FULL_TRANSPORT_LABELS: Record<TransportMode, string> = {
  pub: 'Metro or public transport',
  two: 'Two-wheeler',
  car: 'Personal car',
  cab: 'Cab or auto',
  combo: 'Smart combo (Metro + Auto)',
};

const MAX_SHORTLIST = 3;
const MIN_COMPARE = 2;

function formatSignedINR(amount: number): string {
  const rounded = Math.round(amount);
  if (rounded < 0) return `−${formatINR(Math.abs(rounded))}`;
  return formatINR(rounded);
}

function getAffordabilityLabel(area: ScoredNeighbourhood): {
  label: string;
  toneClass: string;
} {
  if (area.monthlySurplus < 0 || area.rentToIncomeRatio > 0.42) {
    return { label: 'Over budget', toneClass: 'text-[#B42318]' };
  }
  if (area.rentToIncomeRatio > 0.34) {
    return { label: 'Tight fit', toneClass: 'text-[#B45309]' };
  }
  return { label: 'Within budget', toneClass: 'text-[#163300]' };
}

function buildGroundedSummary(
  area: ScoredNeighbourhood,
  wpShortName: string,
  maxCommuteMin: number,
  targetSavings: number,
  transportLabel: string
): string {
  const commuteMin = resolveCommuteMetrics(area).effectiveMin;
  const rentPct = Math.round(area.rentToIncomeRatio * 100);
  const commutePhrase =
    commuteMin <= maxCommuteMin
      ? `within your ${maxCommuteMin}-minute commute limit (~${commuteMin} min est. peak)`
      : `above your ${maxCommuteMin}-minute commute target (~${commuteMin} min est. peak)`;
  const savingsPhrase =
    area.monthlySurplus < 0
      ? `projects a monthly shortfall of ${formatINR(Math.abs(area.monthlySurplus))}`
      : targetSavings > 0 && area.monthlySurplus >= targetSavings
      ? `keeps projected savings at ${formatINR(area.monthlySurplus)}/mo, meeting your ${formatINR(targetSavings)} target`
      : `leaves ${formatINR(area.monthlySurplus)}/mo after estimated living expenses and commitments`;

  return `Rent takes ${rentPct}% of your take-home pay, ${commutePhrase} to ${wpShortName} (road-driving estimate; ${transportLabel.toLowerCase()} selected), and ${savingsPhrase}.`;
}

export const Screen07NeighbourhoodDiscovery: React.FC<WireframeScreenProps> = ({
  state,
  onUpdateState,
  onNavigate,
  scoredNeighbourhoods,
  onRouteLoaded,
}) => {
  const currentCityData = CITIES[state.city] || CITIES.blr;
  const defaultHub = currentCityData.hubs[0];
  const currentWp = useMemo(
    () =>
      state.wp || {
        name: defaultHub[0],
        lat: defaultHub[1],
        lng: defaultHub[2],
      },
    [state.wp, defaultHub]
  );
  const wpShortName = currentWp.name.split('·')[0].trim();

  // Restore saved preferred neighbourhood only when explicitly set or resuming a saved completed assessment
  const initialPreferredId = (() => {
    if (state.preferredNeighbourhoodId !== undefined) {
      return state.preferredNeighbourhoodId;
    }
    if ((state.isCompleted || state.st >= 5) && state.sel && state.sel.length > 0) {
      return state.sel[0];
    }
    return null;
  })();

  const [sortBy, setSortBy] = useState<SortPriority>(state.f?.sortBy || 'score');
  const [expandedAreaId, setExpandedAreaId] = useState<number | null>(null);
  const [hoveredAreaId, setHoveredAreaId] = useState<number | null>(null);
  const [preferredId, setPreferredId] = useState<number | null>(initialPreferredId);
  const [shortlistedIds, setShortlistedIds] = useState<number[]>(() => {
    if (state.shortlistedIds) return state.shortlistedIds.slice(0, MAX_SHORTLIST);
    return [];
  });
  const [shortlistLimitHint, setShortlistLimitHint] = useState<boolean>(false);
  const [isExpandedMap, setIsExpandedMap] = useState<boolean>(false);
  const [mobileView, setMobileView] = useState<'list' | 'map'>('list');
  const [routeStatus, setRouteStatus] = useState<ActiveRouteStatus>({
    status: 'idle',
    areaId: null,
    areaName: '',
    route: null,
  });
  const [routeRetrySignal, setRouteRetrySignal] = useState(0);

  const cardRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const listContainerRef = useRef<HTMLDivElement | null>(null);

  // Sync cleanly if a fresh plan or saved plan is loaded while mounted
  useEffect(() => {
    if (state.preferredNeighbourhoodId !== undefined) {
      setPreferredId(state.preferredNeighbourhoodId);
    } else if ((state.isCompleted || state.st >= 5) && state.sel && state.sel.length > 0) {
      setPreferredId(state.sel[0]);
    } else {
      setPreferredId(null);
    }
    setShortlistedIds(state.shortlistedIds ? state.shortlistedIds.slice(0, MAX_SHORTLIST) : []);
    setExpandedAreaId(null);
  }, [state.journeyStartedAt]);

  // Sort using existing scored neighbourhood values (never altering scores or weights)
  const sortedList = useMemo(() => {
    const base = scoredNeighbourhoods.filter((n) => n.vis !== false);
    const list = base.length > 0 ? [...base] : [...scoredNeighbourhoods];
    return list.sort((a, b) => {
      switch (sortBy) {
        case 'rent':
          return a.x.e.rent - b.x.e.rent;
        case 'commute':
          return (
            resolveCommuteMetrics(a, state.resolvedRoute).effectiveMin -
            resolveCommuteMetrics(b, state.resolvedRoute).effectiveMin
          );
        case 'savings':
          return b.monthlySurplus - a.monthlySurplus;
        case 'score':
        default:
          return b.sc - a.sc;
      }
    });
  }, [scoredNeighbourhoods, sortBy, state.resolvedRoute]);

  const preferredArea = useMemo(
    () => (preferredId !== null ? sortedList.find((n) => n.i === preferredId) || null : null),
    [sortedList, preferredId]
  );

  const preferredHiddenByFilter = useMemo(() => {
    if (preferredId === null || preferredArea !== null) return null;
    return scoredNeighbourhoods.find((n) => n.i === preferredId) || null;
  }, [preferredId, preferredArea, scoredNeighbourhoods]);

  const inspectedArea = useMemo(
    () => (expandedAreaId !== null ? sortedList.find((n) => n.i === expandedAreaId) || null : null),
    [sortedList, expandedAreaId]
  );

  const shortlistedAreas = useMemo(
    () =>
      shortlistedIds
        .map((id) => sortedList.find((n) => n.i === id))
        .filter((n): n is ScoredNeighbourhood => Boolean(n)),
    [shortlistedIds, sortedList]
  );

  const activeRouteArea = inspectedArea || preferredArea;
  const targetSavings = getTarget(state);
  const shortHousing = SHORT_HOUSING_LABELS[state.prop] || PROPERTIES[state.prop]?.[0] || 'Housing';
  const shortTransport = SHORT_TRANSPORT_LABELS[state.tr] || 'Commute';
  const fullTransport = FULL_TRANSPORT_LABELS[state.tr] || 'Commute';
  const maxCommuteMin = state.maxc || 35;

  const persistSelectionState = (nextPreferredId: number | null, nextShortlist: number[]) => {
    const nextSel =
      nextPreferredId !== null
        ? [nextPreferredId, ...nextShortlist.filter((id) => id !== nextPreferredId)].slice(0, MAX_SHORTLIST)
        : nextShortlist.slice(0, MAX_SHORTLIST);
    onUpdateState({
      preferredNeighbourhoodId: nextPreferredId,
      shortlistedIds: nextShortlist,
      sel: nextSel,
    });
  };

  const handleToggleExpand = (id: number) => {
    setExpandedAreaId((prev) => (prev === id ? null : id));
  };

  const handleMarkerClick = (id: number) => {
    setExpandedAreaId(id);
    if (isExpandedMap) {
      // Keep user in expanded map while showing route & preview strip; they can restore list anytime
      return;
    }
    window.setTimeout(() => {
      const el = cardRefs.current.get(id);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }, 60);
  };

  const handleSelectPreferred = (id: number) => {
    setPreferredId(id);
    persistSelectionState(id, shortlistedIds);
  };

  const handleToggleShortlist = (e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    let next: number[];
    if (shortlistedIds.includes(id)) {
      next = shortlistedIds.filter((x) => x !== id);
      setShortlistLimitHint(false);
    } else if (shortlistedIds.length >= MAX_SHORTLIST) {
      setShortlistLimitHint(true);
      window.setTimeout(() => setShortlistLimitHint(false), 2600);
      return;
    } else {
      next = [...shortlistedIds, id];
      setShortlistLimitHint(false);
    }
    setShortlistedIds(next);
    persistSelectionState(preferredId, next);
  };

  const handleRemoveFromShortlist = (id: number) => {
    const next = shortlistedIds.filter((x) => x !== id);
    setShortlistedIds(next);
    setShortlistLimitHint(false);
    persistSelectionState(preferredId, next);
  };

  const handleSortChange = (nextSort: SortPriority) => {
    setSortBy(nextSort);
    onUpdateState({ f: { ...state.f, sortBy: nextSort } });
  };

  const handleCompare = () => {
    if (shortlistedIds.length < MIN_COMPARE) return;
    persistSelectionState(preferredId, shortlistedIds);
    onNavigate(8);
  };

  const handleBack = () => {
    persistSelectionState(preferredId, shortlistedIds);
    onNavigate(6);
  };

  const handleContinue = () => {
    if (preferredId === null) return;
    persistSelectionState(preferredId, shortlistedIds);
    onUpdateState({
      preferredNeighbourhoodId: preferredId,
      shortlistedIds,
      lastDiscoveryStep: 7,
      sel: [preferredId, ...shortlistedIds.filter((id) => id !== preferredId)].slice(0, MAX_SHORTLIST),
      st: Math.max(state.st || 0, 5),
    });
    onNavigate(9);
  };

  const isLoadingList = scoredNeighbourhoods.length === 0;
  const hasShortlistBar = shortlistedAreas.length > 0;
  const canCompare = shortlistedAreas.length >= MIN_COMPARE;

  const renderRouteStripContent = () => {
    if (!activeRouteArea) return null;
    const areaLabel = activeRouteArea.a[0].split('·')[0].trim();
    const isRouteLoading = routeStatus.status === 'loading' && routeStatus.areaId === activeRouteArea.i;
    const isFallback = routeStatus.status === 'fallback' && routeStatus.areaId === activeRouteArea.i;
    const resolvedRouteArea = resolveCommuteMetrics(activeRouteArea, state.resolvedRoute);
    const roadKm =
      routeStatus.areaId === activeRouteArea.i && routeStatus.route?.roadKm
        ? routeStatus.route.roadKm
        : resolvedRouteArea.roadKm;
    const estMin =
      routeStatus.areaId === activeRouteArea.i && routeStatus.route?.estimatedPeakDurationMin
        ? routeStatus.route.estimatedPeakDurationMin
        : resolvedRouteArea.effectiveMin;

    return (
      <div className="px-4 py-2.5 bg-[var(--ww-lime-soft,#ECF9E0)] border-t border-[#C7DFB2] flex items-center justify-between gap-3 text-[12px]">
        <div className="min-w-0 truncate text-[var(--ww-forest,#163300)]">
          <span className="font-semibold">
            {isFallback ? 'Estimated connection:' : 'Active road route:'}
          </span>{' '}
          <span className="font-medium">
            {areaLabel} → {wpShortName}
          </span>
        </div>
        <div className="shrink-0 flex items-center gap-2 text-[var(--ww-forest,#163300)] tabular-nums whitespace-nowrap">
          {isRouteLoading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              <span>Loading route…</span>
            </>
          ) : isFallback ? (
            <>
              <span className="text-[11.5px] font-medium text-[#B45309]">
                Road route unavailable · ~{roadKm} km est.
              </span>
              <button
                type="button"
                onClick={() => setRouteRetrySignal((n) => n + 1)}
                className="text-[11.5px] font-semibold underline hover:no-underline cursor-pointer"
              >
                Retry
              </button>
            </>
          ) : (
            <span className="font-medium">
              {roadKm} km · ~{estMin} min est.
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="ww-scope w-full min-h-screen lg:h-screen bg-[var(--ww-bg,#FFFFFF)] text-[var(--ww-text-primary,#162117)] flex flex-col lg:overflow-hidden overflow-x-clip">
      <AssessmentHeader
        currentStep={5}
        totalSteps={9}
        stepLabel="Neighbourhood discovery"
        onLogoClick={() => onNavigate(1)}
        onSavedPlansClick={() => onNavigate(12)}
      />

      {/* Expanded Map View Banner (05.05) */}
      {isExpandedMap && (
        <div className="hidden lg:flex items-center justify-between gap-4 px-6 h-10 bg-[var(--ww-forest,#163300)] text-white text-[12.5px] shrink-0 z-30">
          <div className="flex items-center gap-2 min-w-0 truncate">
            <span className="font-semibold">Expanded Map View</span>
            <span className="text-white/50">·</span>
            <span className="text-white/90">
              {sortedList.length} matching {sortedList.length === 1 ? 'neighbourhood' : 'neighbourhoods'} shown
            </span>
            {activeRouteArea && (
              <>
                <span className="text-white/50">·</span>
                <span className="text-[var(--ww-lime,#9FE870)] font-medium truncate">
                  Route: {activeRouteArea.a[0].split('·')[0].trim()} → {wpShortName}
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => setIsExpandedMap(false)}
            className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--ww-lime,#9FE870)] hover:text-white transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-lime,#9FE870)] rounded px-1.5 py-0.5"
          >
            <Minimize2 className="w-3.5 h-3.5" strokeWidth={2} />
            <span>Restore split view</span>
          </button>
        </div>
      )}

      {/* Mobile List / Map Switcher */}
      <div className="lg:hidden px-4 py-2.5 border-b border-[var(--ww-border,#EAEDE8)] bg-white shrink-0">
        <div
          className="p-1 rounded-full bg-[var(--ww-surface-secondary,#F4F5F0)] border border-[var(--ww-border,#EAEDE8)] grid grid-cols-2 gap-1"
          role="tablist"
          aria-label="Toggle neighbourhood list or map view"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobileView === 'list'}
            onClick={() => setMobileView('list')}
            className={`h-9 rounded-full inline-flex items-center justify-center gap-1.5 text-[13px] font-medium transition-colors cursor-pointer ${
              mobileView === 'list'
                ? 'bg-white text-[var(--ww-forest,#163300)] font-semibold border border-[#D5DBD2] shadow-[0_1px_2px_rgba(22,33,23,0.06)]'
                : 'text-[var(--ww-text-secondary,#626B60)]'
            }`}
          >
            <ListIcon className="w-3.5 h-3.5" />
            <span>List ({sortedList.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileView === 'map'}
            onClick={() => setMobileView('map')}
            className={`h-9 rounded-full inline-flex items-center justify-center gap-1.5 text-[13px] font-medium transition-colors cursor-pointer ${
              mobileView === 'map'
                ? 'bg-white text-[var(--ww-forest,#163300)] font-semibold border border-[#D5DBD2] shadow-[0_1px_2px_rgba(22,33,23,0.06)]'
                : 'text-[var(--ww-text-secondary,#626B60)]'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" />
            <span>Map</span>
          </button>
        </div>
      </div>

      {/* Main Split-Screen Area (fills remaining viewport height on desktop) */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row relative">
        {/* Left Panel: Neighbourhood List (~42% desktop, hidden when expanded map is active) */}
        <section
          aria-label="Recommended neighbourhoods"
          className={`${
            mobileView === 'list' ? 'flex' : 'hidden'
          } ${
            isExpandedMap ? 'lg:hidden' : 'lg:flex'
          } w-full lg:w-[42%] lg:min-w-[400px] lg:max-w-[540px] flex-col bg-white lg:border-r lg:border-[var(--ww-border,#EAEDE8)] min-h-0 shrink-0`}
        >
          {/* Fixed Discovery Intro & Sort Bar */}
          <div className="px-5 sm:px-6 pt-5 pb-3.5 border-b border-[var(--ww-border,#EAEDE8)] shrink-0">
            <h1 className="text-[24px] sm:text-[26px] font-bold tracking-[-0.025em] leading-[1.18] text-[var(--ww-forest,#163300)]">
              Find a neighbourhood that works for you.
            </h1>

            {/* Compact Preference Summary Strip */}
            <div className="mt-3 px-3 py-2 rounded-[10px] bg-[var(--ww-surface-secondary,#F4F5F0)] border border-[var(--ww-border,#EAEDE8)] flex items-center justify-between gap-2 text-[12px]">
              <p className="text-[var(--ww-text-secondary,#626B60)] truncate min-w-0">
                {currentCityData.name} · {wpShortName} · {shortHousing} · {shortTransport} · ≤{maxCommuteMin} min
              </p>
              <button
                type="button"
                onClick={handleBack}
                className="font-semibold text-[var(--ww-text-primary,#162117)] underline underline-offset-2 hover:text-[var(--ww-forest,#163300)] shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40 rounded"
              >
                Edit
              </button>
            </div>

            {/* Count & Sorting Control */}
            <div className="mt-3.5 flex items-center justify-between gap-3">
              <span className="text-[12.5px] text-[var(--ww-text-secondary,#626B60)] truncate">
                {sortedList.length} {sortedList.length === 1 ? 'area' : 'areas'} near {wpShortName}
              </span>

              <div className="flex items-center gap-2 shrink-0">
                <label
                  htmlFor="neighbourhood-sort"
                  className="text-[12px] text-[var(--ww-text-secondary,#626B60)] hidden sm:inline"
                >
                  Sort by
                </label>
                <div className="relative">
                  <select
                    id="neighbourhood-sort"
                    value={sortBy}
                    onChange={(e) => handleSortChange(e.target.value as SortPriority)}
                    className="h-8 pl-3 pr-7 rounded-full border border-[#D5DBD2] bg-white text-[12.5px] font-medium text-[var(--ww-text-primary,#162117)] appearance-none cursor-pointer hover:border-[#9CA698] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/30"
                  >
                    <option value="score">Recommended</option>
                    <option value="rent">Lowest estimated rent</option>
                    <option value="commute">Shortest commute</option>
                    <option value="savings">Highest projected savings</option>
                  </select>
                  <ChevronDown
                    className="w-3.5 h-3.5 text-[var(--ww-text-secondary,#626B60)] pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                </div>
              </div>
            </div>

            {shortlistLimitHint && (
              <p role="status" className="mt-2 text-[11.5px] text-[#B45309]">
                You can shortlist up to {MAX_SHORTLIST} neighbourhoods for comparison. Remove one to add another.
              </p>
            )}
            {preferredHiddenByFilter && (
              <p role="status" className="mt-2 text-[11.5px] text-[#626B60] flex items-center justify-between gap-2">
                <span>
                  Selected area ({preferredHiddenByFilter.a[0].split('·')[0].trim()}) is hidden by current filters.
                </span>
                <button
                  type="button"
                  onClick={handleBack}
                  className="font-semibold text-[#163300] underline cursor-pointer shrink-0"
                >
                  Adjust filters
                </button>
              </p>
            )}
          </div>

          {/* Independently Scrollable Neighbourhood Cards */}
          <div
            ref={listContainerRef}
            className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-3.5 space-y-2.5"
          >
            {isLoadingList ? (
              <div className="py-16 flex flex-col items-center justify-center text-center gap-2.5 text-[var(--ww-text-secondary,#626B60)]">
                <Loader2 className="w-5 h-5 animate-spin text-[var(--ww-forest,#163300)]" />
                <p className="text-[13.5px]">Calculating neighbourhood matches…</p>
              </div>
            ) : sortedList.length === 0 ? (
              <div className="py-12 px-4 text-center rounded-[12px] border border-[var(--ww-border,#EAEDE8)] bg-[var(--ww-surface-secondary,#F4F5F0)] space-y-3">
                <p className="text-[14px] font-semibold text-[var(--ww-text-primary,#162117)]">
                  No neighbourhoods matched your current criteria.
                </p>
                <p className="text-[12.5px] text-[var(--ww-text-secondary,#626B60)]">
                  Try adjusting your housing type, maximum commute time, or budget preferences.
                </p>
                <button
                  type="button"
                  onClick={handleBack}
                  className="h-9 px-4 rounded-full bg-[var(--ww-forest,#163300)] text-white text-[12.5px] font-semibold cursor-pointer"
                >
                  Edit preferences
                </button>
              </div>
            ) : (
              sortedList.map((area, index) => {
                const rank = index + 1;
                const isExpanded = expandedAreaId === area.i;
                const isPreferred = preferredId === area.i;
                const isShortlisted = shortlistedIds.includes(area.i);
                const resolvedCommute = resolveCommuteMetrics(area, state.resolvedRoute);
                const commuteMin = resolvedCommute.effectiveMin;
                const roadKm = resolvedCommute.roadKm;
                const afford = getAffordabilityLabel(area);
                const areaDisplayName = area.a[0];
                const isOverBudget = area.monthlySurplus < 0 || area.rentToIncomeRatio > 0.42;

                const validOv = sanitizeExpenseOverrides(state.ov).overrides;
                const applicableRent =
                  isPreferred && validOv.rent !== undefined ? validOv.rent : area.x.e.rent;
                const areaMoving = isExpanded
                  ? calculateMovingCosts(
                      state.from,
                      state.city,
                      applicableRent,
                      state.prop,
                      state
                    )
                  : null;

                return (
                  <div
                    key={area.i}
                    ref={(node) => {
                      if (node) cardRefs.current.set(area.i, node);
                      else cardRefs.current.delete(area.i);
                    }}
                    onMouseEnter={() => setHoveredAreaId(area.i)}
                    onMouseLeave={() => setHoveredAreaId(null)}
                    className={`rounded-[12px] border transition-colors ${
                      isExpanded
                        ? 'bg-[var(--ww-lime-soft,#ECF9E0)]/85 border-[var(--ww-forest,#163300)]'
                        : isPreferred
                        ? 'bg-[var(--ww-lime-soft,#ECF9E0)]/35 border-[var(--ww-forest,#163300)]/60 hover:border-[var(--ww-forest,#163300)]'
                        : hoveredAreaId === area.i
                        ? 'bg-[var(--ww-surface-secondary,#F4F5F0)] border-[var(--ww-forest,#163300)]/55'
                        : 'bg-white border-[#D5DBD2] hover:border-[#9CA698]'
                    }`}
                  >
                    {/* Collapsed / Header Row */}
                    <div
                      role="button"
                      tabIndex={0}
                      aria-expanded={isExpanded}
                      onClick={() => handleToggleExpand(area.i)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleToggleExpand(area.i);
                        }
                      }}
                      className="w-full px-3.5 py-3 flex items-center justify-between gap-3 cursor-pointer rounded-[12px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-full shrink-0 flex items-center justify-center text-[12px] font-semibold tabular-nums border ${
                            isPreferred
                              ? 'bg-[var(--ww-forest,#163300)] border-[var(--ww-forest,#163300)] text-[var(--ww-lime,#9FE870)]'
                              : isExpanded
                              ? 'bg-[var(--ww-lime,#9FE870)] border-[var(--ww-forest,#163300)] text-[var(--ww-forest,#163300)]'
                              : 'bg-[var(--ww-surface-secondary,#F4F5F0)] border-[var(--ww-border,#EAEDE8)] text-[var(--ww-text-primary,#162117)]'
                          }`}
                        >
                          {isPreferred ? <Check className="w-3.5 h-3.5" strokeWidth={2.5} /> : rank}
                        </span>

                        <div className="min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-[14px] font-semibold text-[var(--ww-text-primary,#162117)] truncate">
                              {areaDisplayName}
                            </span>
                            {isPreferred && (
                              <span className="text-[11px] font-semibold text-[var(--ww-forest,#163300)] shrink-0">
                                Selected
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-[var(--ww-text-secondary,#626B60)] tabular-nums">
                            <span>{formatINR(area.x.e.rent)}/mo</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {state.officeDaysPerWeek === 0 ? 'Remote' : `~${commuteMin} min`}
                            </span>
                            {isOverBudget && !isExpanded && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-[#B42318] font-medium">Over budget</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => handleToggleShortlist(e, area.i)}
                          aria-label={
                            isShortlisted
                              ? `Remove ${areaDisplayName} from shortlist`
                              : `Shortlist ${areaDisplayName} for comparison`
                          }
                          aria-pressed={isShortlisted}
                          className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40 ${
                            isShortlisted
                              ? 'text-[var(--ww-forest,#163300)] bg-[var(--ww-forest,#163300)]/10'
                              : 'text-[var(--ww-text-secondary,#626B60)] hover:text-[var(--ww-text-primary,#162117)] hover:bg-black/5'
                          }`}
                        >
                          <Bookmark
                            className="w-4 h-4"
                            strokeWidth={1.85}
                            fill={isShortlisted ? 'currentColor' : 'none'}
                          />
                        </button>
                        <span
                          className="w-7 h-7 flex items-center justify-center text-[var(--ww-text-secondary,#626B60)]"
                          aria-hidden="true"
                        >
                          <ChevronDown
                            className={`w-4 h-4 transition-transform duration-200 ${
                              isExpanded ? 'rotate-180 text-[var(--ww-forest,#163300)]' : ''
                            }`}
                            strokeWidth={1.85}
                          />
                        </span>
                      </div>
                    </div>

                    {/* Inline Expanded Details (05.02 / 05.03) */}
                    {isExpanded && areaMoving && (
                      <div className="px-4 pb-4 pt-1 space-y-3.5 text-[12.5px]">
                        {/* Housing costs */}
                        <div className="pt-3 border-t border-[var(--ww-forest,#163300)]/12 space-y-2">
                          <h3 className="text-[12px] font-semibold text-[var(--ww-forest,#163300)]">
                            Housing costs
                          </h3>
                          <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                            <div>
                              <span className="block text-[11.5px] text-[var(--ww-text-secondary,#626B60)]">
                                Monthly rent
                              </span>
                              <span className="font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums">
                                {formatINR(area.x.e.rent)}
                              </span>
                            </div>
                            <div>
                              <span className="block text-[11.5px] text-[var(--ww-text-secondary,#626B60)]">
                                Refundable deposit
                              </span>
                              <span className="font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums">
                                {formatINR(areaMoving.securityDeposit)} ({areaMoving.depositMonths} mo)
                              </span>
                            </div>
                            <div className="col-span-2">
                              <span className="block text-[11.5px] text-[var(--ww-text-secondary,#626B60)]">
                                Brokerage and setup costs
                              </span>
                              <span className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums">
                                {formatINR(areaMoving.brokerageFee)} brokerage · ~{formatINR(areaMoving.initialSetupReserve)} setup
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Commute */}
                        <div className="pt-3 border-t border-[var(--ww-forest,#163300)]/12 space-y-2">
                          <h3 className="text-[12px] font-semibold text-[var(--ww-forest,#163300)]">
                            Commute
                          </h3>
                          <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                            <div>
                              <span className="block text-[11.5px] text-[var(--ww-text-secondary,#626B60)]">
                                One-way travel time
                              </span>
                              <span className="font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums">
                                {state.officeDaysPerWeek === 0
                                  ? 'N/A (remote)'
                                  : `~${commuteMin} min est. peak`}
                              </span>
                            </div>
                            <div>
                              <span className="block text-[11.5px] text-[var(--ww-text-secondary,#626B60)]">
                                Distance from workplace
                              </span>
                              <span className="font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums">
                                {roadKm} km {area.hasValidRoute ? 'road' : 'est.'}
                              </span>
                            </div>
                            <div>
                              <span className="block text-[11.5px] text-[var(--ww-text-secondary,#626B60)]">
                                Transport mode
                              </span>
                              <span className="font-medium text-[var(--ww-text-primary,#162117)]">
                                {fullTransport}
                              </span>
                            </div>
                            <div>
                              <span className="block text-[11.5px] text-[var(--ww-text-secondary,#626B60)]">
                                Monthly commute cost
                              </span>
                              <span className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums">
                                {formatINR(area.x.e.trans)} / mo
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Financial impact */}
                        <div className="pt-3 border-t border-[var(--ww-forest,#163300)]/12 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-[12px] font-semibold text-[var(--ww-forest,#163300)]">
                              Financial impact
                            </h3>
                            <span className={`text-[11.5px] font-semibold ${afford.toneClass}`}>
                              {afford.label}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                            <div>
                              <span className="block text-[11.5px] text-[var(--ww-text-secondary,#626B60)]">
                                Monthly living expenses
                              </span>
                              <span className="font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums">
                                {formatINR(area.x.tot)} / mo
                              </span>
                            </div>
                            <div>
                              <span className="block text-[11.5px] text-[var(--ww-text-secondary,#626B60)]">
                                Projected monthly savings
                              </span>
                              <span
                                className={`font-semibold tabular-nums ${
                                  area.monthlySurplus < 0
                                    ? 'text-[#B42318]'
                                    : 'text-[var(--ww-forest,#163300)]'
                                }`}
                              >
                                {formatSignedINR(area.monthlySurplus)} / mo
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Why this neighbourhood */}
                        <div className="pt-3 border-t border-[var(--ww-forest,#163300)]/12 space-y-1">
                          <h3 className="text-[12px] font-semibold text-[var(--ww-forest,#163300)]">
                            Why this neighbourhood
                          </h3>
                          <p className="text-[12px] leading-[1.5] text-[var(--ww-text-primary,#162117)]/85">
                            {buildGroundedSummary(
                              area,
                              wpShortName,
                              maxCommuteMin,
                              targetSavings,
                              fullTransport
                            )}
                          </p>
                          <p className="text-[11px] leading-[1.4] text-[var(--ww-text-secondary,#626B60)] pt-0.5">
                            Commute estimate uses OSRM road-driving geometry calibrated for peak hours; live traffic and transit schedules are not connected.
                          </p>
                        </div>

                        {/* Select Neighbourhood Primary Action */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectPreferred(area.i);
                          }}
                          className={`w-full h-[42px] rounded-full text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)] focus-visible:ring-offset-1 ${
                            isPreferred
                              ? 'bg-white border border-[var(--ww-forest,#163300)] text-[var(--ww-forest,#163300)]'
                              : 'bg-[var(--ww-forest,#163300)] hover:bg-[#1E4400] text-white'
                          }`}
                        >
                          {isPreferred ? (
                            <>
                              <Check className="w-4 h-4" strokeWidth={2.3} />
                              <span>Selected neighbourhood</span>
                            </>
                          ) : (
                            <>
                              <span>Select neighbourhood</span>
                              <ArrowRight className="w-4 h-4" strokeWidth={2} />
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Left-panel Bottom Navigation */}
          <div className="border-t border-[var(--ww-border,#EAEDE8)] bg-white px-5 sm:px-6 pt-3 pb-3.5 shrink-0">
            <div className="flex items-center justify-between gap-3 text-[12px] mb-2.5">
              <span className="text-[var(--ww-text-secondary,#626B60)] truncate">
                {preferredArea ? (
                  <>
                    Selected:{' '}
                    <strong className="font-semibold text-[var(--ww-text-primary,#162117)]">
                      {preferredArea.a[0].split('·')[0].trim()}
                    </strong>
                  </>
                ) : (
                  'Select a neighbourhood to continue'
                )}
              </span>

              <button
                type="button"
                onClick={handleCompare}
                disabled={!canCompare}
                className={`whitespace-nowrap shrink-0 tabular-nums transition-colors ${
                  canCompare
                    ? 'text-[var(--ww-forest,#163300)] font-semibold hover:underline cursor-pointer'
                    : 'text-[var(--ww-text-secondary,#626B60)] cursor-default'
                }`}
              >
                Compare shortlist ({shortlistedAreas.length}/{MAX_SHORTLIST})
              </button>
            </div>

            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleBack}
                className="h-[42px] px-5 rounded-full border border-[#D5DBD2] hover:border-[#9CA698] bg-white hover:bg-[var(--ww-surface-secondary,#F4F5F0)] text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)] inline-flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40"
              >
                <ArrowLeft className="w-4 h-4" strokeWidth={1.85} />
                <span>Back</span>
              </button>

              <button
                type="button"
                onClick={handleContinue}
                disabled={preferredArea === null}
                className={`h-[42px] px-6 rounded-full inline-flex items-center gap-2 text-[13.5px] font-semibold whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)] focus-visible:ring-offset-2 ${
                  preferredArea !== null
                    ? 'bg-[var(--ww-forest,#163300)] hover:bg-[#1E4400] text-white cursor-pointer'
                    : 'bg-[#E5E8E2] text-[var(--ww-text-secondary,#626B60)] cursor-not-allowed'
                }`}
              >
                <span>Continue</span>
                <ArrowRight className="w-4 h-4" strokeWidth={2} />
              </button>
            </div>
          </div>

          {/* Active Commute Route Strip (05.03) */}
          {renderRouteStripContent()}
        </section>

        {/* Right Panel: Persistent Interactive Natural Map (~58% desktop, 100% when expanded) */}
        <section
          aria-label="Neighbourhood discovery map"
          className={`${
            mobileView === 'map' ? 'flex' : 'hidden'
          } lg:flex flex-1 min-w-0 min-h-[420px] h-[calc(100vh-140px)] lg:h-full relative flex-col`}
        >
          <DiscoveryMap
            city={state.city}
            workplace={currentWp}
            neighbourhoods={sortedList}
            expandedId={expandedAreaId}
            preferredId={preferredId}
            hoveredId={hoveredAreaId}
            shortlistedIds={shortlistedIds}
            isExpandedView={isExpandedMap}
            onToggleExpandView={() => setIsExpandedMap((prev) => !prev)}
            onMarkerClick={handleMarkerClick}
            onMarkerHover={setHoveredAreaId}
            onRouteLoaded={onRouteLoaded}
            onRouteStatusChange={setRouteStatus}
            onSelectPreferred={handleSelectPreferred}
            onViewDetails={(id) => {
              setExpandedAreaId(id);
              setIsExpandedMap(false);
              setMobileView('list');
              window.setTimeout(() => {
                const el = cardRefs.current.get(id);
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              }, 80);
            }}
            onClosePopup={() => setExpandedAreaId(null)}
            officeDaysPerWeek={state.officeDaysPerWeek}
            resolvedRoute={state.resolvedRoute}
            showExpandControl={true}
            showPopup={mobileView !== 'map'}
            routeRetrySignal={routeRetrySignal}
          />

          {/* Compact mobile preview card when a marker is tapped in mobile Map view */}
          {mobileView === 'map' && inspectedArea && (
            <div className="lg:hidden absolute bottom-16 left-3 right-14 z-20 rounded-[14px] bg-white border border-[#163300]/25 shadow-[0_8px_24px_rgba(22,33,23,0.16)] p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-[#162117] truncate">
                    {inspectedArea.a[0]}
                  </p>
                  <p className="text-[12px] text-[#626B60] tabular-nums">
                    {formatINR(inspectedArea.x.e.rent)}/mo ·{' '}
                    {state.officeDaysPerWeek === 0
                      ? 'Remote (N/A)'
                      : `~${resolveCommuteMetrics(inspectedArea, state.resolvedRoute).effectiveMin} min`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setExpandedAreaId(null)}
                  aria-label="Close preview"
                  className="p-1 text-[#626B60] hover:text-[#162117] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMobileView('list')}
                  className="flex-1 h-9 rounded-full border border-[#D5DBD2] bg-white text-[12.5px] font-medium text-[#162117] cursor-pointer"
                >
                  View details
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectPreferred(inspectedArea.i)}
                  className="flex-1 h-9 rounded-full bg-[#163300] text-white text-[12.5px] font-semibold cursor-pointer"
                >
                  {preferredId === inspectedArea.i ? 'Selected' : 'Select'}
                </button>
              </div>
            </div>
          )}

        </section>
      </div>

      {/* Persistent Forest-Green Comparison Bar (05.04) — docked cleanly below workspace, never overlays controls */}
      {hasShortlistBar && (
        <div
          role="region"
          aria-label="Shortlisted neighbourhoods for comparison"
          className="w-full bg-[var(--ww-forest,#163300)] text-white px-4 sm:px-6 lg:px-8 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0 z-30 border-t border-white/10"
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
            <span className="px-2.5 py-1 rounded-full bg-[var(--ww-lime,#9FE870)] text-[var(--ww-forest,#163300)] text-[11.5px] font-semibold tabular-nums whitespace-nowrap shrink-0">
              {shortlistedAreas.length} shortlisted
            </span>
            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
              {shortlistedAreas.map((area) => {
                const shortName = area.a[0].split('·')[0].trim();
                return (
                  <span
                    key={area.i}
                    className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-full bg-white/10 text-[12px] text-white whitespace-nowrap"
                  >
                    <span>{shortName}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveFromShortlist(area.i)}
                      aria-label={`Remove ${shortName} from shortlist`}
                      className="w-4 h-4 rounded-full hover:bg-white/20 flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3 h-3" strokeWidth={2.2} />
                    </button>
                  </span>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {!canCompare && (
              <span className="text-[11.5px] text-white/75 hidden sm:inline">
                Add 1 more to compare
              </span>
            )}
            <button
              type="button"
              onClick={handleCompare}
              disabled={!canCompare}
              className={`h-9 px-5 rounded-full text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-lime,#9FE870)] ${
                canCompare
                  ? 'bg-[var(--ww-lime,#9FE870)] hover:bg-[#8CE05A] text-[var(--ww-forest,#163300)] cursor-pointer'
                  : 'bg-white/15 text-white/60 cursor-not-allowed'
              }`}
            >
              <span>
                Compare {shortlistedAreas.length}{' '}
                {shortlistedAreas.length === 1 ? 'neighbourhood' : 'neighbourhoods'}
              </span>
              <ArrowRight className="w-3.5 h-3.5" strokeWidth={2.2} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
