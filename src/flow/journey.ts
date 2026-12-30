import * as path from 'node:path';
import type { Page } from '@playwright/test';
import * as allure from 'allure-js-commons';
import { Check, lines, Result } from '../bi/check';
import { verifyDetails } from '../bi/details';
import { pdfText } from '../bi/pdf-text';
import { verifyTimeline } from '../bi/timeline';
import { verifyRiderPremiums } from '../bi/riders';
import { BiVerifier, type Expected } from '../bi/verifier';
import type { Settings } from '../config/settings';
import { STATUS, Steps } from '../core/steps';
import * as text from '../core/text';
import { wholePageLoaded } from '../core/waits';
import type { Quote } from '../data/quote';
import { productCode as productCodeInSheet } from '../data/sheet';
import { Feature, type TestCase } from '../data/testcase';
import { ActivityPoints } from '../pages/activity-points';
import { BiDialog } from '../pages/bi-dialog';
import { ComparePage, verifyComparePdf } from '../pages/compare';
import { DetailsPage } from '../pages/details';
import { LeadsPage } from '../pages/leads';
import type { PlanCard } from '../pages/plan-card';
import { ProfilePage } from '../pages/profile';
import { QuoteFilters } from '../pages/quote-filters';
import { ResultsPage } from '../pages/results';
import { ShareButtons } from '../pages/share';
import { TopPlansPage } from '../pages/top-plans';

/** The columns of results.xlsx, in order. */
export const RESULT_COLUMNS = ['TC_No', 'Insurer', 'PlanName', 'Category', 'PlanOption', 'Status', 'ProductCode', 'QuotedPlan', 'Premium',
  'PolicyTerm', 'PayTerm', 'OrderId', 'Note', 'Reason', 'Riders', 'Rider_Checks', 'BI_OnScreen', 'BI_Checks', 'Details_Checks',
  'Timeline_Checks', 'Compare_Checks', 'Lead_Checks', 'ActivityPoints_Checks', 'Share_Checks', 'BI_FailedTries', 'BI_File', 'Timeline_File', 'Trace',
  'Comment', 'Result_URL'];

/** Runs a part; its error is kept, so a wrong amount or share does not keep the later pages out of the report. */
async function collect(problems: Error[], part: () => Promise<unknown>): Promise<void> {
  try {
    await part();
  } catch (e) {
    problems.push(e instanceof Error ? e : new Error(String(e)));
  }
}

function joined(problems: Error[]): Error {
  return problems.length === 1 ? problems[0] : new Error(problems.map((p) => p.message).join('\n'), { cause: problems[0] });
}

/** The whole case, step by step: top plan, category, profile, quotes, BI. Start reading (or debugging) here. */
export class LifeJourney {
  private readonly steps: Steps;
  /** Total premium of the plan's other options, as View Details showed them (the lead may show one of them). */
  private readonly otherOptionPremiums = new Map<string, number>();
  /** The site shows the nearest plans instead of the sheet's terms, so the terms are not compared. */
  private notExact = false;

  /** result receives the columns for results.xlsx as they become known. */
  constructor(
    private readonly settings: Settings,
    private readonly page: Page,
    private readonly data: TestCase,
    private readonly folder: string,
    private readonly result: Record<string, string>,
  ) {
    this.steps = new Steps(page, folder);
  }

