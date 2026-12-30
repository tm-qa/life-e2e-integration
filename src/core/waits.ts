import type { Locator, Page } from '@playwright/test';

/** Default wait for a condition: the same as for a click (action timeout). */
export const DEFAULT_WAIT_MS = 15_000;

/** For a page's own content after it opened: on the test servers one answer can take 30 s or more. */
export const PAGE_CONTENT_MS = 120_000;

export class TimeoutError extends Error {
  constructor(ms: number, what?: string) {
    super(`Timeout ${ms}ms exceeded.${what ? ' ' + what : ''}`);
    this.name = 'TimeoutError';
  }
}

export function isTimeout(e: unknown): boolean {
  return e instanceof Error && (e.name === 'TimeoutError' || /Timeout \d+ms exceeded/.test(e.message));
}

export function pause(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

/** Polls the condition until it holds; throws a TimeoutError after ms. Errors inside the condition count as "not yet". */
export async function waitUntil(condition: () => Promise<boolean> | boolean, ms = DEFAULT_WAIT_MS, what?: string): Promise<void> {
  const deadline = Date.now() + ms;
  for (;;) {
    try {
      if (await condition()) {
        return;
      }
    } catch {
      // the page changed under the condition: try again
    }
    if (Date.now() >= deadline) {
      throw new TimeoutError(ms, what);
    }
    await pause(100);
  }
}

/** Waiting for something that may not come, without an exception. */
export async function appears(locator: Locator, timeoutMs: number): Promise<boolean> {
  try {
    await locator.waitFor({ timeout: timeoutMs });
    return true;
  } catch (e) {
    if (isTimeout(e)) {
      return false;
    }
    throw e;
  }
}

/**
 * Before a full-page picture: waits until the loader is gone and the text no longer changes, then scrolls through the
 * page, because videos and pictures further down only load when they are reached.
 */
export async function wholePageLoaded(page: Page): Promise<void> {
  let text = '';
  for (let i = 0; i < 40; i++) { // 20 seconds at most
    const now = (await page.locator('body').innerText()).trim();
    if (now !== '' && now === text && (await page.locator('.loader-svg').count()) === 0) {
      break;
    }
    text = now;
    await page.waitForTimeout(500);
  }
  await page.evaluate(async () => {
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
    for (let y = 0; y < document.documentElement.scrollHeight; y += 500) {
      window.scrollTo(0, y);
      await wait(250);
    }
    for (let i = 0; i < 20 && [...document.images].some((image) => !image.complete); i++) {
      await wait(250);
    }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout((await page.locator('iframe').count()) > 0 ? 2_000 : 300); // a video needs a moment to show its picture
}
