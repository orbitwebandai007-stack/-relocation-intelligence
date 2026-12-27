import {
  BenchmarkSourceType,
  CityKey,
  FoodHabit,
  LifestyleTier,
  PropertyType,
  RelocationDistanceCategory,
} from '../types';

export const BENCHMARK_VERSION = 'bench-v2';
export const BENCHMARK_LAST_REVIEWED = '2026-12-27';

export type CanonicalCityKey = 'blr' | 'ncr' | 'bom' | 'pun' | 'hyd' | 'che';

export interface BenchmarkRecord<T = number> {
  id: string;
  label: string;
  value: T;
  unit: string;
  sourceType: BenchmarkSourceType;
  sourceNote: string;
  lastReviewed: string;
}

export interface CityDepositLegalContext {
  cityKey: CanonicalCityKey;
  regionName: string;
  customaryDepositRangeMonths: [number, number];
  planningDefaultDepositMonths: number;
  statutorySummary: string;
  isStatutoryCapUniform: boolean;
  /** Short honest note distinguishing market practice from legal rules. */
  shortNote: string;
}

export interface VerifiedRegulatoryReference {
  id: string;
  title: string;
  jurisdiction: string;
  verifiedDate: string;
  summary: string;
  sourceLabel: string;
  url: string;
}

export interface MoveClassification {
  category: RelocationDistanceCategory;
  canonicalFromKey: CanonicalCityKey | null;
  canonicalFromLabel: string;
  canonicalDestKey: CanonicalCityKey;
  isSameMetro: boolean;
  baseMoversEstimate: number;
  baseTravelEstimate: number;
  distanceTierLabel: string;
  sourceType: BenchmarkSourceType;
}

/**
 * Honest planning disclaimer replacing prior unsupported third-party source attributions.
 * Neighbourhood-level rental datasets and utility tariffs are NOT pulled from live
 * MagicBricks, 99acres, Housing.com, or RBI indices.
 */
export const PLANNING_ESTIMATE_SOURCE_LABEL =
  'Configured planning estimate (not verified live market index)';

/**
 * Verified statutory references reviewed during Phase 2D.
 * Only legal/regulatory frameworks verified via official statutes & parliamentary summaries
 * are listed here. Micro-market rent datasets were NOT externally verifiable in structured form.
 */
export const VERIFIED_REGULATORY_REFERENCES: VerifiedRegulatoryReference[] = [
  {
    id: 'mta-2021',
    title: 'Model Tenancy Act, 2021 (Central template)',
    jurisdiction: 'India (non-binding unless enacted by the state)',
    verifiedDate: '2026-12-27',
    summary:
      'Recommends a 2-month cap on residential security deposits, but housing is a State subject—it applies only in states that enact equivalent legislation.',
    sourceLabel: 'PRS Legislative Research summary',
    url: 'https://prsindia.org',
  },
  {
    id: 'up-tenancy-2021',
    title: 'U.P. Regulation of Urban Premises Tenancy Act, 2021 (Sec. 11)',
    jurisdiction: 'Uttar Pradesh (incl. Noida & Greater Noida)',
    verifiedDate: '2026-12-27',
    summary:
      'Caps residential security deposits at 2 months’ rent in urban premises within Uttar Pradesh.',
    sourceLabel: 'Indian Kanoon / statutory text',
    url: 'https://indiankanoon.org',
  },
  {
    id: 'tn-tenancy-2017',
    title: 'Tamil Nadu Regulation of Rights and Responsibilities of Landlords and Tenants Act, 2017 (Sec. 11)',
    jurisdiction: 'Tamil Nadu (incl. Chennai)',
    verifiedDate: '2026-12-27',
    summary:
      'Sets a 3-month default cap on residential security deposits unless otherwise agreed in writing, and mandates refund within 1 month of vacating.',
    sourceLabel: 'Indian Kanoon / statutory text',
    url: 'https://indiankanoon.org',
  },
];

export const DATA_CREDIBILITY_LIMITATIONS = [
  'Structured locality-level rent datasets (e.g., MagicBricks PropIndex micro-market tables, 99acres, Housing.com, NoBroker) and official state DISCOM tariff slabs could not be accessed as verified machine-readable feeds.',
  'All rent benchmarks, food budgets, utility baselines, AC modifiers, internet costs, personal care, leisure, household misc, and moving cost tiers are manually configured planning estimates—editable to match your actual quotes.',
  'Security deposit ranges represent planning assumptions based on common market practices, not legally mandated amounts.',
];