  async run(): Promise<void> {
    const { steps, data, result, page, settings } = this;
    const problems: Error[] = [];
    const features = data.features();
    const share = new ShareButtons(page, this.folder, steps);
    await allure.parameter('Functionality', features.size === 0 ? 'none' : [...features].map((f) => f.sheetValue).join(', '));

    const plans = new TopPlansPage(page);
    const productCode = await steps.run('Top Selling Plans', () => this.findPlan(plans));
    result.ProductCode = productCode;
    if (features.has(Feature.SHARE_TOP_PLANS) && plans.notListed !== '') {
      await share.notTested('Top Plans card', 'the plan has no Top Selling Plans card on this site');
    } else if (features.has(Feature.SHARE_TOP_PLANS)) {
      await collect(problems, () => steps.runWithoutPicture('Share - Top Plans card', 'same Top Selling Plans page as step 1, only scrolled', async () => {
        await share.whatsApp('Top Plans card', () => plans.shareButton().click());
        share.failIfBroken();
      }));
    }
    if (plans.notListed === '') {
      await steps.run('Top plans - View Details', () => plans.openDetails(productCode));
      await steps.run('Get Quotes - category', () => plans.getQuotes(data.get('Category')));
    } else {
      await steps.run('Fresh journey - category', () =>
        plans.startFreshJourney(settings.lifeHomeUrl(), data.isTerm() ? 'Term Life Plans' : data.get('Category')));
    }
    await plans.leaveCategory();

    const profile = new ProfilePage(page);
    while (!profile.isFinished()) { // the category decides which steps come
      await steps.run(await profile.heading(), () => profile.fillStep(data));
      await profile.next();
    }

    const quotes = await ResultsPage.open(page, settings.number('quoteTimeout', 300));
    result.Result_URL = page.url().split('?')[0]; // this order's quotes page: the link in results.xlsx
    await allure.link(result.Result_URL, 'Quotes page'); // and at the top of the case in the Allure report
    await steps.run('Quotes', async () => {
      result.OrderId = quotes.orderId();
      const tab = await quotes.waitForQuotes(productCode);
      this.checkProfileSummary(await quotes.profileSummary());
      const notExact = await quotes.notExactMatch();
      this.notExact = notExact !== '';
      this.addNote(notExact);
      if (tab !== '') {
        steps.log(`product found in tab ${tab}`);
      }
    });
    await steps.run('Customize policy', async () => {
      // A column whose filter this plan does not show is skipped: a grey line says so.
      for (const note of await new QuoteFilters(page, quotes).apply(data, productCode)) {
        steps.log(`INFO  ${note}`);
        await steps.line(`INFO  ${note}`, STATUS.INFO);
      }
    });
    await steps.run('All plans and add-ons', async () => { await quotes.openEverything(); });
    const plan = await steps.run('Open plan', () => quotes.openPlan(productCode, data.get('PlanOption')));
    const riders = data.addons().map(String).join(', ');
    result.Riders = riders;
    await allure.parameter('Riders', riders === '' ? 'none' : riders);
    const added = await steps.run('Add-ons with premium', async () => {
      const premiums = await plan.selectAddons(data.addons());
      await quotes.closeSupportPopup();
      return premiums;
    });
    if (added.length > 0) {
      await collect(problems, () => steps.run('Check rider and final premium', () => this.report('Rider_Checks', verifyRiderPremiums(added))));
    }
    const quote = await steps.run('Check quote', () => this.readAndCheck(plan));

    const dialog = new BiDialog(page, settings.number('biTimeout', 120));
    await collect(problems, async () => {
      try {
        await steps.runOnScreen('BI loads on screen', () => this.openBi(dialog, plan));
      } catch (e) {
        await collect(problems, () => this.checkTimeline(dialog)); // the timeline is there even when the BI is not
        throw e;
      }
      const pdf = await steps.runOnScreen('Download BI', () => dialog.download(this.folder));
      result.BI_File = pdf;
      await collect(problems, () => this.checkTimeline(dialog));
      if (features.has(Feature.SHARE_BI)) {
        await collect(problems, () => steps.runOnScreen('Share - BI popup', async () => {
          await share.whatsApp('BI popup', () => dialog.shareButton().click());
          await quotes.closeSupportPopup();
          share.failIfBroken();
        }));
      }
      await steps.runOnScreen('Verify BI', () => this.verifyBi(pdf, quote));
    });
    const details = new DetailsPage(page);
    await collect(problems, () => this.photographDetails(dialog, plan, quote, details));
    // Each functionality on its own, after the journey's own checks, so it never changes what those show.
    if (features.has(Feature.PDP_DOWNLOAD)) {
      await collect(problems, () => this.downloadsOnDetails(share, details));
    }
    if (features.has(Feature.SHARE_PDP)) {
      // With ShareResult the same Share Plan page comes again from the quotes card: its pictures are kept there only.
      const picturesLater = features.has(Feature.SHARE_RESULT);
      await collect(problems, () => this.sharePlanPage(share, 'View Details Share Plan', () => details.sharePlanButton().click(), !picturesLater));
    }
    if (features.has(Feature.ACTIVITY_POINTS)) {
      await collect(problems, () => this.activityPoints(productCode));
    }
    if (features.has(Feature.COMPARE)) {
      await collect(problems, () => this.compare(share, quotes, productCode, quote));
    }
    if (features.has(Feature.SHARE_RESULT)) {
      await collect(problems, () => this.shareFromQuotes(share, productCode));
    }
    if (features.has(Feature.LEAD)) { // last: the lead then shows what the case left it with
      await collect(problems, () => this.checkLead(quote));
    }
    if (share.lines().length > 0) {
      result.Share_Checks = share.lines().join('\n');
      await allure.attachment('Share checks', share.lines().join('\n'), 'text/plain');
    }
    if (problems.length > 0) {
      throw joined(problems);
    }
  }

