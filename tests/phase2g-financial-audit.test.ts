import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CITIES,
  PROPERTIES,
  calculateMovingCosts,
  calculateNeighbourhoods,
  createFreshJourney,
  estimateExpenses,
  evaluateRelocationVerdict,
  getChosenNeighbourhood,
} from '../src/data/relocationData';
import {
  BASE_RENT_BENCHMARKS,
  CITY_AC_MONTHLY_MODIFIERS,
  SYMMETRIC_INTERCITY_MOVERS,
  classifyRelocationMove,
  getSymmetricIntercityMoversBase,
  type CanonicalCityKey,
} from '../src/data/benchmarks';
import {
  EPFO_WAGE_CEILING_2026,
  SALARY_MODEL_VERSION,
  calculateNewRegimeTaxFY2627,
  estimateSalaryFromCtc,
  resolveAuthoritativeSalary,
} from '../src/services/salaryCalculator';
import {
  COMMUTE_MODEL_VERSION,
  DEFAULT_COMMUTE_ASSUMPTIONS,
  DEFAULT_WORKING_WEEKS_PER_MONTH,
  calculateCommuteCosts,
} from '../src/services/commuteCalculator';
import {
  calculateLivingExpenses,
  calculateSymmetricMovingCosts,
} from '../src/services/expenseCalculator';
import {
  PROJECTION_MODEL_VERSION,
  calculateCurrentCityProjection,
  calculateMultiYearProjection,
  effectiveMonthlyRateFromAnnual,
} from '../src/services/projectionCalculator';
import {
  VERDICT_MODEL_VERSION,
  VERDICT_THRESHOLDS,
  calculateRelocationVerdict,
  evaluateCashReadiness,
  parseAvailableFundsInput,
  parseEmergencyBufferInput,
} from '../src/services/verdictCalculator';
import {
  computeFinancialCore,
  resolveCommuteMetrics,
} from '../src/services/financialCore';
import {
  buildBlueprintPdfPayload,
  computeRelocationFinancials,
} from '../src/services/financialEngine';
import { applyStateUpdateWithInvalidation } from '../src/services/stateLifecycle';
import {
  SAVED_PLANS_STORAGE_KEY,
  deriveDetailedPlanMetrics,
  loadWorkspacePlans,
} from '../src/services/workspaceStorage';
import { generateBlueprintPdf } from '../src/services/blueprintPdfService';
import {
  MovingCostBreakdown,
  PropertyType,
  RelocationState,
  ScoredNeighbourhood,
  TransportMode,
} from '../src/types';

// ---------------------------------------------------------------------------
// Helpers (synthetic test fixtures only — NOT verified market data)
// ---------------------------------------------------------------------------

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function refTaxBeforeCessFY2627(taxableIncome: number): number {
  if (taxableIncome <= 0) return 0;
  const slabs: Array<[number, number]> = [
    [400_000, 0],
    [800_000, 0.05],
    [1_200_000, 0.1],
    [1_600_000, 0.15],
    [2_000_000, 0.2],
    [2_400_000, 0.25],
    [Infinity, 0.3],
  ];
  let prev = 0;
  let tax = 0;
  for (const [cap, rate] of slabs) {
    if (taxableIncome <= prev) break;
    tax += (Math.min(taxableIncome, cap) - prev) * rate;
    prev = cap;
  }
  if (taxableIncome <= 1_200_000) {
    tax = Math.max(0, tax - Math.min(tax, 60_000));
  } else {
    tax = Math.min(tax, taxableIncome - 1_200_000);
  }
  const surThresholds: Array<[number, number]> = [
    [20_000_000, 0.25],
    [10_000_000, 0.15],
    [5_000_000, 0.1],
  ];
  for (const [thr, rate] of surThresholds) {
    if (taxableIncome > thr) {
      const baseAtThr = refTaxBeforeCessFY2627(thr);
      const raw = tax * (1 + rate);
      tax = Math.min(raw, baseAtThr + (taxableIncome - thr));
      break;
    }
  }
  return tax;
}

function refTotalAnnualTax(taxableIncome: number): number {
  return Math.round(refTaxBeforeCessFY2627(Math.floor(taxableIncome)) * 1.04);
}

function makeMovingMock(overrides: Partial<MovingCostBreakdown> = {}): MovingCostBreakdown {
  return {
    depositMonths: 4,
    securityDeposit: 100_000,
    refundableUtilityDeposit: 5_000,
    totalRecoverableCapital: 105_000,
    brokerageMonths: 1,
    brokerageFee: 25_000,
    moversPackers: 20_000,
    travelAndTransit: 9_000,
    initialSetupReserve: 20_000,
    totalNonRecoverableCost: 74_000,
    totalDay1CashRequired: 179_000,
    totalMovingOutlay: 179_000,
    assumptions: {
      depositRule: '4 months',
      brokerageRule: '1 month',
      movingDistanceTier: 'Inter-city planning estimate',
      setupRule: 'Setup estimate',
      recoverableNote: 'Deposits refundable.',
    },
    ...overrides,
  };
}

function makeBaseState(overrides: Partial<RelocationState> = {}): RelocationState {
  return createFreshJourney({
    from: 'Lucknow',
    originSelected: true,
    city: 'blr',
    destinationSelected: true,
    wp: { name: 'Whitefield · ITPL', lat: 12.9698, lng: 77.75 },
    wpConfirmed: true,
    salaryInputMode: 'manual_take_home',
    manualMonthlyTakeHome: 120_000,
    sal: 120_000,
    currentSal: 80_000,
    currentExpenses: 40_000,
    com: 10_000,
    prop: 'b1',
    acc: 'alone',
    food: 'mix',
    tr: 'combo',
    life: 'mod',
    officeDaysPerWeek: 5,
    maxc: 45,
    sel: [0],
    preferredNeighbourhoodId: 0,
    isCompleted: true,
    lastAssessmentStep: 9,
    ...overrides,
  });
}