/**
 * Base rent planning assumptions per city across 5 accommodation tiers:
 * [PG base, Shared room, Private room, 1 BHK, 2 BHK]
 * Classified as `configured_planning_estimate` (NOT live market quotes).
 */
export const BASE_RENT_BENCHMARKS: Record<CanonicalCityKey, number[]> = {
  blr: [8000, 6000, 11000, 18000, 28000],
  ncr: [8500, 6000, 11000, 18000, 28000],
  bom: [11000, 9000, 16000, 26000, 42000],
  pun: [7000, 5000, 9000, 15000, 24000],
  hyd: [7000, 5000, 9500, 15000, 24000],
  che: [7000, 5000, 9500, 15000, 24000],
};

/**
 * Non-rent monthly living expense planning assumptions (configured planning estimates).
 */
export const LIVING_EXPENSE_ASSUMPTIONS: {
  foodBase: Record<FoodHabit, number>;
  lifestyleMultiplier: Record<LifestyleTier, number>;
  utilityBaseByTier: {
    pg: number;
    share: number;
    b1OrStudio: number;
    b2: number;
  };
  internetMonthly: {
    pg: number;
    standard: number;
  };
  personalCareBase: number;
  entertainmentBase: number;
  householdMiscFlat: number;
  setupReserve: {
    pg: number;
    standard: number;
  };
  utilityDeposit: {
    pg: number;
    standard: number;
  };
  moversScaleByProperty: Partial<Record<PropertyType, number>>;
  sourceType: BenchmarkSourceType;
  lastReviewed: string;
} = {
  foodBase: {
    cook: 6500,
    mix: 9000,
    out: 13000,
  },
  lifestyleMultiplier: {
    bud: 0.85,
    mod: 1.0,
    comf: 1.25,
  },
  utilityBaseByTier: {
    pg: 500,
    share: 1200,
    b1OrStudio: 2200,
    b2: 3200,
  },
  internetMonthly: {
    pg: 700,
    standard: 1100,
  },
  personalCareBase: 3200,
  entertainmentBase: 3500,
  householdMiscFlat: 2200,
  setupReserve: {
    pg: 7000,
    standard: 20000,
  },
  utilityDeposit: {
    pg: 2000,
    standard: 5000,
  },
  moversScaleByProperty: {
    b2: 1.3,
    pg1: 0.6,
    pg2: 0.6,
    pg3: 0.6,
    sr: 0.6,
  },
  sourceType: 'configured_planning_estimate',
  lastReviewed: BENCHMARK_LAST_REVIEWED,
};

/**
 * Seasonal AC electricity modifier per city (configured planning estimates, INR/month).
 * Applied to non-PG accommodation unless utilities are marked included in rent.
 */
export const CITY_AC_MONTHLY_MODIFIERS: Record<CanonicalCityKey, BenchmarkRecord<number>> = {
  blr: {
    id: 'ac-blr',
    label: 'Bengaluru AC/climate power modifier',
    value: 1500,
    unit: 'INR/month',
    sourceType: 'configured_planning_estimate',
    sourceNote: 'Planning estimate for occasional cooling/geyser load; actual DISCOM bills vary by usage.',
    lastReviewed: BENCHMARK_LAST_REVIEWED,
  },
  ncr: {
    id: 'ac-ncr',
    label: 'Delhi NCR seasonal AC modifier',
    value: 6500,
    unit: 'INR/month',
    sourceType: 'configured_planning_estimate',
    sourceNote: 'Annualised planning estimate reflecting heavy summer AC usage across NCR.',
    lastReviewed: BENCHMARK_LAST_REVIEWED,
  },
  bom: {
    id: 'ac-bom',
    label: 'Mumbai MMR coastal AC modifier',
    value: 3500,
    unit: 'INR/month',
    sourceType: 'configured_planning_estimate',
    sourceNote: 'Planning estimate for humid coastal cooling load; actual bills vary by provider and tariff slab.',
    lastReviewed: BENCHMARK_LAST_REVIEWED,
  },
  pun: {
    id: 'ac-pun',
    label: 'Pune seasonal AC modifier',
    value: 1800,
    unit: 'INR/month',
    sourceType: 'configured_planning_estimate',
    sourceNote: 'Planning estimate for moderate cooling demand across Pune.',
    lastReviewed: BENCHMARK_LAST_REVIEWED,
  },
  hyd: {
    id: 'ac-hyd',
    label: 'Hyderabad seasonal AC modifier',
    value: 3000,
    unit: 'INR/month',
    sourceType: 'configured_planning_estimate',
    sourceNote: 'Planning estimate for warm summer cooling load.',
    lastReviewed: BENCHMARK_LAST_REVIEWED,
  },
  che: {
    id: 'ac-che',
    label: 'Chennai coastal AC modifier',
    value: 4000,
    unit: 'INR/month',
    sourceType: 'configured_planning_estimate',
    sourceNote: 'Planning estimate for extended tropical cooling demand.',
    lastReviewed: BENCHMARK_LAST_REVIEWED,
  },
};

