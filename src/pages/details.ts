import type { Locator, Page } from '@playwright/test';
import { colours } from '../core/images';
import * as text from '../core/text';
import { appears, PAGE_CONTENT_MS, waitUntil, wholePageLoaded } from '../core/waits';

const TABS = '#details-page-tab .ant-tabs-tab';

/** "View Details" of a plan. Only looked at: "Request Issuance" is never clicked. */
export class DetailsPage {
  constructor(private readonly page: Page) {}

  /** Waits until everything is loaded, also what only loads when it is scrolled to. Returns the premium box. */
  async waitUntilLoaded(planName: string): Promise<Map<string, string>> {
    await this.page.waitForURL('**/details/**');
    const title = this.page.locator("[class*='DetailHeader-module__title--']").first();
    await title.waitFor({ timeout: PAGE_CONTENT_MS });
    if (!text.same(await title.innerText(), planName)) {
      throw new Error(`View Details opened '${await title.innerText()}' instead of '${planName}'`);
    }
    await this.page.locator("[class*='paymentSummary-module__value']").last().waitFor({ timeout: PAGE_CONTENT_MS });
    await wholePageLoaded(this.page);
    return this.premiumBox();
  }

  /** Names of the plan's other options (tabs), e.g. ROP beside Life. */
  async otherOptions(): Promise<string[]> {
    return (await this.page.locator(TABS + ':not(.ant-tabs-tab-active)').allInnerTexts()).map(text.squash);
  }

  /** Opens the tab of another option and waits for it. Returns the premium box. */
  async openOption(name: string): Promise<Map<string, string>> {
    const named = this.page.locator(`//div[@role='tab'][normalize-space(.)=${text.xpath(name)}]`);
    // The click is sometimes lost while the page is still busy with the previous tab (slow site): click again.
    const active = this.page.locator(TABS + '.ant-tabs-tab-active').filter({ has: named });
    for (let attempt = 1; ; attempt++) {
      await this.page.locator(TABS).filter({ has: named }).click();
      if (await appears(active, 15_000)) {
        break;
      }
      if (attempt === 3) {
        throw new Error(`The View Details tab '${name}' did not open after 3 clicks`);
      }
    }
    const subtitle = this.page.locator("[class*='DetailHeader-module__titleWrapper']").first();
    await waitUntil(async () => text.squash(await subtitle.innerText()).endsWith(name));
    await wholePageLoaded(this.page);
    return this.premiumBox();
  }

  /**
   * The plan's YouTube video ("Why you should buy ... plan"): there, with a real video id, the player loaded without
   * an error, and its picture not empty. Returns what was found; throws with the reason otherwise.
   * Returns null when the page has no video.
   */
  async video(): Promise<string | null> {
    const frame = this.page.locator("iframe[src*='youtube']");
    if ((await frame.count()) === 0) {
      return null;
    }
    const src = (await frame.first().getAttribute('src')) ?? '';
    if (!/\/embed\/[A-Za-z0-9_-]{11}([?#].*)?$/.test(src)) {
      throw new Error(`the video has no video id: ${src}`);
    }
    await frame.first().scrollIntoViewIfNeeded();
    const player = this.page.frameLocator("iframe[src*='youtube']").first();
    if (!(await appears(player.locator('video').first(), 20_000))) {
      throw new Error(`the YouTube player did not load (${src})`);
    }
    const error = player.locator('.ytp-error:visible');
    if ((await error.count()) > 0) {
      throw new Error(`YouTube shows an error: ${text.squash(await error.first().innerText())} (${src})`);
    }
    if (colours(await frame.first().screenshot()) < 50) {
      throw new Error(`the video box is empty (${src})`);
    }
    return src.replace(/[?#].*/, '') + ', player loaded, picture shown';
  }

  /** "Share Plan" at the top: it opens the Share Plan page. */
  sharePlanButton(): Locator {
    return this.page.locator('#details-page-share-plan-btn');
  }

  /** "Download BI" in the Benefit Illustration section. */
  downloadBiButton(): Locator {
    return this.page.locator('#download-bi-btn');
  }

  /** Opens the "Downloads" list under the premium and returns its entries (Brochure...); each is a link to the file. */
  async openDownloadsMenu(): Promise<string[]> {
    const entries = this.downloadsEntries();
    if (!(await appears(entries.first(), 1_000))) {
      await this.page.locator('#download-toggle-btn').click();
    }
    await entries.first().waitFor();
    const names: string[] = [];
    for (const entry of await entries.all()) {
      names.push(text.squash(await entry.locator('article').first().innerText()));
    }
    return names;
  }

  /** Opens the list again if needed and clicks the entry. */
  async clickDownloadsEntry(entry: string): Promise<void> {
    if (!(await appears(this.downloadsEntries().first(), 1_000))) {
      await this.page.locator('#download-toggle-btn').click();
    }
    await this.downloadsEntries().filter({ hasText: entry }).first().click();
  }

  /** a#download-brochure-btn and the like, next to the toggle. */
  private downloadsEntries(): Locator {
    return this.page.locator("#download-toggle-btn ~ a[id^='download-']");
  }

  /** Label -> value, from top to bottom. */
  private async premiumBox(): Promise<Map<string, string>> {
    const texts = await this.page.locator("[class*='paymentSummary-module__label'], [class*='paymentSummary-module__value']").allInnerTexts();
    const box = new Map<string, string>();
    for (let i = 0; i + 1 < texts.length; i += 2) {
      box.set(text.squash(texts[i]), text.squash(texts[i + 1]));
    }
    return box;
  }
}
