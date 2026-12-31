import type { Locator, Page } from '@playwright/test';
import { Added } from '../bi/riders';
import { notOffered } from '../core/choice';
import * as text from '../core/text';
import { appears, isTimeout, PAGE_CONTENT_MS, waitUntil } from '../core/waits';
import { quoteName, type Quote, type Rider } from '../data/quote';
import type { Addon } from '../data/testcase';
import type { ResultsPage } from './results';
import { log } from '../core/log';

export const TITLE = "./div[1]//p[contains(@class,'ResultCard-module__title')]";
export const SUBTITLE = "./div[1]//p[contains(@class,'ResultCard-module__subtitle')]";
const TERMS = /(\d+) yrs ?\/ ?(\d+) yrs/;
const INSTALMENT = /₹ ?([0-9.,]+) ?(Cr|L|K|) ?(Yearly|Half|Quarterly|Monthly|Single|One)/;

/** The option a card shows under the plan's name; '' for a plan without options (POS Goal Suraksha). */
export async function optionOf(card: Locator): Promise<string> {
  await card.locator('xpath=' + TITLE).first().waitFor(); // the name and the option come together
  const subtitle = card.locator('xpath=' + SUBTITLE);
  return (await subtitle.count()) === 0 ? '' : text.squash(await subtitle.first().innerText());
}

/** One plan on the quotes page: its add-ons, premium and terms, and its Benefit Illustration button. */
export class PlanCard {
  private readonly premiumRise = new Map<string, number>();
  private readonly added: Added[] = [];
  private card!: Locator;
  private own = '';

  private constructor(
    private readonly page: Page,
    private readonly results: ResultsPage,
    private readonly productCode: string,
    readonly option: string,
  ) {}

  static async of(page: Page, card: Locator, results: ResultsPage, productCode: string): Promise<PlanCard> {
    const option = await optionOf(card);
    const plan = new PlanCard(page, results, productCode, option);
    await plan.use(card);
    return plan;
  }

  /** Options open as cards inside a card. own keeps to the parts of this card, not of those inside it. */
  private async use(card: Locator): Promise<void> {
    this.card = card;
    const depth = await card.locator("xpath=ancestor-or-self::div[contains(@class,'ResultCard-module__card--')]").count();
    this.own = `[count(ancestor::div[contains(@class,'ResultCard-module__card--')])=${depth}]`;
  }

  /** Ticks the add-ons; after each it waits for the rider premium and then the final premium. Returns both, to be checked. */
  async selectAddons(addons: Addon[]): Promise<Added[]> {
    if (addons.length === 0) {
      return this.added;
    }
    if (!(await this.showAddons())) {
      throw new Error(`This plan offers no add-ons, but these are asked for: [${addons.join(', ')}]`);
    }
    for (const addon of addons) {
      const last = addon === addons[addons.length - 1];
      for (let attempt = 1; !(await this.tick(addon, last)); attempt++) { // the support popup can swallow a click
        if (attempt === 3) {
          throw new Error(`Add-on '${addon.name}' did not stay ticked, premium ₹${await this.premium()}`);
        }
      }
    }
    return this.added;
  }

