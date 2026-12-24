import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import * as allure from 'allure-js-commons';
import { settings } from '../src/config/settings';
import { read, writeResults } from '../src/data/sheet';
import type { TestCase } from '../src/data/testcase';
import { LifeJourney, RESULT_COLUMNS } from '../src/flow/journey';
import { LoginPage } from '../src/pages/login';

/** One test per sheet row of the chosen insurer. The steps are in src/flow/journey.ts; this file handles login and results. */

const ACTION_TIMEOUT_MS = 15_000;
const PAGE_TIMEOUT_MS = 60_000;
const output = process.env.LIFE_RUN_FOLDER ?? 'output/run';
/** One line of JSON per finished case: results.xlsx is made again from all of them after each case. */
const resultLines = path.join(output, 'results.jsonl');

const cases = read(settings.get('input', 'data/life_testcases.xlsx'), settings.insurer(), settings.get('case', ''));

/** A fresh context for each case; with the login state, it starts logged in. */
async function newContext(browser: Browser, loggedIn?: string): Promise<BrowserContext> {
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

let loginState: string | undefined;

test.beforeAll(async ({ browser }) => {
  const context = await newContext(browser);
  try {
    const page = await context.newPage();
    const life = await new LoginPage(page).loginAndOpenLife(settings.loginUrl(), settings.required('LIFE_USERNAME'), settings.required('LIFE_OTP'));
    await life.locator('text=Get Quotes & BI for').waitFor();
    loginState = path.join(output, '.login.json');
    fs.mkdirSync(output, { recursive: true });
    await context.storageState({ path: loginState });
  } finally {
    await context.close();
  }
});

test.afterAll(async () => {
  if (loginState !== undefined) {
    fs.rmSync(loginState, { force: true }); // the login is not kept after the run
  }
});

function newResult(data: TestCase): Record<string, string> {
  const result: Record<string, string> = {};
  for (const column of RESULT_COLUMNS) {
    result[column] = ['TC_No', 'Insurer', 'PlanName', 'Category', 'PlanOption'].includes(column) ? data.get(column) : '';
  }
  return result;
}

async function saveResult(result: Record<string, string>): Promise<void> {
  fs.mkdirSync(output, { recursive: true });
  fs.appendFileSync(resultLines, JSON.stringify(result) + '\n');
  const rows = fs.readFileSync(resultLines, 'utf8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line));
  await writeResults(path.join(output, 'results.xlsx'), rows);
  console.log(`Results: ${path.resolve(output)}`);
}

for (const data of cases) {
  const title = [data.id(), data.get('Insurer'), data.get('PlanName'), data.get('Category')].join(' | ');
  test(title, async ({ browser }) => {
    const folder = path.join(output, data.id());
    fs.mkdirSync(folder, { recursive: true });
    const result = newResult(data);
    await allure.feature(data.get('Insurer'));
    await allure.story(data.get('PlanName'));
    const context = await newContext(browser, loginState);
    const page: Page = await context.newPage();
    await context.tracing.start({ screenshots: true, snapshots: true });
    let trace: string | undefined = path.join(folder, 'trace.zip');
    try {
      await new LifeJourney(settings, page, data, folder, result).run();
      result.Status = 'PASS';
      trace = undefined; // only failures need one
    } catch (e) {
      result.Status = 'FAIL';
      result.Reason = e instanceof Error ? e.message : String(e);
      result.Trace = trace ?? '';
      if (result.BI_Checks === '') { // say it, so that nobody reads the passed steps as a verified BI
        result.BI_Checks = 'NOT DONE';
        await allure.logStep('BI verification NOT DONE: the case stopped before there was a BI to check', allure.Status.SKIPPED);
      }
      throw e;
    } finally {
      await context.tracing.stop(trace === undefined ? {} : { path: trace });
      await context.close();
      if (result.BI_File !== '' && fs.existsSync(result.BI_File)) {
        await allure.attachmentPath('Benefit Illustration', result.BI_File, { contentType: 'application/pdf', fileExtension: 'pdf' });
      }
      await saveResult(result);
    }
  });
}
