import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Map as MapIcon,
  SlidersHorizontal,
} from 'lucide-react';
import { AssessmentHeader } from '../assessment/AssessmentHeader';
import { DiscoveryMap } from '../assessment/DiscoveryMap';
import { COMPARISON_ROUTE_PALETTE } from '../../services/mapStyle';
import { WireframeScreenProps } from './wireframeTypes';
import {
  CITIES,
  formatINR,
} from '../../data/relocationData';
import {
  computeRelocationFinancials,
  formatDisplayRate,
} from '../../services/financialEngine';
import {
  MovingCostBreakdown,
  ScoredNeighbourhood,
  TransportMode,
} from '../../types';

const MAX_SHORTLIST = 3;
const MIN_COMPARE = 2;

const TRANSPORT_LABELS: Record<TransportMode, string> = {
  pub: 'Metro or public transport',
  two: 'Two-wheeler',
  car: 'Personal car',
  cab: 'Cab or auto',
  combo: 'Smart combo (Metro + Auto)',
};

interface ComparedEntry {
  area: ScoredNeighbourhood;
  shortName: string;
  moving: MovingCostBreakdown;
  commuteMin: number | null;
  roadKm: number | null;
  savingsRate: number | null;
  hasLiveRoute: boolean;
}

function formatSignedINR(amount: number): string {
  const rounded = Math.round(amount);
  if (rounded < 0) return `−${formatINR(Math.abs(rounded))}`;
  return formatINR(rounded);
}

function getWinningIds(
  entries: ComparedEntry[],
  getValue: (entry: ComparedEntry) => number | null,
  mode: 'min' | 'max'
): { ids: Set<number>; isTie: boolean } {
  const valid = entries
    .map((e) => ({ id: e.area.i, val: getValue(e) }))
    .filter((item): item is { id: number; val: number } => item.val !== null && Number.isFinite(item.val));

  if (valid.length < 2) {
    return { ids: new Set(), isTie: false };
  }

  const values = valid.map((v) => v.val);
  const allEqual = values.every((v) => Math.abs(v - values[0]) < 0.001);
  if (allEqual) {
    return { ids: new Set(), isTie: false };
  }

  const target = mode === 'min' ? Math.min(...values) : Math.max(...values);
  const winners = valid.filter((v) => Math.abs(v.val - target) < 0.001).map((v) => v.id);
  return { ids: new Set(winners), isTie: winners.length > 1 };
}

function buildRecommendationSummary(
  entry: ComparedEntry,
  wins: {
    lowestRent: Set<number>;
    shortestCommute: Set<number>;
    highestSavings: Set<number>;
    lowestUpfront: Set<number>;
  }
): string {
  const id = entry.area.i;
  const labels: string[] = [];
  if (wins.shortestCommute.has(id)) labels.push('Shortest commute');
  if (wins.lowestRent.has(id)) labels.push('Lowest housing cost');
  if (wins.highestSavings.has(id) && !wins.lowestRent.has(id)) {
    labels.push('Highest projected savings');
  } else if (wins.highestSavings.has(id) && wins.lowestRent.has(id)) {
    labels.push('Highest savings');
  }
  if (labels.length === 0 && wins.lowestUpfront.has(id)) {
    labels.push('Lowest upfront cost');
  }
  if (labels.length === 0) {
    return 'Balanced housing and commute';
  }
  return labels.slice(0, 2).join(' · ');
}

