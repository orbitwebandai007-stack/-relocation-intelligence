import React, { useMemo, useState } from 'react';
import {
  ILLUSTRATIVE_MOVE,
  ILLUSTRATIVE_DERIVED,
  LOCALITY_PREVIEWS,
  computeIllustrativeScenario,
  formatLandingINR,
} from './landingData';

/**
 * Hero overlapping assessment summary card (illustrative Lucknow -> Bengaluru example).
 */
export const HeroAssessmentCard: React.FC = () => {
  const m = ILLUSTRATIVE_MOVE;
  const d = ILLUSTRATIVE_DERIVED;

  return (
    <div className="w-full max-w-[900px] mx-auto bg-white rounded-[20px] border border-[var(--ww-border,#EAEDE8)] shadow-[0_18px_40px_-18px_rgba(22,51,0,0.16)] overflow-hidden">
      {/* Top Strip */}
      <div className="px-5 sm:px-7 py-4 border-b border-[var(--ww-border,#EAEDE8)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[var(--ww-lime,#9FE870)] text-[var(--ww-forest,#163300)] text-[11.5px] font-semibold leading-none whitespace-nowrap">
            Financially favourable
          </span>
          <span className="text-[14px] sm:text-[15px] font-semibold text-[var(--ww-text-primary,#162117)] whitespace-nowrap">
            {m.origin} <span className="text-[var(--ww-text-secondary,#626B60)] font-normal mx-1">→</span> {m.destination}
          </span>
        </div>

        <div className="flex items-center gap-3 text-[12px] text-[var(--ww-text-secondary,#626B60)] tabular-nums whitespace-nowrap">
          <span>Illustrative example</span>
          <span className="text-[#CBD1C8]" aria-hidden="true">·</span>
          <span className="font-medium text-[var(--ww-text-primary,#162117)]">
            ₹{m.currentCtcLpa} LPA → ₹{m.offerCtcLpa} LPA
          </span>
        </div>
      </div>

      {/* Three Metric Columns */}
      <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--ww-border,#EAEDE8)]">
        <div className="px-5 sm:px-7 py-5 sm:py-6">
          <p className="text-[11.5px] text-[var(--ww-text-secondary,#626B60)]">
            Est. additional monthly savings
          </p>
          <p className="mt-1.5 text-[28px] sm:text-[32px] font-bold tracking-[-0.03em] leading-none text-[var(--ww-forest,#163300)] tabular-nums">
            +{formatLandingINR(d.savingsDelta)}
          </p>
          <p className="mt-2 text-[11.5px] text-[var(--ww-text-secondary,#626B60)] tabular-nums">
            {formatLandingINR(d.currentSavings)} → {formatLandingINR(d.offerSavings)} / mo ({d.offerSavingsRatePct}% rate)
          </p>
        </div>

        <div className="px-5 sm:px-7 py-5 sm:py-6">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--ww-text-secondary,#626B60)]">
            Housing &amp; commute
          </p>
          <p className="mt-2 text-[15px] font-semibold text-[var(--ww-text-primary,#162117)]">
            {m.featuredLocality} · {m.featuredHousing}
          </p>
          <p className="mt-1 text-[12px] leading-[1.45] text-[var(--ww-text-secondary,#626B60)] tabular-nums">
            {formatLandingINR(m.featuredRent)}/mo rent · {m.featuredCommute}
          </p>
        </div>

        <div className="px-5 sm:px-7 py-5 sm:py-6">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--ww-text-secondary,#626B60)]">
            Relocation readiness
          </p>
          <p className="mt-2 text-[15px] font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums">
            {formatLandingINR(d.totalUpfront)} upfront
          </p>
          <p className="mt-1 text-[12px] leading-[1.45] text-[var(--ww-text-secondary,#626B60)] tabular-nums">
            {formatLandingINR(d.depositLock)} refundable deposit · ~{d.setupRecoveryMonths} mo setup recovery
          </p>
        </div>
      </div>
    </div>
  );
};

