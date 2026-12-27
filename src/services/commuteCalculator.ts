import { CommuteAssumptions, RelocationState, TransportMode } from '../types';

/**
 * Shared, pure, strongly typed commute & transportation expense calculation engine.
 * Single source of truth across Lifestyle & Housing, Neighbourhood Discovery/Comparison,
 * Financial Analysis, What-if Scenarios, Relocation Verdict & Blueprint, Personal Dashboard,
 * Saved Plans, Compare Plans, and PDF exports.
 *
 * NOTE: All default fare, fuel price, mileage, maintenance, parking, and ownership figures
 * are configurable planning assumptions — NOT verified official live tariffs or fuel prices.
 */

export const COMMUTE_MODEL_VERSION = 'commute-v2';
export const DEFAULT_WORKING_WEEKS_PER_MONTH = 4.33; // 52 weeks / 12 months
export const LEGACY_INFERRED_OFFICE_DAYS = 3; // Only used when reading legacy saved plans lacking officeDaysPerWeek

export const DEFAULT_COMMUTE_ASSUMPTIONS: CommuteAssumptions = {
  workingWeeksPerMonth: DEFAULT_WORKING_WEEKS_PER_MONTH,

  // Public transit planning assumptions (estimates, vary by city/operator)
  publicBaseFarePerTrip: 20,
  publicFarePerKm: 3,
  publicMonthlyPassCost: 0,

  // Two-wheeler planning assumptions (excludes loan EMIs already in commitments)
  twoWheelerFuelPricePerLitre: 102,
  twoWheelerMileageKmPerLitre: 45,
  twoWheelerMaintenancePerKm: 1.5,
  twoWheelerMonthlyParking: 0,
  twoWheelerFixedOwnershipMonthly: 0,

  // Personal car planning assumptions (excludes loan EMIs already in commitments)
  carFuelPricePerLitre: 102,
  carMileageKmPerLitre: 14,
  carMaintenancePerKm: 3.5,
  carParkingAndTollsPerDay: 60,
  carFixedOwnershipMonthly: 1500,

  // Cab / ride-hailing planning assumptions (surge pricing NOT modeled)
  cabBaseFarePerTrip: 40,
  cabFarePerKm: 20,

  // Mixed / Smart Combo explicit split (percentage of trips via public transit; remainder via cab/auto)
  comboPublicSharePct: 55,
};

export interface CommuteCalculationInput {
  /** One-way road distance in km (resolved from OSRM -> snapshot -> modeled fallback) */
  oneWayRoadKm: number;
  /** Estimated one-way peak commute duration in minutes (0 or null when remote/unavailable) */
  oneWayDurationMin?: number | null;
  /** Baseline off-peak one-way route duration in minutes (for disclosure) */
  baselineDurationMin?: number | null;
  /** Selected transportation mode */
  transportMode: TransportMode;
  /** Office attendance days per week (0..7) */
  officeDaysPerWeek: number;
  /** Optional override for working weeks per month (defaults to 4.33) */
  workingWeeksPerMonth?: number;
  /** Optional configurable mode assumptions */
  assumptions?: Partial<CommuteAssumptions> | null;
  /** Optional explicit user-entered monthly transportation budget override (takes precedence, never auto-scaled) */
  manualMonthlyOverride?: number;
  /** Route data source label */
  routeSource?: string;
  /** Whether route is modeled fallback rather than resolved OSRM/snapshot */
  isModeledFallback?: boolean;
  /** Whether attendance came from an inferred legacy default */
  isLegacyDefaultAttendance?: boolean;
  /** Whether calculation used legacy pre-Phase-2C formula */
  isLegacyEstimate?: boolean;
  /** Explicit extra fixed monthly transport cost (optional caller extension) */
  extraFixedMonthlyCost?: number;
}

export interface CommuteCostComponent {
  label: string;
  amount: number;
  type: 'fixed' | 'variable';
  detail?: string;
}

