import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  FileDown,
  Info,
  Loader2,
  Pencil,
  PlusCircle,
  X,
} from 'lucide-react';
import { AssessmentHeader } from '../assessment/AssessmentHeader';
import { WireframeScreenProps } from './wireframeTypes';
import {
  CITIES,
  LIFESTYLE_TIERS,
  TRANSPORT_MODES,
  formatINR,
} from '../../data/relocationData';
import {
  buildBlueprintPdfPayload,
  computeRelocationFinancials,
  createResolvedRouteSnapshot,
  formatDisplayRate,
} from '../../services/financialEngine';
import { generateBlueprintPdf } from '../../services/blueprintPdfService';
import { upsertSavedPlan } from '../../services/workspaceStorage';
import { VERDICT_MODEL_VERSION } from '../../services/verdictCalculator';

const SHORT_HOUSING: Record<string, string> = {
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

const SHORT_TRANSPORT: Record<string, string> = {
  pub: 'Public transit',
  two: 'Two-wheeler',
  car: 'Personal car',
  cab: 'Cab or auto',
  combo: 'Metro + auto',
};

function formatSignedINR(amount: number): string {
  const rounded = Math.round(amount);
  if (rounded > 0) return `+${formatINR(rounded)}`;
  if (rounded < 0) return `−${formatINR(Math.abs(rounded))}`;
  return formatINR(0);
}

function formatSignedPts(pts: number | null): string {
  if (pts === null || !Number.isFinite(pts)) return 'Unavailable';
  const rounded = Math.round(pts);
  if (rounded > 0) return `+${rounded} pts`;
  if (rounded < 0) return `−${Math.abs(rounded)} pts`;
  return '0 pts';
}

function buildPlanFingerprint(obj: unknown): string {
  try {
    return JSON.stringify(obj);
  } catch {
    return '';
  }
}

export const Screen11BlueprintReport: React.FC<WireframeScreenProps> = ({
  state,
  onUpdateState,
  onNavigate,
  chosenNeighbourhood,
  verdict,
}) => {
  const currentCityData = CITIES[state.city] || CITIES.blr;
  const activeWp = state.wp || {
    name: currentCityData.hubs[0][0],
    lat: currentCityData.hubs[0][1],
    lng: currentCityData.hubs[0][2],
  };
  const originCity = state.from || 'Current city';
  const neighbourhoodName = chosenNeighbourhood.a[0];
  const applied = state.appliedScenario ?? null;

  // Centralised financial engine (both baseline & effective honoring Step 08 appliedScenario)
  const financials = useMemo(
    () =>
      computeRelocationFinancials(state, chosenNeighbourhood, {
        fallbackOrigin: originCity,
      }),
    [state, chosenNeighbourhood, originCity]
  );

  const baselineEst = {
    e: financials.baseline.expenseBreakdown,
    tot: financials.baseline.core.projectedLiving,
  };
  const baselineMovingCosts = financials.baseline.movingCosts;
  const effectiveProp = financials.effectiveProp;
  const effectiveExpensesBreakdown = financials.effective.expenseBreakdown;
  const effectiveLivingExpenses = financials.effective.core.projectedLiving;
  const effectiveMovingCosts = financials.effective.movingCosts;
  const effectiveCore = financials.effective.core;

  const commitments = effectiveCore.commitments;
  const currentTakeHome = effectiveCore.currentTakeHome;
  const currentLiving = effectiveCore.currentLiving;
  const currentSavings = effectiveCore.currentSavings;
  const currentSavingsRate = effectiveCore.currentSavingsRate;

  const destTakeHome = effectiveCore.projectedTakeHome;
  const destSavings = effectiveCore.projectedSavings;
  const destSavingsRate = effectiveCore.projectedSavingsRate;

  const baselineDestSavings = financials.baseline.core.projectedSavings;
  const savingsDeltaMonthly = effectiveCore.additionalMonthlySavings;
  const annualSavingsDelta = effectiveCore.annualSavingsDiff;
  const savingsRateDeltaPts = effectiveCore.savingsRateChangePts;
  const livingExpensesDelta = effectiveLivingExpenses - currentLiving;

  const totalDay1Cash = effectiveCore.totalUpfrontCash;
  const refundableDeposit = effectiveCore.refundableDeposit;
  const nonRecoverableCost = effectiveCore.nonRefundableCost;
  const recoveryMonths = effectiveCore.economicRecoveryMonths;

  const commuteEstimate = financials.effective.commuteEstimate;
  const isFullyRemote = commuteEstimate.isFullyRemote;
  const commuteMin = financials.commute.effectiveMin;
  const commuteKm = financials.commute.roadKm;
  const maxAcceptableCommute = state.maxc ?? 45;
  const isCommuteWithinLimit = isFullyRemote || commuteMin <= maxAcceptableCommute;

  const housingShort =
    applied && applied.housingMode === 'alternative'
      ? SHORT_HOUSING[effectiveProp] || applied.housingLabel
      : SHORT_HOUSING[state.prop] || 'Flat';
  const housingFullLabel = financials.assumptions.housingLabel;
  const transportShort = SHORT_TRANSPORT[state.tr] || TRANSPORT_MODES[state.tr] || 'Transit';
  const lifestyleLabel = LIFESTYLE_TIERS[state.life]?.label || 'Moderate';
  const officeDaysLabel = financials.effective.officeDaysLabel;
  const annualRentIncreasePct = financials.assumptions.annualRentIncreasePct;

  // Single source of truth: centralised verdict-v2 output from financialEngine
  const activeVerdict = financials.verdict;
  const cashReadiness = activeVerdict?.cashReadiness ?? null;
  const verdictTone: 'favourable' | 'balanced' | 'challenging' | 'unavailable' =
    activeVerdict?.attractivenessTone ?? 'unavailable';

  const verdictStyle = {
    favourable: {
      panel: 'bg-[#ECF9E0] border-[#163300]',
      badge: 'bg-[#9FE870] text-[#163300]',
      accent: 'text-[#163300]',
      divider: 'border-[#CFE3BC]',
      label: activeVerdict?.attractivenessLabel ?? 'Highly favourable',
    },
    balanced: {
      panel: 'bg-[#FDF5D8] border-[#7A4F01]',
      badge: 'bg-[#7A4F01] text-white',
      accent: 'text-[#7A4F01]',
      divider: 'border-[#E7D8A8]',
      label: activeVerdict?.attractivenessLabel ?? 'Marginal improvement',
    },
    challenging: {
      panel: 'bg-[#FDECEC] border-[#991B1B]',
      badge: 'bg-[#991B1B] text-white',
      accent: 'text-[#991B1B]',
      divider: 'border-[#F3C6C6]',
      label: activeVerdict?.attractivenessLabel ?? 'Financially challenging',
    },
    unavailable: {
      panel: 'bg-[#F4F5F0] border-[#D5DBD2]',
      badge: 'bg-[#626B60] text-white',
      accent: 'text-[#626B60]',
      divider: 'border-[#D5DBD2]',
      label: 'Incomplete assessment',
    },
  }[verdictTone];

  const cashReadinessBadgeClass =
    cashReadiness?.status === 'ready'
      ? 'bg-[#ECF9E0] text-[#163300] border-[#CFE3BC]'
      : cashReadiness?.status === 'limited_buffer'
      ? 'bg-[#FDF5D8] text-[#7A4F01] border-[#E7D8A8]'
      : cashReadiness?.status === 'shortfall'
      ? 'bg-[#FDECEC] text-[#991B1B] border-[#F3C6C6]'
      : 'bg-[#F4F5F0] text-[#626B60] border-[#D5DBD2]';

  const advantages = activeVerdict?.advantages ?? [
    'Assessment is incomplete — complete salary details in Step 03 to evaluate advantages.',
  ];
  const tradeOffs = activeVerdict?.tradeOffs ?? [
    'Destination monthly take-home income is missing or zero.',
  ];
  const mostSignificantAdvantage =
    activeVerdict?.mostSignificantAdvantage ??
    'Complete salary details in Step 03 to identify potential financial advantages.';
  const mostSignificantTradeOff =
    activeVerdict?.mostSignificantTradeOff ??
    'Destination monthly take-home income is missing or zero.';
  const recommendations = activeVerdict?.recommendations ?? [];

  // Save plan & unsaved-change tracking
  const currentPlanFingerprint = useMemo(
    () =>
      buildPlanFingerprint({
        city: state.city,
        from: originCity,
        wp: activeWp.name,
        area: neighbourhoodName,
        sal: destTakeHome,
        currentSal: currentTakeHome,
        currentExpenses: currentLiving,
        com: commitments,
        prop: state.prop,
        tr: state.tr,
        life: state.life,
        food: state.food,
        ov: state.ov,
        applied,
        depositOverride: state.depositMonthsOverride,
        brokerageOverride: state.brokerageOverride,
        moversOverride: state.moversOverride,
        setupOverride: state.setupOverride,
        availableSavings: state.availableSavings,
        emergencyBufferPreference: state.emergencyBufferPreference,
      }),
    [
      state.city,
      originCity,
      activeWp.name,
      neighbourhoodName,
      destTakeHome,
      currentTakeHome,
      currentLiving,
      commitments,
      state.prop,
      state.tr,
      state.life,
      state.food,
      state.ov,
      applied,
      state.depositMonthsOverride,
      state.brokerageOverride,
      state.moversOverride,
      state.setupOverride,
    ]
  );

  const [lastSavedFingerprint, setLastSavedFingerprint] = useState<string | null>(() => {
    if (!state.savedPlanId) return null;
    try {
      const existingStr = localStorage.getItem('ri_completed_reports');
      if (!existingStr) return null;
      const existing: any[] = JSON.parse(existingStr);
      const match = existing.find((p) => p && p.id === state.savedPlanId);
      if (match?.stateSnapshot) {
        const s = match.stateSnapshot;
        return buildPlanFingerprint({
          city: s.city,
          from: s.from || 'Current city',
          wp: s.wp?.name || activeWp.name,
          area: match.corridor || neighbourhoodName,
          sal: s.sal ?? 0,
          currentSal: s.currentSal ?? 0,
          currentExpenses: s.currentExpenses ?? 0,
          com: s.com ?? 0,
          prop: s.prop,
          tr: s.tr,
          life: s.life,
          food: s.food,
          ov: s.ov,
          applied: s.appliedScenario ?? null,
          depositOverride: s.depositMonthsOverride,
          brokerageOverride: s.brokerageOverride,
          moversOverride: s.moversOverride,
          setupOverride: s.setupOverride,
        });
      }
    } catch {
      return null;
    }
    return null;
  });
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showSavedBanner, setShowSavedBanner] = useState(false);

  const hasUnsavedChanges =
    lastSavedFingerprint === null
      ? true
      : lastSavedFingerprint !== currentPlanFingerprint;

  const isAlreadySavedCurrent =
    Boolean(state.savedPlanId) && lastSavedFingerprint === currentPlanFingerprint;

  // Baseline comparison disclosure when Step 08 scenario is applied
  const [showBaselineCompare, setShowBaselineCompare] = useState(false);
  const [showProjectionMethodology, setShowProjectionMethodology] = useState(false);

  // Review assumptions quick-jump menu
  const [reviewMenuOpen, setReviewMenuOpen] = useState(false);
  const reviewMenuRef = useRef<HTMLDivElement | null>(null);

  // Unsaved-changes guard modal when clicking Open personal dashboard
  const [showUnsavedModal, setShowUnsavedModal] = useState(false);

  // PDF Export state & modal (09.05)
  const [pdfStatus, setPdfStatus] = useState<'idle' | 'generating' | 'ready' | 'error'>('idle');
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfResult, setPdfResult] = useState<{ blob: Blob; filename: string } | null>(null);
  const [showPdfModal, setShowPdfModal] = useState(false);
  const downloadBtnRef = useRef<HTMLButtonElement | null>(null);

  // Close review dropdown on outside click
  useEffect(() => {
    if (!reviewMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (reviewMenuRef.current && !reviewMenuRef.current.contains(e.target as Node)) {
        setReviewMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [reviewMenuOpen]);

  // Accessible Escape handling & focus management for modals
  useEffect(() => {
    if (!showPdfModal && !showUnsavedModal) return;
    if (showPdfModal) {
      setTimeout(() => downloadBtnRef.current?.focus(), 0);
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showPdfModal) setShowPdfModal(false);
        if (showUnsavedModal) setShowUnsavedModal(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [showPdfModal, showUnsavedModal]);

  const executeSavePlan = (): boolean => {
    if (isAlreadySavedCurrent) {
      setShowSavedBanner(true);
      setSaveStatus('saved');
      return true;
    }

    setSaveStatus('saving');
    setSaveError(null);

    try {
      const nowIso = new Date().toISOString();
      const planId =
        state.savedPlanId ||
        `plan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      const resolvedRouteSnapshot = createResolvedRouteSnapshot(
        chosenNeighbourhood,
        state.resolvedRoute
      );
      const nextStateSnapshot = {
        ...state,
        savedPlanId: planId,
        isCompleted: true,
        resolvedRoute: resolvedRouteSnapshot,
      };

      const record = {
        id: planId,
        title: `${originCity} → ${currentCityData.name} (${neighbourhoodName})`,
        archivedAt: nowIso,
        updatedAt: nowIso,
        updated: 'Just now',
        origin: originCity,
        city: currentCityData.name,
        cityKey: state.city,
        workplace: activeWp.name,
        corridor: neighbourhoodName,
        topLocality: neighbourhoodName,
        commute: `${commuteMin} min one-way`,
        annualLpa: state.annualLpa ?? null,
        inHandSalary: destTakeHome,
        monthlyExpenses: effectiveLivingExpenses,
        commitments,
        monthlySurplus: destSavings,
        savingsRate: destSavingsRate,
        day1Cash: totalDay1Cash,
        sunkCost: nonRecoverableCost,
        deposit: refundableDeposit,
        recoveryMonths,
        verdictStatus: activeVerdict?.status ?? 'marginal_gain',
        verdictLabel: verdictStyle.label,
        verdictHeadline:
          activeVerdict?.headline ??
          'Complete salary details to generate a relocation verdict.',
        verdictModelVersion: financials.verdictModelVersion,
        cashReadinessStatus: cashReadiness?.status ?? 'unknown',
        cashReadinessLabel: cashReadiness?.label ?? 'Cash readiness unknown',
        appliedScenario: applied,
        customOverrides: state.ov,
        blueprint: {
          originCity,
          destCityName: currentCityData.name,
          workplace: activeWp.name,
          neighbourhood: neighbourhoodName,
          housing: housingFullLabel,
          transport: transportShort,
          commuteMin,
          monthlyRent: effectiveExpensesBreakdown.rent,
          monthlyTakeHome: destTakeHome,
          monthlyLiving: effectiveLivingExpenses,
          commitments,
          monthlySavings: destSavings,
          savingsRate: destSavingsRate,
          day1Cash: totalDay1Cash,
          nonRecoverableCost,
          recoveryMonths,
        },
        status: `Saved · ${verdictStyle.label}`,
        statusColor:
          verdictTone === 'favourable'
            ? 'text-[#163300] bg-[#ECF9E0]'
            : verdictTone === 'balanced'
            ? 'text-[#7A4F01] bg-[#FDF5D8]'
            : verdictTone === 'challenging'
            ? 'text-[#991B1B] bg-[#FDECEC]'
            : 'text-[#626B60] bg-[#F4F5F0]',
        stage: 'Step 9 of 9',
        progress: 100,
        stateSnapshot: nextStateSnapshot,
      };

      const result = upsertSavedPlan(record);
      if (!result.ok) {
        setSaveStatus('error');
        setSaveError(result.message);
        setShowSavedBanner(false);
        return false;
      }

      onUpdateState({ savedPlanId: planId, isCompleted: true });
      setLastSavedFingerprint(currentPlanFingerprint);
      setSaveStatus('saved');
      setShowSavedBanner(true);
      return true;
    } catch (err) {
      console.error('Failed to save relocation plan:', err);
      setSaveStatus('error');
      setSaveError(
        'Could not save your plan to browser storage. Check available space and try again.'
      );
      setShowSavedBanner(false);
      return false;
    }
  };

  const handleExportPdf = () => {
    setPdfStatus('generating');
    setPdfError(null);

    // Defer slightly so the generating indicator renders immediately
    window.setTimeout(() => {
      try {
        const payload = buildBlueprintPdfPayload(state, financials, {
          originCity,
          generatedAt: new Date().toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          }),
        });
        const result = generateBlueprintPdf(payload);
        setPdfResult(result);
        setPdfStatus('ready');
        setShowPdfModal(true);
      } catch (err) {
        console.error('PDF export failed:', err);
        setPdfStatus('error');
        setPdfError('PDF generation failed. Please try again.');
        setShowPdfModal(false);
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

  const handleOpenDashboard = () => {
    if (hasUnsavedChanges && saveStatus !== 'saved') {
      setShowUnsavedModal(true);
      return;
    }
    onNavigate(2);
  };

  const safeCurrentRate = currentSavingsRate ?? 0;
  const safeDestRate = destSavingsRate ?? 0;
  const maxRateBar = Math.max(100, safeCurrentRate, safeDestRate);
  const currentBarPct = Math.max(0, Math.min(100, (safeCurrentRate / maxRateBar) * 100));
  const destBarPct = Math.max(0, Math.min(100, (safeDestRate / maxRateBar) * 100));

  return (
    <div className="ww-scope min-h-screen w-full bg-white text-[#162117] flex flex-col">
      <AssessmentHeader
        currentStep={9}
        totalSteps={9}
        stepLabel="Relocation verdict & blueprint"
        onLogoClick={() => onNavigate(1)}
        onSavedPlansClick={() => onNavigate(12)}
      />

      {/* State 09.04 — Forest-green plan saved confirmation banner */}
      {showSavedBanner && saveStatus === 'saved' && (
        <div
          role="status"
          aria-live="polite"
          className="w-full bg-[#163300] text-white"
        >
          <div className="max-w-[920px] mx-auto px-6 sm:px-8 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-[13.5px] font-medium">
              <BookmarkCheck className="w-4 h-4 text-[#9FE870] shrink-0" />
              <span>
                Your relocation plan has been saved successfully ({originCity} → {currentCityData.name}).
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(12)}
              className="px-4 py-1.5 rounded-full bg-[#9FE870] text-[#163300] text-[12.5px] font-semibold hover:bg-[#b0ee88] transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
            >
              View saved plans
            </button>
          </div>
        </div>
      )}

      {/* Subtle notice when an upstream edit cleared a previously applied What-if scenario */}
      {!applied && state.scenarioInvalidatedNotice && (
        <div
          role="status"
          aria-live="polite"
          className="w-full bg-[#F4F5F0] border-b border-[#EAEDE8]"
        >
          <div className="max-w-[920px] mx-auto px-6 sm:px-8 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px] text-[#162117]">
            <span className="min-w-0">
              {state.scenarioInvalidatedNotice.reason}
            </span>
            <div className="flex items-center gap-3 shrink-0 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => onNavigate(10)}
                className="font-semibold text-[#163300] underline underline-offset-2 hover:opacity-75 whitespace-nowrap cursor-pointer"
              >
                Review What-if
              </button>
              <button
                type="button"
                onClick={() => onUpdateState({ scenarioInvalidatedNotice: null })}
                className="text-[#626B60] hover:text-[#162117] whitespace-nowrap cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Save or PDF error banner */}
      {(saveError || pdfError) && (
        <div
          role="alert"
          className="w-full bg-[#FDECEC] border-b border-[#F3C6C6] text-[#991B1B]"
        >
          <div className="max-w-[920px] mx-auto px-6 sm:px-8 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[13px]">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{saveError || pdfError}</span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {saveError && saveError.includes('limit') && (
                <button
                  type="button"
                  onClick={() => onNavigate(12)}
                  className="font-semibold underline underline-offset-2 hover:opacity-80 cursor-pointer whitespace-nowrap"
                >
                  Manage saved plans
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSaveError(null);
                  setPdfError(null);
                }}
                className="text-[#991B1B] hover:opacity-70 cursor-pointer"
                aria-label="Dismiss error"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Centered Editorial Report */}
      <main className="flex-1 w-full max-w-[920px] mx-auto px-6 sm:px-8 pt-10 sm:pt-12 pb-16 space-y-10">
        {/* Page Introduction */}
        <header className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="max-w-[540px]">
              <h1 className="text-[32px] sm:text-[38px] font-bold tracking-[-0.025em] leading-[1.1] text-[#163300]">
                Is your next opportunity worth the move?
              </h1>
              <p className="text-[14.5px] text-[#626B60] mt-3 leading-relaxed">
                A personalised assessment of your relocation from {originCity} to {currentCityData.name} based on your finances, housing preferences and commute requirements.
              </p>
            </div>
            <p className="text-[12px] text-[#626B60] md:text-right shrink-0">
              {applied
                ? 'Based on your applied What-if scenario'
                : 'Based on your original assessment'}
              <span className="block text-[11.5px] text-[#828A7F] mt-0.5">
                All figures are estimates and user-provided assumptions
              </span>
            </p>
          </div>

          {/* Applied scenario indicator — ONLY rendered when a Step 08 scenario is applied */}
          {applied && (
            <div className="rounded-xl border border-[#CFE3BC] bg-[#F6FBF1] px-4 py-3 text-[12.5px] text-[#163300]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="font-semibold">Applied What-if scenario active:</span>{' '}
                  <span className="text-[#3F5928]">
                    {officeDaysLabel} · {applied.housingLabel} · {applied.annualRentIncreasePct}% rent esc
                    {(applied.annualSalaryGrowthPct ?? 0) !== 0
                      ? ` · ${applied.annualSalaryGrowthPct}% salary growth`
                      : ''}
                    {(applied.annualNonRentInflationPct ?? 0) !== 0
                      ? ` · ${applied.annualNonRentInflationPct}% non-rent infl`
                      : ''}
                    {applied.investmentReturnRate !== 0
                      ? ` · ${applied.investmentReturnRate}% p.a. return`
                      : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBaselineCompare((v) => !v)}
                  className="inline-flex items-center gap-1 font-medium underline underline-offset-2 text-[#163300] hover:opacity-75 cursor-pointer self-start sm:self-auto"
                >
                  <span>
                    {showBaselineCompare ? 'Hide baseline' : 'Compare with original'}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${
                      showBaselineCompare ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              </div>
              {showBaselineCompare && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3 pt-3 border-t border-[#CFE3BC] tabular-nums text-[12px]">
                  <div>
                    <span className="text-[#626B60] block">Original monthly savings</span>
                    <span className="font-semibold text-[#162117]">
                      {formatINR(baselineDestSavings)}/mo
                    </span>
                    <span className="text-[#163300] ml-1.5">
                      ({formatSignedINR(destSavings - baselineDestSavings)} now)
                    </span>
                  </div>
                  <div>
                    <span className="text-[#626B60] block">Original living expenses</span>
                    <span className="font-semibold text-[#162117]">
                      {formatINR(baselineEst.tot)}/mo
                    </span>
                  </div>
                  <div>
                    <span className="text-[#626B60] block">Original upfront cash</span>
                    <span className="font-semibold text-[#162117]">
                      {formatINR(baselineMovingCosts.totalDay1CashRequired)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </header>

        {/* Legacy Verdict Model Notice */}
        {financials.hasLegacyVerdict && (
          <div className="rounded-xl border border-[#D5DBD2] bg-[#F4F5F0] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12.5px] text-[#162117]">
            <span>
              <strong>Legacy verdict preserved:</strong> This saved plan records an earlier verdict
              {financials.legacyVerdictLabel ? ` (“${financials.legacyVerdictLabel}”)` : ''}. Live figures below reflect the updated {VERDICT_MODEL_VERSION} model.
            </span>
            <button
              type="button"
              onClick={() =>
                onUpdateState({
                  verdictModelVersion: VERDICT_MODEL_VERSION,
                  legacyVerdictSnapshot: null,
                })
              }
              className="px-3.5 py-1.5 rounded-full border border-[#163300] text-[12px] font-semibold text-[#163300] hover:bg-[#163300] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Update to latest verdict model
            </button>
          </div>
        )}

        {/* Automated Relocation Verdict Panel (Dimension A: Financial Attractiveness) */}
        <section
          aria-label="Automated relocation verdict"
          className={`rounded-2xl border p-6 sm:p-8 ${verdictStyle.panel}`}
        >
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
            <div className="max-w-[560px]">
              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  className={`inline-flex items-center px-3 py-1 rounded-full text-[11.5px] font-semibold ${verdictStyle.badge}`}
                >
                  {verdictStyle.label}
                </span>
                {cashReadiness && (
                  <span
                    className={`inline-flex items-center px-2.5 py-1 rounded-full border text-[11px] font-semibold ${cashReadinessBadgeClass}`}
                  >
                    {cashReadiness.label}
                  </span>
                )}
                <span className="text-[12px] text-[#626B60] font-medium">
                  {originCity} → {currentCityData.name}
                  {state.annualLpa ? ` · ₹${state.annualLpa} LPA` : ''}
                </span>
              </div>

              <h2 className="text-[24px] sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-[#162117] mt-4">
                {activeVerdict?.headline ??
                  'Complete your salary details to generate a relocation verdict'}
              </h2>

              <p className="text-[13.5px] text-[#4B5847] mt-3 leading-relaxed">
                {activeVerdict?.rationale ??
                  'Destination monthly take-home pay is missing or zero, so savings, savings rate, and expense recovery cannot be reliably assessed.'}
              </p>
            </div>

            <div className="md:text-right shrink-0">
              <span className="text-[12px] text-[#626B60] block">
                Est. monthly savings impact
              </span>
              <div
                className={`text-[32px] sm:text-[36px] font-bold tracking-[-0.03em] leading-none mt-1.5 tabular-nums ${verdictStyle.accent}`}
              >
                {activeVerdict ? formatSignedINR(savingsDeltaMonthly) : '—'}
              </div>
              <span className="text-[12px] text-[#626B60] mt-1.5 block tabular-nums">
                {activeVerdict
                  ? `${formatSignedINR(annualSavingsDelta)} per year (est.)`
                  : 'Incomplete inputs'}
              </span>
            </div>
          </div>

          <div
            className={`grid grid-cols-1 md:grid-cols-2 gap-6 pt-6 mt-6 border-t ${verdictStyle.divider}`}
          >
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#162117] block">
                Most significant advantage
              </span>
              <p className="text-[13px] text-[#4B5847] mt-1.5 leading-relaxed">
                {mostSignificantAdvantage}
              </p>
            </div>
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#162117] block">
                Most important trade-off
              </span>
              <p className="text-[13px] text-[#4B5847] mt-1.5 leading-relaxed">
                {mostSignificantTradeOff}
              </p>
            </div>
          </div>
        </section>

        {/* Dimension B: Cash Readiness (Independent from Financial Attractiveness) */}
        {cashReadiness && (
          <section
            aria-labelledby="ww-cash-readiness-heading"
            className="bg-white border border-[#EAEDE8] rounded-2xl p-6 sm:p-7 space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2
                    id="ww-cash-readiness-heading"
                    className="text-[16px] font-semibold text-[#162117]"
                  >
                    Cash readiness
                  </h2>
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${cashReadinessBadgeClass}`}
                  >
                    {cashReadiness.label}
                  </span>
                </div>
                <p className="text-[13px] text-[#626B60] mt-1 leading-relaxed">
                  {cashReadiness.detail}
                </p>
              </div>
              {cashReadiness.status === 'unknown' && (
                <button
                  type="button"
                  onClick={() => onNavigate(5)}
                  className="px-4 py-1.5 rounded-full border border-[#163300] text-[12px] font-semibold text-[#163300] hover:bg-[#163300] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start"
                >
                  Add available funds
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-[#EAEDE8] tabular-nums">
              <div>
                <span className="text-[11px] text-[#626B60] block">Available relocation funds</span>
                <span className="text-[15px] font-semibold text-[#162117] mt-0.5 block">
                  {cashReadiness.availableFunds !== null
                    ? formatINR(cashReadiness.availableFunds)
                    : 'Not provided'}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-[#626B60] block">Total upfront requirement</span>
                <span className="text-[15px] font-semibold text-[#162117] mt-0.5 block">
                  {formatINR(cashReadiness.totalUpfrontCash)}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-[#626B60] block">Refundable locked capital</span>
                <span className="text-[15px] font-semibold text-[#162117] mt-0.5 block">
                  {formatINR(cashReadiness.totalRecoverableCapital)}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-[#626B60] block">Non-refundable expenses</span>
                <span className="text-[15px] font-semibold text-[#162117] mt-0.5 block">
                  {formatINR(cashReadiness.nonRefundableCost)}
                </span>
              </div>
            </div>

            {(cashReadiness.fundingShortfall !== null ||
              cashReadiness.remainingAfterUpfront !== null ||
              cashReadiness.bufferAssessed) && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#EAEDE8] text-[12.5px] tabular-nums">
                {cashReadiness.fundingShortfall !== null && cashReadiness.fundingShortfall > 0 && (
                  <div>
                    <span className="text-[#626B60] block">Funding shortfall</span>
                    <span className="font-semibold text-[#991B1B]">
                      {formatINR(cashReadiness.fundingShortfall)} needed
                    </span>
                  </div>
                )}
                {cashReadiness.remainingAfterUpfront !== null && (
                  <div>
                    <span className="text-[#626B60] block">Remaining after upfront costs</span>
                    <span
                      className={`font-semibold ${
                        cashReadiness.remainingAfterUpfront < 0
                          ? 'text-[#991B1B]'
                          : 'text-[#163300]'
                      }`}
                    >
                      {formatSignedINR(cashReadiness.remainingAfterUpfront)}
                    </span>
                  </div>
                )}
                <div>
                  <span className="text-[#626B60] block">Emergency buffer assessment</span>
                  <span className="font-semibold text-[#162117]">
                    {cashReadiness.bufferAssessed && cashReadiness.bufferTargetAmount !== null
                      ? `${formatINR(cashReadiness.bufferTargetAmount)}${
                          cashReadiness.bufferPreference.mode === 'months'
                            ? ` (${cashReadiness.bufferPreference.months} mo est.)`
                            : ''
                        }${
                          cashReadiness.bufferShortfall !== null && cashReadiness.bufferShortfall > 0
                            ? ` · ${formatINR(cashReadiness.bufferShortfall)} short`
                            : cashReadiness.availableFunds !== null &&
                              (cashReadiness.fundingShortfall ?? 0) === 0
                            ? ' · Covered'
                            : ''
                        }`
                      : 'Not assessed (no buffer set)'}
                  </span>
                </div>
              </div>
            )}

            <p className="text-[11.5px] text-[#626B60] leading-relaxed">
              {cashReadiness.upfrontScopeDisclosure}{' '}
              {cashReadiness.bufferAssessed ? cashReadiness.bufferExpenseBasisNote : ''}
            </p>
          </section>
        )}

        {/* Four Decision Pillars */}
        <section aria-labelledby="ww-pillars-heading" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
            <h2
              id="ww-pillars-heading"
              className="text-[16px] font-semibold text-[#162117]"
            >
              Four decision pillars
            </h2>
            <span className="text-[12px] text-[#626B60]">
              All financial and commute figures are estimates
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Pillar 1: Monthly savings growth */}
            <article className="bg-white border border-[#EAEDE8] rounded-2xl p-6 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-3">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#626B60]">
                  Monthly savings growth
                </span>
                <span
                  className={`text-[12.5px] font-semibold tabular-nums ${
                    savingsDeltaMonthly < 0 ? 'text-[#991B1B]' : 'text-[#163300]'
                  }`}
                >
                  {formatSignedINR(savingsDeltaMonthly)} / mo
                </span>
              </div>

              <div className="flex flex-wrap items-baseline gap-2.5 mt-4 tabular-nums">
                <span className="text-[13.5px] text-[#626B60]">
                  {formatINR(currentSavings)}
                </span>
                <span className="text-[#9CA698] text-[13px]">→</span>
                <span
                  className={`text-[24px] font-bold tracking-[-0.02em] ${
                    destSavings < 0 ? 'text-[#991B1B]' : 'text-[#162117]'
                  }`}
                >
                  {formatINR(destSavings)}
                </span>
              </div>

              <p className="text-[12.5px] text-[#626B60] mt-3 leading-relaxed tabular-nums">
                {savingsDeltaMonthly > 0
                  ? `Estimated ${formatSignedINR(annualSavingsDelta)} in additional annual savings.`
                  : savingsDeltaMonthly < 0
                  ? `Estimated ${formatINR(Math.abs(annualSavingsDelta))} lower annual savings compared with ${originCity}.`
                  : `Maintains savings parity with your current ${originCity} budget.`}
              </p>
            </article>

            {/* Pillar 2: Savings rate */}
            <article className="bg-white border border-[#EAEDE8] rounded-2xl p-6 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-3">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#626B60]">
                  Savings rate
                </span>
                <span
                  className={`text-[12.5px] font-semibold tabular-nums ${
                    savingsRateDeltaPts !== null && savingsRateDeltaPts < 0
                      ? 'text-[#991B1B]'
                      : 'text-[#163300]'
                  }`}
                >
                  {formatSignedPts(savingsRateDeltaPts)}
                </span>
              </div>

              <div className="flex flex-wrap items-baseline gap-2.5 mt-4 tabular-nums">
                <span className="text-[13.5px] text-[#626B60]">
                  {formatDisplayRate(currentSavingsRate)}
                </span>
                <span className="text-[#9CA698] text-[13px]">→</span>
                <span
                  className={`text-[24px] font-bold tracking-[-0.02em] ${
                    destSavingsRate !== null && destSavingsRate < 0
                      ? 'text-[#991B1B]'
                      : 'text-[#162117]'
                  }`}
                >
                  {formatDisplayRate(destSavingsRate)}
                </span>
              </div>

              {/* Minimal comparative visualisation */}
              <div className="mt-4 space-y-1.5">
                <div className="relative h-2 w-full rounded-full bg-[#EAEDE8] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      destSavingsRate !== null && destSavingsRate < 0
                        ? 'bg-[#991B1B]'
                        : 'bg-[#163300]'
                    }`}
                    style={{ width: `${destBarPct}%` }}
                  />
                  <div
                    title={`Current rate: ${formatDisplayRate(currentSavingsRate)}`}
                    className="absolute top-0 bottom-0 w-[2px] bg-[#626B60]/70"
                    style={{ left: `${currentBarPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#626B60] tabular-nums">
                  <span>Current: {formatDisplayRate(currentSavingsRate)}</span>
                  <span>Projected: {formatDisplayRate(destSavingsRate)} of take-home</span>
                </div>
              </div>
            </article>

            {/* Pillar 3: Relocation expense recovery */}
            <article className="bg-white border border-[#EAEDE8] rounded-2xl p-6 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-3">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#626B60]">
                  Relocation expense recovery
                </span>
                <span className="text-[12.5px] font-semibold text-[#162117] tabular-nums">
                  {activeVerdict?.pillars.liquidity.metric ??
                    (nonRecoverableCost === 0
                      ? '₹0 to recover'
                      : recoveryMonths !== null
                      ? `~${recoveryMonths} mo`
                      : 'No recovery')}
                </span>
              </div>

              <div className="text-[24px] font-bold tracking-[-0.02em] text-[#162117] mt-4 tabular-nums">
                {formatINR(totalDay1Cash)}
              </div>

              <p className="text-[12.5px] text-[#626B60] mt-3 leading-relaxed tabular-nums">
                {activeVerdict?.pillars.liquidity.detail ??
                  `${formatINR(refundableDeposit)} temporarily locked refundable deposit and ${formatINR(nonRecoverableCost)} non-refundable relocation expenses.`}
              </p>
            </article>

            {/* Pillar 4: Commute and housing fit */}
            <article className="bg-white border border-[#EAEDE8] rounded-2xl p-6 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-3">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#626B60]">
                  Commute and housing fit
                </span>
                <span
                  className={`text-[12.5px] font-semibold tabular-nums ${
                    isCommuteWithinLimit ? 'text-[#163300]' : 'text-[#7A4F01]'
                  }`}
                >
                  {isFullyRemote ? 'Not applicable (remote)' : `~${commuteMin} min one-way`}
                </span>
              </div>

              <div className="text-[22px] font-bold tracking-[-0.02em] text-[#162117] mt-4 leading-snug">
                {neighbourhoodName} · {housingShort}
              </div>

              <p className="text-[12.5px] text-[#626B60] mt-3 leading-relaxed tabular-nums">
                {isFullyRemote
                  ? `Fully remote · 0 office trips/mo (${commuteEstimate.isManualOverride ? 'user-provided transport budget' : `₹${commuteEstimate.variableMonthlyCost} variable`})`
                  : `${transportShort} (${officeDaysLabel}, ${commuteKm.toFixed(1)} km to ${activeWp.name}) · ${
                      isCommuteWithinLimit
                        ? `within your ${maxAcceptableCommute} min limit.`
                        : `exceeds your ${maxAcceptableCommute} min limit by ${commuteMin - maxAcceptableCommute} min.`
                    }`}
              </p>
            </article>
          </div>
        </section>

        {/* Advantages and Trade-offs */}
        <section
          aria-label="Advantages and trade-offs"
          className="grid grid-cols-1 md:grid-cols-2 gap-4"
        >
          <article className="bg-white border border-[#EAEDE8] rounded-2xl p-6">
            <h3 className="text-[15px] font-semibold text-[#162117]">
              What improves after relocating
            </h3>
            <ul className="mt-4 space-y-3">
              {advantages.map((item, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 text-[13px] text-[#4B5847] leading-relaxed"
                >
                  <PlusCircle className="w-4 h-4 text-[#163300] shrink-0 mt-0.5" strokeWidth={1.9} />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </article>

          <article className="bg-white border border-[#EAEDE8] rounded-2xl p-6">
            <h3 className="text-[15px] font-semibold text-[#162117]">
              What you should consider before moving
            </h3>
            <ul className="mt-4 space-y-3">
              {tradeOffs.map((item, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 text-[13px] text-[#4B5847] leading-relaxed"
                >
                  <Info className="w-4 h-4 text-[#626B60] shrink-0 mt-0.5" strokeWidth={1.9} />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </article>
        </section>

        {/* Actionable Recommendations */}
        {recommendations.length > 0 && (
          <section
            aria-labelledby="ww-recommendations-heading"
            className="bg-white border border-[#EAEDE8] rounded-2xl p-6 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
              <h2
                id="ww-recommendations-heading"
                className="text-[15.5px] font-semibold text-[#162117]"
              >
                Recommended next actions
              </h2>
              <span className="text-[11.5px] text-[#626B60]">
                Options to explore based on your current inputs
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {recommendations.map((rec) => (
                <div
                  key={rec.id}
                  className="rounded-xl border border-[#EAEDE8] bg-[#F8FAF6] p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <h3 className="text-[13px] font-semibold text-[#162117]">
                      {rec.title}
                    </h3>
                    <p className="text-[12px] text-[#626B60] mt-1 leading-relaxed">
                      {rec.detail}
                    </p>
                  </div>
                  {rec.targetScreen && rec.actionLabel && (
                    <button
                      type="button"
                      onClick={() => onNavigate(rec.targetScreen!)}
                      className="self-start inline-flex items-center gap-1 text-[12px] font-semibold text-[#163300] underline underline-offset-2 hover:opacity-75 cursor-pointer"
                    >
                      <span>{rec.actionLabel}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {activeVerdict?.heuristicNote && (
              <p className="text-[11px] text-[#626B60] pt-1">
                {activeVerdict.heuristicNote}
              </p>
            )}
          </section>
        )}

        {/* Your Relocation Blueprint */}
        <section
          aria-labelledby="ww-blueprint-heading"
          className="bg-white border border-[#EAEDE8] rounded-2xl p-6 sm:p-8"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 pb-5 border-b border-[#EAEDE8]">
            <div>
              <h2
                id="ww-blueprint-heading"
                className="text-[18px] font-semibold text-[#162117]"
              >
                Your relocation blueprint
              </h2>
              <p className="text-[13px] text-[#626B60] mt-1">
                Consolidated summary of your choices, budget, and financial assumptions.
              </p>
            </div>
            <span className="text-[12px] text-[#626B60] shrink-0">
              {isAlreadySavedCurrent ? 'Saved · Up to date' : 'Ready to save or export'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 text-[13px] mt-1">
            <div className="flex items-baseline justify-between gap-4 py-3.5 border-b border-[#EAEDE8]">
              <span className="text-[#626B60] shrink-0">Origin &amp; destination</span>
              <span className="font-semibold text-[#162117] text-right">
                {originCity} → {currentCityData.name}
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-4 py-3.5 border-b border-[#EAEDE8]">
              <span className="text-[#626B60] shrink-0">Workplace location</span>
              <span className="font-semibold text-[#162117] text-right">
                {activeWp.name}
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-4 py-3.5 border-b border-[#EAEDE8]">
              <span className="text-[#626B60] shrink-0">Selected neighbourhood</span>
              <span className="font-semibold text-[#162117] text-right">
                {neighbourhoodName} ({isFullyRemote ? 'remote' : `~${commuteMin} min`})
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-4 py-3.5 border-b border-[#EAEDE8]">
              <span className="text-[#626B60] shrink-0">Housing &amp; transport</span>
              <span className="font-semibold text-[#162117] text-right">
                {housingShort} · {transportShort} ({officeDaysLabel}
                {commuteEstimate.isManualOverride
                  ? ', user budget'
                  : commuteEstimate.isLegacyEstimate
                  ? ', legacy est.'
                  : ''}
                )
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-4 py-3.5 border-b border-[#EAEDE8]">
              <span className="text-[#626B60] shrink-0">Monthly rent (est.)</span>
              <span className="font-semibold text-[#162117] text-right tabular-nums">
                {formatINR(effectiveExpensesBreakdown.rent)} / mo
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-4 py-3.5 border-b border-[#EAEDE8]">
              <span className="text-[#626B60] shrink-0">
                Monthly take-home{' '}
                <span className="text-[12px] text-[#626B60]/80">
                  ({financials.salary.shortTag})
                </span>
              </span>
              <span className="font-semibold text-[#162117] text-right tabular-nums">
                {formatINR(destTakeHome)} / mo
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-4 py-3.5 border-b border-[#EAEDE8]">
              <span className="text-[#626B60] shrink-0">Est. monthly budget</span>
              <span className="font-semibold text-[#162117] text-right tabular-nums">
                {formatINR(effectiveLivingExpenses)} living + {formatINR(commitments)} EMIs
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-4 py-3.5 border-b border-[#EAEDE8]">
              <span className="text-[#626B60] shrink-0">Projected savings</span>
              <span
                className={`font-semibold text-right tabular-nums ${
                  destSavings < 0 ? 'text-[#991B1B]' : 'text-[#163300]'
                }`}
              >
                {formatINR(destSavings)}/mo ({formatDisplayRate(destSavingsRate)})
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-4 py-3.5 border-b border-[#EAEDE8]">
              <span className="text-[#626B60] shrink-0">Upfront relocation cash</span>
              <span className="font-semibold text-[#162117] text-right tabular-nums">
                {formatINR(totalDay1Cash)} ({formatINR(refundableDeposit)} refundable)
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-4 py-3.5 border-b border-[#EAEDE8]">
              <span className="text-[#626B60] shrink-0">Non-refundable &amp; recovery</span>
              <span className="font-semibold text-[#162117] text-right tabular-nums">
                {formatINR(nonRecoverableCost)} ·{' '}
                {recoveryMonths !== null ? `~${recoveryMonths} mo` : 'No payback'}
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 py-3.5 border-b border-[#EAEDE8] text-[12.5px]">
            <span className="text-[#626B60] shrink-0">Financial assumptions</span>
            <span className="font-medium text-[#162117] sm:text-right tabular-nums">
              {formatINR(currentTakeHome)} current take-home · {effectiveMovingCosts.depositMonths}-mo deposit ({financials.assumptions.isCustomDepositMonths ? 'custom' : 'planning est.'}) · {annualRentIncreasePct}% annual rent escalation
              {financials.assumptions.annualSalaryGrowthPct !== 0
                ? ` · ${financials.assumptions.annualSalaryGrowthPct}% salary growth`
                : ''}
              {financials.assumptions.annualNonRentInflationPct !== 0
                ? ` · ${financials.assumptions.annualNonRentInflationPct}% non-rent infl`
                : ''}
              {financials.assumptions.annualInvestmentReturnPct !== 0
                ? ` · ${financials.assumptions.annualInvestmentReturnPct}% p.a. hypothetical return`
                : ''}
              {financials.assumptions.inclusionsApplied ? ' · PG/shared inclusions applied' : ''}
              {financials.assumptions.isLegacyBenchmark ? ' · Legacy living estimates' : ''}
              {applied ? ` · Scenario: ${officeDaysLabel}, ${applied.housingLabel}` : ''}
            </span>
          </div>

          {/* 3-year projected savings outlook (Phase 2E shared engine) */}
          <div className="mt-5 rounded-xl border border-[#EAEDE8] bg-[#FAFBF9] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[13.5px] font-semibold text-[#162117]">
                  3-year projected savings outlook
                </h3>
                <p className="text-[12px] text-[#626B60]">
                  {financials.projections.hasLegacyProjection
                    ? 'Legacy saved projection preserved — open What-if scenarios to opt in to the latest model.'
                    : '36-month illustrative estimate separating savings contributions from hypothetical investment growth.'}
                </p>
              </div>
              {financials.projections.hasLegacyProjection && (
                <button
                  type="button"
                  onClick={() => onNavigate(10)}
                  className="px-3 py-1.5 rounded-full border border-[#D4DAD0] bg-white text-[12px] font-medium text-[#163300] hover:bg-[#F4F5F0] cursor-pointer"
                >
                  Review in What-if
                </button>
              )}
            </div>

            {financials.projections.hasLegacyProjection &&
            financials.projections.legacyWealth3Yr !== null ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12.5px] tabular-nums">
                <div className="rounded-lg bg-white border border-[#EAEDE8] p-3">
                  <span className="text-[#626B60] block text-[11.5px]">
                    Saved legacy 3-year projection
                  </span>
                  <span className="font-semibold text-[#162117] text-[16px]">
                    {formatINR(financials.projections.legacyWealth3Yr)}
                  </span>
                </div>
                <div className="rounded-lg bg-white border border-[#EAEDE8] p-3">
                  <span className="text-[#626B60] block text-[11.5px]">
                    Contributions vs. growth breakdown
                  </span>
                  <span className="font-medium text-[#626B60] text-[13px]">
                    Unavailable (legacy model)
                  </span>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12.5px] tabular-nums">
                <div className="rounded-lg bg-white border border-[#EAEDE8] p-3">
                  <span className="text-[#626B60] block text-[11.5px]">
                    Destination 3-year balance
                  </span>
                  <span
                    className={`font-semibold text-[15px] ${
                      financials.projections.effective.endingBalance < 0
                        ? 'text-[#991B1B]'
                        : 'text-[#162117]'
                    }`}
                  >
                    {formatINR(financials.projections.effective.endingBalance)}
                  </span>
                  <span className="text-[11px] text-[#626B60] block mt-0.5">
                    Contributions: {formatINR(financials.projections.effective.cumulativeContributions)}
                    {financials.projections.assumptions.annualInvestmentReturnPct !== 0
                      ? ` · Growth: ${formatSignedINR(
                          financials.projections.effective.hypotheticalInvestmentGrowth
                        )} (hypothetical)`
                      : ''}
                  </span>
                </div>

                <div className="rounded-lg bg-white border border-[#EAEDE8] p-3">
                  <span className="text-[#626B60] block text-[11.5px]">
                    Net after non-refundable costs
                  </span>
                  <span
                    className={`font-semibold text-[15px] ${
                      financials.projections.effective.netAfterNonRefundableCost < 0
                        ? 'text-[#991B1B]'
                        : 'text-[#163300]'
                    }`}
                  >
                    {formatINR(financials.projections.effective.netAfterNonRefundableCost)}
                  </span>
                  <span className="text-[11px] text-[#626B60] block mt-0.5">
                    Excludes {formatINR(financials.projections.effective.refundableDepositLocked)} refundable deposit locked
                  </span>
                </div>

                <div className="rounded-lg bg-white border border-[#EAEDE8] p-3">
                  <span className="text-[#626B60] block text-[11.5px]">
                    Current city ({originCity}) 3-year est.
                  </span>
                  <span className="font-semibold text-[#162117] text-[15px]">
                    {currentTakeHome > 0
                      ? formatINR(financials.projections.currentCity.endingBalance)
                      : 'Unavailable'}
                  </span>
                  {financials.projections.currentCity.isSimplifiedComparison &&
                    currentTakeHome > 0 && (
                      <span className="text-[11px] text-[#626B60] block mt-0.5">
                        Simplified (no rent split)
                      </span>
                    )}
                </div>
              </div>
            )}

            <button
              type="button"
              aria-expanded={showProjectionMethodology}
              onClick={() => setShowProjectionMethodology((v) => !v)}
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[#163300] underline underline-offset-2 hover:opacity-75 cursor-pointer"
            >
              <span>How are these projections calculated?</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${
                  showProjectionMethodology ? 'rotate-180' : ''
                }`}
              />
            </button>

            {showProjectionMethodology && (
              <div className="pt-2 border-t border-[#EAEDE8] space-y-1.5 text-[12px] text-[#626B60] leading-relaxed">
                {financials.projections.disclosures.map((d) => (
                  <p key={d.title}>
                    <strong className="text-[#162117] font-medium">{d.title}:</strong>{' '}
                    {d.body}
                  </p>
                ))}
              </div>
            )}
          </div>

          {/* Blueprint Action Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-6">
            {/* Review assumptions dropdown */}
            <div className="relative" ref={reviewMenuRef}>
              <button
                type="button"
                aria-expanded={reviewMenuOpen}
                onClick={() => setReviewMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#626B60] hover:text-[#163300] underline underline-offset-4 transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Review assumptions</span>
              </button>

              {reviewMenuOpen && (
                <div
                  role="menu"
                  className="absolute left-0 bottom-full mb-2 w-60 rounded-xl border border-[#EAEDE8] bg-white shadow-lg py-1.5 z-20"
                >
                  {[
                    { label: 'Destination & origin', step: 3 },
                    { label: 'Workplace location', step: 4 },
                    { label: 'Salary & finances', step: 5 },
                    { label: 'Lifestyle & housing', step: 6 },
                    { label: 'Neighbourhood discovery', step: 7 },
                    { label: 'Financial analysis', step: 9 },
                    { label: 'What-if scenarios', step: 10 },
                  ].map((opt) => (
                    <button
                      key={opt.step}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setReviewMenuOpen(false);
                        onNavigate(opt.step);
                      }}
                      className="w-full px-4 py-2 text-left text-[13px] text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={saveStatus === 'saving'}
                onClick={executeSavePlan}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-[#D4DAD0] bg-white text-[13px] font-medium text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer disabled:opacity-60"
              >
                {saveStatus === 'saving' ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : isAlreadySavedCurrent ? (
                  <>
                    <BookmarkCheck className="w-3.5 h-3.5 text-[#163300]" />
                    <span>Saved</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="w-3.5 h-3.5" />
                    <span>Save plan</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={pdfStatus === 'generating'}
                onClick={handleExportPdf}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-[#D4DAD0] bg-white text-[13px] font-medium text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer disabled:opacity-60"
              >
                {pdfStatus === 'generating' ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Generating PDF...</span>
                  </>
                ) : (
                  <>
                    <FileDown className="w-3.5 h-3.5" />
                    <span>Export PDF</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleOpenDashboard}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#163300] text-white text-[13px] font-semibold hover:bg-[#1E4400] transition-colors cursor-pointer"
              >
                <span>Open personal dashboard</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* State 09.05 — PDF Export Confirmation Modal */}
      {showPdfModal && pdfResult && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ww-pdf-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#162117]/35 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowPdfModal(false);
          }}
        >
          <div className="w-full max-w-[420px] rounded-2xl bg-white border border-[#EAEDE8] p-7 shadow-xl">
            <div className="w-10 h-10 rounded-xl bg-[#ECF9E0] text-[#163300] flex items-center justify-center mb-4">
              <FileDown className="w-5 h-5" strokeWidth={2} />
            </div>

            <h2
              id="ww-pdf-modal-title"
              className="text-[20px] font-bold tracking-[-0.02em] text-[#162117]"
            >
              Relocation blueprint exported
            </h2>

            <p className="text-[13.5px] text-[#626B60] mt-2 leading-relaxed">
              Your personalised relocation report for {neighbourhoodName}, {currentCityData.name} is ready to download.
            </p>

            <div className="flex items-center justify-end gap-2.5 mt-6">
              <button
                type="button"
                onClick={() => setShowPdfModal(false)}
                className="px-4 py-2 rounded-full border border-[#D4DAD0] bg-white text-[13px] font-medium text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer"
              >
                Close
              </button>
              <button
                ref={downloadBtnRef}
                type="button"
                onClick={handleDownloadPdf}
                className="px-5 py-2 rounded-full bg-[#163300] text-white text-[13px] font-semibold hover:bg-[#1E4400] transition-colors cursor-pointer"
              >
                Download PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unsaved Changes Prompt before leaving for Personal Dashboard */}
      {showUnsavedModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ww-unsaved-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#162117]/35 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowUnsavedModal(false);
          }}
        >
          <div className="w-full max-w-[420px] rounded-2xl bg-white border border-[#EAEDE8] p-7 shadow-xl">
            <h2
              id="ww-unsaved-modal-title"
              className="text-[19px] font-bold tracking-[-0.02em] text-[#162117]"
            >
              Save this plan before leaving?
            </h2>
            <p className="text-[13.5px] text-[#626B60] mt-2 leading-relaxed">
              Your latest relocation verdict and blueprint have not been saved yet. Save a copy to keep it in Saved Plans.
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2.5 mt-6">
              <button
                type="button"
                onClick={() => setShowUnsavedModal(false)}
                className="px-4 py-2 rounded-full border border-[#D4DAD0] bg-white text-[13px] font-medium text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowUnsavedModal(false);
                  onNavigate(2);
                }}
                className="px-4 py-2 rounded-full border border-[#D4DAD0] bg-white text-[13px] font-medium text-[#626B60] hover:text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer"
              >
                Leave without saving
              </button>
              <button
                type="button"
                onClick={() => {
                  const ok = executeSavePlan();
                  if (ok) {
                    setShowUnsavedModal(false);
                    onNavigate(2);
                  }
                }}
                className="px-5 py-2 rounded-full bg-[#163300] text-white text-[13px] font-semibold hover:bg-[#1E4400] transition-colors cursor-pointer"
              >
                Save &amp; continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
