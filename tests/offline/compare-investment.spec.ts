import { expect, test } from '@playwright/test';
import { Result } from '../../src/bi/check';
import type { Quote } from '../../src/data/quote';
import { investmentAmounts, verifyComparePdf } from '../../src/pages/compare';

// TC_10 (HDFC Sanchay Plus) on 28 Dec 2026: the card, and the Compare page's text.
const QUOTE = {
  plan: 'Sanchay Plus', option: 'Long Term Income- Income for 25 Years', investment: true, premium: 110000, premiumRounding: 1000,
  payTerm: 10, policyTerm: 0, riders: [],
  details: 'Sanchay Plus Long Term Income- Income for 25 Years 38.5K Activity Points INVESTMENT ₹ 11.00 L ₹ 1.10 L Yearly 4.6 times RETURNS ₹ 50.60 L INCOME',
} as unknown as Quote;
const BODY = 'Sanchay Plus Long Term Income- Income for 25 Years ₹ 50,60,000 Recommend Sanchay Plus Guaranteed Income- Income for 10 Years '
  + '₹ 34,23,750 Recommend Basic Details Premium Payment Term ... 10 years 10 years Policy Term ... 15 years 20 years '
  + 'Investment Amount Amount invested in a non-term life insurance policy ₹ 1.10L ₹ 1.10L Income Period';

test('investment plans: returns under the name, premium in the Investment Amount row', () => {
  const checks = investmentAmounts(BODY, [5060000, 3423750], QUOTE);
  expect(checks.map((c) => c.result)).toEqual([Result.PASS, Result.PASS]);
  expect(checks[1].found).toBe('[₹ 1.10L, ₹ 1.10L]');
});

test('a wrong amount fails', () => {
  expect(investmentAmounts(BODY, [4000000, 3423750], QUOTE)[0].result).toBe(Result.FAIL);
  expect(investmentAmounts(BODY.replace(/1\.10L/g, '2.20L'), [5060000], QUOTE)[1].result).toBe(Result.FAIL);
  expect(investmentAmounts('no such row', [5060000], QUOTE)[1].found).toBe("no 'Investment Amount' row");
});

test('investment comparison PDF: Recommended above the plans is found, features only below', () => {
  const pdf = 'Life Insurance Plan Comparison powered by Created for xyx on - 28 Dec 2026 Recommended Sanchay Plus - Long Term '
    + 'Sanchay Plus - Guaranteed Income- Income for 25 Income- Income for 12 Years Years ₹50,60,000 ₹ 36,33,300 Basic Details '
    + 'Premium Payment Term 10 Years 10 Years Investment Amount ₹ 1.10 L ₹ 1.10 L Income ₹ 39.60 L ₹ 36.33 L Thank You xyx.';
  const checks = verifyComparePdf(pdf, ['Premium Payment Term', 'Investment Amount', 'Income'], ['Policy Term', 'Income Period'], true);
  expect(checks.map((c) => `${c.field}: ${c.result}`)).toEqual(['PDF ticked features: PASS', 'PDF other features: PASS', 'PDF Recommended: PASS']);
});