export interface CommuteCalculationResult {
  modelVersion: string;
  transportMode: TransportMode;
  officeDaysPerWeek: number;
  workingWeeksPerMonth: number;
  isFullyRemote: boolean;
  isLegacyDefaultAttendance: boolean;
  isLegacyEstimate: boolean;

  // Spatial / trip volume metrics
  oneWayRoadKm: number;
  oneWayDurationMin: number | null;
  baselineDurationMin: number | null;
  durationApplicable: boolean;
  monthlyOfficeDays: number;
  monthlyCommuteTrips: number;
  monthlyCommuteDistanceKm: number;

  // Cost breakdown (always separated into fixed vs variable)
  fixedMonthlyCost: number;
  variableMonthlyCost: number;
  calculatedMonthlyTotal: number;

  // Effective cost after respecting optional manual budget override
  isManualOverride: boolean;
  manualOverrideAmount: number | null;
  totalMonthlyCost: number;

  // Itemized lines for transparent disclosure
  components: CommuteCostComponent[];
  assumptionsUsed: CommuteAssumptions;
  disclosureNotes: string[];

  // Route provenance
  routeSource: string;
  isModeledFallback: boolean;
  modeSpecificRoutingNote: string;
}

export const MODELED_ROAD_FACTOR = 1.38;
export const MODELED_BASELINE_MIN_PER_KM = 2.2;
export const MODELED_MIN_BASELINE_MINUTES = 10;
export const MODELED_FALLBACK_PEAK_MULTIPLIER = 1.55;

/**
 * Single shared modeled fallback commute estimator used across commuteCalculator,
 * financialCore, estimateExpenses, and calculateNeighbourhoods so all consumers
 * display identical modeled fallback distance, free-flow baseline, and peak duration.
 */
export function estimateModeledCommuteFromStraightLine(straightLineKm: number): {
  straightLineKm: number;
  roadKm: number;
  baselineMin: number;
  peakMin: number;
} {
  const safeStraight =
    typeof straightLineKm === 'number' && Number.isFinite(straightLineKm) && straightLineKm >= 0
      ? straightLineKm
      : 0;
  const roadKm = +(safeStraight * MODELED_ROAD_FACTOR).toFixed(1);
  if (roadKm === 0) {
    return { straightLineKm: safeStraight, roadKm: 0, baselineMin: 0, peakMin: 0 };
  }
  const baselineMin = Math.max(
    MODELED_MIN_BASELINE_MINUTES,
    Math.round(roadKm * MODELED_BASELINE_MIN_PER_KM)
  );
  const peakMin = Math.round(baselineMin * MODELED_FALLBACK_PEAK_MULTIPLIER);
  return { straightLineKm: safeStraight, roadKm, baselineMin, peakMin };
}

export function estimateModeledCommuteFromRoadKm(roadKmInput: number): {
  roadKm: number;
  baselineMin: number;
  peakMin: number;
} {
  const roadKm =
    typeof roadKmInput === 'number' && Number.isFinite(roadKmInput) && roadKmInput >= 0
      ? +roadKmInput.toFixed(1)
      : 0;
  if (roadKm === 0) {
    return { roadKm: 0, baselineMin: 0, peakMin: 0 };
  }
  const baselineMin = Math.max(
    MODELED_MIN_BASELINE_MINUTES,
    Math.round(roadKm * MODELED_BASELINE_MIN_PER_KM)
  );
  const peakMin = Math.round(baselineMin * MODELED_FALLBACK_PEAK_MULTIPLIER);
  return { roadKm, baselineMin, peakMin };
}

export interface CommuteAssumptionBounds {
  min: number;
  max: number;
  label: string;
}

