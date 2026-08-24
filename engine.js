// ============================================================
// جسر التملك — Developer cash-flow engine (standalone test build)
// Monthly model. Pure functions, no DOM. Tested here in Node
// before being copy-pasted verbatim into the HTML prototype.
// ============================================================

// ---------- generic financial helpers ----------

// Robust monthly IRR: scan for a sign-change bracket across a wide
// range, then bisect. Returns monthly rate, or null if no root found
// (handles "no IRR solution" gracefully instead of throwing/NaN).
function computeIRRMonthly(cashflows) {
  function npv(r) {
    let total = 0;
    for (let t = 0; t < cashflows.length; t++) {
      const denom = Math.pow(1 + r, t);
      if (!isFinite(denom) || denom === 0) return NaN;
      total += cashflows[t] / denom;
    }
    return total;
  }
  const lo = -0.99, hi = 10; // -99%/mo .. +1000%/mo — wide enough for any realistic project
  const steps = 500;
  let prevR = lo, prevV = npv(lo);
  let bracket = null;
  for (let i = 1; i <= steps; i++) {
    const r = lo + (hi - lo) * i / steps;
    const v = npv(r);
    if (isFinite(v) && isFinite(prevV) && prevV * v <= 0) {
      bracket = [prevR, r];
      break;
    }
    if (isFinite(v)) { prevR = r; prevV = v; }
  }
  if (!bracket) return null;
  let [a, b] = bracket;
  let fa = npv(a);
  for (let i = 0; i < 100; i++) {
    const mid = (a + b) / 2;
    const fm = npv(mid);
    if (Math.abs(fm) < 1e-6) return mid;
    if (fa * fm <= 0) { b = mid; } else { a = mid; fa = fm; }
  }
  return (a + b) / 2;
}

function annualizeMonthly(monthlyRate) {
  if (monthlyRate === null || !isFinite(monthlyRate)) return null;
  return Math.pow(1 + monthlyRate, 12) - 1;
}

function monthlyRateFromAnnual(annualRate) {
  return Math.pow(1 + annualRate, 1 / 12) - 1;
}

function computeNPV(cashflows, annualRate) {
  const r = monthlyRateFromAnnual(annualRate);
  let total = 0;
  for (let t = 0; t < cashflows.length; t++) {
    total += cashflows[t] / Math.pow(1 + r, t);
  }
  return total;
}

