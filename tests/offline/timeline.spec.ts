import { expect, test } from '@playwright/test';
import { Result } from '../../src/bi/check';
import { amount, type Timeline, verifyTimeline } from '../../src/bi/timeline';

// The points the site sent for TC_02 (HDFC Sanchay Plus) on 24 Dec 2026.
const SHOWN: Timeline = {
  state: 'shown', file: 'Timeline - LIFE_BI_TIMELINE_TEMPLATE.jpeg', problem: '',
  points: [
    { title: 'Start Investing', ageTime: 'Age 10 - 2026', description: '₹ 150000.0 yearly for 10 years' },
    { title: 'Stop Investing', ageTime: 'Age 19 - 2035', description: 'Total ₹ 1500000 invested.' },
    { title: 'Income Starts', ageTime: 'Age 25 - 2041', description: '₹ 296250.0 / year to take care of your financial needs.' },
    { title: 'Get Maturity Benefit', ageTime: 'Age 79', description: 'You will get ₹ 3000000 on maturity' }, // TC_04: no year
  ],
};
const results = (t: Timeline, isTerm = false) => verifyTimeline(t, isTerm).map((c) => c.result);

test('a timeline with values passes, one line per point', () => {
  expect(results(SHOWN)).toEqual([Result.PASS, Result.PASS, Result.PASS, Result.PASS]);
  expect(verifyTimeline(SHOWN, false)[0].toString()).toContain("Start Investing: expected age and amount, Benefit Timeline has 'Age 10 - 2026'");
});

test('a point without an age or amount fails', () => {
  const t = { ...SHOWN, points: [{ title: 'Income Starts', ageTime: '2041', description: '₹ 0 / year' }] };
  const [check] = verifyTimeline(t, false);
  expect(check.result).toBe(Result.FAIL);
  expect(check.found).toContain('(no age, amount)');
});

test('no data, no section or no points fails; a term plan without one is only noted', () => {
  expect(results({ ...SHOWN, state: 'no data', points: [] })).toEqual([Result.FAIL]);
  expect(results({ ...SHOWN, state: 'none', points: [] })).toEqual([Result.FAIL]);
  expect(results({ ...SHOWN, state: 'none', points: [] }, true)).toEqual([Result.INFO]);
  expect(results({ ...SHOWN, points: [], problem: 'the page sent no timeline points' })).toEqual([Result.FAIL]);
  expect(results({ ...SHOWN, state: 'popup closed', points: [] })).toEqual([Result.INFO]);
});

test('the picture must have been downloaded', () => {
  expect(results({ ...SHOWN, file: '', problem: 'picture not downloaded' })).toEqual([Result.PASS, Result.PASS, Result.PASS, Result.PASS, Result.FAIL]);
});

test('amounts are read from the description', () => {
  expect(amount('₹ 150000.0 yearly for 10 years')).toBe(150000);
  expect(amount('Total ₹ 15,00,000 invested.')).toBe(1500000);
  expect(amount('Income for life')).toBe(0);
});
