import * as text from './text';

/**
 * The site's option for what the sheet says, written any way: the option itself in any spelling ("half yearly" =
 * "Half-Yearly"), an amount inside an option's range ("7 lakhs" -> "5 Lakh to 10 Lakh"), the same range in other words
 * ("10 Lac to 15 Lac" -> "10 Lakh - 15 Lakh"), or a part of one option only ("Self" -> "Self Employed").
 * Undefined when nothing fits, or more than one option fits a part.
 */
export function pickChoice(choices: string[], wanted: string): string | undefined {
  const exact = choices.find((c) => text.same(text.squash(c), wanted));
  if (exact !== undefined) {
    return exact;
  }
  const want = range(wanted);
  if (want !== undefined) {
    const ranges = choices.map((c) => ({ choice: c, range: range(c) }));
    const sameRange = ranges.find((r) => r.range !== undefined && r.range.lo === want.lo && r.range.hi === want.hi);
    if (sameRange !== undefined) {
      return sameRange.choice;
    }
    // An amount, or the middle of a range: the option from which it starts up to the next one's start.
    const x = want.hi === Infinity ? want.lo : (want.lo + want.hi) / 2;
    const inside = ranges.find((r) => r.range !== undefined && r.range.lo <= x && x < r.range.hi)
      ?? ranges.find((r) => r.range !== undefined && r.range.lo <= x && x <= r.range.hi);
    if (inside !== undefined) {
      return inside.choice;
    }
  }
  const key = text.key(wanted);
  if (key.length >= 3) {
    const parts = choices.filter((c) => text.key(c).includes(key) || key.includes(text.key(c)));
    if (parts.length === 1) {
      return parts[0];
    }
  }
  return undefined;
}

/** pickChoice, or an error that says what the sheet has and what the site offers instead. */
export function choose(label: string, choices: string[], wanted: string): string {
  const choice = pickChoice(choices, wanted);
  if (choice === undefined) {
    throw new Error(notOffered(label, wanted, choices));
  }
  return choice;
}

/** "Sheet has Payout Mode 'Lumpsum', the site offers only: Income" (a long list shortened). */
export function notOffered(label: string, wanted: string, choices: string[]): string {
  const offered = choices.length === 0 ? 'nothing'
    : choices.length > 12 ? `${choices[0]} ... ${choices[choices.length - 1]} (${choices.length} choices)` : choices.join(', ');
  return `Sheet has ${label} '${wanted}', the site offers only: ${offered}`;
}

export interface Range {
  lo: number;
  hi: number;
}

const NUMBER = /([0-9]+(?:\.[0-9]+)?)\s*(crores?|crs?|cr|lakhs?|lacs?|lac|lkh|l|thousands?|k)?(?![a-z])/g;

/**
 * Rupees in a text: "7 lakhs" = 7 L to 7 L, "10 Lac to 15 Lac", "5-10 Lakh" (the unit of the next number),
 * "Below 3 Lakh" = 0 to 3 L, "1 Cr+" / "Above 1 Cr" = 1 Cr and up. A bare number below 1000 is in lakhs, as in the sheet.
 */
export function range(written: string): Range | undefined {
  const s = text.squash(written).toLowerCase().replace(/[,₹]/g, '').replace(/\brs\.?/g, '');
  const found = [...s.matchAll(NUMBER)].map((m) => ({ number: Number(m[1]), unit: unit(m[2]) }));
  if (found.length === 0 || found.length > 2) {
    return undefined;
  }
  // "5 to 10 Lakh": a number without a unit takes the next one's, else the one before's.
  const values = found.map((f, i) => {
    const u = f.unit ?? found.slice(i + 1).find((n) => n.unit !== undefined)?.unit ?? found.slice(0, i).reverse().find((n) => n.unit !== undefined)?.unit;
    return u !== undefined ? Math.round(f.number * u) : f.number >= 1000 || f.number === 0 ? f.number : Math.round(f.number * 100_000);
  });
  if (/(below|less than|under|up ?to|upto|<)/.test(s)) {
    return { lo: 0, hi: values[values.length - 1] };
  }
  if (/(above|more than|over|\+|>|and more)/.test(s)) {
    return { lo: values[0], hi: Infinity };
  }
  return values.length === 2 ? { lo: Math.min(...values), hi: Math.max(...values) } : { lo: values[0], hi: values[0] };
}

function unit(word: string | undefined): number | undefined {
  if (word === undefined) {
    return undefined;
  }
  return word.startsWith('c') ? 10_000_000 : word.startsWith('l') ? 100_000 : 1_000;
}