// ===========================================================================
// 1. SALARY & TAXATION AUDIT (FY 2026–27 New Tax Regime + EPFO ₹25k ceiling)
// ===========================================================================

test('2G Salary: exact slab, rebate, marginal relief, surcharge, and 25% cap match independent formula', () => {
  const checkpoints = [
    0,
    400_000,
    400_001,
    800_000,
    800_001,
    1_200_000,
    1_200_001,
    1_250_000,
    1_270_588,
    1_270_589,
    1_600_000,
    2_000_000,
    2_400_000,
    5_000_000,
    5_000_001,
    5_100_000,
    10_000_000,
    10_000_001,
    10_200_000,
    20_000_000,
    20_000_001,
    20_500_000,
    50_000_000, // Above ₹5Cr: New Regime surcharge must stay capped at 25%
  ];

  for (const income of checkpoints) {
    const actual = calculateNewRegimeTaxFY2627(income);
    const expected = refTotalAnnualTax(income);
    assert.equal(
      actual.totalAnnualTax,
      expected,
      `Tax mismatch at taxableIncome=${income}: actual=${actual.totalAnnualTax}, expected=${expected}`
    );
  }

  assert.equal(calculateNewRegimeTaxFY2627(50_000_000).surchargeRate, 0.25);
});

test('2G Salary: zero-tax threshold for salaried individual is ₹12,75,000 fixed gross cash', () => {
  const res = estimateSalaryFromCtc(1_275_000, {
    variablePayPct: 0,
    pfMode: 'none',
    includeGratuity: false,
    professionalTaxMonthly: 0,
  });
  assert.equal(res.annualFixedGrossCash, 1_275_000);
  assert.equal(res.standardDeduction, 75_000);
  assert.equal(res.taxableIncome, 1_200_000);
  assert.equal(res.tax.totalAnnualTax, 0);
  assert.equal(res.annualFixedTakeHome, 1_275_000);
});

test('2G Salary: monotonic take-home across EPFO ₹25k ceiling, rebate, and surcharge boundaries (Case L)', () => {
  // Check monotonicity across fine-grained CTC steps around every statutory cliff
  const ranges: Array<[number, number, number]> = [
    [700_000, 900_000, 5_000], // EPFO ₹25k wage base crossover
    [1_250_000, 1_450_000, 2_000], // Section 156 rebate marginal relief
    [5_000_000, 5_400_000, 10_000], // 10% surcharge threshold
    [10_000_000, 10_600_000, 20_000], // 15% surcharge threshold
    [20_000_000, 21_500_000, 50_000], // 25% surcharge threshold
  ];

  for (const [start, end, step] of ranges) {
    let prevNet = -1;
    let prevCtc = start;
    for (let ctc = start; ctc <= end; ctc += step) {
      const est = estimateSalaryFromCtc(ctc, {
        variablePayPct: 0,
        basicPctOfFixed: 40,
        pfMode: 'capped',
        includeGratuity: false,
        professionalTaxMonthly: 200,
      });
      assert.ok(
        est.annualFixedTakeHome >= prevNet,
        `Non-monotonic take-home between CTC ${prevCtc} (${prevNet}) and ${ctc} (${est.annualFixedTakeHome})`
      );
      prevNet = est.annualFixedTakeHome;
      prevCtc = ctc;
    }
  }

  // Verify EPFO ₹25,000 cap produces ₹3,000/mo employer and employee PF for high CTC
  const highCtc = estimateSalaryFromCtc(6_000_000, { pfMode: 'capped' });
  assert.equal(EPFO_WAGE_CEILING_2026, 25_000);
  assert.equal(highCtc.employerPfAnnual, 36_000);
  assert.equal(highCtc.employeePfAnnual, 36_000);
  assert.equal(highCtc.monthlyEmployeePf, 3_000);
  assert.ok(highCtc.professionalTaxAnnual <= 2_500);
});

test('2G Salary: manual monthly take-home always overrides CTC estimate without re-deducting tax', () => {
  const s = makeBaseState({
    salaryInputMode: 'manual_take_home',
    manualMonthlyTakeHome: 135_000,
    annualLpa: 24,
    sal: 99_999, // intentionally stale
  });
  const auth = resolveAuthoritativeSalary(s);
  assert.equal(auth.source, 'manual_take_home');
  assert.equal(auth.authoritativeMonthlyTakeHome, 135_000);
  assert.equal(auth.isUserProvided, true);
});

// ===========================================================================
// 2. TRANSPORTATION AUDIT (all 5 modes × 0..7 office days + edge cases)
// ===========================================================================