/**
 * Security deposit context per metro region.
 * Explicitly separates common market practice from statutory rules so customs
 * are NEVER misrepresented as legally mandated.
 */
export const CITY_DEPOSIT_LEGAL_CONTEXT: Record<CanonicalCityKey, CityDepositLegalContext> = {
  blr: {
    cityKey: 'blr',
    regionName: 'Bengaluru (Karnataka)',
    customaryDepositRangeMonths: [6, 10],
    planningDefaultDepositMonths: 8,
    statutorySummary: 'No uniform statewide 2-month statutory cap enforced in practice.',
    isStatutoryCapUniform: false,
    shortNote:
      'Common market practice (6–10 mo), not a legal requirement. Editable to match your lease terms (including 0 mo).',
  },
  ncr: {
    cityKey: 'ncr',
    regionName: 'Delhi NCR (Delhi / Haryana / UP)',
    customaryDepositRangeMonths: [2, 3],
    planningDefaultDepositMonths: 2,
    statutorySummary:
      'UP Tenancy Act, 2021 (Sec. 11) caps residential deposits at 2 months in Noida/Greater Noida; Delhi/Haryana rely primarily on lease terms.',
    isStatutoryCapUniform: false,
    shortNote:
      'Planning default 2 mo (statutory 2-mo cap applies in UP/Noida; Delhi/Gurugram practice varies, commonly 2–3 mo).',
  },
  bom: {
    cityKey: 'bom',
    regionName: 'Mumbai MMR (Maharashtra)',
    customaryDepositRangeMonths: [6, 10],
    planningDefaultDepositMonths: 6,
    statutorySummary:
      'No uniform 2-month statutory cap enforced; standard agreements vary widely (commonly 2–3 mo in many apartments and up to 6+ mo in premium societies).',
    isStatutoryCapUniform: false,
    shortNote:
      'Planning estimate (6 mo), not legally mandated. Actual Mumbai agreements are frequently 2–6 mo—adjust to your lease quote.',
  },
  pun: {
    cityKey: 'pun',
    regionName: 'Pune (Maharashtra)',
    customaryDepositRangeMonths: [2, 4],
    planningDefaultDepositMonths: 3,
    statutorySummary: 'Deposit terms are governed primarily by mutual lease agreement rather than a uniform 2-month cap.',
    isStatutoryCapUniform: false,
    shortNote:
      'Common market practice (2–4 mo), not a legal requirement. Editable to match your lease terms.',
  },
  hyd: {
    cityKey: 'hyd',
    regionName: 'Hyderabad (Telangana)',
    customaryDepositRangeMonths: [2, 3],
    planningDefaultDepositMonths: 2,
    statutorySummary: 'Deposit terms are set by mutual lease agreement; 2–3 months is a common planning assumption.',
    isStatutoryCapUniform: false,
    shortNote:
      'Common market practice (2–3 mo), not a legal requirement. Editable to match your lease terms.',
  },
  che: {
    cityKey: 'che',
    regionName: 'Chennai (Tamil Nadu)',
    customaryDepositRangeMonths: [4, 6],
    planningDefaultDepositMonths: 5,
    statutorySummary:
      'Tamil Nadu Tenancy Act, 2017 (Sec. 11) sets a 3-month default cap unless agreed otherwise in writing; market practice often runs higher.',
    isStatutoryCapUniform: false,
    shortNote:
      'Planning estimate (5 mo) reflecting common practice, not a legal minimum. TN Tenancy Act sets a 3-mo default unless agreed otherwise.',
  },
};

