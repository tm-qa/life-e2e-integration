import * as fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { type Check, Result } from '../../src/bi/check';
import { verifyDetails } from '../../src/bi/details';
import { Added, verifyRiderPremiums } from '../../src/bi/riders';
import { BiVerifier, type Expected } from '../../src/bi/verifier';
import { quoteName, type Quote, type Rider } from '../../src/data/quote';

/** The BI checks against the text of real BIs (test customer), without a browser. */
const ME = 'Automation Test';

function rider(name: string, cover: number, coverRounding: number, premium: number): Rider {
  return { name, cover, coverRounding, premium };
}

function term(plan: string, premium: number, r: Rider): Expected {
  return { names: [ME], age: 36, proposerAge: 0, gender: 'Male', tobacco: false, plan, option: 'Life', sumAssured: 10_000_000,
    policyTerm: 29, payTerm: 29, frequency: 'Yearly', premium, ridersOnTop: 0, riders: [r] };
}

function sanchay(riders: Rider[]): Expected {
  return { names: [ME], age: 36, proposerAge: 0, gender: 'Male', tobacco: null, plan: 'Sanchay Par Advantage', option: 'Immediate Income',
    sumAssured: 1_190_000, policyTerm: 25, payTerm: 10, frequency: 'Yearly', premium: 100_000,
    ridersOnTop: riders.reduce((sum, r) => sum + r.premium, 0), riders };
}

/** Sample file, the case it was made for. */
const SAMPLES: [string, Expected][] = [
  ['ICICIPRULI', term('iProtect Smart Plus', 18_314, rider('Health Protect', 500_000, 1_000, 3_083))],
  ['BAJAJLI', term('isecure II', 21_147, rider('Critical Illness Benefit', 100_000, 1_000, 527))],
  ['MAXLIFELI', term('Smart Secure Plus', 17_959, rider('Accident Cover', 50_000, 10, 30))],
  ['TATAAIALI', { names: [ME], age: 36, proposerAge: 0, gender: 'Male', tobacco: false, plan: 'Sampoorna Raksha Promise',
    option: 'Life Promise: Without ROP', sumAssured: 10_000_000, policyTerm: 29, payTerm: 29, frequency: 'Yearly', premium: 16_502,
    ridersOnTop: 0, riders: [] }],
  ['HDFCLI', sanchay([])],
  ['HDFCLI_rider', sanchay([rider('Income Benefit on Accidental Disability', 300_000, 1_000, 153)])],
];

function verify(sample: string, expected: Expected): Check[] {
  return new BiVerifier(fs.readFileSync(`tests/resources/bi-samples/${sample}.txt`, 'utf8')).verify(expected);
}

function failed(sample: string, expected: Expected): string[] {
  return verify(sample, expected).filter((c) => c.result === Result.FAIL).map((c) => c.field);
}