test('2G Commute: independent reference math across all 5 modes and 0..7 office days', () => {
  const modes: TransportMode[] = ['pub', 'two', 'car', 'cab', 'combo'];
  const roadKm = 12.5;
  const w = DEFAULT_WORKING_WEEKS_PER_MONTH; // 4.33

  for (const mode of modes) {
    for (let days = 0; days <= 7; days++) {
      const res = calculateCommuteCosts({
        oneWayRoadKm: roadKm,
        oneWayDurationMin: 35,
        baselineDurationMin: 22,
        transportMode: mode,
        officeDaysPerWeek: days,
      });

      const monthlyDays = +(days * w).toFixed(2);
      const trips = days === 0 ? 0 : +(monthlyDays * 2).toFixed(2);
      const dist = days === 0 ? 0 : +(roadKm * trips).toFixed(1);

      assert.equal(res.monthlyOfficeDays, monthlyDays);
      assert.equal(res.monthlyCommuteTrips, trips);
      assert.equal(res.monthlyCommuteDistanceKm, dist);
      assert.equal(res.fixedMonthlyCost + res.variableMonthlyCost, res.calculatedMonthlyTotal);

      if (mode === 'pub') {
        const expectedVar = Math.round(trips * (20 + roadKm * 3));
        assert.equal(res.fixedMonthlyCost, 0);
        assert.equal(res.variableMonthlyCost, expectedVar);
      } else if (mode === 'two') {
        const expectedFuel = Math.round(dist * (102 / 45));
        const expectedMaint = Math.round(dist * 1.5);
        assert.equal(res.fixedMonthlyCost, 0);
        assert.equal(res.variableMonthlyCost, expectedFuel + expectedMaint);
      } else if (mode === 'car') {
        const expectedFuel = Math.round(dist * (102 / 14));
        const expectedMaint = Math.round(dist * 3.5);
        const expectedPark = days === 0 ? 0 : Math.round(monthlyDays * 60);
        assert.equal(res.fixedMonthlyCost, 1_500);
        assert.equal(res.variableMonthlyCost, expectedFuel + expectedMaint + expectedPark);
      } else if (mode === 'cab') {
        const expectedVar = Math.round(trips * (40 + roadKm * 20));
        assert.equal(res.fixedMonthlyCost, 0);
        assert.equal(res.variableMonthlyCost, expectedVar);
      } else {
        const pubCost = Math.round(trips * 0.55 * (20 + roadKm * 3));
        const cabCost = Math.round(trips * 0.45 * (40 + roadKm * 20));
        assert.equal(res.fixedMonthlyCost, 0);
        assert.equal(res.variableMonthlyCost, pubCost + cabCost);
      }
    }
  }
});

test('2G Commute: zero-distance, monthly pass, and manual override never double-count or scale', () => {
  // Zero distance
  const zeroDist = calculateCommuteCosts({
    oneWayRoadKm: 0,
    transportMode: 'cab',
    officeDaysPerWeek: 5,
  });
  assert.equal(zeroDist.variableMonthlyCost, 0);
  assert.equal(zeroDist.totalMonthlyCost, 0);

  // Public monthly pass covers per-trip fares
  const withPass = calculateCommuteCosts({
    oneWayRoadKm: 18,
    transportMode: 'pub',
    officeDaysPerWeek: 6,
    assumptions: { publicMonthlyPassCost: 1_800 },
  });
  assert.equal(withPass.fixedMonthlyCost, 1_800);
  assert.equal(withPass.variableMonthlyCost, 0);
  assert.equal(withPass.totalMonthlyCost, 1_800);

  // Manual override including 0 never scales with office days
  const ov0 = calculateCommuteCosts({
    oneWayRoadKm: 20,
    transportMode: 'car',
    officeDaysPerWeek: 7,
    manualMonthlyOverride: 0,
  });
  assert.equal(ov0.isManualOverride, true);
  assert.equal(ov0.totalMonthlyCost, 0);

  const ov5 = calculateCommuteCosts({
    oneWayRoadKm: 20,
    transportMode: 'cab',
    officeDaysPerWeek: 5,
    manualMonthlyOverride: 3_200,
  });
  const ov1 = calculateCommuteCosts({
    oneWayRoadKm: 20,
    transportMode: 'cab',
    officeDaysPerWeek: 1,
    manualMonthlyOverride: 3_200,
  });
  assert.equal(ov5.totalMonthlyCost, 3_200);
  assert.equal(ov1.totalMonthlyCost, 3_200);
  assert.ok(DEFAULT_COMMUTE_ASSUMPTIONS.carFixedOwnershipMonthly === 1_500);
});

// ===========================================================================
// 3. HOUSING & LIVING EXPENSE AUDIT (6 metros × 9 properties + symmetry)
// ===========================================================================

test('2G Expenses: all 6 metros × 9 property types reconcile cleanly without NaN', () => {
  const cities: CanonicalCityKey[] = ['blr', 'ncr', 'bom', 'pun', 'hyd', 'che'];
  const props = Object.keys(PROPERTIES) as PropertyType[];

  for (const city of cities) {
    assert.equal(
      CITIES[city].acMonthlyModifier,
      CITY_AC_MONTHLY_MODIFIERS[city].value,
      `AC modifier drift between CITIES and CITY_AC_MONTHLY_MODIFIERS for ${city}`
    );

    for (const prop of props) {
      const cat = PROPERTIES[prop][1];
      const baseRent = Math.round(BASE_RENT_BENCHMARKS[city][PROPERTIES[prop][2]] * PROPERTIES[prop][3]);
      const res = calculateLivingExpenses({
        cityKey: city,
        propType: prop,
        rentMonthly: baseRent,
        commuteMonthly: 2_000,
        foodHabit: 'mix',
        lifestyleTier: 'mod',
        benchmarkVersion: 'bench-v2',
      });
      const sum = Object.values(res.breakdown).reduce((a, b) => a + b, 0);
      assert.equal(res.total, sum);
      assert.ok(Number.isFinite(res.total) && res.total > 0);
      if (cat === 'pg') {
        assert.equal(res.breakdown.util, 500);
        assert.equal(res.breakdown.net, 700);
      }
    }
  }
});

