import * as fs from 'node:fs';
import { test as teardown } from '@playwright/test';
import { LOGIN_STATE } from '../src/core/browser';

/** The saved login is not kept after the run. */
teardown('forget login', () => {
  fs.rmSync(LOGIN_STATE, { force: true });
});
