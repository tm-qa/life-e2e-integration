import type { Locator, Page } from '@playwright/test';
import { Check, Result } from '../bi/check';
import * as text from '../core/text';
import { appears, waitUntil, wholePageLoaded } from '../core/waits';

const BADGE = /([0-9][0-9.,]*\s*[KkLl]?)\s*Activity Points/;
const WHERE = 'quotes page';
/** The badge under the plan name: the coin picture with the points, or with "NA". */
export const BADGE_XPATH = ".//span[img][contains(normalize-space(.),'Activity Points') or normalize-space(.)='NA']";

/**
 * Quotes page "Activity Points :" toggle (next to Sort By): on, each plan card shows e.g. "9.2K Activity Points", or "NA" with an
 * ⓘ when the plan has no points (Bajaj isecure II); off, none.
 */
export class ActivityPoints {
  constructor(private readonly page: Page, private readonly productCode: string) {}

  /** The switch whose label says Activity Points. */
  private toggleSwitch(): Locator {
    return this.page.locator("//button[@role='switch'][ancestor::*[position() <= 2][contains(normalize-space(.),'Activity Points')]]").first();
  }

  async isOn(): Promise<boolean> {
    return (await this.toggleSwitch().getAttribute('aria-checked')) === 'true';
  }

  /** Switches it on or off and waits until the cards follow. */
  async toggle(on: boolean): Promise<void> {
    if ((await this.isOn()) !== on) {
      await this.toggleSwitch().click();
    }
    await waitUntil(async () => (await this.isOn()) === on);
    await waitUntil(async () => ((await this.badges()) > 0) === on, 15_000);
    await wholePageLoaded(this.page);
  }

  /** on: the toggle is on and this plan's card shows its points; off: it is off and no card shows any. */
  async check(on: boolean): Promise<Check> {
    await this.toggleSwitch().waitFor();
    const switchOn = await this.isOn();
    if (on && switchOn) { // the points come after the quotes, later still on a slow server
      await appears(this.planCard().locator('xpath=' + BADGE_XPATH).first(), 60_000);
    }
    const card = text.squash(await this.planCard().innerText());
    const badge = BADGE.exec(card);
    const everywhere = await this.badges();
    const state = on ? 'on' : 'off';
    if (switchOn !== on) {
      return new Check(`Activity Points ${state}`, `toggle ${state}`, `toggle ${switchOn ? 'on' : 'off'}`, Result.FAIL, WHERE);
    }
    const cardBadge = this.planCard().locator('xpath=' + BADGE_XPATH);
    if (on) {
      if (badge) {
        return new Check('Activity Points on', 'the plan shows its points', badge[0], Result.PASS, WHERE);
      }
      if ((await cardBadge.count()) > 0) { // "NA": shown, but the plan has no points
        return new Check('Activity Points on', 'the plan shows its points', 'NA' + (await this.why(cardBadge.first())), Result.WARN, WHERE);
      }
      return new Check('Activity Points on', 'the plan shows its points', "no Activity Points on the plan's card", Result.FAIL, WHERE);
    }
    return (await cardBadge.count()) === 0 && everywhere === 0
      ? new Check('Activity Points off', 'no points shown', 'hidden on every plan', Result.PASS, WHERE)
      : new Check('Activity Points off', 'no points shown', `still shown: ${badge ? badge[0] : `${everywhere} cards`}`, Result.FAIL, WHERE);
  }

  /** The ⓘ next to "NA" explains it on hover; "" when it shows nothing. */
  private async why(badge: Locator): Promise<string> {
    try {
      const icon = badge.locator('.anticon');
      if ((await icon.count()) === 0) {
        return '';
      }
      await icon.first().hover();
      const tip = this.page.locator('.ant-tooltip:not(.ant-tooltip-hidden) .ant-tooltip-inner, .ant-popover:not(.ant-popover-hidden) .ant-popover-inner');
      const shown = (await appears(tip.first(), 3_000)) ? text.squash(await tip.first().innerText()) : '';
      await this.page.mouse.move(0, 0);
      return shown === '' ? ' (no points for this plan)' : ` (ⓘ: ${shown})`;
    } catch {
      return ' (no points for this plan)';
    }
  }

  private planCard(): Locator {
    return this.page.locator("//div[contains(@class,'ResultCard-module__card--')][not(ancestor::div[contains(@class,'ResultCard-module__card--')])]"
      + `[.//button[@id=${text.xpath(`listItem-${this.productCode}-viewDetails`)}]]`).first();
  }

  /** Cards showing points (or "NA") anywhere on the page. */
  private badges(): Promise<number> {
    return this.page.locator("xpath=//div[contains(@class,'ResultCard-module__card--')]" + BADGE_XPATH.slice(1)).count();
  }
}
