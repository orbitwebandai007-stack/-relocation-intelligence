import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ClipboardList,
  Compass,
  Plus,
  X,
} from 'lucide-react';
import { WorkspaceHeader, WorkspaceNavTab } from '../workspace/WorkspaceHeader';
import { WireframeScreenProps } from './wireframeTypes';
import { formatINR } from '../../data/relocationData';
import {
  WorkspacePlanSummary,
  loadWorkspacePlans,
} from '../../services/workspaceStorage';

function formatSignedINR(amount: number): string {
  const rounded = Math.round(amount);
  if (rounded > 0) return `+${formatINR(rounded)}`;
  if (rounded < 0) return `−${formatINR(Math.abs(rounded))}`;
  return formatINR(0);
}

const VERDICT_BADGE_STYLES: Record<
  'favourable' | 'balanced' | 'challenging' | 'unavailable',
  { panel: string; badge: string; divider: string; accent: string }
> = {
  favourable: {
    panel: 'bg-[#ECF9E0] border-[#163300]',
    badge: 'bg-[#9FE870] text-[#163300]',
    divider: 'border-[#CFE3BC]',
    accent: 'text-[#162117]',
  },
  balanced: {
    panel: 'bg-[#FDF5D8] border-[#7A4F01]',
    badge: 'bg-[#7A4F01] text-white',
    divider: 'border-[#E7D8A8]',
    accent: 'text-[#7A4F01]',
  },
  challenging: {
    panel: 'bg-[#FDECEC] border-[#991B1B]',
    badge: 'bg-[#991B1B] text-white',
    divider: 'border-[#F3C6C6]',
    accent: 'text-[#991B1B]',
  },
  unavailable: {
    panel: 'bg-[#F4F5F0] border-[#EAEDE8]',
    badge: 'bg-[#E2E6DF] text-[#4B5847]',
    divider: 'border-[#EAEDE8]',
    accent: 'text-[#626B60]',
  },
};

