import type { Locator, Page } from '@playwright/test';
import { notOffered } from '../core/choice';
import * as text from '../core/text';
import { appears, waitUntil } from '../core/waits';
import type { Insurer } from '../data/insurer';
import { optionOf, PlanCard, SUBTITLE } from './plan-card';

/** Start of the reason when the site gives no quote for the sheet's values: the case fails. */
export const NO_QUOTE = 'No quote';

const CARD = "//div[contains(@class,'ResultCard-module__card--')]";
const TOP_CARD = CARD + "[not(ancestor::div[contains(@class,'ResultCard-module__card--')])]";
/** "Selling Life Insurance is Easy!" on View Details: comes by itself after a while, over the whole page. */
const PAYMENT_POPUP_CLOSE = ".ant-modal-content:has([class*='paymentFirst-module__knowMoreTitle']) .ant-modal-close";
const SUPPORT_NO = "[class*='testLeadModal'] button:has-text('No')";
/** From its start: while quotes load the heading has no number yet, and the filters beside it have some ("29 till 2055"). */
const PLANS_FOUND = 'text=/^\\s*\\d+ .*Plans? Found/';
const SHOW_MORE = /^Show \d+ more options?$/;

function firstLine(value: string): string {
  return value.trim().split('\n')[0] ?? '';
}

/** A card of the quotes page: its product code, the plan's name and the insurer's code (from its logo). */
export interface ShownPlan {
  code: string;
  title: string;
  insurer: string;
}

/** The code of this insurer's plan among the cards, '' when it is not there: by the sheet's ProductCode if it has one, then by PlanName. */
export function findShownPlan(shown: ShownPlan[], insurer: Insurer, planName: string, sheetCode = ''): string {
  const names = [insurer.name, ...insurer.names];
  // "Sanchay Plus", "HDFC Life Sanchay Plus" or the code, whichever of them the card shows.
  const isPlan = (plan: ShownPlan) => text.same(plan.code, planName) || text.same(plan.title, planName)
    || names.some((n) => text.same(`${n} ${plan.title}`, planName) || text.same(plan.title, `${n} ${planName}`));
  const plans = shown.filter((plan) => plan.insurer === insurer.name);
  return (plans.find((plan) => sheetCode !== '' && text.same(plan.code, sheetCode)) ?? plans.find(isPlan))?.code ?? '';
}

/** The quotes page's tabs to look in for the plan, in order: only Guaranteed when the sheet's Category is guaranteed. */
export function tabsFor(category: string): string[] {
  return /guaranteed/i.test(category) ? ['Guaranteed'] : ['Pension', 'Guaranteed', 'Participating', 'ULIP'];
}

/** The quotes page of an order. */
export class ResultsPage {
  private readonly quoteTimeoutMs: number;

  private constructor(private readonly page: Page, quoteTimeoutSeconds: number) {
    this.quoteTimeoutMs = quoteTimeoutSeconds * 1000;
  }

  static async open(page: Page, quoteTimeoutSeconds: number): Promise<ResultsPage> {
    // "Do you need support with this lead?" comes back every few seconds and covers the page: always answer No.
    // The click is sent straight to the button, because the BI popup may lie over it.
    await page.addLocatorHandler(page.locator(SUPPORT_NO), (button) => button.dispatchEvent('click'), { noWaitAfter: true });
    await page.addLocatorHandler(page.locator(PAYMENT_POPUP_CLOSE), (close) => close.dispatchEvent('click'));
    return new ResultsPage(page, quoteTimeoutSeconds);
  }

  /**
   * Waits for the quotes and opens the tab that has this product: under Pension, for example, Sanchay Plus is not in
   * the first tab but under Guaranteed. Returns the tab's name, or "" when the first one was right, and the product code.
   * productCode '' (the plan is not in Top Selling Plans): the plan is found by its insurer and the sheet's code or name.
   */
  async waitForQuotes(productCode: string, insurer: Insurer, planName: string, sheetCode: string, category: string): Promise<{ tab: string; productCode: string }> {
    const find = async () => (productCode === '' ? findShownPlan(await this.plansShown(), insurer, planName, sheetCode)
      : (await this.hasProduct(productCode)) ? productCode : '');
    await this.page.locator(PLANS_FOUND).waitFor({ timeout: this.quoteTimeoutMs });
    let code = (await this.settles()) ? await find() : '';
    if (code !== '') {
      return { tab: '', productCode: code };
    }
    const tabs = tabsFor(category);
    for (const tab of tabs) {
      const button = this.page.locator(`[role=button][title='${tab}']`);
      if ((await button.count()) > 0) {
        await button.click();
        code = (await this.settles()) ? await find() : '';
        if (code !== '') {
          return { tab, productCode: code };
        }
      }
    }
    const shown = await this.planNames();
    throw new Error(`${NO_QUOTE}: the plan (${productCode || `${insurer.names[0]} ${planName}${sheetCode === '' ? '' : ` ${sheetCode}`}`}) is not quoted in ${tabs.length === 1 ? `the ${tabs[0]} tab` : 'any tab'} for the sheet's values (${await this.plansFound()}). `
      + `The last tab shows: ${shown.length === 0 ? 'no plans' : shown.join(', ')}`);
  }