test('2G Expenses: symmetric intercity movers costs (A→B === B→A) across all 15 pairs', () => {
  const cities: CanonicalCityKey[] = ['blr', 'ncr', 'bom', 'pun', 'hyd', 'che'];
  let pairsChecked = 0;
  for (let i = 0; i < cities.length; i++) {
    for (let j = i + 1; j < cities.length; j++) {
      const a = cities[i];
      const b = cities[j];
      const ab = getSymmetricIntercityMoversBase(a, b);
      const ba = getSymmetricIntercityMoversBase(b, a);
      assert.equal(ab, ba, `Asymmetric movers estimate for ${a} <-> ${b}`);
      const key = [a, b].sort().join('__');
      assert.equal(ab, SYMMETRIC_INTERCITY_MOVERS[key]);
      pairsChecked++;
    }
  }
  assert.equal(pairsChecked, 15);
  assert.equal(classifyRelocationMove('Bangalore', 'blr').category, 'same_city');
});

test('2G Expenses: PG inclusions prevent double counting and zero overrides persist (Cases F & G)', () => {
  const pgIncluded = calculateLivingExpenses({
    cityKey: 'blr',
    propType: 'pg2',
    rentMonthly: 10_000,
    commuteMonthly: 0,
    foodHabit: 'out',
    lifestyleTier: 'comf',
    accommodationInclusions: {
      mealsIncluded: true,
      utilitiesIncluded: true,
      internetIncluded: true,
    },
    benchmarkVersion: 'bench-v2',
  });
  assert.equal(pgIncluded.breakdown.food, 0);
  assert.equal(pgIncluded.breakdown.util, 0);
  assert.equal(pgIncluded.breakdown.net, 0);

  // Separate uncovered food/utility budgets are preserved
  const pgSeparate = calculateLivingExpenses({
    cityKey: 'blr',
    propType: 'pg2',
    rentMonthly: 10_000,
    commuteMonthly: 0,
    foodHabit: 'out',
    lifestyleTier: 'comf',
    accommodationInclusions: {
      mealsIncluded: true,
      utilitiesIncluded: true,
      internetIncluded: true,
      separateFoodBudget: 2_500,
      separateUtilityBudget: 800,
    },
    benchmarkVersion: 'bench-v2',
  });
  assert.equal(pgSeparate.breakdown.food, 2_500);
  assert.equal(pgSeparate.breakdown.util, 800);
  assert.equal(pgSeparate.breakdown.net, 0);

  // Legitimate ₹0 manual overrides
  const zeroOverrides = calculateLivingExpenses({
    cityKey: 'blr',
    propType: 'b1',
    rentMonthly: 20_000,
    commuteMonthly: 0,
    foodHabit: 'mix',
    lifestyleTier: 'mod',
    overrides: { rent: 0, food: 0, util: 0 },
    useOverrides: true,
    benchmarkVersion: 'bench-v2',
  });
  assert.equal(zeroOverrides.breakdown.rent, 0);
  assert.equal(zeroOverrides.breakdown.food, 0);
  assert.equal(zeroOverrides.breakdown.util, 0);
  assert.equal(zeroOverrides.total, zeroOverrides.breakdown.net + zeroOverrides.breakdown.pers + zeroOverrides.breakdown.ent + zeroOverrides.breakdown.oth);
});

// ===========================================================================
// 4. THREE-YEAR PROJECTION-V2 AUDIT (independent reference calculation)
// ===========================================================================

test('2G Projection: independent month-by-month compounding matches projection-v2', () => {
  const takeHomeY1 = 120_000;
  const rentY1 = 25_000;
  const nonRentY1 = 20_000;
  const commitments = 10_000;
  const salGrowth = 8;
  const rentEsc = 6;
  const infl = 5;
  const annRet = 12;
  const nonRefund = 60_000;

  const r = Math.pow(1 + annRet / 100, 1 / 12) - 1;
  let refBal = 0;
  let refContrib = 0;
  let refGrowth = 0;
  for (let m = 1; m <= 36; m++) {
    const yr = Math.floor((m - 1) / 12);
    const s =
      takeHomeY1 * Math.pow(1 + salGrowth / 100, yr) -
      commitments -
      rentY1 * Math.pow(1 + rentEsc / 100, yr) -
      nonRentY1 * Math.pow(1 + infl / 100, yr);
    const ret = refBal > 0 ? refBal * r : 0;
    refContrib += s;
    refGrowth += ret;
    refBal = refBal + ret + s;
  }

  const actual = calculateMultiYearProjection({
    projectedMonthlyTakeHome: takeHomeY1,
    monthlyRent: rentY1,
    monthlyNonRentExpenses: nonRentY1,
    monthlyCommitments: commitments,
    annualSalaryGrowthPct: salGrowth,
    annualRentIncreasePct: rentEsc,
    annualNonRentInflationPct: infl,
    annualInvestmentReturnPct: annRet,
    durationMonths: 36,
    nonRefundableRelocationCost: nonRefund,
    refundableDepositLocked: 100_000,
  });

  assert.equal(actual.modelVersion, PROJECTION_MODEL_VERSION);
  assert.ok(Math.abs(actual.assumptions.effectiveMonthlyReturnRate - r) < 1e-12);
  assert.ok(Math.abs(actual.cumulativeContributions - refContrib) < 1e-6);
  assert.ok(Math.abs(actual.hypotheticalInvestmentGrowth - refGrowth) < 1e-6);
  assert.ok(Math.abs(actual.endingBalance - refBal) < 1e-6);
  assert.ok(Math.abs(actual.netAfterNonRefundableCost - (refBal - nonRefund)) < 1e-6);
});

