import {
  AccommodationType,
  CityData,
  CityKey,
  EstimationResult,
  ExpenseBreakdown,
  ExpenseCategory,
  FoodHabit,
  LifestyleTier,
  LocalityBadge,
  MovingCostBreakdown,
  PropertyType,
  RelocationState,
  RelocationVerdict,
  ScoreBreakdown,
  ScoredNeighbourhood,
  ScoringWeights,
  SortPriority,
  TransitData,
  TransportMode,
  VerdictPillar,
  WorkplaceHub,
} from '../types';
import { RouteInfo, computeStraightLineKm } from '../services/routingService';
import {
  DEFAULT_SALARY_ASSUMPTIONS,
  SALARY_FINANCIAL_YEAR,
  SALARY_MODEL_VERSION,
  resolveAuthoritativeSalary,
} from '../services/salaryCalculator';
import {
  COMMUTE_MODEL_VERSION,
  DEFAULT_COMMUTE_ASSUMPTIONS,
  calculateCommuteCosts,
  resolveOfficeAttendance,
} from '../services/commuteCalculator';
import {
  computeFinancialCore,
  formatDisplayRate,
  resolveCommuteMetrics,
  routeInfoFromSnapshot,
  sanitizeExpenseOverrides,
  sanitizeMovingOverrides,
} from '../services/financialCore';
import {
  BASE_RENT_BENCHMARKS,
  BENCHMARK_LAST_REVIEWED,
  BENCHMARK_VERSION,
  PLANNING_ESTIMATE_SOURCE_LABEL,
} from './benchmarks';
import {
  DEFAULT_ACCOMMODATION_INCLUSIONS,
  calculateLivingExpenses,
  calculateSymmetricMovingCosts,
} from '../services/expenseCalculator';

export const DEFAULT_SCORING_WEIGHTS: ScoringWeights = {
  affordability: 0.40,
  commute: 0.30,
  savings: 0.20,
  lifestyle: 0.10,
};

export const STEPS = [
  'LOCATION',
  'SALARY',
  'NEIGHBOURHOODS',
  'LIFESTYLE',
  'ANALYSIS',
  'BLUEPRINT',
] as const;

// Base rents across 5 accommodation tiers (configured planning estimates, not live market quotes):
// [PG base, Shared room, Private room, 1 BHK, 2 BHK]
export const BASE: Record<string, number[]> = { ...BASE_RENT_BENCHMARKS };

