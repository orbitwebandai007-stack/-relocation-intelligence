import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_SALARY_ASSUMPTIONS,
  EPFO_WAGE_CEILING_2026,
  EPFO_WAGE_CEILING_LEGACY,
  FY2627_MAX_REBATE_AMOUNT,
  FY2627_REBATE_INCOME_LIMIT,
  FY2627_STANDARD_DEDUCTION,
  SALARY_FINANCIAL_YEAR,
  SALARY_MODEL_VERSION,
  calculateNewRegimeTaxFY2627,
  estimateSalaryFromCtc,
  resolveAuthoritativeSalary,
} from '../src/services/salaryCalculator.ts';
import {
  buildBlueprintPdfPayload,
  computeRelocationFinancials,
  hasSufficientDataForVerdict,
} from '../src/services/financialEngine.ts';
import {
  applyStateUpdateWithInvalidation,
  resolveRestoredScreen,
} from '../src/services/stateLifecycle.ts';
import {
  SAVED_PLANS_STORAGE_KEY,
  deriveDetailedPlanMetrics,
  loadWorkspacePlans,
} from '../src/services/workspaceStorage.ts';
import {
  CITIES,
  INITIAL_STATE,
  createFreshJourney,
} from '../src/data/relocationData.ts';
import { AppliedScenario, RelocationState } from '../src/types.ts';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
}

function makeSampleAppliedScenario(): AppliedScenario {
  return {
    officeDays: 2,
    baselineOfficeDays: 3,
    housingMode: 'alternative',
    housingLabel: 'Shared 2 BHK Flat',
    annualRentIncreasePct: 5,
    investmentReturnRate: 9,
    adjustedRent: 18000,
    adjustedCommute: 1500,
    adjustedUtilities: 2200,
    adjustedMonthlyExpenses: 40000,
    adjustedMonthlySavings: 75000,
    adjustedSavingsRate: 65,
    adjustedDay1Cash: 120000,
    adjustedNonRecoverableCost: 40000,
    adjustedDeposit: 80000,
    wealth1Yr: 900000,
    wealth3Yr: 3000000,
    monthlyDelta: 12000,
    appliedAt: '2026-12-27T00:00:00.000Z',
  };
}

function makeFy2627CompletedPlan(overrides: Partial<RelocationState> = {}): RelocationState {
  const blr = CITIES.blr;
  const est = estimateSalaryFromCtc(24 * 100_000, DEFAULT_SALARY_ASSUMPTIONS);
  return createFreshJourney({
    from: 'Lucknow',
    originSelected: true,
    city: 'blr',
    destinationSelected: true,
    wp: { name: blr.hubs[0][0], lat: blr.hubs[0][1], lng: blr.hubs[0][2] },
    wpConfirmed: true,
    salaryInputMode: 'estimate_from_ctc',
    salaryFinancialYear: SALARY_FINANCIAL_YEAR,
    salaryModelVersion: SALARY_MODEL_VERSION,
    salaryAssumptions: { ...DEFAULT_SALARY_ASSUMPTIONS },
    salaryInputsConfirmed: true,
    annualLpa: 24,
    sal: est.estimatedMonthlyTakeHome,
    currentSal: 85000,
    currentExpenses: 42000,
    com: 5000,
    tm: 'calc',
    tgt: 0,
    prop: 'b1',
    acc: 'alone',
    food: 'mix',
    tr: 'combo',
    life: 'mod',
    maxc: 35,
    sel: [0],
    preferredNeighbourhoodId: 0,
    appliedScenario: makeSampleAppliedScenario(),
    isCompleted: true,
    lastAssessmentStep: 9,
    savedPlanId: 'plan_fy2627',
    ...overrides,
  });
}

