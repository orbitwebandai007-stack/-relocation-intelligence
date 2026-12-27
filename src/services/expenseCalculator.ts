import {
  AccommodationInclusions,
  AccommodationType,
  BenchmarkSourceType,
  CityKey,
  ExpenseBreakdown,
  ExpenseCategory,
  FoodHabit,
  LifestyleTier,
  MovingCostBreakdown,
  PropertyType,
  RelocationState,
} from '../types';
import {
  BENCHMARK_VERSION,
  CITY_AC_MONTHLY_MODIFIERS,
  CITY_DEPOSIT_LEGAL_CONTEXT,
  LIVING_EXPENSE_ASSUMPTIONS,
  classifyRelocationMove,
  normalizeCityKey,
} from '../data/benchmarks';
import { sanitizeMovingOverrides } from './financialCore';

export const DEFAULT_ACCOMMODATION_INCLUSIONS: AccommodationInclusions = {
  mealsIncluded: false,
  utilitiesIncluded: false,
  internetIncluded: false,
  separateFoodBudget: undefined,
  separateUtilityBudget: undefined,
};

export interface ExpenseItemMeta {
  key: ExpenseCategory;
  sourceType: BenchmarkSourceType;
  includedInRent: boolean;
  isManualOverride: boolean;
  note: string;
}

export interface LivingExpensesResult {
  breakdown: ExpenseBreakdown;
  total: number;
  inclusionsApplied: boolean;
  activeInclusions: AccommodationInclusions;
  itemMeta: Record<ExpenseCategory, ExpenseItemMeta>;
  benchmarkVersion: string;
  isLegacyEstimate: boolean;
  disclosureNotes: string[];
}

const PROPERTY_CATEGORY_MAP: Record<PropertyType, AccommodationType> = {
  studio: 'alone',
  b1: 'alone',
  b2: 'alone',
  pr: 'share',
  sr: 'share',
  s2: 'share',
  pg1: 'pg',
  pg2: 'pg',
  pg3: 'pg',
};

export function getPropertyCategory(prop: PropertyType): AccommodationType {
  return PROPERTY_CATEGORY_MAP[prop] || 'alone';
}

export function isInclusionRelevantProperty(prop: PropertyType): boolean {
  const cat = getPropertyCategory(prop);
  return cat === 'pg' || cat === 'share';
}

function sanitizeOptionalNonNegativeBudget(val: number | undefined): number | undefined {
  if (val === undefined || val === null) return undefined;
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return undefined;
  return Math.round(val);
}

export function normalizeAccommodationInclusions(
  input?: Partial<AccommodationInclusions> | null
): AccommodationInclusions {
  if (!input) return { ...DEFAULT_ACCOMMODATION_INCLUSIONS };
  const mealsIncluded = Boolean(input.mealsIncluded);
  const utilitiesIncluded = Boolean(input.utilitiesIncluded);
  const internetIncluded = Boolean(input.internetIncluded);
  return {
    mealsIncluded,
    utilitiesIncluded,
    internetIncluded,
    separateFoodBudget: mealsIncluded
      ? sanitizeOptionalNonNegativeBudget(input.separateFoodBudget)
      : undefined,
    separateUtilityBudget: utilitiesIncluded
      ? sanitizeOptionalNonNegativeBudget(input.separateUtilityBudget)
      : undefined,
  };
}

export function areAccommodationInclusionsEqual(
  a?: Partial<AccommodationInclusions> | null,
  b?: Partial<AccommodationInclusions> | null
): boolean {
  const na = normalizeAccommodationInclusions(a);
  const nb = normalizeAccommodationInclusions(b);
  return (
    na.mealsIncluded === nb.mealsIncluded &&
    na.utilitiesIncluded === nb.utilitiesIncluded &&
    na.internetIncluded === nb.internetIncluded &&
    na.separateFoodBudget === nb.separateFoodBudget &&
    na.separateUtilityBudget === nb.separateUtilityBudget
  );
}

/**
 * Single source of truth for monthly food cost calculation.
 * Prevents double-counting when PG/co-living rent includes meals, while letting
 * users add an optional separate budget for uncovered snacks/dining out.
 */