  private async hasProduct(productCode: string): Promise<boolean> {
    return (await this.page.locator(`[id='listItem-${productCode}-viewDetails']`).count()) > 0;
  }

  /** "Automation Test, 36 Male, Income 15 L" at the top right. */
  async profileSummary(): Promise<string> {
    return text.squash(await this.page.getByText(/, \d+ (Male|Female)/).first().innerText());
  }

  /** Set when the site has no plan for the exact terms and shows the nearest ones instead; else empty. */
  async notExactMatch(): Promise<string> {
    return (await this.page.getByText('Exact matches not found').count()) > 0
      ? 'Site: exact matches not found, showing a plan with another payment or policy term' : '';
  }

  async showsOnly(productCode: string): Promise<boolean> {
    return (await this.plansShown()).every((plan) => plan.code === productCode);
  }

  orderId(): string {
    return this.page.url().replace(/.*\/results\/([^/?#]+).*/, '$1');
  }

  private mainCard(productCode: string): Locator {
    return this.page.locator(`${TOP_CARD}[.//button[@id=${text.xpath(`listItem-${productCode}-viewDetails`)}]]`).first();
  }

  /**
   * The card of this product code (its buttons have ids like listItem-P124-viewDetails), with the wanted option
   * opened from "N more options" if the card shows another one.
   */
  async openPlan(productCode: string, option: string): Promise<PlanCard> {
    const main = this.mainCard(productCode);
    if (!(await appears(main, 20_000))) {
      const shown = await this.planNames();
      throw new Error(`${NO_QUOTE}: the plan (${productCode}) is not among the quotes. Plans shown: ${shown.length === 0 ? 'none' : shown.join(', ')}`);
    }
    // The site can load the quotes again meanwhile (after an add-on) and sort the options anew: then look again.
    for (let attempt = 1; ; attempt++) {
      const plan = await this.findOption(main, productCode, option);
      if (typeof plan !== 'string') {
        return plan;
      }
      if (attempt === 3) {
        throw new Error(`${NO_QUOTE}: ${plan} (plan ${productCode})`);
      }
      await this.waitUntilSettled();
    }
  }

  /** The card of this option of the plan, or why there is none at the moment. */
  private async findOption(main: Locator, productCode: string, option: string): Promise<PlanCard | string> {
    if (option === '' || text.same(await optionOf(main), option)) {
      return PlanCard.of(this.page, main, this, productCode);
    }
    const opened = main.locator(`xpath=.${CARD}[${SUBTITLE}[${text.xpathSame('.', option)}]]`).first();
    if ((await opened.count()) === 0) { // not opened yet: its closed row has a "Show"
      const rows = main.locator("[id*='-options-item-']");
      const row = main.locator(`//div[contains(@id,'-options-item-')][.//span[${text.xpathSame('.', option)}]]`);
      const showMore = main.getByText(SHOW_MORE);
      if ((await row.count()) === 0 && (await showMore.count()) > 0) {
        await showMore.click();
      }
      if (!(await appears(row.first(), 5_000))) {
        const offered = [...await main.locator("[class*='ResultCard-module__subtitle']").allInnerTexts(),
          ...(await rows.allInnerTexts()).map(firstLine)];
        return offered.length === 0 ? `Sheet has PlanOption '${option}', but this plan has no options` : notOffered('PlanOption', option, offered);
      }
      await showButton(row.first()).click();
    }
    if (!(await appears(opened, 15_000))) {
      return `PlanOption '${option}' did not open`;
    }
    await this.waitUntilSettled();
    return PlanCard.of(this.page, opened, this, productCode);
  }

  /**
   * A second plan to compare with: another plan's card on the page, else another option of this product (the card
   * shown when this option was opened from a row, or the first row not yet opened). Null when there is none.
   */
  async otherPlan(productCode: string, option: string): Promise<PlanCard | null> {
    const others = this.page.locator(`${TOP_CARD}[not(.//button[@id=${text.xpath(`listItem-${productCode}-viewDetails`)}])]`);
    if ((await others.count()) > 0) {
      return PlanCard.of(this.page, others.first(), this, '');
    }
    const main = this.mainCard(productCode);
    if (option !== '' && !text.same(await optionOf(main), option)) {
      return PlanCard.of(this.page, main, this, productCode);
    }
    const rows = main.locator("[id*='-options-item-']");
    const showMore = main.getByText(SHOW_MORE);
    if ((await rows.count()) === 0 && (await showMore.count()) > 0) {
      await showMore.click();
    }
    if (!(await appears(rows.first(), 3_000))) {
      return null;
    }
    return this.openPlan(productCode, firstLine(await rows.first().innerText()));
  }

  /** For the picture of all quotes: opens "Show N more options", every option and all add-on lists. Returns what it found. */
  async openEverything(): Promise<void> {
    const showMore = this.page.getByText(SHOW_MORE);
    while ((await showMore.count()) > 0) {
      await showMore.first().click();
      await this.page.waitForTimeout(500);
    }
    // An opened option replaces its row by a card, so always take the first row that is still closed.
    const closed = this.page.locator("//div[contains(@id,'-options-item-')][following-sibling::div[1][normalize-space(.)='Show']]");
    while ((await closed.count()) > 0) {
      const before = await closed.count();
      await showButton(closed.first()).click();
      await waitUntil(async () => (await closed.count()) < before);
    }
    for (const card of await this.page.locator(CARD).all()) {
      await (await PlanCard.of(this.page, card, this, '')).showAddons();
    }
    await this.settles();
    await this.closeSupportPopup();
  }

  /** So that it does not cover a picture. */
  async closeSupportPopup(): Promise<void> {
    const no = this.page.locator(SUPPORT_NO);
    if ((await no.count()) > 0 && (await no.first().isVisible())) {
      await no.first().dispatchEvent('click');
      await no.first().waitFor({ state: 'hidden' });
    }
  }

  /** The quotes page's count, e.g. "0 Investment Plans Found", or "no plans shown". */
  async plansFound(): Promise<string> {
    const found = this.page.locator(PLANS_FOUND).first();
    return (await found.count()) === 0 ? 'no plans shown' : text.squash(await found.innerText());
  }

  /** "P124 iProtect Smart Plus" for each card. */
  private async planNames(): Promise<string[]> {
    return (await this.plansShown()).map((plan) => `${plan.code} ${plan.title}`);
  }

  private async plansShown(): Promise<ShownPlan[]> {
    const shown: ShownPlan[] = [];
    for (const button of await this.page.locator("[id^='listItem-'][id$='-viewDetails']").all()) {
      const code = ((await button.getAttribute('id')) ?? '').replace(/listItem-(.*)-viewDetails/, '$1');
      const card = button.locator("xpath=ancestor::div[contains(@class,'ResultCard-module__card--')][1]");
      const title = text.squash(await card.locator("[class*='ResultCard-module__title']").first().innerText());
      const logo = (await card.locator("img[class*='ResultCard-module__image']").first().getAttribute('src')) ?? '';
      shown.push({ code, title, insurer: /\/LIFE\/([^/]+)\//.exec(logo)?.[1] ?? '' }); // .../providers/LIFE/HDFCLI/HDFCLI.png
    }
    return shown;
  }

  async waitUntilSettled(): Promise<void> {
    if (!(await this.settles())) {
      throw new Error(`${NO_QUOTE}: the quotes page shows ${await this.plansFound()}`);
    }
  }

  /** Quotes arrive one by one and reload after each change: waits until the cards stop changing; false = no plans. */
  private async settles(): Promise<boolean> {
    const deadline = Date.now() + this.quoteTimeoutMs;
    let last = '';
    let same = 0;
    let noPlans = 0;
    while (Date.now() < deadline) {
      await this.page.waitForTimeout(500);
      const now = (await this.page.locator("[class*='ResultCard-module__card--']").allInnerTexts()).join('|')
        .replace(/^[|\s]+$/, ''); // cards without any text are the grey placeholders of quotes still loading
      same = now !== '' && now === last ? same + 1 : 0;
      last = now;
      if (same >= 7) { // 3.5 seconds without a change
        return true;
      }
      // Also shown for a moment while quotes are still coming, so only believe it when it stays.
      noPlans = (await this.page.getByText('There are no plans to match').count()) > 0 ? noPlans + 1 : 0;
      if (noPlans >= 12) { // 6 seconds
        return false;
      }
    }
    throw new Error(last === '' ? 'No quotes are shown' : `Quotes kept changing for ${this.quoteTimeoutMs / 1000}s`);
  }
}

/** "Show v" is the block right after an option's row; it opens a full card (same title, option as subtitle). */
function showButton(optionRow: Locator): Locator {
  return optionRow.locator('xpath=following-sibling::div[1]');
}
