const { computeIRRMonthly, annualizeMonthly, computeNPV, runScenario, findBreakEvenDiscount } = require('../engine.js');

let pass = 0, fail = 0;
function check(label, cond, detail) {
  if (cond) { pass++; }
  else { fail++; console.log('  ✗ FAIL:', label, detail !== undefined ? '-> ' + JSON.stringify(detail) : ''); }
}
function section(name) { console.log('\n=== ' + name + ' ==='); }
function pct(x) { return x === null ? 'null' : (x * 100).toFixed(2) + '%'; }
function sar(x) { return Math.round(x).toLocaleString('en-US'); }

const BASE = {
  units: 100,
  avgPrice: 1_000_000,
  landCost: 15_000_000,
  constructionCost: 55_000_000,
  softCosts: 10_000_000,
  otherCosts: 0,
  marketingPct: 0.03,
  devPeriodMonths: 36,
  salesLaunchMonth: 6,
  monthlyAbsorption: 4,
  depositPct: 0.10,
  completionPct: 0.90,
  equityPct: 0.20,
  interestRateAnnual: 0.08,
  hurdleRateAnnual: 0.15,
  jisrSharePct: 0.40,
  jisrDiscountPct: 0.05,
  jisrCommitmentMonth: 8,
  jisrDepositPct: 0.20,
  jisrCompletionPct: 0.80,
};

// ---------- 1. baseline sanity: no Jisr vs default 40% Jisr ----------
section('1. Baseline: no Jisr vs 40% Jisr (default case)');
const noJisr = runScenario(BASE, false);
const withJisr40 = runScenario(BASE, true);
console.log('  no-Jisr   projectIRR:', pct(noJisr.projectIRRAnnual), ' equityIRR:', pct(noJisr.equityIRRAnnual), ' sellout month:', noJisr.sellOutMonth, ' profit:', sar(noJisr.totalProfit));
console.log('  with-Jisr projectIRR:', pct(withJisr40.projectIRRAnnual), ' equityIRR:', pct(withJisr40.equityIRRAnnual), ' sellout month:', withJisr40.sellOutMonth, ' profit:', sar(withJisr40.totalProfit));
check('no-Jisr project IRR is solvable', noJisr.projectIRRAnnual !== null);
check('with-Jisr project IRR is solvable', withJisr40.projectIRRAnnual !== null);
check('with-Jisr sells out no later than no-Jisr', withJisr40.sellOutMonth <= noJisr.sellOutMonth, {withJisr: withJisr40.sellOutMonth, noJisr: noJisr.sellOutMonth});
check('project IRR != equity IRR when leverage exists (debt used)', Math.abs(noJisr.projectIRRAnnual - noJisr.equityIRRAnnual) > 0.0001);
check('reconciliation identity holds (no-Jisr)', Math.abs(noJisr.reconciliation) < 1, noJisr.reconciliation);
check('reconciliation identity holds (with-Jisr)', Math.abs(withJisr40.reconciliation) < 1, withJisr40.reconciliation);

// ---------- 2. inventory / sales integrity across Jisr share levels ----------
section('2. Jisr share sweep: 0% / 20% / 40% / 100%');
[0, 0.2, 0.4, 1.0].forEach(share => {
  const A = Object.assign({}, BASE, { jisrSharePct: share });
  const r = runScenario(A, share > 0);
  const neverNegative = r.inventoryByMonth.every(v => v >= -1e-9);
  const totalSold = r.unitsSoldByMonth.reduce((a,b)=>a+b,0);
  check(`share=${share}: inventory never negative`, neverNegative);
  check(`share=${share}: total units sold <= total units`, totalSold <= A.units + 1e-6, totalSold);
  console.log(`  share=${(share*100).toFixed(0)}%  jisrUnits=${r.jisrUnits}  conventional=${r.conventionalUnitsTotal}  sellout=${r.sellOutMonth}  projectIRR=${pct(r.projectIRRAnnual)}`);
});