export function calculateFoodCost(params: {
  foodHabit: FoodHabit;
  lifestyleTier: LifestyleTier;
  mealsIncluded?: boolean;
  separateFoodBudget?: number;
  inclusionsApplicable?: boolean;
}): {
  amount: number;
  includedInRent: boolean;
  sourceType: BenchmarkSourceType;
  note: string;
} {
  const lm = LIVING_EXPENSE_ASSUMPTIONS.lifestyleMultiplier[params.lifestyleTier] ?? 1.0;
  const baseFood = LIVING_EXPENSE_ASSUMPTIONS.foodBase[params.foodHabit] ?? 9000;
  const applicable = params.inclusionsApplicable !== false;

  if (applicable && params.mealsIncluded) {
    const separate = sanitizeOptionalNonNegativeBudget(params.separateFoodBudget) ?? 0;
    return {
      amount: separate,
      includedInRent: true,
      sourceType:
        params.separateFoodBudget !== undefined
          ? 'user_provided_value'
          : 'configured_planning_estimate',
      note:
        separate > 0
          ? `Base meals included in rent; separate budget of ₹${separate.toLocaleString('en-IN')}/mo for extra food.`
          : 'Meals marked as included in rent (₹0 added to prevent double-counting).',
    };
  }

  return {
    amount: Math.round(baseFood * lm),
    includedInRent: false,
    sourceType: 'configured_planning_estimate',
    note: 'Planning estimate based on meal habit and lifestyle tier.',
  };
}

/**
 * Single source of truth for monthly utilities & seasonal AC adjustment.
 * Shared identically by baseline estimates (`estimateExpenses`) and What-if
 * scenario transitions (`Screen10WhatIfScenarios`) so PG ↔ flat transitions
 * cleanly apply/remove the housing utility base, seasonal AC modifier, and
 * included-utility rules.
 */
export function calculateUtilitiesCost(params: {
  cityKey: CityKey;
  propType: PropertyType;
  utilitiesIncluded?: boolean;
  separateUtilityBudget?: number;
  inclusionsApplicable?: boolean;
  acMonthlyModifierOverride?: number;
}): {
  amount: number;
  baseUtility: number;
  acModifierApplied: number;
  includedInRent: boolean;
  sourceType: BenchmarkSourceType;
  note: string;
} {
  const canonicalCity = normalizeCityKey(params.cityKey);
  const category = getPropertyCategory(params.propType);
  const baseUtility =
    category === 'pg'
      ? LIVING_EXPENSE_ASSUMPTIONS.utilityBaseByTier.pg
      : category === 'share'
      ? LIVING_EXPENSE_ASSUMPTIONS.utilityBaseByTier.share
      : params.propType === 'b2'
      ? LIVING_EXPENSE_ASSUMPTIONS.utilityBaseByTier.b2
      : LIVING_EXPENSE_ASSUMPTIONS.utilityBaseByTier.b1OrStudio;

  const cityAcModifier =
    params.acMonthlyModifierOverride !== undefined &&
    Number.isFinite(params.acMonthlyModifierOverride) &&
    params.acMonthlyModifierOverride >= 0
      ? params.acMonthlyModifierOverride
      : CITY_AC_MONTHLY_MODIFIERS[canonicalCity].value;

  const applicable =
    params.inclusionsApplicable !== undefined
      ? params.inclusionsApplicable
      : isInclusionRelevantProperty(params.propType);

  if (applicable && params.utilitiesIncluded) {
    const separate = sanitizeOptionalNonNegativeBudget(params.separateUtilityBudget) ?? 0;
    return {
      amount: separate,
      baseUtility: 0,
      acModifierApplied: 0,
      includedInRent: true,
      sourceType:
        params.separateUtilityBudget !== undefined
          ? 'user_provided_value'
          : 'configured_planning_estimate',
      note:
        separate > 0
          ? `Base utilities included in rent; separate allowance of ₹${separate.toLocaleString('en-IN')}/mo (e.g., AC meter).`
          : 'Utilities marked as included in rent (₹0 added to prevent double-counting).',
    };
  }

  const acModifierApplied = category !== 'pg' ? cityAcModifier : 0;
  return {
    amount: Math.round(baseUtility + acModifierApplied),
    baseUtility,
    acModifierApplied,
    includedInRent: false,
    sourceType: 'configured_planning_estimate',
    note:
      acModifierApplied > 0
        ? `Includes base allowance + seasonal AC planning modifier (₹${acModifierApplied.toLocaleString('en-IN')}/mo).`
        : category === 'pg'
        ? 'Base PG utility allowance (city seasonal AC modifier not applied).'
        : 'Base household electricity and water planning estimate.',
  };
}