/**
 * Problem Framing comparison bars showing nominal CTC hike vs actual savings growth.
 */
export const ProblemComparisonBars: React.FC = () => {
  const m = ILLUSTRATIVE_MOVE;
  const d = ILLUSTRATIVE_DERIVED;
  const actualBarWidth = Math.round((d.savingsGrowthPct / d.ctcGrowthPct) * 100);

  return (
    <div className="mt-8 rounded-[16px] bg-[var(--ww-surface-secondary,#F4F5F0)] border border-[var(--ww-border,#EAEDE8)] p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[var(--ww-border,#EAEDE8)]">
        <span className="text-[12.5px] font-semibold text-[var(--ww-text-primary,#162117)]">
          Illustrative {m.origin} → {m.destination} offer
        </span>
        <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)] tabular-nums">
          ₹{m.currentCtcLpa} LPA → ₹{m.offerCtcLpa} LPA
        </span>
      </div>

      <div className="mt-5 space-y-5">
        <div>
          <div className="flex items-center justify-between gap-3 text-[12.5px] mb-2">
            <span className="text-[var(--ww-text-secondary,#626B60)]">Headline CTC growth</span>
            <span className="font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums">
              +{d.ctcGrowthPct}%
            </span>
          </div>
          <div className="w-full h-[9px] rounded-full bg-[#E3E7E0] overflow-hidden">
            <div className="h-full w-full rounded-full bg-[var(--ww-forest,#163300)]" />
          </div>
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] mb-2">
            <span className="text-[var(--ww-text-secondary,#626B60)]">
              Actual monthly savings growth
            </span>
            <span className="font-semibold text-[#B45309] tabular-nums">
              +{d.savingsGrowthPct}% after rent &amp; commute
            </span>
          </div>
          <div className="w-full h-[9px] rounded-full bg-[#E3E7E0] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#C46A1A]"
              style={{ width: `${actualBarWidth}%` }}
            />
          </div>
        </div>
      </div>

      <p className="mt-4 text-[11.5px] text-[var(--ww-text-secondary,#626B60)] tabular-nums">
        Illustrative estimate: monthly savings move from {formatLandingINR(d.currentSavings)} to{' '}
        {formatLandingINR(d.offerSavings)} (+{formatLandingINR(d.savingsDelta)}/mo).
      </p>
    </div>
  );
};

/**
 * Interactive Neighbourhood Discovery preview card + schematic corridor map.
 */
