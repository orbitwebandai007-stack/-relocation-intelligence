import { CityKey } from '../../types';

import cityBengaluru from '../../assets/images/city_bengaluru_1798309872443.jpg';
import cityDelhiNcr from '../../assets/images/city_delhi_ncr_1798309871700.jpg';
import cityMumbai from '../../assets/images/city_mumbai_1798309874204.jpg';
import cityHyderabad from '../../assets/images/city_hyderabad_1798309874149.jpg';
import cityPune from '../../assets/images/city_pune_1798309874711.jpg';
import cityChennai from '../../assets/images/city_chennai_1798309871934.jpg';
import problemIllustration from '../../assets/images/relocation_confusion_map_1793873422959.jpg';

export const PROBLEM_SECTION_VISUAL = problemIllustration;

/**
 * Internally consistent illustrative Lucknow -> Bengaluru example.
 * Every landing page preview card derives its values from this single source of truth.
 */
export const ILLUSTRATIVE_MOVE = {
  origin: 'Lucknow',
  destination: 'Bengaluru',
  currentCtcLpa: 18,
  offerCtcLpa: 24,
  currentTakeHome: 112000,
  currentExpenses: 42000,
  offerTakeHome: 141000,
  offerExpenses: 62000,
  featuredLocality: 'Bellandur',
  featuredHousing: '1 BHK',
  featuredRent: 21000,
  featuredCommute: '~12 min public transit to ORR',
  depositMonths: 8,
  movingSetupCost: 39000,
} as const;

export const ILLUSTRATIVE_DERIVED = (() => {
  const m = ILLUSTRATIVE_MOVE;
  const currentSavings = m.currentTakeHome - m.currentExpenses; // ₹70,000
  const offerSavings = m.offerTakeHome - m.offerExpenses; // ₹79,000
  const savingsDelta = offerSavings - currentSavings; // +₹9,000
  const ctcGrowthPct = Math.round(((m.offerCtcLpa - m.currentCtcLpa) / m.currentCtcLpa) * 100); // +33%
  const savingsGrowthPct = Math.round((savingsDelta / currentSavings) * 100); // +13%
  const currentSavingsRatePct = Math.round((currentSavings / m.currentTakeHome) * 100); // 63%
  const offerSavingsRatePct = Math.round((offerSavings / m.offerTakeHome) * 100); // 56%
  const depositLock = m.featuredRent * m.depositMonths; // ₹1,68,000
  const totalUpfront = depositLock + m.movingSetupCost; // ₹2,07,000
  const setupRecoveryMonths = (m.movingSetupCost / savingsDelta).toFixed(1); // ~4.3 mo

  return {
    currentSavings,
    offerSavings,
    savingsDelta,
    ctcGrowthPct,
    savingsGrowthPct,
    currentSavingsRatePct,
    offerSavingsRatePct,
    depositLock,
    totalUpfront,
    setupRecoveryMonths,
  };
})();

export interface LandingLocalityPreview {
  rank: number;
  name: string;
  rent: number;
  commute: string;
  deposit: number;
  mode: string;
  /** SVG coordinates inside 220x200 schematic map */
  mapX: number;
  mapY: number;
  corridorPath: string;
}

export const LOCALITY_PREVIEWS: LandingLocalityPreview[] = [
  {
    rank: 1,
    name: 'Bellandur',
    rent: 21000,
    commute: '~12 min transit',
    deposit: 21000 * 8,
    mode: 'Public transit to ORR',
    mapX: 118,
    mapY: 112,
    corridorPath: 'M 118 112 L 152 104 L 152 86',
  },
  {
    rank: 2,
    name: 'Mahadevapura',
    rent: 23500,
    commute: '~18 min',
    deposit: 23500 * 8,
    mode: 'Cab / feeder to ORR',
    mapX: 146,
    mapY: 50,
    corridorPath: 'M 146 50 L 152 68 L 152 86',
  },
  {
    rank: 3,
    name: 'HSR Layout',
    rent: 26000,
    commute: '~24 min',
    deposit: 26000 * 8,
    mode: 'Bus / metro feeder to ORR',
    mapX: 74,
    mapY: 142,
    corridorPath: 'M 74 142 L 106 132 L 152 86',
  },
];

export interface LandingCityItem {
  key: CityKey;
  name: string;
  corridors: string;
  image: string;
  alt: string;
  fallbackTint: string;
}