/**
 * Single source of truth for monthly broadband/mobile cost.
 */
export function calculateInternetCost(params: {
  propType: PropertyType;
  internetIncluded?: boolean;
  inclusionsApplicable?: boolean;
}): {
  amount: number;
  includedInRent: boolean;
  sourceType: BenchmarkSourceType;
  note: string;
} {
  const category = getPropertyCategory(params.propType);
  const applicable =
    params.inclusionsApplicable !== undefined
      ? params.inclusionsApplicable
      : isInclusionRelevantProperty(params.propType);

  if (applicable && params.internetIncluded) {
    return {
      amount: 0,
      includedInRent: true,
      sourceType: 'configured_planning_estimate',
      note: 'Wi-Fi / broadband marked as included in rent (₹0 added to prevent double-counting).',
    };
  }

  return {
    amount:
      category === 'pg'
        ? LIVING_EXPENSE_ASSUMPTIONS.internetMonthly.pg
        : LIVING_EXPENSE_ASSUMPTIONS.internetMonthly.standard,
    includedInRent: false,
    sourceType: 'configured_planning_estimate',
    note:
      category === 'pg'
        ? 'Mobile data / backup plan estimate.'
        : 'Home fiber connection & mobile plan estimate.',
  };
}

/**
 * Centralised pure calculation for all 8 monthly living expense categories.
 * Avoids double-counting across food, utilities, internet, personal care, and
 * financial commitments while honouring user overrides (including ₹0).
 */
