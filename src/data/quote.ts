/** A ticked add-on as its row shows it; cover 0 = the row shows no cover amount. */
export interface Rider {
  name: string;
  cover: number;
  coverRounding: number;
  premium: number;
}

/**
 * What the chosen plan card shows just before its BI is opened.
 * premium: one instalment; investment plans show it rounded (₹ 1.00 L), see premiumRounding.
 * option: '' when the plan has no options (POS Goal Suraksha).
 * policyTerm: 0 when the card does not tell it.
 */
export interface Quote {
  plan: string;
  option: string;
  investment: boolean;
  premium: number;
  premiumRounding: number;
  payTerm: number;
  policyTerm: number;
  details: string;
  riders: Rider[];
}

/** "Guaranteed Wealth Goal - Second Income"; just the plan when it has no options (option ''). */
export function quoteName(quote: Pick<Quote, 'plan' | 'option'>): string {
  return quote.option === '' ? quote.plan : `${quote.plan} - ${quote.option}`;
}
