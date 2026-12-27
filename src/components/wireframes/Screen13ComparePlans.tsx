import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Check,
  ChevronDown,
  Info,
  Plus,
  PlusCircle,
  X,
} from 'lucide-react';
import { WorkspaceHeader, WorkspaceNavTab } from '../workspace/WorkspaceHeader';
import { WireframeScreenProps } from './wireframeTypes';
import { formatINR } from '../../data/relocationData';
import { formatDisplayRate } from '../../services/financialEngine';
import {
  DetailedPlanMetrics,
  WorkspacePlanSummary,
  deriveDetailedPlanMetrics,
  loadWorkspacePlans,
} from '../../services/workspaceStorage';
import { compareProjectionAssumptions } from '../../services/projectionCalculator';

function formatSignedINR(amount: number): string {
  const rounded = Math.round(amount);
  if (rounded > 0) return `+${formatINR(rounded)}`;
  if (rounded < 0) return `−${formatINR(Math.abs(rounded))}`;
  return formatINR(0);
}

function formatSignedPts(pts: number): string {
  const rounded = Math.round(pts);
  if (rounded > 0) return `+${rounded} pts`;
  if (rounded < 0) return `−${Math.abs(rounded)} pts`;
  return '0 pts';
}

const VERDICT_PILL_STYLE: Record<'favourable' | 'balanced' | 'challenging' | 'unavailable', string> = {
  favourable: 'bg-[#9FE870] text-[#163300]',
  balanced: 'bg-[#FDF5D8] text-[#7A4F01] border border-[#E7D8A8]',
  challenging: 'bg-[#FDECEC] text-[#991B1B] border border-[#F3C6C6]',
  unavailable: 'bg-[#F4F5F0] text-[#4B5847] border border-[#EAEDE8]',
};

type CategoryKey =
  | 'income'
  | 'expenses'
  | 'savings'
  | 'upfront'
  | 'housing'
  | 'commute'
  | 'scenario';

interface MatrixRow {
  label: string;
  values: (m: DetailedPlanMetrics) => string;
  raw?: (m: DetailedPlanMetrics) => number | null;
  highlightMode?: 'max' | 'min';
  highlightLabel?: string;
  isBold?: boolean;
  isVerdict?: boolean;
}

function findWinners(
  items: DetailedPlanMetrics[],
  getter: (m: DetailedPlanMetrics) => number | null,
  mode: 'max' | 'min'
): { ids: Set<string>; label: string } {
  const valid = items
    .map((m) => ({ id: m.summary.id, val: getter(m), city: m.summary.city }))
    .filter((x): x is { id: string; val: number; city: string } => x.val !== null);
  if (valid.length < 2) return { ids: new Set(), label: '' };

  const target =
    mode === 'max'
      ? Math.max(...valid.map((x) => x.val))
      : Math.min(...valid.map((x) => x.val));
  const winners = valid.filter((x) => x.val === target);
  if (winners.length === valid.length) {
    return { ids: new Set(), label: 'Tied' };
  }
  return {
    ids: new Set(winners.map((w) => w.id)),
    label: winners.length > 1 ? 'Tied' : mode === 'max' ? 'Highest' : 'Lowest',
  };
}