export const COMMUTE_ASSUMPTION_LIMITS: Record<keyof CommuteAssumptions, CommuteAssumptionBounds> = {
  workingWeeksPerMonth: { min: 1, max: 5, label: 'Working weeks per month' },
  publicBaseFarePerTrip: { min: 0, max: 500, label: 'Public transit base fare' },
  publicFarePerKm: { min: 0, max: 50, label: 'Public transit fare per km' },
  publicMonthlyPassCost: { min: 0, max: 20000, label: 'Public monthly pass cost' },
  twoWheelerFuelPricePerLitre: { min: 1, max: 500, label: 'Two-wheeler fuel price' },
  twoWheelerMileageKmPerLitre: { min: 5, max: 150, label: 'Two-wheeler mileage' },
  twoWheelerMaintenancePerKm: { min: 0, max: 20, label: 'Two-wheeler maintenance per km' },
  twoWheelerMonthlyParking: { min: 0, max: 15000, label: 'Two-wheeler monthly parking' },
  twoWheelerFixedOwnershipMonthly: { min: 0, max: 50000, label: 'Two-wheeler fixed ownership cost' },
  carFuelPricePerLitre: { min: 1, max: 500, label: 'Car fuel price' },
  carMileageKmPerLitre: { min: 3, max: 60, label: 'Car mileage' },
  carMaintenancePerKm: { min: 0, max: 30, label: 'Car maintenance per km' },
  carParkingAndTollsPerDay: { min: 0, max: 2000, label: 'Car parking & tolls per day' },
  carFixedOwnershipMonthly: { min: 0, max: 100000, label: 'Car fixed ownership cost' },
  cabBaseFarePerTrip: { min: 0, max: 500, label: 'Cab base fare' },
  cabFarePerKm: { min: 0, max: 200, label: 'Cab fare per km' },
  comboPublicSharePct: { min: 0, max: 100, label: 'Public transit share (%)' },
};

export interface CommuteInputValidationResult {
  valid: boolean;
  value: number | null;
  error: string | null;
}

/**
 * Validates an active user commute assumption input without silently clamping.
 * Preserves legitimate zero values where min === 0 and rejects NaN, Infinity, or out-of-range inputs.
 */
export function parseCommuteAssumptionInput(
  key: keyof CommuteAssumptions,
  raw: string | number
): CommuteInputValidationResult {
  const bounds = COMMUTE_ASSUMPTION_LIMITS[key];
  const str = typeof raw === 'string' ? raw.trim() : String(raw);
  if (str === '') {
    return { valid: false, value: null, error: `${bounds.label} is required (${bounds.min}–${bounds.max}).` };
  }
  const num = Number(str);
  if (!Number.isFinite(num)) {
    return { valid: false, value: null, error: `Enter a finite number for ${bounds.label.toLowerCase()}.` };
  }
  if (num < bounds.min || num > bounds.max) {
    return {
      valid: false,
      value: null,
      error: `${bounds.label} must be between ${bounds.min} and ${bounds.max}.`,
    };
  }
  return { valid: true, value: num, error: null };
}

function clampFinite(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function normalizeOfficeDays(value: unknown, fallback = LEGACY_INFERRED_OFFICE_DAYS): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(7, Math.max(0, Math.round(value)));
}

/**
 * Defensive sanitisation for historical/persisted commute assumptions.
 * Active UI inputs must use `parseCommuteAssumptionInput` so invalid values are rejected inline.
 */
