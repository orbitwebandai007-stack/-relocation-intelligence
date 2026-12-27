import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  AlertCircle,
  Info,
  RotateCcw,
} from 'lucide-react';
import { AssessmentHeader } from '../assessment/AssessmentHeader';
import { WireframeScreenProps } from './wireframeTypes';
import { formatINR } from '../../data/relocationData';
import {
  EmergencyBufferPreference,
  EmployerPfMode,
  SalaryAssumptions,
  SalaryInputMode,
} from '../../types';
import {
  areEmergencyBufferPreferencesEqual,
  normalizeEmergencyBufferPreference,
  parseAvailableFundsInput,
  parseEmergencyBufferInput,
} from '../../services/verdictCalculator';
import {
  DEFAULT_SALARY_ASSUMPTIONS,
  PF_MODE_LABELS,
  SALARY_ASSESSMENT_YEAR,
  SALARY_FINANCIAL_YEAR,
  SALARY_MODEL_VERSION,
  SALARY_TAX_REGIME,
  SALARY_TAX_SOURCES,
  SALARY_VERIFICATION_DATE,
  areSalaryAssumptionsEqual,
  estimateSalaryFromCtc,
  normalizeSalaryAssumptions,
  resolveAuthoritativeSalary,
} from '../../services/salaryCalculator';

const SAVINGS_MIN = 10;
const SAVINGS_MAX = 70;
const SAVINGS_STEP = 5;