function buildKeyTradeOff(
  entry: ComparedEntry,
  allEntries: ComparedEntry[]
): string {
  const others = allEntries.filter((e) => e.area.i !== entry.area.i);
  if (others.length === 0) return 'Add another neighbourhood to evaluate trade-offs.';

  const rents = allEntries.map((e) => e.area.x.e.rent);
  const minRent = Math.min(...rents);
  const maxRent = Math.max(...rents);

  const commutes = allEntries
    .map((e) => e.commuteMin)
    .filter((v): v is number => v !== null);
  const minCommute = commutes.length ? Math.min(...commutes) : null;
  const maxCommute = commutes.length ? Math.max(...commutes) : null;

  const upfronts = allEntries.map((e) => e.moving.totalDay1CashRequired);
  const minUpfront = Math.min(...upfronts);
  const maxUpfront = Math.max(...upfronts);

  const savingsList = allEntries.map((e) => e.area.monthlySurplus);
  const maxSavings = Math.max(...savingsList);

  const isLowestRent = entry.area.x.e.rent === minRent && minRent !== maxRent;
  const isHighestRent = entry.area.x.e.rent === maxRent && minRent !== maxRent;
  const isShortestCommute =
    entry.commuteMin !== null &&
    minCommute !== null &&
    minCommute !== maxCommute &&
    entry.commuteMin === minCommute;
  const isLongestCommute =
    entry.commuteMin !== null &&
    maxCommute !== null &&
    minCommute !== maxCommute &&
    entry.commuteMin === maxCommute;
  const isLowestUpfront =
    entry.moving.totalDay1CashRequired === minUpfront && minUpfront !== maxUpfront;
  const isHighestSavings =
    entry.area.monthlySurplus === maxSavings &&
    Math.min(...savingsList) !== maxSavings;

  const gains: string[] = [];
  const drawbacks: string[] = [];

  if (isShortestCommute && maxCommute !== null && entry.commuteMin !== null) {
    const savedMin = maxCommute - entry.commuteMin;
    gains.push(`saves ~${savedMin * 2} min/day on your round-trip commute`);
  }
  if (isLowestRent) {
    gains.push('offers the lowest monthly rent');
  }
  if (isHighestSavings && !isLowestRent) {
    gains.push('delivers the highest projected monthly savings');
  } else if (isLowestUpfront && !isLowestRent) {
    gains.push('requires the lowest upfront cash requirement');
  }

  if (isHighestRent) {
    const rentDiff = entry.area.x.e.rent - minRent;
    drawbacks.push(`rent is ${formatINR(rentDiff)}/mo higher than the lowest option`);
  } else if (entry.moving.totalDay1CashRequired > minUpfront && !isLowestUpfront) {
    const upfrontDiff = entry.moving.totalDay1CashRequired - minUpfront;
    drawbacks.push(`requires ${formatINR(upfrontDiff)} more upfront cash`);
  }

  if (isLongestCommute && minCommute !== null && entry.commuteMin !== null) {
    const extraMin = entry.commuteMin - minCommute;
    drawbacks.push(`carries a longer ~${entry.commuteMin}-min one-way commute (+${extraMin} min)`);
  }

  if (entry.area.monthlySurplus < maxSavings && !isHighestSavings && drawbacks.length < 2) {
    const savDiff = maxSavings - entry.area.monthlySurplus;
    if (savDiff >= 1000 && !isHighestRent) {
      drawbacks.push(`projected monthly savings are ${formatINR(savDiff)} lower`);
    }
  }

  if (gains.length > 0 && drawbacks.length > 0) {
    const gainText = gains[0].charAt(0).toUpperCase() + gains[0].slice(1);
    return `${gainText}, though ${drawbacks[0]}.`;
  }
  if (gains.length > 0) {
    const gainText = gains[0].charAt(0).toUpperCase() + gains[0].slice(1);
    return `${gainText} among your shortlisted options.`;
  }
  if (drawbacks.length > 0) {
    const drawText = drawbacks[0].charAt(0).toUpperCase() + drawbacks[0].slice(1);
    return `Balanced on other metrics, though ${drawText}.`;
  }
  return 'Offers comparable housing cost, commute time, and monthly savings relative to your other shortlisted areas.';
}