export function normalizeCommuteAssumptions(
  input?: Partial<CommuteAssumptions> | null
): CommuteAssumptions {
  const b = DEFAULT_COMMUTE_ASSUMPTIONS;
  if (!input) return { ...b };
  return {
    workingWeeksPerMonth: clampFinite(input.workingWeeksPerMonth, 1, 5, b.workingWeeksPerMonth),
    publicBaseFarePerTrip: clampFinite(input.publicBaseFarePerTrip, 0, 500, b.publicBaseFarePerTrip),
    publicFarePerKm: clampFinite(input.publicFarePerKm, 0, 50, b.publicFarePerKm),
    publicMonthlyPassCost: clampFinite(input.publicMonthlyPassCost, 0, 20000, b.publicMonthlyPassCost),
    twoWheelerFuelPricePerLitre: clampFinite(
      input.twoWheelerFuelPricePerLitre,
      1,
      500,
      b.twoWheelerFuelPricePerLitre
    ),
    twoWheelerMileageKmPerLitre: clampFinite(
      input.twoWheelerMileageKmPerLitre,
      5,
      150,
      b.twoWheelerMileageKmPerLitre
    ),
    twoWheelerMaintenancePerKm: clampFinite(
      input.twoWheelerMaintenancePerKm,
      0,
      20,
      b.twoWheelerMaintenancePerKm
    ),
    twoWheelerMonthlyParking: clampFinite(
      input.twoWheelerMonthlyParking,
      0,
      15000,
      b.twoWheelerMonthlyParking
    ),
    twoWheelerFixedOwnershipMonthly: clampFinite(
      input.twoWheelerFixedOwnershipMonthly,
      0,
      50000,
      b.twoWheelerFixedOwnershipMonthly
    ),
    carFuelPricePerLitre: clampFinite(input.carFuelPricePerLitre, 1, 500, b.carFuelPricePerLitre),
    carMileageKmPerLitre: clampFinite(input.carMileageKmPerLitre, 3, 60, b.carMileageKmPerLitre),
    carMaintenancePerKm: clampFinite(input.carMaintenancePerKm, 0, 30, b.carMaintenancePerKm),
    carParkingAndTollsPerDay: clampFinite(
      input.carParkingAndTollsPerDay,
      0,
      2000,
      b.carParkingAndTollsPerDay
    ),
    carFixedOwnershipMonthly: clampFinite(
      input.carFixedOwnershipMonthly,
      0,
      100000,
      b.carFixedOwnershipMonthly
    ),
    cabBaseFarePerTrip: clampFinite(input.cabBaseFarePerTrip, 0, 500, b.cabBaseFarePerTrip),
    cabFarePerKm: clampFinite(input.cabFarePerKm, 0, 200, b.cabFarePerKm),
    comboPublicSharePct: clampFinite(input.comboPublicSharePct, 0, 100, b.comboPublicSharePct),
  };
}

export function areCommuteAssumptionsEqual(
  a?: Partial<CommuteAssumptions> | null,
  b?: Partial<CommuteAssumptions> | null
): boolean {
  const na = normalizeCommuteAssumptions(a);
  const nb = normalizeCommuteAssumptions(b);
  return (Object.keys(na) as Array<keyof CommuteAssumptions>).every((k) => na[k] === nb[k]);
}

export function formatOfficeAttendanceLabel(
  days: number,
  options: { short?: boolean; isLegacyDefault?: boolean } = {}
): string {
  const d = normalizeOfficeDays(days, 0);
  const suffix = options.isLegacyDefault ? ' (legacy default)' : '';
  if (d === 0) return `Fully remote${suffix}`;
  if (d === 5) return options.short ? `5 days / week${suffix}` : `Office-based (5 days / week)${suffix}`;
  if (d === 1) return `1 day / week${suffix}`;
  return `${d} days / week${suffix}`;
}

export function getModeSpecificRoutingNote(mode: TransportMode): string {
  if (mode === 'car') {
    return 'Uses road driving route geometry; peak-hour duration is a modeled multiplier, not live traffic.';
  }
  if (mode === 'two') {
    return 'Approximated from driving road route geometry (dedicated two-wheeler lanes/shortcuts not modeled).';
  }
  if (mode === 'cab') {
    return 'Uses road driving route geometry; live surge pricing and real-time traffic are not modeled.';
  }
  if (mode === 'pub') {
    return 'Approximated from driving road route geometry (dedicated metro/bus timetables and transfers not modeled).';
  }
  return 'Approximated from driving road route geometry for the mixed transit + cab/auto split.';
}