function parseNumericInput(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  if (cleaned === '') return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

function formatSignedINR(amount: number): string {
  if (amount < 0) return `−${formatINR(Math.abs(amount))}`;
  return formatINR(amount);
}

function getInitialSavingsPct(stateSal: number, stateTgt: number, stateTm: 'target' | 'calc'): number {
  if (stateTm === 'target' && stateTgt > 0 && stateSal > 0) {
    const pct = Math.round((stateTgt / stateSal) * 100);
    const snapped = Math.round(pct / SAVINGS_STEP) * SAVINGS_STEP;
    return Math.min(SAVINGS_MAX, Math.max(SAVINGS_MIN, snapped));
  }
  return 25;
}

function getInitialRawNumber(val: number | undefined | null, allowZeroWhenConfirmed: boolean, confirmed: boolean): string {
  if (val === undefined || val === null) return '';
  if (!Number.isFinite(val)) return '';
  if (val === 0 && !allowZeroWhenConfirmed) return '';
  if (val === 0 && allowZeroWhenConfirmed && !confirmed) return '';
  return String(val);
}

export const Screen05SalaryInputs: React.FC<WireframeScreenProps> = ({
  state,
  onUpdateState,
  onNavigate,
}) => {
  const resolvedOnMount = resolveAuthoritativeSalary(state);
  const isConfirmedOnMount = Boolean(
    state.salaryInputsConfirmed ||
      state.isCompleted ||
      state.currentSal > 0 ||
      state.sal > 0
  );

  const [salaryMode, setSalaryMode] = useState<SalaryInputMode>(
    state.salaryInputMode === 'manual_take_home' ? 'manual_take_home' : 'estimate_from_ctc'
  );
  const [rawCurrentSal, setRawCurrentSal] = useState<string>(() =>
    getInitialRawNumber(state.currentSal, false, isConfirmedOnMount)
  );
  const [rawCurrentExpenses, setRawCurrentExpenses] = useState<string>(() =>
    getInitialRawNumber(state.currentExpenses, true, isConfirmedOnMount)
  );
  const [rawCtcLpa, setRawCtcLpa] = useState<string>(() =>
    state.annualLpa !== undefined && state.annualLpa !== null && state.annualLpa > 0
      ? String(state.annualLpa)
      : ''
  );
  const [rawManualTakeHome, setRawManualTakeHome] = useState<string>(() => {
    if (state.manualMonthlyTakeHome && state.manualMonthlyTakeHome > 0) {
      return String(state.manualMonthlyTakeHome);
    }
    if (state.salaryInputMode === 'manual_take_home' && state.sal > 0) {
      return String(state.sal);
    }
    return '';
  });
  const [rawCommitments, setRawCommitments] = useState<string>(() =>
    state.com !== undefined && state.com !== null && Number.isFinite(state.com)
      ? String(state.com)
      : '0'
  );
  const [assumptions, setAssumptions] = useState<SalaryAssumptions>(() =>
    normalizeSalaryAssumptions(state.salaryAssumptions)
  );
  const [savingsMode, setSavingsMode] = useState<'target' | 'calc'>(
    state.tm === 'target' ? 'target' : 'calc'
  );
  const [savingsTargetPct, setSavingsTargetPct] = useState<number>(() =>
    getInitialSavingsPct(resolvedOnMount.authoritativeMonthlyTakeHome, state.tgt, state.tm)
  );
  const [isLegacyLocked, setIsLegacyLocked] = useState<boolean>(
    resolvedOnMount.isLegacyEstimate
  );
  const [isBreakdownOpen, setIsBreakdownOpen] = useState<boolean>(false);
  const [submitAttempted, setSubmitAttempted] = useState<boolean>(false);

  // Phase 2F optional relocation funds & emergency buffer preference
  const [rawAvailableFunds, setRawAvailableFunds] = useState<string>(() =>
    state.availableSavings !== undefined &&
    state.availableSavings !== null &&
    Number.isFinite(state.availableSavings)
      ? String(state.availableSavings)
      : ''
  );
  const [bufferMode, setBufferMode] = useState<EmergencyBufferPreference['mode']>(() =>
    normalizeEmergencyBufferPreference(state.emergencyBufferPreference).mode
  );
  const [rawBufferValue, setRawBufferValue] = useState<string>(() => {
    const pref = normalizeEmergencyBufferPreference(state.emergencyBufferPreference);
    if (pref.mode === 'amount') return String(pref.amount);
    if (pref.mode === 'months') return String(pref.months);
    return '';
  });

  // Track user edits so restoring an unchanged saved plan never triggers invalidation
  const hasUserEditedRef = useRef<boolean>(false);

  // Sync cleanly when switching saved plans or starting a fresh journey while mounted
  useEffect(() => {
    const resolved = resolveAuthoritativeSalary(state);
    const confirmed = Boolean(
      state.salaryInputsConfirmed ||
        state.isCompleted ||
        state.currentSal > 0 ||
        state.sal > 0
    );
    hasUserEditedRef.current = false;
    setSubmitAttempted(false);
    setSalaryMode(
      state.salaryInputMode === 'manual_take_home' ? 'manual_take_home' : 'estimate_from_ctc'
    );
    setRawCurrentSal(getInitialRawNumber(state.currentSal, false, confirmed));
    setRawCurrentExpenses(getInitialRawNumber(state.currentExpenses, true, confirmed));
    setRawCtcLpa(
      state.annualLpa !== undefined && state.annualLpa !== null && state.annualLpa > 0
        ? String(state.annualLpa)
        : ''
    );
    setRawManualTakeHome(
      state.manualMonthlyTakeHome && state.manualMonthlyTakeHome > 0
        ? String(state.manualMonthlyTakeHome)
        : state.salaryInputMode === 'manual_take_home' && state.sal > 0
        ? String(state.sal)
        : ''
    );
    setRawCommitments(
      state.com !== undefined && state.com !== null && Number.isFinite(state.com)
        ? String(state.com)
        : '0'
    );
    setAssumptions(normalizeSalaryAssumptions(state.salaryAssumptions));
    setSavingsMode(state.tm === 'target' ? 'target' : 'calc');
    setSavingsTargetPct(
      getInitialSavingsPct(resolved.authoritativeMonthlyTakeHome, state.tgt, state.tm)
    );
    setIsLegacyLocked(resolved.isLegacyEstimate);
    setRawAvailableFunds(
      state.availableSavings !== undefined &&
        state.availableSavings !== null &&
        Number.isFinite(state.availableSavings)
        ? String(state.availableSavings)
        : ''
    );
    const syncedBuffer = normalizeEmergencyBufferPreference(state.emergencyBufferPreference);
    setBufferMode(syncedBuffer.mode);
    setRawBufferValue(
      syncedBuffer.mode === 'amount'
        ? String(syncedBuffer.amount)
        : syncedBuffer.mode === 'months'
        ? String(syncedBuffer.months)
        : ''
    );
  }, [state.journeyStartedAt, state.savedPlanId, state.journeyId]);

  const markEdited = () => {
    hasUserEditedRef.current = true;
  };

  // Parse input values strictly without coercing invalid or negative values
  const parsedCurrentSal = parseNumericInput(rawCurrentSal);
  const parsedCurrentExpenses = parseNumericInput(rawCurrentExpenses);
  const parsedCtcLpa = parseNumericInput(rawCtcLpa);
  const parsedManualTakeHome = parseNumericInput(rawManualTakeHome);
  const parsedCommitments = parseNumericInput(rawCommitments);

  const currentSalError =
    parsedCurrentSal === null
      ? 'Enter your current monthly take-home salary.'
      : Number.isNaN(parsedCurrentSal) || parsedCurrentSal <= 0
      ? 'Enter a valid amount greater than ₹0.'
      : null;

  const currentExpensesError =
    parsedCurrentExpenses === null
      ? 'Enter your typical monthly spending (enter 0 if none).'
      : Number.isNaN(parsedCurrentExpenses) || parsedCurrentExpenses < 0
      ? 'Expenses cannot be negative.'
      : null;

  const ctcError =
    salaryMode === 'estimate_from_ctc'
      ? parsedCtcLpa === null
        ? 'Enter your offered annual CTC.'
        : Number.isNaN(parsedCtcLpa) || parsedCtcLpa <= 0
        ? 'Enter a valid annual CTC greater than ₹0 LPA.'
        : null
      : parsedCtcLpa !== null && (Number.isNaN(parsedCtcLpa) || parsedCtcLpa < 0)
      ? 'Annual CTC cannot be negative.'
      : null;

  const manualTakeHomeError =
    salaryMode === 'manual_take_home'
      ? parsedManualTakeHome === null
        ? 'Enter your expected monthly take-home salary.'
        : Number.isNaN(parsedManualTakeHome) || parsedManualTakeHome <= 0
        ? 'Enter a valid monthly take-home greater than ₹0.'
        : null
      : null;

  const commitmentsError =
    parsedCommitments !== null &&
    (Number.isNaN(parsedCommitments) || parsedCommitments < 0)
      ? 'Commitments cannot be negative.'
      : null;

  const availableFundsCheck = parseAvailableFundsInput(rawAvailableFunds);
  const availableFundsError = availableFundsCheck.valid ? null : availableFundsCheck.error;

  const bufferCheck = parseEmergencyBufferInput(bufferMode, rawBufferValue);
  const bufferError = bufferCheck.valid ? null : bufferCheck.error;

  const isFormValid =
    !currentSalError &&
    !currentExpensesError &&
    !ctcError &&
    !manualTakeHomeError &&
    !commitmentsError &&
    !availableFundsError &&
    !bufferError;

  const validCurrentSal =
    parsedCurrentSal !== null && !Number.isNaN(parsedCurrentSal) && parsedCurrentSal > 0
      ? Math.round(parsedCurrentSal)
      : 0;
  const validCurrentExpenses =
    parsedCurrentExpenses !== null && !Number.isNaN(parsedCurrentExpenses) && parsedCurrentExpenses >= 0
      ? Math.round(parsedCurrentExpenses)
      : 0;
  const validCtcLpa =
    parsedCtcLpa !== null && !Number.isNaN(parsedCtcLpa) && parsedCtcLpa > 0
      ? parsedCtcLpa
      : undefined;
  const validManualTakeHome =
    parsedManualTakeHome !== null && !Number.isNaN(parsedManualTakeHome) && parsedManualTakeHome > 0
      ? Math.round(parsedManualTakeHome)
      : undefined;
  const validCommitments =
    parsedCommitments !== null && !Number.isNaN(parsedCommitments) && parsedCommitments >= 0
      ? Math.round(parsedCommitments)
      : 0;

  // Live FY 2026–27 estimate (only used for Mode A or breakdown preview)
  const estimateBreakdown = useMemo(
    () => estimateSalaryFromCtc((validCtcLpa ?? 0) * 100_000, assumptions),
    [validCtcLpa, assumptions]
  );

  // Authoritative monthly take-home (preserves legacy value while untouched, never re-deducts manual value)
  const authoritativeTakeHome =
    isLegacyLocked && salaryMode === 'estimate_from_ctc' && state.sal > 0
      ? Math.round(state.sal)
      : salaryMode === 'manual_take_home'
      ? validManualTakeHome ?? 0
      : estimateBreakdown.estimatedMonthlyTakeHome;

  const targetSavingsAmount =
    savingsMode === 'target'
      ? Math.round((authoritativeTakeHome * savingsTargetPct) / 100)
      : 0;
  const availableLivingBudget =
    authoritativeTakeHome - validCommitments - targetSavingsAmount;
  const isBudgetNegative = authoritativeTakeHome > 0 && availableLivingBudget < 0;

  const buildPayload = (markConfirmed: boolean, nextStep?: number) => {
    const baseUpdate: Record<string, any> = {
      currentSal: validCurrentSal,
      currentExpenses: validCurrentExpenses,
      com: validCommitments,
      tm: savingsMode,
      tgt: targetSavingsAmount,
      salaryInputMode: salaryMode,
      annualLpa: validCtcLpa,
      manualMonthlyTakeHome: validManualTakeHome,
      sal: authoritativeTakeHome,
      salaryInputsConfirmed: markConfirmed,
      availableSavings: availableFundsCheck.value,
      emergencyBufferPreference: bufferCheck.value ?? { mode: 'none' },
    };

    if (isLegacyLocked && salaryMode === 'estimate_from_ctc') {
      // Preserve legacy model metadata untouched while user hasn't recalculated
      baseUpdate.salaryModelVersion = state.salaryModelVersion;
      baseUpdate.salaryFinancialYear = state.salaryFinancialYear;
      baseUpdate.salaryInputMode = state.salaryInputMode;
      baseUpdate.salaryAssumptions = state.salaryAssumptions;
    } else {
      baseUpdate.salaryModelVersion = SALARY_MODEL_VERSION;
      baseUpdate.salaryFinancialYear =
        salaryMode === 'estimate_from_ctc' ? SALARY_FINANCIAL_YEAR : undefined;
      baseUpdate.salaryAssumptions =
        salaryMode === 'estimate_from_ctc' ? { ...assumptions } : undefined;
    }

    if (nextStep !== undefined) {
      baseUpdate.st = Math.max(state.st || 0, nextStep);
    }

    return baseUpdate;
  };

  // Persist edits only after the user interacts with a control (never auto-dirty unchanged saved plans)
  useEffect(() => {
    if (!hasUserEditedRef.current || !isFormValid) return;
    const nextPayload = buildPayload(true);
    const hasDiff =
      nextPayload.currentSal !== state.currentSal ||
      nextPayload.currentExpenses !== state.currentExpenses ||
      nextPayload.com !== state.com ||
      nextPayload.tm !== state.tm ||
      nextPayload.tgt !== state.tgt ||
      nextPayload.sal !== state.sal ||
      nextPayload.annualLpa !== state.annualLpa ||
      nextPayload.manualMonthlyTakeHome !== state.manualMonthlyTakeHome ||
      nextPayload.salaryInputMode !== state.salaryInputMode ||
      nextPayload.salaryModelVersion !== state.salaryModelVersion ||
      nextPayload.availableSavings !== state.availableSavings ||
      !areEmergencyBufferPreferencesEqual(
        nextPayload.emergencyBufferPreference,
        state.emergencyBufferPreference
      ) ||
      (nextPayload.salaryAssumptions !== undefined &&
        !areSalaryAssumptionsEqual(nextPayload.salaryAssumptions, state.salaryAssumptions));

    if (hasDiff) {
      onUpdateState(nextPayload);
    }
  }, [
    isFormValid,
    validCurrentSal,
    validCurrentExpenses,
    validCommitments,
    validCtcLpa,
    validManualTakeHome,
    salaryMode,
    savingsMode,
    savingsTargetPct,
    assumptions,
    isLegacyLocked,
    authoritativeTakeHome,
    targetSavingsAmount,
    rawAvailableFunds,
    bufferMode,
    rawBufferValue,
  ]);

  const handleModeSwitch = (nextMode: SalaryInputMode) => {
    if (nextMode === salaryMode) return;
    markEdited();
    setSalaryMode(nextMode);
    if (nextMode === 'manual_take_home') {
      // Pre-fill manual box only if empty, preserving any previously entered value
      if (rawManualTakeHome.trim() === '' && authoritativeTakeHome > 0) {
        setRawManualTakeHome(String(authoritativeTakeHome));
      }
      setIsLegacyLocked(false);
    }
  };

  const handleUpdateWithFy2627 = () => {
    markEdited();
    setIsLegacyLocked(false);
    setSalaryMode('estimate_from_ctc');
    setIsBreakdownOpen(true);
  };

  const handleResetAssumptions = () => {
    markEdited();
    setIsLegacyLocked(false);
    setAssumptions({ ...DEFAULT_SALARY_ASSUMPTIONS });
  };

  const handleAssumptionChange = <K extends keyof SalaryAssumptions>(
    key: K,
    value: SalaryAssumptions[K]
  ) => {
    markEdited();
    setIsLegacyLocked(false);
    setAssumptions((prev) => normalizeSalaryAssumptions({ ...prev, [key]: value }));
  };

  const handleBack = () => {
    if (hasUserEditedRef.current) {
      const partial: Record<string, any> = {};
      if (validCurrentSal > 0) partial.currentSal = validCurrentSal;
      if (!currentExpensesError && parsedCurrentExpenses !== null) {
        partial.currentExpenses = validCurrentExpenses;
      }
      if (!commitmentsError) partial.com = validCommitments;
      if (validCtcLpa !== undefined) partial.annualLpa = validCtcLpa;
      if (validManualTakeHome !== undefined) partial.manualMonthlyTakeHome = validManualTakeHome;
      if (Object.keys(partial).length > 0 && isFormValid) {
        onUpdateState(buildPayload(true));
      } else if (Object.keys(partial).length > 0) {
        onUpdateState(partial);
      }
    }
    onNavigate(4);
  };

  const handleContinue = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitAttempted(true);
    if (!isFormValid) return;
    if (hasUserEditedRef.current || !state.salaryInputsConfirmed || state.st < 3) {
      onUpdateState(buildPayload(true, 3));
    }
    onNavigate(6);
  };

  const sliderProgressPct =
    ((savingsTargetPct - SAVINGS_MIN) / (SAVINGS_MAX - SAVINGS_MIN)) * 100;
  const currentCityLabel = state.from?.trim() || 'your current city';

  const showCurrentSalError = Boolean(currentSalError && (rawCurrentSal !== '' || submitAttempted));
  const showCurrentExpensesError = Boolean(
    currentExpensesError && (rawCurrentExpenses !== '' || submitAttempted)
  );
  const showCtcError = Boolean(ctcError && (rawCtcLpa !== '' || submitAttempted));
  const showManualError = Boolean(
    manualTakeHomeError && (rawManualTakeHome !== '' || submitAttempted)
  );

  return (
    <div className="ww-scope w-full min-h-screen bg-[var(--ww-bg,#FFFFFF)] text-[var(--ww-text-primary,#162117)] flex flex-col overflow-x-clip">
      <AssessmentHeader
        currentStep={3}
        totalSteps={9}
        stepLabel="Salary and finances"
        onLogoClick={() => onNavigate(1)}
        onSavedPlansClick={() => onNavigate(12)}
      />

      <main className="flex-1 w-full flex justify-center px-5 sm:px-8 lg:px-12 py-10 sm:py-12 lg:py-14">
        <div className="w-full max-w-[1060px]">
          {/* Page Intro */}
          <header className="max-w-[640px]">
            <h1 className="text-[32px] sm:text-[36px] lg:text-[40px] font-bold tracking-[-0.03em] leading-[1.12] text-[var(--ww-forest,#163300)]">
              Let’s talk about your salary.
            </h1>
            <p className="mt-3 text-[15px] sm:text-[16px] leading-[1.55] text-[var(--ww-text-secondary,#626B60)]">
              Understand how much you’ll have available after taxes and financial commitments.
            </p>
          </header>

          {/* Legacy Saved Estimate Notice */}
          {isLegacyLocked && salaryMode === 'estimate_from_ctc' && (
            <div className="mt-6 rounded-[12px] border border-[#D5DBD2] bg-[var(--ww-surface-secondary,#F4F5F0)] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-[13px] leading-[1.45] text-[var(--ww-text-primary,#162117)]">
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-[var(--ww-forest,#163300)]" strokeWidth={1.8} />
                <span>
                  This saved plan preserves its original pre-{SALARY_FINANCIAL_YEAR} estimated take-home of{' '}
                  <strong className="tabular-nums">{formatINR(state.sal)}/mo</strong>. It will not be silently recalculated.
                </span>
              </div>
              <button
                type="button"
                onClick={handleUpdateWithFy2627}
                className="h-[36px] px-4 rounded-full border border-[var(--ww-forest,#163300)] text-[12.5px] font-semibold text-[var(--ww-forest,#163300)] hover:bg-[var(--ww-forest,#163300)] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Update to {SALARY_FINANCIAL_YEAR} estimate
              </button>
            </div>
          )}

          {/* Two-Column Editorial Layout (~60% inputs / ~40% summary) */}
          <div className="mt-9 grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-0 items-start">
            {/* Left Column: Financial Inputs */}
            <form
              onSubmit={handleContinue}
              noValidate
              className="lg:col-span-7 lg:pr-12 xl:pr-16"
            >
              <div className="border-t border-[var(--ww-border,#EAEDE8)] pt-7">
                {/* Section 1: Current finances */}
                <section aria-labelledby="current-finances-heading">
                  <h2
                    id="current-finances-heading"
                    className="text-[15.5px] font-semibold text-[var(--ww-forest,#163300)]"
                  >
                    Current finances
                  </h2>

                  <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-6">
                    {/* Current monthly take-home salary */}
                    <div>
                      <label
                        htmlFor="current-salary-input"
                        className="block text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)] mb-2"
                      >
                        Current monthly take-home salary
                      </label>
                      <div
                        className={`h-[48px] px-3.5 rounded-[12px] bg-white border flex items-center gap-2 transition-colors focus-within:ring-2 focus-within:ring-[var(--ww-forest,#163300)]/14 ${
                          showCurrentSalError
                            ? 'border-[#B42318] focus-within:border-[#B42318]'
                            : 'border-[#D5DBD2] focus-within:border-[var(--ww-forest,#163300)]'
                        }`}
                      >
                        <span
                          className="text-[14px] text-[var(--ww-text-secondary,#626B60)] select-none shrink-0"
                          aria-hidden="true"
                        >
                          ₹
                        </span>
                        <input
                          id="current-salary-input"
                          type="number"
                          inputMode="numeric"
                          min={0}
                          step={1000}
                          value={rawCurrentSal}
                          onChange={(e) => {
                            markEdited();
                            setRawCurrentSal(e.target.value);
                          }}
                          placeholder="e.g. 80000"
                          aria-invalid={showCurrentSalError}
                          className="w-full min-w-0 bg-transparent text-[15px] font-medium text-[var(--ww-text-primary,#162117)] tabular-nums focus:outline-none placeholder:text-[#A4ACA1]"
                        />
                        <span className="text-[12.5px] text-[var(--ww-text-secondary,#626B60)] whitespace-nowrap shrink-0">
                          / month
                        </span>
                      </div>
                      {showCurrentSalError ? (
                        <p role="alert" className="mt-1.5 text-[12px] text-[#B42318]">
                          {currentSalError}
                        </p>
                      ) : (
                        <p className="mt-1.5 text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                          What lands in your bank account today.
                        </p>
                      )}
                    </div>

                    {/* Current monthly expenses */}
                    <div>
                      <label
                        htmlFor="current-expenses-input"
                        className="block text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)] mb-2"
                      >
                        Current monthly expenses
                      </label>
                      <div
                        className={`h-[48px] px-3.5 rounded-[12px] bg-white border flex items-center gap-2 transition-colors focus-within:ring-2 focus-within:ring-[var(--ww-forest,#163300)]/14 ${
                          showCurrentExpensesError
                            ? 'border-[#B42318] focus-within:border-[#B42318]'
                            : 'border-[#D5DBD2] focus-within:border-[var(--ww-forest,#163300)]'
                        }`}
                      >
                        <span
                          className="text-[14px] text-[var(--ww-text-secondary,#626B60)] select-none shrink-0"
                          aria-hidden="true"
                        >
                          ₹
                        </span>
                        <input
                          id="current-expenses-input"
                          type="number"
                          inputMode="numeric"
                          min={0}
                          step={500}
                          value={rawCurrentExpenses}
                          onChange={(e) => {
                            markEdited();
                            setRawCurrentExpenses(e.target.value);
                          }}
                          placeholder="e.g. 42000"
                          aria-invalid={showCurrentExpensesError}
                          className="w-full min-w-0 bg-transparent text-[15px] font-medium text-[var(--ww-text-primary,#162117)] tabular-nums focus:outline-none placeholder:text-[#A4ACA1]"
                        />
                        <span className="text-[12.5px] text-[var(--ww-text-secondary,#626B60)] whitespace-nowrap shrink-0">
                          / month
                        </span>
                      </div>
                      {showCurrentExpensesError ? (
                        <p role="alert" className="mt-1.5 text-[12px] text-[#B42318]">
                          {currentExpensesError}
                        </p>
                      ) : (
                        <p className="mt-1.5 text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                          Your typical monthly spending in {currentCityLabel}, excluding EMIs and commitments entered below.
                        </p>
                      )}
                    </div>
                  </div>
                </section>

                {/* Divider */}
                <hr className="my-8 border-[var(--ww-border,#EAEDE8)]" />

                {/* Section 2: New job offer */}
                <section aria-labelledby="new-offer-heading" className="space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <h2
                      id="new-offer-heading"
                      className="text-[15.5px] font-semibold text-[var(--ww-forest,#163300)]"
                    >
                      New job offer
                    </h2>
                  </div>

                  {/* Salary input mode segmented control */}
                  <div
                    role="radiogroup"
                    aria-label="How would you like to enter your new salary?"
                    className="inline-flex p-1 rounded-full bg-[var(--ww-surface-secondary,#F4F5F0)] border border-[var(--ww-border,#EAEDE8)] max-w-full"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={salaryMode === 'estimate_from_ctc'}
                      onClick={() => handleModeSwitch('estimate_from_ctc')}
                      className={`px-4 py-2 rounded-full text-[13px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        salaryMode === 'estimate_from_ctc'
                          ? 'bg-white text-[var(--ww-forest,#163300)] shadow-xs border border-[var(--ww-border,#EAEDE8)] font-semibold'
                          : 'text-[var(--ww-text-secondary,#626B60)] hover:text-[var(--ww-text-primary,#162117)] border border-transparent'
                      }`}
                    >
                      Estimate from annual CTC
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={salaryMode === 'manual_take_home'}
                      onClick={() => handleModeSwitch('manual_take_home')}
                      className={`px-4 py-2 rounded-full text-[13px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        salaryMode === 'manual_take_home'
                          ? 'bg-white text-[var(--ww-forest,#163300)] shadow-xs border border-[var(--ww-border,#EAEDE8)] font-semibold'
                          : 'text-[var(--ww-text-secondary,#626B60)] hover:text-[var(--ww-text-primary,#162117)] border border-transparent'
                      }`}
                    >
                      Enter monthly take-home
                    </button>
                  </div>

                  {salaryMode === 'estimate_from_ctc' ? (
                    <div className="max-w-[380px]">
                      <label
                        htmlFor="offered-ctc-input"
                        className="block text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)] mb-2"
                      >
                        Offered annual CTC
                      </label>
                      <div
                        className={`h-[48px] px-3.5 rounded-[12px] bg-white border flex items-center gap-2 transition-colors focus-within:ring-2 focus-within:ring-[var(--ww-forest,#163300)]/14 ${
                          showCtcError
                            ? 'border-[#B42318] focus-within:border-[#B42318]'
                            : 'border-[#D5DBD2] focus-within:border-[var(--ww-forest,#163300)]'
                        }`}
                      >
                        <span
                          className="text-[14px] text-[var(--ww-text-secondary,#626B60)] select-none shrink-0"
                          aria-hidden="true"
                        >
                          ₹
                        </span>
                        <input
                          id="offered-ctc-input"
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step={0.5}
                          value={rawCtcLpa}
                          onChange={(e) => {
                            markEdited();
                            setIsLegacyLocked(false);
                            setRawCtcLpa(e.target.value);
                          }}
                          placeholder="e.g. 18"
                          aria-invalid={showCtcError}
                          className="w-full min-w-0 bg-transparent text-[15px] font-medium text-[var(--ww-text-primary,#162117)] tabular-nums focus:outline-none placeholder:text-[#A4ACA1]"
                        />
                        <span className="text-[12.5px] font-medium text-[var(--ww-text-secondary,#626B60)] whitespace-nowrap shrink-0">
                          LPA
                        </span>
                      </div>
                      {showCtcError ? (
                        <p role="alert" className="mt-1.5 text-[12px] text-[#B42318]">
                          {ctcError}
                        </p>
                      ) : (
                        <p className="mt-1.5 text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                          Total annual package before employer benefits, taxes, and deductions. Estimated under {SALARY_FINANCIAL_YEAR} New Tax Regime.
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-5 max-w-[420px]">
                      <p className="text-[13px] leading-[1.5] text-[var(--ww-text-secondary,#626B60)]">
                        Already know your expected monthly take-home salary? Enter it directly for a more personalised relocation estimate.
                      </p>

                      <div>
                        <label
                          htmlFor="manual-takehome-input"
                          className="block text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)] mb-2"
                        >
                          Expected monthly take-home salary
                        </label>
                        <div
                          className={`h-[48px] px-3.5 rounded-[12px] bg-white border flex items-center gap-2 transition-colors focus-within:ring-2 focus-within:ring-[var(--ww-forest,#163300)]/14 ${
                            showManualError
                              ? 'border-[#B42318] focus-within:border-[#B42318]'
                              : 'border-[#D5DBD2] focus-within:border-[var(--ww-forest,#163300)]'
                          }`}
                        >
                          <span
                            className="text-[14px] text-[var(--ww-text-secondary,#626B60)] select-none shrink-0"
                            aria-hidden="true"
                          >
                            ₹
                          </span>
                          <input
                            id="manual-takehome-input"
                            type="number"
                            inputMode="numeric"
                            min={0}
                            step={1000}
                            value={rawManualTakeHome}
                            onChange={(e) => {
                              markEdited();
                              setIsLegacyLocked(false);
                              setRawManualTakeHome(e.target.value);
                            }}
                            placeholder="e.g. 115000"
                            aria-invalid={showManualError}
                            className="w-full min-w-0 bg-transparent text-[15px] font-medium text-[var(--ww-text-primary,#162117)] tabular-nums focus:outline-none placeholder:text-[#A4ACA1]"
                          />
                          <span className="text-[12.5px] text-[var(--ww-text-secondary,#626B60)] whitespace-nowrap shrink-0">
                            / month
                          </span>
                        </div>
                        {showManualError ? (
                          <p role="alert" className="mt-1.5 text-[12px] text-[#B42318]">
                            {manualTakeHomeError}
                          </p>
                        ) : (
                          <p className="mt-1.5 text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                            Used directly as your monthly in-hand pay without deducting tax or EPF again.
                          </p>
                        )}
                      </div>

                      <div className="max-w-[300px]">
                        <label
                          htmlFor="optional-ctc-input"
                          className="block text-[13px] font-medium text-[var(--ww-text-primary,#162117)] mb-2"
                        >
                          Offered annual CTC <span className="text-[var(--ww-text-secondary,#626B60)] font-normal">(optional)</span>
                        </label>
                        <div
                          className={`h-[44px] px-3.5 rounded-[12px] bg-white border flex items-center gap-2 transition-colors focus-within:ring-2 focus-within:ring-[var(--ww-forest,#163300)]/14 ${
                            showCtcError
                              ? 'border-[#B42318] focus-within:border-[#B42318]'
                              : 'border-[#D5DBD2] focus-within:border-[var(--ww-forest,#163300)]'
                          }`}
                        >
                          <span
                            className="text-[14px] text-[var(--ww-text-secondary,#626B60)] select-none shrink-0"
                            aria-hidden="true"
                          >
                            ₹
                          </span>
                          <input
                            id="optional-ctc-input"
                            type="number"
                            inputMode="decimal"
                            min={0}
                            step={0.5}
                            value={rawCtcLpa}
                            onChange={(e) => {
                              markEdited();
                              setRawCtcLpa(e.target.value);
                            }}
                            placeholder="e.g. 18"
                            aria-invalid={showCtcError}
                            className="w-full min-w-0 bg-transparent text-[14.5px] font-medium text-[var(--ww-text-primary,#162117)] tabular-nums focus:outline-none placeholder:text-[#A4ACA1]"
                          />
                          <span className="text-[12px] font-medium text-[var(--ww-text-secondary,#626B60)] whitespace-nowrap shrink-0">
                            LPA
                          </span>
                        </div>
                        {showCtcError ? (
                          <p role="alert" className="mt-1.5 text-[12px] text-[#B42318]">
                            {ctcError}
                          </p>
                        ) : (
                          <p className="mt-1.5 text-[11.5px] text-[var(--ww-text-secondary,#626B60)]">
                            Shown only for offer comparison across saved plans.
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Monthly EMIs and financial commitments */}
                  <div className="max-w-[380px]">
                    <label
                      htmlFor="commitments-input"
                      className="block text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)] mb-2"
                    >
                      Monthly EMIs and financial commitments
                    </label>
                    <div
                      className={`h-[48px] px-3.5 rounded-[12px] bg-white border flex items-center gap-2 transition-colors focus-within:ring-2 focus-within:ring-[var(--ww-forest,#163300)]/14 ${
                        commitmentsError
                          ? 'border-[#B42318] focus-within:border-[#B42318]'
                          : 'border-[#D5DBD2] focus-within:border-[var(--ww-forest,#163300)]'
                      }`}
                    >
                      <span
                        className="text-[14px] text-[var(--ww-text-secondary,#626B60)] select-none shrink-0"
                        aria-hidden="true"
                      >
                        ₹
                      </span>
                      <input
                        id="commitments-input"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={500}
                        value={rawCommitments}
                        onChange={(e) => {
                          markEdited();
                          setRawCommitments(e.target.value);
                        }}
                        placeholder="0"
                        aria-invalid={Boolean(commitmentsError)}
                        className="w-full min-w-0 bg-transparent text-[15px] font-medium text-[var(--ww-text-primary,#162117)] tabular-nums focus:outline-none placeholder:text-[#A4ACA1]"
                      />
                      <span className="text-[12.5px] text-[var(--ww-text-secondary,#626B60)] whitespace-nowrap shrink-0">
                        / month
                      </span>
                    </div>
                    {commitmentsError ? (
                      <p role="alert" className="mt-1.5 text-[12px] text-[#B42318]">
                        {commitmentsError}
                      </p>
                    ) : (
                      <p className="mt-1.5 text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                        Home loans, car EMIs, or regular family support. Enter ₹0 if none.
                      </p>
                    )}
                  </div>

                  {/* Savings preference: target % vs calculate from living expenses */}
                  <div className="max-w-[380px] pt-1 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)]">
                        Monthly savings preference
                      </span>
                      {savingsMode === 'target' && (
                        <span className="text-[14px] font-semibold text-[var(--ww-forest,#163300)] tabular-nums">
                          {savingsTargetPct}%
                        </span>
                      )}
                    </div>

                    <div
                      role="radiogroup"
                      aria-label="Monthly savings preference"
                      className="inline-flex p-1 rounded-full bg-[var(--ww-surface-secondary,#F4F5F0)] border border-[var(--ww-border,#EAEDE8)]"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={savingsMode === 'calc'}
                        onClick={() => {
                          markEdited();
                          setSavingsMode('calc');
                        }}
                        className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-medium transition-colors cursor-pointer ${
                          savingsMode === 'calc'
                            ? 'bg-white text-[var(--ww-forest,#163300)] shadow-xs border border-[var(--ww-border,#EAEDE8)] font-semibold'
                          : 'text-[var(--ww-text-secondary,#626B60)] hover:text-[var(--ww-text-primary,#162117)] border border-transparent'
                        }`}
                      >
                        Calculate from expenses
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={savingsMode === 'target'}
                        onClick={() => {
                          markEdited();
                          setSavingsMode('target');
                        }}
                        className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-medium transition-colors cursor-pointer ${
                          savingsMode === 'target'
                            ? 'bg-white text-[var(--ww-forest,#163300)] shadow-xs border border-[var(--ww-border,#EAEDE8)] font-semibold'
                            : 'text-[var(--ww-text-secondary,#626B60)] hover:text-[var(--ww-text-primary,#162117)] border border-transparent'
                        }`}
                      >
                        Set savings target
                      </button>
                    </div>

                    {savingsMode === 'target' ? (
                      <div className="pt-1">
                        <input
                          id="savings-target-slider"
                          type="range"
                          min={SAVINGS_MIN}
                          max={SAVINGS_MAX}
                          step={SAVINGS_STEP}
                          value={savingsTargetPct}
                          onChange={(e) => {
                            markEdited();
                            setSavingsTargetPct(Number(e.target.value));
                          }}
                          aria-label="Desired monthly savings percentage"
                          aria-valuetext={`${savingsTargetPct}% of monthly take-home (${formatINR(targetSavingsAmount)})`}
                          className="ww-slider"
                          style={{
                            background: `linear-gradient(to right, #163300 0%, #163300 ${sliderProgressPct}%, #E5EAE2 ${sliderProgressPct}%, #E5EAE2 100%)`,
                          }}
                        />
                        <div className="mt-2.5 flex items-center justify-between text-[12px] text-[var(--ww-text-secondary,#626B60)] tabular-nums">
                          <span>{SAVINGS_MIN}%</span>
                          <span>40%</span>
                          <span>{SAVINGS_MAX}%</span>
                        </div>
                        <p className="mt-1.5 text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                          Share of your new take-home salary you aim to set aside before rent and living expenses.
                        </p>
                      </div>
                    ) : (
                      <p className="text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                        No fixed savings goal applied. Worthwhile will calculate your leftover monthly savings after destination living costs and EMIs.
                      </p>
                    )}
                  </div>
                </section>

                {/* Optional Cash Readiness Inputs (Phase 2F) */}
                <section
                  aria-labelledby="relocation-funds-heading"
                  className="mt-8 pt-7 border-t border-[var(--ww-border,#EAEDE8)] space-y-5"
                >
                  <div>
                    <h2
                      id="relocation-funds-heading"
                      className="text-[14.5px] font-semibold text-[var(--ww-forest,#163300)]"
                    >
                      Relocation funds &amp; emergency buffer{' '}
                      <span className="text-[12.5px] font-normal text-[var(--ww-text-secondary,#626B60)]">
                        (optional)
                      </span>
                    </h2>
                    <p className="mt-1 text-[12.5px] leading-[1.5] text-[var(--ww-text-secondary,#626B60)]">
                      Only count accessible funds you are willing and able to allocate to moving—not locked investments or retirement savings. Leave blank if you prefer not to assess cash readiness yet.
                    </p>
                  </div>

                  <div className="max-w-[380px]">
                    <label
                      htmlFor="available-relocation-funds-input"
                      className="block text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)] mb-2"
                    >
                      Available savings for relocation
                    </label>
                    <div
                      className={`h-[48px] px-3.5 rounded-[12px] bg-white border flex items-center gap-2 transition-colors focus-within:ring-2 focus-within:ring-[var(--ww-forest,#163300)]/14 ${
                        availableFundsError
                          ? 'border-[#B42318] focus-within:border-[#B42318]'
                          : 'border-[#D5DBD2] focus-within:border-[var(--ww-forest,#163300)]'
                      }`}
                    >
                      <span
                        className="text-[14px] text-[var(--ww-text-secondary,#626B60)] select-none shrink-0"
                        aria-hidden="true"
                      >
                        ₹
                      </span>
                      <input
                        id="available-relocation-funds-input"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={5000}
                        value={rawAvailableFunds}
                        onChange={(e) => {
                          markEdited();
                          setRawAvailableFunds(e.target.value);
                        }}
                        placeholder="Leave blank if unknown"
                        aria-invalid={Boolean(availableFundsError)}
                        className="w-full min-w-0 bg-transparent text-[15px] font-medium text-[var(--ww-text-primary,#162117)] tabular-nums focus:outline-none placeholder:text-[#A4ACA1]"
                      />
                    </div>
                    {availableFundsError ? (
                      <p role="alert" className="mt-1.5 text-[12px] text-[#B42318]">
                        {availableFundsError}
                      </p>
                    ) : (
                      <p className="mt-1.5 text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                        Enter ₹0 if you have no funds currently set aside. Blank means unknown.
                      </p>
                    )}
                  </div>

                  {/* Optional Emergency Buffer Preference */}
                  <div className="max-w-[440px] space-y-2.5">
                    <span className="block text-[13px] font-medium text-[var(--ww-text-primary,#162117)]">
                      Desired emergency buffer after moving{' '}
                      <span className="font-normal text-[var(--ww-text-secondary,#626B60)]">
                        (optional)
                      </span>
                    </span>
                    <div
                      role="radiogroup"
                      aria-label="Emergency buffer preference"
                      className="inline-flex flex-wrap p-1 rounded-full bg-[var(--ww-surface-secondary,#F4F5F0)] border border-[var(--ww-border,#EAEDE8)] gap-0.5"
                    >
                      {(
                        [
                          { id: 'none', label: 'No preference' },
                          { id: 'amount', label: 'Fixed amount (₹)' },
                          { id: 'months', label: 'Months of essentials' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={bufferMode === opt.id}
                          onClick={() => {
                            markEdited();
                            setBufferMode(opt.id);
                            if (opt.id === 'none') setRawBufferValue('');
                          }}
                          className={`px-3 py-1.5 rounded-full text-[12px] font-medium transition-colors cursor-pointer ${
                            bufferMode === opt.id
                              ? 'bg-white text-[var(--ww-forest,#163300)] shadow-xs border border-[#D5DBD2]'
                              : 'text-[var(--ww-text-secondary,#626B60)] hover:text-[var(--ww-text-primary,#162117)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {bufferMode !== 'none' && (
                      <div className="max-w-[260px] pt-1">
                        <div
                          className={`h-[44px] px-3.5 rounded-[12px] bg-white border flex items-center gap-2 transition-colors focus-within:ring-2 focus-within:ring-[var(--ww-forest,#163300)]/14 ${
                            bufferError
                              ? 'border-[#B42318] focus-within:border-[#B42318]'
                              : 'border-[#D5DBD2] focus-within:border-[var(--ww-forest,#163300)]'
                          }`}
                        >
                          {bufferMode === 'amount' && (
                            <span className="text-[14px] text-[var(--ww-text-secondary,#626B60)] select-none">
                              ₹
                            </span>
                          )}
                          <input
                            id="emergency-buffer-input"
                            type="number"
                            inputMode="decimal"
                            min={0}
                            step={bufferMode === 'months' ? 0.5 : 10000}
                            value={rawBufferValue}
                            onChange={(e) => {
                              markEdited();
                              setRawBufferValue(e.target.value);
                            }}
                            placeholder={bufferMode === 'months' ? 'e.g. 3' : 'e.g. 150000'}
                            aria-invalid={Boolean(bufferError)}
                            className="w-full min-w-0 bg-transparent text-[14.5px] font-medium text-[var(--ww-text-primary,#162117)] tabular-nums focus:outline-none placeholder:text-[#A4ACA1]"
                          />
                          {bufferMode === 'months' && (
                            <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)] whitespace-nowrap">
                              months
                            </span>
                          )}
                        </div>
                        {bufferError ? (
                          <p role="alert" className="mt-1.5 text-[12px] text-[#B42318]">
                            {bufferError}
                          </p>
                        ) : (
                          <p className="mt-1.5 text-[11.5px] text-[var(--ww-text-secondary,#626B60)]">
                            {bufferMode === 'months'
                              ? 'Measured against estimated essential expenses (rent, 75% food, commute, utilities & EMIs).'
                              : 'Your personal target buffer remaining after paying upfront moving costs.'}
                          </p>
                        )}
                      </div>
                    )}
                    {bufferMode === 'none' && (
                      <p className="text-[11.5px] text-[var(--ww-text-secondary,#626B60)]">
                        Without a buffer preference, we only assess immediate relocation costs and mark buffer adequacy as unassessed.
                      </p>
                    )}
                  </div>
                </section>

                {/* Form-level validation reminder after submit attempt */}
                {submitAttempted && !isFormValid && (
                  <div
                    role="alert"
                    className="mt-6 rounded-[12px] bg-[#FEF3F2] border border-[#FECDCA] px-3.5 py-2.5 flex items-center gap-2 text-[12.5px] text-[#B42318]"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.8} />
                    <span>Please enter valid figures for the highlighted required fields before continuing.</span>
                  </div>
                )}

                {/* Bottom Navigation */}
                <div className="mt-9 pt-6 border-t border-[var(--ww-border,#EAEDE8)] flex items-center justify-between gap-4">
                  <button
                    type="button"
                    onClick={handleBack}
                    className="h-[44px] px-5 rounded-full border border-[#D5DBD2] hover:border-[#9CA698] bg-white hover:bg-[var(--ww-surface-secondary,#F4F5F0)] text-[14px] font-medium text-[var(--ww-text-primary,#162117)] inline-flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40"
                  >
                    <ArrowLeft className="w-4 h-4" strokeWidth={1.8} />
                    <span>Back</span>
                  </button>

                  <button
                    type="submit"
                    disabled={!isFormValid}
                    className={`h-[44px] px-7 rounded-full inline-flex items-center gap-2 text-[14px] font-semibold whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)] focus-visible:ring-offset-2 ${
                      isFormValid
                        ? 'bg-[var(--ww-forest,#163300)] hover:bg-[#1E4400] text-white cursor-pointer'
                        : 'bg-[#E5E8E2] text-[var(--ww-text-secondary,#626B60)] cursor-not-allowed'
                    }`}
                  >
                    <span>Continue</span>
                    <ArrowRight className="w-4 h-4" strokeWidth={2} />
                  </button>
                </div>
              </div>
            </form>

            {/* Right Column: Dynamic Financial Summary */}
            <aside
              aria-live="polite"
              className="lg:col-span-5 lg:border-l lg:border-[var(--ww-border,#EAEDE8)] pt-10 border-t border-[var(--ww-border,#EAEDE8)] lg:border-t-0 lg:pt-0 lg:pl-12 xl:pl-14"
            >
              <div className="w-full max-w-[400px]">
                <p className="text-[13px] text-[var(--ww-text-secondary,#626B60)]">
                  {salaryMode === 'manual_take_home'
                    ? 'User-provided monthly take-home salary'
                    : isLegacyLocked
                    ? 'Legacy saved monthly take-home estimate'
                    : 'Estimated monthly take-home salary'}
                </p>

                <div className="mt-2 flex items-baseline gap-2 flex-wrap">
                  <span className="text-[38px] sm:text-[44px] font-bold tracking-[-0.03em] leading-none text-[var(--ww-text-primary,#162117)] tabular-nums">
                    {authoritativeTakeHome > 0 ? formatINR(authoritativeTakeHome) : '—'}
                  </span>
                  {authoritativeTakeHome > 0 && (
                    <span className="text-[14px] text-[var(--ww-text-secondary,#626B60)]">
                      / month
                    </span>
                  )}
                </div>

                <p className="mt-2 text-[12.5px] text-[var(--ww-text-secondary,#626B60)]">
                  {salaryMode === 'manual_take_home'
                    ? 'Entered directly by you — no tax or EPF deducted again.'
                    : isLegacyLocked
                    ? 'Preserved from your earlier saved assessment.'
                    : `Fixed monthly cash estimate under ${SALARY_FINANCIAL_YEAR} New Tax Regime (excludes variable pay).`}
                </p>

                {/* Primary Waterfall Rows */}
                <dl className="mt-7 border-t border-[var(--ww-border,#EAEDE8)] pt-4 space-y-3 text-[13.5px]">
                  {salaryMode === 'estimate_from_ctc' && !isLegacyLocked && (
                    <>
                      <div className="flex items-center justify-between gap-4">
                        <dt className="text-[var(--ww-text-secondary,#626B60)]">
                          Annual CTC
                        </dt>
                        <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                          {validCtcLpa ? formatINR(estimateBreakdown.annualCtc) : '—'}
                        </dd>
                      </div>

                      <div className="flex items-center justify-between gap-4">
                        <dt className="text-[var(--ww-text-secondary,#626B60)]">
                          Est. gross monthly fixed salary
                        </dt>
                        <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                          {validCtcLpa ? formatINR(estimateBreakdown.monthlyGrossFixed) : '—'}
                        </dd>
                      </div>

                      <div className="flex items-center justify-between gap-4">
                        <dt className="text-[var(--ww-text-secondary,#626B60)]">
                          Est. monthly deductions (tax, EPF &amp; PT)
                        </dt>
                        <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                          {validCtcLpa
                            ? estimateBreakdown.monthlyTotalDeductions > 0
                              ? `−${formatINR(estimateBreakdown.monthlyTotalDeductions)}`
                              : formatINR(0)
                            : '—'}
                        </dd>
                      </div>
                    </>
                  )}

                  {salaryMode === 'manual_take_home' && validCtcLpa !== undefined && (
                    <div className="flex items-center justify-between gap-4">
                      <dt className="text-[var(--ww-text-secondary,#626B60)]">
                        Annual CTC (for context)
                      </dt>
                      <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                        ₹{validCtcLpa} LPA
                      </dd>
                    </div>
                  )}

                  <div className="pt-3 border-t border-[var(--ww-border,#EAEDE8)] flex items-center justify-between gap-4">
                    <dt className="text-[var(--ww-text-secondary,#626B60)]">
                      Monthly financial commitments
                    </dt>
                    <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                      {validCommitments > 0
                        ? `−${formatINR(validCommitments)}`
                        : formatINR(0)}
                    </dd>
                  </div>

                  {savingsMode === 'target' && (
                    <div className="flex items-center justify-between gap-4">
                      <dt className="text-[var(--ww-text-secondary,#626B60)]">
                        Target monthly savings ({savingsTargetPct}%)
                      </dt>
                      <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                        {targetSavingsAmount > 0
                          ? `−${formatINR(targetSavingsAmount)}`
                          : formatINR(0)}
                      </dd>
                    </div>
                  )}

                  {/* Final Available Living Budget */}
                  <div className="pt-4 mt-1 border-t border-[var(--ww-border-strong,#D5DBD2)] flex items-baseline justify-between gap-4">
                    <dt className="text-[14px] font-semibold text-[var(--ww-text-primary,#162117)]">
                      Available monthly budget
                    </dt>
                    <dd
                      className={`text-[18px] font-bold tabular-nums whitespace-nowrap ${
                        isBudgetNegative
                          ? 'text-[#B42318]'
                          : 'text-[var(--ww-forest,#163300)]'
                      }`}
                    >
                      {authoritativeTakeHome > 0
                        ? formatSignedINR(availableLivingBudget)
                        : '—'}
                    </dd>
                  </div>
                </dl>

                {/* Negative Available Budget Warning */}
                {isBudgetNegative && (
                  <div
                    role="alert"
                    className="mt-4 rounded-[12px] bg-[#FEF3F2] border border-[#FECDCA] p-3.5 flex items-start gap-2.5 text-[12.5px] leading-[1.45] text-[#B42318]"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.8} />
                    <span>
                      Your commitments and target savings exceed your monthly take-home by{' '}
                      <strong className="tabular-nums">
                        {formatINR(Math.abs(availableLivingBudget))}
                      </strong>
                      . Lower your savings target or adjust monthly commitments to leave room for rent and living costs.
                    </span>
                  </div>
                )}

                {/* Expandable Salary Breakdown & Editable Assumptions (Collapsed by default) */}
                {salaryMode === 'estimate_from_ctc' && (
                  <div className="mt-6 pt-4 border-t border-[var(--ww-border,#EAEDE8)]">
                    <button
                      type="button"
                      onClick={() => setIsBreakdownOpen((open) => !open)}
                      aria-expanded={isBreakdownOpen}
                      aria-controls="salary-breakdown-panel"
                      className="w-full py-1 flex items-center justify-between gap-3 text-[13.5px] font-medium text-[var(--ww-text-secondary,#626B60)] hover:text-[var(--ww-text-primary,#162117)] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40 rounded"
                    >
                      <span>How is this calculated?</span>
                      <ChevronDown
                        className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                          isBreakdownOpen ? 'rotate-180 text-[var(--ww-forest,#163300)]' : ''
                        }`}
                        strokeWidth={1.8}
                        aria-hidden="true"
                      />
                    </button>

                    {isBreakdownOpen && (
                      <div
                        id="salary-breakdown-panel"
                        className="mt-4 rounded-[12px] bg-[var(--ww-surface-secondary,#F4F5F0)] border border-[var(--ww-border,#EAEDE8)] p-4 space-y-4"
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2.5 border-b border-[var(--ww-border-strong,#D5DBD2)]">
                          <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ww-forest,#163300)]">
                            {SALARY_FINANCIAL_YEAR} ({SALARY_ASSESSMENT_YEAR})
                          </span>
                          <span className="text-[11px] font-medium text-[var(--ww-text-secondary,#626B60)]">
                            Verified {SALARY_VERIFICATION_DATE}
                          </span>
                        </div>

                        <p className="text-[11.5px] leading-[1.45] text-[var(--ww-text-secondary,#626B60)]">
                          Uses the <strong className="text-[var(--ww-text-primary,#162117)]">{SALARY_TAX_REGIME}</strong> with ₹75,000 standard deduction (Sec. 19), rebate up to ₹12L taxable income (Sec. 156) with marginal relief, surcharge marginal relief above ₹50L/₹1Cr/₹2Cr, and 4% Health &amp; Education Cess.
                        </p>

                        {/* Annual CTC Decomposition */}
                        <dl className="space-y-1.5 text-[12px]">
                          <div className="flex items-center justify-between gap-3">
                            <dt className="text-[var(--ww-text-secondary,#626B60)]">Annual CTC</dt>
                            <dd className="font-medium tabular-nums text-[var(--ww-text-primary,#162117)]">
                              {formatINR(estimateBreakdown.annualCtc)}
                            </dd>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <dt className="text-[var(--ww-text-secondary,#626B60)]">
                              Variable pay ({assumptions.variablePayPct}%, excl. from monthly)
                            </dt>
                            <dd className="font-medium tabular-nums text-[var(--ww-text-primary,#162117)]">
                              −{formatINR(estimateBreakdown.variablePayAnnual)}
                            </dd>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <dt className="text-[var(--ww-text-secondary,#626B60)]">
                              Employer EPF (non-taxable CTC)
                            </dt>
                            <dd className="font-medium tabular-nums text-[var(--ww-text-primary,#162117)]">
                              −{formatINR(estimateBreakdown.employerPfAnnual)}
                            </dd>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <dt className="text-[var(--ww-text-secondary,#626B60)]">
                              Gratuity provision ({assumptions.includeGratuity ? `${assumptions.gratuityPctOfBasic}% of Basic` : 'excluded'})
                            </dt>
                            <dd className="font-medium tabular-nums text-[var(--ww-text-primary,#162117)]">
                              −{formatINR(estimateBreakdown.gratuityAnnual)}
                            </dd>
                          </div>
                          <div className="pt-1.5 border-t border-[var(--ww-border,#EAEDE8)] flex items-center justify-between gap-3 font-medium text-[var(--ww-text-primary,#162117)]">
                            <dt>Annual fixed gross cash</dt>
                            <dd className="tabular-nums">{formatINR(estimateBreakdown.annualFixedGrossCash)}</dd>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <dt className="text-[var(--ww-text-secondary,#626B60)]">
                              Standard deduction (Sec. 19)
                            </dt>
                            <dd className="tabular-nums text-[var(--ww-text-primary,#162117)]">
                              −{formatINR(estimateBreakdown.standardDeduction)}
                            </dd>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <dt className="text-[var(--ww-text-secondary,#626B60)]">Taxable salary income</dt>
                            <dd className="tabular-nums text-[var(--ww-text-primary,#162117)]">
                              {formatINR(estimateBreakdown.taxableIncome)}
                            </dd>
                          </div>
                        </dl>

                        {/* Monthly Deductions */}
                        <dl className="pt-2.5 border-t border-[var(--ww-border-strong,#D5DBD2)] space-y-1.5 text-[12px]">
                          <div className="flex items-center justify-between gap-3">
                            <dt className="text-[var(--ww-text-secondary,#626B60)]">
                              Est. monthly income tax (incl. cess &amp; relief)
                            </dt>
                            <dd className="tabular-nums text-[var(--ww-text-primary,#162117)]">
                              −{formatINR(estimateBreakdown.monthlyIncomeTax)}
                            </dd>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <dt className="text-[var(--ww-text-secondary,#626B60)]">Employee EPF / month</dt>
                            <dd className="tabular-nums text-[var(--ww-text-primary,#162117)]">
                              −{formatINR(estimateBreakdown.monthlyEmployeePf)}
                            </dd>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <dt className="text-[var(--ww-text-secondary,#626B60)]">Professional tax / month</dt>
                            <dd className="tabular-nums text-[var(--ww-text-primary,#162117)]">
                              −{formatINR(estimateBreakdown.monthlyProfessionalTax)}
                            </dd>
                          </div>
                          <div className="pt-1.5 border-t border-[var(--ww-border,#EAEDE8)] flex items-center justify-between gap-3 font-semibold text-[var(--ww-forest,#163300)]">
                            <dt>Est. fixed monthly take-home</dt>
                            <dd className="tabular-nums">{formatINR(estimateBreakdown.estimatedMonthlyTakeHome)} / mo</dd>
                          </div>
                        </dl>

                        {/* Editable Compensation Assumptions */}
                        <div className="pt-3 border-t border-[var(--ww-border-strong,#D5DBD2)] space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11.5px] font-semibold text-[var(--ww-forest,#163300)]">
                              Editable compensation assumptions
                            </span>
                            <button
                              type="button"
                              onClick={handleResetAssumptions}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ww-text-secondary,#626B60)] hover:text-[var(--ww-forest,#163300)] cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Reset
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-3 text-[12px]">
                            <label className="block">
                              <span className="text-[var(--ww-text-secondary,#626B60)] block mb-1">Variable pay (%)</span>
                              <input
                                type="number"
                                min={0}
                                max={50}
                                step={1}
                                value={assumptions.variablePayPct}
                                onChange={(e) =>
                                  handleAssumptionChange('variablePayPct', Number(e.target.value))
                                }
                                className="w-full h-[34px] px-2.5 rounded-[8px] bg-white border border-[#D5DBD2] text-[12.5px] tabular-nums focus:outline-none focus:border-[var(--ww-forest,#163300)]"
                              />
                            </label>

                            <label className="block">
                              <span className="text-[var(--ww-text-secondary,#626B60)] block mb-1">Basic (% of fixed)</span>
                              <input
                                type="number"
                                min={25}
                                max={70}
                                step={5}
                                value={assumptions.basicPctOfFixed}
                                onChange={(e) =>
                                  handleAssumptionChange('basicPctOfFixed', Number(e.target.value))
                                }
                                className="w-full h-[34px] px-2.5 rounded-[8px] bg-white border border-[#D5DBD2] text-[12.5px] tabular-nums focus:outline-none focus:border-[var(--ww-forest,#163300)]"
                              />
                            </label>
                          </div>

                          <label className="block text-[12px]">
                            <span className="text-[var(--ww-text-secondary,#626B60)] block mb-1">EPF contribution rule</span>
                            <select
                              value={assumptions.pfMode}
                              onChange={(e) =>
                                handleAssumptionChange('pfMode', e.target.value as EmployerPfMode)
                              }
                              className="w-full h-[34px] px-2.5 rounded-[8px] bg-white border border-[#D5DBD2] text-[12px] text-[var(--ww-text-primary,#162117)] focus:outline-none focus:border-[var(--ww-forest,#163300)]"
                            >
                              {(Object.keys(PF_MODE_LABELS) as EmployerPfMode[]).map((mode) => (
                                <option key={mode} value={mode}>
                                  {PF_MODE_LABELS[mode]}
                                </option>
                              ))}
                            </select>
                          </label>

                          <div className="flex items-center justify-between gap-3 text-[12px]">
                            <label className="inline-flex items-center gap-2 text-[var(--ww-text-primary,#162117)] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={assumptions.includeGratuity}
                                onChange={(e) =>
                                  handleAssumptionChange('includeGratuity', e.target.checked)
                                }
                                className="rounded border-[#D5DBD2] accent-[var(--ww-forest,#163300)]"
                              />
                              <span>Gratuity in CTC ({assumptions.gratuityPctOfBasic}%)</span>
                            </label>

                            <label className="flex items-center gap-1.5">
                              <span className="text-[var(--ww-text-secondary,#626B60)]">PT/mo ₹</span>
                              <input
                                type="number"
                                min={0}
                                max={208}
                                step={10}
                                value={assumptions.professionalTaxMonthly}
                                onChange={(e) =>
                                  handleAssumptionChange(
                                    'professionalTaxMonthly',
                                    Number(e.target.value)
                                  )
                                }
                                className="w-[58px] h-[30px] px-2 rounded-[8px] bg-white border border-[#D5DBD2] text-[12px] tabular-nums focus:outline-none focus:border-[var(--ww-forest,#163300)]"
                              />
                            </label>
                          </div>
                        </div>

                        <p className="text-[11px] leading-[1.45] text-[var(--ww-text-secondary,#626B60)] pt-1">
                          Tax slabs, rebate, surcharge, and cess follow verified government rules. Salary structure (variable pay, Basic %, EPF ceiling choice, gratuity, PT) varies by employer and state. Actual take-home may differ from these estimates — confirm with your offer annexure or switch to &ldquo;Enter monthly take-home&rdquo;.
                        </p>

                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-[var(--ww-text-secondary,#626B60)]">
                          {SALARY_TAX_SOURCES.map((src) => (
                            <a
                              key={src.url}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="underline hover:text-[var(--ww-forest,#163300)]"
                            >
                              {src.label}
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </aside>
          </div>
        </div>
      </main>
    </div>
  );
};