test('2G Projection: negative annual return reduces positive balance and never applies to deficits', () => {
  const negReturn = calculateMultiYearProjection({
    projectedMonthlyTakeHome: 60_000,
    monthlyRent: 20_000,
    monthlyNonRentExpenses: 20_000,
    monthlyCommitments: 0,
    annualInvestmentReturnPct: -10,
    durationMonths: 12,
  });
  assert.ok(negReturn.hypotheticalInvestmentGrowth < 0);
  assert.ok(negReturn.endingBalance < negReturn.cumulativeContributions);

  const deficit = calculateMultiYearProjection({
    projectedMonthlyTakeHome: 30_000,
    monthlyRent: 20_000,
    monthlyNonRentExpenses: 20_000,
    monthlyCommitments: 5_000,
    annualInvestmentReturnPct: 12,
    durationMonths: 12,
  });
  assert.equal(deficit.cumulativeContributions, -180_000);
  assert.equal(deficit.hypotheticalInvestmentGrowth, 0);
  assert.equal(deficit.endingBalance, -180_000);
  assert.equal(deficit.hasDeficitMonths, true);
  assert.equal(deficit.endsNegative, true);
  assert.throws(() => effectiveMonthlyRateFromAnnual(-100), RangeError);
});

test('2G Projection Audit [DEFECT-2G-01]: quantifies compounding overstatement when upfront non-refundable cost is deducted only at end', () => {
  // If ₹1,00,000 non-refundable cost is spent on Day 1 and paid from future monthly savings,
  // starting at ₹0 and subtracting ₹1,00,000 only at month 36 lets that ₹1L effectively compound
  // instead of reducing investable capital during recovery.
  const nonRefund = 100_000;
  const r = Math.pow(1 + 12 / 100, 1 / 12) - 1;
  const monthlySavings = 20_000;

  const actual = calculateMultiYearProjection({
    projectedMonthlyTakeHome: monthlySavings,
    monthlyRent: 0,
    monthlyNonRentExpenses: 0,
    monthlyCommitments: 0,
    annualInvestmentReturnPct: 12,
    durationMonths: 36,
    nonRefundableRelocationCost: nonRefund,
  });

  // Independent cashflow model where ₹1,00,000 is funded out of earliest monthly savings before investing
  let balAfterUpfront = -nonRefund;
  for (let m = 1; m <= 36; m++) {
    const ret = balAfterUpfront > 0 ? balAfterUpfront * r : 0;
    balAfterUpfront = balAfterUpfront + ret + monthlySavings;
  }

  const overstatement = actual.netAfterNonRefundableCost - balAfterUpfront;
  // Documented defect check: under current projection-v2, overstatement is > ₹30,000 at 12% p.a. over 36 mo.
  assert.ok(
    Math.abs(overstatement) < 1,
    `DEFECT-2G-01 confirmed: projection-v2 overstates 3-year net balance by ₹${Math.round(
      overstatement
    ).toLocaleString('en-IN')} at 12% p.a. when ₹1,00,000 non-refundable cost is subtracted only at end (actual=${Math.round(
      actual.netAfterNonRefundableCost
    )}, cashflow-funded=${Math.round(balAfterUpfront)})`
  );
});

// ===========================================================================
// 5. VERDICT & CASH READINESS AUDIT (Cases A–E, I, K + boundaries)
// ===========================================================================

test('2G Verdict [DEFECT-2G-02]: zero additional monthly savings with zero non-refundable cost must NOT be highly_favourable (Case I)', () => {
  const core = computeFinancialCore({
    currentTakeHome: 100_000,
    currentLiving: 50_000,
    commitments: 0,
    projectedTakeHome: 100_000,
    projectedLiving: 50_000,
    refundableDeposit: 100_000,
    refundableUtilityDeposit: 0,
    nonRefundableCost: 0,
  });
  const verdict = calculateRelocationVerdict({
    originCity: 'Pune',
    destCityName: 'Bengaluru',
    neighbourhoodName: 'Whitefield',
    workplaceName: 'ITPL',
    core,
    expenseBreakdown: {
      rent: 20_000,
      food: 10_000,
      trans: 4_000,
      util: 3_000,
      net: 1_000,
      pers: 4_000,
      ent: 4_000,
      oth: 4_000,
    },
    movingCosts: makeMovingMock({
      totalNonRecoverableCost: 0,
      brokerageFee: 0,
      moversPackers: 0,
      travelAndTransit: 0,
      initialSetupReserve: 0,
      refundableUtilityDeposit: 0,
      totalDay1CashRequired: 100_000,
      totalMovingOutlay: 100_000,
    }),
    commute: {
      effectiveMin: 20,
      roadKm: 6,
      isFullyRemote: false,
      durationApplicable: true,
      isModeledFallback: false,
      maxAcceptableCommute: 45,
    },
    availableFunds: 200_000,
    bufferPreference: { mode: 'none' },
    salaryIsEstimated: false,
    hasManualExpenseOverrides: false,
    hasAppliedScenario: false,
  });

  assert.equal(verdict.savingsDeltaMonthly, 0);
  assert.notEqual(
    verdict.attractivenessStatus,
    'highly_favourable',
    `DEFECT-2G-02 confirmed: ₹0/mo savings change with ₹0 non-refundable cost received '${verdict.attractivenessStatus}' (${verdict.headline})`
  );
});

