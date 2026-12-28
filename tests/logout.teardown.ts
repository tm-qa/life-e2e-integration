import * as fs from 'node:fs';
import * as path from 'node:path';
import { test as teardown } from '@playwright/test';
import { LOGIN_STATE, RUN_FOLDER } from '../src/core/browser';
import { rebuildResults } from '../src/data/sheet';

/** After every case: results.xlsx once more with all of them, and the saved login is not kept. */
teardown('forget login', async () => {
  await rebuildResults(RUN_FOLDER);
  console.log(`Results: ${path.resolve(RUN_FOLDER)}`);
  fs.rmSync(LOGIN_STATE, { force: true });
});