  /**
   * The plan's product code from Top Selling Plans. A site that does not list the plan (a test server's list can be
   * empty) gets the normal journey instead, and the code comes from the Products sheet: an INFO line and the Note say so.
   */
  private async findPlan(plans: TopPlansPage): Promise<string> {
    const { data, settings } = this;
    const planName = data.required('PlanName');
    const listed = await plans.openTopPlans(settings.lifeHomeUrl(), data.insurer(), planName);
    if (plans.notListed === '') {
      return listed;
    }
    const code = productCodeInSheet(settings.get('input', 'data/life_testcases.xlsx'), data.insurer(), planName);
    if (code === '') {
      throw new Error(`${plans.notListed}; the Products sheet has no code for '${planName}' (${data.insurer()}) either`);
    }
    const note = `${plans.notListed}: went by the normal journey, plan ${code} from the Products sheet`;
    this.steps.log(`INFO  ${note}`);
    await this.steps.line(`INFO  ${note}`, STATUS.INFO);
    this.addNote(note);
    return code;
  }

  /** The chosen option first, then every other option of the plan (e.g. ROP), one step and picture each. */
  private async photographDetails(dialog: BiDialog, plan: PlanCard, quote: Quote, details: DetailsPage): Promise<void> {
    const box = await this.steps.run(`View Details page - ${quote.option}`, async () => {
      await dialog.close();
      await plan.viewDetails();
      const shown = await details.waitUntilLoaded(quote.plan);
      return shown;
    });
    let difference: Error | null = null;
    try {
      await this.steps.run('Check View Details', async () => {
        const checks = [...verifyDetails(box, quote), await videoCheck(details)];
        await this.report('Details_Checks', checks);
      });
    } catch (e) {
      difference = e as Error; // the other options are still wanted in the report
    }
    for (const option of await details.otherOptions()) {
      await this.steps.run(`View Details page - ${option}`, async () => {
        const other = await details.openOption(option);
        for (const [label, value] of other) {
          if (label.startsWith('Total premium')) {
            this.otherOptionPremiums.set(option, text.digits(value));
          }
        }
      });
    }
    if (difference !== null) {
      throw difference;
    }
  }

  /** View Details (still open from the pictures): each Downloads entry (Brochure) and Download BI. */
  private async downloadsOnDetails(share: ShareButtons, details: DetailsPage): Promise<void> {
    await this.steps.run('View Details - Downloads and Download BI', async () => {
      const entries = await details.openDownloadsMenu();
      for (const entry of entries) {
        await share.downloadOrOpen(`View Details Downloads - ${entry}`, () => details.clickDownloadsEntry(entry));
      }
      if ((await details.downloadBiButton().count()) > 0) {
        await details.downloadBiButton().scrollIntoViewIfNeeded();
        await share.downloadOrOpen('View Details - Download BI', () => details.downloadBiButton().click());
      }
      share.failIfBroken();
    });
  }

