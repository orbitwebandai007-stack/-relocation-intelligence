import { RouteInfo } from './services/routingService';

export type CityKey = 'blr' | 'ncr' | 'bom' | 'pun' | 'hyd' | 'che' | string;

export type AccommodationType = 'alone' | 'share' | 'pg';

export type PropertyType =
  | 'studio'
  | 'b1'
  | 'b2'
  | 'pr'
  | 'sr'
  | 's2'
  | 'pg1'
  | 'pg2'
  | 'pg3';

export type FoodHabit = 'cook' | 'mix' | 'out';

export type TransportMode = 'pub' | 'two' | 'car' | 'cab' | 'combo';

export type LifestyleTier = 'bud' | 'mod' | 'comf';

export type ExpenseCategory =
  | 'rent'
  | 'food'
  | 'trans'
  | 'util'
  | 'net'
  | 'pers'
  | 'ent'
  | 'oth';

export type SortPriority =
  | 'score'
  | 'rent'
  | 'commute'
  | 'savings'
  | 'distance';

export type DataConfidence =
  | 'verified'
  | 'market_benchmark'
  | 'modelled'
  | 'user_override';

export type BenchmarkSourceType =
  | 'published_market_benchmark'
  | 'configured_planning_estimate'
  | 'user_provided_value';

export type RelocationDistanceCategory =
  | 'same_city'
  | 'intra_metro'
  | 'intercity';

export interface AccommodationInclusions {
  /** Whether regular meals are included in the monthly rent (never assumed true by default). */
  mealsIncluded: boolean;
  /** Whether electricity/water utilities are included in the monthly rent (never assumed true by default). */
  utilitiesIncluded: boolean;
  /** Whether Wi-Fi / broadband internet is included in the monthly rent (never assumed true by default). */
  internetIncluded: boolean;
  /** Optional separate monthly budget for uncovered food (e.g. snacks, dining out, weekend meals) when meals are included. */
  separateFoodBudget?: number;
  /** Optional separate monthly budget for uncovered utilities (e.g. AC electricity sub-meter) when utilities are included. */
  separateUtilityBudget?: number;
}

export type LocalityBadge =
  | 'BEST FIT'
  | 'BEST SAVINGS'
  | 'LOWEST RENT'
  | 'SHORTEST COMMUTE'
  | 'GOOD ALTERNATIVE'
  | 'OVER BUDGET'
  | 'LONG COMMUTE';

export interface WorkplaceHub {
  name: string;
  lat: number;
  lng: number;
}

export type AreaData = [string, number, number, number]; // [name, lat, lng, multiplier]
export type TransitData = [string, number, number]; // [name, lat, lng]

export interface CityData {
  key: CityKey;
  name: string;
  stateName: string;
  center: [number, number];
  depositMonthsRange: [number, number]; // [min, max]
  defaultDepositMonths: number;
  standardBrokerageMonths: number;
  acMonthlyModifier: number;
  description: string;
  sourceName: string;
  lastUpdated: string;
  hubs: [string, number, number][];
  areas: AreaData[];
}

export interface ExpenseBreakdown {
  rent: number;
  food: number;
  trans: number;
  util: number;
  net: number;
  pers: number;
  ent: number;
  oth: number;
}

export interface EstimationResult {
  km: number;
  rd: number;
  min: number;
  e: ExpenseBreakdown;
  tot: number;
  sav: number;
}

export interface ScoringWeights {
  affordability: number; // default 0.40
  commute: number; // default 0.30
  savings: number; // default 0.20
  lifestyle: number; // default 0.10
}

export interface ScoreBreakdown {
  affordability: number;
  commute: number;
  savings: number;
  lifestyle: number;
}

export interface ScoredNeighbourhood {
  i: number;
  a: AreaData;
  x: EstimationResult;
  route?: RouteInfo | null;
  straightLineKm: number;
  roadKm?: number | null;
  baselineMin?: number | null;
  peakMin?: number | null;
  drivingMin?: number | null;
  hasValidRoute: boolean;
  routeSource: string;
  routeConfidence: 'high' | 'modeled';
  badge: LocalityBadge;
  badgeTone: 'emerald' | 'blue' | 'amber' | 'rose' | 'neutral';
  g: 0 | 1 | 2; // legacy compatibility: 0 = Best fit, 1 = Alternative, 2 = Stretch
  sc: number;
  rentToIncomeRatio: number;
  monthlySurplus: number;
  depositRequired: number;
  why: string;
  whyExplanation: string;
  factors: {
    rentRatioText: string;
    commuteText: string;
    surplusText: string;
    depositText: string;
  };
  scoreBreakdown: ScoreBreakdown;
  vis: boolean;
}