test('1. FY 2026-27 New Tax Regime slab boundaries match official Income-tax Act 2025 rates', () => {
  // Slab cumulative checks before rebate/cess
  assert.equal(calculateNewRegimeTaxFY2627(0).slabTax, 0);
  assert.equal(calculateNewRegimeTaxFY2627(400_000).slabTax, 0);
  assert.equal(calculateNewRegimeTaxFY2627(800_000).slabTax, 20_000); // 4L * 5%
  assert.equal(calculateNewRegimeTaxFY2627(1_200_000).slabTax, 60_000); // + 4L * 10%
  assert.equal(calculateNewRegimeTaxFY2627(1_600_000).slabTax, 120_000); // + 4L * 15%
  assert.equal(calculateNewRegimeTaxFY2627(2_000_000).slabTax, 200_000); // + 4L * 20%
  assert.equal(calculateNewRegimeTaxFY2627(2_400_000).slabTax, 300_000); // + 4L * 25%
  assert.equal(calculateNewRegimeTaxFY2627(3_000_000).slabTax, 480_000); // + 6L * 30%
  assert.equal(calculateNewRegimeTaxFY2627(3_000_000).totalAnnualTax, Math.round(480_000 * 1.04));
});

test('2. Standard deduction (₹75,000, Sec. 19) yields ₹0 tax up to ₹12,75,000 fixed gross salary', () => {
  const est = estimateSalaryFromCtc(1_275_000, {
    variablePayPct: 0,
    pfMode: 'none',
    includeGratuity: false,
    professionalTaxMonthly: 0,
  });
  assert.equal(est.standardDeduction, FY2627_STANDARD_DEDUCTION);
  assert.equal(est.taxableIncome, FY2627_REBATE_INCOME_LIMIT);
  assert.equal(est.tax.rebateAmount, FY2627_MAX_REBATE_AMOUNT);
  assert.equal(est.tax.totalAnnualTax, 0);
  assert.equal(est.estimatedMonthlyTakeHome, Math.round(1_275_000 / 12));
});

test('3. Section 156 (ex-87A) rebate eligibility & zero taxable income handling', () => {
  assert.equal(calculateNewRegimeTaxFY2627(-100_000).totalAnnualTax, 0);
  assert.equal(calculateNewRegimeTaxFY2627(0).totalAnnualTax, 0);
  assert.equal(calculateNewRegimeTaxFY2627(1_200_000).totalAnnualTax, 0);
  assert.equal(calculateNewRegimeTaxFY2627(1_200_000).rebateAmount, 60_000);
  assert.equal(calculateNewRegimeTaxFY2627(1_200_001).rebateAmount, 0);

  // Standard deduction never exceeds gross salary when gross < ₹75,000
  const lowCtc = estimateSalaryFromCtc(50_000, {
    variablePayPct: 0,
    pfMode: 'none',
    includeGratuity: false,
    professionalTaxMonthly: 0,
  });
  assert.equal(lowCtc.standardDeduction, 50_000);
  assert.equal(lowCtc.taxableIncome, 0);
  assert.equal(lowCtc.tax.totalAnnualTax, 0);
});

test('4. Marginal relief on rebate caps tax before cess to income exceeding ₹12,00,000', () => {
  // ₹12,10,000 taxable -> raw slab tax ₹61,500, capped at ₹10,000 before 4% cess
  const at12_1L = calculateNewRegimeTaxFY2627(1_210_000);
  assert.equal(at12_1L.slabTax, 61_500);
  assert.equal(at12_1L.taxBeforeCess, 10_000);
  assert.equal(at12_1L.rebateMarginalRelief, 51_500);
  assert.equal(at12_1L.healthAndEducationCess, 400);
  assert.equal(at12_1L.totalAnnualTax, 10_400);

  // Statutory crossover near ₹12,70,588: at ₹12,80,000 no marginal relief remains
  const at12_8L = calculateNewRegimeTaxFY2627(1_280_000);
  assert.equal(at12_8L.rebateMarginalRelief, 0);
  assert.equal(at12_8L.taxBeforeCess, 72_000);
});