export const CANONICAL_CITY_LABELS: Record<CanonicalCityKey, string> = {
  blr: 'Bengaluru',
  ncr: 'Delhi NCR',
  bom: 'Mumbai MMR',
  pun: 'Pune',
  hyd: 'Hyderabad',
  che: 'Chennai',
};

interface CityAliasEntry {
  metroKey: CanonicalCityKey;
  subCityGroup: string;
}

/**
 * Canonical city & locality alias table so variations like
 * "Bangalore"/"Bengaluru", "Gurgaon"/"Gurugram", "Delhi"/"Delhi NCR",
 * "Noida"/"Greater Noida", "Mumbai"/"Thane"/"Navi Mumbai" resolve accurately.
 */
const CITY_ALIAS_ENTRIES: Array<{ pattern: RegExp; metroKey: CanonicalCityKey; subCityGroup: string }> = [
  // Bengaluru
  { pattern: /\b(bengaluru|bangalore|blr|whitefield|electronic city|koramangala|indiranagar|hsr layout|bellandur|marathahalli|hebbal|yelahanka|sarjapur|manyata|mahadevapura)\b/i, metroKey: 'blr', subCityGroup: 'bengaluru' },
  // Delhi NCR sub-cities
  { pattern: /\b(greater noida)\b/i, metroKey: 'ncr', subCityGroup: 'greater_noida' },
  { pattern: /\b(noida)\b/i, metroKey: 'ncr', subCityGroup: 'noida' },
  { pattern: /\b(gurugram|gurgaon|cyber city|udyog vihar|dlf|golf course road|sohna road)\b/i, metroKey: 'ncr', subCityGroup: 'gurugram' },
  { pattern: /\b(faridabad)\b/i, metroKey: 'ncr', subCityGroup: 'faridabad' },
  { pattern: /\b(ghaziabad|indirapuram)\b/i, metroKey: 'ncr', subCityGroup: 'ghaziabad' },
  { pattern: /\b(delhi ncr|ncr)\b/i, metroKey: 'ncr', subCityGroup: 'ncr_region' },
  { pattern: /\b(new delhi|delhi|dwarka|saket|vasant kunj|connaught place|aerocity)\b/i, metroKey: 'ncr', subCityGroup: 'delhi' },
  // Mumbai MMR sub-cities
  { pattern: /\b(navi mumbai|vashi|belapur|kharghar|airoli)\b/i, metroKey: 'bom', subCityGroup: 'navi_mumbai' },
  { pattern: /\b(thane|ghodbunder)\b/i, metroKey: 'bom', subCityGroup: 'thane' },
  { pattern: /\b(kalyan|dombivli|vasai|virar|panvel)\b/i, metroKey: 'bom', subCityGroup: 'mmr_outer' },
  { pattern: /\b(mumbai mmr|mmr)\b/i, metroKey: 'bom', subCityGroup: 'mmr_region' },
  { pattern: /\b(mumbai|bombay|bom|bkc|bandra|andheri|powai|lower parel|worli|goregaon|malad)\b/i, metroKey: 'bom', subCityGroup: 'mumbai' },
  // Pune sub-cities
  { pattern: /\b(pimpri|chinchwad|pcmc)\b/i, metroKey: 'pun', subCityGroup: 'pcmc' },
  { pattern: /\b(pune|poona|hinjewadi|wakad|kharadi|baner|aundh|viman nagar|magarpatta|kothrud)\b/i, metroKey: 'pun', subCityGroup: 'pune' },
  // Hyderabad sub-cities
  { pattern: /\b(secunderabad)\b/i, metroKey: 'hyd', subCityGroup: 'secunderabad' },
  { pattern: /\b(hyderabad|hyd|cyberabad|gachibowli|hitec city|hitech city|madhapur|kondapur|nanakramguda|jubilee hills|banjara hills|kukatpally|tellapur)\b/i, metroKey: 'hyd', subCityGroup: 'hyderabad' },
  // Chennai sub-cities
  { pattern: /\b(tambaram|avadi)\b/i, metroKey: 'che', subCityGroup: 'chennai_outer' },
  { pattern: /\b(chennai|madras|omr|sholinganallur|thoraipakkam|perungudi|adyar|velachery|anna nagar|guindy|siruseri|medavakkam)\b/i, metroKey: 'che', subCityGroup: 'chennai' },
];