// Rich, extensible multi-city catalog supporting immediate addition of any Indian metropolis
export const CITIES: Record<string, CityData> = {
  blr: {
    key: 'blr',
    name: 'Bengaluru',
    stateName: 'Karnataka',
    center: [12.9716, 77.5946],
    depositMonthsRange: [6, 10],
    defaultDepositMonths: 8,
    standardBrokerageMonths: 1,
    acMonthlyModifier: 1500,
    description: 'India\'s tech capital with premier engineering clusters, moderate climate, commonly 6–10 month upfront deposit customs (not legally mandated) and corridor traffic.',
    sourceName: PLANNING_ESTIMATE_SOURCE_LABEL,
    lastUpdated: BENCHMARK_LAST_REVIEWED,
    hubs: [
      ['Outer Ring Road · Bellandur', 12.9387, 77.722],
      ['Whitefield · ITPL', 12.9698, 77.75],
      ['Electronic City', 12.8452, 77.6602],
      ['Manyata Tech Park', 13.045, 77.62],
      ['MG Road / CBD', 12.9756, 77.6068],
      ['Bagmane Tech Park', 12.978, 77.66],
    ],
    areas: [
      ['Whitefield', 12.9698, 77.75, 1.0],
      ['Brookefield', 12.966, 77.716, 1.0],
      ['Marathahalli', 12.9569, 77.7011, 1.1],
      ['Bellandur', 12.926, 77.6762, 1.35],
      ['Sarjapur Road', 12.9068, 77.697, 1.2],
      ['HSR Layout', 12.9116, 77.6389, 1.4],
      ['Koramangala', 12.9352, 77.6245, 1.7],
      ['Indiranagar', 12.9784, 77.6408, 1.75],
      ['Electronic City', 12.8452, 77.6602, 0.8],
      ['Hebbal', 13.0358, 77.597, 1.0],
      ['Yelahanka', 13.1007, 77.5963, 0.8],
      ['Mahadevapura', 12.991, 77.696, 1.0],
      ['Outer Ring Road', 12.9387, 77.722, 1.3],
      ['MG Road', 12.9756, 77.6068, 1.9],
    ],
  },
  ncr: {
    key: 'ncr',
    name: 'Delhi NCR',
    stateName: 'Delhi / Haryana / UP',
    center: [28.57, 77.18],
    depositMonthsRange: [2, 3],
    defaultDepositMonths: 2,
    standardBrokerageMonths: 1,
    acMonthlyModifier: 6500,
    description: 'Fast-paced corporate and financial hub with expressways, extensive Metro reach, flexible 2–3 month deposit norms (statutory 2-mo cap in UP/Noida), and notable summer AC electricity loads.',
    sourceName: PLANNING_ESTIMATE_SOURCE_LABEL,
    lastUpdated: BENCHMARK_LAST_REVIEWED,
    hubs: [
      ['Cyber City · Gurugram', 28.495, 77.089],
      ['Golf Course Road · Gurugram', 28.443, 77.101],
      ['Udyog Vihar · Gurugram', 28.5035, 77.079],
      ['Noida Sector 62', 28.627, 77.365],
      ['Noida Sector 18', 28.57, 77.322],
      ['Connaught Place · Delhi', 28.6315, 77.2167],
      ['Aerocity · Delhi', 28.551, 77.121],
    ],
    areas: [
      ['Cyber City · Gurugram', 28.495, 77.089, 1.7],
      ['Golf Course Road · Gurugram', 28.443, 77.101, 2.0],
      ['Sector 56 · Gurugram', 28.424, 77.106, 1.4],
      ['Udyog Vihar · Gurugram', 28.5035, 77.079, 1.2],
      ['Sohna Road · Gurugram', 28.41, 77.042, 1.0],
      ['Dwarka · Delhi', 28.5921, 77.046, 0.9],
      ['Saket · South Delhi', 28.5245, 77.2066, 1.5],
      ['Vasant Kunj · Delhi', 28.52, 77.159, 1.6],
      ['Connaught Place · Delhi', 28.6315, 77.2167, 2.0],
      ['Sector 62 · Noida', 28.627, 77.365, 1.0],
      ['Sector 18 · Noida', 28.57, 77.322, 1.3],
      ['Sector 137 · Noida', 28.509, 77.4, 0.8],
      ['Sector 50 · Noida', 28.572, 77.365, 1.1],
    ],
  },
  bom: {
    key: 'bom',
    name: 'Mumbai MMR',
    stateName: 'Maharashtra',
    center: [19.076, 72.8777],
    depositMonthsRange: [6, 10],
    defaultDepositMonths: 6,
    standardBrokerageMonths: 1,
    acMonthlyModifier: 3500,
    description: 'Financial capital with coastal energy, local train lifelines, high residential rentals, and compact space standards. Planning deposit default is 6 mo (actual agreements commonly range 2–6+ mo).',
    sourceName: PLANNING_ESTIMATE_SOURCE_LABEL,
    lastUpdated: BENCHMARK_LAST_REVIEWED,
    hubs: [
      ['Bandra-Kurla Complex (BKC)', 19.0665, 72.8688],
      ['Lower Parel / Worli', 18.995, 72.825],
      ['Andheri East · SEEPZ', 19.1197, 72.875],
      ['Powai Tech Corridor', 19.1176, 72.906],
      ['Mindspace · Malad', 19.182, 72.836],
      ['Thane Corporate Hub', 19.2183, 72.9781],
    ],
    areas: [
      ['BKC / Bandra East', 19.0665, 72.8688, 1.9],
      ['Lower Parel', 18.995, 72.825, 2.1],
      ['Andheri West', 19.135, 72.829, 1.6],
      ['Andheri East', 19.1197, 72.875, 1.3],
      ['Powai', 19.1176, 72.906, 1.5],
      ['Goregaon East', 19.1663, 72.8596, 1.2],
      ['Malad West', 19.186, 72.848, 1.1],
      ['Thane West', 19.2183, 72.9781, 0.85],
    ],
  },
  pun: {
    key: 'pun',
    name: 'Pune',
    stateName: 'Maharashtra',
    center: [18.5204, 73.8567],
    depositMonthsRange: [2, 4],
    defaultDepositMonths: 3,
    standardBrokerageMonths: 1,
    acMonthlyModifier: 1800,
    description: 'Vibrant education and software hub with pleasant plateau weather, commonly 2–4 month deposit planning assumptions, and IT townships in East and West corridors.',
    sourceName: PLANNING_ESTIMATE_SOURCE_LABEL,
    lastUpdated: BENCHMARK_LAST_REVIEWED,
    hubs: [
      ['Hinjewadi Phase 1 / Quadron', 18.5913, 73.7389],
      ['Kharadi · EON IT Park', 18.552, 73.945],
      ['Magarpatta City', 18.5135, 73.929],
      ['Baner · Balewadi High Street', 18.563, 73.784],
      ['Viman Nagar · Business Bay', 18.5679, 73.9143],
    ],
    areas: [
      ['Wakad', 18.5987, 73.7684, 1.0],
      ['Hinjewadi', 18.5913, 73.7389, 0.9],
      ['Baner', 18.563, 73.784, 1.25],
      ['Aundh', 18.558, 73.807, 1.3],
      ['Viman Nagar', 18.5679, 73.9143, 1.3],
      ['Kharadi', 18.552, 73.945, 1.1],
      ['Magarpatta City', 18.5135, 73.929, 1.2],
      ['Kothrud', 18.5074, 73.8077, 1.1],
    ],
  },
  hyd: {
    key: 'hyd',
    name: 'Hyderabad',
    stateName: 'Telangana',
    center: [17.385, 78.4867],
    depositMonthsRange: [2, 3],
    defaultDepositMonths: 2,
    standardBrokerageMonths: 0.5,
    acMonthlyModifier: 3000,
    description: 'Rapidly growing tech powerhouse with wide arterial ring roads, high-rise gated communities, generous living space, and common 2–3 month deposit planning assumptions.',
    sourceName: PLANNING_ESTIMATE_SOURCE_LABEL,
    lastUpdated: BENCHMARK_LAST_REVIEWED,
    hubs: [
      ['HITEC City · Cyber Towers', 17.4475, 78.3762],
      ['Gachibowli · Wipro Circle', 17.4401, 78.3489],
      ['Financial District · Nanakramguda', 17.414, 78.343],
      ['Madhapur IT Corridor', 17.4483, 78.3915],
      ['Kondapur Tech Hub', 17.464, 78.358],
    ],
    areas: [
      ['Gachibowli', 17.4401, 78.3489, 1.15],
      ['Madhapur', 17.4483, 78.3915, 1.25],
      ['Kondapur', 17.464, 78.358, 1.1],
      ['Nanakramguda', 17.414, 78.343, 1.2],
      ['Jubilee Hills', 17.4319, 78.4073, 1.7],
      ['Banjara Hills', 17.4156, 78.4357, 1.6],
      ['Kukatpally', 17.4938, 78.4018, 0.9],
      ['Tellapur', 17.472, 78.298, 0.85],
    ],
  },
  che: {
    key: 'che',
    name: 'Chennai',
    stateName: 'Tamil Nadu',
    center: [13.0827, 80.2707],
    depositMonthsRange: [4, 6],
    defaultDepositMonths: 5,
    standardBrokerageMonths: 1,
    acMonthlyModifier: 4000,
    description: 'Major SaaS, automotive, and deep tech capital along the OMR corridor with metro reach and moderate living expenses. TN Tenancy Act sets a 3-mo default deposit unless agreed otherwise.',
    sourceName: PLANNING_ESTIMATE_SOURCE_LABEL,
    lastUpdated: BENCHMARK_LAST_REVIEWED,
    hubs: [
      ['OMR · Tidel Park', 12.9897, 80.2483],
      ['Sholinganallur Junction', 12.901, 80.227],
      ['Guindy Industrial Estate', 13.0067, 80.2026],
      ['Siruseri SIPCOT Tech Park', 12.825, 80.222],
      ['Ambattur Industrial Estate', 13.097, 80.162],
    ],
    areas: [
      ['Thoraipakkam · OMR', 12.935, 80.237, 1.0],
      ['Sholinganallur · OMR', 12.901, 80.227, 0.95],
      ['Perungudi', 12.965, 80.243, 1.1],
      ['Adyar', 13.0012, 80.2565, 1.5],
      ['Velachery', 12.9815, 80.218, 1.15],
      ['Anna Nagar', 13.085, 80.21, 1.4],
      ['Medavakkam', 12.918, 80.192, 0.85],
    ],
  },
};

// Key Metro and Transit Stations across Indian hubs
export const TRANSIT_STATIONS: Record<string, TransitData[]> = {
  blr: [
    ['Whitefield (Kadugodi) Metro', 12.9955, 77.7577],
    ['Baiyappanahalli Metro', 12.9907, 77.6523],
    ['Indiranagar Metro', 12.9783, 77.6386],
    ['MG Road Metro', 12.9756, 77.6068],
    ['Silk Board Metro (Upcoming)', 12.9174, 77.6238],
  ],
  ncr: [
    ['Rajiv Chowk Metro', 28.6328, 77.2197],
    ['HUDA City Centre Metro', 28.4592, 77.0724],
    ['Sikanderpur Metro', 28.4817, 77.0934],
    ['Noida Sector 18 Metro', 28.5707, 77.3262],
    ['Noida Sector 62 Metro', 28.6271, 77.3722],
    ['Dwarka Sector 21 Metro', 28.5523, 77.0584],
    ['Saket Metro', 28.5206, 77.2013],
  ],
  bom: [
    ['Ghatkopar Metro', 19.086, 72.908],
    ['Andheri Metro / Railway', 19.1197, 72.8464],
    ['BKC Metro (Line 3)', 19.0665, 72.8688],
    ['Lower Parel Monorail', 18.995, 72.825],
  ],
  pun: [
    ['Hinjewadi Metro (Line 3)', 18.5913, 73.7389],
    ['Shivajinagar Metro', 18.5314, 73.8446],
    ['Kalyani Nagar Metro', 18.547, 73.903],
    ['Civil Court Interchange', 18.528, 73.856],
  ],
  hyd: [
    ['HITEC City Metro', 17.4475, 78.3762],
    ['Raidurg Metro', 17.4418, 78.378],
    ['Ameerpet Interchange', 17.4375, 78.4483],
    ['Miyapur Metro', 17.4968, 78.3547],
  ],
  che: [
    ['Guindy Metro', 13.0067, 80.2026],
    ['Chennai Central Metro', 13.0827, 80.2755],
    ['Airport Metro', 12.981, 80.163],
    ['Koyambedu Metro', 13.0732, 80.1943],
  ],
};

