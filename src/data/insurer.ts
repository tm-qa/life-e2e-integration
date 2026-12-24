/** Insurers on the quotes page. The sheet and the insurer setting accept the site's code or any of the names. */
export class Insurer {
  static readonly BAJAJLI = new Insurer('BAJAJLI', ['Bajaj Life', 'Bajaj Allianz Life', 'Bajaj']);
  static readonly ICICIPRULI = new Insurer('ICICIPRULI', ['ICICI Prudential Life', 'ICICI Prudential', 'ICICI Life', 'ICICI']);
  static readonly MAXLIFELI = new Insurer('MAXLIFELI', ['Axis Max Life', 'Max Life', 'Axis Max']);
  static readonly HDFCLI = new Insurer('HDFCLI', ['HDFC Life', 'HDFC']);
  static readonly TATAAIALI = new Insurer('TATAAIALI', ['Tata AIA Life', 'Tata AIA', 'Tata']);

  static values(): Insurer[] {
    return [Insurer.BAJAJLI, Insurer.ICICIPRULI, Insurer.MAXLIFELI, Insurer.HDFCLI, Insurer.TATAAIALI];
  }

  private constructor(readonly name: string, readonly names: string[]) {}

  static of(text: string): Insurer {
    const wanted = key(text);
    const found = Insurer.values().find((i) => key(i.name) === wanted || i.names.some((n) => key(n) === wanted));
    if (!found) {
      throw new Error(`Unknown insurer '${text}'. Use one of: ${Insurer.values().map((i) => `${i.name} (${i.names[0]})`).join(', ')}`);
    }
    return found;
  }

  toString(): string {
    return this.name;
  }
}

function key(text: string): string {
  return text.toLowerCase().replace(/[^a-z]/g, '').replace(/(insurance|limited|ltd)/g, '');
}