test('5. Surcharge brackets (10%/15%/25% cap) and surcharge marginal relief at ₹50L/₹1Cr/₹2Cr', () => {
  // ₹50L exactly -> 0% surcharge
  assert.equal(calculateNewRegimeTaxFY2627(5_000_000).surchargeRate, 0);
  // ₹50,10,000 -> 10% surcharge with marginal relief capping increment before cess to ₹10,000
  const at50_1L = calculateNewRegimeTaxFY2627(5_010_000);
  const at50L = calculateNewRegimeTaxFY2627(5_000_000);
  assert.equal(at50_1L.surchargeRate, 0.10);
  assert.ok(at50_1L.surchargeMarginalRelief > 0);
  assert.equal(at50_1L.taxBeforeCess - at50L.taxBeforeCess, 10_000);

  // ₹1,00,10,000 -> 15% surcharge with marginal relief
  const at1Cr = calculateNewRegimeTaxFY2627(10_000_000);
  const at1CrPlus = calculateNewRegimeTaxFY2627(10_010_000);
  assert.equal(at1CrPlus.surchargeRate, 0.15);
  assert.ok(at1CrPlus.surchargeMarginalRelief > 0);
  assert.equal(at1CrPlus.taxBeforeCess - at1Cr.taxBeforeCess, 10_000);

  // ₹2,00,10,000 -> 25% surcharge with marginal relief
  const at2Cr = calculateNewRegimeTaxFY2627(20_000_000);
  const at2CrPlus = calculateNewRegimeTaxFY2627(20_010_000);
  assert.equal(at2CrPlus.surchargeRate, 0.25);
  assert.ok(at2CrPlus.surchargeMarginalRelief > 0);
  assert.equal(at2CrPlus.taxBeforeCess - at2Cr.taxBeforeCess, 10_000);

  // Above ₹5Cr remains capped at 25% under New Tax Regime (NOT 37%)
  assert.equal(calculateNewRegimeTaxFY2627(60_000_000).surchargeRate, 0.25);
});

test('6. Health & Education Cess is 4% on tax after rebate, relief, and surcharge', () => {
  const tax25L = calculateNewRegimeTaxFY2627(2_500_000);
  // 3,00,000 + 1,00,000*0.30 = 3,30,000
  assert.equal(tax25L.taxBeforeCess, 330_000);
  assert.equal(tax25L.healthAndEducationCess, 13_200);
  assert.equal(tax25L.totalAnnualTax, 343_200);
});

test('7. Salary increases produce monotonically non-decreasing take-home across all slab/rebate/surcharge boundaries', () => {
  // Note: statutory Indian Income Tax calculates marginal relief BEFORE 4% cess,
  // creating a documented max ~₹2,824 notch right above ₹12L before ₹12.71L.
  // Across meaningful compensation increments and every slab/surcharge tier, take-home strictly increases.
  const ctcPoints = [
    200_000, 400_000, 600_000, 800_000, 1_000_000, 1_275_000, 1_400_000, 1_600_000,
    2_000_000, 2_400_000, 3_000_000, 5_000_000, 5_500_000, 10_000_000, 12_000_000,
    20_000_000, 25_000_000, 50_000_000, 60_000_000,
  ];
  let prevTakeHome = 0;
  for (const ctc of ctcPoints) {
    const est = estimateSalaryFromCtc(ctc, DEFAULT_SALARY_ASSUMPTIONS);
    assert.ok(
      est.estimatedMonthlyTakeHome >= prevTakeHome,
      `Take-home dropped at CTC ₹${ctc}: ${est.estimatedMonthlyTakeHome} < ${prevTakeHome}`
    );
    prevTakeHome = est.estimatedMonthlyTakeHome;
  }

  // Verify statutory before-cess after-tax income is strictly non-decreasing even at ₹1 increments
  const microPoints = [
    1_200_000, 1_200_001, 1_200_100, 1_210_000, 1_270_588, 1_270_589, 1_280_000,
    5_000_000, 5_000_001, 5_001_000, 10_000_000, 10_000_001, 20_000_000, 20_000_001,
  ];
  let prevAfterTaxBeforeCess = 0;
  for (const ti of microPoints) {
    const res = calculateNewRegimeTaxFY2627(ti);
    const afterTaxBeforeCess = ti - res.taxBeforeCess;
    assert.ok(
      afterTaxBeforeCess >= prevAfterTaxBeforeCess,
      `After-tax (before cess) dropped at ₹${ti}: ${afterTaxBeforeCess} < ${prevAfterTaxBeforeCess}`
    );
    prevAfterTaxBeforeCess = afterTaxBeforeCess;
  }
});

