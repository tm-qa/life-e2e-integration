import * as path from 'node:path';
import type { Browser, BrowserContext } from '@playwright/test';
import { settings } from '../config/settings';

const ACTION_TIMEOUT_MS = 15_000;
const PAGE_TIMEOUT_MS = 60_000;

/** This run's folder (made once in playwright.config.ts). */
export const RUN_FOLDER = process.env.LIFE_RUN_FOLDER ?? 'output/run';

/** The login of this run, made once by tests/login.setup.ts and used by every case; deleted when the run ends. */
export const LOGIN_STATE = path.join(RUN_FOLDER, '.login.json');

/** A fresh context; with the login state, it starts logged in. */
export async function newContext(browser: Browser, loggedIn?: string): Promise<BrowserContext> {
  const context = await browser.newContext({
    acceptDownloads: true,
    // Visible: the window's own size and scale. With any other, Chrome resizes the page for every screenshot: it blinks,
    // and the BI viewer starts drawing again each time.
    viewport: settings.headless() ? { width: 1440, height: 1000 } : null,
    storageState: loggedIn,
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']); // to read what "Copy Link" copied
  context.setDefaultTimeout(ACTION_TIMEOUT_MS);
  context.setDefaultNavigationTimeout(PAGE_TIMEOUT_MS);
  return context;
}