export interface MovingCostBreakdown {
  // Category A: Recoverable Capital Locked
  securityDeposit: number;
  depositMonths: number;
  refundableUtilityDeposit: number;
  totalRecoverableCapital: number;

  // Category B: Non-Recoverable Moving Expenses (Sunk Economic Cost)
  brokerageFee: number;
  brokerageMonths: number;
  moversPackers: number;
  travelAndTransit: number;
  initialSetupReserve: number;
  totalNonRecoverableCost: number;

  // Day-1 Total Liquidity Required (A + B)
  totalDay1CashRequired: number;
  totalMovingOutlay: number; // alias for totalDay1CashRequired for backwards compatibility

  assumptions: {
    depositRule: string;
    brokerageRule: string;
    movingDistanceTier: string;
    setupRule: string;
    recoverableNote: string;
    moveCategory?: RelocationDistanceCategory;
    depositLegalNote?: string;
    sourceType?: BenchmarkSourceType;
  };
}

export type VerdictStatus =
  | 'highly_favourable'
  | 'favourable_tradeoffs'
  | 'marginal_gain'
  | 'high_financial_risk';

export interface VerdictPillar {
  label: string;
  status: 'pass' | 'warning' | 'fail' | 'not_applicable' | 'unassessed';
  metric: string;
  detail: string;
}

export type EmergencyBufferPreference =
  | { mode: 'none' }
  | { mode: 'amount'; amount: number }
  | { mode: 'months'; months: number };

export interface LegacyVerdictSnapshot {
  status: VerdictStatus;
  badgeLabel: string;
  headline: string;
  rationale: string;
  savedAt?: string;
}

export interface RelocationVerdict {
  status: VerdictStatus;
  badgeLabel: string;
  headline: string;
  rationale: string;
  pillars: {
    surplus: VerdictPillar;
    savingsRate: VerdictPillar;
    liquidity: VerdictPillar;
    commute: VerdictPillar;
  };
  // Distinguish Economic Cost Recovery vs Liquidity Recovery
  economicPaybackMonths: number | null;
  liquidityPaybackMonths: number | null;
  paybackStatusText: string;
  paybackMonths: number | null; // alias for economicPaybackMonths (no 999 sentinel)
  netAnnualRelocationGain: number;
  currentSavings: number;
  destSavings: number;
  savingsDeltaMonthly: number;
  currentSavingsRate: number | null;
  destSavingsRate: number | null;

  // Financial Safety & Emergency Reserves
  essentialMonthlyExpenses: number;
  emergencyFund3Months: number;
  emergencyFund6Months: number;
  safeRelocationRunwayRequired: number;
  readinessGap: number;
}

export interface FilterState {
  r: string; // rent band index or ''
  c: string; // max commute or ''
  a: string; // 'w' (within), 'n' (near), 'a' (above) or ''
  q: string; // search query
  sortBy?: SortPriority;
}

export interface MapLayersState {
  n: boolean; // neighbourhood markers
  w: boolean; // workplace marker
  c: boolean; // commute routes
  r?: boolean; // rental estimates pill
  t?: boolean; // transit stations
}

export interface SavedPlan {
  id: string;
  timestamp: string;
  title: string;
  state: RelocationState;
  // Snapshot metrics for direct multi-scenario comparison
  snapshot?: {
    cityName: string;
    workplaceName: string;
    neighbourhoodName: string;
    inHandSalary: number;
    monthlyExpenses: number;
    monthlySavings: number;
    savingsRate: number;
    day1CashRequired: number;
    nonRecoverableCost: number;
    peakCommuteMin: number;
    wealthProjection3Yr: number;
  };
}

export interface ScenarioOverrideDecisions {
  trans?: 'manual' | 'calculated';
  rent?: 'manual' | 'calculated';
  util?: 'manual' | 'calculated';
  food?: 'manual' | 'calculated';
  net?: 'manual' | 'calculated';
}