// Property mapping: [Label, Accommodation category, Base index (0-4), Multiplier]
export const PROPERTIES: Record<
  PropertyType,
  [string, AccommodationType, number, number]
> = {
  studio: ['Studio Apartment', 'alone', 3, 0.8],
  b1: ['1 BHK Independent', 'alone', 3, 1.0],
  b2: ['2 BHK Gated Community', 'alone', 4, 1.0],
  pr: ['Private Room in 3BHK', 'share', 2, 1.0],
  sr: ['Shared Bedroom in 2BHK', 'share', 1, 1.0],
  s2: ['Shared 2 BHK Flat', 'share', 4, 0.5],
  pg1: ['PG Single Occupancy', 'pg', 0, 1.0],
  pg2: ['PG Double Sharing', 'pg', 0, 0.7],
  pg3: ['PG Triple Sharing', 'pg', 0, 0.55],
};

export const ACCOMMODATIONS: Record<AccommodationType, string> = {
  alone: 'Living independently (Private Flat/Studio)',
  share: 'Sharing a flat with roommates',
  pg: 'Paying Guest (PG / Co-living)',
};

export const FOOD_HABITS: Record<FoodHabit, string> = {
  cook: 'Mostly cooking at home / Cook hired',
  mix: 'Mix of home cooking & casual dining',
  out: 'Predominantly dining out / Swiggy-Zomato',
};

export const TRANSPORT_MODES: Record<TransportMode, string> = {
  pub: 'Public transit (Metro / Bus feeder)',
  two: 'Two-wheeler (Bike / Scooter)',
  car: 'Personal Car / Fuel & Tolls',
  cab: 'App Cabs (Uber / Ola / Rapido)',
  combo: 'Smart Combo (Metro + Auto feeder)',
};

export const LIFESTYLE_TIERS: Record<
  LifestyleTier,
  { label: string; desc: string }
> = {
  bud: {
    label: 'Budget-conscious',
    desc: 'Mindful groceries, home-cooked food, frugal leisure activities',
  },
  mod: {
    label: 'Balanced Moderate',
    desc: 'Standard dining, weekend recreation, occasional entertainment',
  },
  comf: {
    label: 'Comfort & Convenience',
    desc: 'Premium groceries, regular dining, ride-hailing convenience',
  },
};

export const EXPENSE_CATEGORIES: Record<ExpenseCategory, string> = {
  rent: 'Housing Rent',
  food: 'Food & Groceries',
  trans: 'Commute & Travel',
  util: 'Utilities (Power / Water)',
  net: 'High-speed Internet & Mobile',
  pers: 'Personal Care & Grooming',
  ent: 'Social & Leisure',
  oth: 'Household & Misc',
};

export const INITIAL_STATE: RelocationState = {
  v: 'land',
  st: 0,
  max: 0,
  tab: 'rep',
  city: 'blr',
  wp: null,
  wpConfirmed: false,
  flowPhase: 'onboarding',
  annualLpa: undefined,
  salaryInputMode: 'estimate_from_ctc',
  manualMonthlyTakeHome: undefined,
  salaryAssumptions: { ...DEFAULT_SALARY_ASSUMPTIONS },
  salaryFinancialYear: SALARY_FINANCIAL_YEAR,
  salaryModelVersion: SALARY_MODEL_VERSION,
  salaryInputsConfirmed: false,
  officeDaysPerWeek: undefined,
  commuteAssumptions: { ...DEFAULT_COMMUTE_ASSUMPTIONS },
  commuteModelVersion: COMMUTE_MODEL_VERSION,
  accommodationInclusions: { ...DEFAULT_ACCOMMODATION_INCLUSIONS },
  benchmarkVersion: BENCHMARK_VERSION,
  sal: 0,
  currentSal: 0,
  currentExpenses: 0,
  tgt: 0,
  tm: 'calc',
  com: 0,
  acc: 'alone',
  prop: 'b1',
  food: 'mix',
  tr: 'combo',
  life: 'mod',
  maxc: 35,
  sel: [],
  ov: {},
  f: { r: '', c: '', a: '', q: '' },
  from: '',
};