test.describe('BI checks', () => {
  for (const [sample, right] of SAMPLES) {
    test(`${sample}: the right BI passes`, () => {
      expect(failed(sample, right)).toEqual([]);
    });

    /** One wrong value at a time: exactly that check must fail. */
    test(`${sample}: each difference fails`, () => {
      const e = right;
      expect(failed(sample, { ...e, names: ['Automation Tes'] })).toEqual(['Name']);
      expect(failed(sample, { ...e, age: 37 })).toEqual(['Age']);
      expect(failed(sample, { ...e, frequency: 'Half-Yearly' })).toEqual(['Payment frequency']);
      expect(failed(sample, { ...e, policyTerm: 28 })).toEqual(['Policy term']);
      expect(failed(sample, { ...e, payTerm: 12 })).toEqual(['Premium payment term']);
      expect(failed(sample, { ...e, sumAssured: 5_000_000 })).toEqual(['Sum assured']);
      expect(failed(sample, { ...e, premium: e.premium + 500 })).toEqual(['Premium']);
      for (const r of e.riders) {
        expect(failed(sample, { ...e, riders: [rider('Unknown Rider', r.cover, 1, r.premium)] })).toEqual(['Rider name', 'Rider amount', 'Rider premium']);
        expect(failed(sample, { ...e, riders: [{ ...r, cover: r.cover * 2 }] })).toEqual(['Rider amount']);
        expect(failed(sample, { ...e, riders: [{ ...r, premium: r.premium + 5 }] })).toEqual(['Rider premium']);
      }
    });
  }

  /** A rider that was chosen but is not opted in the BI must not pass because its name is mentioned somewhere. */
  test('rider not opted fails', () => {
    expect(failed('MAXLIFELI', term('Smart Secure Plus', 17_959, rider('WOP Plus Rider', 0, 1, 120)))).toEqual(['Rider name', 'Rider premium']);
  });

  /** ICICI: year 1 is discounted. The first year is checked, the later premium only reported and never accepted instead. */
  test('first year premium', () => {
    const checks = verify('ICICIPRULI', term('iProtect Smart Plus', 18_314, rider('Health Protect', 500_000, 1_000, 3_083)));
    expect(checks.map(String).join('\n')).toContain('INFO  Premium from year 2: 21002');
    expect(failed('ICICIPRULI', term('iProtect Smart Plus', 21_002, rider('Health Protect', 500_000, 1_000, 3_083)))).toEqual(['Premium']);
  });

  /** Two riders with the same amount: each must get its own premium. */
  test('several riders', () => {
    const death = rider('Accidental Death Benefit', 1_000_000, 1_000, 641);
    const disability = rider('Accidental Permanent Total/ Partial Disability Benefit', 1_000_000, 1_000, 452);
    const illness = rider('Critical Illness Benefit', 100_000, 1_000, 527);
    const e = term('isecure II', 22_239, death);
    expect(failed('BAJAJLI_3riders', { ...e, riders: [death, disability, illness] })).toEqual([]);
    expect(failed('BAJAJLI_3riders', { ...e, riders: [rider(disability.name, 1_000_000, 1_000, 641)] })).toEqual(['Rider premium']);
    const max = term('Smart Secure Plus', 19_708, death);
    expect(failed('MAXLIFELI_2riders', { ...max, riders: [rider('Accident Cover', 50_000, 10, 30), rider('WOP Plus Rider', 0, 1, 1_749)] })).toEqual([]);
  });

  test('Tata rider', () => {
    const r = rider('Health Buddy - Accidental Total and Permanent Disability', 100_000, 1_000, 29);
    expect(failed('TATAAIALI_rider', term('Sampoorna Raksha Promise', 16_531, r))).toEqual([]);
    expect(failed('TATAAIALI_rider', term('Sampoorna Raksha Promise', 16_531, rider(r.name, 200_000, 1_000, 35)))).toEqual(['Rider amount', 'Rider premium']);
  });

  /** One rupee apart is mentioned as a warning, two rupees fail. */
  test('rounding is a warning', () => {
    expect(verify('MAXLIFELI_2riders', term('Smart Secure Plus', 19_707, rider('Accident Cover', 50_000, 10, 30))).map(String).join('\n'))
      .toContain('WARN  Premium: expected 19707, BI has 19708 (₹1 difference: rounding)');
    expect(failed('MAXLIFELI_2riders', term('Smart Secure Plus', 19_706, rider('Accident Cover', 50_000, 10, 30)))).toEqual(['Premium']);
  });

  test('rider and final premium', () => {
    expect(verifyRiderPremiums([new Added('same', 527, 20_620, 21_147), new Added('rounded', 527, 20_620, 21_148),
      new Added('wrong', 527, 20_620, 21_160), new Added('not shown', 0, 15_231, 18_314), new Added('investment', 120, 0, 0)])
      .map((c) => c.result)).toEqual(['PASS', 'WARN', 'FAIL', 'INFO', 'INFO']);
  });

  /** batman, 30 Dec 2026: rider premiums with decimals, and a plan without options. */
  test('View Details page: ₹ 31.084 is 31 rupees', () => {
    const box = new Map([['Premium Payment Term', '10 yrs'], ['Accidental Death Benefit II', '₹ 44.5'], ['Disability Benefit II', '₹ 31.084'],
      ['Total Premium', '₹ 10,50,136']]);
    const quote: Quote = { plan: 'Guaranteed Wealth Goal', option: '', investment: true, premium: 1_050_000, premiumRounding: 1000, payTerm: 10,
      policyTerm: 0, details: '', riders: [rider('Accidental Death Benefit II', 0, 1, 44), rider('Disability Benefit II', 0, 1, 31)] };
    expect(verifyDetails(box, quote).map((c) => c.result)).toEqual([Result.PASS, Result.PASS, Result.PASS, Result.PASS]);
    expect(quoteName(quote)).toBe('Guaranteed Wealth Goal');
    expect(quoteName({ ...quote, option: 'Second Income' })).toBe('Guaranteed Wealth Goal - Second Income');
  });

  test('View Details page', () => {
    const shown = ['Policy Term', '29 yrs', 'Premium Payment Term', '29 yrs', 'Base Premium', '₹ 20,619', 'GST', '₹ 0', 'Riders:', '',
      'Critical Illness Benefit', '₹ 527', 'Total premium/Year', '₹ 21,147'];
    const box = new Map<string, string>();
    for (let i = 0; i < shown.length; i += 2) {
      box.set(shown[i], shown[i + 1]);
    }
    const quote: Quote = { plan: 'isecure II', option: 'Life', investment: false, premium: 21_147, premiumRounding: 1, payTerm: 29,
      policyTerm: 29, details: '', riders: [rider('Critical Illness Benefit', 100_000, 1_000, 527)] };
    expect(verifyDetails(box, quote).map((c) => `${c.field} ${c.result}`))
      .toEqual(['Policy term PASS', 'Premium payment term PASS', 'Critical Illness Benefit premium PASS', 'Base premium WARN', 'Total premium PASS']);
    box.set('Total premium/Year', '₹ 21,150');
    box.set('Policy Term', '30 yrs');
    expect(verifyDetails(box, quote).filter((c) => c.result === Result.FAIL).map((c) => c.field)).toEqual(['Policy term', 'Total premium']);
  });
});