  /**
   * Quotes page Compare: this plan and a second one (another plan, else another option of this plan) are ticked,
   * Compare Plans opens the comparison, which must show this quote; then its Share, Download and Differences.
   */
  private async compare(share: ShareButtons, quotes: ResultsPage, productCode: string, quote: Quote): Promise<void> {
    const { steps, data } = this;
    const comparison = new ComparePage(this.page);
    const opened = await steps.run('Compare - choose plans', async () => {
      await this.openQuotes(productCode);
      const mine = await quotes.openPlan(productCode, data.get('PlanOption'));
      const mineName = await mine.name();
      const other = await quotes.otherPlan(productCode, mineName.replace(/^.* - /, ''));
      if (other === null) {
        await this.report('Compare_Checks', [new Check('Compare', 'two plans', `only ${mineName} is shown`, Result.INFO, 'quotes page')]);
        return false;
      }
      await comparison.compare(mine, other);
      return true;
    });
    if (!opened) {
      return;
    }
    await steps.run('Compare page', async () => this.report('Compare_Checks', await comparison.verify(quote, data.finalSumAssured())));
    const broken: Error[] = [];
    await collect(broken, () => steps.run('Compare page - Share and Download', async () => {
      await share.shareAnyKind('Compare page Share', () => comparison.shareButton().click());
      await share.downloadOrOpen('Compare page - Download', () => comparison.downloadButton().click());
      share.failIfBroken();
    }));
    // After Share and Download, so they share the comparison as it first comes; switched off again before Differences.
    await steps.run('Compare page - Customize Compare on', async () => this.failIfFailed(await comparison.customize(true)));
    const allFeatures: string[] = [];
    const ticked: string[] = [];
    await collect(broken, async () => {
      await steps.run('Compare page - Preview ticked features', async () => {
        allFeatures.push(...await comparison.features());
        ticked.push(...await comparison.tickSome(3)); // a few, not all
        await this.failIfFailed(await comparison.preview(ticked));
      });
      await steps.run('Compare page - Recommend', async () => this.failIfFailed(await comparison.recommend(0))); // the case's own plan
      await steps.run('Compare page - Download ticked features', async () => {
        const pdf = await share.downloadFile('Compare page ticked features', () => comparison.downloadButton().click());
        const others = allFeatures.filter((name) => !ticked.includes(name));
        const checks = verifyComparePdf(await pdfText(pdf), ticked, others, true);
        await this.report('Compare_Checks', checks);
      });
    });
    await steps.run('Compare page - Differences', async () => {
      await this.failIfFailed(await comparison.customize(false));
      await comparison.showDifferences();
    });
    if (broken.length > 0) {
      throw broken[0];
    }
  }

  /**
   * Quotes page "Activity Points" toggle: on (as the page opens) the plan's card shows its Activity Points; switched
   * off they are hidden on every card; switched on again they come back. Each state is photographed.
   */
  private async activityPoints(productCode: string): Promise<void> {
    const points = new ActivityPoints(this.page, productCode);
    const checks: Check[] = [];
    await this.steps.run('Activity Points - on', async () => {
      await this.openQuotes(productCode);
      checks.push(await points.check(true));
    });
    await this.steps.run('Activity Points - off', async () => {
      await points.toggle(false);
      checks.push(await points.check(false));
    });
    await this.steps.run('Activity Points - on again', async () => {
      await points.toggle(true);
      checks.push(await points.check(true));
    });
    await this.steps.run('Check Activity Points', () => this.report('ActivityPoints_Checks', checks));
  }

  /** This order's quotes page, loaded (also after Share Plan or Compare left it). */
  private async openQuotes(productCode: string): Promise<void> {
    await this.page.goto(this.page.url().replace(/\/life-insurance\/.*/, `/life-insurance/results/${this.result.OrderId}`));
    await this.page.locator(`#listItem-${productCode}-viewDetails`).first().waitFor({ timeout: this.settings.number('quoteTimeout', 300) * 1000 });
    await wholePageLoaded(this.page);
  }

  /**
   * Pro dashboard, Leads: this order's lead (found by its order id) must show the case's name, gender, age and
   * premium; Lead Details' View Quotes must open this order's quotes again.
   */
  private async checkLead(quote: Quote): Promise<void> {
    const { steps, data } = this;
    const leads = new LeadsPage(this.page, this.settings.loginUrl().replace('/signup', '/dashboard'));
    const lead = await steps.run('Lead - Leads list', async () => {
      const found = await leads.find(this.result.OrderId);
      if (leads.failedTries().length > 0) { // the leads service sometimes answers 504: worth knowing when it is slow
        steps.log(`Leads list tries that failed: [${leads.failedTries().join(', ')}]`);
      }
      await leads.card(found);
      return found;
    });
    const checks: Check[] = [];
    checks.push(new Check('Lead', `order ${lead.orderId}`, `${lead.leadId}, ${lead.vertical}, stage ${lead.stage}, ${lead.position + 1}. on the list`,
      Result.INFO, 'Leads list'));
    const shown = await steps.run('Lead - Lead Details', async () => leads.openDetails(await leads.card(lead)));
    checks.push(contains(shown, 'Name', data.get('Name')));
    checks.push(contains(shown, 'Product', 'Life Insurance'));
    checks.push(contains(shown, 'Gender, age', `${data.get('Gender')}, ${data.age()} Age`));
    checks.push(this.leadPremium(lead.premium, quote));
    await steps.run('Lead - View Quotes', async () => {
      const opened = await leads.viewQuotes();
      await wholePageLoaded(opened);
      const same = opened.url().includes(lead.orderId);
      checks.push(new Check('View Quotes opens', `order ${lead.orderId}`, opened.url(), same ? Result.PASS : Result.FAIL, 'Lead Details'));
      if (opened !== this.page) {
        await opened.close();
      }
    });
    await steps.run('Check lead', () => this.report('Lead_Checks', checks));
  }

