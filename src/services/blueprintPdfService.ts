import { jsPDF } from 'jspdf';
import {
  AppliedScenario,
  ExpenseBreakdown,
  MovingCostBreakdown,
  RelocationState,
  RelocationVerdict,
} from '../types';
import type {
  CashReadinessAssessment,
  VerdictRecommendation,
} from './verdictCalculator';

export interface BlueprintPdfPayload {
  originCity: string;
  destCityName: string;
  workplaceName: string;
  neighbourhoodName: string;
  housingLabel: string;
  transportLabel: string;
  lifestyleLabel: string;
  officeDaysLabel: string;
  annualLpa: number | null;
  salarySourceLabel?: string;
  salaryIsUserProvided?: boolean;
  salaryIsLegacyEstimate?: boolean;
  salaryFinancialYear?: string | null;
  salaryAssumptionsSummary?: string;
  currentTakeHome: number;
  currentLiving: number;
  commitments: number;
  currentSavings: number;
  currentSavingsRate: number | null;
  destTakeHome: number;
  destLiving: number;
  destSavings: number;
  destSavingsRate: number | null;
  savingsDeltaMonthly: number;
  savingsRateDeltaPts: number | null;
  commuteMin: number;
  commuteKm: number;
  commuteDurationApplicable?: boolean;
  monthlyCommuteTrips?: number;
  monthlyCommuteDistanceKm?: number;
  commuteFixedMonthly?: number;
  commuteVariableMonthly?: number;
  commuteIsManualOverride?: boolean;
  commuteIsLegacyEstimate?: boolean;
  routeSource?: string;
  isRouteFallback?: boolean;
  maxAcceptableCommute: number;
  expenseBreakdown: ExpenseBreakdown;
  depositMonths: number;
  refundableDeposit: number;
  refundableUtilityDeposit: number;
  brokerageFee: number;
  moversPackers: number;
  travelAndTransit: number;
  initialSetupReserve: number;
  nonRecoverableCost: number;
  totalDay1Cash: number;
  recoveryMonths: number | null;
  liquidityRecoveryMonths?: number | null;
  annualRentIncreasePct: number;
  verdictLabel: string;
  verdictHeadline: string;
  verdictRationale: string;
  verdictTone: 'favourable' | 'balanced' | 'challenging' | 'unavailable';
  verdictModelVersion?: string;
  hasLegacyVerdict?: boolean;
  legacyVerdictLabel?: string | null;
  cashReadiness?: CashReadinessAssessment | null;
  recommendations?: VerdictRecommendation[];
  verdictHeuristicNote?: string;
  mostSignificantAdvantage: string;
  mostSignificantTradeOff: string;
  advantages: string[];
  tradeOffs: string[];
  appliedScenario: AppliedScenario | null;
  movingCosts: MovingCostBreakdown;
  verdict: RelocationVerdict | null;
  state: RelocationState;
  generatedAt: string;
  benchmarkSourceLabel?: string;
  isLegacyBenchmark?: boolean;
  depositLegalNote?: string;
  moveCategory?: string;
  inclusionsSummary?: string;
  projectionSummary?: {
    modelVersion: string;
    hasLegacyProjection: boolean;
    legacyWealth3Yr: number | null;
    durationMonths: number;
    annualRentIncreasePct: number;
    annualSalaryGrowthPct: number;
    annualNonRentInflationPct: number;
    annualInvestmentReturnPct: number;
    currentCity3YrBalance: number;
    currentCity3YrContributions: number;
    currentCity3YrGrowth: number;
    baseline3YrBalance: number;
    effective3YrBalance: number;
    effective3YrContributions: number;
    effective3YrGrowth: number;
    nonRefundableRelocationCost: number;
    refundableDepositLocked: number;
    netAfterNonRefundableCost: number;
    isCurrentCitySimplified: boolean;
    currentCitySimplificationNote?: string;
    disclosures: Array<{ title: string; body: string }>;
  };
}