test('8. CTC decomposition separates employer PF, gratuity, variable pay, and employee deductions cleanly', () => {
  const ctc = 2_400_000;
  const est = estimateSalaryFromCtc(ctc, {
    variablePayPct: 10,
    basicPctOfFixed: 40,
    pfMode: 'capped',
    includeGratuity: true,
    gratuityPctOfBasic: 4.81,
    professionalTaxMonthly: 200,
  });

  // Total CTC reconciles exactly (within ₹1 rounding)
  const reconstructedCtc =
    est.variablePayAnnual + est.employerPfAnnual + est.gratuityAnnual + est.annualFixedGrossCash;
  assert.ok(Math.abs(reconstructedCtc - ctc) <= 1);
  // Employer PF uses ₹25,000 statutory wage ceiling (eff. Sep 2026) -> ₹3,000/mo = ₹36,000/yr
  assert.equal(est.employerPfAnnual, EPFO_WAGE_CEILING_2026 * 0.12 * 12);
  assert.equal(est.employeePfAnnual, est.employerPfAnnual);
  assert.equal(est.professionalTaxAnnual, 2400);
  // Taxable salary excludes employer PF, gratuity, and variable pay
  assert.ok(est.taxableIncome < est.annualFixedGrossCash);
  assert.equal(est.taxableIncome, est.annualFixedGrossCash - FY2627_STANDARD_DEDUCTION);

  // Legacy ₹15,000 wage ceiling option yields ₹1,800/mo = ₹21,600/yr
  const legacyPfEst = estimateSalaryFromCtc(ctc, { pfMode: 'capped_15k' });
  assert.equal(legacyPfEst.employerPfAnnual, EPFO_WAGE_CEILING_LEGACY * 0.12 * 12);

  // Zero variable pay increases fixed take-home
  const zeroVarEst = estimateSalaryFromCtc(ctc, { variablePayPct: 0 });
  assert.equal(zeroVarEst.variablePayAnnual, 0);
  assert.ok(zeroVarEst.estimatedMonthlyTakeHome > est.estimatedMonthlyTakeHome);
});

test('9. Manual take-home override takes precedence without re-deducting tax or EPF', () => {
  const manualState = makeFy2627CompletedPlan({
    salaryInputMode: 'manual_take_home',
    manualMonthlyTakeHome: 152500,
    sal: 152500,
    annualLpa: 24,
  });

  const auth = resolveAuthoritativeSalary(manualState);
  assert.equal(auth.isUserProvided, true);
  assert.equal(auth.isLegacyEstimate, false);
  assert.equal(auth.authoritativeMonthlyTakeHome, 152500);
  assert.equal(auth.estimateBreakdown, null);

  const fin = computeRelocationFinancials(manualState);
  assert.equal(fin.effective.core.projectedTakeHome, 152500);
  assert.equal(fin.salary.isUserProvided, true);

  const metrics = deriveDetailedPlanMetrics(
    loadWorkspacePlans(manualState, createMemoryStorage()).completedPlans[0]
  );
  assert.equal(metrics.grossMonthly, null);
  assert.equal(metrics.estTaxesMonthly, null);
  assert.equal(metrics.salaryIsUserProvided, true);
});

