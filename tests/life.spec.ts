import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, type Page } from '@playwright/test';
import * as allure from 'allure-js-commons';
import { settings } from '../src/config/settings';
import { read, rebuildResults } from '../src/data/sheet';
import type { TestCase } from '../src/data/testcase';
import { LifeJourney, RESULT_COLUMNS } from '../src/flow/journey';
import { LOGIN_STATE, newContext, RUN_FOLDER } from '../src/core/browser';
import { log, startCase } from '../src/core/log';

/**
 * One test per sheet row of the chosen insurers. The steps are in src/flow/journey.ts; this file handles results.
 * The login is done once for the whole run (login.setup.ts): each case starts logged in, in a fresh context.
 */

const output = RUN_FOLDER;
/** One line of JSON per finished case: results.xlsx is made again from all of them after each case. */
const resultLines = path.join(output, 'results.jsonl');

const cases = read(settings.get('input', 'data/life_testcases.xlsx'), settings.insurers(), settings.get('case', ''));

function newResult(data: TestCase): Record<string, string> {
  const result: Record<string, string> = {};
  for (const column of RESULT_COLUMNS) {
    result[column] = ['TC_No', 'Insurer', 'PlanName', 'Category', 'PlanOption'].includes(column) ? data.get(column) : '';
  }
  return result;
}

async function saveResult(result: Record<string, string>): Promise<void> {
  fs.mkdirSync(output, { recursive: true });
  fs.appendFileSync(resultLines, JSON.stringify(result) + '\n'); // one short line: safe with several cases at once
  await rebuildResults(output);
}

for (const data of cases) {
  const title = [data.id(), data.get('Insurer'), data.get('PlanName'), data.get('Category')].join(' | ');
  test(title, async ({ browser }) => {
    startCase(data.id());
    const folder = path.join(output, data.id());
    fs.mkdirSync(folder, { recursive: true });
    const result = newResult(data);
    await allure.feature(data.get('Insurer'));
    await allure.story(data.get('PlanName'));
    const context = await newContext(browser, LOGIN_STATE);
    const page: Page = await context.newPage();
    await context.tracing.start({ screenshots: true, snapshots: true });
    let trace: string | undefined = path.join(folder, 'trace.zip');
    const journey = new LifeJourney(settings, page, data, folder, result);
    try {
      await journey.run();
      result.Status = 'PASS';
      trace = undefined; // only failures need one
    } catch (e) {
      result.Status = 'FAIL';
      result.Reason = e instanceof Error ? e.message : String(e);
      // The last columns: what failed (each step and its page), and the link to the quotes page
      result.Comment = journey.failures() || result.Reason;
      result.Result_URL ||= journey.firstFailedPage() || page.url();
      result.Trace = trace ?? '';
      if (result.BI_Checks === '') { // say it, so that nobody reads the passed steps as a verified BI
        result.BI_Checks = 'NOT DONE';
        await allure.logStep('BI verification NOT DONE: the case stopped before there was a BI to check', allure.Status.SKIPPED);
      }
      // The console's summary gets the reason only (case, step, what failed); the full stack, for code problems, is in
      // the case folder's error.txt (not attached: the console would print it again).
      fs.writeFileSync(path.join(folder, 'error.txt'), e instanceof Error ? (e.stack ?? e.message) : String(e));
      const short = new Error(result.Reason);
      short.stack = `Error: ${result.Reason}`;
      throw short;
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
