# جسر التملك — Sakanthon 2026 prototype

A single-page prototype covering three perspectives on the same shared-equity
housing model: the beneficiary (ownership-gap calculator), the developer
(cash-flow / IRR comparison with and without Jisr), and the fund itself
(capital and calculated return).

## Structure

```
index.html        the actual app — open this directly in a browser, no build/server needed
engine.js          the developer cash-flow engine (IRR/NPV solvers, monthly project
                    model, break-even discount solver) — tested standalone in Node
tests/
  test_engine.js    32 assertions against engine.js directly (financial logic only)
  test_dom.js       40 assertions that load index.html into a real DOM (jsdom) and
                    exercise navigation, all three pages, presets, validation, etc.
package.json
```

## Running it

Just open `index.html` in a browser. Nothing to install, nothing to build.

## Running the tests

```bash
npm install      # pulls in jsdom, dev-dependency only, used by test_dom.js
npm test         # runs both suites
```

Or individually: `node tests/test_engine.js` / `node tests/test_dom.js`.

## Known duplication — worth fixing first

`engine.js` and the `<script>` block inside `index.html` currently contain
**two separate copies** of the same functions (`computeIRRMonthly`,
`runScenario`, `findBreakEvenDiscount`, etc.). They were identical at the
point this was packaged — I pasted `engine.js` into the HTML verbatim after
testing it — but nothing keeps them in sync if either gets edited from here.
`tests/test_engine.js` only exercises the standalone `engine.js` copy, not
the one actually running in the browser, so a change made only inside
`index.html` would ship untested.

The cleanest fix: have `index.html` load `engine.js` via a `<script src="engine.js">`
tag instead of embedding a copy, so there is exactly one source of truth and
`test_engine.js` is actually testing what the browser runs. This is a good
first task to hand to Claude Code — low risk, and the existing test suite
will immediately confirm nothing broke.

## What's implemented

- **Beneficiary flow** (3 screens): ownership-gap calculator, 3-scenario
  payment schedule (conservative/base/optimistic appreciation)
- **Developer model**: monthly cash-flow engine, project IRR, equity IRR
  (pro-rata debt/equity drawdown, senior-debt-first repayment), NPV,
  break-even Jisr discount (solved by bisection, not hard-coded), comparison
  dashboard, 4-lever sensitivity panel, 3 scenario presets, 3 hand-drawn SVG
  charts (no external chart library — deliberate, so it never breaks on
  flaky demo-room wifi)
- **Fund page**: fund IRR computed from the *same* schedule the beneficiary
  sees (not a separately-claimed number), pilot capital sizing calculator
- **Assumptions page**: every number tagged as user input / calculated /
  deliberate simplification

Full simplification list is on the في-app "الافتراضات" page, not just here.

## Known open items (not yet resolved, from earlier review of the source PDFs)

- The original pitch deck states developer scenarios were tested at
  **~12% average IRR**; the attached financial-model spreadsheet's own base
  case computes fund IRR at ~2.9% net of reserve. This app's fund IRR figure
  (now shown on the جسر/الصندوق page) is computed fresh from the schedule
  logic rather than either of those two numbers, which resolves the
  *display* but the underlying discrepancy between the two source documents
  hasn't been reconciled with whoever owns those numbers.
- Two design-thinking PDFs were supplied with the same filename pattern; one
  (`...معبأ_ومحدث.pdf`) was less complete than the other two
  (`Team_2.pdf` / `Final_Submission.pdf`). The more complete pair was treated
  as authoritative — worth double-checking that was the right call.

## Testing performed so far

72 automated assertions total (32 engine-level, 40 full-DOM), covering every
scenario from the original brief's test list: Jisr share sweeps (0/20/40/100%),
discount sweeps, slow/fast absorption, high financing rate, zero debt,
negative/stressed projects, multi-sign-change cash flows, and reconciliation
identities across a grid of scenarios. No browser click-through was performed
(no headless browser available in the environment this was built in) — please
still eyeball a live run before demoing.

## Nothing here is a regulatory or legal claim

See the disclaimer on every page and the الافتراضات page specifically.