function readStoredSelection(): string[] {
  try {
    const raw = localStorage.getItem('ri_compare_selection');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export const Screen13ComparePlans: React.FC<WireframeScreenProps> = ({
  state,
  onUpdateState,
  onNavigate,
  onStartNewPlan,
  onRestoreState,
}) => {
  const { completedPlans, storageError } = useMemo(
    () => loadWorkspacePlans(state),
    [state]
  );

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    readStoredSelection()
  );
  const [showAddPicker, setShowAddPicker] = useState(false);
  const [swapSlotIdx, setSwapSlotIdx] = useState<number | null>(null);
  const [isMatrixExpanded, setIsMatrixExpanded] = useState(false);
  const [expandedCategories, setExpandedCategories] = useState<
    Record<CategoryKey, boolean>
  >({
    income: true,
    expenses: true,
    savings: true,
    upfront: true,
    housing: true,
    commute: true,
    scenario: true,
  });

  // Sync valid selectedIds with existing completed plans and persist to localStorage
  useEffect(() => {
    const validIds = new Set(completedPlans.map((p) => p.id));
    setSelectedIds((prev) => {
      const cleaned = prev.filter((id) => validIds.has(id)).slice(0, 3);
      if (cleaned.length !== prev.length) {
        try {
          localStorage.setItem('ri_compare_selection', JSON.stringify(cleaned));
        } catch {
          // non-fatal
        }
      }
      return cleaned;
    });
  }, [completedPlans]);

  const persistSelection = (next: string[]) => {
    const clamped = Array.from(new Set(next)).slice(0, 3);
    setSelectedIds(clamped);
    try {
      localStorage.setItem('ri_compare_selection', JSON.stringify(clamped));
    } catch {
      // non-fatal
    }
  };

  const selectedSummaries = useMemo(
    () =>
      selectedIds
        .map((id) => completedPlans.find((p) => p.id === id))
        .filter((p): p is WorkspacePlanSummary => Boolean(p)),
    [selectedIds, completedPlans]
  );

  const comparedMetrics = useMemo(
    () => selectedSummaries.map((p) => deriveDetailedPlanMetrics(p)),
    [selectedSummaries]
  );

  const eligibleUnselected = useMemo(
    () => completedPlans.filter((p) => !selectedIds.includes(p.id)),
    [completedPlans, selectedIds]
  );

  const handleNavTab = (tab: WorkspaceNavTab) => {
    if (tab === 'compare') return;
    if (tab === 'overview') onNavigate(2);
    if (tab === 'saved') onNavigate(12);
  };

  const handleEvaluateAnother = () => {
    if (onStartNewPlan) {
      onStartNewPlan();
    } else {
      onNavigate(3);
    }
  };

  const handleRemoveFromComparison = (id: string) => {
    persistSelection(selectedIds.filter((x) => x !== id));
    setSwapSlotIdx(null);
  };

  const handleAddPlan = (id: string) => {
    if (selectedIds.length >= 3 || selectedIds.includes(id)) return;
    persistSelection([...selectedIds, id]);
    setShowAddPicker(false);
  };

  const handleSwapPlan = (slotIdx: number, newId: string) => {
    if (selectedIds.includes(newId)) {
      setSwapSlotIdx(null);
      return;
    }
    const next = [...selectedIds];
    next[slotIdx] = newId;
    persistSelection(next);
    setSwapSlotIdx(null);
  };

  const handleToggleSelectInEmptyState = (id: string) => {
    if (selectedIds.includes(id)) {
      persistSelection(selectedIds.filter((x) => x !== id));
    } else if (selectedIds.length < 3) {
      persistSelection([...selectedIds, id]);
    }
  };

  const restorePlanSnapshot = (plan: WorkspacePlanSummary) => {
    const nextSnapshot = {
      ...plan.stateSnapshot,
      savedPlanId:
        plan.id === '__active_draft__' ? plan.stateSnapshot.savedPlanId : plan.id,
    };
    if (onRestoreState) {
      onRestoreState(nextSnapshot);
    } else {
      onUpdateState(nextSnapshot);
    }
  };

  const handleViewBlueprint = (plan: WorkspacePlanSummary) => {
    restorePlanSnapshot(plan);
    onNavigate(11);
  };

  const handleEditPlan = (plan: WorkspacePlanSummary) => {
    restorePlanSnapshot(plan);
    onNavigate(5);
  };

  const toggleCategory = (key: CategoryKey) => {
    setExpandedCategories((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // State 12.04 — Fewer than 2 completed assessments exist
  if (completedPlans.length < 2) {
    return (
      <div className="ww-scope min-h-screen w-full bg-[#F4F5F0] text-[#162117] flex flex-col">
        <WorkspaceHeader
          activeTab="compare"
          onLogoClick={() => onNavigate(1)}
          onSelectTab={handleNavTab}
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
              <ArrowLeftRight className="w-5 h-5" strokeWidth={2} />
            </div>

            <h1 className="text-[26px] sm:text-[28px] font-bold tracking-[-0.025em] leading-[1.2] text-[#163300]">
              Need at least two completed plans to compare
            </h1>

            <p className="text-[14px] text-[#626B60] mt-3 leading-relaxed max-w-[400px] mx-auto">
              Complete another relocation assessment to compare the financial and practical outcomes of your opportunities.
              {completedPlans.length === 1 && (
                <span className="block mt-1">
                  You currently have 1 completed plan ({completedPlans[0].origin} → {completedPlans[0].city}).
                </span>
              )}
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 mt-7">
              <button
                type="button"
                onClick={() => onNavigate(12)}
                className="px-5 py-2.5 rounded-full border border-[#D4DAD0] bg-white text-[13.5px] font-medium text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer"
              >
                View saved plans
              </button>
              <button
                type="button"
                onClick={handleEvaluateAnother}
                className="px-5 py-2.5 rounded-full bg-[#163300] text-white text-[13.5px] font-semibold hover:bg-[#1E4400] transition-colors cursor-pointer"
              >
                Evaluate another offer
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Two or more completed plans exist, but fewer than 2 are selected — let the user pick!
  if (comparedMetrics.length < 2) {
    return (
      <div className="ww-scope min-h-screen w-full bg-white text-[#162117] flex flex-col">
        <WorkspaceHeader
          activeTab="compare"
          onLogoClick={() => onNavigate(1)}
          onSelectTab={handleNavTab}
          compareCount={selectedIds.length}
        />

        <main className="flex-1 w-full max-w-[820px] mx-auto px-5 sm:px-8 pt-10 pb-16">
          <header className="pb-6 border-b border-[#EAEDE8]">
            <h1 className="text-[30px] sm:text-[34px] font-bold tracking-[-0.025em] leading-[1.15] text-[#163300]">
              Select plans to compare
            </h1>
            <p className="text-[14.5px] text-[#626B60] mt-2 leading-relaxed">
              Choose two or three completed relocation assessments to compare their financial and practical outcomes side by side.
            </p>
          </header>

          <div className="mt-6 rounded-2xl border border-[#EAEDE8] bg-white divide-y divide-[#EAEDE8] overflow-hidden">
            {completedPlans.map((plan) => {
              const checked = selectedIds.includes(plan.id);
              const disabled = !checked && selectedIds.length >= 3;
              return (
                <button
                  key={plan.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleToggleSelectInEmptyState(plan.id)}
                  className={`w-full px-5 py-4 flex items-center justify-between gap-4 text-left transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    checked ? 'bg-[#F6FBF1]' : 'bg-white hover:bg-[#FAFBF9]'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                        checked
                          ? 'bg-[#163300] border-[#163300] text-white'
                          : 'border-[#C5CCC0] bg-white'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3" strokeWidth={2.5} />}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold text-[#162117] truncate">
                        {plan.origin} → {plan.city}
                      </div>
                      <div className="text-[12.5px] text-[#626B60] mt-0.5 tabular-nums truncate">
                        {plan.annualLpa !== null ? `₹${plan.annualLpa} LPA · ` : ''}
                        {plan.neighbourhood} · Updated {plan.updatedLabel}
                      </div>
                    </div>
                  </div>
                  <span className="text-[13px] font-semibold text-[#163300] tabular-nums shrink-0">
                    {formatSignedINR(plan.savingsDeltaMonthly ?? 0)} / mo
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-5 flex items-center justify-between gap-4">
            <span className="text-[13px] text-[#626B60]">
              {selectedIds.length} selected (minimum 2, maximum 3)
            </span>
            <button
              type="button"
              onClick={() => onNavigate(12)}
              className="text-[13px] font-medium text-[#162117] underline underline-offset-4 hover:text-[#163300] cursor-pointer"
            >
              Manage saved plans
            </button>
          </div>
        </main>
      </div>
    );
  }

  // Detect differing baselines (origin city, current take-home, or commitments)
  const uniqueOrigins = new Set(comparedMetrics.map((m) => m.summary.origin.toLowerCase()));
  const uniqueCurrentSal = new Set(
    comparedMetrics.map((m) => m.summary.currentTakeHome ?? 0)
  );
  const uniqueCommitments = new Set(
    comparedMetrics.map((m) => m.summary.commitments ?? 0)
  );
  const hasDifferentBaselines =
    uniqueOrigins.size > 1 || uniqueCurrentSal.size > 1 || uniqueCommitments.size > 1;

  // Detect differing projection assumptions or legacy model versions across compared plans
  const projectionAssumptionComparison = compareProjectionAssumptions(
    comparedMetrics.map((m) => ({
      id: m.summary.id,
      label: `${m.summary.origin} → ${m.summary.city}`,
      assumptions: m.projectionAssumptions,
      modelVersion: m.projectionModelVersion,
    }))
  );

  // Dynamic objective metric winners (handling ties accurately!)
  const savingsWinners = findWinners(
    comparedMetrics,
    (m) => m.summary.destSavings,
    'max'
  );
  const deltaWinners = findWinners(
    comparedMetrics,
    (m) => m.summary.savingsDeltaMonthly,
    'max'
  );
  const upfrontWinners = findWinners(
    comparedMetrics,
    (m) => m.summary.day1Cash,
    'min'
  );
  const commuteWinners = findWinners(
    comparedMetrics,
    (m) => (m.commuteDurationApplicable ? m.summary.commuteMin : null),
    'min'
  );
  const recoveryWinners = findWinners(
    comparedMetrics,
    (m) => m.summary.recoveryMonths,
    'min'
  );

  const cityNamesForWinners = (ids: Set<string>) =>
    comparedMetrics
      .filter((m) => ids.has(m.summary.id))
      .map((m) => m.summary.city)
      .join(' & ');

  // Shared horizontal bar scales
  const maxSavingsAbs = Math.max(
    1,
    ...comparedMetrics.map((m) => Math.abs(m.summary.destSavings ?? 0))
  );
  const maxUpfront = Math.max(
    1,
    ...comparedMetrics.map((m) => m.summary.day1Cash ?? 0)
  );
  const maxCommute = Math.max(
    1,
    ...comparedMetrics.map((m) => m.summary.commuteMin ?? 0)
  );

  const categories: { key: CategoryKey; title: string; rows: MatrixRow[] }[] = [
    {
      key: 'income',
      title: 'Income and compensation',
      rows: [
        {
          label: 'Offered annual CTC',
          values: (m) =>
            m.summary.annualLpa !== null ? `₹${m.summary.annualLpa} LPA` : '—',
        },
        {
          label: 'Fixed gross monthly salary (est.)',
          values: (m) =>
            m.grossMonthly !== null
              ? formatINR(m.grossMonthly)
              : m.salaryIsUserProvided
              ? 'N/A (user-provided)'
              : m.salaryIsLegacyEstimate
              ? 'Legacy plan'
              : '—',
        },
        {
          label: 'Estimated taxes & deductions',
          values: (m) =>
            m.estTaxesMonthly !== null
              ? formatINR(m.estTaxesMonthly)
              : m.salaryIsUserProvided
              ? 'N/A (direct input)'
              : m.salaryIsLegacyEstimate
              ? 'Legacy plan'
              : '—',
        },
        {
          label: 'Monthly take-home salary',
          values: (m) =>
            `${formatINR(m.summary.destTakeHome ?? 0)}${
              m.salaryIsUserProvided
                ? ' (user-provided)'
                : m.salaryIsLegacyEstimate
                ? ' (legacy est.)'
                : ''
            }`,
          isBold: true,
        },
      ],
    },
    {
      key: 'expenses',
      title: 'Monthly expenses',
      rows: [
        {
          label: 'Monthly financial commitments',
          values: (m) => formatINR(m.summary.commitments ?? 0),
        },
        {
          label: 'Housing rent',
          values: (m) => formatINR(m.rent),
        },
        {
          label: 'Food & groceries',
          values: (m) => formatINR(m.food),
        },
        {
          label: 'Commute & transportation',
          values: (m) =>
            `${formatINR(m.trans)}${
              m.commuteIsManualOverride
                ? ' (user budget)'
                : m.commuteIsLegacyEstimate
                ? ' (legacy)'
                : ''
            }`,
        },
        {
          label: 'Utilities',
          values: (m) => formatINR(m.util),
        },
        {
          label: 'Lifestyle expenses',
          values: (m) => formatINR(m.lifestyle),
        },
        {
          label: 'Other recurring expenses',
          values: (m) => formatINR(m.otherRecurring),
        },
        {
          label: 'Total monthly living expenses',
          values: (m) => formatINR(m.summary.destLiving ?? 0),
          isBold: true,
        },
      ],
    },
    {
      key: 'savings',
      title: 'Savings and financial outcomes',
      rows: [
        {
          label: 'Current monthly savings',
          values: (m) => formatINR(m.summary.currentSavings ?? 0),
        },
        {
          label: 'Projected monthly savings',
          values: (m) => formatINR(m.summary.destSavings ?? 0),
          raw: (m) => m.summary.destSavings,
          highlightMode: 'max',
          highlightLabel: 'Highest',
          isBold: true,
        },
        {
          label: 'Additional monthly savings',
          values: (m) => `${formatSignedINR(m.summary.savingsDeltaMonthly ?? 0)} / mo`,
          raw: (m) => m.summary.savingsDeltaMonthly,
          highlightMode: 'max',
          highlightLabel: 'Highest',
          isBold: true,
        },
        {
          label: 'Annual savings difference',
          values: (m) =>
            formatSignedINR((m.summary.savingsDeltaMonthly ?? 0) * 12),
        },
        {
          label: 'Current savings rate',
          values: (m) => formatDisplayRate(m.currentSavingsRate, '—'),
        },
        {
          label: 'Projected savings rate',
          values: (m) => formatDisplayRate(m.summary.savingsRate, '—'),
          raw: (m) => m.summary.savingsRate,
          highlightMode: 'max',
          highlightLabel: 'Highest',
        },
        {
          label: 'Change in savings rate',
          values: (m) =>
            m.savingsRateDeltaPts !== null
              ? formatSignedPts(m.savingsRateDeltaPts)
              : '—',
        },
        {
          label: '3-year cumulative savings (est.)',
          values: (m) =>
            m.projection3YrBalance !== null
              ? `${formatINR(m.projection3YrBalance)}${
                  m.hasLegacyProjection ? ' (legacy)' : ''
                }`
              : 'Unavailable',
          raw: (m) =>
            projectionAssumptionComparison.hasMismatch || m.hasLegacyProjection
              ? null
              : m.projection3YrBalance,
          highlightMode: 'max',
          highlightLabel: 'Highest',
          isBold: true,
        },
        {
          label: '3-year net after non-refundable costs',
          values: (m) =>
            m.projection3YrNetAfterRelocationCost !== null
              ? formatINR(m.projection3YrNetAfterRelocationCost)
              : 'Unavailable',
          raw: (m) =>
            projectionAssumptionComparison.hasMismatch || m.hasLegacyProjection
              ? null
              : m.projection3YrNetAfterRelocationCost,
          highlightMode: 'max',
          highlightLabel: 'Highest',
        },
      ],
    },
    {
      key: 'upfront',
      title: 'Upfront relocation costs',
      rows: [
        {
          label: 'Refundable security deposit',
          values: (m) =>
            `${formatINR(m.summary.refundableDeposit ?? 0)} (${m.depositMonths} mo)`,
        },
        {
          label: 'Brokerage',
          values: (m) => formatINR(m.brokerageFee),
        },
        {
          label: 'Moving expenses',
          values: (m) => formatINR(m.moversPackers),
        },
        {
          label: 'Apartment setup',
          values: (m) => formatINR(m.setupReserve),
        },
        {
          label: 'Other relocation costs',
          values: (m) => formatINR(m.otherUpfront),
        },
        {
          label: 'Total upfront cash required',
          values: (m) => formatINR(m.summary.day1Cash ?? 0),
          raw: (m) => m.summary.day1Cash,
          highlightMode: 'min',
          highlightLabel: 'Lowest',
          isBold: true,
        },
        {
          label: 'Total non-refundable expenses',
          values: (m) => formatINR(m.summary.nonRecoverableCost ?? 0),
          raw: (m) => m.summary.nonRecoverableCost,
          highlightMode: 'min',
          highlightLabel: 'Lowest',
        },
        {
          label: 'Estimated recovery period',
          values: (m) =>
            m.summary.recoveryMonths !== null
              ? `~${m.summary.recoveryMonths} mo`
              : 'No payback',
          raw: (m) => m.summary.recoveryMonths,
          highlightMode: 'min',
          highlightLabel: 'Fastest',
        },
      ],
    },
    {
      key: 'housing',
      title: 'Housing and neighbourhood',
      rows: [
        {
          label: 'Preferred neighbourhood',
          values: (m) => m.summary.neighbourhood,
        },
        {
          label: 'Housing preference',
          values: (m) => m.housingLabel,
        },
        {
          label: 'Estimated monthly rent',
          values: (m) => `${formatINR(m.rent)} / mo`,
        },
        {
          label: 'Deposit requirement',
          values: (m) => `${m.depositMonths} months (refundable)`,
        },
      ],
    },
    {
      key: 'commute',
      title: 'Workplace and commute',
      rows: [
        {
          label: 'Workplace location',
          values: (m) => m.summary.workplace,
        },
        {
          label: 'Preferred transport mode',
          values: (m) => m.transportLabel,
        },
        {
          label: 'Estimated commute distance',
          values: (m) => `${m.commuteKm.toFixed(1)} km`,
        },
        {
          label: 'Estimated one-way commute',
          values: (m) =>
            m.commuteDurationApplicable && m.summary.commuteMin !== null
              ? `~${m.summary.commuteMin} min`
              : 'Not applicable (remote)',
          raw: (m) => (m.commuteDurationApplicable ? m.summary.commuteMin : null),
          highlightMode: 'min',
          highlightLabel: 'Shortest',
        },
        {
          label: 'Office attendance frequency',
          values: (m) => m.officeDaysLabel,
        },
        {
          label: 'Maximum acceptable commute',
          values: (m) => `${m.maxAcceptableCommute} min`,
        },
      ],
    },
    {
      key: 'scenario',
      title: 'Scenario assumptions',
      rows: [
        {
          label: 'Financial attractiveness',
          values: (m) => m.summary.verdictLabel || 'Incomplete assessment',
          isVerdict: true,
        },
        {
          label: 'Cash readiness',
          values: (m) => m.cashReadinessLabel,
        },
        {
          label: 'Available relocation funds',
          values: (m) =>
            m.availableFunds !== null ? formatINR(m.availableFunds) : 'Not provided',
        },
        {
          label: 'Funding shortfall',
          values: (m) =>
            m.fundingShortfall === null
              ? 'Unknown'
              : m.fundingShortfall > 0
              ? formatINR(m.fundingShortfall)
              : '₹0 (covered)',
        },
        {
          label: 'Emergency buffer status',
          values: (m) =>
            !m.bufferAssessed || m.bufferTargetAmount === null
              ? 'Not assessed'
              : m.bufferShortfall !== null && m.bufferShortfall > 0
              ? `${formatINR(m.bufferShortfall)} below target`
              : m.availableFunds !== null && (m.fundingShortfall ?? 0) === 0
              ? 'Covered'
              : `Target ${formatINR(m.bufferTargetAmount)}`,
        },
        {
          label: 'Verdict model',
          values: (m) =>
            m.hasLegacyVerdict ? 'Legacy (preserved)' : m.verdictModelVersion,
        },
        {
          label: 'Accommodation adjustment',
          values: (m) => m.accommodationAdjustment,
        },
        {
          label: 'Office attendance adjustment',
          values: (m) => m.officeAdjustment,
        },
        {
          label: 'Annual rent escalation',
          values: (m) => `${m.annualRentIncreasePct}% / year`,
        },
        {
          label: 'Annual salary growth',
          values: (m) => `${m.annualSalaryGrowthPct}% / year`,
        },
        {
          label: 'Non-rent expense inflation',
          values: (m) => `${m.annualNonRentInflationPct}% / year`,
        },
        {
          label: 'Hypothetical investment return',
          values: (m) => `${m.annualInvestmentReturnPct}% p.a.`,
        },
        {
          label: 'Projection model',
          values: (m) =>
            m.hasLegacyProjection
              ? 'Legacy (preserved)'
              : m.projectionModelVersion,
        },
        {
          label: 'Custom expense overrides',
          values: (m) => m.customOverridesLabel,
        },
      ],
    },
  ];

  return (
    <div className="ww-scope min-h-screen w-full bg-white text-[#162117] flex flex-col">
      <WorkspaceHeader
        activeTab="compare"
        onLogoClick={() => onNavigate(1)}
        onSelectTab={handleNavTab}
        compareCount={comparedMetrics.length}
      />

      <main className="flex-1 w-full max-w-[1160px] mx-auto px-5 sm:px-8 pt-9 sm:pt-11 pb-16 space-y-7">
        {/* Page Introduction */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#EAEDE8]">
          <div>
            <h1 className="text-[30px] sm:text-[34px] font-bold tracking-[-0.025em] leading-[1.15] text-[#163300]">
              Which opportunity works best for you?
            </h1>
            <p className="text-[14.5px] text-[#626B60] mt-1.5 leading-relaxed">
              Compare the financial and practical outcomes of your relocation plans side by side.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0 self-start sm:self-auto">
            <span className="text-[12.5px] text-[#626B60] tabular-nums whitespace-nowrap">
              Comparing {comparedMetrics.length} of 3 plans
            </span>
            {comparedMetrics.length < 3 && eligibleUnselected.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowAddPicker((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#D4DAD0] bg-white text-[13px] font-medium text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add another plan</span>
                </button>

                {showAddPicker && (
                  <div className="absolute right-0 top-full mt-2 w-72 rounded-xl border border-[#EAEDE8] bg-white shadow-lg py-2 z-30">
                    <div className="px-3.5 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-[#626B60]">
                      Add completed plan
                    </div>
                    {eligibleUnselected.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleAddPlan(p.id)}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-[#F4F5F0] transition-colors cursor-pointer"
                      >
                        <div className="text-[13px] font-semibold text-[#162117]">
                          {p.origin} → {p.city}
                        </div>
                        <div className="text-[11.5px] text-[#626B60] tabular-nums mt-0.5">
                          {p.annualLpa !== null ? `₹${p.annualLpa} LPA · ` : ''}
                          {p.neighbourhood} · Updated {p.updatedLabel}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        {/* Baseline difference disclosure */}
        {hasDifferentBaselines && (
          <div className="flex items-start gap-2.5 rounded-xl border border-[#E7D8A8] bg-[#FDF5D8] px-4 py-3 text-[12.5px] text-[#7A4F01]">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Selected plans use different origin baselines (city, current take-home salary, or fixed commitments). Review the detailed comparison below before relying solely on savings deltas.
            </span>
          </div>
        )}

        {/* Projection assumption mismatch disclosure */}
        {projectionAssumptionComparison.hasMismatch &&
          projectionAssumptionComparison.summary && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[#E7D8A8] bg-[#FDF5D8] px-4 py-3 text-[12.5px] text-[#7A4F01]">
              <Info className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{projectionAssumptionComparison.summary}</span>
            </div>
          )}

        {/* Plan Overview Cards (strictly 2 equal columns for 2 plans, 3 for 3 plans) */}
        <section
          aria-label="Compared relocation plans"
          className={`grid grid-cols-1 gap-5 ${
            comparedMetrics.length === 2 ? 'md:grid-cols-2' : 'lg:grid-cols-3 md:grid-cols-2'
          }`}
        >
          {comparedMetrics.map((m, idx) => {
            const p = m.summary;
            const tone = p.verdictTone || 'unavailable';
            const swapOptions = eligibleUnselected;

            return (
              <article
                key={p.id}
                className="relative rounded-2xl border border-[#EAEDE8] bg-white p-6 flex flex-col justify-between"
              >
                <div>
                  {/* Swap selector + remove button */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="relative">
                      <button
                        type="button"
                        disabled={swapOptions.length === 0}
                        onClick={() =>
                          setSwapSlotIdx((prev) => (prev === idx ? null : idx))
                        }
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F4F5F0] border border-[#EAEDE8] text-[12px] font-medium text-[#162117] ${
                          swapOptions.length > 0
                            ? 'hover:border-[#C5CCC0] cursor-pointer'
                            : 'cursor-default'
                        }`}
                      >
                        <span className="truncate max-w-[180px]">
                          {p.origin} → {p.city}
                        </span>
                        {swapOptions.length > 0 && (
                          <ChevronDown className="w-3.5 h-3.5 text-[#626B60]" />
                        )}
                      </button>

                      {swapSlotIdx === idx && swapOptions.length > 0 && (
                        <div className="absolute left-0 top-full mt-1.5 w-64 rounded-xl border border-[#EAEDE8] bg-white shadow-lg py-1.5 z-30">
                          <div className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.05em] text-[#626B60]">
                            Swap with
                          </div>
                          {swapOptions.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => handleSwapPlan(idx, opt.id)}
                              className="w-full px-3 py-2 text-left hover:bg-[#F4F5F0] cursor-pointer"
                            >
                              <div className="text-[12.5px] font-semibold text-[#162117]">
                                {opt.origin} → {opt.city}
                              </div>
                              <div className="text-[11px] text-[#626B60] tabular-nums">
                                {opt.annualLpa !== null ? `₹${opt.annualLpa} LPA · ` : ''}
                                {opt.neighbourhood}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRemoveFromComparison(p.id)}
                      aria-label={`Remove ${p.origin} to ${p.city} from comparison`}
                      title="Remove from comparison (does not delete saved plan)"
                      className="p-1 rounded-full text-[#8A9387] hover:bg-[#F4F5F0] hover:text-[#162117] transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* City & Verdict */}
                  <div className="flex flex-wrap items-start justify-between gap-2 mt-4">
                    <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[#163300]">
                      {p.city}
                    </h2>
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${VERDICT_PILL_STYLE[tone]}`}
                      >
                        {p.verdictLabel || 'Incomplete assessment'}
                      </span>
                      {p.cashReadinessLabel && (
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-medium border whitespace-nowrap ${
                            p.cashReadinessStatus === 'ready'
                              ? 'bg-[#ECF9E0] text-[#163300] border-[#CFE3BC]'
                              : p.cashReadinessStatus === 'limited_buffer'
                              ? 'bg-[#FDF5D8] text-[#7A4F01] border-[#E7D8A8]'
                              : p.cashReadinessStatus === 'shortfall'
                              ? 'bg-[#FDECEC] text-[#991B1B] border-[#F3C6C6]'
                              : 'bg-[#F4F5F0] text-[#626B60] border-[#D5DBD2]'
                          }`}
                        >
                          {p.cashReadinessLabel}
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="text-[12.5px] text-[#626B60] mt-1">
                    {p.annualLpa !== null ? `₹${p.annualLpa} LPA · ` : ''}
                    {p.neighbourhood} · {m.housingLabel} · {p.workplace}
                  </p>

                  {/* Primary savings impact */}
                  <div className="pt-4 mt-4 border-t border-[#EAEDE8]">
                    <span className="text-[11.5px] text-[#626B60] block">
                      Est. additional monthly savings
                    </span>
                    <div
                      className={`text-[28px] font-bold tracking-[-0.03em] leading-tight mt-0.5 tabular-nums ${
                        (p.savingsDeltaMonthly ?? 0) < 0
                          ? 'text-[#991B1B]'
                          : 'text-[#162117]'
                      }`}
                    >
                      {formatSignedINR(p.savingsDeltaMonthly ?? 0)}{' '}
                      <span className="text-[13px] font-normal text-[#626B60]">
                        / mo
                      </span>
                    </div>
                  </div>

                  {/* Advantage & Trade-off */}
                  <div className="space-y-2.5 pt-4 mt-4 border-t border-[#EAEDE8] text-[12.5px] leading-relaxed">
                    <div className="flex items-start gap-2 text-[#4B5847]">
                      <PlusCircle className="w-4 h-4 text-[#163300] shrink-0 mt-0.5" />
                      <span>
                        <strong className="font-semibold text-[#162117]">
                          Advantage:
                        </strong>{' '}
                        {m.advantageText}
                      </span>
                    </div>
                    <div className="flex items-start gap-2 text-[#4B5847]">
                      <Info className="w-4 h-4 text-[#626B60] shrink-0 mt-0.5" />
                      <span>
                        <strong className="font-semibold text-[#162117]">
                          Trade-off:
                        </strong>{' '}
                        {m.tradeOffText}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Card actions */}
                <div className="flex flex-wrap items-center gap-2 mt-6">
                  <button
                    type="button"
                    onClick={() => handleViewBlueprint(p)}
                    className="px-4 py-2 rounded-full bg-[#163300] text-white text-[12.5px] font-semibold hover:bg-[#1E4400] transition-colors cursor-pointer"
                  >
                    View blueprint
                  </button>
                  <button
                    type="button"
                    onClick={() => handleEditPlan(p)}
                    className="px-4 py-2 rounded-full border border-[#D4DAD0] bg-white text-[12.5px] font-medium text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer"
                  >
                    Edit plan
                  </button>
                </div>
              </article>
            );
          })}
        </section>

        {/* Key Decision Metrics at a Glance */}
        <section
          aria-labelledby="ww-key-metrics-heading"
          className="rounded-2xl border border-[#EAEDE8] bg-white p-6 sm:p-7"
        >
          <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 pb-5 border-b border-[#EAEDE8]">
            <div>
              <h2
                id="ww-key-metrics-heading"
                className="text-[16.5px] font-semibold text-[#162117]"
              >
                Key decision metrics at a glance
              </h2>
              <p className="text-[12.5px] text-[#626B60] mt-0.5">
                Comparing savings, upfront cash required, recovery period, and one-way commute.
              </p>
            </div>
            {!hasDifferentBaselines && (
              <span className="text-[12px] text-[#626B60] tabular-nums">
                Baseline: {comparedMetrics[0].summary.origin} (
                {formatINR(comparedMetrics[0].summary.currentSavings ?? 0)}/mo savings)
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-7 pt-5">
            {/* Bar 1: Projected monthly savings */}
            <div className="space-y-3">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#626B60] block">
                Projected monthly savings
              </span>
              {comparedMetrics.map((m) => {
                const val = m.summary.destSavings ?? 0;
                const isBest = savingsWinners.ids.has(m.summary.id);
                const width = val > 0 ? Math.min(100, (val / maxSavingsAbs) * 100) : 0;
                return (
                  <div key={`sav-${m.summary.id}`}>
                    <div className="flex items-baseline justify-between gap-2 text-[12.5px] mb-1">
                      <span
                        className={
                          isBest
                            ? 'font-semibold text-[#162117]'
                            : 'text-[#626B60]'
                        }
                      >
                        {m.summary.city}
                      </span>
                      <span
                        className={`tabular-nums ${
                          val < 0
                            ? 'text-[#991B1B] font-semibold'
                            : isBest
                            ? 'font-semibold text-[#162117]'
                            : 'text-[#626B60]'
                        }`}
                      >
                        {formatINR(val)} / mo
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#EAEDE8] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          val < 0
                            ? 'bg-[#991B1B]'
                            : isBest
                            ? 'bg-[#163300]'
                            : 'bg-[#B9C2B4]'
                        }`}
                        style={{ width: `${width}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Bar 2: Upfront cash required */}
            <div className="space-y-3">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#626B60] block">
                Upfront cash required
              </span>
              {comparedMetrics.map((m) => {
                const val = m.summary.day1Cash ?? 0;
                const isBest = upfrontWinners.ids.has(m.summary.id);
                const width = Math.min(100, (val / maxUpfront) * 100);
                return (
                  <div key={`cash-${m.summary.id}`}>
                    <div className="flex items-baseline justify-between gap-2 text-[12.5px] mb-1">
                      <span
                        className={
                          isBest
                            ? 'font-semibold text-[#162117]'
                            : 'text-[#626B60]'
                        }
                      >
                        {m.summary.city}
                      </span>
                      <span
                        className={`tabular-nums ${
                          isBest
                            ? 'font-semibold text-[#162117]'
                            : 'text-[#626B60]'
                        }`}
                      >
                        {formatINR(val)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#EAEDE8] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          isBest ? 'bg-[#163300]' : 'bg-[#B9C2B4]'
                        }`}
                        style={{ width: `${width}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Bar 3: One-way commute */}
            <div className="space-y-3">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#626B60] block">
                One-way commute
              </span>
              {comparedMetrics.map((m) => {
                const val = m.summary.commuteMin ?? 0;
                const isBest = commuteWinners.ids.has(m.summary.id);
                const width = Math.min(100, (val / maxCommute) * 100);
                return (
                  <div key={`com-${m.summary.id}`}>
                    <div className="flex items-baseline justify-between gap-2 text-[12.5px] mb-1">
                      <span
                        className={
                          isBest
                            ? 'font-semibold text-[#162117]'
                            : 'text-[#626B60]'
                        }
                      >
                        {m.summary.city}
                      </span>
                      <span
                        className={`tabular-nums ${
                          isBest
                            ? 'font-semibold text-[#162117]'
                            : 'text-[#626B60]'
                        }`}
                      >
                        {m.commuteDurationApplicable && m.summary.commuteMin !== null
                          ? `~${val} min`
                          : 'Remote (N/A)'}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#EAEDE8] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          isBest ? 'bg-[#163300]' : 'bg-[#B9C2B4]'
                        }`}
                        style={{ width: `${width}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Secondary compact stats row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-5 mt-6 border-t border-[#EAEDE8] text-[12px]">
            <div>
              <span className="text-[#626B60] block">Additional monthly savings</span>
              <span className="font-semibold text-[#162117] tabular-nums mt-0.5 block">
                {comparedMetrics
                  .map(
                    (m) =>
                      `${m.summary.city}: ${formatSignedINR(
                        m.summary.savingsDeltaMonthly ?? 0
                      )}`
                  )
                  .join(' · ')}
              </span>
            </div>
            <div>
              <span className="text-[#626B60] block">Projected savings rate</span>
              <span className="font-semibold text-[#162117] tabular-nums mt-0.5 block">
                {comparedMetrics
                  .map((m) => `${m.summary.city}: ${formatDisplayRate(m.summary.savingsRate)}`)
                  .join(' · ')}
              </span>
            </div>
            <div>
              <span className="text-[#626B60] block">Non-refundable expenses</span>
              <span className="font-semibold text-[#162117] tabular-nums mt-0.5 block">
                {comparedMetrics
                  .map(
                    (m) =>
                      `${m.summary.city}: ${formatINR(
                        m.summary.nonRecoverableCost ?? 0
                      )}`
                  )
                  .join(' · ')}
              </span>
            </div>
            <div>
              <span className="text-[#626B60] block">Est. cost recovery</span>
              <span className="font-semibold text-[#162117] tabular-nums mt-0.5 block">
                {comparedMetrics
                  .map(
                    (m) =>
                      `${m.summary.city}: ${
                        m.summary.recoveryMonths !== null
                          ? `~${m.summary.recoveryMonths} mo`
                          : 'No payback'
                      }`
                  )
                  .join(' · ')}
              </span>
            </div>
          </div>
        </section>

        {/* Dynamic Comparative Insights (handles ties accurately; no overall winner declared) */}
        <section
          aria-label="Comparative insights"
          className="rounded-2xl border border-[#EAEDE8] bg-[#F4F5F0] px-6 py-4 text-[13px] text-[#4B5847]"
        >
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 tabular-nums">
            <span>
              Highest monthly savings:{' '}
              <strong className="text-[#162117] font-semibold">
                {savingsWinners.ids.size > 0
                  ? `${cityNamesForWinners(savingsWinners.ids)} (${formatINR(
                      comparedMetrics.find((m) =>
                        savingsWinners.ids.has(m.summary.id)
                      )?.summary.destSavings ?? 0
                    )}/mo)`
                  : 'Tied across selected plans'}
              </strong>
            </span>
            <span className="text-[#C5CCC0] hidden sm:inline">|</span>
            <span>
              Lowest upfront cash:{' '}
              <strong className="text-[#162117] font-semibold">
                {upfrontWinners.ids.size > 0
                  ? `${cityNamesForWinners(upfrontWinners.ids)} (${formatINR(
                      comparedMetrics.find((m) =>
                        upfrontWinners.ids.has(m.summary.id)
                      )?.summary.day1Cash ?? 0
                    )})`
                  : 'Tied'}
              </strong>
            </span>
            <span className="text-[#C5CCC0] hidden sm:inline">|</span>
            <span>
              Shortest commute:{' '}
              <strong className="text-[#162117] font-semibold">
                {commuteWinners.ids.size > 0
                  ? `${cityNamesForWinners(commuteWinners.ids)} (~${
                      comparedMetrics.find((m) =>
                        commuteWinners.ids.has(m.summary.id)
                      )?.summary.commuteMin ?? '—'
                    } min)`
                  : comparedMetrics.every((m) => !m.commuteDurationApplicable)
                  ? 'All remote (N/A)'
                  : 'Tied'}
              </strong>
            </span>
            {recoveryWinners.ids.size > 0 && (
              <>
                <span className="text-[#C5CCC0] hidden sm:inline">|</span>
                <span>
                  Fastest recovery:{' '}
                  <strong className="text-[#162117] font-semibold">
                    {cityNamesForWinners(recoveryWinners.ids)} (~
                    {
                      comparedMetrics.find((m) =>
                        recoveryWinners.ids.has(m.summary.id)
                      )?.summary.recoveryMonths
                    }{' '}
                    mo)
                  </strong>
                </span>
              </>
            )}
          </div>
          <p className="text-[12px] text-[#626B60] mt-2">
            We do not declare a single overall winner — choose based on whether savings, upfront liquidity, or commute matters most to you.
          </p>
        </section>

        {/* Expandable Detailed Side-by-Side Comparison Matrix (12.03) */}
        <section
          aria-labelledby="ww-detailed-matrix-heading"
          className="rounded-2xl border border-[#EAEDE8] bg-white overflow-hidden"
        >
          <button
            type="button"
            aria-expanded={isMatrixExpanded}
            onClick={() => setIsMatrixExpanded((v) => !v)}
            className="w-full px-6 py-4 bg-[#FAFBF9] flex items-center justify-between gap-4 text-left hover:bg-[#F4F5F0] transition-colors cursor-pointer"
          >
            <div>
              <h2
                id="ww-detailed-matrix-heading"
                className="text-[15.5px] font-semibold text-[#162117]"
              >
                Detailed side-by-side comparison
              </h2>
              <p className="text-[12.5px] text-[#626B60] mt-0.5">
                Income, monthly expenses, savings, upfront relocation costs, housing, commute, and scenario assumptions
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#162117] shrink-0">
              <span>{isMatrixExpanded ? 'Hide details' : 'Expand details'}</span>
              <ChevronDown
                className={`w-4 h-4 text-[#626B60] transition-transform duration-200 ${
                  isMatrixExpanded ? 'rotate-180' : ''
                }`}
              />
            </span>
          </button>

          {isMatrixExpanded && (
            <div className="overflow-x-auto border-t border-[#EAEDE8]">
              <table className="w-full border-collapse text-left text-[13px] min-w-[620px]">
                <thead>
                  <tr className="border-b border-[#EAEDE8] bg-white">
                    <th className="sticky left-0 z-10 bg-white py-3.5 px-5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#626B60] w-[240px]">
                      Comparison criteria
                    </th>
                    {comparedMetrics.map((m) => (
                      <th
                        key={`th-${m.summary.id}`}
                        className="py-3.5 px-5 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#162117]"
                      >
                        {m.summary.city}
                        {m.summary.annualLpa !== null && (
                          <span className="font-normal text-[#626B60] ml-1.5 normal-case tabular-nums">
                            (₹{m.summary.annualLpa} LPA)
                          </span>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  {categories.map((cat) => {
                    const isOpen = expandedCategories[cat.key];
                    return (
                      <React.Fragment key={cat.key}>
                        <tr className="bg-[#F4F5F0] border-y border-[#EAEDE8]">
                          <td colSpan={comparedMetrics.length + 1} className="p-0">
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              onClick={() => toggleCategory(cat.key)}
                              className="w-full px-5 py-2.5 flex items-center justify-between text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[#163300] hover:bg-[#ECEEE8] transition-colors cursor-pointer"
                            >
                              <span>{cat.title}</span>
                              <ChevronDown
                                className={`w-3.5 h-3.5 text-[#626B60] transition-transform ${
                                  isOpen ? 'rotate-180' : ''
                                }`}
                              />
                            </button>
                          </td>
                        </tr>

                        {isOpen &&
                          cat.rows.map((row) => {
                            const winnerResult =
                              row.raw && row.highlightMode
                                ? findWinners(comparedMetrics, row.raw, row.highlightMode)
                                : { ids: new Set<string>(), label: '' };

                            return (
                              <tr
                                key={`${cat.key}-${row.label}`}
                                className="border-b border-[#EAEDE8] last:border-b-0"
                              >
                                <td className="sticky left-0 z-10 bg-white py-3 px-5 text-[#626B60]">
                                  {row.label}
                                </td>
                                {comparedMetrics.map((m) => {
                                  const isWinner = winnerResult.ids.has(m.summary.id);
                                  const displayVal = row.values(m);

                                  return (
                                    <td
                                      key={`${cat.key}-${row.label}-${m.summary.id}`}
                                      className={`py-3 px-5 tabular-nums ${
                                        isWinner
                                          ? 'bg-[#ECF9E0]/60 text-[#162117] font-semibold'
                                          : row.isBold
                                          ? 'font-semibold text-[#162117]'
                                          : 'text-[#162117]'
                                      }`}
                                    >
                                      {row.isVerdict && m.summary.verdictTone ? (
                                        <span
                                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${VERDICT_PILL_STYLE[m.summary.verdictTone]}`}
                                        >
                                          {displayVal}
                                        </span>
                                      ) : (
                                        <div className="flex items-center justify-between gap-2">
                                          <span>{displayVal}</span>
                                          {isWinner && winnerResult.label && (
                                            <span className="text-[10.5px] font-medium text-[#3F5928] shrink-0">
                                              {winnerResult.label}
                                            </span>
                                          )}
                                        </div>
                                      )}
                                    </td>
                                  );
                                })}
                              </tr>
                            );
                          })}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Footnote */}
        <footer className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px] text-[#626B60] pt-1">
          <span>
            Financial figures use configured planning estimates and each saved plan’s own assumptions, custom overrides, inclusions, and applied scenarios (not live market quotes).
          </span>
          <span className="shrink-0">All values in INR</span>
        </footer>
      </main>
    </div>
  );
};