export const Screen02Dashboard: React.FC<WireframeScreenProps> = ({
  state,
  onUpdateState,
  onNavigate,
  onStartNewPlan,
  onRestoreState,
}) => {
  const plansListRef = useRef<HTMLElement | null>(null);

  const { plans, completedPlans, incompletePlans, storageError } = useMemo(
    () => loadWorkspacePlans(state),
    [state]
  );

  // Selected active completed plan ID (defaults to most recently updated completed plan)
  const [selectedActiveId, setSelectedActiveId] = useState<string | null>(null);
  const activeCompletedPlan: WorkspacePlanSummary | null = useMemo(() => {
    if (completedPlans.length === 0) return null;
    if (selectedActiveId) {
      const found = completedPlans.find((p) => p.id === selectedActiveId);
      if (found) return found;
    }
    return completedPlans[0];
  }, [completedPlans, selectedActiveId]);

  // Multi-select up to 3 completed plans for comparison
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showCompareModal, setShowCompareModal] = useState(false);

  const mostRecentIncomplete: WorkspacePlanSummary | null =
    incompletePlans.length > 0 ? incompletePlans[0] : null;

  const isWorkspaceEmpty = plans.length === 0;
  const hasMultipleCompleted = completedPlans.length >= 2;
  const canCompareSelected = compareIds.length >= 2 && compareIds.length <= 3;

  const selectedComparePlans = useMemo(
    () =>
      compareIds
        .map((id) => completedPlans.find((p) => p.id === id))
        .filter((p): p is WorkspacePlanSummary => Boolean(p)),
    [compareIds, completedPlans]
  );

  const handleToggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) return prev;
      return [...prev, id];
    });
  };

  const openCompareScreen = (ids?: string[]) => {
    if (ids && ids.length > 0) {
      try {
        localStorage.setItem('ri_compare_selection', JSON.stringify(ids.slice(0, 3)));
      } catch {
        // non-fatal
      }
    }
    onNavigate(13);
  };

  const handleNavTab = (tab: WorkspaceNavTab) => {
    if (tab === 'overview') return;
    if (tab === 'saved') {
      onNavigate(12);
      return;
    }
    openCompareScreen(canCompareSelected ? compareIds : undefined);
  };

  const handleCompareBannerClick = () => {
    if (canCompareSelected) {
      openCompareScreen(compareIds);
      return;
    }
    if (completedPlans.length >= 2) {
      openCompareScreen(compareIds.length > 0 ? compareIds : undefined);
      return;
    }
    plansListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleOpenStartNew = () => {
    if (onStartNewPlan) {
      onStartNewPlan();
    } else {
      onNavigate(3);
    }
  };

  const restorePlanState = (plan: WorkspacePlanSummary) => {
    const nextSnapshot = {
      ...plan.stateSnapshot,
      savedPlanId: plan.id === '__active_draft__' ? plan.stateSnapshot.savedPlanId : plan.id,
    };
    if (onRestoreState) {
      onRestoreState(nextSnapshot);
    } else {
      onUpdateState(nextSnapshot);
    }
  };

  const handleViewBlueprint = (plan: WorkspacePlanSummary) => {
    setSelectedActiveId(plan.id);
    restorePlanState(plan);
    onNavigate(11);
  };

  const handleEditAssessment = (plan: WorkspacePlanSummary) => {
    setSelectedActiveId(plan.id);
    restorePlanState(plan);
    onNavigate(5); // Salary & finances step (full edit without losing saved identity)
  };

  const handleExploreNeighbourhoods = (plan: WorkspacePlanSummary) => {
    setSelectedActiveId(plan.id);
    restorePlanState(plan);
    onNavigate(7); // Neighbourhood discovery with destination, workplace, salary & lifestyle intact
  };

  const handleResumeIncomplete = (plan: WorkspacePlanSummary) => {
    restorePlanState(plan);
    onNavigate(plan.resumeScreen);
  };

  // State 10.04 — Empty Workspace (no completed or incomplete assessments)
  if (isWorkspaceEmpty) {
    return (
      <div className="ww-scope min-h-screen w-full bg-[#F4F5F0] text-[#162117] flex flex-col">
        <WorkspaceHeader
          activeTab="overview"
          onLogoClick={() => onNavigate(1)}
          onSelectTab={handleNavTab}
          showStartButton
          onStartNewAssessment={handleOpenStartNew}
        />

        {storageError && (
          <div className="max-w-[1160px] w-full mx-auto px-5 sm:px-8 pt-4">
            <div className="flex items-center gap-2 rounded-xl border border-[#F3C6C6] bg-[#FDECEC] px-4 py-2.5 text-[13px] text-[#991B1B]">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{storageError}</span>
            </div>
          </div>
        )}

        <main className="flex-1 flex items-center justify-center px-5 py-16">
          <div className="w-full max-w-[540px] rounded-2xl bg-white border border-[#EAEDE8] px-8 py-12 sm:px-12 sm:py-14 text-center">
            <div className="w-12 h-12 rounded-full bg-[#ECF9E0] text-[#163300] flex items-center justify-center mx-auto mb-6">
              <Compass className="w-6 h-6" strokeWidth={1.8} />
            </div>

            <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.025em] leading-[1.15] text-[#163300]">
              Your relocation workspace
            </h1>

            <p className="text-[14.5px] text-[#626B60] mt-3 leading-relaxed max-w-[400px] mx-auto">
              You haven’t created a relocation plan yet. Explore your next job offer to understand how moving could affect your finances and lifestyle.
            </p>

            <button
              type="button"
              onClick={handleOpenStartNew}
              className="mt-7 inline-flex items-center justify-center px-6 py-3 rounded-full bg-[#9FE870] text-[#163300] text-[14px] font-semibold hover:bg-[#8fd960] transition-colors cursor-pointer"
            >
              Start your first assessment
            </button>
          </div>
        </main>
      </div>
    );
  }

  // Savings comparison bar scale for Financial overview
  const activeCurrentSav = activeCompletedPlan?.currentSavings ?? 0;
  const activeDestSav = activeCompletedPlan?.destSavings ?? 0;
  const maxBarSavings = Math.max(1, Math.abs(activeCurrentSav), Math.abs(activeDestSav));
  const currentBarWidth =
    activeCurrentSav > 0 ? Math.min(100, (activeCurrentSav / maxBarSavings) * 100) : 0;
  const destBarWidth =
    activeDestSav > 0 ? Math.min(100, (activeDestSav / maxBarSavings) * 100) : 0;
  const activeToneStyle =
    activeCompletedPlan?.verdictTone
      ? VERDICT_BADGE_STYLES[activeCompletedPlan.verdictTone]
      : VERDICT_BADGE_STYLES.unavailable;

  return (
    <div className="ww-scope min-h-screen w-full bg-white text-[#162117] flex flex-col">
      <WorkspaceHeader
        activeTab="overview"
        onLogoClick={() => onNavigate(1)}
        onSelectTab={handleNavTab}
        compareCount={compareIds.length}
      />

      {/* State 10.02 — Multiple saved completed plans banner */}
      {hasMultipleCompleted && (
        <div className="w-full bg-[#F4F5F0] border-b border-[#EAEDE8]">
          <div className="max-w-[1160px] mx-auto px-5 sm:px-8 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-[13.5px] font-medium text-[#162117]">
              {completedPlans.length} completed relocation plans available — select up to 3 to compare side by side.
            </p>
            <button
              type="button"
              onClick={handleCompareBannerClick}
              className="px-4 py-1.5 rounded-full bg-[#163300] text-white text-[12.5px] font-semibold hover:bg-[#1E4400] transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
            >
              {canCompareSelected
                ? `Compare selected (${compareIds.length})`
                : 'Compare saved plans'}
            </button>
          </div>
        </div>
      )}

      {/* State 10.03 — Most recent incomplete assessment banner (coexists cleanly with 10.02) */}
      {mostRecentIncomplete && (
        <div className="w-full bg-[#FDF5D8] border-b border-[#E7D8A8]">
          <div className="max-w-[1160px] mx-auto px-5 sm:px-8 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <ClipboardList className="w-4 h-4 text-[#7A4F01] shrink-0 mt-0.5 sm:mt-0" />
              <div className="text-[13.5px] leading-snug">
                <span className="font-semibold text-[#162117]">
                  Unfinished assessment: {mostRecentIncomplete.origin} → {mostRecentIncomplete.city} (Step {mostRecentIncomplete.lastStep} of 9)
                </span>
                <span className="block text-[12px] text-[#7A4F01] mt-0.5">
                  Last edited {mostRecentIncomplete.updatedLabel} · Resume to complete your assessment.
                  {incompletePlans.length > 1
                    ? ` (${incompletePlans.length - 1} other draft below.)`
                    : ''}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleResumeIncomplete(mostRecentIncomplete)}
              className="px-4 py-1.5 rounded-full bg-[#163300] text-white text-[12.5px] font-semibold hover:bg-[#1E4400] transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
            >
              Resume assessment
            </button>
          </div>
        </div>
      )}

      {/* Storage error notice if applicable */}
      {storageError && (
        <div className="max-w-[1160px] w-full mx-auto px-5 sm:px-8 pt-5">
          <div className="flex items-center gap-2 rounded-xl border border-[#F3C6C6] bg-[#FDECEC] px-4 py-2.5 text-[13px] text-[#991B1B]">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{storageError}</span>
          </div>
        </div>
      )}

      <main className="flex-1 w-full max-w-[1160px] mx-auto px-5 sm:px-8 pt-9 sm:pt-11 pb-16 space-y-10">
        {/* Page Introduction */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#EAEDE8]">
          <div>
            <h1 className="text-[30px] sm:text-[34px] font-bold tracking-[-0.025em] leading-[1.15] text-[#163300]">
              Your relocation workspace
            </h1>
            <p className="text-[14.5px] text-[#626B60] mt-1.5 leading-relaxed">
              Review your opportunities, explore alternatives and make informed relocation decisions.
            </p>
          </div>

          <button
            type="button"
            onClick={handleOpenStartNew}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#163300] text-white text-[13.5px] font-semibold hover:bg-[#1E4400] transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Start a new assessment</span>
          </button>
        </header>

        {/* State 10.01 — Active Completed Plan + Financial Overview side by side */}
        {activeCompletedPlan ? (
          <section
            aria-label="Active relocation plan and financial overview"
            className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
          >
            {/* Left: Active Relocation Plan panel */}
            <article
              className={`lg:col-span-7 rounded-2xl border p-6 sm:p-8 flex flex-col justify-between ${activeToneStyle.panel}`}
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#4B5847]">
                    Active relocation plan
                    {activeCompletedPlan.hasAppliedScenario
                      ? ' · Adjusted scenario'
                      : ''}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center px-3 py-1 rounded-full text-[11.5px] font-semibold ${activeToneStyle.badge}`}
                    >
                      {activeCompletedPlan.verdictLabel || 'Incomplete assessment'}
                    </span>
                    {activeCompletedPlan.cashReadinessLabel && (
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                          activeCompletedPlan.cashReadinessStatus === 'ready'
                            ? 'bg-[#ECF9E0] text-[#163300] border-[#CFE3BC]'
                            : activeCompletedPlan.cashReadinessStatus === 'limited_buffer'
                            ? 'bg-[#FDF5D8] text-[#7A4F01] border-[#E7D8A8]'
                            : activeCompletedPlan.cashReadinessStatus === 'shortfall'
                            ? 'bg-[#FDECEC] text-[#991B1B] border-[#F3C6C6]'
                            : 'bg-[#F4F5F0] text-[#626B60] border-[#D5DBD2]'
                        }`}
                      >
                        {activeCompletedPlan.cashReadinessLabel}
                      </span>
                    )}
                  </div>
                </div>

                <h2 className="text-[24px] sm:text-[26px] font-bold tracking-[-0.02em] text-[#162117] mt-4">
                  {activeCompletedPlan.origin} → {activeCompletedPlan.city}
                </h2>

                <p className="text-[13.5px] text-[#4B5847] mt-1.5 leading-relaxed">
                  {activeCompletedPlan.annualLpa !== null && (
                    <>Offered compensation: ₹{activeCompletedPlan.annualLpa} LPA · </>
                  )}
                  Workplace: {activeCompletedPlan.workplace} · Preferred neighbourhood:{' '}
                  <strong className="font-semibold text-[#162117]">
                    {activeCompletedPlan.neighbourhood}
                  </strong>
                </p>

                <div
                  className={`grid grid-cols-1 sm:grid-cols-2 gap-6 pt-5 mt-6 border-t ${activeToneStyle.divider}`}
                >
                  <div>
                    <span className="text-[12px] text-[#626B60] block">
                      Est. additional monthly savings
                    </span>
                    <div
                      className={`text-[30px] sm:text-[32px] font-bold tracking-[-0.03em] leading-tight mt-1 tabular-nums ${
                        (activeCompletedPlan.savingsDeltaMonthly ?? 0) < 0
                          ? 'text-[#991B1B]'
                          : activeToneStyle.accent
                      }`}
                    >
                      {formatSignedINR(activeCompletedPlan.savingsDeltaMonthly ?? 0)}
                    </div>
                  </div>

                  <div>
                    <span className="text-[12px] text-[#626B60] block">
                      Projected savings rate
                    </span>
                    <div
                      className={`text-[30px] sm:text-[32px] font-bold tracking-[-0.03em] leading-tight mt-1 tabular-nums ${
                        activeCompletedPlan.savingsRate !== null && activeCompletedPlan.savingsRate < 0
                          ? 'text-[#991B1B]'
                          : activeCompletedPlan.savingsRate === null
                          ? 'text-[#626B60]'
                          : 'text-[#162117]'
                      }`}
                    >
                      {activeCompletedPlan.savingsRate !== null
                        ? `${Math.round(activeCompletedPlan.savingsRate)}%`
                        : 'Unavailable'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 mt-7">
                <button
                  type="button"
                  onClick={() => handleViewBlueprint(activeCompletedPlan)}
                  className="px-5 py-2.5 rounded-full bg-[#163300] text-white text-[13px] font-semibold hover:bg-[#1E4400] transition-colors cursor-pointer"
                >
                  View relocation blueprint
                </button>
                <button
                  type="button"
                  onClick={() => handleEditAssessment(activeCompletedPlan)}
                  className="px-4 py-2.5 rounded-full border border-[#D4DAD0] bg-white text-[#162117] text-[13px] font-medium hover:bg-[#F4F5F0] transition-colors cursor-pointer"
                >
                  Edit assessment
                </button>
                <button
                  type="button"
                  onClick={() => handleExploreNeighbourhoods(activeCompletedPlan)}
                  className="px-4 py-2.5 rounded-full border border-[#D4DAD0] bg-white text-[#162117] text-[13px] font-medium hover:bg-[#F4F5F0] transition-colors cursor-pointer"
                >
                  Explore neighbourhoods
                </button>
              </div>
            </article>

            {/* Right: Financial overview panel */}
            <aside className="lg:col-span-5 rounded-2xl border border-[#EAEDE8] bg-white p-6 sm:p-7 flex flex-col justify-between">
              <div>
                <h2 className="text-[16px] font-semibold text-[#162117]">
                  Financial overview
                </h2>
                <p className="text-[12.5px] text-[#626B60] mt-0.5">
                  Current {activeCompletedPlan.origin} baseline vs. {activeCompletedPlan.city} ({activeCompletedPlan.neighbourhood}) estimates
                </p>

                {/* Minimal horizontal comparison bars */}
                <div className="space-y-4 mt-5">
                  <div>
                    <div className="flex items-baseline justify-between gap-2 text-[12.5px] mb-1.5">
                      <span className="text-[#626B60]">
                        Current monthly savings ({activeCompletedPlan.origin})
                      </span>
                      <span
                        className={`font-semibold tabular-nums ${
                          activeCurrentSav < 0 ? 'text-[#991B1B]' : 'text-[#162117]'
                        }`}
                      >
                        {formatINR(activeCurrentSav)}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-[#EAEDE8] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          activeCurrentSav < 0 ? 'bg-[#991B1B]' : 'bg-[#B9C2B4]'
                        }`}
                        style={{ width: `${currentBarWidth}%` }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-baseline justify-between gap-2 text-[12.5px] mb-1.5">
                      <span className="font-medium text-[#162117]">
                        Projected monthly savings ({activeCompletedPlan.city})
                      </span>
                      <span
                        className={`font-semibold tabular-nums ${
                          activeDestSav < 0 ? 'text-[#991B1B]' : 'text-[#162117]'
                        }`}
                      >
                        {formatINR(activeDestSav)}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-[#EAEDE8] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          activeDestSav < 0 ? 'bg-[#991B1B]' : 'bg-[#163300]'
                        }`}
                        style={{ width: `${destBarWidth}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Key financial rows */}
                <div className="mt-6 pt-4 border-t border-[#EAEDE8] space-y-3 text-[12.5px]">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[#626B60]">Est. monthly living expenses</span>
                    <span className="font-semibold text-[#162117] tabular-nums text-right">
                      {formatINR(activeCompletedPlan.currentLiving ?? 0)} →{' '}
                      {formatINR(activeCompletedPlan.destLiving ?? 0)}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[#626B60]">Upfront relocation cash</span>
                    <span className="font-semibold text-[#162117] tabular-nums text-right">
                      {formatINR(activeCompletedPlan.day1Cash ?? 0)}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[#626B60]">Refundable vs. non-refundable</span>
                    <span className="font-semibold text-[#162117] tabular-nums text-right">
                      {formatINR(activeCompletedPlan.refundableDeposit ?? 0)} deposit ·{' '}
                      {formatINR(activeCompletedPlan.nonRecoverableCost ?? 0)} setup
                    </span>
                  </div>
                </div>
              </div>

              <p className="text-[11.5px] text-[#626B60] mt-5 pt-3 border-t border-[#EAEDE8]">
                All financial figures are estimates based on your latest inputs
                {activeCompletedPlan.hasAppliedScenario
                  ? ' (reflecting your applied What-if scenario).'
                  : '.'}
              </p>
            </aside>
          </section>
        ) : (
          /* Only incomplete assessments exist — never fabricate completed financial metrics */
          <section className="rounded-2xl border border-[#EAEDE8] bg-[#FAFBF9] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-[18px] font-semibold text-[#162117]">
                No completed relocation plans yet
              </h2>
              <p className="text-[13.5px] text-[#626B60] mt-1 leading-relaxed max-w-[560px]">
                Complete your unfinished assessment below to unlock your automated relocation verdict, monthly savings breakdown, and side-by-side plan comparison.
              </p>
            </div>
            {mostRecentIncomplete && (
              <button
                type="button"
                onClick={() => handleResumeIncomplete(mostRecentIncomplete)}
                className="px-5 py-2.5 rounded-full bg-[#163300] text-white text-[13px] font-semibold hover:bg-[#1E4400] transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
              >
                Resume assessment
              </button>
            )}
          </section>
        )}

        {/* Saved and incomplete plans list */}
        <section
          ref={plansListRef}
          aria-labelledby="ww-plans-heading"
          className="space-y-4 scroll-mt-24"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2
                id="ww-plans-heading"
                className="text-[17px] font-semibold text-[#162117]"
              >
                Saved and incomplete plans
              </h2>
              <p className="text-[13px] text-[#626B60] mt-0.5">
                Select two or three completed plans to compare their financial and practical outcomes.
              </p>
            </div>

            <div className="flex items-center gap-4 shrink-0">
              <button
                type="button"
                disabled={!canCompareSelected}
                onClick={() => openCompareScreen(compareIds)}
                className={`px-4 py-2 rounded-full text-[12.5px] font-semibold transition-colors tabular-nums ${
                  canCompareSelected
                    ? 'bg-[#163300] text-white hover:bg-[#1E4400] cursor-pointer'
                    : 'bg-[#F4F5F0] text-[#8A9387] border border-[#EAEDE8] cursor-not-allowed'
                }`}
              >
                Compare selected ({compareIds.length})
              </button>

              <button
                type="button"
                onClick={() => onNavigate(12)}
                className="text-[13px] font-medium text-[#162117] underline underline-offset-4 hover:text-[#163300] transition-colors cursor-pointer whitespace-nowrap"
              >
                View all saved plans
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-[#EAEDE8] bg-white divide-y divide-[#EAEDE8] overflow-hidden">
            {plans.map((plan) => {
              const isSelectedForCompare = compareIds.includes(plan.id);
              const maxCompareReached = compareIds.length >= 3 && !isSelectedForCompare;
              const isActiveCard = activeCompletedPlan?.id === plan.id;

              return (
                <div
                  key={plan.id}
                  className={`px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                    isSelectedForCompare
                      ? 'bg-[#F6FBF1]'
                      : isActiveCard
                      ? 'bg-[#FAFBF9]'
                      : 'bg-white'
                  }`}
                >
                  <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                    {/* Comparison selection toggle */}
                    <button
                      type="button"
                      disabled={!plan.isCompleted || maxCompareReached}
                      onClick={() => handleToggleCompare(plan.id)}
                      aria-pressed={isSelectedForCompare}
                      aria-label={
                        plan.isCompleted
                          ? `Select ${plan.origin} to ${plan.city} for comparison`
                          : 'Complete this assessment before comparing'
                      }
                      className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 sm:mt-0 transition-colors ${
                        !plan.isCompleted
                          ? 'border-[#EAEDE8] bg-[#FAFBF9] cursor-not-allowed opacity-60'
                          : isSelectedForCompare
                          ? 'border-[#163300] bg-[#163300] text-white cursor-pointer'
                          : maxCompareReached
                          ? 'border-[#EAEDE8] bg-white cursor-not-allowed opacity-50'
                          : 'border-[#C5CCC0] bg-white hover:border-[#163300] cursor-pointer'
                      }`}
                    >
                      {isSelectedForCompare && <Check className="w-3 h-3" strokeWidth={2.5} />}
                    </button>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[14px] font-semibold text-[#162117]">
                          {plan.origin} → {plan.city}
                        </span>
                        {plan.isCompleted ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#EAEDE8] text-[#162117] text-[11px] font-medium">
                            Completed
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-white border border-[#D4DAD0] text-[#626B60] text-[11px] font-medium">
                            In progress · Step {plan.lastStep} of 9
                          </span>
                        )}
                      </div>

                      <p className="text-[12.5px] text-[#626B60] mt-0.5 tabular-nums truncate">
                        {plan.annualLpa !== null ? `₹${plan.annualLpa} LPA · ` : ''}
                        {plan.isCompleted ? (
                          <>
                            {plan.neighbourhood} ·{' '}
                            {formatSignedINR(plan.savingsDeltaMonthly ?? 0)}/mo est. savings ·{' '}
                          </>
                        ) : (
                          <>Savings not yet calculated · </>
                        )}
                        Updated {plan.updatedLabel}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-start sm:self-center pl-8 sm:pl-0">
                    {plan.isCompleted ? (
                      <button
                        type="button"
                        onClick={() => handleViewBlueprint(plan)}
                        className="px-4 py-1.5 rounded-full border border-[#D4DAD0] bg-white text-[12.5px] font-medium text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer"
                      >
                        View plan
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleResumeIncomplete(plan)}
                        className="px-4 py-1.5 rounded-full bg-[#163300] text-white text-[12.5px] font-semibold hover:bg-[#1E4400] transition-colors cursor-pointer"
                      >
                        Resume
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* Lightweight inline side-by-side comparison modal for 2–3 selected completed plans */}
      {showCompareModal && selectedComparePlans.length >= 2 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ww-compare-plans-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#162117]/35 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCompareModal(false);
          }}
        >
          <div className="w-full max-w-[920px] max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-[#EAEDE8] p-6 sm:p-8 shadow-xl">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#EAEDE8]">
              <div>
                <h2
                  id="ww-compare-plans-title"
                  className="text-[20px] font-bold tracking-[-0.02em] text-[#163300]"
                >
                  Compare selected relocation plans
                </h2>
                <p className="text-[13px] text-[#626B60] mt-0.5">
                  Side-by-side comparison of your {selectedComparePlans.length} selected completed assessments.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCompareModal(false)}
                aria-label="Close comparison"
                className="p-1.5 rounded-lg text-[#626B60] hover:bg-[#F4F5F0] hover:text-[#162117] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-x-auto mt-5">
              <table className="w-full text-left border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-[#EAEDE8]">
                    <th className="py-3 pr-4 text-[11.5px] uppercase tracking-[0.05em] text-[#626B60] font-semibold">
                      Metric
                    </th>
                    {selectedComparePlans.map((p) => (
                      <th
                        key={p.id}
                        className="py-3 px-3 font-semibold text-[#162117] min-w-[180px]"
                      >
                        <div>
                          {p.origin} → {p.city}
                        </div>
                        <div className="text-[11.5px] font-normal text-[#626B60] mt-0.5">
                          {p.neighbourhood}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAEDE8] tabular-nums">
                  <tr>
                    <td className="py-3 pr-4 text-[#626B60]">Verdict</td>
                    {selectedComparePlans.map((p) => (
                      <td key={p.id} className="py-3 px-3 font-semibold text-[#162117]">
                        {p.verdictLabel}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-[#626B60]">Offered CTC</td>
                    {selectedComparePlans.map((p) => (
                      <td key={p.id} className="py-3 px-3 font-medium text-[#162117]">
                        {p.annualLpa !== null ? `₹${p.annualLpa} LPA` : '—'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-[#626B60]">Est. monthly savings delta</td>
                    {selectedComparePlans.map((p) => (
                      <td
                        key={p.id}
                        className={`py-3 px-3 font-semibold ${
                          (p.savingsDeltaMonthly ?? 0) < 0
                            ? 'text-[#991B1B]'
                            : 'text-[#163300]'
                        }`}
                      >
                        {formatSignedINR(p.savingsDeltaMonthly ?? 0)}/mo
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-[#626B60]">Projected savings rate</td>
                    {selectedComparePlans.map((p) => (
                      <td key={p.id} className="py-3 px-3 font-medium text-[#162117]">
                        {p.savingsRate !== null ? `${Math.round(p.savingsRate)}%` : 'Unavailable'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-[#626B60]">Monthly living expenses</td>
                    {selectedComparePlans.map((p) => (
                      <td key={p.id} className="py-3 px-3 font-medium text-[#162117]">
                        {formatINR(p.destLiving ?? 0)}/mo
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-[#626B60]">Upfront cash required</td>
                    {selectedComparePlans.map((p) => (
                      <td key={p.id} className="py-3 px-3 font-medium text-[#162117]">
                        {formatINR(p.day1Cash ?? 0)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-[#626B60]">Est. one-way commute</td>
                    {selectedComparePlans.map((p) => (
                      <td key={p.id} className="py-3 px-3 font-medium text-[#162117]">
                        {p.commuteMin !== null
                          ? `~${p.commuteMin} min`
                          : p.stateSnapshot.appliedScenario?.officeDays === 0 ||
                            p.stateSnapshot.officeDaysPerWeek === 0
                          ? 'Remote (N/A)'
                          : '—'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-[#626B60]">Action</td>
                    {selectedComparePlans.map((p) => (
                      <td key={p.id} className="py-3 px-3">
                        <button
                          type="button"
                          onClick={() => {
                            setShowCompareModal(false);
                            handleViewBlueprint(p);
                          }}
                          className="text-[12.5px] font-semibold text-[#163300] underline underline-offset-2 hover:opacity-75 cursor-pointer"
                        >
                          View blueprint
                        </button>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="flex justify-end mt-6 pt-4 border-t border-[#EAEDE8]">
              <button
                type="button"
                onClick={() => setShowCompareModal(false)}
                className="px-5 py-2 rounded-full bg-[#163300] text-white text-[13px] font-semibold hover:bg-[#1E4400] transition-colors cursor-pointer"
              >
                Close comparison
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
