import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import * as allure from 'allure-js-commons';
import { PNG } from 'pngjs';
import { log } from './log';

const VIDEOS = "iframe[src*='youtube']";
/**
 * Fewer changed pixels than this = the same screen. Measured: a repeated screen changes 0 to 603 pixels, while ticking an
 * add-on (premium, tick and points on a tall page) changes 3,286, and a form step tens of thousands.
 */
export const SAME_SCREEN_PIXELS = 1_000;

/** What goes into a step of the report: pictures, files and check lines, in order. */
export type Entry =
  | { kind: 'picture'; name: string; png: Buffer }
  | { kind: 'file'; name: string; type: string; body: Buffer }
  | { kind: 'line'; name: string; status: allure.Status };

/** Lines in the report: green PASS, red FAIL, yellow WARN (broken), grey INFO (skipped). */
export const STATUS = {
  PASS: allure.Status.PASSED,
  FAIL: allure.Status.FAILED,
  WARN: allure.Status.BROKEN,
  INFO: allure.Status.SKIPPED,
} as const;

/** The first lines of an error, without Playwright's call log and stack. */
export function shortMessage(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  return message.split('\n')
    .filter((line) => !/^\s*(at .*|Error \{|\}|name='.*|stack='.*|Call log:)?$/.test(line))
    .slice(0, 12).join('\n');
}

/**
 * Runs a case as named, numbered steps. Each step is logged with its duration and gets a screenshot; when one fails,
 * the error starts with the step's name and the page's HTML is saved next to the screenshots.
 *
 * A step is written to the report after it ran, with what it collected (picture, files, check lines). A passed step
 * that collected nothing shows nothing new, so the report leaves it out (the log keeps it).
 */
export class Steps {
  private number = 0;
  private fullPage = true;
  /** The last picture kept, so a step that leaves the screen as it was does not repeat it. */
  private lastPicture: PNG | null = null;
  /** Why the running step takes no picture; null = it takes one. */
  private noPicture: string | null = null;
  /** What the running step has collected for the report; null = no step runs (then it goes straight to the report). */
  private entries: Entry[] | null = null;

  constructor(private readonly page: Page, private readonly folder: string) {}

  log(message: string): void {
    log(message);
  }

  /** Each failed step: its reason and the page it was on (results.xlsx: Comment, Result_URL). */
  readonly failures: { reason: string; url: string }[] = [];

  async run<T>(name: string, action: () => Promise<T>): Promise<T> {
    const step = `${++this.number} ${name}`;
    const start = Date.now();
    const outer = this.entries;
    const mine: Entry[] = [];
    this.entries = mine;
    let failure: Error | null = null;
    let value: T | undefined;
    try {
      value = await action();
      this.log(`ok   ${step} (${Math.floor((Date.now() - start) / 1000)}s)`);
      if (this.noPicture === null) { // a step that is on screen elsewhere already takes none (not logged: noise)
        await this.screenshot(step, false);
      }
    } catch (e) {
      const reason = `Step '${step}': ${shortMessage(e)}`;
      this.log(`FAIL ${reason}\n     page: ${this.page.url()}`);
      this.failures.push({ reason, url: this.page.url() });
      await this.screenshot(`${step} - FAILED`, true);
      await this.saveHtml(`${step} - FAILED`);
      failure = new Error(reason, { cause: e });
    } finally {
      this.entries = outer;
    }
    if (failure !== null || mine.length > 0) {
      await this.write(step, mine, failure, outer);
    }
    if (failure !== null) {
      throw failure;
    }
    return value as T;
  }

  /** A step whose screen is already in the report: it runs and is checked as usual, without a picture. */
  async runWithoutPicture<T>(name: string, why: string, action: () => Promise<T>): Promise<T> {
    this.noPicture = why;
    try {
      return await this.run(name, action);
    } finally {
      this.noPicture = null;
    }
  }

  /** Every screenshot shows the whole page, except here: a popup is photographed as it is on the screen. */
  async runOnScreen<T>(name: string, action: () => Promise<T>): Promise<T> {
    this.fullPage = false;
    try {
      return await this.run(name, action);
    } finally {
      this.fullPage = true;
    }
  }

  /** A check line in the running step (or straight in the report). */
  async line(name: string, status: allure.Status): Promise<void> {
    await this.add({ kind: 'line', name, status });
  }

  /** A file in the running step (or straight in the report). */
  async file(name: string, type: string, body: Buffer): Promise<void> {
    await this.add({ kind: 'file', name, type, body });
  }

  private async add(entry: Entry): Promise<void> {
    if (this.entries !== null) {
      this.entries.push(entry);
    } else {
      await writeEntry(entry);
    }
  }