function pdfINR(amount: number): string {
  const rounded = Math.round(amount);
  const absFormatted = Math.abs(rounded).toLocaleString('en-IN');
  return rounded < 0 ? `-Rs. ${absFormatted}` : `Rs. ${absFormatted}`;
}

function pdfSignedINR(amount: number): string {
  const rounded = Math.round(amount);
  const absFormatted = Math.abs(rounded).toLocaleString('en-IN');
  if (rounded > 0) return `+Rs. ${absFormatted}`;
  if (rounded < 0) return `-Rs. ${absFormatted}`;
  return 'Rs. 0';
}

/**
 * Generates a clean, multi-page vector PDF report containing Worthwhile branding,
 * verdict, four decision pillars, current vs projected finances, expense breakdown,
 * upfront relocation costs, neighbourhood & commute fit, applied scenario assumptions,
 * advantages & trade-offs, complete relocation blueprint, and estimation disclaimers.
 */
export function generateBlueprintPdf(payload: BlueprintPdfPayload): {
  blob: Blob;
  filename: string;
} {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 16;
  const contentW = pageW - marginX * 2;
  let y = 18;

  const FOREST: [number, number, number] = [22, 51, 0];
  const TEXT: [number, number, number] = [22, 33, 23];
  const MUTED: [number, number, number] = [98, 107, 96];
  const BORDER: [number, number, number] = [234, 237, 232];
  const SURFACE: [number, number, number] = [244, 245, 240];
  const LIME_SOFT: [number, number, number] = [236, 249, 224];
  const AMBER_SOFT: [number, number, number] = [253, 245, 216];
  const AMBER_TEXT: [number, number, number] = [122, 79, 1];
  const RED_SOFT: [number, number, number] = [253, 236, 236];
  const RED_TEXT: [number, number, number] = [153, 27, 27];

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - 18) {
      doc.addPage();
      y = 18;
    }
  };

  const drawRule = (color: [number, number, number] = BORDER) => {
    doc.setDrawColor(...color);
    doc.setLineWidth(0.3);
    doc.line(marginX, y, pageW - marginX, y);
  };

  const drawSectionTitle = (title: string, rightNote?: string) => {
    ensureSpace(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...FOREST);
    doc.text(title, marginX, y);
    if (rightNote) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...MUTED);
      doc.text(rightNote, pageW - marginX, y, { align: 'right' });
    }
    y += 3;
    drawRule();
    y += 5;
  };

  const drawKeyValueRow = (label: string, value: string, highlight = false) => {
    ensureSpace(7);
    doc.setFont('helvetica', highlight ? 'bold' : 'normal');
    doc.setFontSize(9.2);
    doc.setTextColor(...(highlight ? TEXT : MUTED));
    doc.text(label, marginX + 2, y);

    const valLines = doc.splitTextToSize(value, contentW * 0.56);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...(highlight ? FOREST : TEXT));
    doc.text(valLines, pageW - marginX - 2, y, { align: 'right' });
    const rowH = Math.max(5.5, valLines.length * 4.2 + 1.5);
    y += rowH;
    drawRule();
    y += 4;
  };

  // --- HEADER ---
  doc.setFillColor(...FOREST);
  doc.roundedRect(marginX, y - 5, 8, 8, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(255, 255, 255);
  doc.text('W', marginX + 2.2, y + 0.6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...TEXT);
  doc.text('Worthwhile', marginX + 11, y + 0.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  doc.text(`Relocation Blueprint  |  Generated ${payload.generatedAt}`, pageW - marginX, y + 0.5, {
    align: 'right',
  });
  y += 8;
  drawRule(FOREST);
  y += 9;

  // Title & Route summary
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(19);
  doc.setTextColor(...FOREST);
  doc.text('Is your next opportunity worth the move?', marginX, y);
  y += 6.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(...MUTED);
  doc.text(
    `${payload.originCity} -> ${payload.destCityName} (${payload.neighbourhoodName})  |  ${
      payload.appliedScenario
        ? 'Reflects applied What-if scenario'
        : 'Based on your original assessment'
    }`,
    marginX,
    y
  );
  y += 8;

  // --- VERDICT PANEL ---
  const panelBg =
    payload.verdictTone === 'favourable'
      ? LIME_SOFT
      : payload.verdictTone === 'balanced'
      ? AMBER_SOFT
      : payload.verdictTone === 'challenging'
      ? RED_SOFT
      : SURFACE;
  const panelBorder =
    payload.verdictTone === 'favourable'
      ? FOREST
      : payload.verdictTone === 'balanced'
      ? AMBER_TEXT
      : payload.verdictTone === 'challenging'
      ? RED_TEXT
      : MUTED;

  const rationaleLines = doc.splitTextToSize(payload.verdictRationale, contentW - 12);
  const advLines = doc.splitTextToSize(payload.mostSignificantAdvantage, contentW / 2 - 10);
  const trdLines = doc.splitTextToSize(payload.mostSignificantTradeOff, contentW / 2 - 10);
  const headLines = doc.splitTextToSize(payload.verdictHeadline, contentW - 58);

  const verdictH =
    16 +
    headLines.length * 6 +
    rationaleLines.length * 4.4 +
    12 +
    Math.max(advLines.length, trdLines.length) * 4.1 +
    8;

  ensureSpace(verdictH + 4);
  doc.setFillColor(...panelBg);
  doc.setDrawColor(...panelBorder);
  doc.setLineWidth(0.5);
  doc.roundedRect(marginX, y, contentW, verdictH, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...panelBorder);
  doc.text(payload.verdictLabel.toUpperCase(), marginX + 6, y + 7.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text('Est. monthly savings impact', pageW - marginX - 6, y + 7.5, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...panelBorder);
  doc.text(pdfSignedINR(payload.savingsDeltaMonthly), pageW - marginX - 6, y + 14.5, {
    align: 'right',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text(
    `${pdfSignedINR(payload.savingsDeltaMonthly * 12)} / year (est.)`,
    pageW - marginX - 6,
    y + 19,
    { align: 'right' }
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(...TEXT);
  doc.text(headLines, marginX + 6, y + 14.5);

  const ratY = y + 16 + headLines.length * 5.8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  doc.setTextColor(...TEXT);
  doc.text(rationaleLines, marginX + 6, ratY);

  const subY = ratY + rationaleLines.length * 4.4 + 4;
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.25);
  doc.line(marginX + 6, subY, pageW - marginX - 6, subY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text('MOST SIGNIFICANT ADVANTAGE', marginX + 6, subY + 5);
  doc.text('MOST IMPORTANT TRADE-OFF', marginX + contentW / 2 + 2, subY + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT);
  doc.text(advLines, marginX + 6, subY + 9.5);
  doc.text(trdLines, marginX + contentW / 2 + 2, subY + 9.5);

  y += verdictH + 9;

  // --- APPLIED SCENARIO ASSUMPTIONS (when active) ---
  if (payload.appliedScenario) {
    const s = payload.appliedScenario;
    const salG = s.annualSalaryGrowthPct ?? 0;
    const nri = s.annualNonRentInflationPct ?? 0;
    ensureSpace(22);
    doc.setFillColor(...SURFACE);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(marginX, y, contentW, 18, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...FOREST);
    doc.text('APPLIED WHAT-IF SCENARIO ASSUMPTIONS', marginX + 5, y + 6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(...TEXT);
    const scenText = `Office: ${payload.officeDaysLabel}  |  Housing: ${s.housingLabel}  |  Rent esc: ${s.annualRentIncreasePct}%/yr  |  Salary growth: ${salG}%/yr  |  Non-rent infl: ${nri}%/yr  |  Return: ${s.investmentReturnRate}% p.a.`;
    const scenLines = doc.splitTextToSize(scenText, contentW - 10);
    doc.text(scenLines.slice(0, 2), marginX + 5, y + 11.4);
    y += 23;
  }

  // --- CASH READINESS (Dimension B, independent from financial attractiveness) ---
  if (payload.cashReadiness) {
    const cr = payload.cashReadiness;
    drawSectionTitle('Cash readiness', cr.label);
    drawKeyValueRow(
      'Available relocation funds',
      cr.availableFunds !== null ? pdfINR(cr.availableFunds) : 'Not provided (unknown)'
    );
    drawKeyValueRow('Total upfront cash requirement', pdfINR(cr.totalUpfrontCash), true);
    drawKeyValueRow('Refundable locked capital (deposits)', pdfINR(cr.totalRecoverableCapital));
    drawKeyValueRow('Non-refundable relocation expenses', pdfINR(cr.nonRefundableCost));
    if (cr.fundingShortfall !== null && cr.fundingShortfall > 0) {
      drawKeyValueRow('Funding shortfall', pdfINR(cr.fundingShortfall), true);
    }
    if (cr.remainingAfterUpfront !== null) {
      drawKeyValueRow('Remaining accessible funds after upfront', pdfINR(cr.remainingAfterUpfront));
    }
    drawKeyValueRow(
      'Emergency buffer preference',
      cr.bufferAssessed && cr.bufferTargetAmount !== null
        ? `${pdfINR(cr.bufferTargetAmount)}${
            cr.bufferPreference.mode === 'months'
              ? ` (${cr.bufferPreference.months} mo essential est.)`
              : ''
          }${
            cr.bufferShortfall !== null && cr.bufferShortfall > 0
              ? ` — ${pdfINR(cr.bufferShortfall)} below target`
              : cr.availableFunds !== null && (cr.fundingShortfall ?? 0) === 0
              ? ' — covered'
              : ''
          }`
        : 'Not assessed (no buffer preference set)'
    );
    const crNoteLines = doc.splitTextToSize(
      `${cr.upfrontScopeDisclosure} ${cr.depositDisclosure}`,
      contentW
    );
    ensureSpace(crNoteLines.length * 3.6 + 5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...MUTED);
    doc.text(crNoteLines, marginX, y + 2);
    y += crNoteLines.length * 3.6 + 6;
  }

  // --- FOUR DECISION PILLARS ---
  drawSectionTitle('Four decision pillars', 'All figures are estimates');
  const colGap = 5;
  const cardW = (contentW - colGap) / 2;
  const cardH = 23;

  const fmtRate = (r: number | null) =>
    r === null || !Number.isFinite(r) ? 'Unavailable' : `${Math.round(r)}%`;
  const fmtPts = (p: number | null) => {
    if (p === null || !Number.isFinite(p)) return 'Unavailable';
    const r = Math.round(p);
    return `${r > 0 ? '+' : ''}${r} pts`;
  };

  const pillars = [
    {
      label: 'MONTHLY SAVINGS GROWTH',
      right: `${pdfSignedINR(payload.savingsDeltaMonthly)} / mo`,
      main: `${pdfINR(payload.currentSavings)} -> ${pdfINR(payload.destSavings)}`,
      sub: `${pdfSignedINR(payload.savingsDeltaMonthly * 12)} estimated annual savings change.`,
    },
    {
      label: 'SAVINGS RATE',
      right: fmtPts(payload.savingsRateDeltaPts),
      main: `${fmtRate(payload.currentSavingsRate)} -> ${fmtRate(payload.destSavingsRate)}`,
      sub: 'Share of monthly take-home pay retained after expenses and EMIs.',
    },
    {
      label: 'RELOCATION EXPENSE RECOVERY',
      right:
        payload.nonRecoverableCost === 0
          ? 'Rs. 0 to recover'
          : payload.recoveryMonths !== null
          ? `~${payload.recoveryMonths} mo recovery`
          : 'No recovery',
      main: pdfINR(payload.totalDay1Cash),
      sub: `${pdfINR(payload.refundableDeposit)} refundable deposit + ${pdfINR(payload.nonRecoverableCost)} non-refundable.`,
    },
    {
      label: 'COMMUTE & HOUSING FIT',
      right:
        payload.commuteDurationApplicable === false
          ? 'Remote (N/A)'
          : `~${payload.commuteMin} min one-way`,
      main: `${payload.neighbourhoodName} (${payload.housingLabel})`,
      sub:
        payload.commuteDurationApplicable === false
          ? `${payload.transportLabel} · 0 office trips/mo (personal travel separate).`
          : `${payload.transportLabel} · ${payload.commuteKm.toFixed(1)} km${
              payload.isRouteFallback ? ' (modeled est.)' : ''
            } · ${
              payload.monthlyCommuteTrips !== undefined
                ? `${Math.round(payload.monthlyCommuteTrips)} trips/mo`
                : `Max pref: ${payload.maxAcceptableCommute} min`
            }.`,
    },
  ];

  pillars.forEach((p, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    if (col === 0) ensureSpace(cardH + 4);
    const x = marginX + col * (cardW + colGap);
    const cardY = y + row * (cardH + 4);

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.35);
    doc.roundedRect(x, cardY, cardW, cardH, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...MUTED);
    doc.text(p.label, x + 4, cardY + 5.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...FOREST);
    doc.text(p.right, x + cardW - 4, cardY + 5.5, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(...TEXT);
    const mainLines = doc.splitTextToSize(p.main, cardW - 8);
    doc.text(mainLines[0], x + 4, cardY + 12.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...MUTED);
    const subLines = doc.splitTextToSize(p.sub, cardW - 8);
    doc.text(subLines.slice(0, 2), x + 4, cardY + 17.2);
  });

  y += (cardH + 4) * 2 + 5;

  // --- CURRENT VS PROJECTED FINANCES ---
  drawSectionTitle(
    'Current vs. projected monthly finances',
    payload.salarySourceLabel || undefined
  );
  if (payload.annualLpa && payload.annualLpa > 0) {
    drawKeyValueRow('Offered annual CTC (context)', `Rs. ${payload.annualLpa} LPA`);
  }
  drawKeyValueRow('Monthly take-home salary (current)', pdfINR(payload.currentTakeHome));
  drawKeyValueRow(
    payload.salaryIsUserProvided
      ? 'Monthly take-home salary (destination, user-provided)'
      : payload.salaryIsLegacyEstimate
      ? 'Monthly take-home salary (destination, legacy estimate)'
      : `Monthly take-home salary (destination, ${payload.salaryFinancialYear || 'FY 2026-27'} est.)`,
    pdfINR(payload.destTakeHome)
  );
  drawKeyValueRow('Fixed financial commitments / EMIs', pdfINR(payload.commitments));
  drawKeyValueRow('Current monthly living expenses', pdfINR(payload.currentLiving));
  drawKeyValueRow('Projected monthly living expenses', pdfINR(payload.destLiving));
  drawKeyValueRow(
    'Current monthly savings',
    `${pdfINR(payload.currentSavings)} (${fmtRate(payload.currentSavingsRate)})`
  );
  drawKeyValueRow(
    'Projected monthly savings',
    `${pdfINR(payload.destSavings)} (${fmtRate(payload.destSavingsRate)})`,
    true
  );
  y += 2;

  // --- MONTHLY EXPENSE BREAKDOWN ---
  drawSectionTitle(
    `Monthly expense breakdown (${payload.destCityName})`,
    `Total: ${pdfINR(payload.destLiving)} / mo`
  );
  const exp = payload.expenseBreakdown;
  drawKeyValueRow(
    payload.inclusionsSummary ? `Housing rent (${payload.inclusionsSummary})` : 'Housing rent',
    pdfINR(exp.rent)
  );
  drawKeyValueRow('Food & groceries', pdfINR(exp.food));
  drawKeyValueRow(
    payload.commuteIsManualOverride
      ? 'Commute & transport (user budget)'
      : payload.commuteIsLegacyEstimate
      ? 'Commute & transport (legacy est.)'
      : 'Commute & transport (est.)',
    pdfINR(exp.trans)
  );
  drawKeyValueRow('Utilities & power', pdfINR(exp.util));
  drawKeyValueRow('Internet & mobile', pdfINR(exp.net));
  drawKeyValueRow('Personal care (excl. domestic help)', pdfINR(exp.pers));
  drawKeyValueRow('Entertainment & leisure', pdfINR(exp.ent));
  drawKeyValueRow('Other essentials (excl. maintenance)', pdfINR(exp.oth));
  y += 2;

  // --- UPFRONT RELOCATION COSTS ---
  drawSectionTitle(
    'Upfront relocation costs',
    `Day-1 cash: ${pdfINR(payload.totalDay1Cash)}`
  );
  drawKeyValueRow(
    `Security deposit (${payload.depositMonths} months, refundable)`,
    pdfINR(payload.refundableDeposit)
  );
  drawKeyValueRow(
    'Utility deposit (refundable)',
    pdfINR(payload.refundableUtilityDeposit)
  );
  drawKeyValueRow('Brokerage fee (non-refundable)', pdfINR(payload.brokerageFee));
  drawKeyValueRow('Movers & packers (non-refundable)', pdfINR(payload.moversPackers));
  drawKeyValueRow('Relocation travel (non-refundable)', pdfINR(payload.travelAndTransit));
  drawKeyValueRow('Home setup reserve (non-refundable)', pdfINR(payload.initialSetupReserve));
  drawKeyValueRow('Total non-refundable expenses', pdfINR(payload.nonRecoverableCost), true);
  drawKeyValueRow(
    'Estimated non-refundable cost recovery',
    payload.recoveryMonths !== null
      ? `~${payload.recoveryMonths} months`
      : 'Not recovered under current savings delta'
  );
  y += 2;

  // --- 3-YEAR FINANCIAL PROJECTION ---
  if (payload.projectionSummary) {
    const ps = payload.projectionSummary;
    const isLegacyProj = ps.hasLegacyProjection && ps.legacyWealth3Yr !== null;
    drawSectionTitle(
      `${ps.durationMonths}-month projected savings outlook`,
      ps.hasLegacyProjection ? 'Legacy saved projection' : 'Illustrative estimate'
    );
    if (isLegacyProj) {
      drawKeyValueRow(
        'Saved legacy 3-year projection',
        pdfINR(ps.legacyWealth3Yr as number),
        true
      );
      drawKeyValueRow(
        'Projection model status',
        'Legacy calculation preserved (update in What-if Scenarios for breakdown)'
      );
    } else {
      drawKeyValueRow(
        `Current city (${payload.originCity}) 3-year est.${
          ps.isCurrentCitySimplified ? ' (simplified)' : ''
        }`,
        pdfINR(ps.currentCity3YrBalance)
      );
      drawKeyValueRow(
        `Destination (${payload.destCityName}) cumulative savings contributions`,
        pdfINR(ps.effective3YrContributions)
      );
      drawKeyValueRow(
        `Hypothetical investment growth (${ps.annualInvestmentReturnPct}% p.a., not guaranteed)`,
        pdfINR(ps.effective3YrGrowth)
      );
      drawKeyValueRow(
        `Destination (${payload.destCityName}) projected 3-year balance`,
        pdfINR(ps.effective3YrBalance),
        true
      );
      drawKeyValueRow(
        'Non-refundable relocation costs (subtracted once)',
        pdfINR(ps.nonRefundableRelocationCost)
      );
      drawKeyValueRow(
        'Net projected 3-year balance after non-refundable costs',
        pdfINR(ps.netAfterNonRefundableCost),
        true
      );
      drawKeyValueRow(
        'Refundable deposit locked (shown separately, not a loss)',
        pdfINR(ps.refundableDepositLocked)
      );
      drawKeyValueRow(
        'Projection assumptions',
        `Rent esc ${ps.annualRentIncreasePct}%/yr | Salary growth ${ps.annualSalaryGrowthPct}%/yr | Non-rent infl ${ps.annualNonRentInflationPct}%/yr | Return ${ps.annualInvestmentReturnPct}% p.a.`
      );
    }
    y += 2;
  }

  // --- ADVANTAGES & TRADE-OFFS ---
  drawSectionTitle('Advantages & trade-offs');
  ensureSpace(36);
  const halfW = (contentW - 6) / 2;
  const startY = y;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...FOREST);
  doc.text('What improves after relocating', marginX, y);
  doc.text('What to consider before moving', marginX + halfW + 6, y);
  y += 5;

  let leftY = y;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.6);
  doc.setTextColor(...TEXT);
  payload.advantages.forEach((item) => {
    const lines = doc.splitTextToSize(`+ ${item}`, halfW - 2);
    if (leftY + lines.length * 4 > pageH - 18) {
      doc.addPage();
      leftY = 18;
    }
    doc.text(lines, marginX, leftY);
    leftY += lines.length * 4 + 2;
  });

  let rightY = startY + 5;
  payload.tradeOffs.forEach((item) => {
    const lines = doc.splitTextToSize(`- ${item}`, halfW - 2);
    if (rightY + lines.length * 4 > pageH - 18) {
      doc.addPage();
      rightY = 18;
    }
    doc.text(lines, marginX + halfW + 6, rightY);
    rightY += lines.length * 4 + 2;
  });

  y = Math.max(leftY, rightY) + 6;

  // --- COMPLETE RELOCATION BLUEPRINT ---
  drawSectionTitle('Your relocation blueprint');
  drawKeyValueRow('Origin -> Destination', `${payload.originCity} -> ${payload.destCityName}`);
  drawKeyValueRow('Workplace location', payload.workplaceName);
  drawKeyValueRow('Selected neighbourhood', payload.neighbourhoodName);
  drawKeyValueRow('Housing preference', payload.housingLabel);
  drawKeyValueRow('Transport preference', `${payload.transportLabel} (${payload.officeDaysLabel})`);
  drawKeyValueRow(
    'Estimated one-way commute',
    payload.commuteDurationApplicable === false
      ? 'Not applicable (fully remote)'
      : `~${payload.commuteMin} min peak est. (${payload.commuteKm.toFixed(1)} km${
          payload.isRouteFallback ? ', modeled fallback' : ', road route'
        })`
  );
  if (
    payload.monthlyCommuteTrips !== undefined &&
    payload.monthlyCommuteDistanceKm !== undefined
  ) {
    drawKeyValueRow(
      'Monthly office commute volume',
      `${Math.round(payload.monthlyCommuteTrips)} trips · ${payload.monthlyCommuteDistanceKm.toFixed(
        1
      )} km`
    );
  }
  drawKeyValueRow('Estimated monthly rent', pdfINR(payload.expenseBreakdown.rent));
  drawKeyValueRow(
    payload.salaryIsUserProvided
      ? 'User-provided monthly take-home'
      : payload.salaryIsLegacyEstimate
      ? 'Legacy estimated monthly take-home'
      : 'Estimated monthly take-home',
    pdfINR(payload.destTakeHome)
  );
  drawKeyValueRow('Monthly living expenses', pdfINR(payload.destLiving));
  drawKeyValueRow('Monthly financial commitments', pdfINR(payload.commitments));
  drawKeyValueRow('Projected monthly savings', pdfINR(payload.destSavings), true);
  drawKeyValueRow('Projected savings rate', fmtRate(payload.destSavingsRate));
  drawKeyValueRow('Annual rent increase assumption', `${payload.annualRentIncreasePct}% / year`);
  drawKeyValueRow('Total upfront cash required', pdfINR(payload.totalDay1Cash));
  drawKeyValueRow('Non-refundable relocation costs', pdfINR(payload.nonRecoverableCost));

  // --- DISCLAIMERS ---
  const salaryNote = payload.salaryIsUserProvided
    ? 'Destination monthly take-home reflects a user-provided figure without re-deducting taxes or EPF.'
    : payload.salaryIsLegacyEstimate
    ? 'Destination monthly take-home preserves a legacy saved estimate created prior to the FY 2026-27 tax model update.'
    : `Estimated take-home uses the ${
        payload.salaryFinancialYear || 'FY 2026-27'
      } Indian New Tax Regime (Income-tax Act, 2025) with modelled compensation assumptions${
        payload.salaryAssumptionsSummary ? ` (${payload.salaryAssumptionsSummary})` : ''
      }. Actual payroll take-home may differ based on employer structure, exemptions, and tax circumstances.`;
  const benchmarkNote = payload.isLegacyBenchmark
    ? 'Living-expense benchmarks preserve an earlier saved planning snapshot.'
    : 'City and neighbourhood rents, food, utilities, seasonal AC adjustments, internet, and moving tiers are manually configured planning estimates (not live verified market indices or official DISCOM tariff tables).';
  const depositNote = payload.depositLegalNote
    ? ` Deposit guidance: ${payload.depositLegalNote}`
    : ' Deposit defaults reflect common market practice, not legally mandated amounts nationwide.';
  const projectionNote = payload.projectionSummary
    ? ` How are these projections calculated? ${payload.projectionSummary.disclosures
        .map((d) => `${d.title}: ${d.body}`)
        .join(' ')}${
        payload.projectionSummary.isCurrentCitySimplified &&
        payload.projectionSummary.currentCitySimplificationNote
          ? ` ${payload.projectionSummary.currentCitySimplificationNote}`
          : ''
      }`
    : '';
  // --- RECOMMENDED NEXT ACTIONS ---
  if (payload.recommendations && payload.recommendations.length > 0) {
    drawSectionTitle('Recommended next actions', 'Decision support');
    payload.recommendations.forEach((rec) => {
      const recLines = doc.splitTextToSize(`${rec.title}: ${rec.detail}`, contentW - 4);
      ensureSpace(recLines.length * 3.9 + 3);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.4);
      doc.setTextColor(...TEXT);
      doc.text(recLines, marginX + 2, y + 2);
      y += recLines.length * 3.9 + 3.2;
    });
    y += 2;
  }

  const verdictNote = payload.verdictHeuristicNote
    ? ` Verdict methodology: ${payload.verdictHeuristicNote}`
    : '';
  const discText = `This blueprint is generated from user-provided financial inputs, planning estimates, and estimated commute durations. ${benchmarkNote}${depositNote} ${salaryNote} Society maintenance and domestic help are excluded by default unless you add them. Commute estimates use road driving route geometry with modelled peak-hour multipliers and configurable fare/fuel planning assumptions (not real-time traffic or surge pricing); vehicle loan EMIs are excluded from transport costs. Actual rents, deposits, taxes, utilities, brokerage, and travel times vary by property, season, and lease terms. Refundable deposits are treated as temporarily locked capital rather than permanent expenditure.${projectionNote}${verdictNote} Projections are estimates and not financial advice.`;
  const discLines = doc.splitTextToSize(discText, contentW - 8);
  const discBoxH = Math.max(20, 11 + discLines.length * 3.4);
  ensureSpace(discBoxH + 4);
  y += 4;
  doc.setFillColor(...SURFACE);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(marginX, y, contentW, discBoxH, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...TEXT);
  doc.text('Estimation disclaimer', marginX + 4, y + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...MUTED);
  doc.text(discLines, marginX + 4, y + 10);

  // Page numbers
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(
      `Worthwhile Relocation Blueprint  ·  Page ${i} of ${pageCount}`,
      pageW / 2,
      pageH - 9,
      { align: 'center' }
    );
  }

  const slug = `${payload.originCity}_${payload.destCityName}_${payload.neighbourhoodName}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  const blob = doc.output('blob');
  return { blob, filename: `worthwhile_blueprint_${slug || 'report'}.pdf` };
}
