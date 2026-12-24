import * as text from '../core/text';
import type { Quote } from '../data/quote';
import { Check, Result } from './check';

const WHERE = 'View Details';

/**
 * The premium box of the View Details page must show what the quotes page showed. One rupee of rounding is a WARN.
 * box: its lines from top to bottom, e.g. "Policy Term" -> "29 yrs", "Critical Illness Benefit" -> "₹ 527".
 */
export function verifyDetails(box: Map<string, string>, quote: Quote): Check[] {
  const checks: Check[] = [];
  if (quote.policyTerm > 0) {
    checks.push(years('Policy term', quote.policyTerm, box.get('Policy Term')));
  }
  checks.push(years('Premium payment term', quote.payTerm, box.get('Premium Payment Term')));

  let riders = 0;
  for (const rider of quote.riders) {
    const shown = [...box.entries()].find(([label]) => text.same(label, rider.name))?.[1];
    riders += rider.premium;
    if (shown !== undefined && shown === '') {
      checks.push(new Check(rider.name, '', 'listed, but the site shows no premium for it', Result.INFO, WHERE));
    } else {
      checks.push(amount(rider.name + ' premium', rider.premium, shown, 0));
    }
  }
  if (!quote.investment && allRidersHaveAPrice(box)) {
    checks.push(amount('Base premium', quote.premium - riders, box.get('Base Premium'), 0));
  }
  const total = [...box.entries()].find(([label]) => label.toLowerCase().startsWith('total premium'))?.[1];
  // Investment cards show "₹ 1.00 L" and leave the riders out of it.
  const expected = quote.investment && total !== undefined && text.digits(total) > quote.premium + quote.premiumRounding
    ? quote.premium + riders : quote.premium;
  checks.push(amount('Total premium', expected, total, quote.investment ? quote.premiumRounding : 0));
  return checks;
}

function years(field: string, expected: number, shown: string | undefined): Check {
  const same = shown !== undefined && text.digits(shown) === expected;
  return new Check(field, String(expected), shown ?? 'nothing', same ? Result.PASS : Result.FAIL, WHERE);
}

function amount(field: string, expected: number, shown: string | undefined, displayRounding: number): Check {
  if (shown === undefined || shown === '') {
    return new Check(field, String(expected), 'nothing', Result.FAIL, WHERE);
  }
  return Check.amount(field, expected, text.digits(shown), displayRounding, WHERE);
}

function allRidersHaveAPrice(box: Map<string, string>): boolean {
  let inRiders = false;
  for (const [label, value] of box) {
    if (label.toLowerCase().startsWith('total')) {
      inRiders = false;
    }
    if (inRiders && value === '') {
      return false;
    }
    inRiders ||= label.startsWith('Riders');
  }
  return true;
}
