import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  FileDown,
  FolderOpen,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { WorkspaceHeader, WorkspaceNavTab } from '../workspace/WorkspaceHeader';
import { WireframeScreenProps } from './wireframeTypes';
import {
  CITIES,
  createFreshJourney,
  formatINR,
} from '../../data/relocationData';
import {
  buildBlueprintPdfPayload,
  buildRouteMapFromSnapshot,
  computeRelocationFinancials,
  formatDisplayRate,
} from '../../services/financialEngine';
import {
  WorkspacePlanSummary,
  deleteWorkspacePlan,
  duplicateWorkspacePlan,
  loadWorkspacePlans,
} from '../../services/workspaceStorage';
import { generateBlueprintPdf } from '../../services/blueprintPdfService';

type StatusFilter = 'all' | 'completed' | 'in_progress';
type SortOption =
  | 'updated_desc'
  | 'updated_asc'
  | 'savings_desc'
  | 'delta_desc';

function formatSignedINR(amount: number): string {
  const rounded = Math.round(amount);
  if (rounded > 0) return `+${formatINR(rounded)}`;
  if (rounded < 0) return `−${formatINR(Math.abs(rounded))}`;
  return formatINR(0);
}

const VERDICT_PILL_STYLE: Record<'favourable' | 'balanced' | 'challenging' | 'unavailable', string> = {
  favourable: 'bg-[#ECF9E0] text-[#163300]',
  balanced: 'bg-[#FDF5D8] text-[#7A4F01]',
  challenging: 'bg-[#FDECEC] text-[#991B1B]',
  unavailable: 'bg-[#F4F5F0] text-[#4B5847]',
};

