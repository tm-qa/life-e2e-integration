import type { Locator, Page, Response } from '@playwright/test';
import * as text from '../core/text';
import { isTimeout, waitUntil, wholePageLoaded } from '../core/waits';

const LIST_TRIES = 4;
const PAGES = 3;

/** The lead as the leads service gives it. */
export interface Lead {
  leadId: string;
  orderId: string;
  name: string;
  vertical: string;
  stage: string;
  premium: number;
  position: number;
}

type LeadJson = Record<string, unknown>;

function field(lead: LeadJson, name: string): string {
  const value = lead[name];
  return value === undefined || value === null ? '' : String(value);
}

/** Pro dashboard, Leads: only the case's own lead (by its order id) is opened; the list has real customers too. */
export class LeadsPage {
  private readonly tries: string[] = [];

  constructor(private readonly page: Page, private readonly dashboardUrl: string) {}

  /** What the leads service answered in tries that failed (it sometimes answers 504 after 30 s). */
  failedTries(): string[] {
    return [...this.tries];
  }

  /** Opens the Leads list and finds the lead of this order (newest leads first, up to 3 pages of 10). */
  async find(orderId: string): Promise<Lead> {
    const seen: LeadJson[] = [];
    let leads = await this.firstPage();
    for (let pageNo = 1; pageNo <= PAGES; pageNo++) {
      for (const lead of leads) {
        if (field(lead, 'requestId') === orderId) {
          const premium = typeof lead.premiumDouble === 'number' ? lead.premiumDouble
            : /\d/.test(field(lead, 'premium')) ? text.digits(field(lead, 'premium')) : 0;
          return { leadId: field(lead, 'leadId'), orderId, name: field(lead, 'customerName'), vertical: field(lead, 'vertical'),
            stage: field(lead, 'leadStage'), premium: Math.round(premium), position: seen.length };
        }
        seen.push(lead);
      }
      if (pageNo === PAGES || leads.length === 0) {
        break;
      }
      leads = await this.nextPage();
    }
    throw new Error(`Order ${orderId} is not among the newest ${seen.length} leads`);
  }

  /**
   * The lead's card on the list: the one with the lead's name and premium. Expected at its place in the list, but other
   * leads made meanwhile (e.g. by cases running at the same time) move it, so the cards are looked through if needed.
   */
  async card(lead: Lead): Promise<Locator> {
    const cards = this.page.locator('.leadCard');
    const isThisLead = (shown: string) => text.key(shown).includes(text.key(lead.name))
      && (lead.premium === 0 || shown.replace(/,/g, '').includes(String(lead.premium)));
    const atPlace = cards.nth(lead.position);
    const shownAtPlace = (await atPlace.count()) > 0 ? text.squash(await atPlace.innerText()) : '';
    if (isThisLead(shownAtPlace)) {
      await atPlace.scrollIntoViewIfNeeded();
      return atPlace;
    }
    const all = (await cards.allInnerTexts()).map(text.squash);
    const index = all.findIndex(isThisLead);
    if (index < 0) {
      throw new Error(`No lead card shows ${lead.name} with premium ${lead.premium}; card ${lead.position + 1} shows '${shownAtPlace}'`);
    }
    const card = cards.nth(index);
    await card.scrollIntoViewIfNeeded();
    return card;
  }

  /** Clicks the card and waits for Lead Details; returns its text. */
  async openDetails(card: Locator): Promise<string> {
    await card.click();
    await this.page.getByText('Lead Details').first().waitFor();
    await this.viewQuotesButton().waitFor();
    await wholePageLoaded(this.page);
    return text.squash(await this.page.locator('body').innerText());
  }

  viewQuotesButton(): Locator {
    return this.page.locator("//*[self::button or self::a or @role='button'][normalize-space(.)='View Quotes']").first();
  }

  /** View Quotes; returns the page it opened (this tab or a new one). */
  async viewQuotes(): Promise<Page> {
    const context = this.page.context();
    const tabs = context.pages().length;
    const before = this.page.url();
    await this.viewQuotesButton().click();
    await waitUntil(() => context.pages().length > tabs || this.page.url() !== before, 30_000);
    const opened = context.pages().length > tabs ? context.pages()[context.pages().length - 1] : this.page;
    await opened.waitForURL('**/life-insurance/**', { timeout: 60_000 });
    return opened;
  }

  /** The dashboard asks the leads service for 10 leads; it sometimes answers 504 after 30 s, so the page is reloaded. */
  private async firstPage(): Promise<LeadJson[]> {
    for (let attempt = 1; attempt <= LIST_TRIES; attempt++) {
      try {
        const [response] = await Promise.all([
          this.page.waitForResponse((r) => r.url().includes('/api/leads/getLeads'), { timeout: 70_000 }),
          this.page.url().startsWith(this.dashboardUrl) ? this.page.reload() : this.page.goto(this.dashboardUrl),
        ]);
        if (response.status() === 200) {
          const leads = await data(response);
          await this.page.locator('.leadCard').first().waitFor();
          return leads;
        }
        this.tries.push(`HTTP ${response.status()}`);
      } catch (e) {
        if (!isTimeout(e)) {
          throw e;
        }
        this.tries.push('no answer in 70s');
      }
    }
    throw new Error(`The Leads list did not load in ${LIST_TRIES} tries: [${this.tries.join(', ')}]`);
  }

  /** Scrolling to the end of the list loads the next 10. */
  private async nextPage(): Promise<LeadJson[]> {
    try {
      const [response] = await Promise.all([
        this.page.waitForResponse((r) => r.url().includes('/api/leads/getLeads') && !r.url().includes('skip=0'), { timeout: 40_000 }),
        this.page.locator('.leadCard').last().scrollIntoViewIfNeeded(),
      ]);
      return response.status() === 200 ? await data(response) : [];
    } catch (e) {
      if (isTimeout(e)) {
        return [];
      }
      throw e;
    }
  }
}

async function data(response: Response): Promise<LeadJson[]> {
  try {
    const found = (JSON.parse(await response.text()) as { data?: LeadJson[] }).data;
    return Array.isArray(found) ? found : [];
  } catch (e) {
    throw new Error(`The leads service answered something unreadable: ${(e as Error).message}`);
  }
}
