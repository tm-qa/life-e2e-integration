import * as text from '../core/text';
import { Insurer } from './insurer';

export const MAX_ADDONS = 3;

/** An add-on to tick; option (e.g. "20 CI Package") and cover may be empty = keep the site's default. */
export class Addon {
  constructor(readonly name: string, readonly option: string, readonly cover: string) {}

  /** As written in the sheet. */
  toString(): string {
    return this.name + (this.option === '' ? '' : ' : ' + this.option) + (this.cover === '' ? '' : ' : ' + this.cover);
  }
}

/** Extra functionality a case tests besides the normal journey (sheet column Functionality). */
export class Feature {
  static readonly SHARE_TOP_PLANS = new Feature('ShareTopPlans', 'Top Selling Plans card: Share opens WhatsApp with a link');
  static readonly SHARE_RESULT = new Feature('ShareResult', 'quotes page card: Share opens the Share Plan page; each document: shown, WhatsApp, Copy Link, Download');
  static readonly SHARE_BI = new Feature('ShareBI', 'Benefit Illustration popup: Share opens WhatsApp with a link to the BI');
  static readonly SHARE_PDP = new Feature('SharePDP', 'View Details: Share Plan opens the Share Plan page; each document: shown, WhatsApp, Copy Link, Download');
  static readonly PDP_DOWNLOAD = new Feature('PDPDownload', 'View Details: each Downloads entry (Brochure) and Download BI');
  static readonly COMPARE = new Feature('CompareFlow', 'quotes page: Compare this plan with a second one; the comparison shows this quote; its Share, Download, Customize Compare, Recommend, Differences');
  static readonly LEAD = new Feature('LeadFlow', "Pro dashboard Leads: this order's lead shows the case's name, gender, age, premium; View Quotes reopens the quotes");
  static readonly ACTIVITY_POINTS = new Feature('ActivityPoints', 'quotes page toggle: on = the plan shows its Activity Points, off = they are hidden');

  static values(): Feature[] {
    return [Feature.SHARE_TOP_PLANS, Feature.SHARE_RESULT, Feature.SHARE_BI, Feature.SHARE_PDP, Feature.PDP_DOWNLOAD,
      Feature.COMPARE, Feature.LEAD, Feature.ACTIVITY_POINTS];
  }

  private constructor(readonly sheetValue: string, readonly tested: string) {}

  toString(): string {
    return this.sheetValue;
  }
}

const FEATURE_NAMES: Record<string, Feature> = {
  sharetopplans: Feature.SHARE_TOP_PLANS, sharetopplan: Feature.SHARE_TOP_PLANS, topplans: Feature.SHARE_TOP_PLANS,
  sharetopsellingplans: Feature.SHARE_TOP_PLANS,
  shareresult: Feature.SHARE_RESULT, shareresults: Feature.SHARE_RESULT, sharequotes: Feature.SHARE_RESULT, sharequote: Feature.SHARE_RESULT,
  sharebi: Feature.SHARE_BI, sharebenefitillustration: Feature.SHARE_BI,
  sharepdp: Feature.SHARE_PDP, shareviewdetails: Feature.SHARE_PDP, sharedetails: Feature.SHARE_PDP,
  pdpdownload: Feature.PDP_DOWNLOAD, pdpdownloads: Feature.PDP_DOWNLOAD, downloadpdp: Feature.PDP_DOWNLOAD, pdpbrochure: Feature.PDP_DOWNLOAD,
  viewdetailsdownload: Feature.PDP_DOWNLOAD, viewdetailsdownloads: Feature.PDP_DOWNLOAD,
  compare: Feature.COMPARE, compareplans: Feature.COMPARE, comparison: Feature.COMPARE, sharecompare: Feature.COMPARE,
  lead: Feature.LEAD, leads: Feature.LEAD,
  activitypoints: Feature.ACTIVITY_POINTS, activitypoint: Feature.ACTIVITY_POINTS, points: Feature.ACTIVITY_POINTS,
};

const ONES = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

/** "TC_07" -> "Test Seven", "TC_21" -> "Test Twenty One", "TC_105" -> "Test One Hundred Five": letters only, as name fields want. */
export function caseName(caseId: string): string {
  const found = caseId.replace(/[^0-9]/g, '');
  if (found === '') {
    return 'Test Case';
  }
  return 'Test ' + words(Number(found.length > 6 ? found.slice(-6) : found));
}

function words(n: number): string {
  if (n < 20) {
    return ONES[n];
  }
  if (n < 100) {
    return TENS[Math.floor(n / 10)] + (n % 10 === 0 ? '' : ' ' + ONES[n % 10]);
  }
  if (n < 1000) {
    return ONES[Math.floor(n / 100)] + ' Hundred' + (n % 100 === 0 ? '' : ' ' + words(n % 100));
  }
  return words(Math.floor(n / 1000)) + ' Thousand' + (n % 1000 === 0 ? '' : ' ' + words(n % 1000));
}

/** One row of the TestCases sheet, read by column name. */
export class TestCase {
  private readonly values = new Map<string, string>();