  private async row(addon: Addon): Promise<Locator> {
    const row = this.card.locator(`//div[contains(@class,'Addons-module__item')][.//p[${text.xpathSame('.', addon.name)}]]${this.own}`);
    if (!(await appears(row, 5_000))) {
      throw new Error(`No add-on '${addon.name}'. Add-ons: `
        + `[${(await this.card.locator(`//p[contains(@class,'Addons-module__name')]${this.own}`).allInnerTexts()).join(', ')}]`);
    }
    return row;
  }

  /** False when the click had no effect. */
  private async tick(addon: Addon, last: boolean): Promise<boolean> {
    await this.results.closeSupportPopup();
    const row = await this.row(addon);
    if (await row.locator('input[type=checkbox]').isChecked()) {
      return true;
    }
    const investment = await this.isInvestment();
    const before = investment ? 0 : await this.premium();
    const started = Date.now();
    await row.locator('.ant-checkbox-wrapper').click();
    await this.fillAddonPopup(row, addon);
    slow(addon, 'tick and popup', started);
    // Tata: some add-ons only work together with another one; the site then ticks both once the next is chosen.
    const notAlone = row.getByText("can't be selected alone");
    try {
      await waitUntil(async () => {
        await this.results.closeSupportPopup();
        return (await this.isFoldedAway()) || (await notAlone.count()) > 0
          || (investment ? await row.locator('input[type=checkbox]').isChecked() : (await this.premium()) !== before);
      }, 15_000);
    } catch (e) {
      if (!isTimeout(e)) {
        throw e;
      }
      slow(addon, 'premium did not change', started);
      return false;
    }
    slow(addon, 'premium changed', started);
    if (!(await this.isFoldedAway()) && (await notAlone.count()) > 0) {
      if (last) {
        throw new Error(`Add-on '${addon.name}': ${text.squash(await notAlone.innerText())}`);
      }
      return true;
    }
    await this.results.waitUntilSettled();
    if (await this.isFoldedAway()) { // Tata sorts the options again after each add-on
      await this.use((await this.results.openPlan(this.productCode, this.option)).card);
      await this.showAddons();
    }
    slow(addon, 'quotes settled', started);
    const ticked = await this.row(addon);
    const riderPremium = await this.waitForRiderPremium(ticked);
    if (!investment && riderPremium > 0) {
      await this.waitForFinalPremium(before + riderPremium);
    }
    slow(addon, 'rider and final premium', started);
    if (!(await ticked.locator('input[type=checkbox]').isChecked())) {
      return false;
    }
    if (!investment) { // investment cards round to lakhs, so a small add-on does not show in the amount
      const now = await this.premium();
      if (now <= before) {
        throw new Error(`Premium went from ₹${before} to ₹${now} after adding '${addon.name}'`);
      }
      this.premiumRise.set(text.key(addon.name), now - before);
    }
    this.added.push(new Added(addon.name, riderPremium, before, investment ? 0 : await this.premium()));
    return true;
  }

  private async isFoldedAway(): Promise<boolean> {
    return (await this.card.locator('xpath=' + TITLE).count()) === 0 || (await optionOf(this.card)) !== this.option;
  }

  /** Opens "View N available addons"; false when the plan has none. */
  async showAddons(): Promise<boolean> {
    const items = this.card.locator(`//div[contains(@class,'Addons-module__item')]${this.own}`);
    const toggle = this.card.locator(`//*[contains(normalize-space(.),'available addon')][not(*[contains(normalize-space(.),'available addon')])]${this.own}`);
    if ((await items.count()) === 0) {
      if ((await toggle.count()) === 0) {
        return false;
      }
      await toggle.first().click();
      await items.first().waitFor();
    }
    return true;
  }

  /** First the rider's own premium comes; 0 when the site shows none in its row (ICICI Health Protect). */
  private async waitForRiderPremium(item: Locator): Promise<number> {
    const price = item.locator("//p[contains(@class,'Addons-module__price')][contains(.,'₹')]");
    return (await appears(price, 8_000)) ? text.rupees(await price.innerText()) : 0;
  }

  /** Then the final premium follows. Not an error here if it differs: the checks compare every amount later. */
  private async waitForFinalPremium(expected: number): Promise<void> {
    try {
      await waitUntil(async () => Math.abs((await this.premium()) - expected) <= 1, 10_000);
    } catch {
      // Rider_Checks reports the difference
    }
  }

  /** This card's "Compare" tick box. */
  compareBox(): Locator {
    return this.card.locator(`//span[normalize-space(.)='Compare']${this.own}/preceding-sibling::label//input`).first();
  }

  /** "iProtect Smart Plus - Life". */
  async name(): Promise<string> {
    return quoteName({ plan: text.squash(await this.card.locator('xpath=' + TITLE).first().innerText()), option: this.option });
  }

  /** Leaves the quotes page: use it as the last step. */
  async viewDetails(): Promise<void> {
    await this.card.locator(`//button[normalize-space(.)='View Details']${this.own}`).first().click();
  }

  /** Most add-ons ask for a package and cover amount in a popup; some are applied straight away, whatever the sheet gives. */
  private async fillAddonPopup(item: Locator, addon: Addon): Promise<void> {
    const popup = this.page.locator(".ant-modal-content:has(button:has-text('Get Add-On'))").locator('visible=true').first();
    const get = popup.locator("button:has-text('Get Add-On')");
    const wantsPopup = addon.option !== '' || addon.cover !== '';
    // The popup opens on the tick; on a busy site it can take several seconds. An add-on without a popup is ticked straight away.
    if (!wantsPopup) {
      const ticked = item.locator('input[type=checkbox]:checked');
      await waitUntil(async () => (await get.count()) > 0 || (await ticked.count()) > 0 || (await item.count()) === 0, 10_000)
        .catch((e) => {
          if (!isTimeout(e)) {
            throw e;
          }
        });
    }
    if (!(await appears(get, wantsPopup ? 10_000 : 3_000))) {
      if (!wantsPopup) {
        return;
      }
      const cover = item.locator('article'); // the cover amount next to the name opens the same popup
      const hasCover = (await cover.count()) > 0;
      if (hasCover) {
        await cover.click();
      }
      if (!hasCover || !(await appears(get, 5_000))) {
        // Selected straight away, without a popup: go on. tick() still checks that the add-on really is selected.
        const unused = [addon.option, addon.cover].filter((v) => v !== '').join(' : ');
        log(`INFO  Add-on '${addon.name}' has no popup on the site: '${unused}' from the sheet not used`);
        return;
      }
    }
    // What the sheet does not say (option, cover amount) keeps the site's own choice.
    for (const answer of addon.option.split(';')) {
      if (answer.trim() !== '') {
        await this.answer(popup, addon, answer.trim());
      }
    }
    if (addon.cover !== '') {
      await popup.locator('input[inputmode=numeric]').fill(String(text.amount(addon.cover)));
    }
    if (!(await get.isEnabled())) {
      throw new Error(`'Get Add-On' stays disabled for '${addon.name}'. Popup: ${text.squash(await popup.innerText())}`
        + '. Write it in the Addons cell, e.g. name : Return of Premium=No : 100000');
    }
    await get.click();
    // The button turns until the site has the add-on's premium: on a test server that can take far longer than 15 s.
    try {
      await get.waitFor({ state: 'hidden', timeout: PAGE_CONTENT_MS });
    } catch (e) {
      throw isTimeout(e) ? new Error(`'Get Add-On' of '${addon.name}' kept loading for ${PAGE_CONTENT_MS / 1000}s: the site gave no premium for it`) : e;
    }
  }

  /** "20 CI Package", or "Return of Premium=No" when the popup asks several questions; buttons, radios and lists. */
  private async answer(popup: Locator, addon: Addon, answer: string): Promise<void> {
    const value = answer.slice(answer.indexOf('=') + 1).trim();
    let question = popup;
    if (answer.includes('=')) {
      question = popup.locator(`//span[${text.xpathSame('.', answer.slice(0, answer.indexOf('=')).trim())}]/following-sibling::div[1]`);
      if ((await question.count()) === 0) {
        throw new Error(`Add-on '${addon.name}' does not ask '${answer}'. Popup: ${text.squash(await popup.innerText())}`);
      }
      if ((await question.locator('.ant-select-selector').count()) > 0) {
        await question.locator('.ant-select-selector').click();
        question = this.page.locator('.ant-select-dropdown').locator('visible=true').first();
        await question.waitFor();
      }
    }
    const choice = question.locator(`//*[self::button or self::label or contains(@class,'ant-select-item-option-content')][${text.xpathSame('.', value)}]`);
    if ((await choice.count()) === 0) {
      const offered = (await question.locator("[class*='chip'], label, .ant-select-item-option-content").allInnerTexts()).map(text.squash);
      throw new Error(notOffered(`add-on '${addon.name}' option`, answer, offered));
    }
    await choice.first().click();
  }

  async read(): Promise<Quote> {
    const header = text.squash(await this.card.locator('xpath=./div[1]').innerText());
    const details = text.squash(await this.card.locator('xpath=./div[2]').innerText());
    const terms = TERMS.exec(details);
    if (!terms) {
      throw new Error(`No payment term on the card: ${details}`);
    }
    // Investment plans may show the income term here instead.
    const policyTerm = details.includes('Policy Term') ? Number(terms[2]) : 0;
    const plan = text.squash(await this.card.locator('xpath=' + TITLE).innerText());
    const option = await optionOf(this.card);
    const riders = await this.riders();
    if (!(await this.isInvestment())) {
      return { plan, option, investment: false, premium: await this.premium(), premiumRounding: 1, payTerm: Number(terms[1]),
        policyTerm, details, riders };
    }
    const instalment = INSTALMENT.exec(header);
    if (!instalment) {
      throw new Error(`No yearly/monthly amount on the card: ${header}`);
    }
    return { plan, option, investment: true, premium: text.rupees(instalment[1] + instalment[2]),
      premiumRounding: text.rounding(instalment[2]), payTerm: Number(terms[1]), policyTerm, details: `${header} | ${details}`, riders };
  }

  /** The ticked add-ons, with the cover and premium their rows show. */
  private async riders(): Promise<Rider[]> {
    const riders: Rider[] = [];
    for (const item of await this.card.locator(`//div[contains(@class,'Addons-module__item')][.//input[@type='checkbox']]${this.own}`).all()) {
      if (!(await item.locator('input[type=checkbox]').isChecked())) {
        continue;
      }
      const cover = item.locator("[class*='coverAmountPreview']");
      const shown = (await cover.count()) === 0 ? '' : await cover.innerText();
      const name = text.squash(await item.locator("[class*='Addons-module__name']").innerText());
      const price = item.locator("[class*='Addons-module__price']"); // ICICI Health Protect shows none
      const premium = (await price.count()) > 0 ? text.rupees(await price.innerText()) : this.premiumRise.get(text.key(name)) ?? 0;
      riders.push({ name, cover: shown === '' ? 0 : text.rupees(shown), coverRounding: text.rounding(shown), premium });
    }
    return riders;
  }

  /** Sanchay-like cards: INVESTMENT (total and per year) and RETURNS instead of one premium. */
  private async isInvestment(): Promise<boolean> {
    return (await this.card.locator('xpath=./div[1]').getByText('INVESTMENT').count()) > 0;
  }

  biButton(): Locator {
    return this.card.locator(`//button[normalize-space(.)='Benefit Illustration']${this.own}`).first();
  }

  private async premium(): Promise<number> {
    return text.digits(await this.card.locator("xpath=./div[1]//p[contains(@class,'main-value')]").first().innerText());
  }
}

/** Logs a part of ticking an add-on that took long, so a slow run shows where the time went. */
function slow(addon: Addon, part: string, started: number): void {
  const seconds = Math.floor((Date.now() - started) / 1000);
  if (seconds >= 20) {
    log(`${addon.name}: ${part} after ${seconds}s`);
  }
}