export const Screen08AffordabilityCompare: React.FC<WireframeScreenProps> = ({
  state,
  onUpdateState,
  onNavigate,
  scoredNeighbourhoods,
  routeMap,
  onRouteLoaded,
}) => {
  const currentCityData = CITIES[state.city] || CITIES.blr;
  const currentWp = state.wp || {
    name: currentCityData.hubs[0][0],
    lat: currentCityData.hubs[0][1],
    lng: currentCityData.hubs[0][2],
  };
  const wpShortName = currentWp.name.split('·')[0].trim();

  // Derive shortlisted IDs from dedicated shortlistedIds (with fallback to state.sel for older saved plans)
  const initialShortlist = () => {
    const source =
      state.shortlistedIds !== undefined
        ? state.shortlistedIds
        : state.sel || [];
    return source
      .filter((id) => scoredNeighbourhoods.some((n) => n.i === id))
      .slice(0, MAX_SHORTLIST);
  };

  const [shortlistedIds, setShortlistedIds] = useState<number[]>(initialShortlist);
  const [preferredId, setPreferredId] = useState<number | null>(() => {
    if (state.preferredNeighbourhoodId !== undefined) {
      return state.preferredNeighbourhoodId;
    }
    return null;
  });
  const [showComparisonMap, setShowComparisonMap] = useState<boolean>(true);
  const [hoveredAreaId, setHoveredAreaId] = useState<number | null>(null);

  // Sync cleanly when a saved plan is restored or fresh journey starts
  useEffect(() => {
    const source =
      state.shortlistedIds !== undefined
        ? state.shortlistedIds
        : state.sel || [];
    setShortlistedIds(
      source
        .filter((id) => scoredNeighbourhoods.some((n) => n.i === id))
        .slice(0, MAX_SHORTLIST)
    );
    setPreferredId(
      state.preferredNeighbourhoodId !== undefined
        ? state.preferredNeighbourhoodId
        : null
    );
  }, [state.journeyStartedAt]);

  const comparedEntries = useMemo<ComparedEntry[]>(() => {
    return shortlistedIds
      .map((id) => scoredNeighbourhoods.find((n) => n.i === id))
      .filter((n): n is ScoredNeighbourhood => Boolean(n))
      .map((area) => {
        // Neighbourhood comparison evaluates each area on its own baseline (no single-area rent override/applied scenario)
        const areaFinancials = computeRelocationFinancials(
          { ...state, ov: {}, appliedScenario: null },
          area,
          { forceBaseline: true }
        );
        const moving = areaFinancials.baseline.movingCosts;
        const commuteMin =
          areaFinancials.baseline.commuteEstimate.durationApplicable &&
          Number.isFinite(areaFinancials.commute.effectiveMin)
            ? areaFinancials.commute.effectiveMin
            : null;
        const roadKm = Number.isFinite(areaFinancials.commute.roadKm)
          ? areaFinancials.commute.roadKm
          : null;
        const savingsRate = areaFinancials.baseline.core.projectedSavingsRate;

        return {
          area,
          shortName: area.a[0].split('·')[0].trim(),
          moving,
          commuteMin,
          roadKm,
          savingsRate,
          hasLiveRoute: areaFinancials.commute.hasValidRoute,
        };
      });
  }, [shortlistedIds, scoredNeighbourhoods, state]);

  const wins = useMemo(() => {
    return {
      lowestRent: getWinningIds(comparedEntries, (e) => e.area.x.e.rent, 'min'),
      shortestCommute: getWinningIds(comparedEntries, (e) => e.commuteMin, 'min'),
      lowestUpfront: getWinningIds(comparedEntries, (e) => e.moving.totalDay1CashRequired, 'min'),
      highestSavings: getWinningIds(comparedEntries, (e) => e.area.monthlySurplus, 'max'),
      highestRate: getWinningIds(comparedEntries, (e) => e.savingsRate, 'max'),
    };
  }, [comparedEntries]);

  const preferredEntry = useMemo(
    () =>
      preferredId !== null
        ? comparedEntries.find((e) => e.area.i === preferredId) || null
        : null,
    [preferredId, comparedEntries]
  );

  const persist = (nextShortlist: number[], nextPreferred: number | null) => {
    const nextSel =
      nextPreferred !== null
        ? [nextPreferred, ...nextShortlist.filter((id) => id !== nextPreferred)].slice(0, MAX_SHORTLIST)
        : nextShortlist.slice(0, MAX_SHORTLIST);
    onUpdateState({
      shortlistedIds: nextShortlist,
      preferredNeighbourhoodId: nextPreferred,
      sel: nextSel,
    });
  };

  const handleRemove = (id: number) => {
    const nextShortlist = shortlistedIds.filter((x) => x !== id);
    const nextPreferred = preferredId === id ? null : preferredId;
    setShortlistedIds(nextShortlist);
    setPreferredId(nextPreferred);
    persist(nextShortlist, nextPreferred);
  };

  const handleSelectPreferred = (id: number) => {
    setPreferredId(id);
    persist(shortlistedIds, id);
  };

  const handleModifyShortlist = () => {
    persist(shortlistedIds, preferredId);
    onNavigate(7);
  };

  const handleContinue = () => {
    if (!preferredEntry) return;
    const id = preferredEntry.area.i;
    onUpdateState({
      shortlistedIds,
      preferredNeighbourhoodId: id,
      lastDiscoveryStep: 8,
      sel: [id, ...shortlistedIds.filter((x) => x !== id)].slice(0, MAX_SHORTLIST),
      st: Math.max(state.st || 0, 5),
    });
    onNavigate(9);
  };

  const hasEnoughToCompare = comparedEntries.length >= MIN_COMPARE;
  const transportLabel = TRANSPORT_LABELS[state.tr] || 'Commute';
  const gridTemplateCols =
    comparedEntries.length === 2
      ? 'minmax(200px, 240px) repeat(2, minmax(220px, 1fr))'
      : 'minmax(200px, 230px) repeat(3, minmax(210px, 1fr))';

  return (
    <div className="ww-scope w-full min-h-screen bg-[var(--ww-bg,#FFFFFF)] text-[var(--ww-text-primary,#162117)] flex flex-col overflow-x-clip">
      <AssessmentHeader
        currentStep={6}
        totalSteps={9}
        stepLabel="Neighbourhood comparison"
        onLogoClick={() => onNavigate(1)}
        onSavedPlansClick={() => onNavigate(12)}
      />

      {/* Preferred Neighbourhood Confirmation Banner (06.03) */}
      {preferredEntry && (
        <div
          role="status"
          aria-live="polite"
          className="w-full bg-[var(--ww-lime-soft,#ECF9E0)] border-b border-[var(--ww-forest,#163300)]/20"
        >
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 lg:px-10 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-[13.5px] text-[var(--ww-forest,#163300)] min-w-0">
              <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden="true" />
              <span className="truncate">
                Preferred neighbourhood selected:{' '}
                <strong className="font-semibold">{preferredEntry.shortName}</strong>{' '}
                <span className="tabular-nums text-[var(--ww-forest,#163300)]/85">
                  ({formatINR(preferredEntry.area.x.e.rent)}/month
                  {preferredEntry.commuteMin !== null
                    ? ` · approximately ${preferredEntry.commuteMin}-minute commute`
                    : ''}
                  )
                </span>
              </span>
            </div>

            <button
              type="button"
              onClick={handleContinue}
              className="h-9 px-5 rounded-full bg-[var(--ww-forest,#163300)] hover:bg-[#1E4400] text-white text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)] focus-visible:ring-offset-1"
            >
              <span>Continue to Financial Analysis</span>
              <ArrowRight className="w-3.5 h-3.5" strokeWidth={2} />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-5 sm:px-8 lg:px-10 py-8 sm:py-10">
        {/* Page Introduction */}
        <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6">
          <div className="max-w-[580px]">
            <h1 className="text-[30px] sm:text-[34px] lg:text-[36px] font-bold tracking-[-0.03em] leading-[1.12] text-[var(--ww-forest,#163300)]">
              Which neighbourhood works best for you?
            </h1>
            <p className="mt-2.5 text-[15px] leading-[1.5] text-[var(--ww-text-secondary,#626B60)]">
              Compare housing costs, commute and potential savings before choosing where to live.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <span className="text-[12.5px] text-[var(--ww-text-secondary,#626B60)]">
              All financial and commute values are estimates.
            </span>
            <button
              type="button"
              onClick={handleModifyShortlist}
              className="h-9 px-4 rounded-full border border-[#D5DBD2] hover:border-[#9CA698] bg-white hover:bg-[var(--ww-surface-secondary,#F4F5F0)] text-[13px] font-medium text-[var(--ww-text-primary,#162117)] inline-flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--ww-text-secondary,#626B60)]" strokeWidth={1.9} />
              <span>Modify shortlist</span>
            </button>
          </div>
        </header>

        {/* Insufficient Shortlist State */}
        {!hasEnoughToCompare ? (
          <div className="rounded-[14px] border border-[var(--ww-border,#EAEDE8)] bg-[var(--ww-surface-secondary,#F4F5F0)] px-6 py-14 text-center space-y-4">
            <h2 className="text-[18px] font-semibold text-[var(--ww-forest,#163300)]">
              {comparedEntries.length === 1
                ? 'Add one more neighbourhood to compare'
                : 'Select at least two neighbourhoods to compare'}
            </h2>
            <p className="text-[14px] text-[var(--ww-text-secondary,#626B60)] max-w-[460px] mx-auto leading-[1.5]">
              {comparedEntries.length === 1
                ? `${comparedEntries[0].shortName} is currently shortlisted. Return to Neighbourhood Discovery to bookmark one or two more areas for a side-by-side comparison.`
                : 'Bookmark 2 or 3 neighbourhoods in Neighbourhood Discovery to compare rent, commute, upfront cash, and projected monthly savings side by side.'}
            </p>
            <button
              type="button"
              onClick={handleModifyShortlist}
              className="h-11 px-6 rounded-full bg-[var(--ww-forest,#163300)] hover:bg-[#1E4400] text-white text-[14px] font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" strokeWidth={2} />
              <span>Return to Neighbourhood Discovery</span>
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Multi-route Spatial Comparison Map */}
            <section
              aria-label="Shortlisted neighbourhoods comparison map"
              className="rounded-[14px] border border-[var(--ww-border,#EAEDE8)] bg-white overflow-hidden"
            >
              <div className="px-5 py-3 flex items-center justify-between gap-3 border-b border-[var(--ww-border,#EAEDE8)] bg-[var(--ww-surface-secondary,#F4F5F0)]/60">
                <div className="flex items-center gap-2 min-w-0">
                  <MapIcon className="w-4 h-4 text-[var(--ww-forest,#163300)] shrink-0" strokeWidth={1.9} />
                  <span className="text-[13px] font-semibold text-[var(--ww-forest,#163300)] truncate">
                    Corridor map to {wpShortName}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowComparisonMap((prev) => !prev)}
                  className="text-[12.5px] font-semibold text-[var(--ww-forest,#163300)] hover:underline cursor-pointer shrink-0"
                >
                  {showComparisonMap ? 'Hide map' : 'Show map'}
                </button>
              </div>
              {showComparisonMap && (
                <div className="h-[300px] sm:h-[340px] w-full relative">
                  <DiscoveryMap
                    city={state.city}
                    workplace={currentWp}
                    neighbourhoods={comparedEntries.map((e) => e.area)}
                    comparisonAreas={comparedEntries.map((e) => e.area)}
                    mode="compare"
                    expandedId={null}
                    preferredId={preferredId}
                    hoveredId={hoveredAreaId}
                    shortlistedIds={shortlistedIds}
                    isExpandedView={false}
                    onToggleExpandView={() => {}}
                    onMarkerClick={(id) => handleSelectPreferred(id)}
                    onMarkerHover={setHoveredAreaId}
                    onRouteLoaded={onRouteLoaded}
                    routeMap={routeMap}
                    showExpandControl={false}
                    showPopup={false}
                  />
                </div>
              )}
            </section>

            {/* Side-by-Side Comparison Matrix (horizontal scroll strictly contained on mobile/tablet) */}
            <div className="rounded-[14px] border border-[var(--ww-border,#EAEDE8)] bg-white overflow-x-auto">
              <div className="w-full" style={{ minWidth: comparedEntries.length === 2 ? '640px' : '840px' }}>
              {/* Column Headers Row */}
              <div
                className="grid border-b border-[var(--ww-border,#EAEDE8)]"
                style={{ gridTemplateColumns: gridTemplateCols }}
              >
                <div className="sticky left-0 z-10 bg-white border-r border-[var(--ww-border,#EAEDE8)] p-5 flex flex-col justify-between gap-4">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ww-text-secondary,#626B60)]">
                    Comparison criteria
                  </span>
                  <span className="text-[12.5px] text-[var(--ww-text-secondary,#626B60)]">
                    Comparing {comparedEntries.length} shortlisted {comparedEntries.length === 1 ? 'area' : 'areas'}
                  </span>
                </div>

                {comparedEntries.map((entry, entryIdx) => {
                  const isPreferred = preferredId === entry.area.i;
                  const routeToken = COMPARISON_ROUTE_PALETTE[entryIdx % COMPARISON_ROUTE_PALETTE.length];
                  const summary = buildRecommendationSummary(entry, {
                    lowestRent: wins.lowestRent.ids,
                    shortestCommute: wins.shortestCommute.ids,
                    highestSavings: wins.highestSavings.ids,
                    lowestUpfront: wins.lowestUpfront.ids,
                  });

                  return (
                    <div
                      key={entry.area.i}
                      onMouseEnter={() => setHoveredAreaId(entry.area.i)}
                      onMouseLeave={() => setHoveredAreaId(null)}
                      className={`p-5 border-r border-[var(--ww-border,#EAEDE8)] last:border-r-0 flex flex-col justify-between gap-4 transition-colors ${
                        isPreferred
                          ? 'bg-[var(--ww-lime-soft,#ECF9E0)]/70 shadow-[inset_0_3px_0_0_#163300]'
                          : hoveredAreaId === entry.area.i
                          ? 'bg-[var(--ww-surface-secondary,#F4F5F0)]/55'
                          : 'bg-white'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-3 h-3 rounded-full shrink-0"
                              style={{ backgroundColor: routeToken.color }}
                              title={`Map route colour (${routeToken.patternLabel})`}
                              aria-hidden="true"
                            />
                            <h2 className="text-[17px] font-semibold text-[var(--ww-text-primary,#162117)] leading-snug">
                              {entry.shortName}
                            </h2>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemove(entry.area.i)}
                            className="text-[12px] text-[var(--ww-text-secondary,#626B60)] hover:text-[#B42318] underline underline-offset-2 shrink-0 cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40 rounded"
                          >
                            Remove
                          </button>
                        </div>
                        <p className="mt-1 text-[12.5px] text-[var(--ww-text-secondary,#626B60)] leading-snug">
                          {summary}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSelectPreferred(entry.area.i)}
                        className={`w-full h-9 px-4 rounded-full text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)] focus-visible:ring-offset-1 ${
                          isPreferred
                            ? 'bg-[var(--ww-forest,#163300)] text-white'
                            : 'bg-white border border-[#D5DBD2] hover:border-[var(--ww-forest,#163300)] text-[var(--ww-text-primary,#162117)] hover:bg-[var(--ww-surface-secondary,#F4F5F0)]'
                        }`}
                      >
                        {isPreferred ? (
                          <>
                            <Check className="w-3.5 h-3.5" strokeWidth={2.4} />
                            <span>Selected</span>
                          </>
                        ) : (
                          <span>Select {entry.shortName}</span>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* SECTION 1: HOUSING (ESTIMATES) */}
              <div className="bg-[var(--ww-surface-secondary,#F4F5F0)] px-5 py-2.5 border-b border-[var(--ww-border,#EAEDE8)] text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ww-forest,#163300)]">
                Housing (estimates)
              </div>

              {/* Row: Estimated monthly rent */}
              <div
                className="grid border-b border-[var(--ww-border,#EAEDE8)]"
                style={{ gridTemplateColumns: gridTemplateCols }}
              >
                <div className="sticky left-0 z-10 bg-white border-r border-[var(--ww-border,#EAEDE8)] px-5 py-4 flex flex-col justify-center">
                  <span className="text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)]">
                    Estimated monthly rent
                  </span>
                  <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)] mt-0.5">
                    Recurring monthly housing cost
                  </span>
                </div>
                {comparedEntries.map((entry) => {
                  const isWin = wins.lowestRent.ids.has(entry.area.i);
                  return (
                    <div
                      key={entry.area.i}
                      className={`px-5 py-4 border-r border-[var(--ww-border,#EAEDE8)] last:border-r-0 flex items-center justify-between gap-2 ${
                        isWin ? 'bg-[#F3F8EE]' : ''
                      }`}
                    >
                      <span className="text-[14px] font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                        {formatINR(entry.area.x.e.rent)} / mo
                      </span>
                      {isWin && (
                        <span className="px-2 py-0.5 rounded-full bg-[#E6EFE0] text-[var(--ww-forest,#163300)] text-[11px] font-medium whitespace-nowrap">
                          {wins.lowestRent.isTie ? 'Tied lowest' : 'Lowest rent'}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Row: Refundable security deposit */}
              <div
                className="grid border-b border-[var(--ww-border,#EAEDE8)]"
                style={{ gridTemplateColumns: gridTemplateCols }}
              >
                <div className="sticky left-0 z-10 bg-white border-r border-[var(--ww-border,#EAEDE8)] px-5 py-4 flex flex-col justify-center">
                  <span className="text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)]">
                    Refundable security deposit
                  </span>
                  <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)] mt-0.5">
                    Returned at end of lease (est.)
                  </span>
                </div>
                {comparedEntries.map((entry) => (
                  <div
                    key={entry.area.i}
                    className="px-5 py-4 border-r border-[var(--ww-border,#EAEDE8)] last:border-r-0 flex flex-col justify-center"
                  >
                    <span className="text-[14px] font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                      {formatINR(entry.moving.securityDeposit)}{' '}
                      <span className="font-medium text-[var(--ww-text-secondary,#626B60)]">
                        ({entry.moving.depositMonths} mo)
                      </span>
                    </span>
                    <span className="text-[11.5px] text-[var(--ww-text-secondary,#626B60)] mt-0.5 tabular-nums">
                      + {formatINR(entry.moving.refundableUtilityDeposit)} utility deposit (refundable)
                    </span>
                  </div>
                ))}
              </div>

              {/* Row: Brokerage and setup costs */}
              <div
                className="grid border-b border-[var(--ww-border,#EAEDE8)]"
                style={{ gridTemplateColumns: gridTemplateCols }}
              >
                <div className="sticky left-0 z-10 bg-white border-r border-[var(--ww-border,#EAEDE8)] px-5 py-4 flex flex-col justify-center">
                  <span className="text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)]">
                    Brokerage and setup costs
                  </span>
                  <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)] mt-0.5">
                    Non-refundable one-time expense (est.)
                  </span>
                </div>
                {comparedEntries.map((entry) => (
                  <div
                    key={entry.area.i}
                    className="px-5 py-4 border-r border-[var(--ww-border,#EAEDE8)] last:border-r-0 flex flex-col justify-center"
                  >
                    <span className="text-[14px] font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                      {formatINR(entry.moving.totalNonRecoverableCost)} total
                    </span>
                    <span className="text-[11.5px] text-[var(--ww-text-secondary,#626B60)] mt-0.5 tabular-nums">
                      {formatINR(entry.moving.brokerageFee)} brokerage · {formatINR(entry.moving.initialSetupReserve)} setup · {formatINR(entry.moving.moversPackers + entry.moving.travelAndTransit)} moving
                    </span>
                  </div>
                ))}
              </div>

              {/* SECTION 2: COMMUTE (ESTIMATES) */}
              <div className="bg-[var(--ww-surface-secondary,#F4F5F0)] px-5 py-2.5 border-b border-[var(--ww-border,#EAEDE8)] text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ww-forest,#163300)]">
                Commute (estimates)
              </div>

              {/* Row: Estimated one-way travel time */}
              <div
                className="grid border-b border-[var(--ww-border,#EAEDE8)]"
                style={{ gridTemplateColumns: gridTemplateCols }}
              >
                <div className="sticky left-0 z-10 bg-white border-r border-[var(--ww-border,#EAEDE8)] px-5 py-4 flex flex-col justify-center">
                  <span className="text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)]">
                    Estimated one-way travel time
                  </span>
                  <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)] mt-0.5">
                    Peak-hour road-driving estimate
                  </span>
                </div>
                {comparedEntries.map((entry) => {
                  const isWin = wins.shortestCommute.ids.has(entry.area.i);
                  return (
                    <div
                      key={entry.area.i}
                      className={`px-5 py-4 border-r border-[var(--ww-border,#EAEDE8)] last:border-r-0 flex items-center justify-between gap-2 ${
                        isWin ? 'bg-[#F3F8EE]' : ''
                      }`}
                    >
                      <span className="text-[14px] font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                        {entry.commuteMin !== null
                          ? `~${entry.commuteMin} min`
                          : state.officeDaysPerWeek === 0
                          ? 'Remote (N/A)'
                          : 'Unavailable'}
                      </span>
                      {isWin && (
                        <span className="px-2 py-0.5 rounded-full bg-[#E6EFE0] text-[var(--ww-forest,#163300)] text-[11px] font-medium whitespace-nowrap">
                          {wins.shortestCommute.isTie ? 'Tied shortest' : 'Shortest commute'}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Row: Distance from workplace */}
              <div
                className="grid border-b border-[var(--ww-border,#EAEDE8)]"
                style={{ gridTemplateColumns: gridTemplateCols }}
              >
                <div className="sticky left-0 z-10 bg-white border-r border-[var(--ww-border,#EAEDE8)] px-5 py-4 flex flex-col justify-center">
                  <span className="text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)]">
                    Distance from workplace
                  </span>
                  <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)] mt-0.5">
                    Road distance to {wpShortName}
                  </span>
                </div>
                {comparedEntries.map((entry) => (
                  <div
                    key={entry.area.i}
                    className="px-5 py-4 border-r border-[var(--ww-border,#EAEDE8)] last:border-r-0 flex items-center"
                  >
                    <span className="text-[14px] font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                      {entry.roadKm !== null
                        ? `${entry.roadKm} km${entry.hasLiveRoute ? '' : ' (est.)'}`
                        : 'Unavailable'}
                    </span>
                  </div>
                ))}
              </div>

              {/* Row: Preferred transport mode */}
              <div
                className="grid border-b border-[var(--ww-border,#EAEDE8)]"
                style={{ gridTemplateColumns: gridTemplateCols }}
              >
                <div className="sticky left-0 z-10 bg-white border-r border-[var(--ww-border,#EAEDE8)] px-5 py-4 flex flex-col justify-center">
                  <span className="text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)]">
                    Preferred transport mode
                  </span>
                  <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)] mt-0.5">
                    Selected in Step 4
                  </span>
                </div>
                {comparedEntries.map((entry) => (
                  <div
                    key={entry.area.i}
                    className="px-5 py-4 border-r border-[var(--ww-border,#EAEDE8)] last:border-r-0 flex flex-col justify-center"
                  >
                    <span className="text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)]">
                      {transportLabel}
                    </span>
                    <span className="text-[11.5px] text-[var(--ww-text-secondary,#626B60)] mt-0.5 tabular-nums">
                      ~{formatINR(entry.area.x.e.trans)} / mo est.
                    </span>
                  </div>
                ))}
              </div>

              {/* SECTION 3: FINANCIAL IMPACT (ESTIMATES) */}
              <div className="bg-[var(--ww-surface-secondary,#F4F5F0)] px-5 py-2.5 border-b border-[var(--ww-border,#EAEDE8)] text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ww-forest,#163300)]">
                Financial impact (estimates)
              </div>

              {/* Row: Total upfront cash requirement */}
              <div
                className="grid border-b border-[var(--ww-border,#EAEDE8)]"
                style={{ gridTemplateColumns: gridTemplateCols }}
              >
                <div className="sticky left-0 z-10 bg-white border-r border-[var(--ww-border,#EAEDE8)] px-5 py-4 flex flex-col justify-center">
                  <span className="text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)]">
                    Total upfront cash requirement
                  </span>
                  <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)] mt-0.5">
                    Refundable deposits + non-refundable moving costs
                  </span>
                </div>
                {comparedEntries.map((entry) => {
                  const isWin = wins.lowestUpfront.ids.has(entry.area.i);
                  return (
                    <div
                      key={entry.area.i}
                      className={`px-5 py-4 border-r border-[var(--ww-border,#EAEDE8)] last:border-r-0 flex flex-col justify-center gap-1 ${
                        isWin ? 'bg-[#F3F8EE]' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[14px] font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                          {formatINR(entry.moving.totalDay1CashRequired)}
                        </span>
                        {isWin && (
                          <span className="px-2 py-0.5 rounded-full bg-[#E6EFE0] text-[var(--ww-forest,#163300)] text-[11px] font-medium whitespace-nowrap">
                            {wins.lowestUpfront.isTie ? 'Tied lowest' : 'Lowest upfront'}
                          </span>
                        )}
                      </div>
                      <span className="text-[11.5px] text-[var(--ww-text-secondary,#626B60)] tabular-nums">
                        {formatINR(entry.moving.totalRecoverableCapital)} refundable · {formatINR(entry.moving.totalNonRecoverableCost)} non-refundable
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Row: Estimated monthly living expenses */}
              <div
                className="grid border-b border-[var(--ww-border,#EAEDE8)]"
                style={{ gridTemplateColumns: gridTemplateCols }}
              >
                <div className="sticky left-0 z-10 bg-white border-r border-[var(--ww-border,#EAEDE8)] px-5 py-4 flex flex-col justify-center">
                  <span className="text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)]">
                    Estimated monthly living expenses
                  </span>
                  <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)] mt-0.5">
                    Rent, commute, food, utilities &amp; lifestyle
                  </span>
                </div>
                {comparedEntries.map((entry) => (
                  <div
                    key={entry.area.i}
                    className="px-5 py-4 border-r border-[var(--ww-border,#EAEDE8)] last:border-r-0 flex items-center"
                  >
                    <span className="text-[14px] font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                      {formatINR(entry.area.x.tot)} / mo
                    </span>
                  </div>
                ))}
              </div>

              {/* Row: Projected monthly savings */}
              <div
                className="grid border-b border-[var(--ww-border,#EAEDE8)]"
                style={{ gridTemplateColumns: gridTemplateCols }}
              >
                <div className="sticky left-0 z-10 bg-white border-r border-[var(--ww-border,#EAEDE8)] px-5 py-4 flex flex-col justify-center">
                  <span className="text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)]">
                    Projected monthly savings
                  </span>
                  <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)] mt-0.5">
                    After estimated living expenses &amp; commitments
                  </span>
                </div>
                {comparedEntries.map((entry) => {
                  const isWin = wins.highestSavings.ids.has(entry.area.i);
                  const isNegative = entry.area.monthlySurplus < 0;
                  return (
                    <div
                      key={entry.area.i}
                      className={`px-5 py-4 border-r border-[var(--ww-border,#EAEDE8)] last:border-r-0 flex items-center justify-between gap-2 ${
                        isWin ? 'bg-[#F3F8EE]' : ''
                      }`}
                    >
                      <span
                        className={`text-[14px] font-semibold tabular-nums whitespace-nowrap ${
                          isNegative ? 'text-[#B42318]' : 'text-[var(--ww-text-primary,#162117)]'
                        }`}
                      >
                        {formatSignedINR(entry.area.monthlySurplus)} / mo
                      </span>
                      {isWin && (
                        <span className="px-2 py-0.5 rounded-full bg-[#E6EFE0] text-[var(--ww-forest,#163300)] text-[11px] font-medium whitespace-nowrap">
                          {wins.highestSavings.isTie ? 'Tied highest' : 'Highest savings'}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Row: Estimated savings rate */}
              <div
                className="grid border-b border-[var(--ww-border,#EAEDE8)]"
                style={{ gridTemplateColumns: gridTemplateCols }}
              >
                <div className="sticky left-0 z-10 bg-white border-r border-[var(--ww-border,#EAEDE8)] px-5 py-4 flex flex-col justify-center">
                  <span className="text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)]">
                    Estimated savings rate
                  </span>
                  <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)] mt-0.5">
                    Share of monthly take-home saved
                  </span>
                </div>
                {comparedEntries.map((entry) => {
                  const isWin = wins.highestRate.ids.has(entry.area.i);
                  const isNegative = entry.savingsRate !== null && entry.savingsRate < 0;
                  return (
                    <div
                      key={entry.area.i}
                      className={`px-5 py-4 border-r border-[var(--ww-border,#EAEDE8)] last:border-r-0 flex items-center justify-between gap-2 ${
                        isWin ? 'bg-[#F3F8EE]' : ''
                      }`}
                    >
                      <span
                        className={`text-[14px] font-semibold tabular-nums whitespace-nowrap ${
                          isNegative ? 'text-[#B42318]' : 'text-[var(--ww-text-primary,#162117)]'
                        }`}
                      >
                        {formatDisplayRate(entry.savingsRate)}
                      </span>
                      {isWin && (
                        <span className="px-2 py-0.5 rounded-full bg-[#E6EFE0] text-[var(--ww-forest,#163300)] text-[11px] font-medium whitespace-nowrap">
                          {wins.highestRate.isTie ? 'Tied highest' : 'Highest rate'}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* SECTION 4: DECISION SUPPORT */}
              <div className="bg-[var(--ww-surface-secondary,#F4F5F0)] px-5 py-2.5 border-b border-[var(--ww-border,#EAEDE8)] text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ww-forest,#163300)]">
                Decision support
              </div>

              {/* Row: Key trade-off */}
              <div
                className="grid"
                style={{ gridTemplateColumns: gridTemplateCols }}
              >
                <div className="sticky left-0 z-10 bg-white border-r border-[var(--ww-border,#EAEDE8)] px-5 py-5 flex flex-col justify-start">
                  <span className="text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)]">
                    Key trade-off
                  </span>
                  <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)] mt-0.5">
                    What you gain vs. what you give up
                  </span>
                </div>
                {comparedEntries.map((entry) => (
                  <div
                    key={entry.area.i}
                    className="px-5 py-5 border-r border-[var(--ww-border,#EAEDE8)] last:border-r-0 text-[13px] leading-[1.5] text-[var(--ww-text-secondary,#626B60)]"
                  >
                    {buildKeyTradeOff(entry, comparedEntries)}
                  </div>
                ))}
              </div>
            </div>
          </div>
          </div>
        )}
      </main>

      {/* Properly Anchored Footer Navigation (never overlaps comparison rows) */}
      <footer className="mt-auto w-full bg-white border-t border-[var(--ww-border,#EAEDE8)]">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8 lg:px-10 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleModifyShortlist}
            className="h-[44px] px-5 rounded-full border border-[#D5DBD2] hover:border-[#9CA698] bg-white hover:bg-[var(--ww-surface-secondary,#F4F5F0)] text-[14px] font-medium text-[var(--ww-text-primary,#162117)] inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.85} />
            <span>Back to discovery</span>
          </button>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4">
            <span className="text-[13px] text-[var(--ww-text-secondary,#626B60)] text-center sm:text-right">
              {preferredEntry
                ? `Selected: ${preferredEntry.shortName}`
                : 'Select a neighbourhood to continue.'}
            </span>
            <button
              type="button"
              onClick={handleContinue}
              disabled={!preferredEntry}
              className={`h-[44px] px-7 rounded-full inline-flex items-center justify-center gap-2 text-[14px] font-semibold whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)] focus-visible:ring-offset-2 ${
                preferredEntry
                  ? 'bg-[var(--ww-forest,#163300)] hover:bg-[#1E4400] text-white cursor-pointer'
                  : 'bg-[#E5E8E2] text-[var(--ww-text-secondary,#626B60)] cursor-not-allowed'
              }`}
            >
              <span>Continue to Financial Analysis</span>
              <ArrowRight className="w-4 h-4" strokeWidth={2} />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