  constructor(values: Record<string, string>) {
    for (const [column, value] of Object.entries(values)) {
      const k = text.key(column);
      const kept = ['addons', 'share', 'functionality'].includes(k) ? value.trim().replace(/\s*\r?\n\s*/g, ' | ') : value;
      this.values.set(k, text.squash(kept ?? ''));
    }
    // Each case's customer is named after it, so every lead shows which case made it: TC_07 -> "Test Seven".
    if (this.get('Name') === '') {
      this.values.set(text.key('Name'), caseName(this.get('TC_No')));
    }
    if (this.get('Proposer_Name') === '' && text.same(this.get('ProposerIsInsured'), 'No')) {
      this.values.set(text.key('Proposer_Name'), caseName(this.get('TC_No')) + ' Parent');
    }
  }

  get(column: string): string {
    return this.values.get(text.key(column)) ?? '';
  }

  has(column: string): boolean {
    return this.get(column) !== '';
  }

  /** Compares without capitals and spaces. */
  is(column: string, value: string): boolean {
    return text.same(this.get(column), value);
  }

  required(column: string): string {
    if (!this.has(column)) {
      throw new Error(`${this.id()}: column '${column}' is empty in the sheet`);
    }
    return this.get(column);
  }

  id(): string {
    return this.get('TC_No');
  }

  dateOfBirth(): Date {
    return text.date(this.required('DOB'));
  }

  /** Completed years today, which is what the site shows next to the date of birth. */
  age(): number {
    return this.ageOf('DOB');
  }

  ageOf(dateColumn: string): number {
    return text.yearsSince(text.date(this.required(dateColumn)));
  }

  /** In rupees: the amount set on the quotes page, else the profile's. */
  finalSumAssured(): number {
    return text.cover(this.has('Result_SumAssured') ? this.get('Result_SumAssured') : this.required('SumAssured'));
  }

  /** Term plans have no category question; the sheet may say "Term Insurance" or leave it empty. */
  isTerm(): boolean {
    return !this.has('Category') || this.is('Category', 'Term Insurance');
  }

  insurer(): Insurer {
    return Insurer.of(this.required('Insurer'));
  }

  /**
   * The Addons cell; empty or "None" means no add-ons.
   * One add-on is "name : option : amount", option and amount only if there are any; several stand on lines of their own.
   */
  addons(): Addon[] {
    if (this.is('Addons', 'None') || this.is('Addon1', 'None')) {
      return [];
    }
    const result: Addon[] = [];
    for (const part of this.get('Addons').split('|')) {
      if (part.trim() !== '') {
        result.push(this.addon(part.trim()));
      }
    }
    for (let i = 1; i <= MAX_ADDONS && !this.has('Addons'); i++) { // the sheet's earlier layout: three columns each
      if (this.has('Addon' + i)) {
        result.push(new Addon(this.get('Addon' + i), this.get(`Addon${i}_Option`), this.get(`Addon${i}_Cover`)));
      }
    }
    return result;
  }

  /** "name", "name : option", "name : amount" or "name : option : amount" (the option may be left empty). */
  private addon(cell: string): Addon {
    const parts = cell.split(':').map((p) => p.trim());
    const last = parts.length > 1 ? parts[parts.length - 1] : '';
    const isAmount = /^(₹|rs\.?)? ?[0-9][0-9.,]* ?(k|l|lakhs?|lacs?|cr|crores?)?$/i.test(last);
    if (parts[0] === '' || parts.length > 3 || (parts.length === 3 && last !== '' && !isAmount)) {
      throw new Error(`${this.id()}: Addons '${cell}' is not 'name : option : amount'`);
    }
    return new Addon(parts[0], parts.length === 3 || (parts.length === 2 && !isAmount) ? parts[1] : '', isAmount ? last : '');
  }

  /**
   * The Functionality column (an older sheet's Share column is read the same way): empty = only the normal journey;
   * ShareTopPlans, ShareResult, ShareBI, SharePDP, PDPDownload, CompareFlow (ShareCompare), LeadFlow, ActivityPoints, several
   * separated by ";" "," "|" or a new line, or "All" for every one. Capitals and spaces do not matter.
   */
  features(): Set<Feature> {
    const result = new Set<Feature>();
    const cell = this.has('Functionality') ? this.get('Functionality') : this.get('Share');
    for (const part of cell.split(/[;,|]/)) {
      const k = text.key(part);
      if (k === '' || k === 'no' || k === 'none') {
        continue;
      }
      if (k === 'all' || k === 'yes' || k === 'y') {
        Feature.values().forEach((f) => result.add(f));
        continue;
      }
      const feature = FEATURE_NAMES[k.replace(/(page|flow|check|checks)$/, '')];
      if (!feature) {
        throw new Error(`${this.id()}: Functionality '${part.trim()}' is not one of ${Feature.values().map((f) => f.sheetValue).join(', ')} or All`);
      }
      result.add(feature);
    }
    // In the order of the journey, whatever order the cell has.
    return new Set(Feature.values().filter((f) => result.has(f)));
  }

  toString(): string {
    return [this.id(), this.get('Insurer'), this.get('PlanName')].join(' ');
  }
}
