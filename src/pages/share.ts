import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Download, Locator, Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { isPrintedPage } from '../core/images';
import { STATUS, type Steps } from '../core/steps';
import * as text from '../core/text';
import { appears, isTimeout, waitUntil } from '../core/waits';

const WAIT_MS = 30_000;
const LINK = /https?:\/\/\S+/;
const SHARE_PLAN_ITEMS = "[id^='share-page-item-']";
const TYPES: Record<string, string> = {
  '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.html': 'text/html', '.zip': 'application/zip', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/**
 * Share and Download buttons, tested only for the pages named in the sheet's Functionality column:
 * WhatsApp (a WhatsApp tab opens with a message that has a link; the tab is closed again, nothing is sent),
 * Copy Link (a link is copied), Download (a file that is not empty is saved). A link to a Turtlemint file must open
 * that file. Each button is one check: one that does not work is noted and the others are still tried.
 */
export class ShareButtons {
  private readonly checked: string[] = [];
  private readonly problems: string[] = [];
  private problemsShown = 0;

  constructor(private readonly page: Page, private readonly folder: string, private readonly steps: Steps) {}

  /** "ok   where: what it showed" or "FAIL where: why", in the order they were tried. */
  lines(): string[] {
    return [...this.checked];
  }

  /** A share that this site gives no way to try: said in the report, not a failure. */
  async notTested(where: string, why: string): Promise<void> {
    await this.line('INFO', `${where}: NOT TESTED, ${why}`, STATUS.INFO);
  }

  /** Throws the problems found since the last call, so the step that found them fails (the journey goes on). */
  failIfBroken(): void {
    const found = this.problems.slice(this.problemsShown);
    this.problemsShown = this.problems.length;
    if (found.length > 0) {
      throw new Error('Share not working: ' + found.join('; '));
    }
  }

  // ------------------------------------------------------------------ one button

  /** WhatsApp: a tab (or this tab) opens web.whatsapp.com with a message; the message must have a link. */
  async whatsApp(where: string, click: () => Promise<void>): Promise<void> {
    await this.check(`${where} - WhatsApp`, async () => this.whatsAppShown(await this.whatsAppMessage(click)));
  }

  /** The message must have a link, and a Turtlemint link must open its file. */
  private async whatsAppShown(message: string): Promise<string> {
    const link = LINK.exec(message);
    if (!link) {
      throw new Error(`the WhatsApp message has no link: ${message}`);
    }
    return `message '${shorten(message, 90)}'${await this.opens(link[0])}`;
  }

  /** Copy Link: the clipboard then holds a link. */
  async copyLink(where: string, click: () => Promise<void>): Promise<void> {
    await this.check(`${where} - Copy Link`, async () => {
      await this.page.evaluate(() => navigator.clipboard.writeText(''));
      await click();
      let copied = '';
      const deadline = Date.now() + 10_000;
      while (!LINK.test(copied) && Date.now() < deadline) {
        await this.page.waitForTimeout(500);
        copied = String(await this.page.evaluate(() => navigator.clipboard.readText()));
      }
      const link = copied.trim();
      if (!/^https?:\/\//.test(link)) {
        throw new Error('no link was copied' + (link === '' ? '' : `, the clipboard has: ${shorten(link, 120)}`));
      }
      // A link with spaces is fine: Chrome and WhatsApp both open it (checked by hand); %20 lets it be fetched here.
      return `copied ${shorten(link, 90)}${await this.opens(link.replace(/\s/g, '%20'))}`;
    });
  }

  /** Downloads a file and returns where it was saved (also attached to the report); fails when nothing comes. */
  async downloadFile(where: string, click: () => Promise<void>): Promise<string> {
    const [download] = await Promise.all([this.page.waitForEvent('download', { timeout: WAIT_MS }), click()]);
    return this.keep(where, download);
  }

  /** A menu entry or button that either downloads a file or opens it in a new tab. */
  async downloadOrOpen(where: string, click: () => Promise<void>): Promise<void> {
    await this.check(where, async () => {
      const before = new Set(this.page.context().pages());
      const downloads: Download[] = [];
      const listener = (d: Download) => downloads.push(d);
      this.page.on('download', listener);
      try {
        await click();
        const deadline = Date.now() + WAIT_MS;
        while (Date.now() < deadline) {
          if (downloads.length > 0) {
            return describe(await this.keep(where, downloads[0]));
          }
          for (const tab of this.page.context().pages()) {
            if (!before.has(tab) && tab.url() !== 'about:blank') {
              await tab.waitForLoadState();
              const url = tab.url();
              await tab.close();
              return `opened in a new tab: ${shorten(url, 90)}${await this.opens(url)}`;
            }
          }
          await this.page.waitForTimeout(500);
        }
        throw new Error(`nothing was downloaded or opened in ${WAIT_MS / 1000}s`);
      } finally {
        this.page.off('download', listener);
      }
    });
  }

  // ------------------------------------------------------------------ the Share Plan page

  /**
   * The Share Plan page that a quote card's or View Details' "Share Plan" opens. Returns its documents
   * (One Pager, Brochure, Benefit Illustration...). Fails when the page does not load.
   */
  async openSharePlan(click: () => Promise<void>): Promise<string[]> {
    await click();
    await this.page.waitForURL('**/share-plan/**', { timeout: WAIT_MS });
    const items = this.page.locator(SHARE_PLAN_ITEMS);
    const error = this.page.getByText('Unable to load the Share Plan page');
    try {
      await waitUntil(async () => (await items.count()) > 0 || (await error.count()) > 0, 60_000);
    } catch {
      throw new Error('Share Plan page did not load: after 60s it still shows only the loading circle (no documents, no error message)');
    }
    if ((await error.count()) > 0) {
      throw new Error(`Share Plan page: ${text.squash(await error.first().innerText())}`);
    }
    return (await items.allInnerTexts()).map(text.squash);
  }

  /** Shows one document of the Share Plan page, then tries its WhatsApp, Copy Link and Download. */
  async sharePlanDocument(where: string, document: string): Promise<void> {
    const name = `${where} - ${document}`;
    await this.check(`${name} - shown`, async () => {
      await this.page.locator(SHARE_PLAN_ITEMS).filter({ hasText: document }).first().click();
      const viewer = this.page.locator('main iframe').first();
      await waitUntil(async () => {
        const src = await viewer.getAttribute('src');
        return src !== null && src.trim() !== '' && src !== 'null';
      }, WAIT_MS);
      const src = (await viewer.getAttribute('src')) ?? '';
      await this.waitUntilDrawn(viewer);
      return 'in the viewer' + (src.startsWith('http') ? `: ${shorten(src, 90)}` : '');
    });
    await this.whatsApp(name, () => this.page.locator('#WhatsApp-action-id').click());
    await this.copyLink(name, () => this.page.locator('#CopyLink-action-id').click());
    await this.downloadOrOpen(`${name} - Download`, () => this.page.locator('#Download-action-id').click());
  }

  /**
   * A Share button that either opens WhatsApp straight away or shows a list of share options (WhatsApp, Copy Link,
   * Download; Email is left alone): each option shown is tried, opening the list again when needed.
   */
  async shareAnyKind(where: string, openShare: () => Promise<void>): Promise<void> {
    const before = new Set(this.page.context().pages());
    const here = this.page.url();
    await openShare();
    const url = await this.whatsAppOpened(before, here, 8_000);
    if (url !== null) {
      await this.check(`${where} - WhatsApp`, () => this.whatsAppShown(message(url)));
      return;
    }
    const popup = this.page.locator('.ant-modal-content:visible, .ant-popover:visible, .ant-dropdown:visible, .ant-drawer-content:visible').last();
    const options: string[] = [];
    for (const option of ['WhatsApp', 'Copy Link', 'Download', 'Email']) {
      if ((await popup.count()) > 0 && (await popup.getByText(option).count()) > 0) {
        options.push(option);
      }
    }
    if (options.length === 0) {
      await this.check(where, async () => {
        throw new Error('Share opened neither WhatsApp nor a list of share options');
      });
      return;
    }
    this.checked.push(`     ${where} - options shown: [${options.join(', ')}]`);
    for (const option of options) {
      const click = async () => {
        if ((await popup.count()) === 0 || !(await popup.isVisible())) {
          await openShare();
        }
        await popup.getByText(option).first().click();
      };
      if (option === 'WhatsApp') {
        await this.whatsApp(where, click);
      } else if (option === 'Copy Link') {
        await this.copyLink(where, click);
      } else if (option === 'Download') {
        await this.downloadOrOpen(`${where} - Download`, click);
      } else {
        this.checked.push(`     ${where} - ${option}: not tried (it would send an email)`);
      }
    }
    await this.close(popup);
  }

  // ------------------------------------------------------------------ helpers

  /** Each check is a line here and in the report: green ok, red FAIL. */
  private async check(where: string, action: () => Promise<string>): Promise<void> {
    try {
      const shown = await action();
      await this.line('ok  ', where + (shown === '' ? '' : `: ${shown}`), STATUS.PASS);
    } catch (e) {
      const why = reason(e);
      await this.line('FAIL', `${where}: ${why}`, STATUS.FAIL);
      this.problems.push(`${where}: ${why}`);
    } finally {
      await this.closeOtherTabs();
    }
  }

  private async line(result: string, value: string, status: (typeof STATUS)[keyof typeof STATUS]): Promise<void> {
    this.checked.push(`${result} ${value}`);
    await this.steps.line(`${result} ${value}`, status);
  }

  /** Clicks and returns the text of the WhatsApp message that opens. A WhatsApp tab is closed; this tab is brought back. */
  private async whatsAppMessage(click: () => Promise<void>): Promise<string> {
    const before = new Set(this.page.context().pages());
    const here = this.page.url();
    await click();
    const url = await this.whatsAppOpened(before, here, WAIT_MS);
    if (url === null) {
      throw new Error(`WhatsApp did not open in ${WAIT_MS / 1000}s`);
    }
    return message(url);
  }

  /** The address of a WhatsApp tab (or this tab) opened since before, or null after waitMs. Closes it / comes back. */
  private async whatsAppOpened(before: Set<Page>, here: string, waitMs: number): Promise<string | null> {
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      for (const tab of this.page.context().pages()) {
        if (!before.has(tab) && isWhatsApp(tab.url())) {
          const url = tab.url();
          await tab.close();
          return url;
        }
      }
      if (isWhatsApp(this.page.url())) {
        const url = this.page.url();
        await this.page.goto(here);
        return url;
      }
      await this.page.waitForTimeout(500);
    }
    return null;
  }

  /** Closes a share popup with its own close button (Escape does not close every one), so it does not cover the page. */
  private async close(popup: Locator): Promise<void> {
    if ((await popup.count()) === 0 || !(await popup.isVisible())) {
      return;
    }
    const closeButton = popup.locator('.ant-modal-close');
    if ((await closeButton.count()) > 0) {
      await closeButton.first().click();
    } else {
      await this.page.keyboard.press('Escape');
    }
    await waitUntil(async () => (await popup.count()) === 0 || !(await popup.isVisible()), 10_000);
  }

  /** A Turtlemint file link must open the file; other links (e.g. YouTube) are only noted. */
  private async opens(link: string): Promise<string> {
    let host = '';
    try {
      host = new URL(link.replace(/[)\].,]+$/, '')).host;
    } catch {
      return '';
    }
    if (!(host.includes('turtlemint') || link.includes('mintpro'))) { // not YouTube and the like
      return '';
    }
    const response = await this.page.request.get(link, { timeout: WAIT_MS });
    const body = await response.body();
    if (response.status() !== 200 || body.length === 0) {
      throw new Error(`the link ${shorten(link, 90)} does not open a file: HTTP ${response.status()}, ${body.length} bytes`);
    }
    return `, the link opens a ${kind(body)} of ${kb(body.length)}`;
  }

  private async keep(where: string, download: Download): Promise<string> {
    const failure = await download.failure();
    if (failure !== null) {
      throw new Error(`the download failed: ${failure}`);
    }
    const name = download.suggestedFilename();
    const file = path.join(this.folder, `Share - ${where.replace(/[^A-Za-z0-9 ._-]/g, '_')} - ${name}`);
    await download.saveAs(file);
    const body = fs.readFileSync(file);
    if (body.length === 0) {
      throw new Error(`${name} is empty`);
    }
    await this.steps.file(`${where} - ${name}`, TYPES[path.extname(name).toLowerCase()] ?? 'application/octet-stream', body);
    return file;
  }

  /** The PDF viewer is Chrome's own: wait (at most 20 s) until it shows a printed page, so the picture is not blank. */
  private async waitUntilDrawn(viewer: Locator): Promise<void> {
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      try {
        if (isPrintedPage(PNG.sync.read(await viewer.screenshot()))) {
          return;
        }
      } catch {
        // not on the screen yet
      }
      await this.page.waitForTimeout(1_000);
    }
  }

  private async closeOtherTabs(): Promise<void> {
    for (const tab of this.page.context().pages()) {
      if (tab !== this.page) {
        await tab.close();
      }
    }
    await this.page.bringToFront();
  }
}