export interface AppliedScenarioBaselineSnapshot {
  officeDays: number;
  prop: string;
  rent: number;
  commute: number;
  utilities: number;
  food: number;
  internet: number;
  livingExpenses: number;
  monthlySavings: number;
  deposit: number;
  nonRecoverableCost: number;
}

export interface AppliedScenario {
  officeDays: number; // 0..7 days per week (remote=0, hybrid=1-4, office=5, custom=6-7)
  baselineOfficeDays: number;
  housingMode: 'current' | 'alternative';
  housingLabel: string;
  annualRentIncreasePct: number;
  investmentReturnRate: number;
  /** Optional Phase 2E advanced projection assumptions (conservative default 0%). */
  annualSalaryGrowthPct?: number;
  annualNonRentInflationPct?: number;
  projectionDurationMonths?: number;
  projectionModelVersion?: string;
  accommodationInclusions?: AccommodationInclusions;
  baselineSnapshot?: AppliedScenarioBaselineSnapshot;
  overrideDecisions?: ScenarioOverrideDecisions;
  adjustedRent: number;
  adjustedCommute: number;
  adjustedCommuteFixed?: number;
  adjustedCommuteVariable?: number;
  adjustedCommuteTrips?: number;
  adjustedCommuteDistanceKm?: number;
  adjustedUtilities: number;
  adjustedFood?: number;
  adjustedInternet?: number;
  housingInclusionsApplied?: boolean;
  adjustedMonthlyExpenses: number;
  adjustedMonthlySavings: number;
  adjustedSavingsRate: number;
  adjustedDay1Cash: number;
  adjustedNonRecoverableCost: number;
  adjustedDeposit: number;
  wealth1Yr: number;
  wealth3Yr: number;
  /** Separate contributions vs hypothetical growth for reproducible 3-year reporting. */
  cumulativeContributions3Yr?: number;
  hypotheticalInvestmentGrowth3Yr?: number;
  netBenefitAfterRelocationCost3Yr?: number;
  monthlyDelta: number;
  appliedAt: string;
}

export interface ScenarioInvalidationNotice {
  invalidatedAt: string;
  reason: string;
}

export interface ResolvedRouteSnapshot {
  areaName: string;
  straightLineKm: number;
  roadKm: number;
  baselineMin: number;
  peakMin: number;
  hasValidRoute: boolean;
  routeSource: string;
  routeConfidence: 'high' | 'modeled';
}

export interface RelocationState {
  v: 'land' | 'step';
  st: number; // 0 to 5
  max: number; // highest step reached
  tab: 'rep' | 'cmp' | 'plan';
  city: CityKey;
  wp: WorkplaceHub | null;
  sal: number; // Destination in-hand monthly salary
  currentSal: number; // Current city in-hand monthly salary
  currentExpenses: number; // Current city monthly living expenses
  tgt: number; // Monthly savings goal
  tm: 'target' | 'calc';
  com: number; // Fixed debt / EMI commitments
  acc: AccommodationType;
  prop: PropertyType;
  food: FoodHabit;
  tr: TransportMode;
  life: LifestyleTier;
  maxc: number;
  sel: number[]; // shortlisted neighbourhood indices
  ov: Partial<Record<ExpenseCategory, number>>;
  
  // Transparent moving cost overrides
  depositMonthsOverride?: number;
  brokerageOverride?: number;
  moversOverride?: number;
  setupOverride?: number;
  utilityDepositOverride?: number;
  travelTransitOverride?: number;

  // Financial Safety & Readiness (Phase 2F)
  availableSavings?: number; // User-provided accessible funds for relocation (undefined = unknown, 0 = ₹0)
  emergencyBufferPreference?: EmergencyBufferPreference;
  verdictModelVersion?: string;
  legacyVerdictSnapshot?: LegacyVerdictSnapshot | null;

  // Long-Term Wealth Projection (Phase 2E)
  investmentReturnRate?: number; // Default 0% conservative
  annualRentIncreasePct?: number; // Default 0% conservative
  annualSalaryGrowthPct?: number; // Default 0% conservative
  annualNonRentInflationPct?: number; // Default 0% conservative
  projectionModelVersion?: string;

