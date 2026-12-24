import * as fs from 'node:fs';
import { test as setup } from '@playwright/test';
import { settings } from '../src/config/settings';
import { LOGIN_STATE, newContext, RUN_FOLDER } from '../src/core/browser';
import { LoginPage } from '../src/pages/login';

/** One login for the whole run: every case (of every insurer) starts from this saved session. */
setup('login', async ({ browser }) => {
  const context = await newContext(browser);
  try {
    const page = await context.newPage();
    const life = await new LoginPage(page).loginAndOpenLife(settings.loginUrl(), settings.required('LIFE_USERNAME'), settings.required('LIFE_OTP'));
    await life.locator('text=Get Quotes & BI for').waitFor();
    fs.mkdirSync(RUN_FOLDER, { recursive: true });
    await context.storageState({ path: LOGIN_STATE });
  } finally {
    await context.close();
  }
});
