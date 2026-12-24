import type { Locator, Page } from '@playwright/test';
import { pickChoice } from '../core/choice';
import * as text from '../core/text';
import type { TestCase } from '../data/testcase';
import type { ResultsPage } from './results';

/** "Customize your policy" on the left of the quotes page. */
export class QuoteFilters {
  constructor(private readonly page: Page, private readonly results: ResultsPage) {}

  /** Applies only the columns filled in the sheet, then shows just the insurer under test. */
  async apply(data: TestCase, productCode: string): Promise<void> {
    await this.type('Sum Assured', data.has('Result_SumAssured') ? String(text.cover(data.get('Result_SumAssured'))) : '');
    await this.coverUpto(data.get('CoverUptoAge'));
    await this.type('Pay For (Years)', data.get('PayForYears'));
    if (data.isTerm()) { // for the other categories it is part of the profile
      await this.pick('Payment Frequency', data.get('PaymentFrequency'));
    }
    await this.pick('Payout Mode', data.get('PayoutMode'));
    await this.pick('Income Term', data.get('IncomeTerm'));
    await this.pick('Income Frequency', data.get('IncomeFrequency'));
    await this.pick('Assumed Returns Percentage', data.get('AssumedReturns'));
    await this.pick('Return of Premium', data.get('ReturnOfPremium'));
    if (!(await this.results.showsOnly(productCode))) {
      await this.pick('Insurers', data.insurer().name);
    }
  }

  private async coverUpto(age: string): Promise<void> {
    if (!/whole/i.test(age)) { // "Whole Life", "whole life cover"
      await this.type('Cover Upto Age', age);
      return;
    }
    const facet = await this.facet('Cover Upto Age');
    await facet.locator('input').click();
    await facet.locator("//button[normalize-space(.)='Whole Life Cover']").click();
    await this.results.waitUntilSettled();
  }

  private async facet(label: string): Promise<Locator> {
    const facet = this.page.locator(`//div[contains(@class,'ResultFilter-module__facet--')][p[normalize-space(.)=${text.xpath(label)}]]`);
    if ((await facet.count()) === 0) {
      throw new Error(`'${label}' is not offered on this quotes page: leave its column empty. Offered: `
        + `[${(await this.page.locator("[class*='ResultFilter-module__facet-label']").allInnerTexts()).join(', ')}]`);
    }
    return facet;
  }

  private async type(label: string, fromSheet: string): Promise<void> {
    if (fromSheet === '') {
      return;
    }
    const value = text.digits(fromSheet); // "10 years" is typed as 10
    const input = (await this.facet(label)).locator('input');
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

  private async pick(label: string, value: string): Promise<void> {
    if (value === '') {
      return;
    }
    const facet = await this.facet(label);
    const header = facet.locator('[role=button]').first();
    if (text.same(await header.innerText(), value)) {
      return;
    }
    await header.click();
    await facet.locator('label').first().waitFor();
    // Written any way in the sheet: the option is the one pickChoice finds among those the list shows.
    // An option is a row with a radio label: its text is next to the label or inside it (e.g. Return of Premium), so the
    // whole row is read. textContent: it is there even while the list is still opening.
    const choices = (await facet.locator('//label/parent::div').allTextContents()).map(text.squash).filter((c) => c !== '');
    const choice = pickChoice(choices, value);
    if (choice === undefined) {
      throw new Error(`${label} has no '${value}'. Choices: [${choices.join(', ')}]`);
    }
    const row = facet.locator(`//label/parent::div[normalize-space(.)=${text.xpath(choice)}]/label`);
    if ((await row.count()) === 0) {
      throw new Error(`${label} has no '${value}'. Choices: ${text.squash(await facet.innerText())}`);
    }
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
