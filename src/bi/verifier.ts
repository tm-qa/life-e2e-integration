import * as text from '../core/text';
import type { Rider } from '../data/quote';
import { Check, Result } from './check';
import { labelsOf, RIDERS } from './labels';

/**
 * What the BI must show. frequency is the site's word (Yearly, Half-Yearly...).
 * proposerAge: 0 when the insured is the proposer; otherwise the BI prints both ages.
 * tobacco null: not asked for this kind of plan. sumAssured 0: not in the sheet, so only reported.
 * ridersOnTop: riders' premiums not included in premium (investment plans; insurers print it with or without them).
 */
export interface Expected {
  names: string[];
  age: number;
  proposerAge: number;
  gender: string;
  tobacco: boolean | null;
  plan: string;
  option: string;
  sumAssured: number;
  policyTerm: number;
  payTerm: number;
  frequency: string;
  premium: number;
  ridersOnTop: number;
  riders: Rider[];
}

/** Regex-safe copy of a text. */
export function escape(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

/**
 * Checks the BI against what was entered and quoted. Name, age, payment frequency, policy term (PT), premium payment
 * term (PPT), sum assured, premium and each rider's name, amount and premium must be the same, everywhere the BI prints
 * them: another value FAILs, and so does a value that is not found. Each insurer words its BI differently: see labels.ts.
 * WARN is only used where insurers differ in wording (plan option) or print nothing (HDFC: gender).
 */
export class BiVerifier {
  private readonly text: string;
  private readonly checks: Check[] = [];

  constructor(pdfText: string) {
    // "1,00,00,000" -> "10000000"; spaces are squeezed but line breaks are kept.
    this.text = pdfText.replace(/\u00a0/g, ' ').replace(/(?<=\d) ?,(?=\d)/g, '').replace(/[ \t]+/g, ' ');
  }

  verify(e: Expected): Check[] {
    this.checks.length = 0;
    for (const name of e.names) {
      this.name(name);
    }
    this.contains('Plan name', e.plan, Result.FAIL);
    // The site adds words the insurer does not print: "Life Plus : With Accidental Death Benefit" is "Life Plus".
    if (e.option !== '') { // a plan without options has none to look for
      this.contains('Plan option', e.option.split(':')[0].trim(), Result.WARN);
    }
    this.labelled('Age', String(e.age), e.proposerAge > 0 ? String(e.proposerAge) : '');
    this.labelled('Gender', e.gender.toLowerCase(), e.proposerAge > 0 ? 'any' : '');
    if (e.tobacco !== null) {
      this.labelled('Tobacco', e.tobacco ? 'yes' : 'no', '');
    }
    this.labelled('Policy term', String(e.policyTerm), '');
    this.labelled('Premium payment term', String(e.payTerm), '');
    this.labelled('Payment frequency', frequency(e.frequency), '');
    if (e.sumAssured > 0) {
      // A rider's own document in the PDF prints the rider's sum assured under the same words.
      this.labelled('Sum assured', String(e.sumAssured), ...e.riders.map((r) => String(r.cover)));
    } else {
      this.inform('Sum assured');
    }
    this.premium(e.premium, e.ridersOnTop);
    this.inform('Premium from year 2');
    e.riders.forEach((r) => this.rider(r));
    return [...this.checks];
  }

  private contains(field: string, expected: string, ifMissing: Result): void {
    const found = letters(this.text).includes(letters(expected));
    this.checks.push(new Check(field, expected, found ? expected : 'no such text', found ? Result.PASS : ifMissing));
  }

  /** The whole name, not part of a longer one; capitals, line breaks and a title such as "Mr." do not matter. */
  private name(expected: string): void {
    const found = new RegExp(`(?<!\\p{L})${words(expected, '\\s+')}(?!\\p{L})`, 'iu').test(this.text);
    this.checks.push(new Check('Name', expected, found ? expected : 'no such name', found ? Result.PASS : Result.FAIL));
  }

  /** Every place where the BI prints this field must have the expected value (or the other person's, if allowed). */
  private labelled(field: string, expected: string, ...alsoAllowed: string[]): void {
    const found = this.values(field);
    const ok = found.has(expected) && [...found].every((v) => v === expected || alsoAllowed.includes(v) || alsoAllowed.includes('any'));
    this.checks.push(new Check(field, expected, found.size === 0 ? 'no known label (add it in labels.ts)' : [...found].join(' / '),
      ok ? Result.PASS : found.size === 0 && field === 'Gender' ? Result.WARN : Result.FAIL));
  }

  private values(field: string): Set<string> {
    const found = new Set<string>();
    for (const label of labelsOf(field)) {
      for (const match of this.text.matchAll(label)) {
        found.add(normalize(field, match[1]));
      }
    }
    return found;
  }

  /** The first year's instalment, which is what the site quotes; it rounds, so one rupee more or less is the same. */
  private premium(expected: number, ridersOnTop: number): void {
    const found = [...this.values('Premium')][0] ?? '';
    if (found === '') {
      this.checks.push(new Check('Premium', String(expected), 'no known label (add it in labels.ts)', Result.FAIL));
    } else {
      const withRiders = ridersOnTop > 0 && near(found, expected + ridersOnTop, 1);
      this.checks.push(Check.amount('Premium', withRiders ? expected + ridersOnTop : expected, Number(found), 0, 'BI'));
    }
  }

  private rider(r: Rider): void {
    const name = words(r.name, '\\W*');
    let cover = '';
    let premium = '';
    for (const label of RIDERS) {
      if (cover === '' && label.site.test(r.name)) {
        cover = this.first(label.cover.replace('{name}', name));
        premium = cover === '' ? '' : this.first(label.premium.replace('{cover}', escape(cover)));
      }
    }
    const missing = 'not found (if the BI has it, add its row to RIDERS in labels.ts)';
    this.checks.push(new Check('Rider name', r.name, cover === '' ? missing : r.name, cover === '' ? Result.FAIL : Result.PASS));
    if (r.cover > 0) {
      this.checks.push(new Check('Rider amount', String(r.cover), cover === '' ? missing : cover,
        near(cover, r.cover, r.coverRounding) ? Result.PASS : Result.FAIL));
    } else {
      this.checks.push(new Check('Rider amount', '', (cover === '' ? missing : cover) + ' (the site shows no amount to compare)', Result.INFO));
    }
    this.checks.push(/^\d+$/.test(premium) ? Check.amount('Rider premium', r.premium, Number(premium), 0, 'BI')
      : new Check('Rider premium', String(r.premium), missing, Result.FAIL));
  }

  private first(regex: string): string {
    return new RegExp(regex, 'i').exec(this.text)?.[1] ?? '';
  }

  /** Only reported: the site does not show this value, so there is nothing to compare it with. */
  private inform(field: string): void {
    for (const label of labelsOf(field)) {
      const match = [...this.text.matchAll(label)][0];
      if (match) {
        this.checks.push(new Check(field, '', match[1], Result.INFO));
        return;
      }
    }
  }
}

function near(found: string, expected: number, tolerance: number): boolean {
  return /^\d+$/.test(found) && Math.abs(Number(found) - expected) <= tolerance;
}

/** Regex for these words in this order, whatever stands between them. */
function words(value: string, between: string): string {
  return value.trim().split(/[^\p{L}\p{N}]+/u).filter((w) => w !== '').map(escape).join(between);
}

function normalize(field: string, value: string): string {
  const v = text.squash(value).toLowerCase();
  if (field === 'Tobacco') {
    return v.startsWith('non') ? 'no' : v === 'smoker' ? 'yes' : v;
  }
  return field === 'Payment frequency' ? frequency(v) : v;
}

export function frequency(value: string): string {
  const v = letters(value);
  if (v.startsWith('half') || v.startsWith('semi')) {
    return 'half-yearly';
  }
  if (v.startsWith('annual') || v.startsWith('yearly')) {
    return 'yearly';
  }
  return v.startsWith('month') ? 'monthly' : v.startsWith('quarter') ? 'quarterly' : v.startsWith('single') ? 'single' : v;
}

function letters(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}