test('2G Verdict: exact VERDICT_THRESHOLDS boundary verification (Cases A, B, C, D, E, K)', () => {
  const makeV = (opts: {
    curSav?: number;
    destTake?: number;
    destLiv?: number;
    com?: number;
    nonRef?: number;
    min?: number | null;
    remote?: boolean;
    funds?: number | null;
    buf?: { mode: 'none' } | { mode: 'amount'; amount: number } | { mode: 'months'; months: number };
  }) => {
    const destTake = opts.destTake ?? 100_000;
    const destLiv = opts.destLiv ?? 50_000;
    const com = opts.com ?? 0;
    const curSav = opts.curSav ?? 30_000;
    const nonRef = opts.nonRef ?? 60_000;
    const core = computeFinancialCore({
      currentTakeHome: curSav + 30_000,
      currentLiving: 30_000,
      commitments: 0,
      projectedTakeHome: destTake,
      projectedLiving: destLiv,
      refundableDeposit: 100_000,
      refundableUtilityDeposit: 0,
      nonRefundableCost: nonRef,
    });
    return calculateRelocationVerdict({
      originCity: 'Lucknow',
      destCityName: 'Bengaluru',
      neighbourhoodName: 'Whitefield',
      workplaceName: 'ITPL',
      core,
      expenseBreakdown: {
        rent: 20_000,
        food: 10_000,
        trans: 4_000,
        util: 3_000,
        net: 1_000,
        pers: 4_000,
        ent: 4_000,
        oth: 4_000,
      },
      movingCosts: makeMovingMock({
        securityDeposit: 100_000,
        refundableUtilityDeposit: 0,
        totalRecoverableCapital: 100_000,
        totalNonRecoverableCost: nonRef,
        totalDay1CashRequired: 100_000 + nonRef,
        totalMovingOutlay: 100_000 + nonRef,
      }),
      commute: {
        effectiveMin: opts.min === undefined ? 30 : opts.min,
        roadKm: opts.remote ? 0 : 10,
        isFullyRemote: Boolean(opts.remote),
        durationApplicable: !opts.remote,
        isModeledFallback: false,
        maxAcceptableCommute: 45,
      },
      availableFunds: opts.funds,
      bufferPreference: opts.buf ?? { mode: 'none' },
      salaryIsEstimated: false,
      hasManualExpenseOverrides: false,
      hasAppliedScenario: false,
    });
  };

  // Case A: Standard favourable
  const caseA = makeV({ curSav: 30_000, destTake: 100_000, destLiv: 50_000, nonRef: 60_000, funds: 250_000 });
  assert.equal(caseA.attractivenessStatus, 'highly_favourable');
  assert.equal(caseA.cashReadiness.status, 'ready');
  assert.equal(caseA.cashReadiness.bufferAssessed, false);

  // Surplus threshold exact boundary: 11999 vs 12000
  assert.equal(makeV({ curSav: 38_001, destTake: 100_000, destLiv: 50_000 }).pillars.surplus.status, 'warning');
  assert.equal(makeV({ curSav: 38_000, destTake: 100_000, destLiv: 50_000 }).pillars.surplus.status, 'pass');
  assert.equal(VERDICT_THRESHOLDS.surplus.strongMonthlyGain, 12_000);

  // Case B: Higher salary, lower savings
  const caseB = makeV({ curSav: 60_000, destTake: 110_000, destLiv: 60_000, funds: 200_000 });
  assert.equal(caseB.attractivenessStatus, 'financially_challenging');

  // Case C: Attractive + cash-constrained
  const caseC = makeV({ curSav: 30_000, destTake: 100_000, destLiv: 50_000, nonRef: 60_000, funds: 50_000 });
  assert.equal(caseC.attractivenessStatus, 'highly_favourable');
  assert.equal(caseC.cashReadiness.status, 'shortfall');
  assert.equal(caseC.cashReadiness.fundingShortfall, 110_000);

  // Case D: Deficit + cash-ready
  const caseD = makeV({ curSav: 30_000, destTake: 40_000, destLiv: 50_000, nonRef: 60_000, funds: 500_000 });
  assert.equal(caseD.attractivenessStatus, 'high_financial_risk');
  assert.equal(caseD.cashReadiness.status, 'ready');

  // Case E: Fully remote
  const caseE = makeV({ curSav: 30_000, destTake: 100_000, destLiv: 50_000, nonRef: 60_000, remote: true, min: null });
  assert.equal(caseE.pillars.commute.status, 'not_applicable');
  assert.equal(caseE.attractivenessStatus, 'highly_favourable');

  // Case K: Zero income & missing commute & unknown funds
  const caseK = makeV({ destTake: 0, funds: undefined });
  assert.equal(caseK.attractivenessStatus, 'incomplete');
  assert.equal(caseK.attractivenessTone, 'unavailable');
  assert.equal(caseK.cashReadiness.status, 'unknown');
  assert.equal(caseK.destSavingsRate, null);

  // Cash readiness exact match, zero funds, limited buffer, invalid inputs
  assert.equal(makeV({ funds: 0 }).cashReadiness.status, 'shortfall');
  assert.equal(makeV({ funds: 160_000 }).cashReadiness.status, 'ready');
  assert.equal(makeV({ funds: 180_000, buf: { mode: 'amount', amount: 50_000 } }).cashReadiness.status, 'limited_buffer');
  assert.equal(parseAvailableFundsInput('').value, undefined);
  assert.equal(parseAvailableFundsInput('0').value, 0);
  assert.equal(parseAvailableFundsInput('-100').valid, false);
  assert.equal(parseEmergencyBufferInput('months', '40').valid, false);
  assert.equal(evaluateCashReadiness({
    availableFunds: NaN,
    movingCosts: makeMovingMock(),
    totalLivingExpenses: 40_000,
    commitments: 0,
    totalUpfrontCash: 100_000,
    refundableDeposit: 60_000,
    refundableUtilityDeposit: 0,
    nonRefundableCost: 40_000,
  }).status, 'unknown');
});

