import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Home,
  TrainFront,
  Utensils,
  Check,
  AlertCircle,
  ChevronDown,
  RotateCcw,
} from 'lucide-react';
import { AssessmentHeader } from '../assessment/AssessmentHeader';
import { WireframeScreenProps } from './wireframeTypes';
import {
  CITIES,
  PROPERTIES,
  calculateRent,
  estimateExpenses,
  formatINR,
  getTarget,
  haversineDistance,
} from '../../data/relocationData';
import { resolveAuthoritativeSalary } from '../../services/salaryCalculator';
import {
  COMMUTE_MODEL_VERSION,
  DEFAULT_COMMUTE_ASSUMPTIONS,
  calculateCommuteCosts,
  formatOfficeAttendanceLabel,
  normalizeCommuteAssumptions,
} from '../../services/commuteCalculator';
import {
  BENCHMARK_VERSION,
  CITY_DEPOSIT_LEGAL_CONTEXT,
  DATA_CREDIBILITY_LIMITATIONS,
  VERIFIED_REGULATORY_REFERENCES,
  normalizeCityKey,
} from '../../data/benchmarks';
import {
  isInclusionRelevantProperty,
  normalizeAccommodationInclusions,
} from '../../services/expenseCalculator';
import {
  AccommodationInclusions,
  AreaData,
  CommuteAssumptions,
  FoodHabit,
  LifestyleTier,
  PropertyType,
  TransportMode,
  WorkplaceHub,
} from '../../types';

const COMMUTE_MIN = 15;
const COMMUTE_MAX = 60;
const COMMUTE_STEP = 5;

const HOUSING_OPTIONS: { id: PropertyType; label: string; shortLabel: string }[] = [
  { id: 'b1', label: 'Independent 1 BHK', shortLabel: 'Independent 1 BHK' },
  { id: 'b2', label: '2 BHK apartment', shortLabel: '2 BHK apartment' },
  { id: 'studio', label: 'Studio or co-living', shortLabel: 'Studio / co-living' },
  { id: 'sr', label: 'Shared apartment', shortLabel: 'Shared apartment' },
];

const TRANSPORT_OPTIONS: { id: TransportMode; label: string; shortLabel: string }[] = [
  { id: 'cab', label: 'Cab or auto', shortLabel: 'Cab or auto' },
  { id: 'two', label: 'Two-wheeler', shortLabel: 'Two-wheeler' },
  { id: 'pub', label: 'Metro or public transport', shortLabel: 'Metro or public transport' },
  { id: 'car', label: 'Personal car', shortLabel: 'Personal car' },
];

const FOOD_OPTIONS: { id: FoodHabit; label: string; shortLabel: string }[] = [
  { id: 'cook', label: 'Mostly home-cooked meals', shortLabel: 'Mostly home-cooked' },
  { id: 'mix', label: 'Mix of cooking and eating out', shortLabel: 'Cooking & eating out' },
  { id: 'out', label: 'Frequently eating out', shortLabel: 'Frequently eating out' },
];

const DISCRETIONARY_OPTIONS: { id: LifestyleTier; label: string }[] = [
  { id: 'bud', label: 'Budget' },
  { id: 'mod', label: 'Moderate' },
  { id: 'comf', label: 'Premium' },
];

const FOOD_BASE_COST: Record<FoodHabit, number> = {
  cook: 6500,
  mix: 9000,
  out: 13000,
};

const LIFESTYLE_MULT: Record<LifestyleTier, number> = {
  bud: 0.85,
  mod: 1.0,
  comf: 1.25,
};

const TRANSPORT_MINUTES_PER_KM: Record<TransportMode, number> = {
  pub: 3.2,
  two: 2.2,
  car: 2.9,
  cab: 2.9,
  combo: 2.8,
};

function formatSignedINR(amount: number): string {
  const rounded = Math.round(amount);
  if (rounded < 0) return `−${formatINR(Math.abs(rounded))}`;
  return formatINR(rounded);
}

function getPercentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 1.0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.round((sorted.length - 1) * p))
  );
  return sorted[idx];
}

function getPropertySummaryLabel(prop: PropertyType): string {
  const match = HOUSING_OPTIONS.find((item) => item.id === prop);
  if (match) return match.shortLabel;
  return PROPERTIES[prop]?.[0] || 'Housing';
}

function getTransportSummaryLabel(tr: TransportMode): string {
  const match = TRANSPORT_OPTIONS.find((item) => item.id === tr);
  if (match) return match.shortLabel;
  if (tr === 'combo') return 'Smart combo (Metro + Auto)';
  return 'Commute';
}

function getFoodSummaryLabel(food: FoodHabit): string {
  return FOOD_OPTIONS.find((item) => item.id === food)?.shortLabel || 'Food';
}

function getDiscretionarySummaryLabel(life: LifestyleTier): string {
  return DISCRETIONARY_OPTIONS.find((item) => item.id === life)?.label || 'Moderate';
}