export const Screen12SavedPlans: React.FC<WireframeScreenProps> = ({
  state,
  onUpdateState,
  onNavigate,
  onStartNewPlan,
  onRestoreState,
}) => {
  const [refreshTick, setRefreshTick] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('updated_desc');

  // Comparison selection (2–3 completed plans)
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showCompareModal, setShowCompareModal] = useState(false);

  // Actions dropdown menu
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  // Delete confirmation dialog
  const [deleteTarget, setDeleteTarget] = useState<WorkspacePlanSummary | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // PDF export progress & modal
  const [exportingPlanId, setExportingPlanId] = useState<string | null>(null);
  const [pdfResult, setPdfResult] = useState<{
    blob: Blob;
    filename: string;
    label: string;
  } | null>(null);
  const [showPdfModal, setShowPdfModal] = useState(false);

  const { plans, completedPlans, storageError } = useMemo(
    () => loadWorkspacePlans(state),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, refreshTick]
  );

  // Keep selectedIds synced with still-existing completed plans
  useEffect(() => {
    const validCompleted = new Set(completedPlans.map((p) => p.id));
    setSelectedIds((prev) => prev.filter((id) => validCompleted.has(id)));
  }, [completedPlans]);

  // Close actions menu on outside click or Escape
  useEffect(() => {
    if (!openMenuId && !deleteTarget && !showPdfModal && !showCompareModal) return;

    const handleDocClick = (e: MouseEvent) => {
      if (
        openMenuId &&
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenuId(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (openMenuId) setOpenMenuId(null);
        if (deleteTarget) setDeleteTarget(null);
        if (showPdfModal) setShowPdfModal(false);
        if (showCompareModal) setShowCompareModal(false);
      }
    };
    document.addEventListener('mousedown', handleDocClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleDocClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [openMenuId, deleteTarget, showPdfModal, showCompareModal]);

  const filteredAndSortedPlans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = plans.filter((plan) => {
      if (statusFilter === 'completed' && !plan.isCompleted) return false;
      if (statusFilter === 'in_progress' && plan.isCompleted) return false;
      if (!q) return true;
      const haystack = [
        plan.origin,
        plan.city,
        plan.neighbourhood,
        plan.workplace,
        plan.title || '',
        plan.verdictLabel || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'updated_desc') {
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      }
      if (sortBy === 'updated_asc') {
        return new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime();
      }
      if (sortBy === 'savings_desc') {
        const av = a.isCompleted && a.destSavings !== null ? a.destSavings : -Infinity;
        const bv = b.isCompleted && b.destSavings !== null ? b.destSavings : -Infinity;
        return bv - av;
      }
      // delta_desc
      const av =
        a.isCompleted && a.savingsDeltaMonthly !== null
          ? a.savingsDeltaMonthly
          : -Infinity;
      const bv =
        b.isCompleted && b.savingsDeltaMonthly !== null
          ? b.savingsDeltaMonthly
          : -Infinity;
      return bv - av;
    });
  }, [plans, searchQuery, statusFilter, sortBy]);

  const selectedPlans = useMemo(
    () =>
      selectedIds
        .map((id) => completedPlans.find((p) => p.id === id))
        .filter((p): p is WorkspacePlanSummary => Boolean(p)),
    [selectedIds, completedPlans]
  );
  const canCompare = selectedIds.length >= 2 && selectedIds.length <= 3;

  const handleToggleSelect = (plan: WorkspacePlanSummary) => {
    if (!plan.isCompleted) return;
    setSelectedIds((prev) => {
      if (prev.includes(plan.id)) return prev.filter((id) => id !== plan.id);
      if (prev.length >= 3) return prev;
      return [...prev, plan.id];
    });
  };

  const handleClearSelection = () => setSelectedIds([]);

  const handleCompareSelected = () => {
    if (!canCompare) return;
    try {
      localStorage.setItem('ri_compare_selection', JSON.stringify(selectedIds));
    } catch {
      // non-fatal
    }
    onNavigate(13);
  };

  const handleNavTab = (tab: WorkspaceNavTab) => {
    if (tab === 'saved') return;
    if (tab === 'overview') {
      onNavigate(2);
      return;
    }
    if (selectedIds.length > 0) {
      try {
        localStorage.setItem('ri_compare_selection', JSON.stringify(selectedIds));
      } catch {
        // non-fatal
      }
    }
    onNavigate(13);
  };

  const handleStartNew = () => {
    if (onStartNewPlan) {
      onStartNewPlan();
    } else {
      onNavigate(3);
    }
  };

  const restorePlan = (plan: WorkspacePlanSummary) => {
    const nextSnapshot = {
      ...plan.stateSnapshot,
      savedPlanId:
        plan.id === '__active_draft__'
          ? plan.stateSnapshot.savedPlanId
          : plan.id,
    };
    if (onRestoreState) {
      onRestoreState(nextSnapshot);
    } else {
      onUpdateState(nextSnapshot);
    }
  };

  const handleViewPlan = (plan: WorkspacePlanSummary) => {
    setOpenMenuId(null);
    restorePlan(plan);
    onNavigate(11);
  };

  const handleEditPlan = (plan: WorkspacePlanSummary) => {
    setOpenMenuId(null);
    restorePlan(plan);
    onNavigate(plan.isCompleted ? 5 : plan.resumeScreen);
  };

  const handleResumePlan = (plan: WorkspacePlanSummary) => {
    setOpenMenuId(null);
    restorePlan(plan);
    onNavigate(plan.resumeScreen);
  };

  const handleDuplicatePlan = (plan: WorkspacePlanSummary) => {
    setOpenMenuId(null);
    setActionError(null);
    try {
      const result = duplicateWorkspacePlan(plan);
      if (!result.ok) {
        setActionError(result.message);
        return;
      }
      setRefreshTick((t) => t + 1);
    } catch (err) {
      console.error('Duplicate failed:', err);
      setActionError('Could not duplicate this plan. Please try again.');
    }
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    setActionError(null);
    try {
      const targetId = deleteTarget.id;
      deleteWorkspacePlan(targetId);
      setSelectedIds((prev) => prev.filter((id) => id !== targetId));

      // Safely clear active plan reference if the deleted plan was currently active
      if (
        targetId === '__active_draft__' ||
        state.savedPlanId === targetId
      ) {
        const fresh = createFreshJourney({
          journeyStartedAt: undefined,
          lastAssessmentStep: undefined,
        });
        if (onRestoreState) {
          onRestoreState(fresh);
        } else {
          onUpdateState(fresh);
        }
      }

      setDeleteTarget(null);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      console.error('Delete failed:', err);
      setActionError('Could not delete this plan. Please try again.');
      setDeleteTarget(null);
    }
  };

  const handleExportPdfForPlan = (plan: WorkspacePlanSummary) => {
    if (!plan.isCompleted) return;
    setOpenMenuId(null);
    setActionError(null);
    setExportingPlanId(plan.id);

    window.setTimeout(() => {
      try {
        const snap = plan.stateSnapshot;
        const routeMap = buildRouteMapFromSnapshot(snap.resolvedRoute);
        const financials = computeRelocationFinancials(snap, null, {
          routeMap,
          fallbackOrigin: plan.origin,
        });
        const payload = buildBlueprintPdfPayload(snap, financials, {
          originCity: plan.origin,
          generatedAt: new Date().toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          }),
        });
        const result = generateBlueprintPdf(payload);

        setPdfResult({
          ...result,
          label: `${financials.neighbourhoodName}, ${financials.cityName}`,
        });
        setShowPdfModal(true);
      } catch (err) {
        console.error('PDF export failed:', err);
        setActionError('PDF generation failed for this plan. Please try again.');
      } finally {
        setExportingPlanId(null);
      }
    }, 60);
  };

  const handleDownloadPdf = () => {
    if (!pdfResult) return;
    const url = URL.createObjectURL(pdfResult.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = pdfResult.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleClearFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
  };

  // State 11.04 — Entirely Empty Workspace
  if (plans.length === 0) {
    return (
      <div className="ww-scope min-h-screen w-full bg-[#F4F5F0] text-[#162117] flex flex-col">
        <WorkspaceHeader
          activeTab="saved"
          onLogoClick={() => onNavigate(1)}
          onSelectTab={handleNavTab}
          showStartButton
          onStartNewAssessment={handleStartNew}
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
          <div className="w-full max-w-[520px] rounded-2xl bg-white border border-[#EAEDE8] px-8 py-12 sm:px-12 sm:py-14 text-center">
            <div className="w-12 h-12 rounded-full bg-[#F4F5F0] text-[#626B60] flex items-center justify-center mx-auto mb-6">
              <FolderOpen className="w-6 h-6" strokeWidth={1.8} />
            </div>

            <h1 className="text-[24px] sm:text-[26px] font-bold tracking-[-0.02em] text-[#162117]">
              No saved plans yet
            </h1>

            <p className="text-[14px] text-[#626B60] mt-2.5 leading-relaxed max-w-[360px] mx-auto">
              Start a relocation assessment to understand how your next opportunity could affect your finances and lifestyle.
            </p>

            <button
              type="button"
              onClick={handleStartNew}
              className="mt-7 inline-flex items-center justify-center px-6 py-2.5 rounded-full bg-[#163300] text-white text-[13.5px] font-semibold hover:bg-[#1E4400] transition-colors cursor-pointer"
            >
              Start your first assessment
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="ww-scope min-h-screen w-full bg-white text-[#162117] flex flex-col">
      <WorkspaceHeader
        activeTab="saved"
        onLogoClick={() => onNavigate(1)}
        onSelectTab={handleNavTab}
        compareCount={selectedIds.length}
      />

      <main
        className={`flex-1 w-full max-w-[1160px] mx-auto px-5 sm:px-8 pt-9 sm:pt-11 ${
          selectedIds.length > 0 ? 'pb-32' : 'pb-16'
        }`}
      >
        {/* Page Introduction */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#EAEDE8]">
          <div>
            <h1 className="text-[30px] sm:text-[34px] font-bold tracking-[-0.025em] leading-[1.15] text-[#163300]">
              Your relocation plans
            </h1>
            <p className="text-[14.5px] text-[#626B60] mt-1.5 leading-relaxed">
              Review, manage and compare your relocation opportunities.
            </p>
          </div>

          <button
            type="button"
            onClick={handleStartNew}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#163300] text-white text-[13.5px] font-semibold hover:bg-[#1E4400] transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Start a new assessment</span>
          </button>
        </header>

        {/* Inline Error / Export Notice */}
        {(storageError || actionError) && (
          <div
            role="alert"
            className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-[#F3C6C6] bg-[#FDECEC] px-4 py-2.5 text-[13px] text-[#991B1B]"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{actionError || storageError}</span>
            </div>
            {actionError && (
              <button
                type="button"
                onClick={() => setActionError(null)}
                aria-label="Dismiss error"
                className="cursor-pointer hover:opacity-70"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {exportingPlanId && (
          <div className="mt-5 flex items-center gap-2 rounded-xl border border-[#CFE3BC] bg-[#ECF9E0] px-4 py-2.5 text-[13px] text-[#163300]">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>Generating PDF report...</span>
          </div>
        )}

        {/* Search, Filter & Sort Toolbar */}
        <section
          aria-label="Filter and sort relocation plans"
          className="mt-6 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0">
            {/* Search input */}
            <div className="relative flex-1 max-w-[320px]">
              <Search className="w-4 h-4 text-[#8A9387] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search plans by city or area..."
                aria-label="Search plans by city, neighbourhood or name"
                className="w-full pl-9 pr-8 py-2 rounded-full border border-[#D4DAD0] bg-white text-[13px] text-[#162117] placeholder:text-[#8A9387] focus:outline-none focus:border-[#163300]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[#8A9387] hover:text-[#162117] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Segmented filter pills */}
            <div
              role="group"
              aria-label="Filter plans by status"
              className="inline-flex items-center p-1 rounded-full bg-[#F4F5F0] border border-[#EAEDE8] self-start"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'completed', label: 'Completed' },
                  { id: 'in_progress', label: 'In progress' },
                ] as { id: StatusFilter; label: string }[]
              ).map((tab) => {
                const active = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    aria-pressed={active}
                    className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-white text-[#162117] shadow-2xs font-semibold'
                        : 'text-[#626B60] hover:text-[#162117]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sort dropdown */}
          <div className="flex items-center gap-2 shrink-0 self-start lg:self-auto">
            <label htmlFor="ww-plans-sort" className="text-[12.5px] text-[#626B60]">
              Sort by
            </label>
            <select
              id="ww-plans-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="px-3.5 py-2 rounded-full border border-[#D4DAD0] bg-white text-[13px] font-medium text-[#162117] focus:outline-none focus:border-[#163300] cursor-pointer"
            >
              <option value="updated_desc">Most recently updated</option>
              <option value="updated_asc">Oldest updated</option>
              <option value="savings_desc">Highest projected savings</option>
              <option value="delta_desc">Highest additional savings</option>
            </select>
          </div>
        </section>

        {/* Results: Empty search/filter state vs Table + Mobile cards */}
        {filteredAndSortedPlans.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-[#EAEDE8] bg-[#FAFBF9] px-6 py-12 text-center">
            <p className="text-[15px] font-semibold text-[#162117]">
              No matching plans found.
            </p>
            <p className="text-[13px] text-[#626B60] mt-1">
              Try adjusting your search query or status filter.
            </p>
            <button
              type="button"
              onClick={handleClearFilters}
              className="mt-4 px-4 py-2 rounded-full border border-[#D4DAD0] bg-white text-[13px] font-medium text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div ref={menuContainerRef} className="mt-6">
            {/* Desktop Structured Table (lg+) */}
            <div className="hidden lg:block rounded-2xl border border-[#EAEDE8] bg-white">
              {/* Header row */}
              <div className="grid grid-cols-[32px_minmax(180px,2fr)_84px_108px_108px_90px_92px_138px] items-center gap-2 px-5 py-3 bg-[#F4F5F0] border-b border-[#EAEDE8] rounded-t-2xl text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#626B60]">
                <span aria-hidden="true" />
                <span>Relocation plan</span>
                <span>Offered CTC</span>
                <span>Projected savings</span>
                <span>Additional savings</span>
                <span>Status</span>
                <span>Last updated</span>
                <span className="text-right">Actions</span>
              </div>

              <div className="divide-y divide-[#EAEDE8]">
                {filteredAndSortedPlans.map((plan, idx) => {
                  const isSelected = selectedIds.includes(plan.id);
                  const maxReached = selectedIds.length >= 3 && !isSelected;
                  const isMenuOpen = openMenuId === plan.id;
                  const openUpward =
                    filteredAndSortedPlans.length > 2 &&
                    idx >= filteredAndSortedPlans.length - 1;

                  return (
                    <div
                      key={plan.id}
                      className={`grid grid-cols-[32px_minmax(180px,2fr)_84px_108px_108px_90px_92px_138px] items-center gap-2 px-5 py-4 text-[13px] transition-colors ${
                        isSelected ? 'bg-[#F6FBF1]' : 'bg-white hover:bg-[#FAFBF9]'
                      } ${idx === filteredAndSortedPlans.length - 1 ? 'rounded-b-2xl' : ''}`}
                    >
                      {/* Checkbox (completed only) */}
                      <div>
                        {plan.isCompleted ? (
                          <button
                            type="button"
                            disabled={maxReached}
                            onClick={() => handleToggleSelect(plan)}
                            aria-pressed={isSelected}
                            aria-label={`Select ${plan.origin} to ${plan.city} for comparison`}
                            className={`w-5 h-5 rounded-full border flex items-center justify-center transition-colors ${
                              isSelected
                                ? 'bg-[#163300] border-[#163300] text-white cursor-pointer'
                                : maxReached
                                ? 'border-[#EAEDE8] bg-[#FAFBF9] cursor-not-allowed opacity-50'
                                : 'border-[#C5CCC0] bg-white hover:border-[#163300] cursor-pointer'
                            }`}
                          >
                            {isSelected && <Check className="w-3 h-3" strokeWidth={2.5} />}
                          </button>
                        ) : (
                          <span className="inline-block w-5 h-5" aria-hidden="true" />
                        )}
                      </div>

                      {/* Relocation plan */}
                      <div className="min-w-0 pr-2">
                        <div className="font-semibold text-[#162117] truncate">
                          {plan.origin} → {plan.city}
                          {plan.title && plan.title.includes('(Copy)') && (
                            <span className="ml-1.5 text-[11px] font-normal text-[#626B60]">
                              (Copy)
                            </span>
                          )}
                        </div>
                        {plan.isCompleted ? (
                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            {plan.neighbourhood && (
                              <span className="text-[12px] text-[#626B60] truncate">
                                {plan.neighbourhood}
                              </span>
                            )}
                            {plan.verdictLabel && plan.verdictTone && (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-medium ${VERDICT_PILL_STYLE[plan.verdictTone]}`}
                              >
                                {plan.verdictLabel}
                              </span>
                            )}
                            {plan.cashReadinessLabel && (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10.5px] font-medium ${
                                  plan.cashReadinessStatus === 'ready'
                                    ? 'bg-[#ECF9E0] text-[#163300] border-[#CFE3BC]'
                                    : plan.cashReadinessStatus === 'limited_buffer'
                                    ? 'bg-[#FDF5D8] text-[#7A4F01] border-[#E7D8A8]'
                                    : plan.cashReadinessStatus === 'shortfall'
                                    ? 'bg-[#FDECEC] text-[#991B1B] border-[#F3C6C6]'
                                    : 'bg-[#F4F5F0] text-[#626B60] border-[#D5DBD2]'
                                }`}
                              >
                                {plan.cashReadinessLabel}
                              </span>
                            )}
                            {plan.hasLegacyVerdict && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#F4F5F0] border border-[#D4DAD0] text-[#626B60] text-[10.5px] font-medium">
                                Legacy verdict
                              </span>
                            )}
                            {plan.hasLegacyProjection && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#F4F5F0] border border-[#D4DAD0] text-[#626B60] text-[10.5px] font-medium">
                                Legacy projection
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 mt-1.5">
                            <div className="w-12 h-1.5 rounded-full bg-[#EAEDE8] overflow-hidden shrink-0">
                              <div
                                className="h-full bg-[#163300] rounded-full"
                                style={{ width: `${Math.round((plan.lastStep / 9) * 100)}%` }}
                              />
                            </div>
                            <span className="text-[11.5px] text-[#626B60] truncate">
                              Step {plan.lastStep} of 9 · {plan.stepName}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Offered annual CTC */}
                      <div className="tabular-nums text-[#162117] font-medium">
                        {plan.annualLpa !== null ? `₹${plan.annualLpa} LPA` : '—'}
                      </div>

                      {/* Projected monthly savings */}
                      <div
                        className={`tabular-nums font-medium ${
                          plan.isCompleted && (plan.destSavings ?? 0) < 0
                            ? 'text-[#991B1B]'
                            : 'text-[#162117]'
                        }`}
                      >
                        {plan.isCompleted && plan.destSavings !== null
                          ? `${formatINR(plan.destSavings)} / mo`
                          : '—'}
                      </div>

                      {/* Additional monthly savings */}
                      <div
                        className={`tabular-nums font-semibold ${
                          !plan.isCompleted
                            ? 'text-[#626B60]'
                            : (plan.savingsDeltaMonthly ?? 0) < 0
                            ? 'text-[#991B1B]'
                            : 'text-[#163300]'
                        }`}
                      >
                        {plan.isCompleted && plan.savingsDeltaMonthly !== null
                          ? `${formatSignedINR(plan.savingsDeltaMonthly)} / mo`
                          : '—'}
                      </div>

                      {/* Status */}
                      <div>
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${
                            plan.isCompleted
                              ? 'bg-[#EAEDE8] text-[#162117]'
                              : 'bg-white border border-[#D4DAD0] text-[#626B60]'
                          }`}
                        >
                          {plan.isCompleted ? 'Completed' : 'In progress'}
                        </span>
                      </div>

                      {/* Last updated */}
                      <div className="text-[12.5px] text-[#626B60] whitespace-nowrap">
                        {plan.updatedLabel}
                      </div>

                      {/* Actions */}
                      <div className="relative flex items-center justify-end gap-1.5">
                        {plan.isCompleted ? (
                          <button
                            type="button"
                            onClick={() => handleViewPlan(plan)}
                            className="px-3.5 py-1.5 rounded-full border border-[#D4DAD0] bg-white text-[12px] font-medium text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer whitespace-nowrap"
                          >
                            View plan
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleResumePlan(plan)}
                            className="px-3.5 py-1.5 rounded-full bg-[#163300] text-white text-[12px] font-semibold hover:bg-[#1E4400] transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Resume
                          </button>
                        )}

                        <button
                          type="button"
                          aria-label={`More actions for ${plan.origin} to ${plan.city}`}
                          aria-haspopup="menu"
                          aria-expanded={isMenuOpen}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId((prev) => (prev === plan.id ? null : plan.id));
                          }}
                          className="p-1.5 rounded-full text-[#626B60] hover:bg-[#F4F5F0] hover:text-[#162117] transition-colors cursor-pointer"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>

                        {isMenuOpen && (
                          <div
                            role="menu"
                            className={`absolute right-0 w-48 rounded-xl border border-[#EAEDE8] bg-white shadow-lg py-1.5 z-30 ${
                              openUpward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
                            }`}
                          >
                            {plan.isCompleted ? (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => handleViewPlan(plan)}
                                className="w-full px-3.5 py-2 text-left text-[13px] text-[#162117] hover:bg-[#F4F5F0] flex items-center gap-2.5 cursor-pointer"
                              >
                                <FolderOpen className="w-3.5 h-3.5 text-[#626B60]" />
                                <span>View plan</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => handleResumePlan(plan)}
                                className="w-full px-3.5 py-2 text-left text-[13px] text-[#162117] hover:bg-[#F4F5F0] flex items-center gap-2.5 cursor-pointer"
                              >
                                <FolderOpen className="w-3.5 h-3.5 text-[#626B60]" />
                                <span>Resume assessment</span>
                              </button>
                            )}

                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => handleEditPlan(plan)}
                              className="w-full px-3.5 py-2 text-left text-[13px] text-[#162117] hover:bg-[#F4F5F0] flex items-center gap-2.5 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5 text-[#626B60]" />
                              <span>Edit assessment</span>
                            </button>

                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => handleDuplicatePlan(plan)}
                              className="w-full px-3.5 py-2 text-left text-[13px] text-[#162117] hover:bg-[#F4F5F0] flex items-center gap-2.5 cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5 text-[#626B60]" />
                              <span>Duplicate plan</span>
                            </button>

                            {plan.isCompleted && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => handleExportPdfForPlan(plan)}
                                className="w-full px-3.5 py-2 text-left text-[13px] text-[#162117] hover:bg-[#F4F5F0] flex items-center gap-2.5 cursor-pointer"
                              >
                                <FileDown className="w-3.5 h-3.5 text-[#626B60]" />
                                <span>Export PDF</span>
                              </button>
                            )}

                            <div className="my-1 border-t border-[#EAEDE8]" />

                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null);
                                setDeleteTarget(plan);
                              }}
                              className="w-full px-3.5 py-2 text-left text-[13px] text-[#991B1B] hover:bg-[#FDECEC] flex items-center gap-2.5 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete plan</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Tablet & Mobile Summary Cards (<lg) */}
            <div className="lg:hidden space-y-3">
              {filteredAndSortedPlans.map((plan) => {
                const isSelected = selectedIds.includes(plan.id);
                const maxReached = selectedIds.length >= 3 && !isSelected;

                return (
                  <article
                    key={`m-${plan.id}`}
                    className={`rounded-2xl border p-4 space-y-3 ${
                      isSelected
                        ? 'bg-[#F6FBF1] border-[#163300]'
                        : 'bg-white border-[#EAEDE8]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {plan.isCompleted && (
                          <button
                            type="button"
                            disabled={maxReached}
                            onClick={() => handleToggleSelect(plan)}
                            aria-pressed={isSelected}
                            aria-label={`Select ${plan.origin} to ${plan.city} for comparison`}
                            className={`w-5 h-5 mt-0.5 rounded-full border flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'bg-[#163300] border-[#163300] text-white'
                                : 'border-[#C5CCC0] bg-white'
                            }`}
                          >
                            {isSelected && <Check className="w-3 h-3" strokeWidth={2.5} />}
                          </button>
                        )}
                        <div className="min-w-0">
                          <h3 className="text-[14.5px] font-semibold text-[#162117]">
                            {plan.origin} → {plan.city}
                          </h3>
                          <p className="text-[12px] text-[#626B60] mt-0.5">
                            {plan.isCompleted
                              ? `${plan.neighbourhood} · Updated ${plan.updatedLabel}`
                              : `Step ${plan.lastStep} of 9 · ${plan.stepName}`}
                          </p>
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0 ${
                          plan.isCompleted
                            ? 'bg-[#EAEDE8] text-[#162117]'
                            : 'bg-white border border-[#D4DAD0] text-[#626B60]'
                        }`}
                      >
                        {plan.isCompleted ? 'Completed' : 'In progress'}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#EAEDE8] text-[12px] tabular-nums">
                      <div>
                        <span className="text-[#626B60] block text-[11px]">CTC</span>
                        <span className="font-medium text-[#162117]">
                          {plan.annualLpa !== null ? `₹${plan.annualLpa} LPA` : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#626B60] block text-[11px]">Savings</span>
                        <span className="font-medium text-[#162117]">
                          {plan.isCompleted && plan.destSavings !== null
                            ? formatINR(plan.destSavings)
                            : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#626B60] block text-[11px]">Delta</span>
                        <span
                          className={`font-semibold ${
                            !plan.isCompleted
                              ? 'text-[#626B60]'
                              : (plan.savingsDeltaMonthly ?? 0) < 0
                              ? 'text-[#991B1B]'
                              : 'text-[#163300]'
                          }`}
                        >
                          {plan.isCompleted && plan.savingsDeltaMonthly !== null
                            ? formatSignedINR(plan.savingsDeltaMonthly)
                            : '—'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EAEDE8]">
                      <div className="flex items-center gap-2">
                        {plan.isCompleted ? (
                          <button
                            type="button"
                            onClick={() => handleViewPlan(plan)}
                            className="px-3.5 py-1.5 rounded-full border border-[#D4DAD0] bg-white text-[12px] font-medium text-[#162117]"
                          >
                            View plan
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleResumePlan(plan)}
                            className="px-3.5 py-1.5 rounded-full bg-[#163300] text-white text-[12px] font-semibold"
                          >
                            Resume
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleEditPlan(plan)}
                          className="text-[12px] font-medium text-[#626B60] underline underline-offset-2"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicatePlan(plan)}
                          className="text-[12px] font-medium text-[#626B60] underline underline-offset-2"
                        >
                          Duplicate
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        {plan.isCompleted && (
                          <button
                            type="button"
                            onClick={() => handleExportPdfForPlan(plan)}
                            className="p-1.5 rounded-full text-[#626B60] hover:bg-[#F4F5F0]"
                            aria-label="Export PDF"
                          >
                            <FileDown className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(plan)}
                          className="p-1.5 rounded-full text-[#991B1B] hover:bg-[#FDECEC]"
                          aria-label="Delete plan"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            <p className="text-[12px] text-[#626B60] mt-3.5">
              Select 2 or 3 completed plans using the checkboxes to compare them side by side.
            </p>
          </div>
        )}
      </main>

      {/* State 11.02 — Sticky Bottom Comparison Action Bar */}
      {selectedIds.length > 0 && (
        <div
          role="region"
          aria-label="Comparison selection"
          className="fixed bottom-0 inset-x-0 z-40 bg-[#163300] text-white shadow-xl border-t border-[#244E04]"
        >
          <div className="max-w-[1160px] mx-auto px-5 sm:px-8 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 text-[13px] min-w-0">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#9FE870] text-[#163300] text-[11.5px] font-bold tabular-nums shrink-0">
                {selectedIds.length} selected
              </span>
              <span className="text-white/95 truncate">
                {selectedPlans
                  .map(
                    (p) =>
                      `${p.origin} → ${p.city}${
                        p.annualLpa !== null ? ` (₹${p.annualLpa} LPA)` : ''
                      }`
                  )
                  .join(' & ')}
              </span>
              <button
                type="button"
                onClick={handleClearSelection}
                className="text-[12px] text-white/75 underline underline-offset-2 hover:text-white cursor-pointer shrink-0"
              >
                Clear selection
              </button>
            </div>

            <button
              type="button"
              disabled={!canCompare}
              onClick={handleCompareSelected}
              className={`px-5 py-2 rounded-full text-[13px] font-semibold transition-colors shrink-0 self-start sm:self-auto ${
                canCompare
                  ? 'bg-[#9FE870] text-[#163300] hover:bg-[#b0ee88] cursor-pointer'
                  : 'bg-white/20 text-white/60 cursor-not-allowed'
              }`}
            >
              {canCompare
                ? 'Compare selected plans'
                : 'Select 1 more plan to compare'}
            </button>
          </div>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ww-delete-plan-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#162117]/35 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeleteTarget(null);
          }}
        >
          <div className="w-full max-w-[420px] rounded-2xl bg-white border border-[#EAEDE8] p-7 shadow-xl">
            <h2
              id="ww-delete-plan-title"
              className="text-[20px] font-bold tracking-[-0.02em] text-[#162117]"
            >
              Delete relocation plan?
            </h2>
            <p className="text-[13.5px] text-[#626B60] mt-2 leading-relaxed">
              This will permanently remove{' '}
              <strong className="text-[#162117] font-medium">
                {deleteTarget.origin} → {deleteTarget.city}
              </strong>{' '}
              and its saved assessment information.
            </p>

            <div className="flex items-center justify-end gap-2.5 mt-6">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-full border border-[#D4DAD0] bg-white text-[13px] font-medium text-[#162117] hover:bg-[#F4F5F0] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-5 py-2 rounded-full bg-[#991B1B] text-white text-[13px] font-semibold hover:bg-[#7F1D1D] cursor-pointer"
              >
                Delete plan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PDF Ready Confirmation Modal */}
      {showPdfModal && pdfResult && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ww-saved-pdf-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#162117]/35 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowPdfModal(false);
          }}
        >
          <div className="w-full max-w-[420px] rounded-2xl bg-white border border-[#EAEDE8] p-7 shadow-xl">
            <div className="w-10 h-10 rounded-xl bg-[#ECF9E0] text-[#163300] flex items-center justify-center mb-4">
              <FileDown className="w-5 h-5" />
            </div>
            <h2
              id="ww-saved-pdf-title"
              className="text-[20px] font-bold tracking-[-0.02em] text-[#162117]"
            >
              Relocation blueprint exported
            </h2>
            <p className="text-[13.5px] text-[#626B60] mt-2 leading-relaxed">
              Your personalised relocation report for {pdfResult.label} is ready to download.
            </p>
            <div className="flex items-center justify-end gap-2.5 mt-6">
              <button
                type="button"
                onClick={() => setShowPdfModal(false)}
                className="px-4 py-2 rounded-full border border-[#D4DAD0] bg-white text-[13px] font-medium text-[#162117] hover:bg-[#F4F5F0] cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="px-5 py-2 rounded-full bg-[#163300] text-white text-[13px] font-semibold hover:bg-[#1E4400] cursor-pointer"
              >
                Download PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Side-by-side comparison modal for 2–3 selected completed plans */}
      {showCompareModal && selectedPlans.length >= 2 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ww-saved-compare-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#162117]/35 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCompareModal(false);
          }}
        >
          <div className="w-full max-w-[920px] max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-[#EAEDE8] p-6 sm:p-8 shadow-xl">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#EAEDE8]">
              <div>
                <h2
                  id="ww-saved-compare-title"
                  className="text-[20px] font-bold tracking-[-0.02em] text-[#163300]"
                >
                  Compare selected relocation plans
                </h2>
                <p className="text-[13px] text-[#626B60] mt-0.5">
                  Side-by-side comparison of your {selectedPlans.length} selected completed assessments.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCompareModal(false)}
                aria-label="Close comparison"
                className="p-1.5 rounded-lg text-[#626B60] hover:bg-[#F4F5F0] cursor-pointer"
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
                    {selectedPlans.map((p) => (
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
                    {selectedPlans.map((p) => (
                      <td key={p.id} className="py-3 px-3 font-semibold text-[#162117]">
                        {p.verdictLabel}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-[#626B60]">Offered CTC</td>
                    {selectedPlans.map((p) => (
                      <td key={p.id} className="py-3 px-3 font-medium text-[#162117]">
                        {p.annualLpa !== null ? `₹${p.annualLpa} LPA` : '—'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-[#626B60]">Projected monthly savings</td>
                    {selectedPlans.map((p) => (
                      <td key={p.id} className="py-3 px-3 font-semibold text-[#162117]">
                        {formatINR(p.destSavings ?? 0)}/mo
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-[#626B60]">Additional monthly savings</td>
                    {selectedPlans.map((p) => (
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
                    <td className="py-3 pr-4 text-[#626B60]">Savings rate</td>
                    {selectedPlans.map((p) => (
                      <td key={p.id} className="py-3 px-3 font-medium text-[#162117]">
                        {formatDisplayRate(p.savingsRate)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-[#626B60]">Upfront cash required</td>
                    {selectedPlans.map((p) => (
                      <td key={p.id} className="py-3 px-3 font-medium text-[#162117]">
                        {formatINR(p.day1Cash ?? 0)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-[#626B60]">Est. one-way commute</td>
                    {selectedPlans.map((p) => (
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
                    {selectedPlans.map((p) => (
                      <td key={p.id} className="py-3 px-3">
                        <button
                          type="button"
                          onClick={() => {
                            setShowCompareModal(false);
                            handleViewPlan(p);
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
                className="px-5 py-2 rounded-full bg-[#163300] text-white text-[13px] font-semibold hover:bg-[#1E4400] cursor-pointer"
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
