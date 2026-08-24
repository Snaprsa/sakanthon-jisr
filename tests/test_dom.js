const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf-8');

let pass = 0, fail = 0;
function check(label, cond, detail) {
  if (cond) { pass++; console.log('  ✓', label); }
  else { fail++; console.log('  ✗ FAIL:', label, detail !== undefined ? '-> ' + JSON.stringify(detail) : ''); }
}

const dom = new JSDOM(html, { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true });
const { window } = dom;

// wait a tick for the script's top-level boot code (populateDeveloperForm, renderFundPage) to run
setTimeout(() => {
  const doc = window.document;

  console.log('\n=== BOOT ===');
  check('document has the app shell', !!doc.querySelector('.shell'));
  check('6 nav buttons present', doc.querySelectorAll('.navbtn').length === 6, doc.querySelectorAll('.navbtn').length);
  check('home page active by default', doc.getElementById('pageHome').classList.contains('active'));
  check('developer form pre-populated (units field)', doc.getElementById('d_units').value === '100', doc.getElementById('d_units').value);
  check('developer form pre-populated (avgPrice with commas)', doc.getElementById('d_avgPrice').value === '1,000,000', doc.getElementById('d_avgPrice').value);
  check('fund page rendered on boot (IRR box not empty)', doc.getElementById('fundIRR').textContent !== '—', doc.getElementById('fundIRR').textContent);

  console.log('\n=== NAVIGATION ===');
  window.showPage('pageBeneficiary');
  check('beneficiary page becomes active', doc.getElementById('pageBeneficiary').classList.contains('active'));
  check('home page becomes inactive', !doc.getElementById('pageHome').classList.contains('active'));
  window.showPage('pageDeveloper');
  check('developer page becomes active', doc.getElementById('pageDeveloper').classList.contains('active'));

  console.log('\n=== BENEFICIARY FLOW (must still work, untouched) ===');
  window.showPage('pageBeneficiary');
  doc.getElementById('propertyValue').value = '1000000';
  doc.getElementById('financing').value = '750000';
  window.handleCalculate();
  check('screen3 becomes active after calculate', doc.getElementById('screen3').classList.contains('active'));
  check('gap computed correctly (250,000)', doc.getElementById('rGap').textContent === '250,000 ريال', doc.getElementById('rGap').textContent);
  check('buyer pct correct (75.0%)', doc.getElementById('rBuyerPct').textContent === '75.0%', doc.getElementById('rBuyerPct').textContent);
  check('fund pct correct (25.0%)', doc.getElementById('rFundPct').textContent === '25.0%', doc.getElementById('rFundPct').textContent);
  check('schedule table has rows (base scenario, 15 rows)', doc.getElementById('scheduleBody').children.length === 15, doc.getElementById('scheduleBody').children.length);
  window.selectScenario('optimistic');
  check('schedule table updates on scenario switch (10 rows)', doc.getElementById('scheduleBody').children.length === 10, doc.getElementById('scheduleBody').children.length);
  window.handleApply();
  check('apply confirmation shows', doc.getElementById('confirmBox').classList.contains('show'));

  console.log('\n=== DEVELOPER MODEL: default run ===');
  window.showPage('pageDeveloper');
  window.runDeveloperModel();
  check('results wrap becomes visible', doc.getElementById('devResultsWrap').style.display === 'block');
  check('KPI strip has 4 boxes', doc.getElementById('kpiStrip').children.length === 4, doc.getElementById('kpiStrip').children.length);
  check('dash table has header + 8 metric rows', doc.getElementById('dashTable').rows.length === 9, doc.getElementById('dashTable').rows.length);
  check('insight box populated', doc.getElementById('insightBox').innerHTML.length > 20);
  check('break-even max discount populated', doc.getElementById('beMaxDiscount').textContent !== '—', doc.getElementById('beMaxDiscount').textContent);
  check('cashflow chart rendered (contains svg)', doc.getElementById('chartCashflow').innerHTML.includes('<svg'));
  check('inventory chart rendered (contains svg)', doc.getElementById('chartInventory').innerHTML.includes('<svg'));
  check('breakeven chart rendered (contains svg)', doc.getElementById('chartBreakeven').innerHTML.includes('<svg'));
  check('sensitivity table populated after run', doc.getElementById('sensTable').rows.length === 7, doc.getElementById('sensTable').rows.length);

  console.log('\n=== DEVELOPER MODEL: presets ===');
  window.applyPreset('fast');
  check('fast preset -> absorption field updated', doc.getElementById('d_monthlyAbsorption').value === '12', doc.getElementById('d_monthlyAbsorption').value);
  check('fast preset button becomes active', doc.querySelector('.preset-btn[data-preset="fast"]').classList.contains('active'));
  check('fast preset auto-runs model (results still visible)', doc.getElementById('devResultsWrap').style.display === 'block');

  window.applyPreset('slow');
  check('slow preset -> absorption field updated', doc.getElementById('d_monthlyAbsorption').value === '1.5', doc.getElementById('d_monthlyAbsorption').value);
  const slowSelloutText = doc.getElementById('dashTable').rows[7].cells[2].textContent; // "مع جسر" sell-out col
  console.log('  slow preset with-Jisr sellout cell:', slowSelloutText);

  window.applyPreset('normal');
  check('normal preset restores defaults (absorption=4)', doc.getElementById('d_monthlyAbsorption').value === '4', doc.getElementById('d_monthlyAbsorption').value);

  console.log('\n=== DEVELOPER MODEL: validation guardrails ===');
  doc.getElementById('d_units').value = '-5';
  window.runDeveloperModel();
  check('negative units blocked with an error message', doc.getElementById('devErrorMsg').classList.contains('show'));
  doc.getElementById('d_units').value = '100'; // restore

  doc.getElementById('d_jisrSharePct').value = '150';
  window.runDeveloperModel();
  check('jisr share > 100% blocked', doc.getElementById('devErrorMsg').classList.contains('show'));
  doc.getElementById('d_jisrSharePct').value = '40'; // restore
  window.runDeveloperModel();
  check('form recovers after fixing the bad input', !doc.getElementById('devErrorMsg').classList.contains('show'));

  console.log('\n=== SENSITIVITY SLIDERS ===');
  doc.getElementById('s_jisrSharePct').value = '80';
  window.onSensitivityChange();
  check('sensitivity table reflects slider change', doc.getElementById('sv_jisrSharePct').textContent === '80%', doc.getElementById('sv_jisrSharePct').textContent);

  console.log('\n=== FUND PAGE ===');
  window.showPage('pageFund');
  window.selectFundScenario('conservative');
  check('conservative fund IRR ~ 0%', doc.getElementById('fundIRR').textContent === '0.0%', doc.getElementById('fundIRR').textContent);
  window.selectFundScenario('optimistic');
  check('optimistic fund IRR ~ 5%', doc.getElementById('fundIRR').textContent === '5.0%', doc.getElementById('fundIRR').textContent);
  window.selectFundScenario('base');
  check('base fund IRR ~ 3%', doc.getElementById('fundIRR').textContent === '3.0%', doc.getElementById('fundIRR').textContent);

  doc.getElementById('f_households').value = '100';
  doc.getElementById('f_avgContribution').value = '250,000';
  window.calcFundPilot();
  check('pilot capital calc shows result', doc.getElementById('fundPilotResult').innerHTML.includes('25,000,000'), doc.getElementById('fundPilotResult').innerHTML);

  console.log('\n=== ASSUMPTIONS PAGE ===');
  window.showPage('pageAssumptions');
  check('assumptions page becomes active', doc.getElementById('pageAssumptions').classList.contains('active'));
  check('assumptions page has tag legends', doc.querySelectorAll('.tag-calc, .tag-input, .tag-simplify').length > 5);

  console.log('\n============================');
  console.log(`RESULT: ${pass} passed, ${fail} failed`);
  console.log('============================');
  process.exit(fail > 0 ? 1 : 0);

}, 100);
