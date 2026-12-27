import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  RotateCcw,
  Pencil,
  Check,
  X,
  AlertCircle,
} from 'lucide-react';
import { AssessmentHeader } from '../assessment/AssessmentHeader';
import { WireframeScreenProps } from './wireframeTypes';
import {
  CITIES,
  PROPERTIES,
  estimateExpenses,
  formatINR,
} from '../../data/relocationData';
import {
  computeRelocationFinancials,
  formatDisplayRate,
  parseUserOverrideInput,
} from '../../services/financialEngine';
import {
  CITY_DEPOSIT_LEGAL_CONTEXT,
  VERIFIED_REGULATORY_REFERENCES,
  normalizeCityKey,
} from '../../data/benchmarks';
import { ExpenseCategory, RelocationState, TransportMode } from '../../types';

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

const TRANSPORT_LABELS: Record<TransportMode, string> = {
  pub: 'Public transport',
  two: 'Two-wheeler',
  car: 'Personal car',
  cab: 'Cab or auto',
  combo: 'Metro + auto combo',
};

const FOOD_LABELS: Record<string, string> = {
  cook: 'Mostly home-cooked',
  mix: 'Mix of cooking & eating out',
  out: 'Frequently eating out',
};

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

interface CashflowBarProps {
  takeHome: number;
  commitments: number;
  living: number;
  savings: number;
  isProjected?: boolean;
}