  /** The case's premium; another option's premium is a warning: the lead keeps the last option opened on View Details. */
  private leadPremium(shown: number, quote: Quote): Check {
    if (shown === quote.premium) {
      return new Check('Premium', String(quote.premium), String(shown), Result.PASS, 'the lead');
    }
    const option = [...this.otherOptionPremiums].find(([, premium]) => premium === shown)?.[0];
    return option !== undefined
      ? new Check('Premium', String(quote.premium), `${shown} (premium of '${option}', the last option opened on View Details)`, Result.WARN, 'the lead')
      : new Check('Premium', String(quote.premium), String(shown), Result.FAIL, 'the lead');
  }

  /** Back on the quotes page: the plan card's Share opens the Share Plan page. */
  private async shareFromQuotes(share: ShareButtons, productCode: string): Promise<void> {
    await this.sharePlanPage(share, 'Quotes card Share', async () => {
      await this.openQuotes(productCode);
      await this.page.locator(`#listItem-${productCode}-sharePlan`).first().click();
    }, true);
  }

  /** Opens the Share Plan page, then one step (and picture) per document: shown, WhatsApp, Copy Link, Download. */
  private async sharePlanPage(share: ShareButtons, where: string, open: () => Promise<void>, pictures: boolean): Promise<void> {
    const documents = await this.steps.run(`Share - ${where}`, async () => {
      const shown = await share.openSharePlan(open);
      return shown;
    });
    const broken: Error[] = [];
    for (const document of documents) {
      const check = async () => {
        await share.sharePlanDocument(where, document);
        share.failIfBroken();
      };
      await collect(broken, () => pictures
        ? this.steps.runOnScreen(`Share Plan page - ${document}`, check)
        : this.steps.runWithoutPicture(`Share Plan page - ${document}`, "The same Share Plan page is shown under 'Share - Quotes card Share'", check));
    }
    if (broken.length > 0) {
      throw new Error(broken.map((e) => e.message).join('\n'));
    }
  }

  /** "Automation Test, 36 Male, Income 15 L": the insured's age and gender. */
  private checkProfileSummary(shown: string): void {
    const person = `, ${this.data.age()} ${this.data.get('Gender')}`;
    if (!shown.toLowerCase().includes(person.toLowerCase())) {
      throw new Error(`Quotes page is for '${shown}', expected '${person.slice(2)}'`);
    }
  }

  /**
   * Reads the card, again for up to 10 s while a sheet add-on is not shown ticked: with several cases at once the
   * card can be re-drawn just after the add-on was ticked, and for a moment shows no ticked add-ons.
   */
  private async readTicked(plan: PlanCard): Promise<Quote> {
    const missing = (quote: Quote) =>
      this.data.addons().some((addon) => !quote.riders.some((r) => text.same(r.name, addon.name)));
    let quote = await plan.read();
    for (let tries = 0; tries < 10 && missing(quote); tries++) {
      await this.page.waitForTimeout(1000);
      quote = await plan.read();
    }
    return quote;
  }