  // Optional committed Step 08 What-if scenario (baseline overrides stay intact in `ov`)
  appliedScenario?: AppliedScenario | null;

  // Inline notice shown when an upstream edit invalidates an applied What-if scenario
  scenarioInvalidatedNotice?: ScenarioInvalidationNotice | null;

  // Unique identifier for the current independent assessment journey
  journeyId?: string | null;

  // Identity of the saved plan record when saved or reopened from Saved Plans
  savedPlanId?: string | null;

  // Draft tracking for Personal Dashboard resume & sorting
  lastAssessmentStep?: number; // 1..9
  lastUpdatedAt?: string; // ISO timestamp

  f: FilterState;
  from: string; // Origin city
  weights?: ScoringWeights;

  // Initial Onboarding & Spatial Flow
  flowPhase?: 'onboarding' | 'workplace_select' | 'recommendations';
  wpConfirmed?: boolean;
  originSelected?: boolean;
  destinationSelected?: boolean;
  preferredNeighbourhoodId?: number | null;
  shortlistedIds?: number[];
  lastDiscoveryStep?: 7 | 8;
  // Salary input mode & transparent FY 2026-27 compensation metadata (optional for legacy saved plans)
  annualLpa?: number;
  salaryInputMode?: SalaryInputMode;
  manualMonthlyTakeHome?: number;
  salaryAssumptions?: SalaryAssumptions;
  salaryFinancialYear?: string;
  salaryModelVersion?: string;
  isLegacySalaryEstimate?: boolean;
  salaryInputsConfirmed?: boolean;
  // Office attendance & transportation calculation metadata (optional for legacy saved plans)
  officeDaysPerWeek?: number; // 0..7 days/week (remote=0, hybrid=1-4, office=5, custom=6-7)
  commuteAssumptions?: CommuteAssumptions;
  commuteModelVersion?: string;
  // Persisted resolved route metrics for the selected neighbourhood (backward-compatible)
  resolvedRoute?: ResolvedRouteSnapshot | null;

  // Accommodation inclusions & benchmark version metadata (Phase 2D; optional for legacy saved plans)
  accommodationInclusions?: AccommodationInclusions;
  benchmarkVersion?: string;

  journeyStartedAt?: number;
  isCompleted?: boolean;
}

export interface CommuteAssumptions {
  workingWeeksPerMonth: number;
  publicBaseFarePerTrip: number;
  publicFarePerKm: number;
  publicMonthlyPassCost: number;
  twoWheelerFuelPricePerLitre: number;
  twoWheelerMileageKmPerLitre: number;
  twoWheelerMaintenancePerKm: number;
  twoWheelerMonthlyParking: number;
  twoWheelerFixedOwnershipMonthly: number;
  carFuelPricePerLitre: number;
  carMileageKmPerLitre: number;
  carMaintenancePerKm: number;
  carParkingAndTollsPerDay: number;
  carFixedOwnershipMonthly: number;
  cabBaseFarePerTrip: number;
  cabFarePerKm: number;
  comboPublicSharePct: number;
}

export type SalaryInputMode = 'estimate_from_ctc' | 'manual_take_home';

export type EmployerPfMode = 'capped' | 'capped_15k' | 'actual_basic' | 'none';

export interface SalaryAssumptions {
  /** Percentage of annual CTC paid as variable/performance bonus (excluded from guaranteed monthly fixed pay). */
  variablePayPct: number;
  /** Basic salary as a percentage of annual fixed gross cash salary. */
  basicPctOfFixed: number;
  /** EPF wage base rule: 'capped' (₹25,000/mo statutory ceiling eff. 17 Sep 2026), 'capped_15k' (legacy ₹15,000/mo cap), 'actual_basic' (12% of basic), or 'none'. */
  pfMode: EmployerPfMode;
  /** Whether employer gratuity provision (4.81% of Basic) is included inside annual CTC. */
  includeGratuity: boolean;
  /** Gratuity provision rate as % of Basic salary (Payment of Gratuity Act formula 15/26/12 ≈ 4.81%). */
  gratuityPctOfBasic: number;
  /** Monthly state Professional Tax deducted from employee pay (constitutionally capped at ₹2,500/year under Art. 276(2)). */
  professionalTaxMonthly: number;
}

