import type { Locator, Page } from '@playwright/test';
import { Check, Result } from '../bi/check';
import * as text from '../core/text';
import { appears, waitUntil, wholePageLoaded } from '../core/waits';
import type { Quote } from '../data/quote';
import type { PlanCard } from './plan-card';

const WHERE = 'Compare page';

/** A list as the checks print it: [a, b]. */
export function list(values: unknown[]): string {
  return `[${values.join(', ')}]`;
}

/** The quotes page's Compare, and the "Life Plans Comparison" page it opens. */
export class ComparePage {
  constructor(private readonly page: Page) {}

  /** Ticks Compare on both cards and opens the comparison. Returns the bar's text (the plans chosen). */
  async compare(mine: PlanCard, other: PlanCard): Promise<string> {
    await mine.compareBox().check();
    await other.compareBox().check();
    const button = this.page.locator('button:visible').filter({ hasText: 'Compare Plans' }).last();
    await button.waitFor();
    await waitUntil(() => button.isEnabled());
    const chosen = text.squash(await button.locator('xpath=ancestor::div[.//img][1]').innerText());
    await button.click();
    await this.page.waitForURL('**/compare-plans/**');
    await this.page.getByText('Life Plans Comparison').first().waitFor();
    await this.page.locator("[class*='PlanInfo-module__premiumDetails']").first().waitFor();
    await wholePageLoaded(this.page);
    return chosen;
  }

  /** The case's plan on the comparison: premium, Policy Term, Premium Payment Term, Life Cover and riders. */
  async verify(quote: Quote, sumAssured: number): Promise<Check[]> {
    const checks: Check[] = [];
    const body = text.squash(await this.page.locator('body').innerText());
    const plans = await this.page.locator("[class*='PlanInfo-module__premiumDetails']").count();
    checks.push(new Check('Plans compared', '2', String(plans), plans >= 2 ? Result.PASS : Result.FAIL, WHERE));
    const headers = (await this.page.locator("[class*='PlanInfo-module__premiumDetails'] span:first-child").allInnerTexts()).map(text.digits);
    if (quote.investment) {
      checks.push(...investmentAmounts(body, headers, quote));
    } else { // term plans show the premium under each plan's name
      checks.push(new Check(`Premium of ${quote.plan} - ${quote.option}`, String(quote.premium), list(headers),
        headers.includes(quote.premium) ? Result.PASS : Result.FAIL, WHERE));
    }
    checks.push(row(body, 'Premium Payment Term', `${quote.payTerm} years`));
    if (quote.policyTerm > 0) {
      checks.push(row(body, 'Policy Term', `${quote.policyTerm} years`));
    }
    if (sumAssured > 0 && sumAssured % 10_000_000 === 0) {
      checks.push(row(body, 'Life Cover/Death Benefit', `₹ ${(sumAssured / 1e7).toFixed(2)}Cr`));
    }
    for (const rider of quote.riders) {
      const at = body.indexOf('Selected Rider');
      const riders = at < 0 ? '' : body.slice(at, at + 300);
      checks.push(new Check('Selected Rider', rider.name, at < 0 ? "no 'Selected Rider' row" : riders.slice(0, 160),
        text.key(riders).includes(text.key(rider.name)) ? Result.PASS : Result.FAIL, WHERE));
    }
    return checks;
  }

  shareButton(): Locator {
    return this.page.locator("[class*='DownloadAndShareCta-module__container'] button").filter({ hasText: 'Share' }).first();
  }

  downloadButton(): Locator {
    return this.page.locator("[class*='DownloadAndShareCta-module__container'] button").filter({ hasText: 'Download' }).first();
  }

  /** "Customize Compare" switch: on, each feature row can be ticked to choose what is compared and shared. */
  private customizeSwitch(): Locator {
    return this.page.locator("[class*='CustomizeCompare-module__header'] button[role=switch]").first();
  }

  async isCustomizing(): Promise<boolean> {
    return (await this.customizeSwitch().getAttribute('aria-checked')) === 'true';
  }