// ---------- the project engine ----------
// Runs ONE scenario (withJisr true/false) end to end on a monthly grid.
// Everything here is derived from the assumptions object A — nothing
// about the resulting IRR is hard-coded.
function runScenario(A, withJisr) {
  const jisrUnits = withJisr ? Math.round(A.units * A.jisrSharePct) : 0;
  const conventionalUnitsTotal = A.units - jisrUnits;
  const jisrUnitPrice = A.avgPrice * (1 - A.jisrDiscountPct);
  const jisrContractValue = jisrUnits * jisrUnitPrice;

  const totalDevCost = A.landCost + A.constructionCost + A.softCosts + A.otherCosts;
  const debtFacilityCap = (1 - A.equityPct) * totalDevCost;
  const monthlyInterestRate = monthlyRateFromAnnual(A.interestRateAnnual);

  // model horizon: long enough for conventional inventory to clear
  // (or a hard safety cap if absorption is too slow / zero)
  const HARD_CAP_MONTHS = 240;
  let selloutMonthsNeeded = A.monthlyAbsorption > 0
    ? Math.ceil(conventionalUnitsTotal / A.monthlyAbsorption)
    : HARD_CAP_MONTHS;
  selloutMonthsNeeded = Math.min(selloutMonthsNeeded, HARD_CAP_MONTHS);
  const salesEndMonthEstimate = A.salesLaunchMonth + selloutMonthsNeeded;
  const T = Math.min(
    HARD_CAP_MONTHS,
    Math.max(A.devPeriodMonths, salesEndMonthEstimate) + 6
  );

  const completionMonth = A.devPeriodMonths;
  const jisrPaymentMonth = Math.max(completionMonth, A.jisrCommitmentMonth);

  let conventionalRemaining = conventionalUnitsTotal;
  let jisrRemaining = jisrUnits;

  const unleveredCF = new Array(T + 1).fill(0);
  const collections = new Array(T + 1).fill(0);
  const costs = new Array(T + 1).fill(0);
  const inventoryByMonth = new Array(T + 1).fill(0);
  const unitsSoldByMonth = new Array(T + 1).fill(0);

  // pending deferred completion revenue from pre-completion conventional sales
  let pendingCompletionRevenue = 0;

  for (let m = 0; m <= T; m++) {
    // ---- development costs (straight-line over the dev period) ----
    let landSpend = (m === 0) ? A.landCost : 0;
    let constructionSpend = (m >= 1 && m <= A.devPeriodMonths) ? A.constructionCost / A.devPeriodMonths : 0;
    let softSpend = (m >= 1 && m <= A.devPeriodMonths) ? A.softCosts / A.devPeriodMonths : 0;
    let otherSpend = (m >= 1 && m <= A.devPeriodMonths) ? A.otherCosts / A.devPeriodMonths : 0;

    // ---- conventional sales this month ----
    let soldThisMonth = 0;
    if (m >= A.salesLaunchMonth && conventionalRemaining > 0) {
      soldThisMonth = Math.min(A.monthlyAbsorption, conventionalRemaining);
      conventionalRemaining -= soldThisMonth;
    }
    unitsSoldByMonth[m] += soldThisMonth;

    let conventionalCollected = 0;
    if (soldThisMonth > 0) {
      if (m < completionMonth) {
        // pre-completion (off-plan): deposit now, remainder deferred to handover
        conventionalCollected += A.depositPct * A.avgPrice * soldThisMonth;
        pendingCompletionRevenue += A.completionPct * A.avgPrice * soldThisMonth;
      } else {
        // post-completion sale: unit is ready, full price collected now
        conventionalCollected += A.avgPrice * soldThisMonth;
      }
    }
    if (m === completionMonth && pendingCompletionRevenue > 0) {
      conventionalCollected += pendingCompletionRevenue;
      pendingCompletionRevenue = 0;
    }

    // ---- Jisr block sale (bulk, off the shelf at commitment) ----
    let jisrCollected = 0;
    if (withJisr && jisrRemaining > 0 && m === A.jisrCommitmentMonth) {
      jisrCollected += A.jisrDepositPct * jisrContractValue;
      jisrRemaining = 0; // inventory leaves the shelf at commitment, payment may still be staged
      unitsSoldByMonth[m] += jisrUnits;
    }
    if (withJisr && jisrUnits > 0 && m === jisrPaymentMonth) {
      jisrCollected += A.jisrCompletionPct * jisrContractValue;
    }

    // ---- marketing (applies to conventional retail collections only —
    //      a bulk Jisr sale doesn't carry retail marketing spend) ----
    const marketingSpend = A.marketingPct * conventionalCollected;

    const monthCollections = conventionalCollected + jisrCollected;
    const monthCosts = landSpend + constructionSpend + softSpend + otherSpend + marketingSpend;

    collections[m] = monthCollections;
    costs[m] = monthCosts;
    unleveredCF[m] = monthCollections - monthCosts;
    inventoryByMonth[m] = conventionalRemaining + jisrRemaining;
  }

  // ---- levered equity cash flow (debt draw / repay waterfall) ----
  const equityCF = new Array(T + 1).fill(0);
  const debtBalanceByMonth = new Array(T + 1).fill(0);
  const interestByMonth = new Array(T + 1).fill(0);
  let debtBalance = 0;

  for (let m = 0; m <= T; m++) {
    const interest = debtBalance * monthlyInterestRate;
    const netNeed = -unleveredCF[m] + interest; // >0 = need cash this month
    if (netNeed > 0) {
      // draw debt and equity together, pro-rata to the target ratio, unless
      // the debt facility is already exhausted — then equity covers the rest
      const debtShareOfNeed = netNeed * (1 - A.equityPct);
      const debtRoom = Math.max(0, debtFacilityCap - debtBalance);
      const debtDraw = Math.min(debtShareOfNeed, debtRoom);
      debtBalance += debtDraw;
      const equityDraw = netNeed - debtDraw;
      equityCF[m] = -equityDraw;
    } else {
      const surplus = -netNeed;
      const debtRepay = Math.min(surplus, debtBalance);
      debtBalance -= debtRepay;
      equityCF[m] = surplus - debtRepay; // remainder distributed to equity
    }
    interestByMonth[m] = interest;
    debtBalanceByMonth[m] = debtBalance;
  }

  // ---- metrics ----
  const projectIRRMonthly = computeIRRMonthly(unleveredCF);
  const projectIRRAnnual = annualizeMonthly(projectIRRMonthly);
  const equityIRRMonthly = computeIRRMonthly(equityCF);
  const equityIRRAnnual = annualizeMonthly(equityIRRMonthly);

  const totalProfit = unleveredCF.reduce((a, b) => a + b, 0);
  const totalRevenue = collections.reduce((a, b) => a + b, 0);
  const totalCosts = costs.reduce((a, b) => a + b, 0);
  const developmentMargin = totalRevenue > 0 ? totalProfit / totalRevenue : null;
  const profitOnCost = totalCosts > 0 ? totalProfit / totalCosts : null;

  const equityDraws = equityCF.filter(v => v < 0).reduce((a, b) => a - b, 0);
  const equityDistributions = equityCF.filter(v => v > 0).reduce((a, b) => a + b, 0);
  const moic = equityDraws > 0 ? equityDistributions / equityDraws : null;

  let cum = 0, peakEquity = 0, paybackMonth = null, wentNegative = false;
  for (let m = 0; m <= T; m++) {
    cum += equityCF[m];
    if (cum < -peakEquity) peakEquity = -cum;
    if (cum < 0) wentNegative = true;
    if (wentNegative && cum >= 0 && paybackMonth === null) paybackMonth = m;
  }

  let sellOutMonth = null;
  for (let m = 0; m <= T; m++) {
    if (inventoryByMonth[m] === 0) { sellOutMonth = m; break; }
  }
  const soldOutWithinHorizon = sellOutMonth !== null;

  const totalFinancingCost = interestByMonth.reduce((a, b) => a + b, 0);
  const peakDebt = Math.max(...debtBalanceByMonth);

  // reconciliation identity: total collections - total costs - interest should
  // equal total equity CF net + ending debt balance (sources = uses check)
  const endingDebt = debtBalanceByMonth[T];
  const reconciliation = totalRevenue - totalCosts - totalFinancingCost - (equityDistributions - equityDraws) - endingDebt;

  return {
    withJisr, T, jisrUnits, conventionalUnitsTotal, jisrUnitPrice, jisrContractValue,
    unleveredCF, equityCF, collections, costs, inventoryByMonth, unitsSoldByMonth,
    debtBalanceByMonth, interestByMonth,
    projectIRRAnnual, equityIRRAnnual,
    totalProfit, totalRevenue, totalCosts, developmentMargin, profitOnCost,
    moic, peakEquity, paybackMonth, sellOutMonth, soldOutWithinHorizon,
    totalFinancingCost, peakDebt, endingDebt, reconciliation,
    npvAtHurdle: computeNPV(unleveredCF, A.hurdleRateAnnual)
  };
}

