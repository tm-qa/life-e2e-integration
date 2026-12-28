import type { Locator, Page } from '@playwright/test';
import { choose, notOffered, pickChoice } from '../core/choice';
import * as text from '../core/text';
import type { TestCase } from '../data/testcase';
import { NO_QUOTE, type ResultsPage } from './results';

/**
 * "Customize your policy" on the left of the quotes page. A filled column whose filter this plan's page does not show is
 * skipped (the same sheet row may serve other plans that have it), and noted; a value the filter does not offer fails.
 */
export class QuoteFilters {
  private readonly skipped: string[] = [];

  constructor(private readonly page: Page, private readonly results: ResultsPage) {}

  /** Applies only the columns filled in the sheet, then shows just the insurer under test. Returns what was skipped. */
  async apply(data: TestCase, productCode: string): Promise<string[]> {
    const sumAssured = data.has('Result_SumAssured') ? String(text.cover(data.get('Result_SumAssured'))) : '';
    await this.type('Result_SumAssured', 'Sum Assured', sumAssured);
    await this.coverUpto(data.get('CoverUptoAge'));
    await this.type('PayForYears', 'Pay For (Years)', data.get('PayForYears'));
    if (data.isTerm()) { // for the other categories it is part of the profile
      await this.pick('PaymentFrequency', 'Payment Frequency', data.get('PaymentFrequency'));
    }
    await this.pick('PayoutMode', 'Payout Mode', data.get('PayoutMode'));
    await this.pick('IncomeTerm', 'Income Term', data.get('IncomeTerm'));
    await this.pick('IncomeFrequency', 'Income Frequency', data.get('IncomeFrequency'));
    await this.pick('AssumedReturns', 'Assumed Returns Percentage', data.get('AssumedReturns'));
    await this.pick('ReturnOfPremium', 'Return of Premium', data.get('ReturnOfPremium'));
    if (!(await this.results.showsOnly(productCode))) {
      await this.pick('Insurer', 'Insurers', data.insurer().name);
    }
    return [...this.skipped];
  }

  private async coverUpto(age: string): Promise<void> {
    if (!/whole/i.test(age)) { // "Whole Life", "whole life cover"
      await this.type('CoverUptoAge', 'Cover Upto Age', age);
      return;
    }
    const facet = await this.facet('CoverUptoAge', 'Cover Upto Age', age);
    if (facet === undefined) {
      return;
    }
    await facet.locator('input').click();
    await facet.locator("//button[normalize-space(.)='Whole Life Cover']").click();
    await this.results.waitUntilSettled();
  }

  /** The filter, or undefined (noted as skipped) when this plan's quotes page does not show it. */
  private async facet(column: string, label: string, value: string): Promise<Locator | undefined> {
    const facet = this.page.locator(`//div[contains(@class,'ResultFilter-module__facet--')][p[normalize-space(.)=${text.xpath(label)}]]`);
    if ((await facet.count()) === 0) {
      const offered = (await this.page.locator("[class*='ResultFilter-module__facet-label']").allInnerTexts()).map(text.squash);
      this.skipped.push(`${column} '${value}' not used: this plan's quotes page has no '${label}' (it has: ${offered.join(', ')})`);
      return undefined;
    }
    return facet;
  }

  private async type(column: string, label: string, fromSheet: string): Promise<void> {
    if (fromSheet === '') {
      return;
    }
    const facet = await this.facet(column, label, fromSheet);
    if (facet === undefined) {
      return;
    }
    const value = text.digits(fromSheet); // "10 years" is typed as 10
    const input = facet.locator('input');
    if (text.digits(await input.inputValue()) === value) {
      return;
    }
    await input.fill(String(value));
    await input.press('Enter');
    await input.blur();
    await this.results.waitUntilSettled();
    if (text.digits(await input.inputValue()) !== value) {
      throw new Error(`${label} shows '${await input.inputValue()}' after entering ${value} (not allowed for this profile?)`);
    }
  }

  private async pick(column: string, label: string, value: string): Promise<void> {
    if (value === '') {
      return;
    }
    const facet = await this.facet(column, label, value);
    if (facet === undefined) {
      return;
    }
    const header = facet.locator('[role=button]').first();
    if (text.same(await header.innerText(), value)) {
      return;
    }
    await header.click();
    await facet.locator('label').first().waitFor();
    // Written any way in the sheet: choose() finds the option among those the list shows. An option is a row with a radio
    // label; its name is the row's first own text that is not only a number: next to the label, or inside it (Return of
    // Premium), and without the count some rows show ("Lumpsum 1"). Read from the DOM: there even while the list opens.
    const rows = facet.locator('//label/parent::div');
    const names = (await rows.evaluateAll((all) => all.map((row) => {
      for (const element of [row, ...row.querySelectorAll('*')]) {
        const own = [...element.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? '').join(' ').trim();
        if (own !== '' && !/^[0-9]+$/.test(own)) {
          return own;
        }
      }
      return '';
    }))).map(text.squash);
    // The sheet's value not offered for this profile (e.g. Lumpsum at 62) is a negative case: no quote for it.
    // Nothing else is chosen in its place: the filter keeps the site's default.
    const offered = names.filter((n) => n !== '');
    const choice = pickChoice(offered, value);
    if (choice === undefined) {
      throw new Error(`${NO_QUOTE}: ${notOffered(label, value, offered)} (the quotes page shows ${await this.results.plansFound()})`);
    }
    const row = rows.nth(names.indexOf(choice)).locator('label');
    await row.click();
    await this.results.waitUntilSettled();
    // Radio lists fold after a choice and show it in the header; the insurer checkboxes may stay open.
    const open = (await row.count()) > 0;
    const chosen = open ? await row.locator('input').isChecked() : text.same(await header.innerText(), choice);
    if (!chosen) {
      throw new Error(`${label} did not change to '${choice}', it shows '${text.squash(await header.innerText())}'`);
    }
    if (open) {
      await header.click();
    }
  }
}
