import * as os from 'node:os';
import { defineConfig } from '@playwright/test';
import { settings } from './src/config/settings';

/**
 * Two projects: "life" runs the sheet's cases on the site (one at a time, in the installed Chrome), "offline" runs the
 * checks that need no browser (sheet values, BI texts, PDF reading, pictures).
 *
 * Settings come from environment variables or config/local.properties: insurer (one, several or all), case, workers, input, headless, env, slowMo,
 * browser (chrome = installed Google Chrome, chromium = Playwright's own, for servers), quoteTimeout, biTimeout, biTries.
 */

// One folder per run, made once here: Playwright starts its workers with this process's environment.
if (!process.env.LIFE_RUN_FOLDER) {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  process.env.LIFE_RUN_FOLDER = `output/${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
    + `_${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}`;
}

const headless = settings.headless();
const browser = settings.get('browser', 'chrome').toLowerCase();
const args = headless ? [] : ['--start-maximized'];
if (os.platform() === 'linux') {
  // Linux servers (Jenkins): no sandbox for a service user, small /dev/shm in containers, no GPU.
  args.push('--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu');
}

/** On Jenkins, without a "workers" setting: 4 cases at once with 8+ processors, 2 with 4-7, else 1. */
function serverWorkers(): number {
  const cpus = os.cpus().length;
  const workers = cpus >= 8 ? 4 : cpus >= 4 ? 2 : 1;
  if (process.env.TEST_WORKER_INDEX === undefined) { // once, not again in every worker
    console.log(`Cases at the same time: ${workers} (processors: ${cpus}, memory: ${Math.round(os.totalmem() / 2 ** 30)} GB)`);
  }
  return workers;
}

const use = {
  // chromium = Playwright's full Chromium (its new headless mode keeps the PDF viewer the BI needs; the small
  // "headless shell" has none).
  channel: browser === 'chromium' ? 'chromium' : browser,
  headless,
  launchOptions: { slowMo: settings.number('slowMo', 0), args },
};

export default defineConfig({
  testDir: 'tests',
  // Cases at the same time (setting "workers", default 1): they all use the one login of the run. On a visible run each
  // opens its own window; on Jenkins (headless) 3-4 cut the time by as much.
  fullyParallel: true,
  workers: settings.number('workers', process.env.JENKINS_URL ? serverWorkers() : 1),
  retries: 0,
  timeout: 60 * 60_000, // a case with every functionality takes about 15 minutes
  reporter: [['list'], ['allure-playwright', { resultsDir: settings.get('allure.results.directory', 'allure-results'), detail: false }]],
  outputDir: 'test-results',
  projects: [
    { name: 'login', testMatch: 'login.setup.ts', teardown: 'logout', use },
    { name: 'logout', testMatch: 'logout.teardown.ts' },
    // Every case uses the one login of the run.
    { name: 'life', testMatch: 'life.spec.ts', dependencies: ['login'], use },
    {
      name: 'offline',
      testMatch: 'offline/**/*.spec.ts',
      timeout: 60_000,
    },
  ],
});
