import type { Page } from '@playwright/test';
import { waitUntil } from '../core/waits';

/** Turtlemint Pro login with mobile number and OTP, up to the opened Life vertical. */
export class LoginPage {
  constructor(private readonly page: Page) {}

  /** Returns the page that shows the Life home (the site may open it in a new tab). */
  async loginAndOpenLife(loginUrl: string, mobile: string, otp: string): Promise<Page> {
    const page = this.page;
    await page.goto(loginUrl);
    await page.locator('input[name=mobileNumber]').fill(mobile);
    await page.locator("button:has-text('GET OTP')").click();
    await page.locator('input.OTPInput').pressSequentially(otp);
    await page.locator("button:has-text('Verify OTP')").click();

    const sell = page.locator("//span[text()='Sell']").first();
    await sell.waitFor({ timeout: 45_000 });
    // The dashboard shows a full-page backdrop for a moment after login.
    await waitUntil(async () => (await page.locator('.full-paage-backdrop:visible').count()) === 0);
    await sell.click();
    // The tile is 'Life Insurance' on prod and sanity, 'Life' on batman.
    const tile = (name: string) => page.locator(`//*[self::p or self::span or self::a][normalize-space(.)='${name}']`).first();
    await tile('Life Insurance').or(tile('Life')).first().waitFor();
    await ((await tile('Life Insurance').count()) > 0 ? tile('Life Insurance') : tile('Life')).click();

    await waitUntil(() => this.lifePage() !== undefined, 45_000, 'The Life Insurance page did not open');
    return this.lifePage()!;
  }

  private lifePage(): Page | undefined {
    return this.page.context().pages().find((p) => {
      try {
        return new URL(p.url()).pathname.startsWith('/life-insurance/');
      } catch {
        return false;
      }
    });
  }
}