// ---------- 3. discount sweep: 0% / 5% / 10% ----------
section('3. Discount sweep: 0% / 5% / 10%');
[0, 0.05, 0.10].forEach(disc => {
  const A = Object.assign({}, BASE, { jisrDiscountPct: disc });
  const r = runScenario(A, true);
  console.log(`  discount=${(disc*100).toFixed(0)}%  jisrContractValue=${sar(r.jisrContractValue)}  projectIRR=${pct(r.projectIRRAnnual)}`);
});
const d0 = runScenario(Object.assign({}, BASE, {jisrDiscountPct:0}), true);
const d10 = runScenario(Object.assign({}, BASE, {jisrDiscountPct:0.10}), true);
check('higher discount -> lower or equal project IRR (all else equal)', d10.projectIRRAnnual <= d0.projectIRRAnnual + 1e-6, {d0: d0.projectIRRAnnual, d10: d10.projectIRRAnnual});

// ---------- 4. absorption extremes ----------
section('4. Absorption extremes: slow (1/mo) vs fast (15/mo)');
const slow = runScenario(Object.assign({}, BASE, { monthlyAbsorption: 1 }), false);
const fast = runScenario(Object.assign({}, BASE, { monthlyAbsorption: 15 }), false);
console.log('  slow (1/mo):  sellout=', slow.sellOutMonth, ' soldOutWithinHorizon=', slow.soldOutWithinHorizon, ' projectIRR=', pct(slow.projectIRRAnnual));
console.log('  fast (15/mo): sellout=', fast.sellOutMonth, ' projectIRR=', pct(fast.projectIRRAnnual));
check('fast absorption sells out sooner than slow', fast.sellOutMonth < slow.sellOutMonth || (fast.soldOutWithinHorizon && !slow.soldOutWithinHorizon));

// slow-moving inventory: does Jisr taking a chunk actually shorten sellout?
const slowWithJisr = runScenario(Object.assign({}, BASE, { monthlyAbsorption: 1, jisrSharePct: 0.4 }), true);
console.log('  slow + 40% Jisr: sellout=', slowWithJisr.sellOutMonth, ' soldOutWithinHorizon=', slowWithJisr.soldOutWithinHorizon);
check('Jisr shortens sellout for slow-moving inventory (the key use case)', (slowWithJisr.sellOutMonth ?? Infinity) < (slow.sellOutMonth ?? Infinity));

// ---------- 5. financing rate sensitivity ----------
section('5. Financing rate: high (15%) vs base (8%)');
const highRate = runScenario(Object.assign({}, BASE, { interestRateAnnual: 0.15 }), false);
console.log('  base 8%:  totalFinancingCost=', sar(noJisr.totalFinancingCost), ' peakDebt=', sar(noJisr.peakDebt));
console.log('  high 15%: totalFinancingCost=', sar(highRate.totalFinancingCost), ' peakDebt=', sar(highRate.peakDebt));
check('higher rate -> higher total financing cost', highRate.totalFinancingCost > noJisr.totalFinancingCost);

// ---------- 6. zero debt ----------
section('6. Zero debt (equityPct = 1.0)');
const zeroDebt = runScenario(Object.assign({}, BASE, { equityPct: 1.0 }), false);
console.log('  peakDebt=', sar(zeroDebt.peakDebt), ' totalFinancingCost=', sar(zeroDebt.totalFinancingCost), ' projectIRR=', pct(zeroDebt.projectIRRAnnual), ' equityIRR=', pct(zeroDebt.equityIRRAnnual));
check('zero debt -> zero financing cost', Math.abs(zeroDebt.totalFinancingCost) < 1);
check('zero debt -> project IRR == equity IRR', Math.abs(zeroDebt.projectIRRAnnual - zeroDebt.equityIRRAnnual) < 1e-6, {p: zeroDebt.projectIRRAnnual, e: zeroDebt.equityIRRAnnual});

// ---------- 7. no Jisr units (explicit 0 share with withJisr flag true) ----------
section('7. withJisr=true but jisrSharePct=0 (should behave like no-Jisr)');
const zeroShareButFlagTrue = runScenario(Object.assign({}, BASE, { jisrSharePct: 0 }), true);
check('0% Jisr share produces same profile as no-Jisr scenario', Math.abs(zeroShareButFlagTrue.totalProfit - noJisr.totalProfit) < 1, {a: zeroShareButFlagTrue.totalProfit, b: noJisr.totalProfit});