// ===========================================================================
// 6. ARCHITECTURE, NEIGHBOURHOOD, LEGACY & CROSS-SCREEN PARITY AUDITS
// ===========================================================================

test('2G Architecture [DEFECT-2G-03]: calculateNeighbourhoods with sal=0 and tgt=0 must not produce NaN scores', () => {
  const s = makeBaseState({
    salaryInputMode: 'estimate_from_ctc',
    annualLpa: undefined,
    manualMonthlyTakeHome: undefined,
    sal: 0,
    com: 0,
    tgt: 0,
    tm: 'calc',
  });
  const scored = calculateNeighbourhoods('blr', s.wp, s);
  for (const area of scored) {
    assert.ok(
      Number.isFinite(area.scoreBreakdown.savings) && Number.isFinite(area.sc),
      `DEFECT-2G-03 confirmed: NaN score for ${area.a[0]} when sal=0 and tgt=0 (savings=${area.scoreBreakdown.savings}, sc=${area.sc})`
    );
  }
});

test('2G Architecture [DEFECT-2G-04]: calculateNeighbourhoods must honor resolveAuthoritativeSalary over stale state.sal', () => {
  const s = makeBaseState({
    salaryInputMode: 'manual_take_home',
    manualMonthlyTakeHome: 150_000,
    sal: 90_000, // stale
    sel: [0],
  });
  const scored = calculateNeighbourhoods('blr', s.wp, s);
  const picked = getChosenNeighbourhood(s, scored);
  const expectedSurplus = 150_000 - picked.x.tot - s.com;
  assert.equal(
    picked.monthlySurplus,
    expectedSurplus,
    `DEFECT-2G-04 confirmed: calculateNeighbourhoods used stale state.sal (actual=${picked.monthlySurplus}, expected=${expectedSurplus})`
  );
});

test('2G Architecture [DEFECT-2G-05]: modeled fallback commute duration should agree between calculateNeighbourhoods and estimateExpenses', () => {
  const s = makeBaseState({
    wp: { name: 'MG Road / CBD', lat: 12.9756, lng: 77.6068 },
    tr: 'two',
    officeDaysPerWeek: 5,
    resolvedRoute: null,
  });
  const scored = calculateNeighbourhoods('blr', s.wp, s);
  const area = scored.find((a) => a.a[0] === 'Whitefield')!;
  assert.equal(
    area.peakMin,
    area.x.min,
    `DEFECT-2G-05 confirmed: modeled fallback commute duration diverges (area.peakMin=${area.peakMin} vs area.x.min=${area.x.min})`
  );
});

test('2G Architecture [DEFECT-2G-06]: financialEngine must not pair recomputed verdict-v2 label with legacy verdictModelVersion', () => {
  const legacyState = createFreshJourney({
    from: 'Pune',
    originSelected: true,
    city: 'blr',
    destinationSelected: true,
    wp: { name: 'Whitefield · ITPL', lat: 12.9698, lng: 77.75 },
    wpConfirmed: true,
    sal: 120_000,
    currentSal: 80_000,
    currentExpenses: 40_000,
    com: 10_000,
    sel: [0],
    isCompleted: true,
    lastAssessmentStep: 9,
    verdictModelVersion: 'legacy-v1',
    legacyVerdictSnapshot: {
      status: 'highly_favourable',
      badgeLabel: 'Old Strong Move',
      headline: 'Legacy headline',
      rationale: 'Legacy rationale',
      savedAt: '2026-01-01T00:00:00.000Z',
    },
  });
  const fin = computeRelocationFinancials(legacyState);
  // Either verdictModelVersion reflects the engine that computed verdictLabel ('verdict-v2'),
  // OR verdictLabel reflects the preserved legacy label ('Old Strong Move').
  const isConsistent =
    (fin.verdictModelVersion === VERDICT_MODEL_VERSION && fin.hasLegacyVerdict) ||
    fin.verdictLabel === 'Old Strong Move';
  assert.ok(
    isConsistent,
    `DEFECT-2G-06 confirmed: financialEngine pairs verdictLabel='${fin.verdictLabel}' (verdict-v2) with verdictModelVersion='${fin.verdictModelVersion}'`
  );
});