/** The first line that says something, without Playwright's call log. */
function reason(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  return message.split('\n').map((l) => l.trim()).find((l) => l !== '' && !l.startsWith('Call log')) ?? (isTimeout(e) ? 'timeout' : 'error');
}

function isWhatsApp(url: string): boolean {
  return url.includes('whatsapp.com') || url.includes('wa.me');
}

/** The decoded text= of a WhatsApp share address. */
function message(url: string): string {
  const found = /[?&]text=([^&]*)/.exec(url);
  if (!found) {
    return url;
  }
  try {
    return decodeURIComponent(found[1]).trim(); // a + stays a plus, as the site writes it
  } catch {
    return found[1];
  }
}

function describe(file: string): string {
  const body = fs.readFileSync(file);
  return `saved ${path.basename(file)} (${kind(body)}, ${kb(body.length)})`;
}

function kind(body: Buffer): string {
  const start = body.subarray(0, 8).toString('latin1');
  const lower = start.toLowerCase();
  return start.startsWith('%PDF') ? 'PDF' : lower.startsWith('<!doc') || lower.startsWith('<html') ? 'web page'
    : start.startsWith('\u0089PNG') ? 'PNG picture' : start.startsWith('\u00ff\u00d8') ? 'JPEG picture'
      : start.startsWith('PK') ? 'zip / Office file' : 'file';
}

function kb(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function shorten(value: string, max: number): string {
  const flat = text.squash(value);
  return flat.length <= max ? flat : flat.slice(0, max) + '...';
}

/** Waits for a button and says whether it is there. */
export function present(button: Locator): Promise<boolean> {
  return appears(button, 10_000);
}
