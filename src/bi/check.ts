/** One compared value: what was expected, what was found where, and the verdict. */
export enum Result {
  PASS = 'PASS',
  FAIL = 'FAIL',
  WARN = 'WARN',
  INFO = 'INFO',
}

export class Check {
  constructor(
    readonly field: string,
    readonly expected: string,
    readonly found: string,
    readonly result: Result,
    readonly where = 'BI',
  ) {}

  /** Same: PASS. One rupee apart is rounding: WARN, so that it is mentioned. displayRounding: "₹ 1.00 L" hides less than ₹1,000. */
  static amount(field: string, expected: number, found: number, displayRounding: number, where: string): Check {
    const difference = Math.abs(found - expected);
    const result = difference === 0 || (difference <= displayRounding && displayRounding > 1) ? Result.PASS
      : difference === 1 ? Result.WARN : Result.FAIL;
    return new Check(field, String(expected), found + (result === Result.WARN ? ' (₹1 difference: rounding)' : ''), result, where);
  }

  toString(): string {
    return this.result === Result.INFO
      ? `${this.result}  ${this.field}: ${this.found}`
      : `${this.result}  ${this.field}: expected ${this.expected}, ${this.where} has ${this.found}`;
  }
}

/** The lines of a list of checks, as in results.xlsx. */
export function lines(checks: Check[]): string {
  return checks.map((c) => c.toString()).join('\n');
}