  /**
   * Switches "Customize Compare" on or off and waits until the page follows. Returns what changed: the switch and the number
   * of tick boxes, which the site adds next to the features when it is on.
   */
  async customize(on: boolean): Promise<Check> {
    const boxes = this.page.locator('main input[type=checkbox], main .ant-checkbox');
    const before = await boxes.count();
    if ((await this.isCustomizing()) !== on) {
      await this.customizeSwitch().click();
    }
    const state = on ? 'on' : 'off';
    try {
      await waitUntil(async () => (await this.isCustomizing()) === on, 10_000);
    } catch {
      return new Check(`Customize Compare ${state}`, `switch ${state}`, `switch stays ${on ? 'off' : 'on'}`, Result.FAIL, WHERE);
    }
    await wholePageLoaded(this.page);
    if (on) {
      await appears(boxes.nth(before), 5_000);
    }
    const after = await boxes.count();
    const followed = on ? after > before : after <= before;
    return new Check(`Customize Compare ${state}`, on ? 'features can be ticked' : 'tick boxes gone',
      `switch ${state}, tick boxes ${before} -> ${after}`, followed ? Result.PASS : Result.WARN, WHERE);
  }

  /** Tick boxes of the feature rows (shown while Customize Compare is on). */
  private featureBoxes(): Locator {
    return this.page.locator('main .ant-checkbox-wrapper');
  }

  /** Every feature that can be ticked, in page order. */
  async features(): Promise<string[]> {
    const names: string[] = [];
    for (const box of await this.featureBoxes().all()) {
      names.push(await featureName(box));
    }
    return names;
  }

  /** Ticks a few features (not all), spread over the list: the 1st, 3rd, 5th... Returns their names. */
  async tickSome(how: number): Promise<string[]> {
    const ticked: string[] = [];
    const count = await this.featureBoxes().count();
    for (let i = 0; i < count && ticked.length < how; i += 2) {
      const box = this.featureBoxes().nth(i);
      ticked.push(await featureName(box));
      await box.click();
    }
    await waitUntil(async () => (await this.page.locator('main input[type=checkbox]:checked').count()) === ticked.length, 10_000);
    return ticked;
  }

  /** "Preview 3 Features": the page then shows only the ticked rows. */
  async preview(ticked: string[]): Promise<Check> {
    const button = this.page.getByText(/^Preview \d+ Features?$/).first();
    const label = text.squash(await button.innerText());
    await button.click();
    try {
      await waitUntil(async () => (await this.featureBoxes().count()) === ticked.length, 10_000);
    } catch {
      // reported below with what is shown
    }
    await wholePageLoaded(this.page);
    const shown = await this.features();
    const same = new Set(shown).size === new Set(ticked).size && shown.every((name) => ticked.includes(name));
    return new Check('Preview features', `only ${list(ticked)}`, `'${label}' shows ${list(shown)}`, same ? Result.PASS : Result.FAIL, WHERE);
  }

  /** "Recommend" under a plan: it becomes "Recommended" with a tick, and its column is highlighted. */
  async recommend(plan: number): Promise<Check> {
    const sections = this.page.locator("[class*='PlanInfo-module__recommendedSection']");
    if ((await sections.count()) <= plan) {
      return new Check('Recommend', 'a Recommend button', 'none on the plan', Result.FAIL, WHERE);
    }
    const section = sections.nth(plan);
    const planName = text.squash(list(await this.page.locator("[class*='PlanInfo-module__container']").nth(plan)
      .locator("[class*='PlanInfo-module__planName'], [class*='PlanInfo-module__optionName']").allInnerTexts()));
    await section.getByText('Recommend').first().click();
    try {
      await waitUntil(async () => text.squash(await section.innerText()) === 'Recommended', 10_000);
    } catch {
      return new Check('Recommend', 'Recommended', `still '${text.squash(await section.innerText())}'`, Result.FAIL, WHERE);
    }
    let others = 0;
    for (const other of await sections.all()) {
      others += text.squash(await other.innerText()) === 'Recommended' ? 1 : 0;
    }
    const highlight = await section.evaluate((e) => getComputedStyle(e).backgroundColor);
    const highlighted = highlight !== 'rgba(0, 0, 0, 0)' && highlight !== 'rgb(255, 255, 255)';
    const found = `${planName}: Recommended` + (highlighted ? `, highlighted (${highlight})` : ', not highlighted');
    return new Check('Recommend', 'the plan is Recommended and highlighted', found + (others > 1 ? `, but ${others} plans are Recommended` : ''),
      highlighted && others === 1 ? Result.PASS : Result.FAIL, WHERE);
  }

  /** "Differences": only the rows where the plans differ. */
  async showDifferences(): Promise<void> {
    await this.page.locator("span[class*='DifferenceFilter-module__filter--']").filter({ hasText: 'Differences' }).click();
    await this.page.locator("span[class*='DifferenceFilter-module__selectedFilter']").filter({ hasText: 'Differences' }).waitFor();
    await wholePageLoaded(this.page);
  }
}

