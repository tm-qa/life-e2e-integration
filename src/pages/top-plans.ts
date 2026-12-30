import type { Locator, Page } from '@playwright/test';
import * as text from '../core/text';
import { isTimeout, waitUntil, wholePageLoaded } from '../core/waits';
import type { Insurer } from '../data/insurer';

interface TopPlan {
  name?: string;
  productName?: string;
  productId?: string;
  insurerCode?: string;
}

const PLAN_LIST_TIMEOUT_MS = 90_000;

/**
 * Life home -> Top Selling Plans -> View Details -> Get Quotes -> "What are you looking for?". Where the site does not list
 * the plan (a test server's list can be empty), startFreshJourney opens that last question directly.
 */
export class TopPlansPage {
  private categoryAsked = false;
  private planCard!: Locator;
  /** Why openTopPlans did not find the plan; empty when it did. */
  notListed = '';

  constructor(private readonly page: Page) {}

  /** Opens Top Selling Plans, finds this insurer's plan and returns its product code, by which the quotes page knows it; '' = not listed. */
  async openTopPlans(lifeHomeUrl: string, insurer: Insurer, planName: string, sheetCode: string): Promise<string> {
    const page = this.page;
    await page.goto(lifeHomeUrl);
    const [response] = await Promise.all([
      // The plan list can take over 20 s on prod (22 s measured on 24 Dec 2026).
      page.waitForResponse((r) => r.url().includes('/product-variants') && r.url().includes('top-plans'), { timeout: PLAN_LIST_TIMEOUT_MS }),
      // The Life home page itself can be slow when several cases start at once: its card gets the same time.
      page.locator("//p[contains(@class,'cardTitle')][normalize-space(.)='Top Selling Plans']").click({ timeout: PLAN_LIST_TIMEOUT_MS }),
    ]);
    await page.waitForURL('**/seemore**');
    // Asked again instead of reading this response: the browser drops its body when the page changes meanwhile.
    const found = findTopPlan(await (await page.request.get(response.url(), { timeout: PLAN_LIST_TIMEOUT_MS })).text(), insurer, planName, sheetCode);
    if (typeof found === 'string') {
      this.notListed = found;
      await wholePageLoaded(page);
      return '';
    }
    const plan = found;
    this.planCard = page.locator(`//div[contains(@class,'planCard')][.//div[contains(@class,'planName')][normalize-space(.)=${text.xpath(plan.name ?? '')}]]`).first();
    await this.planCard.waitFor();
    await wholePageLoaded(page);
    return plan.productId ?? '';
  }

  /** The plan card's Share (it opens WhatsApp straight away). */
  shareButton(): Locator {
    return this.planCard.locator("xpath=.//button[contains(normalize-space(.),'Share')]").first();
  }

  /** View Details of the plan found by openTopPlans. */
  async openDetails(productCode: string): Promise<void> {
    await this.planCard.locator("xpath=.//a[normalize-space(.)='View Details']").click();
    await this.page.waitForURL('**/product-details/' + productCode);
    await this.page.locator("//*[normalize-space(text())='Get Quotes']").first().waitFor();
    await wholePageLoaded(this.page);
  }

  /**
   * Get Quotes; plans sold under several categories then ask for one, others go straight to their profile.
   * The category is only chosen here, leaveCategory goes on: in between it can be photographed.
   */
  async getQuotes(category: string): Promise<void> {
    const page = this.page;
    await page.locator("//*[normalize-space(text())='Get Quotes']").first().click();
    await page.waitForURL('**/profile/**');
    await page.locator("[class*='slideHeader']").first().waitFor();
    await wholePageLoaded(page);
    this.categoryAsked = page.url().includes('selectCategory'); // remembered: choosing one already changes the address
    if (!this.categoryAsked) {
      return;
    }
    await this.chooseCategory(category);
  }

  /** The normal journey, without a plan: "What are you looking for?" opened by its address, and the category chosen. */
  async startFreshJourney(lifeHomeUrl: string, category: string): Promise<void> {
    await this.page.goto(lifeHomeUrl.replace(/\/life$/, '/profile/selectCategory'));
    await wholePageLoaded(this.page);
    this.categoryAsked = true;
    await this.chooseCategory(category);
  }

  private async chooseCategory(category: string): Promise<void> {
    const page = this.page;
    const options = page.locator("//div[contains(@class,'slideWrapper')]//label/span[normalize-space(.)!='']");
    await options.first().waitFor();
    const wanted = page.locator(`//div[contains(@class,'slideWrapper')]//label[span[${text.xpathSame('.', category)}]]`);
    if (category === '' || (await wanted.count()) === 0) {
      throw new Error(`Category '${category}' is not offered. Categories: [${(await options.allInnerTexts()).join(', ')}]`);
    }
    await wanted.click();
  }

  async leaveCategory(): Promise<void> {
    if (!this.categoryAsked) {
      return;
    }
    // Wait for the next heading and press Next again if needed.
    const question = this.page.locator("[class*='slideHeader']").first();
    const asked = await question.innerText();
    for (let attempt = 1; attempt <= 3; attempt++) {
      await this.page.locator("//button[normalize-space(.)='Next']").click();
      try {
        await waitUntil(async () => (await question.count()) > 0 && (await question.innerText()) !== asked, 7_000);
        return;
      } catch (e) {
        if (!isTimeout(e)) {
          throw e;
        } // still the same question
      }
    }
    throw new Error(`The site does not go on after '${asked}'`);
  }
}

/** The plan, or why it is not there. The name may be "Sanchay Plus", the card's "HDFC Life Sanchay Plus", or the product code; sheetCode (column ProductCode) goes first. */
export function findTopPlan(json: string, insurer: Insurer, planName: string, sheetCode = ''): TopPlan | string {
  let plans: TopPlan[];
  try {
    const answer = JSON.parse(json) as { data?: TopPlan[]; message?: string };
    plans = answer.data ?? [];
    if (plans.length === 0) {
      return `Top Selling Plans is empty${answer.message ? ` ('${answer.message}')` : ''}`;
    }
  } catch (e) {
    return `Top plans list is not readable: ${(e as Error).message}`;
  }
  const byCode = plans.find((plan) => sheetCode !== '' && plan.insurerCode === insurer.name && text.same(plan.productId ?? '', sheetCode));
  if (byCode) {
    return byCode;
  }
  const names: string[] = [];
  for (const plan of plans) {
    if (plan.insurerCode !== insurer.name) {
      continue;
    }
    for (const field of [plan.productName, plan.name, plan.productId]) {
      if (text.same(field ?? '', planName)) {
        return plan;
      }
    }
    names.push(plan.productName ?? '');
  }
  return `Sheet has PlanName '${planName}', Top Selling Plans has for ${insurer} only: ${names.join(', ') || 'no plans'}`;
}