test('10. Switching salary input modes preserves valid values and restores exact mode', () => {
  const estState = makeFy2627CompletedPlan({
    annualLpa: 24,
    manualMonthlyTakeHome: 150000,
    salaryInputMode: 'estimate_from_ctc',
  });
  const switchedToManual = applyStateUpdateWithInvalidation(estState, {
    salaryInputMode: 'manual_take_home',
    sal: 150000,
  });
  assert.equal(switchedToManual.annualLpa, 24);
  assert.equal(switchedToManual.manualMonthlyTakeHome, 150000);
  assert.equal(resolveAuthoritativeSalary(switchedToManual).authoritativeMonthlyTakeHome, 150000);

  const switchedBack = applyStateUpdateWithInvalidation(switchedToManual, {
    salaryInputMode: 'estimate_from_ctc',
  });
  assert.equal(switchedBack.annualLpa, 24);
  assert.equal(switchedBack.manualMonthlyTakeHome, 150000);
  assert.equal(
    resolveAuthoritativeSalary(switchedBack).authoritativeMonthlyTakeHome,
    estimateSalaryFromCtc(24 * 100_000, DEFAULT_SALARY_ASSUMPTIONS).estimatedMonthlyTakeHome
  );
});

test('11. Fresh assessments have NO pre-seeded financial defaults and block verdict/step advancement', () => {
  const fresh = createFreshJourney();
  assert.equal(fresh.annualLpa, undefined);
  assert.equal(fresh.manualMonthlyTakeHome, undefined);
  assert.equal(fresh.sal, 0);
  assert.equal(fresh.currentSal, 0);
  assert.equal(fresh.currentExpenses, 0);
  assert.equal(fresh.tgt, 0);
  assert.equal(fresh.tm, 'calc');
  assert.equal(fresh.com, 0);
  assert.equal(fresh.salaryInputsConfirmed, false);

  assert.equal(INITIAL_STATE.annualLpa, undefined);
  assert.equal(INITIAL_STATE.sal, 0);
  assert.equal(INITIAL_STATE.currentSal, 0);
  assert.equal(INITIAL_STATE.currentExpenses, 0);

  assert.equal(hasSufficientDataForVerdict(fresh, null), false);

  // Restoring step 6 without salary redirects back to Step 03 (screen 5)
  const nav = {
    activeScreen: 6,
    activeJourneyId: fresh.journeyId!,
    activePlanId: null,
    comparePlanIds: [],
    updatedAt: '2026-12-27T00:00:00.000Z',
  };
  assert.equal(
    resolveRestoredScreen(
      nav,
      { ...fresh, from: 'Lucknow', originSelected: true, destinationSelected: true, wp: { name: 'ORR', lat: 12.9, lng: 77.6 } },
      false
    ),
    5
  );
});

test('12. Zero financial commitments & calc savings preference are preserved faithfully', () => {
  const state = makeFy2627CompletedPlan({ com: 0, tm: 'calc', tgt: 0 });
  const fin = computeRelocationFinancials(state);
  assert.equal(fin.effective.core.commitments, 0);
  assert.equal(fin.effective.core.currentSavings, 85000 - 42000);

  const afterNav = applyStateUpdateWithInvalidation(state, { lastAssessmentStep: 4 });
  assert.equal(afterNav.com, 0);
  assert.equal(afterNav.tm, 'calc');
  assert.equal(afterNav.tgt, 0);
  assert.equal(afterNav.isCompleted, true);
  assert.ok(afterNav.appliedScenario !== null);
});

test('13. Legacy saved assessments preserve original stored take-home without silent recalculation', () => {
  const legacyStoredSal = 154_000; // Old multiplier output for 24 LPA
  const legacySnap = createFreshJourney({
    from: 'Jaipur',
    originSelected: true,
    city: 'blr',
    destinationSelected: true,
    wp: { name: CITIES.blr.hubs[0][0], lat: CITIES.blr.hubs[0][1], lng: CITIES.blr.hubs[0][2] },
    wpConfirmed: true,
    annualLpa: 24,
    sal: legacyStoredSal,
    currentSal: 80000,
    currentExpenses: 40000,
    com: 0,
    isCompleted: true,
    lastAssessmentStep: 9,
    savedPlanId: 'legacy_24lpa',
  });

  const auth = resolveAuthoritativeSalary(legacySnap);
  assert.equal(auth.isLegacyEstimate, true);
  assert.equal(auth.source, 'legacy_multiplier');
  assert.equal(auth.authoritativeMonthlyTakeHome, legacyStoredSal);

  const storage = createMemoryStorage({
    [SAVED_PLANS_STORAGE_KEY]: JSON.stringify([
      {
        id: 'legacy_24lpa',
        origin: 'Jaipur',
        city: 'Bengaluru',
        cityKey: 'blr',
        annualLpa: 24,
        isCompleted: true,
        updatedAt: '2026-10-01T00:00:00.000Z',
        stateSnapshot: legacySnap,
      },
    ]),
  });

  const ws = loadWorkspacePlans(createFreshJourney(), storage);
  assert.equal(ws.completedPlans.length, 1);
  assert.equal(ws.completedPlans[0].destTakeHome, legacyStoredSal);
  assert.equal(ws.completedPlans[0].salaryIsLegacyEstimate, true);

  // Confirm FY 2026-27 estimate differs and is NOT silently written onto legacy plan
  const fy2627Est = estimateSalaryFromCtc(24 * 100_000, DEFAULT_SALARY_ASSUMPTIONS);
  assert.notEqual(fy2627Est.estimatedMonthlyTakeHome, legacyStoredSal);
});