/**
 * Legacy pre-Phase-2C transportation cost formula preserved ONLY for reading
 * untouched historical saved assessments without silent recalculation.
 */
export function computeLegacyTransportMonthly(
  transportMode: TransportMode,
  roadKm: number
): number {
  const rd = Math.max(0, Number.isFinite(roadKm) ? roadKm : 0);
  const pub = 800 + rd * 60;
  const cab = rd * 616;
  const raw = {
    pub,
    two: 1500 + rd * 70,
    car: 5000 + rd * 150,
    cab,
    combo: 0.55 * pub + 0.45 * cab,
  }[transportMode];
  return Math.round(raw ?? pub);
}

/**
 * Resolves the active baseline office attendance days for a state snapshot,
 * distinguishing explicit user choice from inferred legacy defaults.
 */
export function resolveOfficeAttendance(state: Partial<RelocationState>): {
  officeDaysPerWeek: number;
  isLegacyDefaultAttendance: boolean;
} {
  if (
    typeof state.officeDaysPerWeek === 'number' &&
    Number.isFinite(state.officeDaysPerWeek) &&
    state.officeDaysPerWeek >= 0 &&
    state.officeDaysPerWeek <= 7
  ) {
    return {
      officeDaysPerWeek: Math.round(state.officeDaysPerWeek),
      isLegacyDefaultAttendance: false,
    };
  }
  return {
    officeDaysPerWeek: LEGACY_INFERRED_OFFICE_DAYS,
    isLegacyDefaultAttendance: true,
  };
}

/**
 * Centralised transportation expense calculation engine.
 * - Strictly separates fixed monthly costs from trip/distance-based variable costs.
 * - Never scales fixed costs or user-entered manual overrides with office attendance.
 * - Zero attendance (fully remote) always produces 0 office trips, 0 commute km, and ₹0 variable office commute cost.
 */