export const NeighbourhoodDiscoveryPreview: React.FC = () => {
  const [activeRank, setActiveRank] = useState<number>(1);
  const activeLocality =
    LOCALITY_PREVIEWS.find((item) => item.rank === activeRank) || LOCALITY_PREVIEWS[0];

  return (
    <div className="w-full rounded-[20px] bg-white border border-[var(--ww-border,#EAEDE8)] shadow-[0_14px_34px_-18px_rgba(22,51,0,0.12)] p-4 sm:p-5">
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-stretch">
        {/* Ranked Locality Stack */}
        <div className="sm:col-span-6 flex flex-col gap-2.5">
          {LOCALITY_PREVIEWS.map((item) => {
            const isActive = item.rank === activeRank;
            return (
              <button
                key={item.name}
                type="button"
                onClick={() => setActiveRank(item.rank)}
                className={`w-full text-left rounded-[14px] p-3.5 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/45 ${
                  isActive
                    ? 'bg-[var(--ww-lime-soft,#ECF9E0)]/75 border-[1.5px] border-[var(--ww-forest,#163300)]'
                    : 'bg-white border border-[var(--ww-border,#EAEDE8)] hover:border-[#C9D0C6]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums ${
                        isActive
                          ? 'bg-[var(--ww-forest,#163300)] text-[var(--ww-lime,#9FE870)]'
                          : 'bg-[var(--ww-surface-secondary,#F4F5F0)] text-[var(--ww-text-secondary,#626B60)]'
                      }`}
                    >
                      {item.rank}
                    </span>
                    <span className="text-[13.5px] font-semibold text-[var(--ww-text-primary,#162117)] truncate">
                      {item.name}
                    </span>
                  </div>
                  <span className="text-[11.5px] font-semibold text-[var(--ww-forest,#163300)] tabular-nums whitespace-nowrap">
                    {formatLandingINR(item.rent)}/mo
                  </span>
                </div>

                {isActive ? (
                  <div className="mt-3 pt-2.5 border-t border-[var(--ww-forest,#163300)]/12 grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="block text-[var(--ww-text-secondary,#626B60)]">Commute</span>
                      <span className="font-medium text-[var(--ww-text-primary,#162117)]">
                        {item.commute}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[var(--ww-text-secondary,#626B60)]">Deposit (8 mo)</span>
                      <span className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums">
                        {formatLandingINR(item.deposit)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 pl-7 text-[11px] text-[var(--ww-text-secondary,#626B60)] tabular-nums">
                    {item.commute} · {item.mode}
                  </p>
                )}
              </button>
            );
          })}
        </div>

        {/* Minimal Schematic Corridor Map */}
        <div className="sm:col-span-6 relative rounded-[14px] bg-[#F7F8F4] border border-[var(--ww-border,#EAEDE8)] overflow-hidden min-h-[210px] flex items-center justify-center">
          <svg
            viewBox="0 0 220 200"
            className="w-full h-full"
            role="img"
            aria-label={`Illustrative corridor map showing ${activeLocality.name} connected to Outer Ring Road workplace`}
          >
            {/* Subtle street grid */}
            <g stroke="#E7EBE2" strokeWidth="1">
              <line x1="0" y1="45" x2="220" y2="45" />
              <line x1="0" y1="90" x2="220" y2="90" />
              <line x1="0" y1="135" x2="220" y2="135" />
              <line x1="50" y1="0" x2="50" y2="200" />
              <line x1="100" y1="0" x2="100" y2="200" />
              <line x1="150" y1="0" x2="150" y2="200" />
              <line x1="190" y1="0" x2="190" y2="200" />
            </g>

            {/* Green park & lake geometry */}
            <path d="M 18 22 Q 46 10 66 36 Q 52 60 22 50 Z" fill="#E3EEDF" />
            <ellipse cx="102" cy="158" rx="22" ry="12" fill="#DCE9EE" />

            {/* Arterial road / ORR curve */}
            <path
              d="M 152 10 L 152 104 L 118 112 L 50 162"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M 152 10 L 152 104 L 118 112 L 50 162"
              fill="none"
              stroke="#D5DDD2"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Active Corridor Route */}
            <path
              d={activeLocality.corridorPath}
              fill="none"
              stroke="#163300"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Inactive locality dots */}
            {LOCALITY_PREVIEWS.map((item) => {
              const isSelected = item.rank === activeRank;
              return (
                <g
                  key={item.name}
                  className="cursor-pointer"
                  onClick={() => setActiveRank(item.rank)}
                >
                  <circle
                    cx={item.mapX}
                    cy={item.mapY}
                    r={isSelected ? 10 : 6}
                    fill={isSelected ? '#163300' : '#FFFFFF'}
                    stroke="#163300"
                    strokeWidth={isSelected ? 2.5 : 1.5}
                  />
                  {isSelected ? (
                    <circle cx={item.mapX} cy={item.mapY} r={3.5} fill="#9FE870" />
                  ) : (
                    <text
                      x={item.mapX}
                      y={item.mapY + 3.2}
                      textAnchor="middle"
                      fontSize="7"
                      fontWeight="700"
                      fill="#163300"
                    >
                      {item.rank}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Workplace Marker (ORR) */}
            <rect
              x="130"
              y="70"
              width="44"
              height="20"
              rx="10"
              fill="#163300"
            />
            <text
              x="152"
              y="83"
              textAnchor="middle"
              fontSize="8.5"
              fontWeight="700"
              fill="#9FE870"
            >
              ORR
            </text>

            {/* Selected locality label */}
            <rect
              x={Math.min(Math.max(activeLocality.mapX - 42, 8), 124)}
              y={activeLocality.mapY > 125 ? activeLocality.mapY - 30 : activeLocality.mapY + 14}
              width="86"
              height="18"
              rx="9"
              fill="#FFFFFF"
              stroke="#163300"
              strokeWidth="1"
            />
            <text
              x={Math.min(Math.max(activeLocality.mapX + 1, 51), 167)}
              y={activeLocality.mapY > 125 ? activeLocality.mapY - 18 : activeLocality.mapY + 26}
              textAnchor="middle"
              fontSize="8"
              fontWeight="600"
              fill="#162117"
            >
              {activeLocality.name}
            </text>
          </svg>

          <span className="absolute bottom-2.5 right-3 text-[10px] text-[var(--ww-text-secondary,#626B60)]">
            Illustrative preview
          </span>
        </div>
      </div>
    </div>
  );
};

/**
 * Side-by-side Monthly Financial Comparison card with exact reconciled rupee arithmetic.
 */
export const FinancialComparisonPreview: React.FC = () => {
  const m = ILLUSTRATIVE_MOVE;
  const d = ILLUSTRATIVE_DERIVED;

  return (
    <div className="w-full rounded-[20px] bg-white border border-[var(--ww-border,#EAEDE8)] shadow-[0_14px_34px_-18px_rgba(22,51,0,0.12)] p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-[15.5px] font-semibold text-[var(--ww-text-primary,#162117)]">
            Monthly financial comparison
          </h3>
          <p className="text-[11.5px] text-[var(--ww-text-secondary,#626B60)] mt-0.5">
            Illustrative example · ₹{m.currentCtcLpa} LPA → ₹{m.offerCtcLpa} LPA
          </p>
        </div>
        <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[var(--ww-lime,#9FE870)] text-[var(--ww-forest,#163300)] text-[11.5px] font-semibold tabular-nums whitespace-nowrap">
          +{formatLandingINR(d.savingsDelta)} / mo
        </span>
      </div>

      <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        {/* Current City Column */}
        <div className="rounded-[14px] bg-[var(--ww-surface-secondary,#F4F5F0)] border border-[var(--ww-border,#EAEDE8)] p-4">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--ww-text-secondary,#626B60)]">
            Current · {m.origin}
          </p>
          <dl className="mt-3.5 space-y-2.5 text-[12.5px]">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--ww-text-secondary,#626B60)]">Monthly take-home</dt>
              <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums">
                {formatLandingINR(m.currentTakeHome)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--ww-text-secondary,#626B60)]">Living expenses</dt>
              <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums">
                {formatLandingINR(m.currentExpenses)}
              </dd>
            </div>
            <div className="pt-2.5 border-t border-[var(--ww-border-strong,#D5DBD2)] flex items-center justify-between gap-2">
              <dt className="font-medium text-[var(--ww-text-primary,#162117)]">Monthly savings</dt>
              <dd className="text-[15px] font-bold text-[var(--ww-text-primary,#162117)] tabular-nums">
                {formatLandingINR(d.currentSavings)}
              </dd>
            </div>
          </dl>
        </div>

        {/* Destination City Column */}
        <div className="rounded-[14px] bg-white border-[1.5px] border-[var(--ww-forest,#163300)] p-4">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--ww-forest,#163300)]">
            Projected · {m.destination}
          </p>
          <dl className="mt-3.5 space-y-2.5 text-[12.5px]">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--ww-text-secondary,#626B60)]">Monthly take-home</dt>
              <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums">
                {formatLandingINR(m.offerTakeHome)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--ww-text-secondary,#626B60)]">Living expenses</dt>
              <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums">
                {formatLandingINR(m.offerExpenses)}
              </dd>
            </div>
            <div className="pt-2.5 border-t border-[var(--ww-border,#EAEDE8)] flex items-center justify-between gap-2">
              <dt className="font-medium text-[var(--ww-text-primary,#162117)]">Monthly savings</dt>
              <dd className="text-[15px] font-bold text-[var(--ww-forest,#163300)] tabular-nums">
                {formatLandingINR(d.offerSavings)}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Upfront Relocation Costs Footer */}
      <div className="mt-4 pt-3.5 border-t border-[var(--ww-border,#EAEDE8)] flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <span className="text-[var(--ww-text-secondary,#626B60)]">
          Upfront relocation costs ({formatLandingINR(d.depositLock)} deposit +{' '}
          {formatLandingINR(m.movingSetupCost)} setup)
        </span>
        <span className="font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums">
          {formatLandingINR(d.totalUpfront)}
        </span>
      </div>
    </div>
  );
};

/**
 * Interactive What-If Scenarios preview with live 3-year cumulative savings SVG chart.
 */
export const WhatIfScenarioPreview: React.FC = () => {
  const [officeDays, setOfficeDays] = useState<3 | 5>(5);
  const [accommodation, setAccommodation] = useState<'1bhk' | 'shared'>('shared');
  const [escalationPct, setEscalationPct] = useState<5 | 8>(5);

  const projection = useMemo(
    () => computeIllustrativeScenario({ officeDays, accommodation, escalationPct }),
    [officeDays, accommodation, escalationPct]
  );

  // Build SVG polyline coordinates (viewBox 420 x 130)
  const chartMax = Math.max(
    projection.baselinePoints[3],
    projection.adjustedPoints[3],
    3200000
  );
  const xCoords = [12, 144, 276, 408];
  const yFor = (val: number) => 114 - Math.round((val / chartMax) * 96);

  const basePath = projection.baselinePoints
    .map((val, idx) => `${idx === 0 ? 'M' : 'L'} ${xCoords[idx]} ${yFor(val)}`)
    .join(' ');
  const adjPath = projection.adjustedPoints
    .map((val, idx) => `${idx === 0 ? 'M' : 'L'} ${xCoords[idx]} ${yFor(val)}`)
    .join(' ');

  const deltaSign = projection.monthlyDeltaY1 >= 0 ? '+' : '−';
  const deltaAbs = Math.abs(projection.monthlyDeltaY1);

  return (
    <div className="w-full rounded-[20px] bg-white border border-[var(--ww-border,#EAEDE8)] shadow-[0_14px_34px_-18px_rgba(22,51,0,0.12)] p-5 sm:p-6">
      {/* Three Interactive Assumption Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => setOfficeDays((d) => (d === 3 ? 5 : 3))}
          className="text-left rounded-[12px] p-3 border border-[var(--ww-border,#EAEDE8)] bg-[var(--ww-surface-secondary,#F4F5F0)]/75 hover:border-[#BFC7BC] transition-colors cursor-pointer"
        >
          <span className="block text-[10.5px] text-[var(--ww-text-secondary,#626B60)]">
            Office attendance
          </span>
          <span className="mt-1 block text-[12.5px] font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums">
            {officeDays === 5 ? '3 → 5 days/wk' : '3 days/wk'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setAccommodation((a) => (a === 'shared' ? '1bhk' : 'shared'))}
          className={`text-left rounded-[12px] p-3 border transition-colors cursor-pointer ${
            accommodation === 'shared'
              ? 'border-[var(--ww-forest,#163300)] bg-[var(--ww-lime-soft,#ECF9E0)]/70'
              : 'border-[var(--ww-border,#EAEDE8)] bg-[var(--ww-surface-secondary,#F4F5F0)]/75 hover:border-[#BFC7BC]'
          }`}
        >
          <span className="block text-[10.5px] text-[var(--ww-text-secondary,#626B60)]">
            Accommodation
          </span>
          <span className="mt-1 block text-[12.5px] font-semibold text-[var(--ww-forest,#163300)]">
            {accommodation === 'shared' ? 'Shared 2 BHK' : 'Solo 1 BHK'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setEscalationPct((r) => (r === 5 ? 8 : 5))}
          className="text-left rounded-[12px] p-3 border border-[var(--ww-border,#EAEDE8)] bg-[var(--ww-surface-secondary,#F4F5F0)]/75 hover:border-[#BFC7BC] transition-colors cursor-pointer"
        >
          <span className="block text-[10.5px] text-[var(--ww-text-secondary,#626B60)]">
            Rent escalation
          </span>
          <span className="mt-1 block text-[12.5px] font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums">
            {escalationPct}% / year
          </span>
        </button>
      </div>

      {/* Legend & Delta Header */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
        <span className="font-semibold text-[var(--ww-text-primary,#162117)]">
          Illustrative 3-year savings projection
        </span>
        <div className="flex flex-wrap items-center gap-3 tabular-nums">
          <span className="inline-flex items-center gap-1.5 text-[var(--ww-text-secondary,#626B60)]">
            <span className="w-3 h-[2px] border-t border-dashed border-[#8E988C]" aria-hidden="true" />
            Original
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ww-forest,#163300)]">
            <span className="w-3 h-[2.5px] rounded-full bg-[var(--ww-forest,#163300)]" aria-hidden="true" />
            Adjusted ({deltaSign}
            {formatLandingINR(deltaAbs)}/mo)
          </span>
        </div>
      </div>

      {/* SVG Cumulative Savings Chart */}
      <div className="mt-3">
        <svg
          viewBox="0 0 420 132"
          className="w-full h-auto"
          role="img"
          aria-label="Illustrative 3-year cumulative savings projection chart comparing baseline and adjusted scenarios"
        >
          <line x1="12" y1="22" x2="408" y2="22" stroke="#EEF1EB" strokeWidth="1" />
          <line x1="12" y1="53" x2="408" y2="53" stroke="#EEF1EB" strokeWidth="1" />
          <line x1="12" y1="84" x2="408" y2="84" stroke="#EEF1EB" strokeWidth="1" />
          <line x1="12" y1="114" x2="408" y2="114" stroke="#DCE2D9" strokeWidth="1" />

          {/* Baseline curve */}
          <path
            d={basePath}
            fill="none"
            stroke="#8E988C"
            strokeWidth="1.75"
            strokeDasharray="4 4"
            strokeLinecap="round"
          />

          {/* Adjusted curve */}
          <path
            d={adjPath}
            fill="none"
            stroke="#163300"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* End node markers */}
          <circle
            cx={xCoords[3]}
            cy={yFor(projection.baselinePoints[3])}
            r="3"
            fill="#FFFFFF"
            stroke="#8E988C"
            strokeWidth="1.5"
          />
          <circle
            cx={xCoords[3]}
            cy={yFor(projection.adjustedPoints[3])}
            r="4"
            fill="#9FE870"
            stroke="#163300"
            strokeWidth="2"
          />

          {/* X-axis labels */}
          <text x="12" y="128" fontSize="9.5" fill="#626B60">Start</text>
          <text x="144" y="128" textAnchor="middle" fontSize="9.5" fill="#626B60">Year 1</text>
          <text x="276" y="128" textAnchor="middle" fontSize="9.5" fill="#626B60">Year 2</text>
          <text x="408" y="128" textAnchor="end" fontSize="9.5" fill="#626B60">Year 3</text>
        </svg>
      </div>

      {/* Tap hint + Year 3 cumulative summary */}
      <div className="mt-2 pt-3 border-t border-[var(--ww-border,#EAEDE8)] flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--ww-text-secondary,#626B60)]">
        <span>Click any assumption above to test changes</span>
        <span className="font-semibold text-[var(--ww-forest,#163300)] tabular-nums">
          Yr 3 difference: {projection.threeYearDelta >= 0 ? '+' : '−'}
          {formatLandingINR(Math.abs(projection.threeYearDelta))}
        </span>
      </div>
    </div>
  );
};
