# Life quotes and BI automation (Playwright, TypeScript)

One test per row of `data/life_testcases.xlsx`: login → Life → Top Selling Plans → the plan → View Details → Get
Quotes → category → profile → quotes → option and add-ons → download the Benefit Illustration → check it → View Details. Nothing is bought. Share, Compare, Leads and Activity
Points are tested only when the case's `Functionality` column asks for them (WhatsApp tabs are closed again, nothing is sent).

## Run
Needs Node.js 20 or newer and Google Chrome. Once: `npm ci` (Playwright uses the installed Chrome, nothing else is downloaded).

1. Copy `config/local.properties.example` to `config/local.properties` and fill in `insurer`: one (`HDFC Life`), several
   (`HDFCLI, BAJAJLI`) or `all`. The test login is built in (`src/config/settings.ts`); `LIFE_USERNAME` / `LIFE_OTP` in that
   file or the environment replace it.
2. `npm test` runs the rows of those insurers with `Run = Y`. Some rows only: `case="TC_01, TC_07" npm test`.
   Every setting of `local.properties` can be given this way. The run logs in once (`tests/login.setup.ts`); every case
   starts from that session in a fresh browser context.
   Several cases at the same time: `workers=3 npm test` (each opens its own window; default 1, on Jenkins chosen by the
   server's processors).
3. Results are in `output/<date_time>/`: `results.xlsx`, and per case the screenshots, the BI PDF and the Benefit Timeline if offered.
   `npm run report` makes the Allure report (`output/allure-report/index.html`) and opens it. Delete `allure-results/` before a
   run to leave older runs out of it.
4. After changing code, run the self-tests (saved sample BIs, no browser): `npm run test:offline`, and `npm run typecheck`.
   They never appear in the report of the sheet.

In the report every case has its number, insurer, plan and category. Under "Verify BI" each check is a line: green = same,
red = different (case fails), yellow = warning, grey = information only. "BI verification NOT DONE" means that the case
stopped earlier, so nothing in the BI was checked. A step that has nothing to show (no picture, no check) is left out of
the report; the console keeps it.

With `env=prod` every case creates a real lead on the live site.

**Test servers without top plans.** A test server's Top Selling Plans list can be empty (batman, and sanity for a time, 30 Dec 2026). On any server, when the site does not list the
case's plan, the case takes the normal journey instead: "What are you looking for?" → category → profile → quotes, and
finds the plan there by its `Insurer` and `PlanName`, or by `ProductCode` if that optional column is filled. An INFO line and the Note column say so. `ShareTopPlans` is
then "NOT TESTED" (there is no card to share). When the plan is listed (prod), nothing changes. A plan that is not
quoted either fails the case, with the plans the site did show. paradise had no Life page at all (404, 30 Dec 2026).
The test servers are slow (batman: about 26 s per quote answer), so the waits are long: `quoteTimeout` 300 s and `biTimeout`
120 s at most. A `config/local.properties` with smaller values overrides them.

## Jenkins (Linux)
- The agent needs **Node.js 20 or newer** (Jenkins NodeJS plugin, or the agent's admin installs it). In the job: `npm ci`.
- Browser: Google Chrome installed on the agent (default), or Playwright's full Chromium with `browser=chromium` (its new
  headless mode shows the BI's PDF; the small "headless shell" cannot). The job script tries Chrome first and switches to
  Chromium when Chrome cannot start (it prints why). Once per agent, as a user with sudo:
  `npx playwright install --with-deps chromium`. On Linux the browser starts with `--no-sandbox --disable-dev-shm-usage --disable-gpu`.
- Run headless: `headless=true browser=chromium insurer=all npm test`. The test login is built in; `LIFE_USERNAME` and
  `LIFE_OTP` environment variables (e.g. from Jenkins credentials) replace it.
- Cases at the same time: on Jenkins (`JENKINS_URL` set) 4 with 8+ processors, 2 with 4-7, else 1; `workers=N` overrides it.
  The log says "Cases at the same time: 4 (processors: 8, memory: 31 GB)".
- Allure results go to `allure-results/` in the workspace: point the Allure step there.

## Sheet
The first tab, **Column guide**, lists every column: which cases need it, what to write, and examples.

- **Orange-yellow**, plan: `Insurer`, `PlanName` (e.g. `Sanchay Plus`), `ProductCode` (optional, e.g. `P95`) and `Category` ("What are you looking for?"). The `Products` sheet has
  every top plan with its code and categories.
- **Blue** (people), **orange** (Term only) and **purple** (the other categories), profile. The category decides which
  fields the site asks; the rest are ignored. An empty column keeps what the site has filled in.
- **Every cell is free text** (no pick lists). The `Site options` tab lists every field with all the values the site showed,
  per category, for reference. A value is matched to the site's option (`src/core/choice.ts`): any spelling; an amount picks
  the band it falls in (`12 lakhs` → "10 Lac to 15 Lac"); a part of a name picks the one option containing it (`self` →
  "Self employed"). The console says which option was taken: `Approx. annual Income: '700000' -> '7 lakhs'`. No such
  option = the case FAILS and its reason lists the site's options.
- The Column guide's "Also works" column shows, per column, other ways to write the value. `Policy Term` must not be shorter than `PayTerm`:
  the site removes the shorter ones from its list. With `Single premium`, use `PayTerm` = 1 year for a pension.
- `Name` empty (the usual): the customer is named after the case, `TC_07` = "Test Seven" (in words: name fields take letters
  only), so each lead on the Leads list shows its case; a child plan's parent is "Test Two Parent". A name in the cell is used instead.
- Capitals, spaces and hyphens do not matter: `half yearly`, ` HALF-YEARLY ` and `Half-Yearly` are the same, names too
  (`automation test` = "Automation Test"), and dates may be 15/06/1990, 15/6/1990 or 15-06-1990 (day first).
- Short forms work both ways (the sheet may have the short or the full form):

  | Write | Means |
  |---|---|
  | `2 Cr` (the usual way), `2`, `2 crore`, `₹2 Crs` in SumAssured / Result_SumAssured | ₹2 Crs (a bare number up to 20 is crores) |
  | `50 Lakh`, `50`, `50 lac`, `₹50 Lakhs` in SumAssured / Result_SumAssured | ₹50 Lakhs (a bare number from 21 to 999 is lakhs) |
  | `1` in InvestmentAmount, ExistingCover or an add-on's amount | 1 lakh (a bare number below 1000 is lakhs) |
  | `8`, `8%`, `@8`, `@ 8%` in AssumedReturns | @ 8% |
  | `10`, `10 yrs`, `10 years` in PayTerm, PolicyTerm, IncomeTerm, DefermentPeriod | 10 years |

  Amounts of 1000 and more are rupees as written (`20000000` = ₹2 Crs).
- Lakh may be written Lakh, Lakhs, Lac or Lacs, also inside an income band: `10 Lakh to 15 Lakh` finds the site's
  "10 Lac to 15 Lac". The sheet uses `Lakh` everywhere.
- **Green**, "Customize your policy" on the quotes page: fill only what should change; empty = leave as it is.
  A filter this plan's quotes page does not show (e.g. Assumed Returns on a term plan) is skipped, with a grey INFO line
  saying so: the same row may be used for plans that have it. A filter that is there but has no such value fails the case.
  Profile questions work the same way: only the questions the plan asks are filled.
- **Light yellow**, plan card: `PlanOption` chooses a plan
  hidden under "N more options" / "Show 1 more option". `Addons`: `name : option : amount` (option and amount only if the
  add-on has them), several separated by `|` or one per line.
  Fill `PlanOption` for plans with several options: the one the site shows first can change between runs.
- `ExpectedPremium` is optional; when filled, the card must show it.

## BI checks
The BI must first be readable on the screen (step "BI loads on screen"); a popup that keeps loading or a blank viewer fails
the case. Only then is it downloaded and checked.

The case **fails** when one of these differs from the sheet (or from the chosen card, where the sheet leaves it to the site),
and also when the BI does not show it:

| Checked in the BI | Compared with |
|---|---|
| Name (insured, and proposer if another person) | sheet |
| Age | date of birth in the sheet |
| Payment frequency | sheet, empty = Yearly |
| Policy term (PT) | `CoverUptoAge` minus age, or `PolicyTerm` (the site may take the nearest term it offers: an INFO line and the Note column, not a failure); empty = the card |
| Premium payment term (PPT) | `PayForYears` or `PayTerm`; empty = the card |
| Sum assured | Term: `SumAssured` / `Result_SumAssured`. Other plans: `SumAssured` only if filled, else reported as INFO |
| Premium, first year | the card, or `InvestmentAmount` |
| Rider name, amount, premium | the ticked add-on on the card (its amount must also match the amount in `Addons`) |
| Plan name; for Term also gender and tobacco | card and sheet |

The premium from year 2 is only reported (INFO): ICICI gives a first-year discount. Plan option is a WARN because insurers word
it differently, and gender is a WARN when the BI does not print it (HDFC investment plans).
Labels are in `src/bi/labels.ts`, rider rows in `RIDERS` there. An insurer or rider with another layout fails with "no known label"
or "not found": add it there and put the BI's text in `src/test/resources/bi-samples`.
Rider rows known so far: ICICI Health Protect, Bajaj Critical Illness, Axis Max Accident Cover, HDFC Income Benefit.
Tata add-ons are not supported yet.

ULIP and Term + ULIP plans have not been tried.

## Benefit Timeline
The BI popup's Benefit Timeline (step "Benefit Timeline", column `Timeline_Checks`). Investment and savings plans must
show it with a value at every point: its age ("Age 10 - 2026"; some points have no year, e.g. "Age 79") and an amount
("₹ 1.50 L yearly for 10 years"). "No Benefit timeline data available", no timeline section, or a point without age or
amount fails the case.
Term plans have no timeline: a grey INFO line. The picture is saved as `Timeline - ....jpeg` in the case folder.
The values are read from what the page sends to draw the picture (`createBITimeLine`), so they are exactly what it shows.
It is checked even when the official BI does not load.

## Full-page screenshots
Every step that changes the screen has one; the BI popup steps show the popup as it is on the screen. No picture is repeated:
- A step that leaves the screen as it was (fewer than 1,000 pixels clearly changed, e.g. "Check quote" after "Add-ons with
  premium") keeps no picture. A failed step always keeps its picture.
- "Share - Top Plans card" takes none (the same page as step 1), nor the Share Plan pages under SharePDP when ShareResult also
  runs (the same pages come again under "Share - Quotes card Share").
- A step without a picture that has nothing else to show (no check table, no sub-step) is left out of the Allure report;
  the log still lists every step with its number, so numbers in the report can jump.
- Under every picture in the Allure report, "<step> - page URL" is the link of the page it shows; the case's quotes page
  is also a "Quotes page" link at the top of the case.

The main ones:
- **Top plans - View Details** and **Get Quotes - category** (Term plans have no category question: their first profile page).
- **All plans and add-ons:** after the quotes, "Show N more options", every option and every "View N available addons" are opened.
- **Add-ons with premium:** taken after the riders are ticked and their premium is shown. ICICI Health Protect has no premium in
  its row on the site; there only the total changes.
- **View Details page:** the last steps, also when the BI failed: the chosen option, then every other option (e.g. ROP). Nothing is issued or bought there.

## Riders
The journey is the same for every insurer; only the riders differ. They are set per case in the test case sheet.
- One column, **Addons**: `name : option : amount`, option and amount only if there are any. Examples:
  `Accident Cover`, `Accident Cover : 50000`, `Critical Illness Benefit : Comprehensive : 100000`.
  Several add-ons: one per line in the same cell (Alt+Enter), or with `|` between them.
- Only the name: the option and amount the site has chosen by default are kept. If the site has chosen none and asks for one,
  the case fails and shows the popup's text.
- An add-on that the site selects straight away, without a popup: the run goes on. An option or amount given for it in the
  sheet is not used, and an INFO line in the console says so.
- After "Get Add-On" the run waits up to 120 s for the site to close the popup.
- Empty (or `None`): no riders. The riders seen on the site are in the Products tab, ready to copy.
- Option is the choice in the rider popup: `Comprehensive`, or `Question=Answer; Question=Answer` when it asks several things.
- After each rider the run waits for the rider's premium, then for the final premium; both are in the report.
- A rider whose check says "add its row to RIDERS in labels.ts" is printed in a way not seen before: add its pattern there.

## Video on View Details
"Check View Details" also checks the plan's YouTube video (View Details after quotes only): it must have a video id,
the player must load without a YouTube error, and its picture must not be empty. A page without a video is only noted.
A visible Chrome leaves videos empty in full-page pictures, so each video is photographed on its own and put in its
place (`withVideos` in `src/core/steps.ts`).

## Functionality (extra checks)
Column **Functionality** (last column): empty = only the normal journey. Each value is tested on its own:

| Value | Tested |
|---|---|
| `ShareTopPlans` | Top Selling Plans card: Share opens WhatsApp with a message and a link |
| `ShareResult` | quotes page card: Share opens the Share Plan page; for each document (One Pager, Brochure, Benefit Illustration): shown in the viewer, WhatsApp, Copy Link, Download |
| `ShareBI` | Benefit Illustration popup: Share opens WhatsApp with a link to the BI |
| `SharePDP` | View Details (after quotes): Share Plan opens the Share Plan page (the same checks as `ShareResult` for each document) |
| `PDPDownload` | View Details (after quotes): each Downloads entry (Brochure) and Download BI must save or open a file |
| `CompareFlow` (or `ShareCompare`) | quotes page: Compare this plan with a second one (another plan, else another option of this plan) → Compare Plans; the comparison must show this quote's premium (investment plans: its returns under the plan's name and the premium in the Investment Amount row), terms, cover and riders; its Share (WhatsApp, Copy Link; Email is not tried) and Download; then Customize Compare on (tick boxes appear), 3 features ticked (not all) → "Preview 3 Features" must show only those, Recommend on this plan ("Recommended", highlighted), Download: the PDF must have the ticked features, none of the others (plan names and the footer are not searched) and "Recommended"; then Customize Compare off and Differences. Only one plan on the quotes = Compare is skipped (grey note, no failure) |
| `LeadFlow` | Pro dashboard → Leads: this order's lead (found by its order id) must show the case's name, Life Insurance, gender and age, and its premium; Lead Details → View Quotes must reopen this order's quotes |
| `ActivityPoints` | quotes page "Activity Points" toggle: on = the plan's card shows its points; off = hidden on every card; on again = shown again (a picture of each) |
| `All` | everything above |

Several: `ShareResult; LeadFlow` (or `,` or one per line). Capitals and spaces do not matter; any other value stops
the run with a message before the browser opens. (A sheet with the older `Share` column is read the same way.)
- WhatsApp: a WhatsApp tab must open with a message that has a link; the tab is closed at once, nothing is sent.
- Copy Link: the clipboard must hold a link that opens. (The View Details brochure link has spaces in it; checked by
  hand, it opens in Chrome and in WhatsApp, so that is fine.)
- Download: a file is saved (kept in the case folder and attached to the report) or opened in a new tab.
- Every Turtlemint / catalogue link found this way must open its file (the report says PDF and size).
- The lead's premium is the last option opened on View Details; if that is another option of the plan it is a yellow
  warning, any other amount fails. The Leads list sometimes answers 504 after 30 s: it is reloaded up to 4 times.
- The Leads list also has real customers' leads: only the lead with this case's order id is ever clicked.
- A functionality that does not work fails only its own steps; the case runs to the end, then fails listing it.
  Results columns: `Share_Checks`, `Compare_Checks`, `Lead_Checks`, `ActivityPoints_Checks`.
- These run after the BI and View Details checks, so they never change what those show.

## Rounding
Amounts must be the same on the quotes page, in the BI and on View Details. A difference of exactly 1 rupee is a yellow warning
("₹1 difference: rounding") and does not fail the case; more than that fails it.

## When a case fails
1. `Reason` in `results.xlsx` (and the console) starts with the step, e.g. `Step '11 BI loads on screen': ...`.
   The last two columns: `Comment` lists every failed step with its reason and the page it was on; `Result_URL` is a link
   to the case's quotes page (or the page where it stopped), with the same text as the cell's comment. When the site
   gives no quote for the sheet's values (no plans, the plan or its option not quoted) the reason starts with
   "No quote for the sheet's values" and the case fails.
   Every console line starts with its case, `[TC_07] ...`: with several cases at the same time the lines are mixed, so
   search for `[TC_07]` to read one case.
2. The case folder has a screenshot per step, and for the failed step also the page's HTML. `error.txt` has the
   failure with its full stack (where in the code it happened); the console shows only the reason.
3. `trace.zip` replays the case action by action with network calls: drop it on https://trace.playwright.dev, which
   reads it inside your browser.
   It contains the login session, so do not share it outside the team.
4. To watch or step through: `case=TC_01 slowMo=500 npm test`, or `case=TC_01 npx playwright test --project=life --debug`
   (Playwright Inspector), or in VS Code with the Playwright extension put a breakpoint in `src/flow/journey.ts`.

The BI service sometimes fails and works a moment later, so the BI is tried up to `biTries` times. Failed tries are
listed in the `BI_FailedTries` column even when the case passes. Set `biTries=1` to fail on the first one.

## Where to change what
| Change | File (under `src/`) |
|---|---|
| Order of steps, checks on the quote card | `flow/journey.ts` |
| One case: sheet row, results.xlsx, trace | `../tests/life.spec.ts` |
| Login once per run; the saved login deleted at the end | `../tests/login.setup.ts`, `../tests/logout.teardown.ts`, `core/browser.ts` |
| Cases at the same time, browser, settings | `../playwright.config.ts` |
| Sheet value → the site's option (spellings, amounts, bands) | `core/choice.ts` |
| Console lines with the case id | `core/log.ts` |
| Login / profile screens | `pages/login.ts`, `pages/profile.ts` |
| New field in a profile (label → sheet column) | `pages/profile-fields.ts` |
| Top Selling Plans, category question, the normal journey when the plan is not listed | `pages/top-plans.ts`, `findPlan` in `flow/journey.ts` |
| How sheet values are compared with the site | `core/text.ts` (`same`, `key`) |
| Pictures, steps in the report | `core/steps.ts` |
| "Customize your policy" | `pages/quote-filters.ts` |
| Finding a plan, "more options" | `pages/results.ts` |
| Add-ons, premium and terms on a card | `pages/plan-card.ts` |
| BI popup and download | `pages/bi-dialog.ts` |
| Benefit Timeline rules | `bi/timeline.ts` |
| Share / Copy Link / Download checks, Share Plan page | `pages/share.ts` |
| Functionality column values | `data/testcase.ts` (`features()`) |
| Compare page | `pages/compare.ts` |
| Leads list and Lead Details | `pages/leads.ts` |
| Activity Points toggle | `pages/activity-points.ts` |
| Wording of a field in an insurer's BI | `bi/labels.ts` |
| Reading the BI PDF | `bi/pdf-text.ts` |
| New insurer or another spelling of its name | `data/insurer.ts` |
| Environments and settings | `config/settings.ts`, `config/local.properties`, `../playwright.config.ts` |