export const Screen06LifestylePreferences: React.FC<WireframeScreenProps> = ({
  state,
  onUpdateState,
  onNavigate,
}) => {
  const currentCityData = CITIES[state.city] || CITIES.blr;
  const defaultHub = currentCityData.hubs[0];
  const activeWp: WorkplaceHub = useMemo(
    () =>
      state.wp || {
        name: defaultHub[0],
        lat: defaultHub[1],
        lng: defaultHub[2],
      },
    [state.wp, defaultHub]
  );

  const selectedProp: PropertyType = state.prop || 'b1';
  const selectedTr: TransportMode = state.tr || 'combo';
  const selectedFood: FoodHabit = state.food || 'mix';
  const selectedLife: LifestyleTier = state.life || 'mod';
  const maxCommuteMin = Math.min(COMMUTE_MAX, Math.max(COMMUTE_MIN, state.maxc || 35));

  const isLegacyCommutePlan =
    Boolean(state.sal > 0) &&
    state.commuteModelVersion !== COMMUTE_MODEL_VERSION &&
    state.officeDaysPerWeek === undefined;
  const hasExplicitAttendance =
    typeof state.officeDaysPerWeek === 'number' &&
    Number.isFinite(state.officeDaysPerWeek) &&
    state.officeDaysPerWeek >= 0 &&
    state.officeDaysPerWeek <= 7;
  const activeOfficeDays = hasExplicitAttendance ? Math.round(state.officeDaysPerWeek!) : null;
  const effectiveCommuteAssumptions = useMemo(
    () => normalizeCommuteAssumptions(state.commuteAssumptions),
    [state.commuteAssumptions]
  );

  const [attendanceError, setAttendanceError] = useState<string | null>(null);
  const [isCommuteDetailsOpen, setIsCommuteDetailsOpen] = useState(false);
  const [isLivingDetailsOpen, setIsLivingDetailsOpen] = useState(false);

  const isLegacyBenchmarkPlan =
    Boolean(state.sal > 0) && state.benchmarkVersion !== BENCHMARK_VERSION;
  const inclusionsRelevant = isInclusionRelevantProperty(selectedProp);
  const activeInclusions = useMemo(
    () => normalizeAccommodationInclusions(state.accommodationInclusions),
    [state.accommodationInclusions]
  );
  const depositLegalContext =
    CITY_DEPOSIT_LEGAL_CONTEXT[normalizeCityKey(state.city)];

  // Derive representative neighbourhood & city-specific rent ranges from existing data
  const { rentRanges, representativeArea } = useMemo(() => {
    const areas = currentCityData.areas;
    const multipliers = areas.map((a) => a[3]).sort((a, b) => a - b);
    const lowMult = getPercentile(multipliers, 0.2);
    const highMult = getPercentile(multipliers, 0.8);
    const medianMult = getPercentile(multipliers, 0.5);

    const ranges = {} as Record<PropertyType, { low: number; high: number }>;
    for (const opt of HOUSING_OPTIONS) {
      const low = Math.round(calculateRent(state.city, lowMult, opt.id));
      const high = Math.round(calculateRent(state.city, highMult, opt.id));
      ranges[opt.id] = { low, high };
    }

    // Choose the actual city area closest to the median multiplier (tie-break by proximity to workplace)
    let bestArea: AreaData = areas[0];
    let bestScore = Infinity;
    for (const area of areas) {
      const multDiff = Math.abs(area[3] - medianMult);
      const distKm = haversineDistance(area[1], area[2], activeWp.lat, activeWp.lng);
      const score = multDiff * 100 + distKm;
      if (score < bestScore) {
        bestScore = score;
        bestArea = area;
      }
    }

    return { rentRanges: ranges, representativeArea: bestArea };
  }, [currentCityData, state.city, activeWp.lat, activeWp.lng]);

  // Derive mode-specific monthly commute cost ranges using centralised commuteCalculator
  const transportRanges = useMemo(() => {
    const roadDistances = currentCityData.areas
      .map((a) => +(haversineDistance(a[1], a[2], activeWp.lat, activeWp.lng) * 1.38).toFixed(1))
      .sort((a, b) => a - b);

    const daysForPreview = activeOfficeDays ?? (isLegacyCommutePlan ? 3 : null);
    const ranges = {} as Record<TransportMode, { low: number; high: number } | null>;
    for (const opt of TRANSPORT_OPTIONS) {
      if (daysForPreview === null) {
        ranges[opt.id] = null;
        continue;
      }
      const minPerKm = TRANSPORT_MINUTES_PER_KM[opt.id];
      const eligible =
        daysForPreview === 0
          ? roadDistances
          : roadDistances.filter(
              (rd) => Math.max(10, Math.round(rd * minPerKm + 5)) <= maxCommuteMin
            );
      const pool =
        eligible.length >= 2
          ? eligible
          : roadDistances.slice(0, Math.max(2, Math.ceil(roadDistances.length * 0.65)));
      const lowRd = getPercentile(pool, 0.15);
      const highRd = getPercentile(pool, 0.85);
      const lowRes = calculateCommuteCosts({
        oneWayRoadKm: lowRd,
        transportMode: opt.id,
        officeDaysPerWeek: daysForPreview,
        assumptions: effectiveCommuteAssumptions,
        isLegacyEstimate: isLegacyCommutePlan,
      });
      const highRes = calculateCommuteCosts({
        oneWayRoadKm: highRd,
        transportMode: opt.id,
        officeDaysPerWeek: daysForPreview,
        assumptions: effectiveCommuteAssumptions,
        isLegacyEstimate: isLegacyCommutePlan,
      });
      ranges[opt.id] = {
        low: lowRes.calculatedMonthlyTotal,
        high: highRes.calculatedMonthlyTotal,
      };
    }
    return ranges;
  }, [
    currentCityData.areas,
    activeWp.lat,
    activeWp.lng,
    maxCommuteMin,
    activeOfficeDays,
    effectiveCommuteAssumptions,
    isLegacyCommutePlan,
  ]);

  // Food cost ranges across Budget (0.85x) – Premium (1.25x) using existing model multipliers
  const foodRanges = useMemo(() => {
    const ranges = {} as Record<FoodHabit, { low: number; high: number }>;
    for (const opt of FOOD_OPTIONS) {
      const base = FOOD_BASE_COST[opt.id];
      ranges[opt.id] = {
        low: Math.round(base * LIFESTYLE_MULT.bud),
        high: Math.round(base * LIFESTYLE_MULT.comf),
      };
    }
    return ranges;
  }, []);

  const repRoadKm = useMemo(
    () =>
      +(
        haversineDistance(
          representativeArea[1],
          representativeArea[2],
          activeWp.lat,
          activeWp.lng
        ) * 1.38
      ).toFixed(1),
    [representativeArea, activeWp.lat, activeWp.lng]
  );

  const previewOfficeDays = activeOfficeDays ?? (isLegacyCommutePlan ? 3 : 0);
  const commutePreview = useMemo(
    () =>
      calculateCommuteCosts({
        oneWayRoadKm: repRoadKm,
        oneWayDurationMin: Math.max(
          10,
          Math.round(repRoadKm * TRANSPORT_MINUTES_PER_KM[selectedTr] + 5)
        ),
        transportMode: selectedTr,
        officeDaysPerWeek: previewOfficeDays,
        assumptions: effectiveCommuteAssumptions,
        routeSource: 'Modeled road estimate (representative area)',
        isModeledFallback: true,
        isLegacyDefaultAttendance: !hasExplicitAttendance && isLegacyCommutePlan,
        isLegacyEstimate: isLegacyCommutePlan,
      }),
    [
      repRoadKm,
      selectedTr,
      previewOfficeDays,
      effectiveCommuteAssumptions,
      hasExplicitAttendance,
      isLegacyCommutePlan,
    ]
  );

  // Real-time expense estimate using the existing estimateExpenses() engine (no overrides here)
  const estimate = useMemo(() => {
    return estimateExpenses(state.city, representativeArea, activeWp, false, {
      ...state,
      prop: selectedProp,
      tr: selectedTr,
      food: selectedFood,
      life: selectedLife,
      maxc: maxCommuteMin,
      officeDaysPerWeek: activeOfficeDays ?? undefined,
      commuteAssumptions: effectiveCommuteAssumptions,
      commuteModelVersion: isLegacyCommutePlan ? state.commuteModelVersion : COMMUTE_MODEL_VERSION,
      accommodationInclusions: activeInclusions,
      benchmarkVersion: isLegacyBenchmarkPlan ? state.benchmarkVersion : BENCHMARK_VERSION,
    });
  }, [
    state,
    representativeArea,
    activeWp,
    selectedProp,
    selectedTr,
    selectedFood,
    selectedLife,
    maxCommuteMin,
    activeOfficeDays,
    effectiveCommuteAssumptions,
    isLegacyCommutePlan,
    activeInclusions,
    isLegacyBenchmarkPlan,
  ]);

  const discretionaryTotal = estimate.e.pers + estimate.e.ent + estimate.e.oth;
  const utilitiesAndInternet = estimate.e.util + estimate.e.net;
  const estimatedMonthlyExpenses = estimate.tot;

  // Step 03 budget baseline (do not deduct commitments or target savings twice)
  const targetSavings = getTarget(state);
  const authoritativeTakeHome = resolveAuthoritativeSalary(state).authoritativeMonthlyTakeHome;
  const availableLivingBudget = authoritativeTakeHome - state.com - targetSavings;
  const remainingBuffer = availableLivingBudget - estimatedMonthlyExpenses;
  const isOverBudget = remainingBuffer < 0;

  const isCustomHousing = !HOUSING_OPTIONS.some((item) => item.id === selectedProp);
  const isComboTransport = selectedTr === 'combo';

  const sliderProgressPct =
    ((maxCommuteMin - COMMUTE_MIN) / (COMMUTE_MAX - COMMUTE_MIN)) * 100;
  const midpointLabelPct = ((35 - COMMUTE_MIN) / (COMMUTE_MAX - COMMUTE_MIN)) * 100;

  const handleSelectHousing = (prop: PropertyType) => {
    const acc = PROPERTIES[prop]?.[1] || 'alone';
    onUpdateState({
      prop,
      acc,
      ...(isLegacyBenchmarkPlan ? {} : { benchmarkVersion: BENCHMARK_VERSION }),
    });
  };

  const handleInclusionChange = (patch: Partial<AccommodationInclusions>) => {
    const next = normalizeAccommodationInclusions({
      ...activeInclusions,
      ...patch,
    });
    onUpdateState({
      accommodationInclusions: next,
      benchmarkVersion: BENCHMARK_VERSION,
    });
  };

  const handleSwitchLegacyBenchmarkModel = () => {
    onUpdateState({
      accommodationInclusions: activeInclusions,
      benchmarkVersion: BENCHMARK_VERSION,
    });
  };

  const handleSelectTransport = (tr: TransportMode) => {
    onUpdateState({ tr });
  };

  const handleSelectOfficeDays = (days: number) => {
    const normalized = Math.min(7, Math.max(0, Math.round(days)));
    setAttendanceError(null);
    onUpdateState({
      officeDaysPerWeek: normalized,
      commuteModelVersion: COMMUTE_MODEL_VERSION,
      commuteAssumptions: effectiveCommuteAssumptions,
    });
  };

  const handleAssumptionChange = (key: keyof CommuteAssumptions, raw: string) => {
    const parsed = parseFloat(raw);
    if (Number.isNaN(parsed)) return;
    const next = normalizeCommuteAssumptions({
      ...effectiveCommuteAssumptions,
      [key]: parsed,
    });
    onUpdateState({
      commuteAssumptions: next,
      commuteModelVersion: COMMUTE_MODEL_VERSION,
    });
  };

  const handleResetAssumptions = () => {
    onUpdateState({
      commuteAssumptions: { ...DEFAULT_COMMUTE_ASSUMPTIONS },
      commuteModelVersion: COMMUTE_MODEL_VERSION,
    });
  };

  const handleSwitchLegacyCommuteModel = () => {
    onUpdateState({
      officeDaysPerWeek: activeOfficeDays ?? 3,
      commuteAssumptions: { ...DEFAULT_COMMUTE_ASSUMPTIONS },
      commuteModelVersion: COMMUTE_MODEL_VERSION,
    });
  };

  const handleCommuteSliderChange = (value: number) => {
    onUpdateState({ maxc: value });
  };

  const handleSelectFood = (food: FoodHabit) => {
    onUpdateState({ food });
  };

  const handleSelectDiscretionary = (life: LifestyleTier) => {
    onUpdateState({ life });
  };

  const handleBack = () => {
    onNavigate(5);
  };

  const handleContinue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasExplicitAttendance && !isLegacyCommutePlan) {
      setAttendanceError('Select how often you expect to commute to the office so we can estimate transport costs accurately.');
      const el = document.getElementById('office-attendance-heading');
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    onUpdateState({
      prop: selectedProp,
      acc: PROPERTIES[selectedProp]?.[1] || state.acc,
      tr: selectedTr,
      food: selectedFood,
      life: selectedLife,
      maxc: maxCommuteMin,
      officeDaysPerWeek: activeOfficeDays ?? undefined,
      commuteAssumptions: effectiveCommuteAssumptions,
      commuteModelVersion: isLegacyCommutePlan ? state.commuteModelVersion : COMMUTE_MODEL_VERSION,
      st: Math.max(state.st || 0, 4),
    });
    onNavigate(7);
  };

  const wpShortName = activeWp.name.split('·')[0].trim();

  return (
    <div className="ww-scope w-full min-h-screen bg-[var(--ww-bg,#FFFFFF)] text-[var(--ww-text-primary,#162117)] flex flex-col overflow-x-clip">
      <AssessmentHeader
        currentStep={4}
        totalSteps={9}
        stepLabel="Lifestyle and housing"
        onLogoClick={() => onNavigate(1)}
        onSavedPlansClick={() => onNavigate(12)}
      />

      <main className="flex-1 w-full flex justify-center px-5 sm:px-8 lg:px-12 py-10 sm:py-12 lg:py-14">
        <div className="w-full max-w-[1060px]">
          {/* Page Intro */}
          <header className="max-w-[620px]">
            <h1 className="text-[32px] sm:text-[36px] lg:text-[40px] font-bold tracking-[-0.03em] leading-[1.12] text-[var(--ww-forest,#163300)]">
              How would you like to live in {currentCityData.name}?
            </h1>
            <p className="mt-3 text-[15px] sm:text-[16px] leading-[1.55] text-[var(--ww-text-secondary,#626B60)]">
              Choose your housing, commute, and everyday habits so we can estimate realistic costs and find matching neighbourhoods.
            </p>
          </header>

          {/* Two-Column Editorial Layout (~60% controls / ~40% live summary) */}
          <div className="mt-9 grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-0 items-start">
            {/* Left Column: Lifestyle Preference Controls */}
            <form
              onSubmit={handleContinue}
              className="lg:col-span-7 lg:pr-12 xl:pr-16"
            >
              <div className="border-t border-[var(--ww-border,#EAEDE8)] pt-7">
                {/* 1. Housing preferences */}
                <section aria-labelledby="housing-preferences-heading">
                  <div className="flex items-center gap-2">
                    <Home
                      className="w-4 h-4 text-[var(--ww-forest,#163300)] shrink-0"
                      strokeWidth={1.85}
                      aria-hidden="true"
                    />
                    <h2
                      id="housing-preferences-heading"
                      className="text-[15.5px] font-semibold text-[var(--ww-forest,#163300)]"
                    >
                      Housing preferences
                    </h2>
                  </div>

                  <div
                    role="radiogroup"
                    aria-labelledby="housing-preferences-heading"
                    className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3"
                  >
                    {HOUSING_OPTIONS.map((option) => {
                      const isSelected = selectedProp === option.id;
                      const range = rentRanges[option.id];
                      return (
                        <button
                          key={option.id}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          onClick={() => handleSelectHousing(option.id)}
                          className={`w-full text-left px-4 py-3.5 rounded-[12px] border transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40 ${
                            isSelected
                              ? 'bg-[var(--ww-lime-soft,#ECF9E0)] border-[var(--ww-forest,#163300)]'
                              : 'bg-white border-[#D5DBD2] hover:border-[#9CA698]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-[13.5px] font-semibold text-[var(--ww-text-primary,#162117)] leading-snug">
                              {option.label}
                            </span>
                            <span
                              aria-hidden="true"
                              className={`w-[18px] h-[18px] rounded-full shrink-0 flex items-center justify-center border-[1.5px] transition-colors ${
                                isSelected
                                  ? 'border-[var(--ww-forest,#163300)] bg-white text-[var(--ww-forest,#163300)]'
                                  : 'border-[#C2C9BE] bg-white'
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3" strokeWidth={2.6} />}
                            </span>
                          </div>
                          <p
                            className={`mt-1 text-[12.5px] tabular-nums ${
                              isSelected
                                ? 'text-[var(--ww-forest,#163300)]/80'
                                : 'text-[var(--ww-text-secondary,#626B60)]'
                            }`}
                          >
                            {formatINR(range.low)} – {formatINR(range.high)} / mo
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {isCustomHousing && (
                    <p className="mt-2.5 text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                      Currently using <strong className="font-medium text-[var(--ww-text-primary,#162117)]">{PROPERTIES[selectedProp]?.[0]}</strong> from your saved plan. Select an option above to change it.
                    </p>
                  )}

                  {/* Legacy living benchmark notice (never silently recalculate historical plans) */}
                  {isLegacyBenchmarkPlan && (
                    <div className="mt-3 rounded-[12px] bg-[#FEF6DF] border border-[#F2DDA4] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px] text-[#7A4F01]">
                      <span>
                        Preserving earlier saved living-expense assumptions. Update to enable accommodation inclusion options and current disclosures.
                      </span>
                      <button
                        type="button"
                        onClick={handleSwitchLegacyBenchmarkModel}
                        className="font-semibold underline underline-offset-2 hover:text-[#162117] whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
                      >
                        Update assumptions
                      </button>
                    </div>
                  )}

                  {/* Conditional PG / shared accommodation inclusions (never assumed included by default) */}
                  {inclusionsRelevant && !isLegacyBenchmarkPlan && (
                    <div className="mt-4 rounded-[12px] border border-[var(--ww-border,#EAEDE8)] bg-[#FAFBF9] p-4 space-y-3">
                      <div>
                        <h3 className="text-[13px] font-semibold text-[var(--ww-text-primary,#162117)]">
                          Included in your monthly rent? (Optional)
                        </h3>
                        <p className="text-[11.5px] text-[var(--ww-text-secondary,#626B60)] mt-0.5">
                          Select only what your PG or shared lease actually covers to avoid double-counting. Nothing is assumed included by default.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {(
                          [
                            { key: 'mealsIncluded', label: 'Meals included' },
                            { key: 'utilitiesIncluded', label: 'Utilities included' },
                            { key: 'internetIncluded', label: 'Wi-Fi included' },
                          ] as const
                        ).map((item) => {
                          const checked = activeInclusions[item.key];
                          return (
                            <button
                              key={item.key}
                              type="button"
                              role="checkbox"
                              aria-checked={checked}
                              onClick={() =>
                                handleInclusionChange({ [item.key]: !checked })
                              }
                              className={`h-8 px-3 rounded-lg border text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                                checked
                                  ? 'bg-[var(--ww-forest,#163300)] text-white border-[var(--ww-forest,#163300)]'
                                  : 'bg-white text-[var(--ww-text-primary,#162117)] border-[#D5DBD2] hover:border-[#9CA698]'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3" strokeWidth={2.5} />}
                              <span>{item.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      {(activeInclusions.mealsIncluded || activeInclusions.utilitiesIncluded) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          {activeInclusions.mealsIncluded && (
                            <label className="block">
                              <span className="block text-[11px] text-[var(--ww-text-secondary,#626B60)] mb-1">
                                Separate food budget (₹/mo, optional)
                              </span>
                              <input
                                type="number"
                                min={0}
                                step={500}
                                placeholder="0 (snacks / dining out)"
                                value={activeInclusions.separateFoodBudget ?? ''}
                                onChange={(e) => {
                                  const raw = e.target.value.trim();
                                  const num = raw === '' ? undefined : Math.max(0, Math.round(Number(raw)));
                                  handleInclusionChange({
                                    separateFoodBudget:
                                      num !== undefined && Number.isFinite(num) ? num : undefined,
                                  });
                                }}
                                className="w-full h-8 px-2.5 rounded-lg border border-[#D5DBD2] bg-white text-[12px] text-[var(--ww-text-primary,#162117)] tabular-nums"
                              />
                            </label>
                          )}
                          {activeInclusions.utilitiesIncluded && (
                            <label className="block">
                              <span className="block text-[11px] text-[var(--ww-text-secondary,#626B60)] mb-1">
                                Separate utility/AC budget (₹/mo, optional)
                              </span>
                              <input
                                type="number"
                                min={0}
                                step={250}
                                placeholder="0 (sub-meter / AC)"
                                value={activeInclusions.separateUtilityBudget ?? ''}
                                onChange={(e) => {
                                  const raw = e.target.value.trim();
                                  const num = raw === '' ? undefined : Math.max(0, Math.round(Number(raw)));
                                  handleInclusionChange({
                                    separateUtilityBudget:
                                      num !== undefined && Number.isFinite(num) ? num : undefined,
                                  });
                                }}
                                className="w-full h-8 px-2.5 rounded-lg border border-[#D5DBD2] bg-white text-[12px] text-[var(--ww-text-primary,#162117)] tabular-nums"
                              />
                            </label>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </section>

                <hr className="my-8 border-[var(--ww-border,#EAEDE8)]" />

                {/* 2. Daily commute */}
                <section aria-labelledby="daily-commute-heading">
                  <div className="flex items-center gap-2">
                    <TrainFront
                      className="w-4 h-4 text-[var(--ww-forest,#163300)] shrink-0"
                      strokeWidth={1.85}
                      aria-hidden="true"
                    />
                    <h2
                      id="daily-commute-heading"
                      className="text-[15.5px] font-semibold text-[var(--ww-forest,#163300)]"
                    >
                      Daily commute
                    </h2>
                  </div>

                  {/* Legacy commute notice (never silently overwrite saved historical plans) */}
                  {isLegacyCommutePlan && (
                    <div className="mt-3 rounded-[12px] bg-[#FEF6DF] border border-[#F2DDA4] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px] text-[#7A4F01]">
                      <span>
                        Preserving your earlier saved commute estimate. Switch to the updated model to customise office attendance and cost assumptions.
                      </span>
                      <button
                        type="button"
                        onClick={handleSwitchLegacyCommuteModel}
                        className="font-semibold underline underline-offset-2 hover:text-[#162117] whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
                      >
                        Update commute model
                      </button>
                    </div>
                  )}

                  {/* Office attendance frequency */}
                  <div className="mt-4">
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <span
                        id="office-attendance-heading"
                        className="text-[13.5px] font-semibold text-[var(--ww-text-primary,#162117)]"
                      >
                        Office attendance
                      </span>
                      <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)] tabular-nums">
                        {activeOfficeDays !== null
                          ? formatOfficeAttendanceLabel(activeOfficeDays)
                          : isLegacyCommutePlan
                          ? '3 days / week (legacy default)'
                          : 'Required'}
                      </span>
                    </div>

                    <div
                      role="radiogroup"
                      aria-labelledby="office-attendance-heading"
                      className="grid grid-cols-2 sm:grid-cols-4 gap-2"
                    >
                      {[
                        { label: 'Fully remote', value: 0, isActive: activeOfficeDays === 0 },
                        {
                          label: 'Hybrid (1–4 d)',
                          value: activeOfficeDays !== null && activeOfficeDays >= 1 && activeOfficeDays <= 4 ? activeOfficeDays : 3,
                          isActive: activeOfficeDays !== null && activeOfficeDays >= 1 && activeOfficeDays <= 4,
                        },
                        { label: 'Office (5 d)', value: 5, isActive: activeOfficeDays === 5 },
                        {
                          label: 'Custom (6–7 d)',
                          value: activeOfficeDays !== null && activeOfficeDays >= 6 ? activeOfficeDays : 6,
                          isActive: activeOfficeDays !== null && activeOfficeDays >= 6,
                        },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          role="radio"
                          aria-checked={opt.isActive}
                          onClick={() => handleSelectOfficeDays(opt.value)}
                          className={`px-3 py-2.5 rounded-[10px] border text-[12.5px] font-medium transition-colors cursor-pointer text-center ${
                            opt.isActive
                              ? 'bg-[var(--ww-lime-soft,#ECF9E0)] border-[var(--ww-forest,#163300)] text-[var(--ww-forest,#163300)] font-semibold'
                              : 'bg-white border-[#D5DBD2] text-[var(--ww-text-primary,#162117)] hover:border-[#9CA698]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {/* Hybrid exact days selector */}
                    {activeOfficeDays !== null && activeOfficeDays >= 1 && activeOfficeDays <= 4 && (
                      <div className="mt-2.5 flex items-center gap-2 flex-wrap">
                        <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                          Days per week in office:
                        </span>
                        {[1, 2, 3, 4].map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => handleSelectOfficeDays(d)}
                            className={`h-8 px-3 rounded-lg border text-[12.5px] font-medium tabular-nums cursor-pointer transition-colors ${
                              activeOfficeDays === d
                                ? 'bg-[var(--ww-forest,#163300)] text-white border-[var(--ww-forest,#163300)]'
                                : 'bg-white border-[#D5DBD2] text-[var(--ww-text-primary,#162117)] hover:border-[#9CA698]'
                            }`}
                          >
                            {d}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Custom 6–7 days selector */}
                    {activeOfficeDays !== null && activeOfficeDays >= 6 && (
                      <div className="mt-2.5 flex items-center gap-2 flex-wrap">
                        <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                          Custom days per week:
                        </span>
                        {[6, 7].map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => handleSelectOfficeDays(d)}
                            className={`h-8 px-3 rounded-lg border text-[12.5px] font-medium tabular-nums cursor-pointer transition-colors ${
                              activeOfficeDays === d
                                ? 'bg-[var(--ww-forest,#163300)] text-white border-[var(--ww-forest,#163300)]'
                                : 'bg-white border-[#D5DBD2] text-[var(--ww-text-primary,#162117)] hover:border-[#9CA698]'
                            }`}
                          >
                            {d} days
                          </button>
                        ))}
                      </div>
                    )}

                    {attendanceError && (
                      <p role="alert" className="mt-2 text-[12px] font-medium text-[#B42318]">
                        {attendanceError}
                      </p>
                    )}

                    {activeOfficeDays === 0 && (
                      <p className="mt-2 text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                        Fully remote sets office commute trips, distance, and variable office commute costs to ₹0. Any fixed vehicle ownership or monthly pass cost remains separate from office commuting.
                      </p>
                    )}
                  </div>

                  <div
                    role="radiogroup"
                    aria-labelledby="daily-commute-heading"
                    className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3"
                  >
                    {TRANSPORT_OPTIONS.map((option) => {
                      const isSelected = selectedTr === option.id;
                      const range = transportRanges[option.id];
                      return (
                        <button
                          key={option.id}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          onClick={() => handleSelectTransport(option.id)}
                          className={`w-full text-left px-4 py-3.5 rounded-[12px] border transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40 ${
                            isSelected
                              ? 'bg-[var(--ww-lime-soft,#ECF9E0)] border-[var(--ww-forest,#163300)]'
                              : 'bg-white border-[#D5DBD2] hover:border-[#9CA698]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-[13.5px] font-semibold text-[var(--ww-text-primary,#162117)] leading-snug">
                              {option.label}
                            </span>
                            <span
                              aria-hidden="true"
                              className={`w-[18px] h-[18px] rounded-full shrink-0 flex items-center justify-center border-[1.5px] transition-colors ${
                                isSelected
                                  ? 'border-[var(--ww-forest,#163300)] bg-white text-[var(--ww-forest,#163300)]'
                                  : 'border-[#C2C9BE] bg-white'
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3" strokeWidth={2.6} />}
                            </span>
                          </div>
                          <p
                            className={`mt-1 text-[12.5px] tabular-nums ${
                              isSelected
                                ? 'text-[var(--ww-forest,#163300)]/80'
                                : 'text-[var(--ww-text-secondary,#626B60)]'
                            }`}
                          >
                            {range === null
                              ? 'Select office attendance to estimate'
                              : range.low === range.high
                              ? activeOfficeDays === 0 && range.low === 0
                                ? '₹0 variable office commute'
                                : `${formatINR(range.low)} / mo${activeOfficeDays === 0 ? ' (fixed only)' : ''}`
                              : `${formatINR(range.low)} – ${formatINR(range.high)} / mo`}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {isComboTransport && (
                    <p className="mt-2.5 text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                      Currently using <strong className="font-medium text-[var(--ww-text-primary,#162117)]">Smart Combo ({effectiveCommuteAssumptions.comboPublicSharePct}% Metro/bus + {100 - effectiveCommuteAssumptions.comboPublicSharePct}% Cab/auto)</strong>. Select an option above to switch.
                    </p>
                  )}

                  {/* Maximum one-way commute slider */}
                  <div className={`mt-6 ${activeOfficeDays === 0 ? 'opacity-55' : ''}`}>
                    <div className="flex items-center justify-between gap-3 mb-3">
                      <label
                        htmlFor="max-commute-slider"
                        className="text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)]"
                      >
                        Maximum one-way commute
                      </label>
                      <span className="text-[13.5px] font-semibold text-[var(--ww-forest,#163300)] tabular-nums whitespace-nowrap">
                        {activeOfficeDays === 0 ? 'Not applicable (remote)' : `${maxCommuteMin} mins`}
                      </span>
                    </div>

                    <input
                      id="max-commute-slider"
                      type="range"
                      min={COMMUTE_MIN}
                      max={COMMUTE_MAX}
                      step={COMMUTE_STEP}
                      value={maxCommuteMin}
                      disabled={activeOfficeDays === 0}
                      onChange={(e) => handleCommuteSliderChange(Number(e.target.value))}
                      aria-valuetext={
                        activeOfficeDays === 0
                          ? 'Not applicable for fully remote work'
                          : `${maxCommuteMin} minutes maximum one-way commute`
                      }
                      className="ww-slider"
                      style={{
                        background: `linear-gradient(to right, #163300 0%, #163300 ${sliderProgressPct}%, #E5EAE2 ${sliderProgressPct}%, #E5EAE2 100%)`,
                      }}
                    />

                    <div className="relative mt-2.5 h-4 text-[12px] text-[var(--ww-text-secondary,#626B60)] tabular-nums">
                      <span className="absolute left-0">{COMMUTE_MIN} mins</span>
                      <span
                        className="absolute -translate-x-1/2"
                        style={{ left: `${midpointLabelPct}%` }}
                      >
                        35 mins
                      </span>
                      <span className="absolute right-0">{COMMUTE_MAX} mins</span>
                    </div>
                  </div>

                  {/* Expandable "How are commute costs estimated?" (collapsed by default) */}
                  <div className="mt-5 rounded-[12px] border border-[var(--ww-border,#EAEDE8)] bg-[#FAFBF9] overflow-hidden">
                    <button
                      type="button"
                      aria-expanded={isCommuteDetailsOpen}
                      onClick={() => setIsCommuteDetailsOpen((v) => !v)}
                      className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left text-[13px] font-medium text-[var(--ww-forest,#163300)] hover:bg-[var(--ww-surface-secondary,#F4F5F0)] transition-colors cursor-pointer"
                    >
                      <span>How are commute costs estimated?</span>
                      <ChevronDown
                        className={`w-4 h-4 text-[var(--ww-text-secondary,#626B60)] transition-transform duration-200 ${
                          isCommuteDetailsOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {isCommuteDetailsOpen && (
                      <div className="px-4 pb-4 pt-2 border-t border-[var(--ww-border,#EAEDE8)] space-y-3.5 text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11.5px]">
                          <div>
                            <span className="block">Office days / mo</span>
                            <strong className="text-[var(--ww-text-primary,#162117)] tabular-nums">
                              {commutePreview.monthlyOfficeDays.toFixed(1)}
                            </strong>
                          </div>
                          <div>
                            <span className="block">Round-trip trips</span>
                            <strong className="text-[var(--ww-text-primary,#162117)] tabular-nums">
                              {commutePreview.monthlyCommuteTrips.toFixed(1)}
                            </strong>
                          </div>
                          <div>
                            <span className="block">Monthly commute km</span>
                            <strong className="text-[var(--ww-text-primary,#162117)] tabular-nums">
                              {commutePreview.monthlyCommuteDistanceKm} km
                            </strong>
                          </div>
                          <div>
                            <span className="block">Fixed / Variable</span>
                            <strong className="text-[var(--ww-text-primary,#162117)] tabular-nums">
                              {formatINR(commutePreview.fixedMonthlyCost)} / {formatINR(commutePreview.variableMonthlyCost)}
                            </strong>
                          </div>
                        </div>

                        <p className="text-[11.5px] leading-relaxed">
                          <strong className="text-[var(--ww-text-primary,#162117)] font-medium">Route method:</strong>{' '}
                          {commutePreview.routeSource} (~{repRoadKm} km one-way from {representativeArea[0]} to {wpShortName}). {commutePreview.modeSpecificRoutingNote}
                        </p>

                        <p className="text-[11px] leading-relaxed text-[#7A4F01] bg-[#FEF6DF]/70 border border-[#F2DDA4] rounded-lg px-2.5 py-2">
                          Values below are editable planning assumptions, not official live fuel prices or transit tariffs. Vehicle loan EMIs belong in Step 03 commitments and are excluded here.
                        </p>

                        {/* Compact editable planning assumptions */}
                        <div className="grid grid-cols-2 gap-3 pt-1">
                          <label className="block">
                            <span className="block text-[11px] mb-1">Working weeks / month</span>
                            <input
                              type="number"
                              step="0.01"
                              min={1}
                              max={5}
                              value={effectiveCommuteAssumptions.workingWeeksPerMonth}
                              onChange={(e) => handleAssumptionChange('workingWeeksPerMonth', e.target.value)}
                              className="w-full h-8 px-2.5 rounded-lg border border-[#D5DBD2] bg-white text-[12px] text-[var(--ww-text-primary,#162117)] tabular-nums"
                            />
                          </label>

                          {selectedTr === 'pub' && (
                            <>
                              <label className="block">
                                <span className="block text-[11px] mb-1">Monthly pass (₹, 0 = per-trip)</span>
                                <input
                                  type="number"
                                  min={0}
                                  step={100}
                                  value={effectiveCommuteAssumptions.publicMonthlyPassCost}
                                  onChange={(e) => handleAssumptionChange('publicMonthlyPassCost', e.target.value)}
                                  className="w-full h-8 px-2.5 rounded-lg border border-[#D5DBD2] bg-white text-[12px] text-[var(--ww-text-primary,#162117)] tabular-nums"
                                />
                              </label>
                              <label className="block">
                                <span className="block text-[11px] mb-1">Base fare / trip (₹)</span>
                                <input
                                  type="number"
                                  min={0}
                                  value={effectiveCommuteAssumptions.publicBaseFarePerTrip}
                                  onChange={(e) => handleAssumptionChange('publicBaseFarePerTrip', e.target.value)}
                                  className="w-full h-8 px-2.5 rounded-lg border border-[#D5DBD2] bg-white text-[12px] text-[var(--ww-text-primary,#162117)] tabular-nums"
                                />
                              </label>
                              <label className="block">
                                <span className="block text-[11px] mb-1">Fare per km (₹)</span>
                                <input
                                  type="number"
                                  min={0}
                                  step={0.5}
                                  value={effectiveCommuteAssumptions.publicFarePerKm}
                                  onChange={(e) => handleAssumptionChange('publicFarePerKm', e.target.value)}
                                  className="w-full h-8 px-2.5 rounded-lg border border-[#D5DBD2] bg-white text-[12px] text-[var(--ww-text-primary,#162117)] tabular-nums"
                                />
                              </label>
                            </>
                          )}

                          {selectedTr === 'two' && (
                            <>
                              <label className="block">
                                <span className="block text-[11px] mb-1">Fuel price (₹/L)</span>
                                <input
                                  type="number"
                                  min={1}
                                  value={effectiveCommuteAssumptions.twoWheelerFuelPricePerLitre}
                                  onChange={(e) => handleAssumptionChange('twoWheelerFuelPricePerLitre', e.target.value)}
                                  className="w-full h-8 px-2.5 rounded-lg border border-[#D5DBD2] bg-white text-[12px] text-[var(--ww-text-primary,#162117)] tabular-nums"
                                />
                              </label>
                              <label className="block">
                                <span className="block text-[11px] mb-1">Mileage (km/L)</span>
                                <input
                                  type="number"
                                  min={5}
                                  value={effectiveCommuteAssumptions.twoWheelerMileageKmPerLitre}
                                  onChange={(e) => handleAssumptionChange('twoWheelerMileageKmPerLitre', e.target.value)}
                                  className="w-full h-8 px-2.5 rounded-lg border border-[#D5DBD2] bg-white text-[12px] text-[var(--ww-text-primary,#162117)] tabular-nums"
                                />
                              </label>
                              <label className="block">
                                <span className="block text-[11px] mb-1">Fixed monthly parking (₹)</span>
                                <input
                                  type="number"
                                  min={0}
                                  step={100}
                                  value={effectiveCommuteAssumptions.twoWheelerMonthlyParking}
                                  onChange={(e) => handleAssumptionChange('twoWheelerMonthlyParking', e.target.value)}
                                  className="w-full h-8 px-2.5 rounded-lg border border-[#D5DBD2] bg-white text-[12px] text-[var(--ww-text-primary,#162117)] tabular-nums"
                                />
                              </label>
                              <label className="block">
                                <span className="block text-[11px] mb-1">Fixed upkeep (₹/mo, excl. EMI)</span>
                                <input
                                  type="number"
                                  min={0}
                                  step={100}
                                  value={effectiveCommuteAssumptions.twoWheelerFixedOwnershipMonthly}
                                  onChange={(e) => handleAssumptionChange('twoWheelerFixedOwnershipMonthly', e.target.value)}
                                  className="w-full h-8 px-2.5 rounded-lg border border-[#D5DBD2] bg-white text-[12px] text-[var(--ww-text-primary,#162117)] tabular-nums"
                                />
                              </label>
                            </>
                          )}

                          {selectedTr === 'car' && (
                            <>
                              <label className="block">
                                <span className="block text-[11px] mb-1">Fuel price (₹/L)</span>
                                <input
                                  type="number"
                                  min={1}
                                  value={effectiveCommuteAssumptions.carFuelPricePerLitre}
                                  onChange={(e) => handleAssumptionChange('carFuelPricePerLitre', e.target.value)}
                                  className="w-full h-8 px-2.5 rounded-lg border border-[#D5DBD2] bg-white text-[12px] text-[var(--ww-text-primary,#162117)] tabular-nums"
                                />
                              </label>
                              <label className="block">
                                <span className="block text-[11px] mb-1">Mileage (km/L)</span>
                                <input
                                  type="number"
                                  min={3}
                                  value={effectiveCommuteAssumptions.carMileageKmPerLitre}
                                  onChange={(e) => handleAssumptionChange('carMileageKmPerLitre', e.target.value)}
                                  className="w-full h-8 px-2.5 rounded-lg border border-[#D5DBD2] bg-white text-[12px] text-[var(--ww-text-primary,#162117)] tabular-nums"
                                />
                              </label>
                              <label className="block">
                                <span className="block text-[11px] mb-1">Parking &amp; tolls / office day (₹)</span>
                                <input
                                  type="number"
                                  min={0}
                                  step={10}
                                  value={effectiveCommuteAssumptions.carParkingAndTollsPerDay}
                                  onChange={(e) => handleAssumptionChange('carParkingAndTollsPerDay', e.target.value)}
                                  className="w-full h-8 px-2.5 rounded-lg border border-[#D5DBD2] bg-white text-[12px] text-[var(--ww-text-primary,#162117)] tabular-nums"
                                />
                              </label>
                              <label className="block">
                                <span className="block text-[11px] mb-1">Fixed ownership (₹/mo, excl. EMI)</span>
                                <input
                                  type="number"
                                  min={0}
                                  step={250}
                                  value={effectiveCommuteAssumptions.carFixedOwnershipMonthly}
                                  onChange={(e) => handleAssumptionChange('carFixedOwnershipMonthly', e.target.value)}
                                  className="w-full h-8 px-2.5 rounded-lg border border-[#D5DBD2] bg-white text-[12px] text-[var(--ww-text-primary,#162117)] tabular-nums"
                                />
                              </label>
                            </>
                          )}

                          {selectedTr === 'cab' && (
                            <>
                              <label className="block">
                                <span className="block text-[11px] mb-1">Base fare / trip (₹)</span>
                                <input
                                  type="number"
                                  min={0}
                                  value={effectiveCommuteAssumptions.cabBaseFarePerTrip}
                                  onChange={(e) => handleAssumptionChange('cabBaseFarePerTrip', e.target.value)}
                                  className="w-full h-8 px-2.5 rounded-lg border border-[#D5DBD2] bg-white text-[12px] text-[var(--ww-text-primary,#162117)] tabular-nums"
                                />
                              </label>
                              <label className="block">
                                <span className="block text-[11px] mb-1">Fare per km (₹, no surge)</span>
                                <input
                                  type="number"
                                  min={0}
                                  value={effectiveCommuteAssumptions.cabFarePerKm}
                                  onChange={(e) => handleAssumptionChange('cabFarePerKm', e.target.value)}
                                  className="w-full h-8 px-2.5 rounded-lg border border-[#D5DBD2] bg-white text-[12px] text-[var(--ww-text-primary,#162117)] tabular-nums"
                                />
                              </label>
                            </>
                          )}

                          {selectedTr === 'combo' && (
                            <label className="block">
                              <span className="block text-[11px] mb-1">Public transit share (%)</span>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={effectiveCommuteAssumptions.comboPublicSharePct}
                                onChange={(e) => handleAssumptionChange('comboPublicSharePct', e.target.value)}
                                className="w-full h-8 px-2.5 rounded-lg border border-[#D5DBD2] bg-white text-[12px] text-[var(--ww-text-primary,#162117)] tabular-nums"
                              />
                            </label>
                          )}
                        </div>

                        <div className="flex items-center justify-end">
                          <button
                            type="button"
                            onClick={handleResetAssumptions}
                            className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--ww-forest,#163300)] hover:underline cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Reset planning assumptions</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </section>

                <hr className="my-8 border-[var(--ww-border,#EAEDE8)]" />

                {/* 3. Food and lifestyle */}
                <section aria-labelledby="food-lifestyle-heading">
                  <div className="flex items-center gap-2">
                    <Utensils
                      className="w-4 h-4 text-[var(--ww-forest,#163300)] shrink-0"
                      strokeWidth={1.85}
                      aria-hidden="true"
                    />
                    <h2
                      id="food-lifestyle-heading"
                      className="text-[15.5px] font-semibold text-[var(--ww-forest,#163300)]"
                    >
                      Food and lifestyle
                    </h2>
                  </div>

                  <div
                    role="radiogroup"
                    aria-labelledby="food-lifestyle-heading"
                    className="mt-4 space-y-2.5"
                  >
                    {FOOD_OPTIONS.map((option) => {
                      const isSelected = selectedFood === option.id;
                      const range = foodRanges[option.id];
                      return (
                        <button
                          key={option.id}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          onClick={() => handleSelectFood(option.id)}
                          className={`w-full text-left px-4 py-3.5 rounded-[12px] border flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-3 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40 ${
                            isSelected
                              ? 'bg-[var(--ww-lime-soft,#ECF9E0)] border-[var(--ww-forest,#163300)]'
                              : 'bg-white border-[#D5DBD2] hover:border-[#9CA698]'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              aria-hidden="true"
                              className={`w-[18px] h-[18px] rounded-full shrink-0 flex items-center justify-center border-[1.5px] transition-colors ${
                                isSelected
                                  ? 'border-[var(--ww-forest,#163300)] bg-white text-[var(--ww-forest,#163300)]'
                                  : 'border-[#C2C9BE] bg-white'
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3" strokeWidth={2.6} />}
                            </span>
                            <span className="text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)] leading-snug">
                              {option.label}
                            </span>
                          </div>
                          <span
                            className={`text-[12.5px] tabular-nums whitespace-nowrap pl-[30px] sm:pl-0 shrink-0 ${
                              isSelected
                                ? 'text-[var(--ww-forest,#163300)]/85 font-medium'
                                : 'text-[var(--ww-text-secondary,#626B60)]'
                            }`}
                          >
                            {formatINR(range.low)} – {formatINR(range.high)} / mo
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Discretionary spending segmented control */}
                  <div className="mt-7">
                    <span
                      id="discretionary-spending-label"
                      className="block text-[13.5px] font-semibold text-[var(--ww-text-primary,#162117)] mb-2.5"
                    >
                      Discretionary spending
                    </span>

                    <div
                      role="radiogroup"
                      aria-labelledby="discretionary-spending-label"
                      className="p-1 rounded-full bg-[var(--ww-surface-secondary,#F4F5F0)] border border-[var(--ww-border,#EAEDE8)] grid grid-cols-3 gap-1"
                    >
                      {DISCRETIONARY_OPTIONS.map((tier) => {
                        const isSelected = selectedLife === tier.id;
                        return (
                          <button
                            key={tier.id}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            onClick={() => handleSelectDiscretionary(tier.id)}
                            className={`h-[38px] px-3 rounded-full text-[13.5px] transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40 ${
                              isSelected
                                ? 'bg-white border border-[#D5DBD2] text-[var(--ww-forest,#163300)] font-semibold shadow-[0_1px_2px_rgba(22,33,23,0.06)]'
                                : 'border border-transparent text-[var(--ww-text-secondary,#626B60)] hover:text-[var(--ww-text-primary,#162117)] font-medium'
                            }`}
                          >
                            {tier.label}
                          </button>
                        );
                      })}
                    </div>

                    <p className="mt-2.5 text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                      Shopping, subscriptions, hobbies, and personal expenses.
                    </p>
                  </div>

                  {/* Expandable "How are living expenses estimated?" (collapsed by default) */}
                  <div className="mt-6 rounded-[12px] border border-[var(--ww-border,#EAEDE8)] bg-[#FAFBF9] overflow-hidden">
                    <button
                      type="button"
                      aria-expanded={isLivingDetailsOpen}
                      onClick={() => setIsLivingDetailsOpen((v) => !v)}
                      className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left text-[13px] font-medium text-[var(--ww-forest,#163300)] hover:bg-[var(--ww-surface-secondary,#F4F5F0)] transition-colors cursor-pointer"
                    >
                      <span>How are living expenses estimated?</span>
                      <ChevronDown
                        className={`w-4 h-4 text-[var(--ww-text-secondary,#626B60)] transition-transform duration-200 ${
                          isLivingDetailsOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {isLivingDetailsOpen && (
                      <div className="px-4 pb-4 pt-2 border-t border-[var(--ww-border,#EAEDE8)] space-y-2.5 text-[12px] text-[var(--ww-text-secondary,#626B60)] leading-relaxed">
                        <p>
                          <strong className="text-[var(--ww-text-primary,#162117)] font-medium">Source classification:</strong>{' '}
                          Rent, food, utilities, seasonal AC adjustments, internet, and miscellaneous budgets are <span className="font-medium">configured planning estimates</span>—not live market listings or official DISCOM tariff tables. Edit any category in Step 07 to match real quotes.
                        </p>
                        <p>
                          <strong className="text-[var(--ww-text-primary,#162117)] font-medium">Exclusions &amp; double-counting:</strong>{' '}
                          Society maintenance and domestic help are excluded by default. For PG or shared housing, meals, utilities, and Wi-Fi are deducted only when you mark them included in rent.
                        </p>
                        <p>
                          <strong className="text-[var(--ww-text-primary,#162117)] font-medium">Deposit context ({currentCityData.name}):</strong>{' '}
                          {depositLegalContext.shortNote}
                        </p>
                        <p className="text-[11px]">
                          Verified legal references: {VERIFIED_REGULATORY_REFERENCES.map((r) => `${r.title} (${r.sourceLabel})`).join(' · ')}. {DATA_CREDIBILITY_LIMITATIONS[0]}
                        </p>
                      </div>
                    )}
                  </div>
                </section>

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
                    className="h-[44px] px-7 rounded-full inline-flex items-center gap-2 text-[14px] font-semibold whitespace-nowrap bg-[var(--ww-forest,#163300)] hover:bg-[#1E4400] text-white transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)] focus-visible:ring-offset-2"
                  >
                    <span>Continue</span>
                    <ArrowRight className="w-4 h-4" strokeWidth={2} />
                  </button>
                </div>
              </div>
            </form>

            {/* Right Column: Sticky Dynamic Monthly Expense Summary */}
            <aside
              aria-live="polite"
              className="lg:col-span-5 lg:sticky lg:top-8 lg:border-l lg:border-[var(--ww-border,#EAEDE8)] pt-10 border-t border-[var(--ww-border,#EAEDE8)] lg:border-t-0 lg:pt-0 lg:pl-12 xl:pl-14"
            >
              <div className="w-full max-w-[380px]">
                <p className="text-[13px] text-[var(--ww-text-secondary,#626B60)]">
                  Estimated monthly living expenses
                </p>

                <div className="mt-2 flex items-baseline gap-2 flex-wrap">
                  <span className="text-[38px] sm:text-[44px] font-bold tracking-[-0.03em] leading-none text-[var(--ww-text-primary,#162117)] tabular-nums">
                    {formatINR(estimatedMonthlyExpenses)}
                  </span>
                  <span className="text-[14px] text-[var(--ww-text-secondary,#626B60)]">
                    / month
                  </span>
                </div>

                <p className="mt-2 text-[12.5px] text-[var(--ww-text-secondary,#626B60)]">
                  Estimated from your selected preferences.
                </p>

                {/* Breakdown Rows */}
                <dl className="mt-7 border-t border-[var(--ww-border,#EAEDE8)] pt-4 space-y-3 text-[13.5px]">
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-[var(--ww-text-secondary,#626B60)]">
                      Housing · {getPropertySummaryLabel(selectedProp)}
                    </dt>
                    <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                      ~{formatINR(estimate.e.rent)}
                    </dd>
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-[var(--ww-text-secondary,#626B60)]">
                      Commute · {getTransportSummaryLabel(selectedTr)}
                      {activeOfficeDays === 0
                        ? ' (remote)'
                        : activeOfficeDays !== null
                        ? ` (${activeOfficeDays}d/wk)`
                        : isLegacyCommutePlan
                        ? ' (legacy)'
                        : ''}
                    </dt>
                    <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                      ~{formatINR(estimate.e.trans)}
                    </dd>
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-[var(--ww-text-secondary,#626B60)]">
                      Food · {getFoodSummaryLabel(selectedFood)}
                    </dt>
                    <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                      ~{formatINR(estimate.e.food)}
                    </dd>
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-[var(--ww-text-secondary,#626B60)]">
                      Discretionary · {getDiscretionarySummaryLabel(selectedLife)}
                    </dt>
                    <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                      ~{formatINR(discretionaryTotal)}
                    </dd>
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-[var(--ww-text-secondary,#626B60)]">
                      Utilities &amp; internet
                    </dt>
                    <dd className="font-medium text-[var(--ww-text-primary,#162117)] tabular-nums whitespace-nowrap">
                      ~{formatINR(utilitiesAndInternet)}
                    </dd>
                  </div>

                  {/* Available Living Budget (from Step 03) */}
                  <div className="pt-4 mt-1 border-t border-[var(--ww-border,#EAEDE8)] flex items-start justify-between gap-4">
                    <dt>
                      <span className="block text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)]">
                        Available living budget
                      </span>
                      <span className="block text-[11.5px] text-[var(--ww-text-secondary,#626B60)] mt-0.5">
                        Confirmed from Step 3 (after {formatINR(targetSavings)} savings goal
                        {state.com > 0 ? ` & ${formatINR(state.com)} EMIs` : ''})
                      </span>
                    </dt>
                    <dd
                      className={`text-[14px] font-semibold tabular-nums whitespace-nowrap pt-0.5 ${
                        availableLivingBudget < 0
                          ? 'text-[#B42318]'
                          : 'text-[var(--ww-text-primary,#162117)]'
                      }`}
                    >
                      {formatSignedINR(availableLivingBudget)}
                    </dd>
                  </div>

                  {/* Estimated Remaining Buffer */}
                  <div className="pt-4 mt-1 border-t border-[var(--ww-border-strong,#D5DBD2)] flex items-start justify-between gap-4">
                    <dt>
                      <span className="block text-[14px] font-semibold text-[var(--ww-text-primary,#162117)]">
                        Estimated remaining buffer
                      </span>
                      <span className="block text-[11.5px] text-[var(--ww-text-secondary,#626B60)] mt-0.5">
                        After all estimated living expenses ·{' '}
                        {activeOfficeDays === 0 ? 'Fully remote' : `Max ${maxCommuteMin} min commute`}
                      </span>
                    </dt>
                    <dd
                      className={`text-[18px] font-bold tabular-nums whitespace-nowrap ${
                        isOverBudget
                          ? 'text-[#B42318]'
                          : 'text-[var(--ww-forest,#163300)]'
                      }`}
                    >
                      {formatSignedINR(remainingBuffer)}
                    </dd>
                  </div>
                </dl>

                {/* Over-budget advisory (allows continuing to explore options) */}
                {isOverBudget && (
                  <div
                    role="alert"
                    className="mt-4 rounded-[12px] bg-[#FEF3F2] border border-[#FECDCA] p-3.5 flex items-start gap-2.5 text-[12.5px] leading-[1.45] text-[#B42318]"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.8} />
                    <span>
                      Your selected lifestyle exceeds your available living budget by{' '}
                      <strong className="tabular-nums">
                        {formatINR(Math.abs(remainingBuffer))}
                      </strong>
                      . Adjust your housing, commute, or spending choices—or continue to explore lower-cost neighbourhoods in {currentCityData.name}.
                    </span>
                  </div>
                )}

                <p className="mt-5 text-[11.5px] leading-[1.45] text-[var(--ww-text-secondary,#626B60)]">
                  Baseline uses {representativeArea[0]} (median {currentCityData.name} rent) and distance to {wpShortName}. Exact costs vary by neighbourhood on the next step.
                </p>
              </div>
            </aside>
          </div>
        </div>
      </main>
    </div>
  );
};