export function calculateCommuteCosts(
  input: CommuteCalculationInput
): CommuteCalculationResult {
  const assumptions = normalizeCommuteAssumptions(input.assumptions);
  const workingWeeksPerMonth = clampFinite(
    input.workingWeeksPerMonth ?? assumptions.workingWeeksPerMonth,
    1,
    5,
    DEFAULT_WORKING_WEEKS_PER_MONTH
  );
  const effectiveAssumptions: CommuteAssumptions = {
    ...assumptions,
    workingWeeksPerMonth,
  };

  const roadKm =
    typeof input.oneWayRoadKm === 'number' && Number.isFinite(input.oneWayRoadKm) && input.oneWayRoadKm > 0
      ? +input.oneWayRoadKm.toFixed(1)
      : 0;
  const officeDaysPerWeek = normalizeOfficeDays(input.officeDaysPerWeek, 0);
  const isFullyRemote = officeDaysPerWeek === 0;
  const monthlyOfficeDays = +(officeDaysPerWeek * workingWeeksPerMonth).toFixed(2);
  const monthlyCommuteTrips = isFullyRemote ? 0 : +(monthlyOfficeDays * 2).toFixed(2);
  const monthlyCommuteDistanceKm =
    isFullyRemote || roadKm <= 0 ? 0 : +(roadKm * monthlyCommuteTrips).toFixed(1);

  const extraFixed =
    typeof input.extraFixedMonthlyCost === 'number' &&
    Number.isFinite(input.extraFixedMonthlyCost) &&
    input.extraFixedMonthlyCost > 0
      ? Math.round(input.extraFixedMonthlyCost)
      : 0;

  const components: CommuteCostComponent[] = [];
  const disclosureNotes: string[] = [
    'All fare, fuel, mileage, maintenance, and parking figures are configurable planning assumptions (not verified live rates).',
  ];

  let fixedMonthlyCost = extraFixed;
  let variableMonthlyCost = 0;

  const mode = input.transportMode;
  const isZeroDistance = roadKm === 0 && !isFullyRemote;

  if (isFullyRemote) {
    disclosureNotes.push(
      'Fully remote arrangement: office commute trips, distance, and variable office commute costs are ₹0. Personal travel is separate.'
    );
  }
  if (isZeroDistance) {
    disclosureNotes.push(
      'One-way distance is 0 km: variable office commute cost is ₹0; fixed pass or ownership costs remain unchanged.'
    );
  }

  if (mode === 'pub') {
    const passCost = Math.round(effectiveAssumptions.publicMonthlyPassCost);
    fixedMonthlyCost += passCost;
    if (passCost > 0) {
      components.push({
        label: 'Monthly transit pass',
        amount: passCost,
        type: 'fixed',
        detail: 'Fixed pass — does not scale with office attendance',
      });
    }

    const perTripFare =
      passCost > 0 || isZeroDistance
        ? 0
        : effectiveAssumptions.publicBaseFarePerTrip + roadKm * effectiveAssumptions.publicFarePerKm;
    const varFare = Math.round(monthlyCommuteTrips * perTripFare);
    variableMonthlyCost += varFare;
    components.push({
      label: passCost > 0 ? 'Per-trip fares (covered by pass)' : 'Estimated transit fares',
      amount: varFare,
      type: 'variable',
      detail:
        passCost > 0
          ? 'Covered by monthly pass'
          : isFullyRemote
          ? '0 office trips'
          : `${monthlyCommuteTrips.toFixed(1)} trips × ₹${perTripFare.toFixed(0)} est. fare`,
    });
    disclosureNotes.push(
      'Public transit fares vary by city, operator, and feeder transfers; treat as estimates unless verified.'
    );
  } else if (mode === 'two') {
    const fuelCostPerKm =
      effectiveAssumptions.twoWheelerFuelPricePerLitre /
      effectiveAssumptions.twoWheelerMileageKmPerLitre;
    const fuelCost = Math.round(monthlyCommuteDistanceKm * fuelCostPerKm);
    const maintenanceCost = Math.round(
      monthlyCommuteDistanceKm * effectiveAssumptions.twoWheelerMaintenancePerKm
    );
    const parkingFixed = Math.round(effectiveAssumptions.twoWheelerMonthlyParking);
    const ownershipFixed = Math.round(effectiveAssumptions.twoWheelerFixedOwnershipMonthly);

    variableMonthlyCost += fuelCost + maintenanceCost;
    fixedMonthlyCost += parkingFixed + ownershipFixed;

    components.push({
      label: 'Fuel (two-wheeler)',
      amount: fuelCost,
      type: 'variable',
      detail: `${monthlyCommuteDistanceKm} km @ ₹${effectiveAssumptions.twoWheelerFuelPricePerLitre}/L, ${effectiveAssumptions.twoWheelerMileageKmPerLitre} km/L`,
    });
    components.push({
      label: 'Distance-based maintenance',
      amount: maintenanceCost,
      type: 'variable',
      detail: `${monthlyCommuteDistanceKm} km × ₹${effectiveAssumptions.twoWheelerMaintenancePerKm}/km`,
    });
    if (parkingFixed > 0) {
      components.push({
        label: 'Monthly parking',
        amount: parkingFixed,
        type: 'fixed',
        detail: 'Fixed monthly parking cost',
      });
    }
    if (ownershipFixed > 0) {
      components.push({
        label: 'Fixed ownership expenses (excl. EMI)',
        amount: ownershipFixed,
        type: 'fixed',
        detail: 'Insurance / routine upkeep; vehicle loan EMIs belong in financial commitments',
      });
    }
    disclosureNotes.push(
      'Vehicle loan EMIs are NOT included here to avoid double-counting with monthly financial commitments.'
    );
  } else if (mode === 'car') {
    const fuelCostPerKm =
      effectiveAssumptions.carFuelPricePerLitre / effectiveAssumptions.carMileageKmPerLitre;
    const fuelCost = Math.round(monthlyCommuteDistanceKm * fuelCostPerKm);
    const maintenanceCost = Math.round(
      monthlyCommuteDistanceKm * effectiveAssumptions.carMaintenancePerKm
    );
    const parkingAndTolls = isFullyRemote
      ? 0
      : Math.round(monthlyOfficeDays * effectiveAssumptions.carParkingAndTollsPerDay);
    const ownershipFixed = Math.round(effectiveAssumptions.carFixedOwnershipMonthly);

    variableMonthlyCost += fuelCost + maintenanceCost + parkingAndTolls;
    fixedMonthlyCost += ownershipFixed;

    components.push({
      label: 'Fuel (personal car)',
      amount: fuelCost,
      type: 'variable',
      detail: `${monthlyCommuteDistanceKm} km @ ₹${effectiveAssumptions.carFuelPricePerLitre}/L, ${effectiveAssumptions.carMileageKmPerLitre} km/L`,
    });
    components.push({
      label: 'Distance-based maintenance',
      amount: maintenanceCost,
      type: 'variable',
      detail: `${monthlyCommuteDistanceKm} km × ₹${effectiveAssumptions.carMaintenancePerKm}/km`,
    });
    components.push({
      label: 'Parking & tolls (office days)',
      amount: parkingAndTolls,
      type: 'variable',
      detail: isFullyRemote
        ? '0 office days'
        : `${monthlyOfficeDays.toFixed(1)} days × ₹${effectiveAssumptions.carParkingAndTollsPerDay}/day`,
    });
    components.push({
      label: 'Fixed ownership expenses (excl. EMI)',
      amount: ownershipFixed,
      type: 'fixed',
      detail: 'Insurance, PUC & baseline upkeep — persists regardless of office days; excludes loan EMIs',
    });
    disclosureNotes.push(
      'Personal car loan EMIs are excluded here so they are not double-counted against monthly commitments.'
    );
  } else if (mode === 'cab') {
    const perTripFare = isZeroDistance
      ? 0
      : effectiveAssumptions.cabBaseFarePerTrip + roadKm * effectiveAssumptions.cabFarePerKm;
    const varCab = Math.round(monthlyCommuteTrips * perTripFare);
    variableMonthlyCost += varCab;

    components.push({
      label: 'Cab / ride-hailing fares',
      amount: varCab,
      type: 'variable',
      detail: isFullyRemote
        ? '0 office trips'
        : `${monthlyCommuteTrips.toFixed(1)} trips × (₹${effectiveAssumptions.cabBaseFarePerTrip} base + ${roadKm} km × ₹${effectiveAssumptions.cabFarePerKm}/km)`,
    });
    disclosureNotes.push(
      'Surge pricing, rain/peak multipliers, and dynamic wait charges are not modeled.'
    );
  } else {
    // Mixed / Smart Combo: explicit split between public transit and cab/auto feeder
    const pubShare = effectiveAssumptions.comboPublicSharePct / 100;
    const cabShare = 1 - pubShare;
    const passCost = Math.round(effectiveAssumptions.publicMonthlyPassCost);
    fixedMonthlyCost += passCost;
    if (passCost > 0) {
      components.push({
        label: 'Monthly transit pass',
        amount: passCost,
        type: 'fixed',
        detail: 'Fixed pass — does not scale with office attendance',
      });
    }

    const pubTrips = monthlyCommuteTrips * pubShare;
    const cabTrips = monthlyCommuteTrips * cabShare;
    const pubPerTrip =
      passCost > 0 || isZeroDistance
        ? 0
        : effectiveAssumptions.publicBaseFarePerTrip + roadKm * effectiveAssumptions.publicFarePerKm;
    const cabPerTrip = isZeroDistance
      ? 0
      : effectiveAssumptions.cabBaseFarePerTrip + roadKm * effectiveAssumptions.cabFarePerKm;

    const pubCost = Math.round(pubTrips * pubPerTrip);
    const cabCost = Math.round(cabTrips * cabPerTrip);
    variableMonthlyCost += pubCost + cabCost;

    components.push({
      label: `Public transit leg (${effectiveAssumptions.comboPublicSharePct}%)`,
      amount: pubCost,
      type: 'variable',
      detail: isFullyRemote ? '0 office trips' : `${pubTrips.toFixed(1)} trips × ₹${pubPerTrip.toFixed(0)}`,
    });
    components.push({
      label: `Cab / auto leg (${Math.round(cabShare * 100)}%)`,
      amount: cabCost,
      type: 'variable',
      detail: isFullyRemote ? '0 office trips' : `${cabTrips.toFixed(1)} trips × ₹${cabPerTrip.toFixed(0)}`,
    });
    disclosureNotes.push(
      `Mixed mode uses an explicit ${effectiveAssumptions.comboPublicSharePct}% public transit / ${Math.round(
        cabShare * 100
      )}% cab-auto split. Surge pricing is not modeled.`
    );
  }

  if (extraFixed > 0) {
    components.push({
      label: 'Additional fixed transport cost',
      amount: extraFixed,
      type: 'fixed',
    });
  }

  const calculatedMonthlyTotal = input.isLegacyEstimate
    ? computeLegacyTransportMonthly(mode, roadKm)
    : fixedMonthlyCost + variableMonthlyCost;

  const hasValidOverride =
    typeof input.manualMonthlyOverride === 'number' &&
    Number.isFinite(input.manualMonthlyOverride) &&
    input.manualMonthlyOverride >= 0;
  const manualOverrideAmount = hasValidOverride ? Math.round(input.manualMonthlyOverride!) : null;
  const totalMonthlyCost = hasValidOverride ? manualOverrideAmount! : calculatedMonthlyTotal;

  if (input.isLegacyEstimate) {
    disclosureNotes.push(
      'Preserves legacy saved pre-Phase-2C transportation estimate without silent recalculation.'
    );
  }
  if (hasValidOverride) {
    disclosureNotes.push(
      'Using your manually entered monthly transportation budget. Changing office attendance will not silently scale this override.'
    );
  }

  const durationApplicable = !isFullyRemote;
  const oneWayDurationMin =
    !durationApplicable
      ? null
      : typeof input.oneWayDurationMin === 'number' && Number.isFinite(input.oneWayDurationMin)
      ? Math.round(input.oneWayDurationMin)
      : null;
  const baselineDurationMin =
    !durationApplicable
      ? null
      : typeof input.baselineDurationMin === 'number' && Number.isFinite(input.baselineDurationMin)
      ? Math.round(input.baselineDurationMin)
      : null;

  return {
    modelVersion: input.isLegacyEstimate ? 'legacy-commute-v1' : COMMUTE_MODEL_VERSION,
    transportMode: mode,
    officeDaysPerWeek,
    workingWeeksPerMonth,
    isFullyRemote,
    isLegacyDefaultAttendance: Boolean(input.isLegacyDefaultAttendance),
    isLegacyEstimate: Boolean(input.isLegacyEstimate),
    oneWayRoadKm: roadKm,
    oneWayDurationMin,
    baselineDurationMin,
    durationApplicable,
    monthlyOfficeDays,
    monthlyCommuteTrips,
    monthlyCommuteDistanceKm,
    fixedMonthlyCost,
    variableMonthlyCost,
    calculatedMonthlyTotal,
    isManualOverride: hasValidOverride,
    manualOverrideAmount,
    totalMonthlyCost,
    components,
    assumptionsUsed: effectiveAssumptions,
    disclosureNotes,
    routeSource: input.routeSource || 'Modeled fallback estimate',
    isModeledFallback: input.isModeledFallback ?? true,
    modeSpecificRoutingNote: getModeSpecificRoutingNote(mode),
  };
}