  /** The step in the report, as a sub-step when another step runs around it. */
  protected async write(step: string, entries: Entry[], failure: Error | null, outer: Entry[] | null): Promise<void> {
    if (outer !== null) { // nested: the outer step writes it; kept as lines with its pictures
      outer.push(...entries, { kind: 'line', name: step + (failure ? ' - FAILED' : ''), status: failure ? allure.Status.FAILED : allure.Status.PASSED });
      return;
    }
    try {
      await allure.step(step, async () => {
        for (const entry of entries) {
          await writeEntry(entry);
        }
        if (failure !== null) {
          throw failure;
        }
      });
    } catch (e) {
      if (e !== failure) {
        throw e;
      }
    }
  }

  private async screenshot(name: string, always: boolean): Promise<void> {
    try {
      if (this.fullPage) { // the site's fixed header would otherwise lie across the middle of the picture
        await this.page.evaluate(() => window.scrollTo(0, 0));
        await this.page.waitForTimeout(300);
      }
      let image = await this.page.screenshot({ fullPage: this.fullPage });
      if (this.fullPage) {
        image = await this.withVideos(image);
      }
      const picture = PNG.sync.read(image);
      if (!always && sameScreen(this.lastPicture, picture)) { // the screen did not change: no second picture
        return;
      }
      this.lastPicture = picture;
      fs.writeFileSync(path.join(this.folder, fileName(name) + '.png'), image);
      this.entries?.push({ kind: 'picture', name, png: image });
      // The page the picture is of, as a link under it (Allure shows a uri-list as clickable)
      this.entries?.push({ kind: 'file', name: `${name} - page URL`, type: 'text/uri-list', body: Buffer.from(this.page.url()) });
    } catch (e) {
      this.log(`no screenshot of '${name}': ${shortMessage(e)}`);
    }
  }

  /**
   * In a visible Chrome a full-page picture leaves a YouTube video as an empty box (Chrome does not draw it there), while
   * a picture of the video alone shows it. So each video is photographed on its own and put in its place.
   */
  private async withVideos(fullPageImage: Buffer): Promise<Buffer> {
    const videos = [];
    for (const video of await this.page.locator(VIDEOS).all()) {
      if (await video.isVisible()) {
        videos.push(video);
      }
    }
    if (videos.length === 0) {
      return fullPageImage;
    }
    const picture = PNG.sync.read(fullPageImage);
    const scale = await this.page.evaluate(() => window.devicePixelRatio);
    for (const video of videos) {
      try {
        const alone = PNG.sync.read(await video.screenshot());
        const box = await video.evaluate((e) => {
          const r = e.getBoundingClientRect();
          return [r.x + window.scrollX, r.y + window.scrollY];
        });
        const x = Math.round(box[0] * scale);
        const y = Math.round(box[1] * scale);
        const width = Math.min(alone.width, picture.width - x);
        const height = Math.min(alone.height, picture.height - y);
        if (x >= 0 && y >= 0 && width > 0 && height > 0) {
          PNG.bitblt(alone, picture, 0, 0, width, height, x, y);
        }
      } catch (e) {
        this.log(`video not put in the picture: ${shortMessage(e)}`);
      }
    }
    await this.page.evaluate(() => window.scrollTo(0, 0));
    return PNG.sync.write(picture);
  }

  private async saveHtml(name: string): Promise<void> {
    try {
      fs.writeFileSync(path.join(this.folder, fileName(name) + '.html'), await this.page.content());
    } catch (e) {
      this.log(`no HTML of '${name}': ${shortMessage(e)}`);
    }
  }
}

async function writeEntry(entry: Entry): Promise<void> {
  if (entry.kind === 'picture') {
    await allure.attachment(entry.name, entry.png, 'image/png');
  } else if (entry.kind === 'file') {
    await allure.attachment(entry.name, entry.body, entry.type);
  } else {
    await allure.logStep(entry.name, entry.status);
  }
}

/** True when two pictures are the same size and almost no pixel differs (every second pixel in each direction is compared). */
export function sameScreen(a: PNG | null, b: PNG | null): boolean {
  if (a === null || b === null || a.width !== b.width || a.height !== b.height) {
    return false;
  }
  let changed = 0;
  for (let y = 0; y < a.height; y += 2) {
    for (let x = 0; x < a.width; x += 2) {
      const i = (y * a.width + x) * 4;
      const most = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
      if (most > 48) { // fainter shifts are the BI viewer redrawing, not a change on the screen
        changed++;
      }
    }
  }
  return changed * 4 < SAME_SCREEN_PIXELS;
}

export function fileName(name: string): string {
  return name.replace(/[^A-Za-z0-9 _-]/g, '_');
}