test('2G Scenario & Parity (Case H): applied scenario updates financialEngine, workspaceStorage, and PDF payload identically', () => {
  const base = makeBaseState({
    availableSavings: 300_000,
    emergencyBufferPreference: { mode: 'months', months: 3 },
  });
  const finBase = computeRelocationFinancials(base);

  const appliedState = applyStateUpdateWithInvalidation(base, {
    appliedScenario: {
      officeDays: 0,
      baselineOfficeDays: 5,
      housingMode: 'current',
      housingLabel: finBase.baseline.housingLabel,
      annualRentIncreasePct: 5,
      annualSalaryGrowthPct: 6,
      annualNonRentInflationPct: 4,
      investmentReturnRate: 8,
      projectionDurationMonths: 36,
      projectionModelVersion: PROJECTION_MODEL_VERSION,
      adjustedRent: finBase.baseline.expenseBreakdown.rent,
      adjustedCommute: 0,
      adjustedUtilities: finBase.baseline.expenseBreakdown.util,
      adjustedMonthlyExpenses:
        finBase.baseline.core.projectedLiving - finBase.baseline.expenseBreakdown.trans,
      adjustedMonthlySavings:
        finBase.baseline.core.projectedSavings + finBase.baseline.expenseBreakdown.trans,
      adjustedSavingsRate:
        ((finBase.baseline.core.projectedSavings + finBase.baseline.expenseBreakdown.trans) /
          finBase.baseline.core.projectedTakeHome) *
        100,
      adjustedDeposit: finBase.baseline.core.refundableDeposit,
      adjustedNonRecoverableCost: finBase.baseline.core.nonRefundableCost,
      adjustedDay1Cash: finBase.baseline.core.totalUpfrontCash,
      monthlyDelta: finBase.baseline.expenseBreakdown.trans,
      wealth1Yr: 0,
      wealth3Yr: 0,
      appliedAt: '2026-12-27T00:00:00.000Z',
    },
  });

  // Changing availableSavings & buffer must NOT clear appliedScenario
  const withFundsChanged = applyStateUpdateWithInvalidation(appliedState, {
    availableSavings: 150_000,
    emergencyBufferPreference: { mode: 'amount', amount: 50_000 },
  });
  assert.ok(withFundsChanged.appliedScenario !== null);

  const finEff = computeRelocationFinancials(withFundsChanged);
  assert.equal(finEff.verdict?.pillars.commute.status, 'not_applicable');
  assert.equal(finEff.effective.core.projectedLiving, withFundsChanged.appliedScenario!.adjustedMonthlyExpenses);
  assert.equal(finEff.effective.core.additionalMonthlySavings, finEff.effective.core.projectedSavings - finEff.effective.core.currentSavings);

  // Storage & PDF parity
  const storage = createMemoryStorage();
  storage.setItem(
    SAVED_PLANS_STORAGE_KEY,
    JSON.stringify([
      {
        id: 'plan_2g_h',
        origin: 'Lucknow',
        city: 'Bengaluru',
        isCompleted: true,
        stateSnapshot: { ...withFundsChanged, savedPlanId: 'plan_2g_h' },
      },
    ])
  );
  const loaded = loadWorkspacePlans(createFreshJourney(), storage);
  assert.equal(loaded.completedPlans.length, 1);
  const summary = loaded.completedPlans[0];
  const detailed = deriveDetailedPlanMetrics(summary);
  const pdfPayload = buildBlueprintPdfPayload(withFundsChanged, finEff);

  assert.equal(summary.destTakeHome, finEff.effective.core.projectedTakeHome);
  assert.equal(summary.destLiving, finEff.effective.core.projectedLiving);
  assert.equal(summary.destSavings, finEff.effective.core.projectedSavings);
  assert.equal(summary.day1Cash, finEff.effective.core.totalUpfrontCash);
  assert.equal(summary.cashReadinessStatus, finEff.verdict?.cashReadiness.status);
  assert.equal(detailed.projection3YrBalance, finEff.projections.effective.endingBalance);
  assert.equal(pdfPayload.destSavings, finEff.effective.core.projectedSavings);
  assert.equal(pdfPayload.totalDay1Cash, finEff.effective.core.totalUpfrontCash);
  assert.equal(pdfPayload.cashReadiness?.status, finEff.verdict?.cashReadiness.status);

  // PDF smoke generation (structure only — NOT visual rendering verification)
  const pdf = generateBlueprintPdf(pdfPayload);
  assert.ok(pdf.blob.size > 2_000);
  assert.ok(pdf.filename.endsWith('.pdf'));

  // Sanity check model versions are preserved
  assert.equal(SALARY_MODEL_VERSION, 'fy2026-27-v2');
  assert.equal(COMMUTE_MODEL_VERSION, 'commute-v2');
  assert.equal(PROJECTION_MODEL_VERSION, 'projection-v2');
  assert.equal(VERDICT_MODEL_VERSION, 'verdict-v2');
  assert.ok(calculateCurrentCityProjection({
    currentMonthlyTakeHome: 80_000,
    currentMonthlyLivingExpenses: 40_000,
    monthlyCommitments: 10_000,
    annualRentIncreasePct: 5,
    annualNonRentInflationPct: 4,
    durationMonths: 36,
  }).isSimplifiedComparison);
  assert.ok(calculateMovingCosts('Lucknow', 'blr', 25_000, 'b1', base).totalDay1CashRequired > 0);
  assert.ok(estimateExpenses('blr', CITIES.blr.areas[0], base.wp!, true, base).tot > 0);
  assert.ok(calculateSymmetricMovingCosts({
    fromCityName: 'Pune',
    destCityKey: 'blr',
    destCityName: 'Bengaluru',
    rentMonthly: 20_000,
    propType: 'b1',
    defaultDepositMonths: 8,
    depositMonthsRange: [6, 10],
    standardBrokerageMonths: 1,
    state: base,
  }).totalDay1CashRequired === calculateSymmetricMovingCosts({
    fromCityName: 'Bengaluru',
    destCityKey: 'pun',
    destCityName: 'Pune',
    rentMonthly: 20_000,
    propType: 'b1',
    defaultDepositMonths: 8,
    depositMonthsRange: [6, 10],
    standardBrokerageMonths: 1,
    state: base,
  }).totalDay1CashRequired);
  assert.ok(evaluateRelocationVerdict('blr', finEff.chosenArea, withFundsChanged, finEff.effective.movingCosts).modelVersion === VERDICT_MODEL_VERSION);
  assert.ok(resolveCommuteMetrics(finEff.chosenArea, withFundsChanged.resolvedRoute).roadKm >= 0);
});
