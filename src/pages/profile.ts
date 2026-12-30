import type { Locator, Page } from '@playwright/test';
import * as text from '../core/text';
import { appears, isTimeout, waitUntil } from '../core/waits';
import type { TestCase } from '../data/testcase';
import { choose } from '../core/choice';
import { column } from './profile-fields';
import { log } from '../core/log';

const LABEL = "//div[contains(@class,'styledLabel')]";
/** The site's full-page loader: the last step's answer took over 30 s on batman (30 Dec 2026). */
const LOADER = '#appLoader';
const LOADER_TIMEOUT_MS = 90_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

async function squashed(locator: Locator): Promise<string[]> {
  return (await locator.allInnerTexts()).map(text.squash);
}

/** Says which option a value written another way stood for, e.g. "Approx. annual Income: '700000' -> '7 lakhs'". */
function logIfOther(label: string, value: string, option: string): void {
  if (!text.same(option, value)) {
    log(`     ${label}: '${value}' -> '${option}'`);
  }
}

/** The profile steps after the category: each step's fields are filled from the sheet by their labels. */
export class ProfilePage {
  constructor(private readonly page: Page) {}

  /** Heading of the step now open, e.g. "Suitability Questions". */
  async heading(): Promise<string> {
    const heading = this.page.locator("[class*='slideHeader']").first();
    await heading.waitFor();
    return text.squash(await heading.innerText());
  }

  isFinished(): boolean {
    return this.page.url().includes('/results/');
  }

  async fillStep(data: TestCase): Promise<void> {
    const step = await this.heading();
    // Some categories hide a question instead of asking it, e.g. "proposer & insured" for a child.
    const visible = this.page.locator(LABEL).locator('visible=true');
    await visible.first().waitFor();
    // A question can appear only after an earlier answer (e.g. income after the date of birth), which moves the ones
    // below it: so the questions are read again before each one is filled.
    const done = new Set<string>();
    for (let guard = 0; guard < 50; guard++) {
      const labels = await squashed(visible);
      const i = labels.findIndex((l) => !done.has(l));
      if (i < 0) {
        break;
      }
      const label = labels[i];
      done.add(label);
      const value = data.get(column(step, label));
      const field = visible.nth(i).locator('xpath=ancestor::div[2]');
      if (value !== '') {
        try {
          await this.set(field, label, value);
        } catch (e) {
          if (isTimeout(e)) {
            throw new Error(`Could not set '${label}' to '${value}': ${(e as Error).message}`, { cause: e });
          }
          throw e;
        }
      }
    }
  }

