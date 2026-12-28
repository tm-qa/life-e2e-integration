import * as path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { PNG } from 'pngjs';
import type { Timeline, TimelinePoint } from '../bi/timeline';
import { crop, isPrintedPage } from '../core/images';
import { appears, isTimeout } from '../core/waits';

const SPINNER_GRACE_MS = 5_000;
const OFFICIAL = 'Official B. I.';

/** The Benefit Illustration popup of a plan card. */
export class BiDialog {
  private readonly timeoutMs: number;
  private readonly tries: string[] = [];

  constructor(private readonly page: Page, timeoutSeconds: number) {
    this.timeoutMs = timeoutSeconds * 1000;
  }

  /**
   * Opens the popup and waits until the BI can be read on the screen. The BI service sometimes fails and works a
   * moment later, so the popup is closed and opened again up to maxTries.
   */
  async open(biButton: Locator, maxTries: number): Promise<void> {
    while (!(await this.generated(biButton))) {
      if (this.tries.length >= maxTries) {
        throw new Error(`BI did not load on the screen in ${maxTries} tries, the popup keeps loading: [${this.tries.join(', ')}]`);
      }
      await this.close();
    }
    await this.waitUntilDrawn();
  }

  async close(): Promise<void> {
    const popup = this.popup();
    if (await popup.isVisible()) {
      await popup.locator('.ant-modal-close').click();
      await popup.waitFor({ state: 'hidden' });
    }
  }

  private popup(): Locator {
    return this.page.locator(".ant-modal-content:has-text('Benefit Illustration')").first();
  }

  /** Only after open: the BI is on the screen. */
  async download(folder: string): Promise<string> {
    return this.save(this.downloadButton(OFFICIAL), folder, 'Official BI - ');
  }

  /** The Official B.I.'s Share: it opens WhatsApp with a link to the BI. */
  shareButton(): Locator {
    return this.section(OFFICIAL).locator("//button[normalize-space(.)='Share']");
  }

  /** The viewer is Chrome's own, so its text is not in the page: look at the picture until a printed page is there. */
  private async waitUntilDrawn(): Promise<void> {
    if (!(await appears(this.section(OFFICIAL).locator('iframe'), this.timeoutMs))) {
      throw new Error('The popup offers Download but shows no BI on the screen');
    }
    const deadline = Date.now() + this.timeoutMs;
    while (!(await this.showsPrintedPage())) {
      if (Date.now() > deadline) {
        throw new Error(`The BI viewer stays blank for ${this.timeoutMs / 1000}s`);
      }
      await this.page.waitForTimeout(1_000);
    }
  }

  /**
   * Takes the viewer's part out of a picture of the page. It scrolls to the section's title, not to the viewer: that
   * would push the Download button half under the popup's edge, where a click on it does nothing.
   */
  private async showsPrintedPage(): Promise<boolean> {
    await this.downloadButton(OFFICIAL).click({ trial: true }); // no click, only closes the support popup
    const box = await this.section(OFFICIAL).evaluate((section) => {
      section.scrollIntoView({ block: 'start' });
      const r = section.querySelector('iframe')!.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height, window.innerWidth].map(Math.round);
    });
    const screen = PNG.sync.read(await this.page.screenshot());
    const scale = Math.max(1, Math.round(screen.width / box[4])); // 2 on a Retina screen
    const x = Math.max(0, box[0] * scale);
    const y = Math.max(0, box[1] * scale);
    const width = Math.min(screen.width, (box[0] + box[2]) * scale) - x;
    const height = Math.min(screen.height, (box[1] + box[3]) * scale) - y;
    return width > 0 && height > 0 && isPrintedPage(crop(screen, x, y, width, height));
  }

  /**
   * The Benefit Timeline section. Its picture is drawn from points the page sends to createBITimeLine when the picture is
   * downloaded: those points are what the picture shows, read here as text (the picture itself cannot be read).
   */
  async timeline(folder: string): Promise<Timeline> {
    const result: Timeline = { state: 'shown', points: [], file: '', problem: '' };
    if (!(await this.popup().isVisible())) {
      return { ...result, state: 'popup closed' };
    }
    const section = this.section('Benefit Timeline');
    if ((await section.count()) === 0) {
      return { ...result, state: 'none' };
    }
    await section.evaluate((s) => s.scrollIntoView({ block: 'start' }));
    if ((await section.getByText(/No Benefit timeline data/i).count()) > 0) {
      return { ...result, state: 'no data' };
    }
    const sent = this.page.waitForRequest((r) => r.url().includes('/createBITimeLine'), { timeout: this.timeoutMs });
    sent.catch(() => undefined); // awaited below; never left unhandled
    try {
      result.file = await this.save(this.downloadButton('Benefit Timeline'), folder, 'Timeline - ');
    } catch (e) {
      result.problem = `picture not downloaded: ${(e as Error).message.split('\n')[0]}`;
    }
    try {
      const body = (await sent).postDataJSON() as { biTimeLine?: Partial<TimelinePoint>[] } | null;
      result.points = (body?.biTimeLine ?? []).map((p) => ({ title: p.title ?? '', ageTime: p.ageTime ?? '', description: p.description ?? '' }));
    } catch (e) {
      result.problem ||= `the page sent no timeline points: ${(e as Error).message.split('\n')[0]}`;
    }
    return result;
  }

  /** The popup's sections each have their own Download button. */
  private section(title: string): Locator {
    return this.page.locator(`//div[contains(@class,'ant-collapse-item')][.//span[normalize-space(.)='${title}']]`);
  }

  private downloadButton(section: string): Locator {
    return this.section(section).locator("//button[normalize-space(.)='Download']");
  }

  private async save(button: Locator, folder: string, prefix: string): Promise<string> {
    const [download] = await Promise.all([this.page.waitForEvent('download', { timeout: this.timeoutMs }), button.click()]);
    const file = path.join(folder, prefix + download.suggestedFilename());
    await download.saveAs(file);
    return file;
  }

  /** What the BI service answered in each failed try; empty when the first one worked. */
  failedTries(): string[] {
    return [...this.tries];
  }

  private async generated(biButton: Locator): Promise<boolean> {
    const start = Date.now();
    let answer: string;
    try {
      const [response] = await Promise.all([
        this.page.waitForResponse((r) => r.url().includes('/getBenefitIllustration'), { timeout: this.timeoutMs }),
        biButton.click(),
      ]);
      const body = await response.text();
      answer = `HTTP ${response.status()} ${body.slice(0, 300)}`;
    } catch (e) {
      if (!isTimeout(e)) {
        throw e;
      }
      answer = 'no answer';
    }
    const seconds = Math.floor((Date.now() - start) / 1000);
    // Without a file in the answer the popup only spins; a short wait is enough to be sure.
    if (await appears(this.downloadButton(OFFICIAL), answer.includes('fileId') ? this.timeoutMs : SPINNER_GRACE_MS)) {
      return true;
    }
    this.tries.push(`${answer} after ${seconds}s`);
    return false;
  }
}