/** "Premium Payment Term": the first line of the row a tick box belongs to. */
async function featureName(box: Locator): Promise<string> {
  return text.squash(await box.evaluate((e) => {
    let row: HTMLElement = e as HTMLElement;
    for (let i = 0; i < 4; i++) {
      row = row.parentElement ?? row;
    }
    return row.innerText.split('\n')[0];
  }));
}

/** The row's label is followed by its description and then one value per plan: the value must be among them. */
/**
 * Investment plans (Sanchay Plus) show the total returns under each plan's name ("₹ 50,60,000" = the card's "RETURNS
 * ₹ 50.60 L") and the premium in the "Investment Amount" row ("₹ 1.10L", rounded like the card).
 */
export function investmentAmounts(body: string, headers: number[], quote: Quote): Check[] {
  const name = `${quote.plan} - ${quote.option}`;
  const checks: Check[] = [];
  const returns = /RETURNS\s*(₹\s*[0-9.,]+\s*(?:Cr|L|K)?)/i.exec(quote.details);
  if (returns) {
    const expected = text.rupees(returns[1]);
    const near = headers.some((h) => Math.abs(h - expected) <= text.rounding(returns[1]));
    checks.push(new Check(`Returns of ${name}`, `${expected} (card: ${text.squash(returns[1])})`, list(headers), near ? Result.PASS : Result.FAIL, WHERE));
  }
  const at = body.indexOf('Investment Amount');
  const amounts = at < 0 ? [] : [...body.slice(at, at + 200).matchAll(/₹\s*[0-9.,]+\s*(?:Cr|L|K)?/gi)].map((m) => m[0]);
  const same = amounts.some((a) => Math.abs(text.rupees(a) - quote.premium) <= Math.max(text.rounding(a), quote.premiumRounding));
  checks.push(new Check(`Investment Amount of ${name}`, String(quote.premium), at < 0 ? "no 'Investment Amount' row" : `[${amounts.join(', ')}]`,
    same ? Result.PASS : Result.FAIL, WHERE));
  return checks;
}

function row(body: string, label: string, expected: string): Check {
  const at = body.indexOf(label);
  const after = at < 0 ? '' : body.slice(at, at + 220);
  const found = text.key(after).includes(text.key(expected));
  return new Check(label, expected, at < 0 ? `no '${label}' row` : after.slice(0, 140), found ? Result.PASS : Result.FAIL, WHERE);
}

/**
 * The downloaded comparison PDF: has every ticked feature, none of the others, and "Recommended" when a plan was recommended.
 * Only the feature rows are searched: they start after the plans' premiums ("₹18,314 / Yearly"; investment plans show
 * returns without it, so there at "Basic Details"); above them the plan names
 * can hold a feature's name ("Life Plus : With Accidental Death Benefit"), and the footer's disclaimer mentions "policy terms".
 */
export function verifyComparePdf(pdfText: string, ticked: string[], notTicked: string[], recommended: boolean): Check[] {
  let body = pdfText.includes('Thank You') ? pdfText.slice(0, pdfText.indexOf('Thank You')) : pdfText;
  let rows = 0;
  for (const m of body.matchAll(/\/\s*(Yearly|Half[- ]?Yearly|Quarterly|Monthly|Single)/g)) {
    rows = m.index + m[0].length;
  }
  if (rows === 0 && body.includes('Basic Details')) { // investment plans show returns without "/ Yearly"
    rows = body.indexOf('Basic Details');
  }
  const header = body.slice(0, rows);
  body = body.slice(rows);
  const key = text.key(body);
  const checks: Check[] = [];
  const missing = ticked.filter((name) => !key.includes(text.key(name)));
  checks.push(new Check('PDF ticked features', list(ticked), missing.length === 0 ? 'all in the PDF' : `missing ${list(missing)}`,
    missing.length === 0 ? Result.PASS : Result.FAIL, 'comparison PDF'));
  const extra = notTicked.filter((name) => key.includes(text.key(name)));
  checks.push(new Check('PDF other features', `none of the ${notTicked.length} not ticked`, extra.length === 0 ? 'none in the PDF' : `also has ${list(extra)}`,
    extra.length === 0 ? Result.PASS : Result.FAIL, 'comparison PDF'));
  if (recommended) {
    const shows = text.key(header).includes('recommended');
    checks.push(new Check('PDF Recommended', 'Recommended', shows ? 'Recommended' : 'not in the PDF', shows ? Result.PASS : Result.FAIL, 'comparison PDF'));
  }
  return checks;
}