  /** The card itself must follow the sheet before its BI is worth checking. */
  private async readAndCheck(plan: PlanCard): Promise<Quote> {
    const { data, result } = this;
    const quote = await this.readTicked(plan);
    result.QuotedPlan = `${quote.plan} - ${quote.option}`;
    result.Premium = String(quote.premium);
    result.PolicyTerm = String(this.policyTerm(quote));
    result.PayTerm = String(quote.payTerm);

    if (quote.investment) {
      expect('Investment', text.amount(data.required('InvestmentAmount')), quote.premium, quote.premiumRounding);
    } else {
      const benefit = quote.details.replace(/.*Death Benefit (₹ ?[0-9.,]+ ?[A-Za-z]*).*/, '$1');
      expect('Death benefit', data.finalSumAssured(), text.rupees(benefit), 0);
    }
    if (/^\d/.test(data.get('CoverUptoAge'))) {
      expect('Policy term', text.digits(data.get('CoverUptoAge')) - data.age(), quote.policyTerm, 0);
    }
    const payTerm = data.has('PayForYears') ? data.get('PayForYears') : data.get('PayTerm');
    if (payTerm !== '' && !this.notExact) {
      expect('Payment term', text.digits(payTerm), quote.payTerm, 0);
    }
    if (quote.investment && data.has('PolicyTerm') && this.policyTerm(quote) > 0 && !this.notExact) {
      await this.notePolicyTerm(text.digits(data.get('PolicyTerm')), this.policyTerm(quote));
    }
    for (const addon of data.addons()) {
      const rider = quote.riders.find((r) => text.same(r.name, addon.name));
      if (rider === undefined) {
        const ticked = quote.riders.map((r) => r.name).join(', ') || 'none';
        throw new Error(`Sheet has add-on '${addon.name}', the card does not show it ticked (ticked: ${ticked})`);
      }
      if (addon.cover !== '' && rider.cover > 0) {
        expect(`${addon.name} cover`, text.amount(addon.cover), rider.cover, rider.coverRounding);
      }
    }
    if (data.has('ExpectedPremium')) {
      expect('Premium', text.rupees(data.get('ExpectedPremium')), quote.premium, quote.investment ? quote.premiumRounding : 0);
    }
    return quote;
  }

  /**
   * The site takes the nearest policy term it offers (19 in the sheet can become 15): not a failure, but shown as an
   * INFO line and in the Note column. The checks after this one expect the card's term.
   */
  private async notePolicyTerm(sheet: number, card: number): Promise<void> {
    if (sheet === card) {
      return;
    }
    const note = `Policy term ${sheet} in the sheet, the site took ${card} (the nearest it offers)`;
    this.steps.log(`INFO  ${note}`);
    await this.steps.line(`INFO  ${note}`, STATUS.INFO);
    this.addNote(note);
  }

  private addNote(note: string): void {
    this.result.Note = [this.result.Note, note].filter(Boolean).join('; ');
  }

  /** From the card's policy term, or its "Death Cover till age 51"; 0 when it shows neither. */
  private policyTerm(quote: Quote): number {
    const tillAge = /Death Cover till age (\d+)/.exec(quote.details);
    return quote.policyTerm > 0 ? quote.policyTerm : tillAge ? Number(tillAge[1]) - this.data.age() : 0;
  }

  private async openBi(dialog: BiDialog, plan: PlanCard): Promise<void> {
    try {
      await dialog.open(plan.biButton(), this.settings.number('biTries', 3));
      this.result.BI_OnScreen = 'Yes';
      if (dialog.failedTries().length > 0) { // loaded on a later try: say so (a failure already lists the tries)
        this.steps.log(`BI loaded after tries that failed: [${dialog.failedTries().join(', ')}]`);
      }
    } catch (e) {
      this.result.BI_OnScreen = 'No';
      throw e;
    } finally {
      this.result.BI_FailedTries = dialog.failedTries().join('\n');
    }
  }

  /** Benefit Timeline of the BI popup: investment and savings plans must show it with values (see bi/timeline.ts). */
  private async checkTimeline(dialog: BiDialog): Promise<void> {
    await this.steps.runOnScreen('Benefit Timeline', async () => {
      const timeline = await dialog.timeline(this.folder);
      this.result.Timeline_File = timeline.file;
      await this.report('Timeline_Checks', verifyTimeline(timeline, this.data.isTerm()));
    });
  }

