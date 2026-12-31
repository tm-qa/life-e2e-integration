/** Small text helpers shared by the pages and the BI checks. */

/** "₹  16,502" -> 16502, "₹ 31.084" -> 31 (paise are left out, as rupees() does); fails when there are no digits. */
export function digits(text: string): number {
  const found = text.replace(/(\d)\.\d+/g, '$1').replace(/[^0-9]/g, '');
  if (found === '') {
    throw new Error(`No number in '${text}'`);
  }
  return Number(found);
}

/** number * unit for a decimal written as text, without floating point slips ("1.15" crore = 11500000, not 11499999). */
function scaled(decimal: string, unit: number): number {
  const [whole, fraction = ''] = decimal.split('.');
  const big = BigInt(whole === '' ? '0' : whole) * BigInt(unit)
    + (fraction === '' ? 0n : (BigInt(fraction) * BigInt(unit)) / 10n ** BigInt(fraction.length));
  return Number(big);
}

/** Rupees from what people type or the site shows: "₹1.05 Crs", "50 Lakhs", "₹ 1.00 Cr", "₹ 5.00 L", "₹ 50.00 K", "10000000". */
export function rupees(text: string): number {
  const value = text.replace(/[,₹\s\u00a0]/g, '').toLowerCase().replace(/^(rs\.?|inr)/, '');
  const parts = /^([0-9]+(?:\.[0-9]+)?)\s*(cr|l|k)?[a-z]*$/.exec(value);
  if (!parts) {
    throw new Error(`Not an amount: '${text}'`);
  }
  const unit = parts[2] === undefined ? 1 : parts[2] === 'cr' ? 10_000_000 : parts[2] === 'l' ? 100_000 : 1_000;
  return scaled(parts[1], unit);
}

/**
 * A cover amount from the sheet (SumAssured, Result_SumAssured): a bare number up to 20 is in crores ("2" = ₹2 Crs),
 * a bare number below 1000 is in lakhs ("50" = ₹50 Lakhs); anything with a unit, or 1000 and above, as written.
 */
export function cover(text: string): number {
  return sheetAmount(text, true);
}

/** Any other amount from the sheet (InvestmentAmount, ExistingCover, add-on cover): a bare number below 1000 is in lakhs. */
export function amount(text: string): number {
  return sheetAmount(text, false);
}

function sheetAmount(text: string, isCover: boolean): number {
  const value = text.replace(/[,₹\s\u00a0]/g, '');
  if (!/^[0-9]+(\.[0-9]+)?$/.test(value)) {
    return rupees(text);
  }
  const number = Number(value);
  if (number === 0 || number >= 1000) {
    return Math.trunc(number);
  }
  return scaled(value, isCover && number <= 20 ? 10_000_000 : 100_000);
}

/** How far a shown amount can be from the real one: the site prints lakhs and crores with two decimals. */
export function rounding(shown: string): number {
  const unit = shown.replace(/[^A-Za-z]/g, '').toUpperCase();
  return unit.startsWith('CR') ? 100_000 : unit.startsWith('L') ? 1_000 : unit.startsWith('K') ? 10 : 1;
}