export function calculateLivingExpenses(params: {
  cityKey: CityKey;
  propType: PropertyType;
  rentMonthly: number;
  commuteMonthly: number;
  foodHabit: FoodHabit;
  lifestyleTier: LifestyleTier;
  acMonthlyModifier?: number;
  accommodationInclusions?: Partial<AccommodationInclusions> | null;
  overrides?: Partial<Record<ExpenseCategory, number>>;
  useOverrides?: boolean;
  benchmarkVersion?: string;
  commuteIsOverride?: boolean;
}): LivingExpensesResult {
  const isLegacyEstimate = params.benchmarkVersion !== BENCHMARK_VERSION;
  const inclusionsApplicable = isInclusionRelevantProperty(params.propType);
  const activeInclusions = normalizeAccommodationInclusions(params.accommodationInclusions);
  const applyInclusions =
    !isLegacyEstimate &&
    inclusionsApplicable &&
    (activeInclusions.mealsIncluded ||
      activeInclusions.utilitiesIncluded ||
      activeInclusions.internetIncluded);

  const lm = LIVING_EXPENSE_ASSUMPTIONS.lifestyleMultiplier[params.lifestyleTier] ?? 1.0;

  const foodRes = calculateFoodCost({
    foodHabit: params.foodHabit,
    lifestyleTier: params.lifestyleTier,
    mealsIncluded: activeInclusions.mealsIncluded,
    separateFoodBudget: activeInclusions.separateFoodBudget,
    inclusionsApplicable: applyInclusions,
  });

  const utilRes = calculateUtilitiesCost({
    cityKey: params.cityKey,
    propType: params.propType,
    utilitiesIncluded: activeInclusions.utilitiesIncluded,
    separateUtilityBudget: activeInclusions.separateUtilityBudget,
    inclusionsApplicable: applyInclusions,
    acMonthlyModifierOverride: params.acMonthlyModifier,
  });

  const netRes = calculateInternetCost({
    propType: params.propType,
    internetIncluded: activeInclusions.internetIncluded,
    inclusionsApplicable: applyInclusions,
  });

  const safeRent = Number.isFinite(params.rentMonthly) && params.rentMonthly >= 0
    ? Math.round(params.rentMonthly)
    : 0;
  const safeCommute = Number.isFinite(params.commuteMonthly) && params.commuteMonthly >= 0
    ? Math.round(params.commuteMonthly)
    : 0;

  const pers = Math.round(LIVING_EXPENSE_ASSUMPTIONS.personalCareBase * lm);
  const ent = Math.round(LIVING_EXPENSE_ASSUMPTIONS.entertainmentBase * lm);
  const oth = Math.round(LIVING_EXPENSE_ASSUMPTIONS.householdMiscFlat);

  const breakdown: ExpenseBreakdown = {
    rent: safeRent,
    food: foodRes.amount,
    trans: safeCommute,
    util: utilRes.amount,
    net: netRes.amount,
    pers,
    ent,
    oth,
  };

  const itemMeta: Record<ExpenseCategory, ExpenseItemMeta> = {
    rent: {
      key: 'rent',
      sourceType: 'configured_planning_estimate',
      includedInRent: false,
      isManualOverride: false,
      note:
        getPropertyCategory(params.propType) === 'share'
          ? 'Your individual share of monthly rent (society maintenance excluded unless added).'
          : 'Estimated monthly rent (society maintenance excluded unless added).',
    },
    food: {
      key: 'food',
      sourceType: foodRes.sourceType,
      includedInRent: foodRes.includedInRent,
      isManualOverride: false,
      note: foodRes.note,
    },
    trans: {
      key: 'trans',
      sourceType: params.commuteIsOverride
        ? 'user_provided_value'
        : 'configured_planning_estimate',
      includedInRent: false,
      isManualOverride: Boolean(params.commuteIsOverride),
      note: params.commuteIsOverride
        ? 'User-provided monthly transport budget.'
        : 'Calculated via centralised commute engine.',
    },
    util: {
      key: 'util',
      sourceType: utilRes.sourceType,
      includedInRent: utilRes.includedInRent,
      isManualOverride: false,
      note: utilRes.note,
    },
    net: {
      key: 'net',
      sourceType: netRes.sourceType,
      includedInRent: netRes.includedInRent,
      isManualOverride: false,
      note: netRes.note,
    },
    pers: {
      key: 'pers',
      sourceType: 'configured_planning_estimate',
      includedInRent: false,
      isManualOverride: false,
      note: 'Personal care & grooming (domestic help is optional and excluded by default).',
    },
    ent: {
      key: 'ent',
      sourceType: 'configured_planning_estimate',
      includedInRent: false,
      isManualOverride: false,
      note: 'Weekend social, fitness & leisure planning estimate.',
    },
    oth: {
      key: 'oth',
      sourceType: 'configured_planning_estimate',
      includedInRent: false,
      isManualOverride: false,
      note: 'Household consumables & contingency buffer (society maintenance excluded).',
    },
  };

  if (params.useOverrides && params.overrides) {
    for (const key of Object.keys(breakdown) as ExpenseCategory[]) {
      if (key === 'trans') continue; // commute override already respected upstream
      const raw = params.overrides[key];
      if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
        breakdown[key] = Math.round(raw);
        itemMeta[key] = {
          ...itemMeta[key],
          sourceType: 'user_provided_value',
          isManualOverride: true,
          note: 'User-provided monthly override.',
        };
      }
    }
  }

  const total = Object.values(breakdown).reduce((sum, v) => sum + v, 0);

  const disclosureNotes: string[] = [
    'Monthly living-cost figures are configured planning estimates unless overridden by you.',
    'Society maintenance and domestic help are excluded by default so you can add them only if applicable.',
  ];
  if (isLegacyEstimate) {
    disclosureNotes.push('Preserving legacy saved benchmark assumptions.');
  }

  return {
    breakdown,
    total,
    inclusionsApplied: applyInclusions,
    activeInclusions,
    itemMeta,
    benchmarkVersion: isLegacyEstimate
      ? params.benchmarkVersion || 'legacy'
      : BENCHMARK_VERSION,
    isLegacyEstimate,
    disclosureNotes,
  };
}

/**
 * Symmetric moving, deposit, brokerage, and setup cost calculator.
 * Fixes Audit Finding A7 by using canonical city aliases and symmetric intercity
 * corridor lookup (A → B === B → A) and separating market custom vs. legal rules.
 */