export function resolveCityAlias(input: string | null | undefined): CityAliasEntry | null {
  const cleaned = (input || '').trim();
  if (!cleaned) return null;
  for (const entry of CITY_ALIAS_ENTRIES) {
    if (entry.pattern.test(cleaned)) {
      return { metroKey: entry.metroKey, subCityGroup: entry.subCityGroup };
    }
  }
  return null;
}

export function normalizeCityKey(city: CityKey | string | null | undefined): CanonicalCityKey {
  if (city === 'blr' || city === 'ncr' || city === 'bom' || city === 'pun' || city === 'hyd' || city === 'che') {
    return city;
  }
  const alias = resolveCityAlias(city);
  return alias ? alias.metroKey : 'blr';
}

/**
 * Symmetric inter-city movers & packers baseline planning estimates (INR for ~1 BHK volume).
 * Keyed strictly by sorted canonical pair `a__b` so A→B ALWAYS equals B→A.
 */
export const SYMMETRIC_INTERCITY_MOVERS: Record<string, number> = {
  blr__che: 16000,
  blr__hyd: 20000,
  blr__pun: 24000,
  blr__bom: 28000,
  blr__ncr: 34000,
  bom__pun: 12000,
  bom__hyd: 22000,
  bom__che: 32000,
  bom__ncr: 34000,
  che__hyd: 20000,
  che__pun: 28000,
  che__ncr: 38000,
  hyd__pun: 20000,
  hyd__ncr: 34000,
  ncr__pun: 32000,
};

export const MOVING_DISTANCE_TIER_DEFAULTS = {
  sameCityMovers: 9000,
  sameCityTravel: 2500,
  intraMetroMovers: 12000,
  intraMetroTravel: 3500,
  unknownIntercityMovers: 26000,
  intercityTravel: 9000,
} as const;

export function getSymmetricIntercityMoversBase(
  a: CanonicalCityKey,
  b: CanonicalCityKey
): number {
  if (a === b) return MOVING_DISTANCE_TIER_DEFAULTS.intraMetroMovers;
  const pairKey = [a, b].sort().join('__');
  return SYMMETRIC_INTERCITY_MOVERS[pairKey] ?? MOVING_DISTANCE_TIER_DEFAULTS.unknownIntercityMovers;
}

/**
 * Classifies a relocation move symmetrically into `same_city`, `intra_metro`, or `intercity`
 * using canonical metro/alias resolution.
 */
