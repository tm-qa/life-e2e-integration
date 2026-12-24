import { Check, Result } from './check';

const WHERE = 'quotes page';

/** premium 0: the site shows none for this rider. before/after 0: investment card, which shows rounded lakhs only. */
export class Added {
  constructor(readonly rider: string, readonly premium: number, readonly before: number, readonly after: number) {}

  toString(): string {
    return `${this.rider}: rider premium ${this.premium > 0 ? '₹' + this.premium : 'not shown by the site'}`
      + (this.after > 0 ? `, final premium ₹${this.before} -> ₹${this.after}` : '');
  }
}

/** Quotes page: after a rider is ticked, final premium = premium before + rider premium. One rupee of rounding is a WARN. */
export function verifyRiderPremiums(riders: Added[]): Check[] {
  return riders.map((added) => {
    if (added.premium === 0) {
      return new Check(`${added.rider} premium`, '', 'not shown by the site'
        + (added.after > 0 ? `; the final premium rose by ₹${added.after - added.before}` : ''), Result.INFO, WHERE);
    }
    if (added.after === 0) {
      return new Check(`Final premium with ${added.rider}`, '',
        `rider premium is ₹${added.premium}; the card shows only a rounded investment to add it to`, Result.INFO, WHERE);
    }
    return Check.amount(`Final premium with ${added.rider} (${added.before} + ${added.premium})`,
      added.before + added.premium, added.after, 0, WHERE);
  });
}