export const generateJourneyId = (): string =>
  `journey_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

export const createFreshJourney = (
  overrides: Partial<RelocationState> = {}
): RelocationState => {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  // Backward compatibility: if a caller explicitly passes a legacy stored `sal > 0`
  // without specifying `salaryInputMode` or `salaryModelVersion`, keep it as legacy
  // instead of stamping the FY 2026-27 model version onto old figures.
  const hasExplicitLegacySal =
    typeof overrides.sal === 'number' &&
    overrides.sal > 0 &&
    overrides.salaryInputMode === undefined &&
    overrides.salaryModelVersion === undefined;
  const hasExplicitLegacyCommute =
    overrides.commuteModelVersion === undefined &&
    overrides.officeDaysPerWeek === undefined &&
    hasExplicitLegacySal;
  const hasExplicitLegacyBenchmarks =
    overrides.benchmarkVersion === undefined && hasExplicitLegacySal;

  return {
    ...INITIAL_STATE,
    v: 'step',
    st: 0,
    max: 0,
    tab: 'rep',
    city: 'blr',
    wp: null,
    wpConfirmed: false,
    originSelected: false,
    destinationSelected: false,
    flowPhase: 'onboarding',
    annualLpa: undefined,
    salaryInputMode: hasExplicitLegacySal ? undefined : 'estimate_from_ctc',
    manualMonthlyTakeHome: undefined,
    salaryAssumptions: hasExplicitLegacySal
      ? undefined
      : { ...DEFAULT_SALARY_ASSUMPTIONS },
    salaryFinancialYear: hasExplicitLegacySal ? undefined : SALARY_FINANCIAL_YEAR,
    salaryModelVersion: hasExplicitLegacySal ? undefined : SALARY_MODEL_VERSION,
    salaryInputsConfirmed: false,
    officeDaysPerWeek: undefined,
    commuteAssumptions: hasExplicitLegacyCommute
      ? undefined
      : { ...DEFAULT_COMMUTE_ASSUMPTIONS },
    commuteModelVersion: hasExplicitLegacyCommute ? undefined : COMMUTE_MODEL_VERSION,
    accommodationInclusions: hasExplicitLegacyBenchmarks
      ? undefined
      : { ...DEFAULT_ACCOMMODATION_INCLUSIONS },
    benchmarkVersion: hasExplicitLegacyBenchmarks ? undefined : BENCHMARK_VERSION,
    sal: 0,
    currentSal: 0,
    currentExpenses: 0,
    tgt: 0,
    tm: 'calc',
    com: 0,
    acc: 'alone',
    prop: 'b1',
    food: 'mix',
    tr: 'combo',
    life: 'mod',
    maxc: 35,
    sel: [],
    preferredNeighbourhoodId: null,
    shortlistedIds: [],
    lastDiscoveryStep: undefined,
    ov: {},
    f: { r: '', c: '', a: '', q: '' },
    from: '',
    depositMonthsOverride: undefined,
    brokerageOverride: undefined,
    moversOverride: undefined,
    setupOverride: undefined,
    utilityDepositOverride: undefined,
    travelTransitOverride: undefined,
    availableSavings: undefined,
    investmentReturnRate: undefined,
    appliedScenario: null,
    scenarioInvalidatedNotice: null,
    journeyId: generateJourneyId(),
    savedPlanId: null,
    lastAssessmentStep: 1,
    lastUpdatedAt: nowIso,
    journeyStartedAt: nowMs,
    isCompleted: false,
    ...overrides,
  };
};


// Utilities
export const formatINR = (n: number): string => {
  const rounded = Math.round(n);
  const prefix = rounded < 0 ? '-₹' : '₹';
  return prefix + Math.abs(rounded).toLocaleString('en-IN');
};

export const clamp = (v: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, v));

export const getTarget = (state: RelocationState): number =>
  state.tm === 'target' ? state.tgt : 0;

export const haversineDistance = (
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number => {
  const r = Math.PI / 180;
  const x =
    Math.sin(((lat2 - lat1) * r) / 2) ** 2 +
    Math.cos(lat1 * r) *
      Math.cos(lat2 * r) *
      Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
};

export const calculateRent = (
  city: CityKey,
  areaMultiplier: number,
  prop: PropertyType
): number => {
  const cityKey = BASE[city] ? city : 'blr';
  const baseCategoryIndex = PROPERTIES[prop][2];
  const propMultiplier = PROPERTIES[prop][3];
  return BASE[cityKey][baseCategoryIndex] * areaMultiplier * propMultiplier;
};

export const estimateExpenses = (
  city: CityKey,
  area: [string, number, number, number],
  wp: WorkplaceHub,
  useOverrides: boolean,
  state: RelocationState,
  routeInfo?: RouteInfo | null
): EstimationResult => {
  const cityData = CITIES[city] || CITIES.blr;
  const km = haversineDistance(area[1], area[2], wp.lat, wp.lng);

  // Route distance precedence: 1) valid live routeInfo, 2) matching persisted snapshot, 3) modeled haversine * 1.38
  const persistedMatch =
    state.resolvedRoute &&
    state.resolvedRoute.hasValidRoute &&
    state.resolvedRoute.areaName === area[0] &&
    Number.isFinite(state.resolvedRoute.roadKm)
      ? state.resolvedRoute
      : null;

  const hasValidRouteInfo = Boolean(
    routeInfo &&
      !routeInfo.isFallback &&
      typeof routeInfo.distanceKm === 'number' &&
      Number.isFinite(routeInfo.distanceKm) &&
      routeInfo.distanceKm >= 0
  );

  const rd = hasValidRouteInfo
    ? +(routeInfo!.distanceKm!).toFixed(1)
    : persistedMatch
    ? +persistedMatch.roadKm.toFixed(1)
    : +(km * 1.38).toFixed(1);

  // Traffic congestion calibration by transport mode (used only when no resolved route duration exists)
  const minutesPerKm = {
    pub: 3.2,
    two: 2.2,
    car: 2.9,
    cab: 2.9,
    combo: 2.8,
  }[state.tr];
  const fallbackMin = Math.max(10, Math.round(rd * minutesPerKm + 5));
  const min =
    hasValidRouteInfo && typeof routeInfo?.estimatedPeakDurationMin === 'number'
      ? Math.round(routeInfo.estimatedPeakDurationMin)
      : persistedMatch && Number.isFinite(persistedMatch.peakMin)
      ? Math.round(persistedMatch.peakMin)
      : fallbackMin;

  // Validate manual expense overrides once so manual `trans` budget passes cleanly into commuteCalculator
  const validOverrides =
    useOverrides && state.ov ? sanitizeExpenseOverrides(state.ov).overrides : {};

  // Centralized commute calculation engine (preserves legacy estimate only for untouched legacy plans)
  const { officeDaysPerWeek, isLegacyDefaultAttendance } = resolveOfficeAttendance(state);
  const isLegacyCommute = state.commuteModelVersion !== COMMUTE_MODEL_VERSION;
  const commuteCalc = calculateCommuteCosts({
    oneWayRoadKm: rd,
    oneWayDurationMin: min,
    baselineDurationMin: hasValidRouteInfo
      ? routeInfo?.baselineDurationMin ?? null
      : persistedMatch?.baselineMin ?? null,
    transportMode: state.tr,
    officeDaysPerWeek,
    assumptions: state.commuteAssumptions,
    manualMonthlyOverride: validOverrides.trans,
    routeSource: hasValidRouteInfo
      ? routeInfo?.dataSource || 'Resolved road routing'
      : persistedMatch
      ? persistedMatch.routeSource || 'Saved road route snapshot'
      : 'Modeled fallback estimate',
    isModeledFallback: !(hasValidRouteInfo || persistedMatch),
    isLegacyDefaultAttendance,
    isLegacyEstimate: isLegacyCommute,
  });

  // Centralized living expense calculator (handles PG/shared inclusions, prevents double-counting,
  // preserves legacy saved plans without silent recalculation, and applies validated overrides)
  const livingResult = calculateLivingExpenses({
    cityKey: city,
    propType: state.prop,
    rentMonthly: Math.round(calculateRent(city, area[3], state.prop)),
    commuteMonthly: Math.round(commuteCalc.totalMonthlyCost),
    foodHabit: state.food,
    lifestyleTier: state.life,
    acMonthlyModifier: cityData.acMonthlyModifier,
    accommodationInclusions: state.accommodationInclusions,
    overrides: validOverrides,
    useOverrides,
    benchmarkVersion: state.benchmarkVersion,
    commuteIsOverride: commuteCalc.isManualOverride,
  });

  const e: ExpenseBreakdown = livingResult.breakdown;
  const tot = livingResult.total;
  const sav = state.sal - tot - state.com;

  return {
    km,
    rd,
    min,
    e,
    tot,
    sav,
  };
};

/**
 * Transparent moving and setup cost estimation with explicit micro-market assumptions
 * Separates costs into:
 * A. Recoverable Capital (Security deposit, refundable utility bonds)
 * B. Non-Recoverable Moving Expenses (Brokerage, movers & packers, travel, setup fees)
 * C. Day-1 Total Cash Required (A + B)
 */
export function calculateMovingCosts(
  fromCityName: string,
  destCityKey: CityKey,
  rentMonthly: number,
  propType: PropertyType,
  state: RelocationState
): MovingCostBreakdown {
  const cityData = CITIES[destCityKey] || CITIES.blr;
  return calculateSymmetricMovingCosts({
    fromCityName,
    destCityKey,
    destCityName: cityData.name,
    destWorkplaceName: state.wp?.name ?? null,
    rentMonthly,
    propType,
    defaultDepositMonths: cityData.defaultDepositMonths,
    depositMonthsRange: cityData.depositMonthsRange,
    standardBrokerageMonths: cityData.standardBrokerageMonths,
    state,
  });
}

/**
 * Intelligent Relocation Verdict: Multidimensional evaluation across:
 * 1. Surplus Growth (Disposable income delta)
 * 2. Savings Rate Quality (vs 20% / 35% benchmarks)
 * 3. Capital Payback Feasibility (Dual: Economic Sunk Payback vs Day-1 Liquidity Recovery)
 * 4. Commute Reality (Peak hour road drive)
 * 5. Emergency Reserve & Relocation Runway Readiness
 */
export function evaluateRelocationVerdict(
  destCity: CityKey,
  chosenArea: ScoredNeighbourhood,
  state: RelocationState,
  movingCosts: MovingCostBreakdown
): RelocationVerdict {
  const cityData = CITIES[destCity] || CITIES.blr;
  const targetSavings = getTarget(state);

  // 1. Financial Baseline & Destination Financials (honor Step 08 appliedScenario, else Step 07 overrides)
  const currentSal = state.currentSal ?? 0;
  const currentExpenses = state.currentExpenses ?? 0;
  const commitments = state.com ?? 0;

  const applied = state.appliedScenario;
  const activeWp = state.wp || {
    name: cityData.hubs[0][0],
    lat: cityData.hubs[0][1],
    lng: cityData.hubs[0][2],
  };
  const overrideEst = estimateExpenses(
    destCity,
    chosenArea.a,
    activeWp,
    true,
    state,
    chosenArea.route ?? null
  );
  const resolvedSalary = resolveAuthoritativeSalary(state);
  const destSal = resolvedSalary.authoritativeMonthlyTakeHome;
  const destRent = applied ? applied.adjustedRent : overrideEst.e.rent;
  const destFood =
    applied && applied.adjustedFood !== undefined
      ? applied.adjustedFood
      : overrideEst.e.food;
  const destTrans = applied ? applied.adjustedCommute : overrideEst.e.trans;
  const destUtil = applied ? applied.adjustedUtilities : overrideEst.e.util;
  const destExpenses = applied ? applied.adjustedMonthlyExpenses : overrideEst.tot;

  const effectiveNonRecoverable = applied
    ? applied.adjustedNonRecoverableCost
    : movingCosts.totalNonRecoverableCost;
  const effectiveDeposit = applied ? applied.adjustedDeposit : movingCosts.securityDeposit;
  const effectiveDay1Cash = applied
    ? applied.adjustedDay1Cash
    : movingCosts.totalDay1CashRequired;

  const core = computeFinancialCore({
    currentTakeHome: currentSal,
    currentLiving: currentExpenses,
    commitments,
    projectedTakeHome: destSal,
    projectedLiving: destExpenses,
    refundableDeposit: effectiveDeposit,
    refundableUtilityDeposit: movingCosts.refundableUtilityDeposit,
    nonRefundableCost: effectiveNonRecoverable,
    totalUpfrontCashOverride: effectiveDay1Cash,
  });

  const {
    currentSavings,
    projectedSavings: destSavings,
    additionalMonthlySavings: savingsDeltaMonthly,
    annualSavingsDiff: netAnnualRelocationGain,
    currentSavingsRate,
    projectedSavingsRate: destSavingsRate,
    economicRecoveryMonths: economicPaybackMonths,
    liquidityRecoveryMonths: liquidityPaybackMonths,
  } = core;

  // Preserve existing rounded-integer classification boundary behavior without altering thresholds
  const destSavingsRateThreshold =
    destSavingsRate !== null ? Math.round(destSavingsRate) : null;
  const destSavingsRateLabel = formatDisplayRate(destSavingsRate);

  // 3. Dual Payback Period Status Text
  const paybackStatusText =
    savingsDeltaMonthly > 0 && economicPaybackMonths !== null && liquidityPaybackMonths !== null
      ? `Non-refundable moving cost (${formatINR(
          effectiveNonRecoverable
        )}) recouped in ${economicPaybackMonths} mo; full Day-1 cash (${formatINR(
          effectiveDay1Cash
        )}) recovered in ${liquidityPaybackMonths} mo.`
      : 'Relocation does not achieve financial payback under this scenario: additional monthly savings are non-positive compared to your current city baseline.';

  // 4. Financial Safety & Emergency Reserves
  // Essential monthly baseline = Rent + 75% Food + Commute + Utilities
  const essentialMonthlyExpenses =
    destRent + Math.round(destFood * 0.75) + destTrans + destUtil;
  const emergencyFund3Months = essentialMonthlyExpenses * 3;
  const emergencyFund6Months = essentialMonthlyExpenses * 6;
  const safeRelocationRunwayRequired =
    effectiveDay1Cash + emergencyFund3Months;
  const availableSavings = state.availableSavings || 0;
  const readinessGap = Math.max(0, safeRelocationRunwayRequired - availableSavings);

  // 5. Commute time (centralized fallback hierarchy matching all screens)
  const resolvedCommute = resolveCommuteMetrics(chosenArea, state.resolvedRoute);
  const travelMin = resolvedCommute.effectiveMin;

  // --- PILLAR EVALUATION ---
  // Pillar 1: Monthly Surplus Growth
  let surplusPillar: VerdictPillar;
  if (savingsDeltaMonthly >= 12000) {
    surplusPillar = {
      label: 'Monthly Surplus Growth',
      status: 'pass',
      metric: `+${formatINR(savingsDeltaMonthly)}/mo`,
      detail: `Your disposable savings grow significantly from ${formatINR(currentSavings)}/mo to ${formatINR(destSavings)}/mo.`,
    };
  } else if (savingsDeltaMonthly >= 0) {
    surplusPillar = {
      label: 'Monthly Surplus Growth',
      status: 'warning',
      metric: `+${formatINR(savingsDeltaMonthly)}/mo`,
      detail: `Surplus growth is modest. Relocation maintains savings parity with your current lifestyle.`,
    };
  } else {
    surplusPillar = {
      label: 'Monthly Surplus Growth',
      status: 'fail',
      metric: `${formatINR(savingsDeltaMonthly)}/mo`,
      detail: `Relocating reduces your monthly savings by ${formatINR(Math.abs(savingsDeltaMonthly))}/mo due to higher local rent.`,
    };
  }

  // Pillar 2: Savings Rate Health
  let ratePillar: VerdictPillar;
  if (destSavingsRateThreshold === null) {
    ratePillar = {
      label: 'Savings Rate Quality',
      status: 'fail',
      metric: 'Unavailable',
      detail: 'Savings rate cannot be calculated because destination take-home income is zero or missing.',
    };
  } else if (destSavingsRateThreshold >= 28) {
    ratePillar = {
      label: 'Savings Rate Quality',
      status: 'pass',
      metric: `${destSavingsRateLabel} net`,
      detail: `Outstanding wealth retention; comfortably exceeds the 20% financial independence benchmark.`,
    };
  } else if (destSavingsRateThreshold >= 18) {
    ratePillar = {
      label: 'Savings Rate Quality',
      status: 'warning',
      metric: `${destSavingsRateLabel} net`,
      detail: `Healthy savings cushion, slightly below high-savings potential due to fixed living allocations.`,
    };
  } else {
    ratePillar = {
      label: 'Savings Rate Quality',
      status: 'fail',
      metric: `${destSavingsRateLabel} net`,
      detail: `Tight liquidity cushion; living expenses consume over 82% of your take-home pay.`,
    };
  }

  // Pillar 3: Capital Payback Feasibility (Distinguishing Economic vs Liquidity)
  let liquidityPillar: VerdictPillar;
  if (savingsDeltaMonthly <= 0) {
    liquidityPillar = {
      label: 'Capital Payback Feasibility',
      status: 'fail',
      metric: 'No Payback',
      detail: `Additional monthly savings are non-positive. Non-refundable moving costs (${formatINR(effectiveNonRecoverable)}) cannot be recovered.`,
    };
  } else if (economicPaybackMonths !== null && economicPaybackMonths <= 6) {
    liquidityPillar = {
      label: 'Capital Payback Feasibility',
      status: 'pass',
      metric: `${economicPaybackMonths} mo (Economic)`,
      detail: `Non-refundable costs (${formatINR(effectiveNonRecoverable)}) recouped in ${economicPaybackMonths} mo; Day-1 cash (${formatINR(effectiveDay1Cash)}) recovered in ${liquidityPaybackMonths} mo.`,
    };
  } else if (economicPaybackMonths !== null && economicPaybackMonths <= 14) {
    liquidityPillar = {
      label: 'Capital Payback Feasibility',
      status: 'warning',
      metric: `${economicPaybackMonths} mo (Economic)`,
      detail: `Recouping non-refundable costs requires ${economicPaybackMonths} mo; recovering total Day-1 cash outlay takes ${liquidityPaybackMonths} mo of surplus.`,
    };
  } else {
    liquidityPillar = {
      label: 'Capital Payback Feasibility',
      status: 'fail',
      metric: `${economicPaybackMonths} mo (Economic)`,
      detail: `High upfront capital friction (${economicPaybackMonths} mo to recover non-refundable fees, ${liquidityPaybackMonths} mo for full cash lock).`,
    };
  }

  // Pillar 4: Daily Commute Velocity
  let commutePillar: VerdictPillar;
  if (travelMin <= state.maxc) {
    commutePillar = {
      label: 'Daily Commute Reality',
      status: 'pass',
      metric: `${travelMin} min peak`,
      detail: `Well within your ${state.maxc} min threshold. Minimal fatigue and peak congestion exposure.`,
    };
  } else if (travelMin <= state.maxc + 15) {
    commutePillar = {
      label: 'Daily Commute Reality',
      status: 'warning',
      metric: `${travelMin} min peak`,
      detail: `Borderline commute overhead (${travelMin} min peak). Monsoon rain or bottlenecks may push travel to 55+ min.`,
    };
  } else {
    commutePillar = {
      label: 'Daily Commute Reality',
      status: 'fail',
      metric: `${travelMin} min peak`,
      detail: `Heavy transit penalty (${travelMin} min peak drive) exceeding your acceptable comfort radius.`,
    };
  }

  // --- OVERALL SYNTHESIS ---
  const passCount = [surplusPillar, ratePillar, liquidityPillar, commutePillar].filter(
    (p) => p.status === 'pass'
  ).length;
  const failCount = [surplusPillar, ratePillar, liquidityPillar, commutePillar].filter(
    (p) => p.status === 'fail'
  ).length;

  let status: RelocationVerdict['status'];
  let badgeLabel: string;
  let headline: string;
  let rationale: string;

  if (destSavings < 0 || failCount >= 2 || savingsDeltaMonthly < -5000) {
    status = 'high_financial_risk';
    badgeLabel = 'Financially challenging';
    headline = 'Relocation reduces your monthly savings or creates a shortfall';
    rationale = `Moving to ${chosenArea.a[0]}, ${cityData.name} leaves estimated monthly savings of ${formatINR(destSavings)}/mo (${savingsDeltaMonthly >= 0 ? `+${formatINR(savingsDeltaMonthly)}` : formatINR(savingsDeltaMonthly)} vs. ${state.from}). Consider negotiating a higher offer or evaluating a lower-cost neighbourhood.`;
  } else if (passCount >= 3 && failCount === 0) {
    status = 'highly_favourable';
    badgeLabel = 'Financially favourable';
    headline = `Moving to ${cityData.name} adds an estimated ${formatINR(Math.max(0, savingsDeltaMonthly))} to your monthly savings.`;
    rationale = `Even after accounting for rent and everyday living costs in ${chosenArea.a[0]}, your monthly savings grow to ${formatINR(destSavings)} (${destSavingsRateLabel} savings rate) with an estimated ${travelMin}-minute commute. Non-refundable relocation costs (${formatINR(effectiveNonRecoverable)}) are recovered in ~${economicPaybackMonths} months.`;
  } else if (commutePillar.status === 'fail' && surplusPillar.status === 'pass') {
    status = 'favourable_tradeoffs';
    badgeLabel = 'Balanced outcome';
    headline = 'Strong monthly savings gain with longer daily commute trade-offs';
    rationale = `Financially, your monthly savings increase by ${formatINR(savingsDeltaMonthly)}/mo (${formatINR(netAnnualRelocationGain)}/yr est.). However, the ~${travelMin}-minute one-way commute exceeds your ${state.maxc}-minute preference.`;
  } else {
    status = 'marginal_gain';
    badgeLabel = 'Balanced outcome';
    headline = 'Moderate financial outcome requiring careful upfront budgeting';
    rationale = `Monthly savings change by ${savingsDeltaMonthly >= 0 ? `+${formatINR(savingsDeltaMonthly)}` : formatINR(savingsDeltaMonthly)}/mo. While cashflow remains positive, the ${movingCosts.depositMonths}-month deposit and setup fees require ${formatINR(effectiveDay1Cash)} upfront.`;
  }

  return {
    status,
    badgeLabel,
    headline,
    rationale,
    pillars: {
      surplus: surplusPillar,
      savingsRate: ratePillar,
      liquidity: liquidityPillar,
      commute: commutePillar,
    },
    economicPaybackMonths,
    liquidityPaybackMonths,
    paybackStatusText,
    paybackMonths: economicPaybackMonths,
    netAnnualRelocationGain,
    currentSavings,
    destSavings,
    savingsDeltaMonthly,
    currentSavingsRate,
    destSavingsRate,
    essentialMonthlyExpenses,
    emergencyFund3Months,
    emergencyFund6Months,
    safeRelocationRunwayRequired,
    readinessGap,
  };
}

/**
 * Locality Recommendation Engine
 * Evaluates every locality dynamically using:
 * - Rent, Accommodation type, Rent-to-income ratio
 * - Monthly disposable surplus, Road distance, Peak and Baseline duration
 * - Transport costs, Upfront deposit requirements
 * Dynamically assigns badges: BEST FIT, BEST SAVINGS, LOWEST RENT, SHORTEST COMMUTE, GOOD ALTERNATIVE, OVER BUDGET, LONG COMMUTE
 */
export const calculateNeighbourhoods = (
  city: CityKey = 'blr',
  wp: WorkplaceHub | null,
  state: RelocationState,
  routeMap?: Map<string, RouteInfo>
): ScoredNeighbourhood[] => {
  const cityData = CITIES[city] || CITIES.blr;
  const defaultHub = cityData.hubs[0];
  const wpObj: WorkplaceHub = wp
    ? wp
    : {
        name: defaultHub[0],
        lat: defaultHub[1],
        lng: defaultHub[2],
      };

  const f = state.f;
  const target = getTarget(state);
  const areas = cityData.areas;
  const weights = state.weights || DEFAULT_SCORING_WEIGHTS;

  const bands: [number, number][] = [
    [0, 8000],
    [8000, 15000],
    [15000, 25000],
    [25000, 40000],
    [40000, 1000000],
  ];

  const availableLivingBudget = Math.max(1, state.sal - state.com - target);

  // Sanitize depositMonthsOverride once for all areas (validates >= 0, rejects negative/non-finite)
  const sanitizedMoving = sanitizeMovingOverrides(state);
  const resolvedDepositMonths =
    sanitizedMoving.depositMonthsOverride !== undefined
      ? sanitizedMoving.depositMonthsOverride
      : cityData.defaultDepositMonths;
  const isCustomDepositMonths = sanitizedMoving.depositMonthsOverride !== undefined;

  // 1. First pass: compute core financial and spatial values for each area
  const rawList = areas.map((a, i) => {
    const liveRoute = routeMap?.get(a[0]);
    const persisted =
      state.resolvedRoute &&
      state.resolvedRoute.hasValidRoute &&
      state.resolvedRoute.areaName === a[0]
        ? state.resolvedRoute
        : null;
    const route =
      liveRoute && !liveRoute.isFallback
        ? liveRoute
        : persisted
        ? routeInfoFromSnapshot(persisted)
        : liveRoute;
    const x = estimateExpenses(city, a, wpObj, false, state, route);

    const straightLine = computeStraightLineKm(a[1], a[2], wpObj.lat, wpObj.lng);
    const hasValidRoute = Boolean(route && !route.isFallback && route.distanceKm !== null);
    const roadKm = hasValidRoute && route?.distanceKm !== null && route?.distanceKm !== undefined
      ? route.distanceKm
      : +(straightLine * 1.38).toFixed(1);
    const baselineMin = hasValidRoute && route?.baselineDurationMin !== null && route?.baselineDurationMin !== undefined
      ? route.baselineDurationMin
      : Math.max(10, Math.round(roadKm * 2.2));
    const peakMin = hasValidRoute && route?.estimatedPeakDurationMin !== null && route?.estimatedPeakDurationMin !== undefined
      ? route.estimatedPeakDurationMin
      : Math.round(baselineMin * 1.55);
    const effectiveDrivingMin = peakMin;

    const rentToIncomeRatio = +(x.e.rent / Math.max(1, state.sal)).toFixed(3);
    const depositRequired = Math.round(x.e.rent * resolvedDepositMonths);

    // 1. Affordability Score (40%): Rent relative to available living allowance
    const rentRatio = x.e.rent / availableLivingBudget;
    const affordabilityScore = clamp(
      Math.round(100 * (1 - Math.max(0, rentRatio - 0.25) / 0.75)),
      0,
      100
    );

    // 2. Commute Convenience Score (30%): Driving duration vs max acceptable commute
    const commuteScore = clamp(
      Math.round(100 * (1 - Math.max(0, effectiveDrivingMin - state.maxc) / 45)),
      0,
      100
    );

    // 3. Savings Potential Score (20%): Monthly surplus vs target savings
    const savingsRatio = target > 0 ? x.sav / target : x.sav / (state.sal * 0.2);
    const savingsScore = clamp(Math.round(50 + savingsRatio * 50), 0, 100);

    // 4. Lifestyle Match Score (10%): Area multiplier vs preferred lifestyle tier
    const lifestyleScore =
      state.life === 'bud'
        ? a[3] <= 1.1
          ? 100
          : a[3] <= 1.3
          ? 70
          : 40
        : state.life === 'comf'
        ? a[3] >= 1.2
          ? 100
          : a[3] >= 1.0
          ? 75
          : 50
        : a[3] >= 0.85 && a[3] <= 1.4
        ? 100
        : 65;

    // Weighted Combined Score
    const sc = Math.round(
      affordabilityScore * weights.affordability +
        commuteScore * weights.commute +
        savingsScore * weights.savings +
        lifestyleScore * weights.lifestyle
    );

    return {
      i,
      a,
      x,
      route,
      straightLineKm: straightLine,
      roadKm,
      baselineMin,
      peakMin,
      drivingMin: effectiveDrivingMin,
      hasValidRoute,
      routeSource: route?.dataSource || 'Modeled Corridor Network',
      routeConfidence: route?.confidence || 'modeled',
      rentToIncomeRatio,
      monthlySurplus: x.sav,
      depositRequired,
      sc,
      scoreBreakdown: {
        affordability: affordabilityScore,
        commute: commuteScore,
        savings: savingsScore,
        lifestyle: lifestyleScore,
      },
    };
  });

  // 2. Determine dynamically qualifying candidates for specialized badges
  let minRent = Infinity;
  let minRentIdx = -1;
  let maxSavings = -Infinity;
  let maxSavingsIdx = -1;
  let minCommute = Infinity;
  let minCommuteIdx = -1;
  let bestScore = -Infinity;
  let bestScoreIdx = -1;

  rawList.forEach((item) => {
    const isAffordable = item.rentToIncomeRatio <= 0.4 && item.monthlySurplus >= 0;
    const isCommuteAcceptable = item.drivingMin <= state.maxc + 15;

    if (item.x.e.rent < minRent) {
      minRent = item.x.e.rent;
      minRentIdx = item.i;
    }
    if (item.monthlySurplus > maxSavings) {
      maxSavings = item.monthlySurplus;
      maxSavingsIdx = item.i;
    }
    if (item.drivingMin < minCommute) {
      minCommute = item.drivingMin;
      minCommuteIdx = item.i;
    }
    if (isAffordable && isCommuteAcceptable && item.sc > bestScore) {
      bestScore = item.sc;
      bestScoreIdx = item.i;
    }
  });

  // If no area passed strict criteria for bestScore, fallback to highest sc overall
  if (bestScoreIdx === -1) {
    bestScoreIdx = rawList.reduce((maxIdx, curr) => (curr.sc > rawList[maxIdx].sc ? curr.i : maxIdx), 0);
  }

  // 3. Second pass: assign badge and grounded 'whyExplanation'
  const list: ScoredNeighbourhood[] = rawList.map((item) => {
    let badge: LocalityBadge;
    let badgeTone: ScoredNeighbourhood['badgeTone'];
    let g: 0 | 1 | 2;

    if (item.monthlySurplus < 0 || item.rentToIncomeRatio > 0.42) {
      badge = 'OVER BUDGET';
      badgeTone = 'rose';
      g = 2;
    } else if (item.drivingMin > state.maxc + 20) {
      badge = 'LONG COMMUTE';
      badgeTone = 'amber';
      g = 2;
    } else if (item.i === bestScoreIdx) {
      badge = 'BEST FIT';
      badgeTone = 'emerald';
      g = 0;
    } else if (item.i === maxSavingsIdx && item.monthlySurplus > 0) {
      badge = 'BEST SAVINGS';
      badgeTone = 'emerald';
      g = 0;
    } else if (item.i === minRentIdx) {
      badge = 'LOWEST RENT';
      badgeTone = 'blue';
      g = 0;
    } else if (item.i === minCommuteIdx) {
      badge = 'SHORTEST COMMUTE';
      badgeTone = 'blue';
      g = 0;
    } else {
      badge = 'GOOD ALTERNATIVE';
      badgeTone = 'neutral';
      g = 1;
    }

    const areaSimpleName = item.a[0].split(' ·')[0];
    const roadCommuteText = `~${item.peakMin} min peak (${item.roadKm} km road drive)`;

    const whyExplanation = `${areaSimpleName} is designated as ${badge}. Monthly rent of ${formatINR(
      item.x.e.rent
    )} consumes ${Math.round(
      item.rentToIncomeRatio * 100
    )}% of in-hand salary. Estimated peak-hour commute to ${wpObj.name} is ${roadCommuteText}, yielding ${formatINR(
      item.monthlySurplus
    )}/mo in disposable surplus with an upfront deposit requirement of ${formatINR(
      item.depositRequired
    )}.`;

    const factors = {
      rentRatioText: `${Math.round(item.rentToIncomeRatio * 100)}% of monthly take-home (${
        item.rentToIncomeRatio <= 0.3
          ? 'Comfortable affordability'
          : item.rentToIncomeRatio <= 0.4
          ? 'Moderate allocation'
          : 'High rent burden'
      })`,
      commuteText: `~${item.peakMin} min peak drive (~${item.baselineMin} min off-peak baseline, ${item.roadKm} km road distance)`,
      surplusText: `${formatINR(item.monthlySurplus)}/mo disposable monthly surplus`,
      depositText: `${formatINR(item.depositRequired)} upfront deposit (${resolvedDepositMonths} mo ${
        isCustomDepositMonths ? 'custom' : `norm in ${cityData.name}`
      })`,
    };

    // Filter checks
    const rentPass =
      !f.r ||
      (item.x.e.rent >= bands[Number(f.r)][0] && item.x.e.rent < bands[Number(f.r)][1]);
    const commutePass =
      !f.c || (item.drivingMin !== null && item.drivingMin <= Number(f.c));
    const affordPass =
      !f.a ||
      (f.a === 'w'
        ? item.monthlySurplus >= target
        : f.a === 'n'
        ? item.monthlySurplus >= target - 3000
        : item.monthlySurplus < target - 3000);
    const queryPass =
      !f.q || item.a[0].toLowerCase().includes(f.q.toLowerCase());
    const vis = rentPass && commutePass && affordPass && queryPass;

    return {
      ...item,
      badge,
      badgeTone,
      g,
      why: whyExplanation,
      whyExplanation,
      factors,
      vis,
    };
  });

  // Sort neighbourhoods according to user's priorities
  const sortBy = f.sortBy || 'score';
  return list.sort((p, q) => {
    switch (sortBy) {
      case 'rent':
        return p.x.e.rent - q.x.e.rent;
      case 'commute':
        return (p.drivingMin ?? 999) - (q.drivingMin ?? 999);
      case 'savings':
        return q.x.sav - p.x.sav;
      case 'distance':
        return (p.roadKm ?? 999) - (q.roadKm ?? 999);
      case 'score':
      default:
        return q.sc - p.sc;
    }
  });
};

export const getChosenNeighbourhood = (
  state: RelocationState,
  scored: ScoredNeighbourhood[]
): ScoredNeighbourhood => {
  if (state.sel.length > 0) {
    const found = scored.find((r) => r.i === state.sel[0]);
    if (found) return found;
  }
  return (
    scored[0] || {
      i: 0,
      a: ['Central Corridor', 12.97, 77.59, 1.0],
      x: {
        km: 10,
        rd: 14,
        min: 30,
        e: {
          rent: 22000,
          food: 9000,
          trans: 3500,
          util: 2000,
          net: 1000,
          pers: 3000,
          ent: 3000,
          oth: 2000,
        },
        tot: 45500,
        sav: 49500,
      },
      straightLineKm: 10,
      roadKm: 14,
      baselineMin: 22,
      peakMin: 34,
      drivingMin: 34,
      hasValidRoute: false,
      routeSource: 'Modeled Corridor Network',
      routeConfidence: 'modeled',
      badge: 'BEST FIT',
      badgeTone: 'emerald',
      g: 0,
      sc: 90,
      rentToIncomeRatio: 0.22,
      monthlySurplus: 49500,
      depositRequired: 176000,
      why: 'Default corridor selection based on baseline city averages.',
      whyExplanation: 'Default corridor selection based on baseline city averages.',
      factors: {
        rentRatioText: '22% of monthly take-home',
        commuteText: '~34 min peak commute',
        surplusText: '₹49,500/mo surplus',
        depositText: '₹1,76,000 upfront deposit',
      },
      scoreBreakdown: { affordability: 90, commute: 85, savings: 90, lifestyle: 85 },
      vis: true,
    }
  );
};

/**
 * Wealth Projection Calculator:
 * Computes uninvested savings principal vs compounding investment returns
 * Supports selectable annual return rates (e.g. 6% debt, 9% balanced, 12% equity index)
 */
export function calculateWealthProjection(
  monthlySavings: number,
  months: number,
  annualReturnRate: number
): {
  uninvestedPrincipal: number;
  investmentReturns: number;
  totalWealth: number;
} {
  const safeMonthlySavings = Math.max(0, monthlySavings);
  const uninvestedPrincipal = safeMonthlySavings * months;

  if (annualReturnRate <= 0) {
    return {
      uninvestedPrincipal,
      investmentReturns: 0,
      totalWealth: uninvestedPrincipal,
    };
  }

  const monthlyRate = annualReturnRate / 100 / 12;
  // SIP Future Value formula: P * [((1 + r)^n - 1) / r] * (1 + r)
  const totalWealth = Math.round(
    safeMonthlySavings *
      ((Math.pow(1 + monthlyRate, months) - 1) / monthlyRate) *
      (1 + monthlyRate)
  );
  const investmentReturns = Math.max(0, totalWealth - uninvestedPrincipal);

  return {
    uninvestedPrincipal,
    investmentReturns,
    totalWealth,
  };
}