  /** Next or Submit, until the following step (or the quotes) is open and stays open. */
  async next(): Promise<void> {
    const page = this.page;
    const from = page.url();
    const button = page.locator("//button[normalize-space(.)='Next' or normalize-space(.)='Submit']").last();
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (!(await button.isEnabled())) {
        await page.waitForTimeout(1_500); // the pincode is looked up in the background
      }
      if (!(await button.isEnabled())) {
        break;
      }
      await button.click();
      try {
        await waitUntil(() => page.url() !== from, 15_000);
        await page.waitForTimeout(700);
        if (page.url() !== from) {
          return;
        }
      } catch (e) {
        if (!isTimeout(e)) {
          throw e;
        } // still on the same step
        // Still working on the last click: it covers the button, and pressing again would send the step twice.
        const loader = page.locator(LOADER).locator('visible=true');
        await waitUntil(async () => page.url() !== from || (await loader.count()) === 0, LOADER_TIMEOUT_MS,
          `The site was still loading after '${await button.innerText().catch(() => 'Submit')}'`);
        await page.waitForTimeout(700);
        if (page.url() !== from) {
          return;
        }
      }
    }
    throw new Error(`The site does not go on after '${await this.heading()}'. Fields: `
      + `[${(await squashed(page.locator(LABEL + '/ancestor::div[2]'))).join(', ')}]. An empty field needs its column in the sheet`);
  }

  private async set(field: Locator, label: string, value: string): Promise<void> {
    const list = field.locator("div[tabindex='0'][name]");
    if ((await list.count()) > 0) {
      await this.chooseFromList(list, label, value);
    } else if ((await field.getByPlaceholder('Enter Date').count()) > 0) {
      await this.pickDate(field.getByPlaceholder('Enter Date'), label, value);
    } else if ((await field.locator('label').count()) > 0) {
      await this.chooseRadio(field, label, value);
    } else {
      await this.type(field, label, value);
    }
  }

  private async chooseRadio(field: Locator, label: string, value: string): Promise<void> {
    const option = choose(label, (await field.locator('label').allInnerTexts()).map(text.squash), value);
    await field.locator(`//label[normalize-space(.)=${text.xpath(option)}]`).first().click();
    logIfOther(label, value, option);
  }

  private async type(field: Locator, label: string, value: string): Promise<void> {
    const input = field.locator('input');
    const amount = label === 'Amount' || label.includes('Cover') || label.includes('Sum Assured');
    const typed = amount ? String(label.includes('Sum Assured') ? text.cover(value) : text.amount(value))
      : label === 'Pincode' ? String(text.digits(value)) : value;
    await input.fill('');
    await input.pressSequentially(typed);
    const shown = await input.inputValue();
    if ((amount ? String(text.digits(shown)) : shown) !== typed) {
      throw new Error(`${label} shows '${shown}' after typing '${typed}'`);
    }
    if (label === 'Pincode') {
      await this.waitForCity(field, value);
    }
  }

  /** The city appears beside the pincode once it is looked up; going on earlier brings the page back here. */
  private async waitForCity(field: Locator, pincode: string): Promise<void> {
    try {
      await waitUntil(async () => {
        const shown = text.squash(await field.innerText()).replace('Pincode', '').trim();
        return shown !== '' && !shown.startsWith('Please');
      });
    } catch {
      throw new Error(`No city found for pincode ${pincode}`);
    }
  }

  /** The field ignores typing, so use the calendar's year and month lists. */
  private async pickDate(input: Locator, label: string, fromSheet: string): Promise<void> {
    if (!(await input.isEnabled())) {
      throw new Error(`${label} cannot be filled for this case: leave its column empty`);
    }
    const date = text.date(fromSheet);
    const two = (n: number) => String(n).padStart(2, '0');
    const value = `${two(date.getUTCDate())}/${two(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`;
    if ((await input.inputValue()) === value) {
      return;
    }
    await input.click();
    const calendar = this.page.locator('.react-datepicker');
    const years = calendar.locator('select').nth(0);
    const year = String(date.getUTCFullYear());
    const allowed = await years.locator('option').allInnerTexts();
    if (!allowed.includes(year)) {
      throw new Error(`${label} ${value} is not allowed: years ${allowed[0]} to ${allowed[allowed.length - 1]}`);
    }
    await years.selectOption({ label: year });
    await calendar.locator('select').nth(1).selectOption({ label: MONTHS[date.getUTCMonth()] });
    await calendar.locator(`.react-datepicker__day--${String(date.getUTCDate()).padStart(3, '0')}:not(.react-datepicker__day--outside-month)`).click();
    if ((await input.inputValue()) !== value) {
      throw new Error(`${label} shows '${await input.inputValue()}', the sheet has '${value}' (is the age allowed?)`);
    }
  }

  /** "10" in the sheet also finds "10 years" or "10 lakhs". */
  private async chooseFromList(list: Locator, label: string, value: string): Promise<void> {
    let option = value; // the site's own wording, once the list has been read
    // The list can fold itself while the step is still rendering, so it is opened again if the click misses.
    for (let attempt = 1; ; attempt++) {
      if ((await list.locator('li').count()) === 0) {
        await list.click();
      }
      if (await appears(list.locator('li').first(), 3_000)) {
        option = choose(label, (await list.locator('li').allInnerTexts()).map(text.squash), value);
      }
      try {
        await list.locator(`//li[${text.xpathSame('.', option)}]`).first().click({ timeout: 3_000 });
        break;
      } catch (e) {
        if (!isTimeout(e) || attempt === 4) {
          throw e;
        }
      }
    }
    await waitUntil(async () => (await list.locator('li').count()) === 0);
    const shown = text.squash(await list.innerText());
    if (!text.same(shown, option)) {
      throw new Error(`${label} shows '${shown}' after choosing '${option}'`);
    }
    logIfOther(label, value, option);
  }
}