  private async verifyBi(pdf: string, quote: Quote): Promise<void> {
    const { data } = this;
    // The sheet decides; the card only where the sheet leaves a value to the site.
    const payTerm = data.has('PayForYears') ? this.years('PayForYears') : !data.isTerm() && data.has('PayTerm') ? this.years('PayTerm') : quote.payTerm;
    const policyTerm = /^\d/.test(data.get('CoverUptoAge')) ? this.years('CoverUptoAge') - data.age()
      : !data.isTerm() && data.has('PolicyTerm') && this.policyTerm(quote) === 0 ? this.years('PolicyTerm') : this.policyTerm(quote);
    const names = this.names();
    const expected: Expected = {
      names,
      age: data.age(),
      proposerAge: names.length > 1 ? data.ageOf('Proposer_DOB') : 0,
      gender: data.get('Gender'),
      tobacco: quote.investment ? null : data.is('Tobacco', 'Yes'),
      plan: quote.plan,
      option: quote.option,
      sumAssured: quote.investment && !data.has('SumAssured') ? 0 : data.finalSumAssured(),
      policyTerm,
      payTerm,
      frequency: data.has('PaymentFrequency') ? data.get('PaymentFrequency') : 'Yearly',
      premium: quote.investment ? text.amount(data.get('InvestmentAmount')) : quote.premium,
      ridersOnTop: quote.investment ? quote.riders.reduce((sum, r) => sum + r.premium, 0) : 0,
      riders: quote.riders,
    };
    await this.report('BI_Checks', new BiVerifier(await pdfText(pdf)).verify(expected));
  }

  /** Reports one Compare check; a failed one fails its step. */
  private async failIfFailed(check: Check): Promise<void> {
    await this.report('Compare_Checks', [check]);
  }

  /** Every check becomes a line in the report step and in results.xlsx; a FAIL among them fails the step. */
  /** What failed, one line per failed step with the page it was on (results.xlsx: Comment). */
  failures(): string {
    return this.steps.failures.map((f) => `${f.reason}\n   page: ${f.url}`).join('\n');
  }

  /** The page of the first failure, for a case that failed before it reached its quotes page. */
  firstFailedPage(): string {
    return this.steps.failures[0]?.url ?? '';
  }

  private async report(column: string, checks: Check[]): Promise<void> {
    const report = lines(checks);
    this.steps.log(`${column}\n${report}`);
    // a column can get checks from several steps
    this.result[column] = this.result[column] ? `${this.result[column]}\n${report}` : report;
    for (const check of checks) {
      await this.steps.line(check.toString(), STATUS[check.result]);
    }
    const failed = checks.filter((c) => c.result === Result.FAIL);
    if (failed.length > 0) {
      const what = column.replace('_Checks', '').replace('Rider', 'Rider premium').replace('Details', 'View Details').replace('Timeline', 'Benefit Timeline');
      throw new Error(`${what} does not match:\n${lines(failed)}`);
    }
  }

  private years(column: string): number {
    return text.digits(this.data.get(column));
  }

  /** People the BI must name: the insured, and the proposer when that is someone else. */
  private names(): string[] {
    const { data } = this;
    return !data.isTerm() && data.has('Proposer_Name') && data.is('ProposerIsInsured', 'No')
      ? [data.get('Name'), data.get('Proposer_Name')] : [data.get('Name')];
  }
}

/** The plan's video on View Details must load and show its picture; a page without a video is only noted. */
async function videoCheck(details: DetailsPage): Promise<Check> {
  try {
    const found = await details.video();
    return found === null ? new Check('Video', '', 'this page has no video', Result.INFO, 'View Details')
      : new Check('Video', 'YouTube video shown', found, Result.PASS, 'View Details');
  } catch (e) {
    return new Check('Video', 'YouTube video shown', ((e as Error).message ?? '').split('\n')[0], Result.FAIL, 'View Details');
  }
}

function contains(shown: string, field: string, expected: string): Check {
  const found = text.key(shown).includes(text.key(expected));
  return new Check(field, expected, found ? expected : 'not shown', found ? Result.PASS : Result.FAIL, 'Lead Details');
}

function expect(what: string, expected: number, actual: number, tolerance: number): void {
  if (Math.abs(expected - actual) > tolerance) {
    throw new Error(`${what}: sheet has ${expected}, the card shows ${actual}`);
  }
}

/** A short path for the report: relative to the project. */
export function relative(file: string): string {
  return path.relative(process.cwd(), file);
}