// ---------- 8. 100% Jisr ----------
section('8. 100% Jisr allocation');
const fullJisr = runScenario(Object.assign({}, BASE, { jisrSharePct: 1.0 }), true);
console.log('  jisrUnits=', fullJisr.jisrUnits, ' conventional=', fullJisr.conventionalUnitsTotal, ' sellout=', fullJisr.sellOutMonth);
check('100% Jisr -> 0 conventional units', fullJisr.conventionalUnitsTotal === 0);
check('100% Jisr -> sellout happens at Jisr commitment/payment logic, well before slow drip-sale horizon', fullJisr.sellOutMonth <= BASE.jisrCommitmentMonth + 1);

// ---------- 9. negative / stressed project ----------
section('9. Negative project scenario (construction cost blown out)');
const negativeCase = runScenario(Object.assign({}, BASE, { constructionCost: 140_000_000, interestRateAnnual: 0.25 }), false);
console.log('  projectIRR=', pct(negativeCase.projectIRRAnnual), ' totalProfit=', sar(negativeCase.totalProfit));
check('stressed scenario still returns a number or null without throwing', negativeCase.totalProfit !== undefined);
check('stressed scenario shows a loss', negativeCase.totalProfit < 0);

// ---------- 10. no-IRR-solution guard ----------
section('10. IRR solver edge cases');
const allNegative = computeIRRMonthly([-100, -50, -20]);
check('all-negative cash flow -> IRR is null (no crash, no fake number)', allNegative === null, allNegative);
const allPositive = computeIRRMonthly([100, 50, 20]);
check('all-positive cash flow -> IRR is null (no root)', allPositive === null, allPositive);
const normal = computeIRRMonthly([-1000, 300, 300, 300, 300]);
check('normal cash flow -> IRR solves to a finite number', normal !== null && isFinite(normal), normal);

// ---------- 11. break-even discount solver ----------
section('11. Break-even Jisr discount solver (dynamic, not hard-coded)');
const baseline = runScenario(BASE, false).projectIRRAnnual;
const be = findBreakEvenDiscount(BASE, baseline);
console.log('  baseline (no-Jisr) IRR:', pct(baseline));
console.log('  break-even result:', JSON.stringify(be));
check('break-even solver returns a solvable result for the default case', be.solvable === true);
if (be.solvable && be.discount !== undefined && be.atBound === undefined) {
  const check1 = runScenario(Object.assign({}, BASE, { jisrDiscountPct: be.discount }), true);
  check('IRR at solved break-even discount ~= baseline IRR', Math.abs(check1.projectIRRAnnual - baseline) < 0.001, {found: check1.projectIRRAnnual, baseline});
}

// ---------- 12. reconciliation across the board ----------
section('12. Reconciliation identities across a grid of scenarios');
let reconFails = 0;
[0, 0.2, 0.4, 0.6, 1.0].forEach(share => {
  [0, 0.05, 0.1].forEach(disc => {
    [false, true].forEach(withJ => {
      const A = Object.assign({}, BASE, { jisrSharePct: share, jisrDiscountPct: disc });
      const r = runScenario(A, withJ && share > 0);
      if (Math.abs(r.reconciliation) > 1) {
        reconFails++;
        console.log('  ✗ reconciliation off by', r.reconciliation.toFixed(2), 'for share=', share, 'disc=', disc, 'withJ=', withJ);
      }
    });
  });
});
check('reconciliation holds across full grid (share x discount x withJisr)', reconFails === 0, reconFails + ' failures');

// ---------- 13. NPV sanity ----------
section('13. NPV sanity check');
const npv15 = computeNPV(noJisr.unleveredCF, 0.15);
const npv30 = computeNPV(noJisr.unleveredCF, 0.30);
check('NPV decreases as discount rate rises (for a normal positive-IRR project)', npv30 < npv15, {npv15, npv30});

// ---------- summary ----------
console.log('\n============================');
console.log(`RESULT: ${pass} passed, ${fail} failed`);
console.log('============================');
process.exit(fail > 0 ? 1 : 0);
