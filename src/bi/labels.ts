/**
 * How insurers label each field in their BI. This is the only place to change when a BI fails with "no known label":
 * add a pattern whose first (group) is the value. Case is ignored, and commas inside numbers are already removed.
 */

// Some PDFs print a number with gaps ("2  9     y  ears"): that copy is skipped, the same field is printed elsewhere too.
const YEARS = String.raw`(?: ?\(years\) ?[:\-]| ?[:\-])? ?(\d{1,2})\b(?! +\d)`;
const AMOUNT = String.raw`(?:rs\.?|₹)?\s*(\d{4,})`;

function patterns(...regexes: string[]): RegExp[] {
  return regexes.map((r) => new RegExp(r, 'gi'));
}

const LABELS: Record<string, RegExp[]> = {
  Age: patterns(
    String.raw`\bage \(years\)\s*:\s*(\d{1,2})\b`, // Bajaj
    String.raw`\bage:\s*(\d{1,2})\b`, // HDFC
    String.raw`age & gender\s*:\s*(\d{1,2}) years`, // Axis Max
    String.raw`\bage of the [^\n]*\((\d{1,2}) years\)`, // ICICI
  ),
  Gender: patterns(String.raw`gender[^\n]{0,40}?\b(male|female)\b`),
  Tobacco: patterns(
    String.raw`\bsmoker\s*:\s*(yes|no)\b`, // Tata
    String.raw`tobacco user\s*:\s*(yes|no)`, // Bajaj
    String.raw`risk class\s*:\s*(non-? ?smoker|smoker)`, // Axis Max
    String.raw`smoker / non-\s*:\s*(non-? ?smoker|smoker)`, // ICICI
  ),
  'Policy term': patterns('policy term' + YEARS),
  'Premium payment term': patterns('premium payment term' + YEARS),
  'Payment frequency': patterns(
    String.raw`mode of payment of premium\s*[:\-]\s*([a-z][a-z \-]*)`, // Bajaj, Axis Max
    String.raw`mode of premium payment\s*[:\-]\s*([a-z][a-z \-]*)`,
    String.raw`frequency of premium payment\s*[:\-]\s*([a-z][a-z \-]*)`, // ICICI
  ),
  'Sum assured': patterns(
    String.raw`sum assured on death[^\n\d]{0,60}?` + AMOUNT,
    String.raw`policy option [^\n]*sum assured rs\. ?` + AMOUNT,
  ),
  Premium: patterns(
    String.raw`instal?lment premium with gst with applicable discount if\s+any ₹ ?(\d+)`, // Tata: plan and riders together
    String.raw`amount of install?ment premium(?! from)[^\d]{0,40}?` + AMOUNT,
  ),
  'Premium from year 2': patterns(
    String.raw`amount of install?ment premium from[^\d]{0,40}?` + AMOUNT, // ICICI: year 1 has a discount
    String.raw`install?ment premium year 2 onwards\s*\(rs\)[ \-]*` + AMOUNT, // Bajaj
  ),
};

export function labelsOf(field: string): RegExp[] {
  return LABELS[field];
}

/**
 * Where a BI prints an opted rider: cover finds its row by {name} (the add-on's name on the site) and gives the
 * amount; premium finds its price, by {cover} when it is in a table without the name. site = add-ons it is for.
 */
export interface RiderLabel {
  site: RegExp;
  cover: string;
  premium: string;
}

function rider(site: string, cover: string, premium: string): RiderLabel {
  return { site: new RegExp(site, 'i'), cover, premium };
}

const MAX_PREMIUMS = String.raw`installment premium without gst \(in rs\.\) `; // base, joint life, accident, WOP, CI

export const RIDERS: RiderLabel[] = [
  // ICICI: rider's own information sheet + "Rider Details" table
  rider('health protect', String.raw`name of insurance[^\n]*{name}[\s\S]{0,900}?sum assured \(in ₹\): ?(\d+)`,
    String.raw`rs\. ?{cover}/- rs\. ?(\d+)/- \d+%`),
  rider('accidental death benefit', String.raw`{name} rs\. ?(\d+)`, String.raw`accidental death cover \(b\) ₹ ?(\d+)`),
  // Bajaj: by UIN, because riders can have the same amount and the long name is cut by the UIN
  rider('accidental death benefit', String.raw`accidental death benefit ii 116b063v\d\d ₹ ?(\d+)`,
    String.raw`116b063v\d\d[^₹]{0,60}?\b{cover} \d+ \d+ na na (\d+)`),
  rider('accidental permanent total', String.raw`accidental permanent 116b064v\d\d ₹ ?(\d+)`,
    String.raw`116b064v\d\d[^₹]{0,60}?\b{cover} \d+ \d+ na na (\d+)`),
  // Bajaj: "Riders Opted" (name, UIN, amount) + "Rider Details" table
  rider('.', String.raw`{name}(?: ii)?\s+(?:\d+ )?\d{3}b\d{3}v\d{2} ₹ ?(\d+)`, String.raw`\b{cover} \d+ \d+ na na (\d+)`),
  // Axis Max: "Accident Cover Yes 50000 29 Years" + columns of the premium table
  rider('accident cover', String.raw`{name} yes (\d+) \d+ years`, MAX_PREMIUMS + String.raw`\d+ \d+ (\d+)`),
  rider('wop plus', String.raw`\(wop\) plus rider yes (\S+)`, MAX_PREMIUMS + String.raw`\d+ \d+ \d+ (\d+)`),
  rider('critical illness and disability', String.raw`critical illness and disability rider yes (\S+)`,
    MAX_PREMIUMS + String.raw`\d+ \d+ \d+ \d+ (\d+)`),
  // Tata: the Health Buddy part; its rider table (term, term, return of premium, mode, amount) + premium summary
  rider('health buddy.*accidental total', String.raw`accidental total and permanent disability \d+ \d+ (?:yes|no) \w+ (\d+)`,
    String.raw`particulars accidental total and permanent disability[^\n]*\n[^\n]*\(rs\.\) (\d+)`),
  // HDFC: "Rider Details" (name, UIN, PPT, PT, amount) + third column of the premium table
  rider('income benefit', String.raw`{name} rider \w+ \d+ years \d+ years (\d+)`, String.raw`\bpremium \d+ \d+ (\d+)(?: \d+){6,}`),
];
