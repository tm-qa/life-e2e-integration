import { DOMParser } from '@xmldom/xmldom';
import { expect, test } from '@playwright/test';
import * as xpath from 'xpath';
import * as text from '../../src/core/text';
import { TestCase } from '../../src/data/testcase';

/** Values typed in the sheet with other capitals or spaces must still find the site's option (no browser). */
const VALUES: [string, string, boolean][] = [ // site, sheet, same?
  ['Half-Yearly', ' HALF  yearly ', true],
  ['Married With Kids', 'marriedwithkids', true],
  ['Pension / retirement', 'PENSION/Retirement', true],
  ['Life Plus : With Accidental Death Benefit', 'life plus: with accidental death benefit', true],
  ['10 years', '10', true],
  ['10 years', '10 YEARS', true],
  ['1 lakh', '1', true],
  ['10 lakhs', '10 Lakh', true],
  ['₹1 Crs', '1 CRS', true],
  ['@ 4%', '@4%', true],
  // short forms: the number alone, or another spelling of the unit
  ['₹2 Crs', '2', true],
  ['₹2 Crs', '2 crore', true],
  ['₹2 Crs', '2CR', true],
  ['₹1.50 Crs', '1.5', true],
  ['₹1.50 Crs', '1.5 Cr', true],
  ['₹1.10 Crs', '1.10 Cr', true],
  ['₹1.10 Crs', '1.1 cr', true],
  ['₹1 Crs', '1 Cr', true],
  ['₹1 Crs', '1cr', true],
  ['₹25 Lakhs', '25 Lakh', true],
  ['₹1.50 Crs', '1.05 Cr', false],
  // lakh is spelled lakh, lakhs, lac or lacs on different screens
  ['10 Lac to 15 Lac', '10 Lakh to 15 Lakh', true],
  ['10 Lac to 15 Lac', '10 lakhs to 15 lakhs', true],
  ['10 Lakh to 15 Lakh', '10 Lac to 15 Lac', true],
  ['10 lakhs', '10 Lakh', true],
  ['10 lakhs', '10 Lac', true],
  ['10 lakhs', '10 lacs', true],
  ['10 Lac to 15 Lac', '15 Lakh to 20 Lakh', false],
  ['Less than 3 Lac', 'less than 3 lakh', true],
  ['15 Lac+', '15 Lakh+', true],
  ['₹50 Lakhs', '50', true],
  ['₹50 Lakhs', '50 lac', true],
  ['@ 8%', '8', true],
  ['@ 8%', '8%', true],
  ['@ 8%', '@8', true],
  ['8%', '@ 8%', true],
  ['10 years', '10 yrs', true],
  ['Automation Test', 'AUTOMATION test', true],
  ['automation test', 'Automation  Test', true],
  ['₹2 Crs', '20', false],
  ['@ 8%', '4', false],
  ['₹2 Crs', '2 lakhs', false],
  ['@ 4%', '4 years', false],
  ['100 years', '10', false],
  ['Life Plus', 'Life', false],
  ['Yearly', 'Half-Yearly', false],
  ['10 lakhs', '10 years', false],
];

test.describe('sheet values', () => {
  VALUES.forEach(([site, sheet, same], row) => {
    test(`${row + 1}: '${sheet}' ${same ? 'finds' : 'does not find'} '${site}'`, () => {
      expect(text.same(site, sheet)).toBe(same);
      // The same test as the site's pages use it, in XPath.
      const page = new DOMParser().parseFromString(`<li>\n ${site.replace(/&/g, '&amp;').replace(/</g, '&lt;')} </li>`, 'text/xml');
      expect(xpath.select(`count(//li[${text.xpathSame('.', sheet)}])`, page as unknown as Node)).toBe(same ? 1 : 0);
    });
  });

  test('reads columns, dates and amounts', () => {
    const row = new TestCase({ 'tc_no ': 'TC_01', ' PLANNAME': ' Sanchay  Plus ', Dob: '15-6-1990', category: 'TERM  insurance' });
    expect(row.id()).toBe('TC_01');
    expect(row.get('PlanName')).toBe('Sanchay Plus');
    expect(row.dateOfBirth().toISOString().slice(0, 10)).toBe('1990-06-15');
    expect(row.isTerm()).toBe(true);
    expect(text.rupees(' 1 LAKH ')).toBe(100_000);
    expect(text.rupees('₹ 1,00,000')).toBe(100_000);
    expect(text.rupees('Rs. 2 Crore')).toBe(20_000_000);
  });

  test('short amounts in the sheet', () => {
    expect(text.cover('2')).toBe(20_000_000); // 2 = ₹2 Crs
    expect(text.cover('1.5')).toBe(15_000_000);
    expect(text.cover('₹2 Crs')).toBe(20_000_000);
    expect(text.cover('2 crore')).toBe(20_000_000);
    expect(text.cover('50')).toBe(5_000_000); // 50 = ₹50 Lakhs
    expect(text.cover('50 lakhs')).toBe(5_000_000);
    expect(text.cover('20000000')).toBe(20_000_000);
    expect(text.amount('1')).toBe(100_000); // 1 = 1 lakh
    expect(text.amount('100000')).toBe(100_000);
    expect(text.amount('5 lakh')).toBe(500_000);
    expect(text.amount('0')).toBe(0);
    expect(text.cover('1.15 Cr')).toBe(11_500_000); // no floating point slip
    expect(new TestCase({ SumAssured: '1', Result_SumAssured: '2' }).finalSumAssured()).toBe(20_000_000);
  });
});