export function classifyRelocationMove(
  fromCityName: string | null | undefined,
  destCityKey: CityKey,
  destWorkplaceName?: string | null
): MoveClassification {
  const canonicalDestKey = normalizeCityKey(destCityKey);
  const destLabel = CANONICAL_CITY_LABELS[canonicalDestKey];
  const rawFrom = (fromCityName || '').trim();
  const fromAlias = resolveCityAlias(rawFrom);
  const destWpAlias = resolveCityAlias(destWorkplaceName);

  // If origin matches the same canonical metro region as destination
  if (fromAlias && fromAlias.metroKey === canonicalDestKey) {
    // Check whether it is truly same sub-city vs. satellite city within the same metro region
    const isDirectMetroMatch =
      !rawFrom ||
      fromAlias.subCityGroup === 'bengaluru' ||
      fromAlias.subCityGroup === 'pune' ||
      fromAlias.subCityGroup === 'hyderabad' ||
      fromAlias.subCityGroup === 'chennai' ||
      fromAlias.subCityGroup === 'mumbai' ||
      fromAlias.subCityGroup === 'ncr_region' ||
      fromAlias.subCityGroup === 'mmr_region';

    const matchesSpecificDestSubCity = Boolean(
      destWpAlias &&
        destWpAlias.metroKey === canonicalDestKey &&
        destWpAlias.subCityGroup === fromAlias.subCityGroup
    );

    if (matchesSpecificDestSubCity || (isDirectMetroMatch && !destWpAlias)) {
      return {
        category: 'same_city',
        canonicalFromKey: fromAlias.metroKey,
        canonicalFromLabel: CANONICAL_CITY_LABELS[fromAlias.metroKey],
        canonicalDestKey,
        isSameMetro: true,
        baseMoversEstimate: MOVING_DISTANCE_TIER_DEFAULTS.sameCityMovers,
        baseTravelEstimate: MOVING_DISTANCE_TIER_DEFAULTS.sameCityTravel,
        distanceTierLabel: `Same-city move within ${destLabel} (planning estimate)`,
        sourceType: 'configured_planning_estimate',
      };
    }

    // Check if origin is literally the same core city as destination (e.g. Bangalore -> Bengaluru even with Whitefield wp)
    const destCoreGroup: Record<CanonicalCityKey, string> = {
      blr: 'bengaluru',
      pun: 'pune',
      hyd: 'hyderabad',
      che: 'chennai',
      bom: 'mumbai',
      ncr: 'ncr_region',
    };
    const isSingleCoreMetro =
      canonicalDestKey === 'blr' ||
      canonicalDestKey === 'pun' ||
      canonicalDestKey === 'hyd' ||
      canonicalDestKey === 'che';
    if (
      fromAlias.subCityGroup === destCoreGroup[canonicalDestKey] &&
      (isSingleCoreMetro || !destWpAlias || destWpAlias.subCityGroup === fromAlias.subCityGroup)
    ) {
      return {
        category: 'same_city',
        canonicalFromKey: fromAlias.metroKey,
        canonicalFromLabel: CANONICAL_CITY_LABELS[fromAlias.metroKey],
        canonicalDestKey,
        isSameMetro: true,
        baseMoversEstimate: MOVING_DISTANCE_TIER_DEFAULTS.sameCityMovers,
        baseTravelEstimate: MOVING_DISTANCE_TIER_DEFAULTS.sameCityTravel,
        distanceTierLabel: `Same-city move within ${destLabel} (planning estimate)`,
        sourceType: 'configured_planning_estimate',
      };
    }

    return {
      category: 'intra_metro',
      canonicalFromKey: fromAlias.metroKey,
      canonicalFromLabel: rawFrom || CANONICAL_CITY_LABELS[fromAlias.metroKey],
      canonicalDestKey,
      isSameMetro: true,
      baseMoversEstimate: MOVING_DISTANCE_TIER_DEFAULTS.intraMetroMovers,
      baseTravelEstimate: MOVING_DISTANCE_TIER_DEFAULTS.intraMetroTravel,
      distanceTierLabel: `Intra-metro move (${rawFrom} → ${destLabel} corridor, planning estimate)`,
      sourceType: 'configured_planning_estimate',
    };
  }

  // Inter-city move (symmetric pair lookup when origin is a supported metro)
  if (fromAlias) {
    const baseMoversEstimate = getSymmetricIntercityMoversBase(
      fromAlias.metroKey,
      canonicalDestKey
    );
    const fromLabel = CANONICAL_CITY_LABELS[fromAlias.metroKey];
    return {
      category: 'intercity',
      canonicalFromKey: fromAlias.metroKey,
      canonicalFromLabel: fromLabel,
      canonicalDestKey,
      isSameMetro: false,
      baseMoversEstimate,
      baseTravelEstimate: MOVING_DISTANCE_TIER_DEFAULTS.intercityTravel,
      distanceTierLabel: `Inter-city corridor (${fromLabel} ↔ ${destLabel}, planning estimate)`,
      sourceType: 'configured_planning_estimate',
    };
  }

  // Origin outside the 6 supported metros — transparent fallback planning estimate
  return {
    category: 'intercity',
    canonicalFromKey: null,
    canonicalFromLabel: rawFrom || 'Origin city',
    canonicalDestKey,
    isSameMetro: false,
    baseMoversEstimate: MOVING_DISTANCE_TIER_DEFAULTS.unknownIntercityMovers,
    baseTravelEstimate: MOVING_DISTANCE_TIER_DEFAULTS.intercityTravel,
    distanceTierLabel: `Inter-city move (${rawFrom || 'Origin'} → ${destLabel}, standard planning estimate)`,
    sourceType: 'configured_planning_estimate',
  };
}