const CashflowBar: React.FC<CashflowBarProps> = ({
  takeHome,
  commitments,
  living,
  savings,
  isProjected = false,
}) => {
  const safeBase = Math.max(takeHome, commitments + living, 1);
  const isDeficit = savings < 0;

  const commPct = takeHome > 0 ? Math.round((commitments / takeHome) * 100) : 0;
  const livPct = takeHome > 0 ? Math.round((living / takeHome) * 100) : 0;
  const savPct = takeHome > 0 ? Math.round((savings / takeHome) * 100) : 0;

  const commWidth = Math.max(0, (commitments / safeBase) * 100);
  const livWidth = Math.max(0, (living / safeBase) * 100);
  const savWidth = savings > 0 ? Math.max(0, (savings / safeBase) * 100) : 0;

  return (
    <div className="space-y-2.5">
      <div
        className={`w-full h-2.5 rounded-full overflow-hidden flex ${
          isProjected ? 'bg-[#DCEBC9]' : 'bg-[#EAEDE8]'
        }`}
        aria-label={`Cashflow split: Commitments ${commPct}%, Living ${livPct}%, Savings ${savPct}%`}
      >
        {commWidth > 0 && (
          <div
            style={{ width: `${commWidth}%` }}
            className="h-full bg-[#B9C2B4] transition-all duration-300"
          />
        )}
        {livWidth > 0 && (
          <div
            style={{ width: `${livWidth}%` }}
            className={`h-full transition-all duration-300 ${
              isDeficit
                ? 'bg-[#B42318]/75'
                : isProjected
                ? 'bg-[#CFD8C7]'
                : 'bg-[#D7DCD3]'
            }`}
          />
        )}
        {savWidth > 0 && (
          <div
            style={{ width: `${savWidth}%` }}
            className="h-full bg-[var(--ww-forest,#163300)] transition-all duration-300"
          />
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11.5px] text-[var(--ww-text-secondary,#626B60)] tabular-nums">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#B9C2B4]" aria-hidden="true" />
          Commitments {commPct}%
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className={`w-2 h-2 rounded-full ${
              isDeficit ? 'bg-[#B42318]/75' : 'bg-[#D7DCD3]'
            }`}
            aria-hidden="true"
          />
          Living {livPct}%
        </span>
        <span
          className={`inline-flex items-center gap-1.5 font-medium ${
            isDeficit ? 'text-[#B42318]' : 'text-[var(--ww-text-primary,#162117)]'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              isDeficit ? 'bg-[#B42318]' : 'bg-[var(--ww-forest,#163300)]'
            }`}
            aria-hidden="true"
          />
          {isDeficit ? `Shortfall ${savPct}%` : `Savings ${savPct}%`}
        </span>
      </div>
    </div>
  );
};

type UpfrontEditKey =
  | 'depositMonthsOverride'
  | 'utilityDepositOverride'
  | 'brokerageOverride'
  | 'moversOverride'
  | 'travelTransitOverride'
  | 'setupOverride';

export const Screen09FinancialAnalysis: React.FC<WireframeScreenProps> = ({
  state,
  onUpdateState,
  onNavigate,
  chosenNeighbourhood,
}) => {
  const currentCityData = CITIES[state.city] || CITIES.blr;
  const activeWp = useMemo(
    () =>
      state.wp || {
        name: currentCityData.hubs[0][0],
        lat: currentCityData.hubs[0][1],
        lng: currentCityData.hubs[0][2],
      },
    [state.wp, currentCityData.hubs]
  );

  const areaShortName = chosenNeighbourhood.a[0].split('·')[0].trim();
  const housingLabel =
    SHORT_HOUSING[state.prop] || PROPERTIES[state.prop]?.[0] || 'Housing';
  const currentCityLabel = state.from?.trim() || 'Current city';

  const [isExpenseOpen, setIsExpenseOpen] = useState(false);
  const [isUpfrontOpen, setIsUpfrontOpen] = useState(false);
  const [isIncomeOpen, setIsIncomeOpen] = useState(false);
  const [isCommuteDetailsOpen, setIsCommuteDetailsOpen] = useState(false);
  const [isLivingMethodOpen, setIsLivingMethodOpen] = useState(false);
  const depositLegalContext =
    CITY_DEPOSIT_LEGAL_CONTEXT[normalizeCityKey(state.city)];

  const [editingCat, setEditingCat] = useState<ExpenseCategory | null>(null);
  const [draftAmount, setDraftAmount] = useState<string>('');
  const [expenseEditError, setExpenseEditError] = useState<string | null>(null);

  const [editingUpfront, setEditingUpfront] = useState<UpfrontEditKey | null>(null);
  const [draftUpfront, setDraftUpfront] = useState<string>('');
  const [upfrontEditError, setUpfrontEditError] = useState<string | null>(null);

  // Baseline unmodified estimate (for showing original values alongside user overrides)
  const baselineEst = useMemo(
    () => estimateExpenses(state.city, chosenNeighbourhood.a, activeWp, false, state),
    [state, chosenNeighbourhood.a, activeWp]
  );

  // Centralised engine (forceBaseline: true so Step 07 always reflects Step 07 overrides, not Step 08 What-if)
  const financials = useMemo(
    () =>
      computeRelocationFinancials(state, chosenNeighbourhood, {
        forceBaseline: true,
        fallbackOrigin: currentCityLabel,
      }),
    [state, chosenNeighbourhood, currentCityLabel]
  );

  const activeExpenseBreakdown = financials.baseline.expenseBreakdown;
  const moving = financials.baseline.movingCosts;
  const core = financials.baseline.core;

  // Financial figures (zero hardcoded fallbacks; preserve true negative signs and full precision rates)
  const commitments = core.commitments;
  const currentTakeHome = core.currentTakeHome;
  const currentLiving = core.currentLiving;
  const currentSavings = core.currentSavings;
  const currentSavingsRate = core.currentSavingsRate;

  const destTakeHome = core.projectedTakeHome;
  const destLiving = core.projectedLiving;
  const destSavings = core.projectedSavings;
  const destSavingsRate = core.projectedSavingsRate;

  const salaryInfo = financials.salary;
  const salaryBreakdown = salaryInfo.estimateBreakdown;
  const grossMonthly = salaryBreakdown ? salaryBreakdown.monthlyGrossFixed : 0;

  const additionalMonthlySavings = core.additionalMonthlySavings;
  const annualSavingsDelta = core.annualSavingsDiff;
  const livingDelta = destLiving - currentLiving;
  const savingsRateDeltaPts = core.savingsRateChangePts;

  const recoveryMonths = core.economicRecoveryMonths;

  const activeOverrides = state.ov || {};
  const overrideKeys = (Object.keys(activeOverrides) as ExpenseCategory[]).filter(
    (k) => activeOverrides[k] !== undefined && activeOverrides[k] !== null
  );
  const hasExpenseOverrides = overrideKeys.length > 0;

  const hasUpfrontOverrides =
    state.depositMonthsOverride !== undefined ||
    state.utilityDepositOverride !== undefined ||
    state.brokerageOverride !== undefined ||
    state.moversOverride !== undefined ||
    state.travelTransitOverride !== undefined ||
    state.setupOverride !== undefined;

  const commuteMin = financials.commute.effectiveMin;
  const commuteEstimate = financials.baseline.commuteEstimate;
  const accommodationCategory = PROPERTIES[state.prop]?.[1];
  const appliesAcModifier =
    accommodationCategory !== 'pg' && currentCityData.acMonthlyModifier > 0;

  const transNote = (() => {
    const modeLabel = TRANSPORT_LABELS[state.tr] || 'Commute';
    if (commuteEstimate.isManualOverride) {
      return `${modeLabel} · User-provided monthly budget (does not auto-scale with attendance)${
        commuteEstimate.isFullyRemote
          ? ' · Fully remote'
          : ` · ~${commuteMin} min est. peak`
      }`;
    }
    if (commuteEstimate.isLegacyEstimate) {
      return `${modeLabel} · Legacy saved estimate (~${commuteMin} min est. peak)`;
    }
    if (commuteEstimate.isFullyRemote) {
      return `${modeLabel} · Not applicable (fully remote, ₹0 variable office commute${
        commuteEstimate.fixedMonthlyCost > 0
          ? `, ${formatINR(commuteEstimate.fixedMonthlyCost)} fixed`
          : ''
      })`;
    }
    return `${modeLabel} · ${commuteEstimate.monthlyCommuteTrips.toFixed(1)} trips (${commuteEstimate.monthlyCommuteDistanceKm} km/mo) · ~${commuteMin} min est. peak`;
  })();

  // All 8 existing expense categories preserved with accurate labels (B6)
  const meta = financials.expenseItemMeta;
  const expenseRows: {
    key: ExpenseCategory;
    label: string;
    note: string;
    amount: number;
    baselineAmount: number;
    includedInRent?: boolean;
  }[] = [
    {
      key: 'rent',
      label: 'Monthly rent',
      note:
        accommodationCategory === 'share'
          ? `Your individual share · ${PROPERTIES[state.prop]?.[0] || housingLabel} in ${areaShortName} (excludes maintenance)`
          : `${PROPERTIES[state.prop]?.[0] || housingLabel} in ${areaShortName} (excludes society maintenance)`,
      amount: activeExpenseBreakdown.rent,
      baselineAmount: baselineEst.e.rent,
    },
    {
      key: 'food',
      label: 'Food and groceries',
      note: meta.food.includedInRent
        ? meta.food.note
        : FOOD_LABELS[state.food] || 'Selected food habit',
      amount: activeExpenseBreakdown.food,
      baselineAmount: baselineEst.e.food,
      includedInRent: meta.food.includedInRent,
    },
    {
      key: 'trans',
      label: 'Daily commute and transportation',
      note: transNote,
      amount: activeExpenseBreakdown.trans,
      baselineAmount: baselineEst.e.trans,
    },
    {
      key: 'util',
      label: 'Electricity, water and other utilities',
      note: meta.util.includedInRent
        ? meta.util.note
        : appliesAcModifier
        ? `Includes ${currentCityData.name} seasonal AC modifier (${formatINR(currentCityData.acMonthlyModifier)}/mo)`
        : accommodationCategory === 'pg'
        ? 'Base PG utility allowance (seasonal AC adjustment not applied)'
        : 'Base household electricity and water estimate',
      amount: activeExpenseBreakdown.util,
      baselineAmount: baselineEst.e.util,
      includedInRent: meta.util.includedInRent,
    },
    {
      key: 'net',
      label: 'Broadband and mobile',
      note: meta.net.includedInRent
        ? meta.net.note
        : 'Home fiber connection & mobile plan (planning estimate)',
      amount: activeExpenseBreakdown.net,
      baselineAmount: baselineEst.e.net,
      includedInRent: meta.net.includedInRent,
    },
    {
      key: 'pers',
      label: 'Personal care & grooming',
      note: 'Personal care & grooming (domestic help excluded by default)',
      amount: activeExpenseBreakdown.pers,
      baselineAmount: baselineEst.e.pers,
    },
    {
      key: 'ent',
      label: 'Entertainment and dining out',
      note: 'Weekend social, fitness & leisure (planning estimate)',
      amount: activeExpenseBreakdown.ent,
      baselineAmount: baselineEst.e.ent,
    },
    {
      key: 'oth',
      label: 'Other recurring expenses',
      note: 'Household consumables & contingency (excludes society maintenance)',
      amount: activeExpenseBreakdown.oth,
      baselineAmount: baselineEst.e.oth,
    },
  ];

  const overrideSummaryText = overrideKeys
    .slice(0, 3)
    .map((k) => {
      const row = expenseRows.find((r) => r.key === k);
      const shortName = row?.label.split(' ')[0] || k;
      return `${shortName}: ${formatINR(activeOverrides[k] ?? 0)}`;
    })
    .join(' · ');

  // Upfront ledger rows (individual items reconciling strictly to moving.totalDay1CashRequired)
  const upfrontRows: {
    key: UpfrontEditKey;
    label: string;
    note: string;
    kind: 'refundable' | 'non_refundable';
    displayValue: string;
    editValue: number;
    step: number;
    isOverridden: boolean;
    unitLabel?: string;
  }[] = [
    {
      key: 'depositMonthsOverride',
      label: `Refundable security deposit (${moving.depositMonths} mo)`,
      note: depositLegalContext.shortNote,
      kind: 'refundable',
      displayValue: formatINR(moving.securityDeposit),
      editValue: moving.depositMonths,
      step: 1,
      unitLabel: 'months',
      isOverridden: state.depositMonthsOverride !== undefined,
    },
    {
      key: 'utilityDepositOverride',
      label: 'Refundable utility & society deposit',
      note: 'Electricity meter, gas & caution bond',
      kind: 'refundable',
      displayValue: formatINR(moving.refundableUtilityDeposit),
      editValue: moving.refundableUtilityDeposit,
      step: 500,
      isOverridden: state.utilityDepositOverride !== undefined,
    },
    {
      key: 'brokerageOverride',
      label: `Brokerage (${moving.brokerageMonths} mo)`,
      note: moving.brokerageMonths === 0 ? 'Direct owner (no brokerage)' : 'One-time agent commission',
      kind: 'non_refundable',
      displayValue: formatINR(moving.brokerageFee),
      editValue: moving.brokerageMonths,
      step: 0.5,
      unitLabel: 'months',
      isOverridden: state.brokerageOverride !== undefined,
    },
    {
      key: 'moversOverride',
      label: 'Moving expenses (packers & movers)',
      note: moving.assumptions.movingDistanceTier,
      kind: 'non_refundable',
      displayValue: formatINR(moving.moversPackers),
      editValue: moving.moversPackers,
      step: 1000,
      isOverridden: state.moversOverride !== undefined,
    },
    {
      key: 'travelTransitOverride',
      label: 'Relocation travel',
      note: 'Flights, train tickets & local arrival transit',
      kind: 'non_refundable',
      displayValue: formatINR(moving.travelAndTransit),
      editValue: moving.travelAndTransit,
      step: 500,
      isOverridden: state.travelTransitOverride !== undefined,
    },
    {
      key: 'setupOverride',
      label: 'Apartment setup reserve',
      note: moving.assumptions.setupRule,
      kind: 'non_refundable',
      displayValue: formatINR(moving.initialSetupReserve),
      editValue: moving.initialSetupReserve,
      step: 1000,
      isOverridden: state.setupOverride !== undefined,
    },
  ];

  const handleStartExpenseEdit = (cat: ExpenseCategory, currentVal: number) => {
    setEditingCat(cat);
    setDraftAmount(String(Math.round(currentVal)));
    setExpenseEditError(null);
  };

  const handleCommitExpenseEdit = (cat: ExpenseCategory) => {
    const res = parseUserOverrideInput(draftAmount, {
      label: 'Monthly amount',
      min: 0,
      allowDecimal: false,
    });
    if (!res.valid || res.value === undefined) {
      setExpenseEditError(res.error || 'Enter 0 or a positive amount.');
      return;
    }
    onUpdateState({
      ov: {
        ...(state.ov || {}),
        [cat]: res.value,
      },
    });
    setEditingCat(null);
    setExpenseEditError(null);
  };

  const handleResetSingleExpense = (cat: ExpenseCategory) => {
    const nextOv = { ...(state.ov || {}) };
    delete nextOv[cat];
    onUpdateState({ ov: nextOv });
    if (editingCat === cat) {
      setEditingCat(null);
      setExpenseEditError(null);
    }
  };

  const handleResetAllExpenses = () => {
    onUpdateState({ ov: {} });
    setEditingCat(null);
    setExpenseEditError(null);
  };

  const handleStartUpfrontEdit = (key: UpfrontEditKey, currentVal: number) => {
    setEditingUpfront(key);
    setDraftUpfront(String(currentVal));
    setUpfrontEditError(null);
  };

  const handleCommitUpfrontEdit = (key: UpfrontEditKey) => {
    const isMonthField = key === 'depositMonthsOverride' || key === 'brokerageOverride';
    const maxVal =
      key === 'depositMonthsOverride'
        ? 24
        : key === 'brokerageOverride'
        ? 12
        : undefined;
    const res = parseUserOverrideInput(draftUpfront, {
      label: isMonthField ? 'Months' : 'Amount',
      min: 0,
      max: maxVal,
      allowDecimal: isMonthField,
    });
    if (!res.valid || res.value === undefined) {
      setUpfrontEditError(res.error || 'Enter 0 or a positive value.');
      return;
    }
    onUpdateState({
      [key]: res.value,
    } as Partial<RelocationState>);
    setEditingUpfront(null);
    setUpfrontEditError(null);
  };

  const handleResetSingleUpfront = (key: UpfrontEditKey) => {
    onUpdateState({ [key]: undefined } as Partial<RelocationState>);
    if (editingUpfront === key) {
      setEditingUpfront(null);
      setUpfrontEditError(null);
    }
  };

  const handleResetAllUpfront = () => {
    onUpdateState({
      depositMonthsOverride: undefined,
      utilityDepositOverride: undefined,
      brokerageOverride: undefined,
      moversOverride: undefined,
      travelTransitOverride: undefined,
      setupOverride: undefined,
    });
    setEditingUpfront(null);
  };

  // Back navigation strictly honors Path A (Discovery = 7) vs Path B (Comparison = 8)
  const backScreen = state.lastDiscoveryStep === 8 ? 8 : 7;
  const backLabel =
    backScreen === 8 ? 'Back to comparison' : 'Back to discovery';

  const handleContinue = () => {
    onNavigate(10);
  };

  const outcomeTone =
    additionalMonthlySavings > 0
      ? 'positive'
      : additionalMonthlySavings < 0
      ? 'negative'
      : 'neutral';

  const outcomeSentence = (() => {
    const livingPhrase =
      livingDelta > 0
        ? `${formatINR(livingDelta)} higher monthly living expenses in ${areaShortName}`
        : livingDelta < 0
        ? `${formatINR(Math.abs(livingDelta))} lower monthly living expenses in ${areaShortName}`
        : `the same monthly living expenses in ${areaShortName}`;
    const offerPhrase =
      state.annualLpa && state.annualLpa > 0
        ? `your ₹${state.annualLpa} LPA offer`
        : 'your projected take-home income';

    if (outcomeTone === 'positive') {
      return `Even with ${livingPhrase}, ${offerPhrase} changes your projected savings from ${formatINR(currentSavings)} to ${formatINR(destSavings)} per month.`;
    }
    if (outcomeTone === 'negative') {
      return `With ${livingPhrase}, ${offerPhrase} reduces your projected monthly savings from ${formatINR(currentSavings)} to ${formatSignedINR(destSavings)} per month.`;
    }
    return `Under current assumptions, ${offerPhrase} keeps projected monthly savings roughly unchanged at ${formatINR(destSavings)} per month.`;
  })();

  return (
    <div className="ww-scope w-full min-h-screen bg-[var(--ww-bg,#FFFFFF)] text-[var(--ww-text-primary,#162117)] flex flex-col overflow-x-clip">
      <AssessmentHeader
        currentStep={7}
        totalSteps={9}
        stepLabel="Financial analysis"
        onLogoClick={() => onNavigate(1)}
        onSavedPlansClick={() => onNavigate(12)}
      />

      {/* Subtle notice when an upstream edit cleared a previously applied What-if scenario */}
      {state.scenarioInvalidatedNotice && (
        <div
          role="status"
          aria-live="polite"
          className="w-full bg-[#F4F5F0] border-b border-[#EAEDE8]"
        >
          <div className="max-w-[1060px] mx-auto px-5 sm:px-8 lg:px-10 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px] text-[#162117]">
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

      {/* Custom Expense Override Banner (07.03) */}
      {hasExpenseOverrides && (
        <div
          role="status"
          aria-live="polite"
          className="w-full bg-[#FEF6DF] border-b border-[#F2DDA4]"
        >
          <div className="max-w-[1060px] mx-auto px-5 sm:px-8 lg:px-10 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px] text-[#7A4F01]">
            <span className="min-w-0 truncate">
              <strong className="font-semibold">Custom expense estimates active</strong>
              {overrideSummaryText ? ` (${overrideSummaryText})` : ''} — your financial projections have been recalculated.
            </span>
            <button
              type="button"
              onClick={handleResetAllExpenses}
              className="font-semibold underline underline-offset-2 hover:text-[#162117] whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7A4F01]/40 rounded"
            >
              Reset to estimates
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1060px] mx-auto px-5 sm:px-8 lg:px-10 py-8 sm:py-10 space-y-8">
        {/* Page Introduction */}
        <header className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="max-w-[580px]">
            <h1 className="text-[30px] sm:text-[36px] font-bold tracking-[-0.03em] leading-[1.12] text-[var(--ww-forest,#163300)]">
              How will moving affect your finances?
            </h1>
            <p className="mt-2.5 text-[15px] leading-[1.55] text-[var(--ww-text-secondary,#626B60)]">
              Understand what you could earn, spend and save in {currentCityData.name} compared to your current situation.
            </p>
          </div>

          <p className="text-[12.5px] text-[var(--ww-text-secondary,#626B60)] shrink-0 md:text-right">
            {currentCityData.name} ({areaShortName} · {housingLabel}) vs. {currentCityLabel} · All values are estimates
          </p>
        </header>

        {/* Primary Financial Outcome Panel (07.01) */}
        <section
          aria-label="Estimated additional monthly savings"
          className={`rounded-[16px] border px-6 sm:px-8 py-6 sm:py-7 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center ${
            outcomeTone === 'negative'
              ? 'bg-[#FEF3F2]/70 border-[#FECDCA]'
              : 'bg-[var(--ww-surface-secondary,#F4F5F0)] border-[var(--ww-border,#EAEDE8)]'
          }`}
        >
          <div className="lg:col-span-7 space-y-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ww-text-secondary,#626B60)]">
              Estimated additional monthly savings
            </span>
            <div className="flex items-baseline gap-2.5 flex-wrap">
              <span
                className={`text-[38px] sm:text-[46px] font-bold tracking-[-0.03em] leading-none tabular-nums ${
                  outcomeTone === 'negative'
                    ? 'text-[#B42318]'
                    : 'text-[var(--ww-text-primary,#162117)]'
                }`}
              >
                {formatSignedINR(additionalMonthlySavings)}
              </span>
              <span className="text-[14.5px] text-[var(--ww-text-secondary,#626B60)]">
                per month
              </span>
            </div>
            <p className="text-[13.5px] leading-[1.5] text-[var(--ww-text-secondary,#626B60)] max-w-[520px]">
              {outcomeSentence}
            </p>
          </div>

          <div className="lg:col-span-5 lg:border-l lg:border-[#D5DBD2] lg:pl-8 pt-4 border-t border-[#D5DBD2] lg:border-t-0 lg:pt-0 grid grid-cols-2 gap-5">
            <div>
              <span className="block text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                Annual savings difference
              </span>
              <span
                className={`mt-1 block text-[20px] sm:text-[22px] font-bold tracking-[-0.02em] tabular-nums whitespace-nowrap ${
                  annualSavingsDelta < 0
                    ? 'text-[#B42318]'
                    : 'text-[var(--ww-text-primary,#162117)]'
                }`}
              >
                {formatSignedINR(annualSavingsDelta)}
              </span>
              <span className="block text-[11.5px] text-[var(--ww-text-secondary,#626B60)] mt-0.5">
                over 12 months (est.)
              </span>
            </div>

            <div>
              <span className="block text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                Change in savings rate
              </span>
              <span
                className={`mt-1 block text-[20px] sm:text-[22px] font-bold tracking-[-0.02em] tabular-nums whitespace-nowrap ${
                  savingsRateDeltaPts !== null && savingsRateDeltaPts < 0
                    ? 'text-[#B42318]'
                    : 'text-[var(--ww-text-primary,#162117)]'
                }`}
              >
                {savingsRateDeltaPts !== null ? formatSignedPts(savingsRateDeltaPts) : 'Unavailable'}
              </span>
              <span className="block text-[11.5px] text-[var(--ww-text-secondary,#626B60)] mt-0.5 tabular-nums">
                {currentSavingsRate !== null && destSavingsRate !== null
                  ? `${formatDisplayRate(currentSavingsRate)} to ${formatDisplayRate(destSavingsRate)} of take-home`
                  : 'Requires take-home income'}
              </span>
            </div>
          </div>
        </section>

        {/* Current vs. Projected Monthly Finances */}
        <section aria-labelledby="monthly-comparison-heading" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
            <h2
              id="monthly-comparison-heading"
              className="text-[18px] font-semibold text-[var(--ww-forest,#163300)]"
            >
              Current vs. projected monthly finances
            </h2>
            <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)]">
              Proportional share of monthly take-home salary
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Current City Panel */}
            <div className="rounded-[16px] border border-[var(--ww-border,#EAEDE8)] bg-white p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="block text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                    Current city
                  </span>
                  <h3 className="text-[20px] font-semibold text-[var(--ww-forest,#163300)] mt-0.5">
                    {currentCityLabel}
                  </h3>
                </div>
                <div className="text-right">
                  <span className="block text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                    Monthly take-home
                  </span>
                  <span className="text-[20px] font-bold text-[var(--ww-text-primary,#162117)] tabular-nums mt-0.5 block">
                    {formatINR(currentTakeHome)}
                  </span>
                </div>
              </div>

              <CashflowBar
                takeHome={currentTakeHome}
                commitments={commitments}
                living={currentLiving}
                savings={currentSavings}
              />

              <dl className="divide-y divide-[var(--ww-border,#EAEDE8)] text-[13.5px] pt-1">
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-[var(--ww-text-secondary,#626B60)]">
                    Monthly financial commitments
                  </dt>
                  <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums">
                    {formatINR(commitments)}
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-[var(--ww-text-secondary,#626B60)]">
                    Monthly living expenses
                  </dt>
                  <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums">
                    {formatINR(currentLiving)}
                  </dd>
                </div>
                <div className="pt-3 flex items-center justify-between gap-3">
                  <dt className="font-semibold text-[var(--ww-text-primary,#162117)]">
                    Monthly savings
                  </dt>
                  <dd
                    className={`font-bold tabular-nums ${
                      currentSavings < 0
                        ? 'text-[#B42318]'
                        : 'text-[var(--ww-text-primary,#162117)]'
                    }`}
                  >
                    {formatSignedINR(currentSavings)}
                    {currentSavingsRate !== null ? ` (${formatDisplayRate(currentSavingsRate)})` : ''}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Projected Destination Panel */}
            <div className="rounded-[16px] border border-[var(--ww-forest,#163300)]/65 bg-[var(--ww-lime-soft,#ECF9E0)] p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="block text-[12px] text-[var(--ww-forest,#163300)]/80">
                    Projected · {areaShortName}
                  </span>
                  <h3 className="text-[20px] font-semibold text-[var(--ww-forest,#163300)] mt-0.5">
                    {currentCityData.name}
                  </h3>
                </div>
                <div className="text-right">
                  <span className="block text-[12px] text-[var(--ww-forest,#163300)]/80">
                    {salaryInfo.isUserProvided
                      ? 'Monthly take-home (user-provided)'
                      : salaryInfo.isLegacyEstimate
                      ? 'Est. monthly take-home (legacy)'
                      : `Est. monthly take-home (${salaryInfo.financialYear || 'FY 2026–27'})`}
                  </span>
                  <span className="text-[20px] font-bold text-[var(--ww-text-primary,#162117)] tabular-nums mt-0.5 block">
                    {formatINR(destTakeHome)}
                  </span>
                </div>
              </div>

              <CashflowBar
                takeHome={destTakeHome}
                commitments={commitments}
                living={destLiving}
                savings={destSavings}
                isProjected={true}
              />

              <dl className="divide-y divide-[var(--ww-forest,#163300)]/12 text-[13.5px] pt-1">
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-[var(--ww-text-primary,#162117)]/80">
                    Monthly financial commitments
                  </dt>
                  <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums">
                    {formatINR(commitments)}
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-[var(--ww-text-primary,#162117)]/80">
                    Est. monthly living expenses
                    {hasExpenseOverrides && (
                      <span className="ml-1.5 text-[11px] font-semibold text-[#7A4F01]">
                        (Edited)
                      </span>
                    )}
                  </dt>
                  <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums">
                    {formatINR(destLiving)}
                  </dd>
                </div>
                <div className="pt-3 flex items-center justify-between gap-3">
                  <dt className="font-semibold text-[var(--ww-forest,#163300)]">
                    Projected monthly savings
                  </dt>
                  <dd
                    className={`font-bold tabular-nums ${
                      destSavings < 0
                        ? 'text-[#B42318]'
                        : 'text-[var(--ww-forest,#163300)]'
                    }`}
                  >
                    {formatSignedINR(destSavings)}
                    {destSavingsRate !== null ? ` (${formatDisplayRate(destSavingsRate)})` : ''}
                  </dd>
                </div>
              </dl>

              {/* Expandable Income & Tax Breakdown (FY 2026-27 CTC estimates only) */}
              {salaryBreakdown && (
                <div className="pt-2 border-t border-[var(--ww-forest,#163300)]/12">
                  <button
                    type="button"
                    onClick={() => setIsIncomeOpen((v) => !v)}
                    aria-expanded={isIncomeOpen}
                    className="w-full flex items-center justify-between gap-2 text-[12px] font-medium text-[var(--ww-forest,#163300)]/85 hover:text-[var(--ww-forest,#163300)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40 rounded"
                  >
                    <span>View {salaryBreakdown.financialYear} salary &amp; deductions breakdown</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform duration-200 ${
                        isIncomeOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {isIncomeOpen && (
                    <dl className="mt-2.5 space-y-1.5 text-[12px] text-[var(--ww-text-primary,#162117)]/85">
                      <div className="flex justify-between gap-3">
                        <dt>Est. fixed gross monthly (excl. variable, EPF &amp; gratuity)</dt>
                        <dd className="tabular-nums font-medium">{formatINR(grossMonthly)}</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt>Est. income tax &amp; cess / month</dt>
                        <dd className="tabular-nums font-medium">−{formatINR(salaryBreakdown.monthlyIncomeTax)}</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt>Employee EPF / month</dt>
                        <dd className="tabular-nums font-medium">−{formatINR(salaryBreakdown.monthlyEmployeePf)}</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt>Professional tax / month</dt>
                        <dd className="tabular-nums font-medium">−{formatINR(salaryBreakdown.monthlyProfessionalTax)}</dd>
                      </div>
                      <div className="flex justify-between gap-3 font-semibold text-[var(--ww-forest,#163300)] pt-1 border-t border-[var(--ww-forest,#163300)]/10">
                        <dt>Est. fixed monthly take-home</dt>
                        <dd className="tabular-nums">{formatINR(destTakeHome)}</dd>
                      </div>
                    </dl>
                  )}
                </div>
              )}
              {!salaryBreakdown && (salaryInfo.isUserProvided || salaryInfo.isLegacyEstimate) && (
                <p className="pt-2 border-t border-[var(--ww-forest,#163300)]/12 text-[11.5px] text-[var(--ww-forest,#163300)]/75">
                  {salaryInfo.label} — no additional tax or EPF deductions applied.
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Expandable Monthly Expense Breakdown Ledger (07.02 — all 8 categories preserved) */}
        <section
          aria-labelledby="expense-breakdown-heading"
          className="rounded-[16px] border border-[var(--ww-border,#EAEDE8)] bg-white overflow-hidden"
        >
          <button
            type="button"
            onClick={() => setIsExpenseOpen((v) => !v)}
            aria-expanded={isExpenseOpen}
            aria-controls="monthly-expense-ledger"
            className="w-full px-6 py-5 flex items-center justify-between gap-4 text-left hover:bg-[var(--ww-surface-secondary,#F4F5F0)]/55 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ww-forest,#163300)]/40"
          >
            <div className="min-w-0">
              <h2
                id="expense-breakdown-heading"
                className="text-[16px] font-semibold text-[var(--ww-forest,#163300)]"
              >
                Monthly expense breakdown in {currentCityData.name}
              </h2>
              <p className="mt-1 text-[13px] text-[var(--ww-text-secondary,#626B60)] tabular-nums">
                {hasExpenseOverrides ? 'Custom total' : 'Estimated at'}{' '}
                <strong className="font-semibold text-[var(--ww-text-primary,#162117)]">
                  {formatINR(destLiving)} / month
                </strong>{' '}
                across {expenseRows.length} categories in {areaShortName} · Edit any figure to recalculate
              </p>
            </div>

            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ww-forest,#163300)] whitespace-nowrap shrink-0">
              <span>{isExpenseOpen ? 'Hide breakdown' : 'Edit breakdown'}</span>
              <ChevronDown
                className={`w-4 h-4 transition-transform duration-200 ${
                  isExpenseOpen ? 'rotate-180' : ''
                }`}
              />
            </span>
          </button>

          {isExpenseOpen && (
            <div
              id="monthly-expense-ledger"
              className="border-t border-[var(--ww-border,#EAEDE8)] px-6 py-3"
            >
              {hasExpenseOverrides && (
                <div className="py-2.5 flex items-center justify-between gap-3 border-b border-[var(--ww-border,#EAEDE8)] text-[12px]">
                  <span className="text-[#7A4F01] font-medium">
                    {overrideKeys.length} {overrideKeys.length === 1 ? 'category' : 'categories'} manually adjusted
                  </span>
                  <button
                    type="button"
                    onClick={handleResetAllExpenses}
                    className="inline-flex items-center gap-1.5 font-semibold text-[var(--ww-forest,#163300)] hover:underline cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset all to estimates</span>
                  </button>
                </div>
              )}

              <div className="divide-y divide-[var(--ww-border,#EAEDE8)]">
                {expenseRows.map((row) => {
                  const isOverridden =
                    activeOverrides[row.key] !== undefined && activeOverrides[row.key] !== null;
                  const isEditing = editingCat === row.key;

                  return (
                    <div
                      key={row.key}
                      className={`py-3.5 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 ${
                        isOverridden ? 'bg-[#FEF6DF]/35 -mx-3 px-3 rounded-lg' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)]">
                            {row.label}
                          </span>
                          {row.includedInRent && !isOverridden && (
                            <span className="px-2 py-0.5 rounded-full bg-[var(--ww-lime-soft,#ECF9E0)] text-[var(--ww-forest,#163300)] text-[10.5px] font-semibold">
                              Included in rent
                            </span>
                          )}
                          {isOverridden && (
                            <span className="px-2 py-0.5 rounded-full bg-[#FEF0C7] text-[#7A4F01] text-[10.5px] font-semibold">
                              Edited
                            </span>
                          )}
                        </div>
                        <p className="text-[12px] text-[var(--ww-text-secondary,#626B60)] mt-0.5">
                          {row.note}
                          {isOverridden && (
                            <span className="ml-1.5 tabular-nums">
                              · Original est.: {formatINR(row.baselineAmount)}
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                        {isEditing ? (
                          <div className="flex flex-col items-end gap-1">
                            <div className="flex items-center gap-1.5">
                              <div
                                className={`h-8 px-2.5 rounded-lg border bg-white flex items-center gap-1 ${
                                  expenseEditError
                                    ? 'border-[#B42318]'
                                    : 'border-[var(--ww-forest,#163300)]'
                                }`}
                              >
                                <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)]">₹</span>
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  min={0}
                                  step={100}
                                  value={draftAmount}
                                  onChange={(e) => {
                                    setDraftAmount(e.target.value);
                                    if (expenseEditError) setExpenseEditError(null);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleCommitExpenseEdit(row.key);
                                    if (e.key === 'Escape') {
                                      setEditingCat(null);
                                      setExpenseEditError(null);
                                    }
                                  }}
                                  autoFocus
                                  aria-invalid={Boolean(expenseEditError)}
                                  aria-label={`Edit monthly ${row.label}`}
                                  className="w-24 text-[13px] font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums focus:outline-none"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => handleCommitExpenseEdit(row.key)}
                                aria-label="Save adjustment"
                                className="h-8 w-8 rounded-lg bg-[var(--ww-forest,#163300)] text-white flex items-center justify-center cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" strokeWidth={2.4} />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCat(null);
                                  setExpenseEditError(null);
                                }}
                                aria-label="Cancel edit"
                                className="h-8 w-8 rounded-lg border border-[#D5DBD2] bg-white text-[var(--ww-text-secondary,#626B60)] flex items-center justify-center cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            {expenseEditError && (
                              <span role="alert" className="text-[11px] font-medium text-[#B42318]">
                                {expenseEditError}
                              </span>
                            )}
                          </div>
                        ) : (
                          <>
                            <span className="text-[14px] font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                              {formatINR(row.amount)}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleStartExpenseEdit(row.key, row.amount)}
                              aria-label={`Edit ${row.label}`}
                              className="h-8 px-2.5 rounded-lg border border-transparent hover:border-[#D5DBD2] hover:bg-[var(--ww-surface-secondary,#F4F5F0)] text-[12px] font-medium text-[var(--ww-text-secondary,#626B60)] hover:text-[var(--ww-text-primary,#162117)] inline-flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <Pencil className="w-3 h-3" />
                              <span className="hidden sm:inline">Edit</span>
                            </button>
                            {isOverridden && (
                              <button
                                type="button"
                                onClick={() => handleResetSingleExpense(row.key)}
                                aria-label={`Reset ${row.label} to estimate`}
                                title="Reset to estimate"
                                className="h-8 w-8 rounded-lg border border-transparent hover:border-[#D5DBD2] hover:bg-[var(--ww-surface-secondary,#F4F5F0)] text-[#7A4F01] flex items-center justify-center cursor-pointer transition-colors"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                      {row.key === 'trans' && (
                        <div className="sm:basis-full pt-1">
                          <button
                            type="button"
                            aria-expanded={isCommuteDetailsOpen}
                            onClick={() => setIsCommuteDetailsOpen((v) => !v)}
                            className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--ww-forest,#163300)] hover:underline cursor-pointer"
                          >
                            <span>How are commute costs estimated?</span>
                            <ChevronDown
                              className={`w-3.5 h-3.5 transition-transform duration-200 ${
                                isCommuteDetailsOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {isCommuteDetailsOpen && (
                            <div className="mt-2 rounded-lg border border-[var(--ww-border,#EAEDE8)] bg-[#FAFBF9] p-3 space-y-2 text-[11.5px] text-[var(--ww-text-secondary,#626B60)]">
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                <div>
                                  <span className="block text-[10.5px]">Attendance</span>
                                  <strong className="text-[var(--ww-text-primary,#162117)]">
                                    {financials.baseline.officeDaysLabel}
                                  </strong>
                                </div>
                                <div>
                                  <span className="block text-[10.5px]">Monthly trips / km</span>
                                  <strong className="text-[var(--ww-text-primary,#162117)] tabular-nums">
                                    {commuteEstimate.monthlyCommuteTrips.toFixed(1)} · {commuteEstimate.monthlyCommuteDistanceKm} km
                                  </strong>
                                </div>
                                <div>
                                  <span className="block text-[10.5px]">Fixed cost</span>
                                  <strong className="text-[var(--ww-text-primary,#162117)] tabular-nums">
                                    {formatINR(commuteEstimate.fixedMonthlyCost)}/mo
                                  </strong>
                                </div>
                                <div>
                                  <span className="block text-[10.5px]">Variable cost</span>
                                  <strong className="text-[var(--ww-text-primary,#162117)] tabular-nums">
                                    {formatINR(commuteEstimate.variableMonthlyCost)}/mo
                                  </strong>
                                </div>
                              </div>
                              <p className="leading-relaxed">
                                <strong className="text-[var(--ww-text-primary,#162117)] font-medium">Route method:</strong>{' '}
                                {commuteEstimate.routeSource} ({commuteEstimate.oneWayRoadKm} km one-way). {commuteEstimate.modeSpecificRoutingNote}
                              </p>
                              <p className="text-[11px] leading-relaxed">
                                Fare, fuel, mileage, maintenance, and parking defaults are configurable planning assumptions, not verified official live rates. Vehicle loan EMIs are excluded here.
                              </p>
                              {commuteEstimate.isManualOverride && (
                                <p className="text-[11px] font-medium text-[#7A4F01]">
                                  Manual transportation budget override is active ({formatINR(commuteEstimate.totalMonthlyCost)}/mo). Calculated baseline estimate is {formatINR(commuteEstimate.calculatedMonthlyTotal)}/mo.
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="mt-2 pt-3.5 pb-2 border-t border-[var(--ww-border-strong,#D5DBD2)] flex items-center justify-between gap-4 text-[14px]">
                <span className="font-semibold text-[var(--ww-forest,#163300)]">
                  Total estimated monthly living expenses
                </span>
                <span className="font-bold text-[var(--ww-text-primary,#162117)] tabular-nums">
                  {formatINR(destLiving)} / mo
                </span>
              </div>

              {/* Compact expandable "How are living expenses estimated?" */}
              <div className="mt-3 mb-2 rounded-[10px] border border-[var(--ww-border,#EAEDE8)] bg-[#FAFBF9] overflow-hidden">
                <button
                  type="button"
                  aria-expanded={isLivingMethodOpen}
                  onClick={() => setIsLivingMethodOpen((v) => !v)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left text-[12px] font-medium text-[var(--ww-forest,#163300)] hover:bg-[var(--ww-surface-secondary,#F4F5F0)] transition-colors cursor-pointer"
                >
                  <span>How are living expenses estimated?</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-[var(--ww-text-secondary,#626B60)] transition-transform duration-200 ${
                      isLivingMethodOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isLivingMethodOpen && (
                  <div className="px-3.5 pb-3 pt-1.5 border-t border-[var(--ww-border,#EAEDE8)] space-y-2 text-[11.5px] text-[var(--ww-text-secondary,#626B60)] leading-relaxed">
                    <p>
                      <strong className="text-[var(--ww-text-primary,#162117)] font-medium">Planning estimates vs. user inputs:</strong>{' '}
                      Unless marked <em>Edited</em>, amounts are configured planning estimates rather than live rental listings or official DISCOM tariff schedules.
                    </p>
                    <p>
                      <strong className="text-[var(--ww-text-primary,#162117)] font-medium">Deposits &amp; legal context:</strong>{' '}
                      {depositLegalContext.statutorySummary} Defaults are planning assumptions, not legally mandated minimums. {VERIFIED_REGULATORY_REFERENCES[0].title} is a central template only.
                    </p>
                    <p>
                      <strong className="text-[var(--ww-text-primary,#162117)] font-medium">Excluded optional costs:</strong>{' '}
                      Society maintenance and domestic help are excluded by default. Edit any row above to include them or set ₹0 where waived.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Upfront Relocation Costs Section (07.01 & 07.04) */}
        <section
          aria-labelledby="upfront-costs-heading"
          className="rounded-[16px] border border-[var(--ww-border,#EAEDE8)] bg-white overflow-hidden"
        >
          <div className="p-6">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-5 border-b border-[var(--ww-border,#EAEDE8)]">
              <div>
                <h2
                  id="upfront-costs-heading"
                  className="text-[18px] font-semibold text-[var(--ww-forest,#163300)]"
                >
                  Upfront relocation costs
                </h2>
                <p className="mt-1 text-[13px] text-[var(--ww-text-secondary,#626B60)]">
                  Separating cash temporarily locked in refundable deposits from actual one-time relocation expenses.
                </p>
              </div>
              <div className="sm:text-right shrink-0">
                <span className="block text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                  Total cash required before moving
                </span>
                <span className="text-[22px] font-bold text-[var(--ww-text-primary,#162117)] tabular-nums">
                  {formatINR(moving.totalDay1CashRequired)}
                </span>
              </div>
            </div>

            <div className="pt-5 grid grid-cols-1 md:grid-cols-3 gap-6">
              <div>
                <span className="block text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                  Temporarily locked capital (refundable)
                </span>
                <span className="mt-1.5 block text-[20px] font-bold text-[var(--ww-text-primary,#162117)] tabular-nums">
                  {formatINR(moving.totalRecoverableCapital)}
                </span>
                <p className="mt-1 text-[12px] leading-[1.45] text-[var(--ww-text-secondary,#626B60)]">
                  {moving.depositMonths}-month security deposit ({formatINR(moving.securityDeposit)}) + {formatINR(moving.refundableUtilityDeposit)} utility deposit, returned at lease end.
                </p>
              </div>

              <div>
                <span className="block text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                  Actual relocation expenses (non-refundable)
                </span>
                <span className="mt-1.5 block text-[20px] font-bold text-[var(--ww-text-primary,#162117)] tabular-nums">
                  {formatINR(moving.totalNonRecoverableCost)}
                </span>
                <p className="mt-1 text-[12px] leading-[1.45] text-[var(--ww-text-secondary,#626B60)]">
                  {formatINR(moving.brokerageFee)} brokerage + {formatINR(moving.moversPackers + moving.travelAndTransit + moving.initialSetupReserve)} moving, travel &amp; setup.
                </p>
              </div>

              <div>
                <span className="block text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                  Non-refundable cost recovery period
                </span>
                <span
                  className={`mt-1.5 block text-[20px] font-bold tabular-nums ${
                    recoveryMonths === null
                      ? 'text-[#B42318]'
                      : 'text-[var(--ww-text-primary,#162117)]'
                  }`}
                >
                  {recoveryMonths !== null ? `~${recoveryMonths} months` : 'Not recoverable'}
                </span>
                <p className="mt-1 text-[12px] leading-[1.45] text-[var(--ww-text-secondary,#626B60)]">
                  {recoveryMonths !== null
                    ? `Time to recover ${formatINR(moving.totalNonRecoverableCost)} from ${formatINR(additionalMonthlySavings)}/mo additional savings.`
                    : 'Additional monthly savings are zero or negative under current assumptions, so relocation costs cannot be recovered through extra savings.'}
                </p>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-[var(--ww-border,#EAEDE8)] flex items-center justify-between gap-3">
              <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                Refundable deposits are temporarily tied-up liquidity, not permanent financial losses.
              </span>
              <button
                type="button"
                onClick={() => setIsUpfrontOpen((v) => !v)}
                aria-expanded={isUpfrontOpen}
                aria-controls="upfront-breakdown-panel"
                className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ww-forest,#163300)] whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40 rounded"
              >
                <span>{isUpfrontOpen ? 'Hide breakdown' : 'View upfront breakdown'}</span>
                <ChevronDown
                  className={`w-4 h-4 transition-transform duration-200 ${
                    isUpfrontOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Expandable Upfront Cost Breakdown (07.04) */}
          {isUpfrontOpen && (
            <div
              id="upfront-breakdown-panel"
              className="border-t border-[var(--ww-forest,#163300)]/20 bg-[var(--ww-lime-soft,#ECF9E0)]/55 px-6 py-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <span className="text-[13px] font-semibold text-[var(--ww-forest,#163300)]">
                  Upfront relocation cost breakdown
                </span>
                <div className="flex items-center gap-3">
                  {hasUpfrontOverrides && (
                    <button
                      type="button"
                      onClick={handleResetAllUpfront}
                      className="text-[12px] font-semibold text-[#7A4F01] hover:underline cursor-pointer"
                    >
                      Reset upfront assumptions
                    </button>
                  )}
                  <span className="text-[13.5px] font-bold text-[var(--ww-forest,#163300)] tabular-nums">
                    {formatINR(moving.totalDay1CashRequired)} total
                  </span>
                </div>
              </div>

              <div className="divide-y divide-[var(--ww-forest,#163300)]/12 rounded-[12px] bg-white border border-[#C7DFB2] px-4">
                {upfrontRows.map((item) => {
                  const isEditing = editingUpfront === item.key;
                  return (
                    <div
                      key={item.key}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[13px] font-medium text-[var(--ww-text-primary,#162117)]">
                            {item.label}
                          </span>
                          <span className="text-[10.5px] font-medium text-[var(--ww-text-secondary,#626B60)]">
                            {item.kind === 'refundable' ? 'Refundable' : 'Non-refundable'}
                          </span>
                          {item.isOverridden && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#FEF0C7] text-[#7A4F01] text-[10px] font-semibold">
                              Edited
                            </span>
                          )}
                        </div>
                        <p className="text-[11.5px] text-[var(--ww-text-secondary,#626B60)] mt-0.5">
                          {item.note}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                        {isEditing ? (
                          <div className="flex flex-col items-end gap-1">
                            <div className="flex items-center gap-1.5">
                              <div
                                className={`h-8 px-2.5 rounded-lg border bg-white flex items-center gap-1 ${
                                  upfrontEditError
                                    ? 'border-[#B42318]'
                                    : 'border-[var(--ww-forest,#163300)]'
                                }`}
                              >
                                {!item.unitLabel && (
                                  <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)]">₹</span>
                                )}
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  min={0}
                                  step={item.step}
                                  value={draftUpfront}
                                  onChange={(e) => {
                                    setDraftUpfront(e.target.value);
                                    if (upfrontEditError) setUpfrontEditError(null);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleCommitUpfrontEdit(item.key);
                                    if (e.key === 'Escape') {
                                      setEditingUpfront(null);
                                      setUpfrontEditError(null);
                                    }
                                  }}
                                  autoFocus
                                  aria-invalid={Boolean(upfrontEditError)}
                                  aria-label={`Edit ${item.label}`}
                                  className="w-20 text-[13px] font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums focus:outline-none"
                                />
                                {item.unitLabel && (
                                  <span className="text-[11px] text-[var(--ww-text-secondary,#626B60)]">
                                    {item.unitLabel}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => handleCommitUpfrontEdit(item.key)}
                                aria-label="Save adjustment"
                                className="h-8 w-8 rounded-lg bg-[var(--ww-forest,#163300)] text-white flex items-center justify-center cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" strokeWidth={2.4} />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingUpfront(null);
                                  setUpfrontEditError(null);
                                }}
                                aria-label="Cancel edit"
                                className="h-8 w-8 rounded-lg border border-[#D5DBD2] bg-white text-[var(--ww-text-secondary,#626B60)] flex items-center justify-center cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            {upfrontEditError && (
                              <span role="alert" className="text-[11px] font-medium text-[#B42318]">
                                {upfrontEditError}
                              </span>
                            )}
                          </div>
                        ) : (
                          <>
                            <span className="text-[13.5px] font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                              {item.displayValue}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleStartUpfrontEdit(item.key, item.editValue)}
                              aria-label={`Edit ${item.label}`}
                              className="h-7 px-2 rounded-md text-[11.5px] font-medium text-[var(--ww-text-secondary,#626B60)] hover:text-[var(--ww-text-primary,#162117)] hover:bg-[var(--ww-surface-secondary,#F4F5F0)] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            {item.isOverridden && (
                              <button
                                type="button"
                                onClick={() => handleResetSingleUpfront(item.key)}
                                aria-label={`Reset ${item.label}`}
                                className="h-7 w-7 rounded-md text-[#7A4F01] hover:bg-[var(--ww-surface-secondary,#F4F5F0)] flex items-center justify-center cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}

                <div className="py-3 flex items-center justify-between gap-4 text-[13.5px]">
                  <span className="font-semibold text-[var(--ww-forest,#163300)]">
                    Total upfront cash requirement
                  </span>
                  <span className="font-bold text-[var(--ww-forest,#163300)] tabular-nums">
                    {formatINR(moving.totalDay1CashRequired)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Restrained warning if negative destination savings */}
        {destSavings < 0 && (
          <div
            role="alert"
            className="rounded-[12px] bg-[#FEF3F2] border border-[#FECDCA] p-4 flex items-start gap-2.5 text-[13px] leading-[1.5] text-[#B42318]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.85} />
            <span>
              Under current assumptions, estimated living expenses and commitments in {areaShortName} exceed your monthly take-home income by{' '}
              <strong className="tabular-nums">{formatINR(Math.abs(destSavings))}</strong>. Consider adjusting expense categories above, exploring a lower-rent neighbourhood, or testing flat-sharing and hybrid options in What-if Scenarios.
            </span>
          </div>
        )}
      </main>

      {/* Properly Anchored Footer Navigation (never overlaps content) */}
      <footer className="mt-auto w-full bg-white border-t border-[var(--ww-border,#EAEDE8)]">
        <div className="max-w-[1060px] mx-auto px-5 sm:px-8 lg:px-10 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onNavigate(backScreen)}
            className="h-[44px] px-5 rounded-full border border-[#D5DBD2] hover:border-[#9CA698] bg-white hover:bg-[var(--ww-surface-secondary,#F4F5F0)] text-[14px] font-medium text-[var(--ww-text-primary,#162117)] inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.85} />
            <span>{backLabel}</span>
          </button>

          <button
            type="button"
            onClick={handleContinue}
            className="h-[44px] px-7 rounded-full inline-flex items-center justify-center gap-2 text-[14px] font-semibold whitespace-nowrap bg-[var(--ww-forest,#163300)] hover:bg-[#1E4400] text-white transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)] focus-visible:ring-offset-2"
          >
            <span>Continue to What-if Scenarios</span>
            <ArrowRight className="w-4 h-4" strokeWidth={2} />
          </button>
        </div>
      </footer>
    </div>
  );
};
