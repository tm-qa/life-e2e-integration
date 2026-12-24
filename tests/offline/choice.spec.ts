import { expect, test } from '@playwright/test';
import { pickChoice, range } from '../../src/core/choice';

const INCOME = ['Less than 3 Lakh', '3 Lakh to 5 Lakh', '5 Lakh to 10 Lakh', '10 Lakh to 15 Lakh', '15 Lakh to 25 Lakh', '25 Lakh+'];

const cases: [string[], string, string | undefined][] = [
  [INCOME, '7 lakhs', '5 Lakh to 10 Lakh'],
  [INCOME, '7 Lac', '5 Lakh to 10 Lakh'],
  [INCOME, '700000', '5 Lakh to 10 Lakh'],
  [INCOME, '7', '5 Lakh to 10 Lakh'],
  [INCOME, '₹7,00,000', '5 Lakh to 10 Lakh'],
  [INCOME, '10 Lac to 15 Lac', '10 Lakh to 15 Lakh'],
  [INCOME, '10 Lakh to 15 Lakh', '10 Lakh to 15 Lakh'],
  [INCOME, '10-15 lakh', '10 Lakh to 15 Lakh'],
  [INCOME, '10 lakhs', '10 Lakh to 15 Lakh'],
  [INCOME, '2 lakh', 'Less than 3 Lakh'],
  [INCOME, '1 Cr', '25 Lakh+'],
  [['Salaried', 'Self Employed', 'Business'], 'self employed', 'Self Employed'],
  [['Salaried', 'Self Employed', 'Business'], 'Self-Employed', 'Self Employed'],
  [['Salaried', 'Self Employed', 'Business'], 'self', 'Self Employed'],
  [['Monthly', 'Quarterly', 'Half-Yearly', 'Yearly'], 'half yearly', 'Half-Yearly'],
  [['Monthly', 'Quarterly', 'Half-Yearly', 'Yearly'], 'Weekly', undefined],
  [['Single', 'Married', 'Married With Kids'], 'Married with kids', 'Married With Kids'],
  [['Below 5 Lakh', '5 - 10 Lakh', 'Above 10 Lakh'], '8 lakhs', '5 - 10 Lakh'],
  [['Below 5 Lakh', '5 - 10 Lakh', 'Above 10 Lakh'], '12 L', 'Above 10 Lakh'],
];

for (const [i, [choices, wanted, expected]] of cases.entries()) {
  test(`${i + 1}. '${wanted}' -> ${expected ?? 'none'}`, () => {
    expect(pickChoice(choices, wanted)).toBe(expected);
  });
}

test('ranges', () => {
  expect(range('5 to 10 Lakh')).toEqual({ lo: 500_000, hi: 1_000_000 });
  expect(range('Below 3 Lakh')).toEqual({ lo: 0, hi: 300_000 });
  expect(range('1 Cr+')).toEqual({ lo: 10_000_000, hi: Infinity });
  expect(range('Self Employed')).toBeUndefined();
});
