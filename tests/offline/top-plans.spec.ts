import { expect, test } from '@playwright/test';
import { Insurer } from '../../src/data/insurer';
import { productCode } from '../../src/data/sheet';
import { findTopPlan } from '../../src/pages/top-plans';

const SHEET = 'data/life_testcases.xlsx';
const LIST = JSON.stringify({ data: [{ name: 'HDFC Life Sanchay Plus', productName: 'Sanchay Plus', productId: 'P95', insurerCode: 'HDFCLI' }] });

/** Top Selling Plans, and what a case does on a site that does not list its plan. */
test.describe('Finding the plan', () => {
  test('listed: by name, card name or code', () => {
    for (const name of ['sanchay plus', 'HDFC Life Sanchay Plus', 'P95']) {
      expect(findTopPlan(LIST, Insurer.HDFCLI, name)).toMatchObject({ productId: 'P95' });
    }
  });

  /** The answers of batman and sanity on 30 Dec 2026, a list without the plan, and no JSON. */
  test('not listed: the reason, so the normal journey is taken', () => {
    expect(findTopPlan('{"size":0,"message":"Error occurred while retrieving Master Data."}', Insurer.HDFCLI, 'Sanchay Plus'))
      .toBe("Top Selling Plans is empty ('Error occurred while retrieving Master Data.')");
    expect(findTopPlan('{"size":59}', Insurer.HDFCLI, 'Sanchay Plus')).toBe('Top Selling Plans is empty');
    expect(findTopPlan(LIST, Insurer.HDFCLI, 'Other')).toContain('only: Sanchay Plus');
    expect(findTopPlan('<html>', Insurer.HDFCLI, 'Sanchay Plus')).toContain('not readable');
  });

  test('code from the Products sheet', () => {
    expect(productCode(SHEET, Insurer.HDFCLI, 'sanchay plus')).toBe('P95');
    expect(productCode(SHEET, Insurer.HDFCLI, 'HDFC Life Sanchay Plus')).toBe('P95');
    expect(productCode(SHEET, Insurer.ICICIPRULI, 'P124')).toBe('P124');
    expect(productCode(SHEET, Insurer.ICICIPRULI, 'Sanchay Plus')).toBe(''); // another insurer's plan
  });
});