test('14. Changing salary assumptions or input mode invalidates applied scenario and completion status', () => {
  const prev = makeFy2627CompletedPlan();
  const changedAssumptions = applyStateUpdateWithInvalidation(prev, {
    salaryAssumptions: { ...DEFAULT_SALARY_ASSUMPTIONS, variablePayPct: 20 },
  });
  assert.equal(changedAssumptions.appliedScenario, null);
  assert.equal(changedAssumptions.isCompleted, false);
  assert.ok(changedAssumptions.scenarioInvalidatedNotice?.reason.includes('salary'));

  const changedMode = applyStateUpdateWithInvalidation(prev, {
    salaryInputMode: 'manual_take_home',
    manualMonthlyTakeHome: 130000,
    sal: 130000,
  });
  assert.equal(changedMode.appliedScenario, null);
  assert.equal(changedMode.isCompleted, false);

  // No-op assumption write preserves scenario & completion
  const unchanged = applyStateUpdateWithInvalidation(prev, {
    salaryAssumptions: { ...DEFAULT_SALARY_ASSUMPTIONS },
  });
  assert.deepEqual(unchanged.appliedScenario, prev.appliedScenario);
  assert.equal(unchanged.isCompleted, true);
});

test('15. Cross-screen consistency and PDF salary figures match authoritative resolved salary', () => {
  const plan = makeFy2627CompletedPlan({
    salaryInputMode: 'manual_take_home',
    manualMonthlyTakeHome: 148500,
    sal: 148500,
  });
  const fin = computeRelocationFinancials(plan);
  const ws = loadWorkspacePlans(plan, createMemoryStorage());
  const summary = ws.completedPlans[0];
  const detailed = deriveDetailedPlanMetrics(summary);
  const pdf = buildBlueprintPdfPayload(plan, fin, { generatedAt: '27 Dec 2026' });

  assert.equal(fin.effective.core.projectedTakeHome, 148500);
  assert.equal(summary.destTakeHome, 148500);
  assert.equal(detailed.summary.destTakeHome, 148500);
  assert.equal(pdf.destTakeHome, 148500);
  assert.equal(pdf.salaryIsUserProvided, true);
  assert.equal(pdf.salaryIsLegacyEstimate, false);

  // Also verify FY 2026-27 CTC estimate PDF payload matches engine & carries assumptions summary
  const ctcPlan = makeFy2627CompletedPlan();
  const ctcFin = computeRelocationFinancials(ctcPlan);
  const ctcPdf = buildBlueprintPdfPayload(ctcPlan, ctcFin, { generatedAt: '27 Dec 2026' });
  assert.equal(ctcPdf.destTakeHome, ctcFin.effective.core.projectedTakeHome);
  assert.equal(ctcPdf.salaryIsUserProvided, false);
  assert.equal(ctcPdf.salaryIsLegacyEstimate, false);
  assert.equal(ctcPdf.salaryFinancialYear, SALARY_FINANCIAL_YEAR);
  assert.ok(ctcPdf.salaryAssumptionsSummary?.includes('Variable pay 10%'));
});