export function squash(text: string): string {
  return text.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Characters that make no difference between the sheet and the site: spaces, hyphens and the rupee sign. */
const IGNORED = ' \u00a0\t\r\n-\u2013₹';
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** " HALF  yearly" and "Half-Yearly" have the same key. */
export function key(text: string): string {
  let result = '';
  for (const c of text) {
    if (!IGNORED.includes(c)) {
      result += c.toLowerCase();
    }
  }
  return result;
}

/** Does the site's text mean the sheet's value? Ignores capitals and spaces; "10" is also "10 years" or "10 lakhs". */
export function same(shown: string, wanted: string): boolean {
  return keys(wanted).includes(key(shown));
}

/** The same comparison as an XPath condition: [xpathSame(".", "half yearly")]. */
export function xpathSame(node: string, wanted: string): string {
  const shown = `translate(${node},'${UPPER}${IGNORED}','${UPPER.toLowerCase()}')`;
  // One test however many spellings there are: is "|shown|" inside "|key1|key2|...|"?
  const all = '|' + keys(wanted).filter((k) => !k.includes('|')).join('|') + '|';
  return `contains(${xpath(all)},concat('|',${shown},'|'))`;
}

/** Spellings of one unit: the sheet may use any of them, the site shows one. */
const UNITS: string[][] = [
  ['year', 'years', 'yr', 'yrs'],
  ['lakh', 'lakhs', 'lac', 'lacs', 'l'],
  ['cr', 'crs', 'crore', 'crores'],
  ['%', '@%'],
];

/**
 * What the site may show for a sheet value. A bare number may be years, lakhs, crores or a percentage
 * ("2" finds "₹2 Crs", "8" finds "@ 8%"); a number with a unit finds every spelling of that unit only.
 */
function keys(wanted: string): string[] {
  const k = key(wanted);
  const parts = /^@?(\d+(?:\.\d+)?)([a-z%]*)$/.exec(k);
  if (!parts) {
    return otherSpellings(k);
  }
  // "1.5", "1.50" and "1.500" are one number: the site writes two decimals ("₹1.50 Crs") or none ("₹2 Crs").
  const raw = parts[1];
  const plain = raw.includes('.') ? raw.replace(/0+$/, '').replace(/\.$/, '') : raw;
  const numbers = [raw, plain];
  if (!plain.includes('.')) {
    numbers.push(plain + '.00');
  } else if (plain.split('.')[1].length <= 2) {
    numbers.push(plain.padEnd(plain.indexOf('.') + 3, '0'));
  }
  const unit = parts[2];
  const result = [k];
  for (const number of new Set(numbers)) {
    for (const spellings of UNITS) {
      if (unit === '' || spellings.includes(unit)) {
        spellings.forEach((s) => result.push(s.startsWith('@') ? `@${number}%` : number + s));
      }
    }
    if (unit === '') {
      result.push(number);
    }
  }
  return [...new Set(result)];
}

/**
 * A longer value with amounts in it, such as an income band: "10 Lakh to 15 Lakh" also finds "10 Lac to 15 Lac"
 * and "10 lakhs to 15 lakhs" (the site spells lakh differently on different screens), the same for crores.
 */
function otherSpellings(k: string): string[] {
  const result = [k];
  for (const spellings of UNITS.slice(1, 3)) {
    const long = spellings.filter((s) => s.length > 1);
    const ordered = [...long].sort((a, b) => b.length - a.length);
    const any = new RegExp(`(?<=\\d)(${ordered.join('|')})`, 'g');
    if (any.test(k)) {
      long.forEach((s) => result.push(k.replace(any, s)));
    }
  }
  return [...new Set(result)];
}

/** Dates in the sheet: 15/06/1990, also 15/6/1990, 15-06-1990 or 15.06.1990 (always day first). Midnight UTC. */
export function date(text: string): Date {
  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.replace(/\s/g, '').replace(/[-.]/g, '/'));
  if (parts) {
    const [day, month, year] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
    const result = new Date(Date.UTC(year, month - 1, day));
    if (result.getUTCDate() === day && result.getUTCMonth() === month - 1) {
      return result;
    }
  }
  throw new Error(`'${text}' is not a date like 15/06/1990`);
}

/** Completed years between a date and today, as the site counts age. */
export function yearsSince(from: Date, today = new Date()): number {
  let years = today.getFullYear() - from.getUTCFullYear();
  const beforeBirthday = today.getMonth() < from.getUTCMonth()
    || (today.getMonth() === from.getUTCMonth() && today.getDate() < from.getUTCDate());
  return beforeBirthday ? years - 1 : years;
}

/** XPath string literal, safe for names that contain an apostrophe. */
export function xpath(text: string): string {
  return text.includes('"') ? `'${text}'` : `"${text}"`;
}