// ---------- break-even Jisr discount solver ----------
function findBreakEvenDiscount(A, baselineIRR) {
  if (baselineIRR === null) return { solvable: false, reason: 'baseline IRR غير قابل للحساب' };
  function f(discount) {
    const A2 = Object.assign({}, A, { jisrDiscountPct: discount });
    const res = runScenario(A2, true);
    if (res.projectIRRAnnual === null) return null;
    return res.projectIRRAnnual - baselineIRR;
  }
  let lo = 0, hi = 0.5;
  let flo = f(lo), fhi = f(hi);
  if (flo === null || fhi === null) return { solvable: false, reason: 'تعذر حساب العائد عند أطراف النطاق' };
  if (flo < 0) return { solvable: true, discount: 0, atBound: 'lo' };
  if (fhi > 0) return { solvable: true, discount: 0.5, atBound: 'hi' };
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const fm = f(mid);
    if (fm === null) return { solvable: false, reason: 'تعذر الحساب أثناء البحث' };
    if (Math.abs(fm) < 1e-5) return { solvable: true, discount: mid };
    if (flo * fm <= 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
  }
  return { solvable: true, discount: (lo + hi) / 2 };
}

// ============================================================
// export for the test harness below (Node) — in the HTML build
// these functions are just defined globally in the page <script>
// ============================================================
module.exports = { computeIRRMonthly, annualizeMonthly, computeNPV, runScenario, findBreakEvenDiscount };