export function calculateSymmetricMovingCosts(params: {
  fromCityName: string;
  destCityKey: CityKey;
  destCityName: string;
  destWorkplaceName?: string | null;
  rentMonthly: number;
  propType: PropertyType;
  defaultDepositMonths: number;
  depositMonthsRange: [number, number];
  standardBrokerageMonths: number;
  state: RelocationState;
}): MovingCostBreakdown {
  const sanitized = sanitizeMovingOverrides(params.state);
  const safeRent =
    typeof params.rentMonthly === 'number' &&
    Number.isFinite(params.rentMonthly) &&
    params.rentMonthly >= 0
      ? params.rentMonthly
      : 0;

  const moveInfo = classifyRelocationMove(
    params.fromCityName,
    params.destCityKey,
    params.destWorkplaceName
  );
  const depositLegal = CITY_DEPOSIT_LEGAL_CONTEXT[normalizeCityKey(params.destCityKey)];
  const isPg = getPropertyCategory(params.propType) === 'pg';

  // 1. Refundable Security Deposit (supports 0 months!)
  const depositMonths =
    sanitized.depositMonthsOverride !== undefined
      ? sanitized.depositMonthsOverride
      : params.defaultDepositMonths;
  const securityDeposit = Math.round(safeRent * depositMonths);

  // 2. Refundable Utility Deposit
  const refundableUtilityDeposit =
    sanitized.utilityDepositOverride !== undefined
      ? sanitized.utilityDepositOverride
      : isPg
      ? LIVING_EXPENSE_ASSUMPTIONS.utilityDeposit.pg
      : LIVING_EXPENSE_ASSUMPTIONS.utilityDeposit.standard;
  const totalRecoverableCapital = securityDeposit + refundableUtilityDeposit;

  // 3. Non-refundable Brokerage Fee (supports 0 months!)
  const brokerageMonths =
    sanitized.brokerageOverride !== undefined
      ? sanitized.brokerageOverride
      : params.standardBrokerageMonths;
  const brokerageFee = Math.round(safeRent * brokerageMonths);

  // 4. Symmetric Movers & Packers scaled by accommodation size
  const scaleMultiplier =
    LIVING_EXPENSE_ASSUMPTIONS.moversScaleByProperty[params.propType] ?? 1.0;
  const moversPackers =
    sanitized.moversOverride !== undefined
      ? sanitized.moversOverride
      : Math.round(moveInfo.baseMoversEstimate * scaleMultiplier);

  // 5. Relocation Travel & Transit
  const travelAndTransit =
    sanitized.travelTransitOverride !== undefined
      ? sanitized.travelTransitOverride
      : moveInfo.baseTravelEstimate;

  // 6. Initial Setup Reserve
  const defaultSetup = isPg
    ? LIVING_EXPENSE_ASSUMPTIONS.setupReserve.pg
    : LIVING_EXPENSE_ASSUMPTIONS.setupReserve.standard;
  const initialSetupReserve =
    sanitized.setupOverride !== undefined ? sanitized.setupOverride : defaultSetup;

  const totalNonRecoverableCost =
    brokerageFee + moversPackers + travelAndTransit + initialSetupReserve;
  const totalDay1CashRequired = totalRecoverableCapital + totalNonRecoverableCost;

  return {
    securityDeposit,
    depositMonths,
    refundableUtilityDeposit,
    totalRecoverableCapital,
    brokerageFee,
    brokerageMonths,
    moversPackers,
    travelAndTransit,
    initialSetupReserve,
    totalNonRecoverableCost,
    totalDay1CashRequired,
    totalMovingOutlay: totalDay1CashRequired,
    assumptions: {
      depositRule: `${depositMonths} months rent (${params.depositMonthsRange[0]}–${params.depositMonthsRange[1]} mo planning range for ${params.destCityName}; common practice, not legally mandated)`,
      brokerageRule:
        brokerageMonths === 0
          ? '0 brokerage (direct owner)'
          : `${brokerageMonths} month rent (editable agent fee assumption)`,
      movingDistanceTier: moveInfo.distanceTierLabel,
      setupRule: 'Move-in fees, internet setup & starter essentials (planning estimate)',
      recoverableNote:
        'Security deposit and utility meter deposits are refundable upon lease exit and treated as locked capital, not permanent expenses.',
      moveCategory: moveInfo.category,
      depositLegalNote: depositLegal.shortNote,
      sourceType: 'configured_planning_estimate',
    },
  };
}