export const LANDING_CITIES: LandingCityItem[] = [
  {
    key: 'blr',
    name: 'Bengaluru',
    corridors: 'ORR · Whitefield · HSR',
    image: cityBengaluru,
    alt: 'Tree-lined avenue and modern tech district buildings in Bengaluru',
    fallbackTint: '#DCE8D5',
  },
  {
    key: 'ncr',
    name: 'Delhi NCR',
    corridors: 'Gurugram · Noida · South Delhi',
    image: cityDelhiNcr,
    alt: 'Elevated metro concourse and glass office skyline in Gurugram, Delhi NCR at golden hour',
    fallbackTint: '#E9DFD3',
  },
  {
    key: 'bom',
    name: 'Mumbai',
    corridors: 'Powai · BKC · Lower Parel',
    image: cityMumbai,
    alt: 'Mumbai residential towers overlooking Powai Lake surrounded by green hills',
    fallbackTint: '#D8E2E4',
  },
  {
    key: 'hyd',
    name: 'Hyderabad',
    corridors: 'HITEC City · Gachibowli',
    image: cityHyderabad,
    alt: 'Modern glass office towers and wide boulevard in HITEC City, Hyderabad',
    fallbackTint: '#D6E2EC',
  },
  {
    key: 'pun',
    name: 'Pune',
    corridors: 'Kharadi · Hinjewadi · Baner',
    image: cityPune,
    alt: 'Sunlit tree-lined residential neighbourhood lane in Pune',
    fallbackTint: '#E6E2D3',
  },
  {
    key: 'che',
    name: 'Chennai',
    corridors: 'OMR · Guindy · Adyar',
    image: cityChennai,
    alt: 'Palm-lined coastal boulevard beside the Bay of Bengal in Chennai',
    fallbackTint: '#D9E8E6',
  },
];

export const HOW_IT_WORKS_STEPS = [
  {
    number: '01',
    title: 'Tell us about your opportunity.',
    description:
      'Enter your destination city, workplace location, current finances and offered compensation.',
  },
  {
    number: '02',
    title: 'Explore your costs and neighbourhoods.',
    description:
      'Shortlist neighbourhoods that fit your commute and housing preferences with transparent deposit estimates.',
  },
  {
    number: '03',
    title: 'Understand whether the move is worthwhile.',
    description:
      'Review your financial verdict, test what-if scenarios and compare multiple city plans side by side.',
  },
];

export const PRODUCT_PRINCIPLES = [
  {
    title: 'Transparent assumptions',
    description:
      'Every tax, rent, deposit and escalation assumption is shown alongside your numbers.',
  },
  {
    title: 'Editable estimates',
    description:
      'Adjust any expense category, commute mode or rent level to match your real lifestyle.',
  },
  {
    title: 'Personalised recommendations',
    description:
      'Neighbourhoods and verdicts reflect your own workplace, budget and savings goals.',
  },
  {
    title: 'No guaranteed outcomes',
    description:
      'Figures are indicative planning estimates, not financial advice or guaranteed savings.',
  },
];

export function formatLandingINR(amount: number): string {
  return '₹' + Math.round(amount).toLocaleString('en-IN');
}

export interface ScenarioProjection {
  baselinePoints: number[]; // cumulative savings at month 0, 12, 24, 36
  adjustedPoints: number[]; // cumulative savings at month 0, 12, 24, 36
  adjustedMonthlyY1: number;
  monthlyDeltaY1: number;
  threeYearDelta: number;
}

export function computeIllustrativeScenario(opts: {
  officeDays: 3 | 5;
  accommodation: '1bhk' | 'shared';
  escalationPct: 5 | 8;
}): ScenarioProjection {
  const baseSavingsY1 = ILLUSTRATIVE_DERIVED.offerSavings; // ₹79,000
  const baseRentY1 = ILLUSTRATIVE_MOVE.featuredRent; // ₹21,000

  const adjRentY1 = opts.accommodation === 'shared' ? 14000 : baseRentY1;
  const rentSavingsY1 = baseRentY1 - adjRentY1; // +₹7,000 if shared
  const commuteExtra = opts.officeDays === 5 ? 1200 : 0; // -₹1,200 if 5 days/wk

  const adjustedMonthlyY1 = baseSavingsY1 + rentSavingsY1 - commuteExtra;
  const rate = opts.escalationPct / 100;

  const baselinePoints = [0];
  const adjustedPoints = [0];

  for (let yr = 0; yr < 3; yr++) {
    const baseRentYr = Math.round(baseRentY1 * Math.pow(1 + rate, yr));
    const adjRentYr = Math.round(adjRentY1 * Math.pow(1 + rate, yr));

    const baseMoYr = baseSavingsY1 - (baseRentYr - baseRentY1);
    const adjMoYr = baseSavingsY1 + (baseRentY1 - adjRentYr) - commuteExtra;

    baselinePoints.push(baselinePoints[yr] + baseMoYr * 12);
    adjustedPoints.push(adjustedPoints[yr] + adjMoYr * 12);
  }

  return {
    baselinePoints,
    adjustedPoints,
    adjustedMonthlyY1,
    monthlyDeltaY1: adjustedMonthlyY1 - baseSavingsY1,
    threeYearDelta: adjustedPoints[3] - baselinePoints[3],
  };
}
