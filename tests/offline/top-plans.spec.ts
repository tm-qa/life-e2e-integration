import { expect, test } from '@playwright/test';
import { Insurer } from '../../src/data/insurer';
import { findShownPlan, tabsFor } from '../../src/pages/results';
import { findTopPlan } from '../../src/pages/top-plans';

const LIST = JSON.stringify({ data: [{ name: 'HDFC Life Sanchay Plus', productName: 'Sanchay Plus', productId: 'P95', insurerCode: 'HDFCLI' }] });

/** Top Selling Plans, and what a case does on a site that does not list its plan. */
test.describe('Finding the plan', () => {
  test('listed: by name, card name or code', () => {
    for (const name of ['sanchay plus', 'HDFC Life Sanchay Plus', 'P95']) {
      expect(findTopPlan(LIST, Insurer.HDFCLI, name)).toMatchObject({ productId: 'P95' });
    }
    expect(findTopPlan(LIST, Insurer.HDFCLI, 'Another name', 'p95')).toMatchObject({ productId: 'P95' }); // column ProductCode
  });

  /** The answers of batman and sanity on 30 Dec 2026, a list without the plan, and no JSON. */
  test('not listed: the reason, so the normal journey is taken', () => {
    expect(findTopPlan('{"size":0,"message":"Error occurred while retrieving Master Data."}', Insurer.HDFCLI, 'Sanchay Plus'))
      .toBe("Top Selling Plans is empty ('Error occurred while retrieving Master Data.')");
    expect(findTopPlan('{"size":59}', Insurer.HDFCLI, 'Sanchay Plus')).toBe('Top Selling Plans is empty');
    expect(findTopPlan(LIST, Insurer.HDFCLI, 'Other')).toContain('only: Sanchay Plus');
    expect(findTopPlan('<html>', Insurer.HDFCLI, 'Sanchay Plus')).toContain('not readable');
  });

  test('on the quotes page: by insurer and name, without a code in the sheet', () => {
    const shown = [
      { code: 'P1', title: 'Guaranteed Wealth Goal', insurer: 'HDFCLI' }, // another insurer's plan of the same name
      { code: 'P2', title: 'Assured Wealth Goal Platinum', insurer: 'BAJAJLI' },
      { code: 'P3', title: 'Guaranteed Wealth Goal', insurer: 'BAJAJLI' },
      { code: 'P4', title: 'Bajaj Life ACE', insurer: 'BAJAJLI' },
    ];
    for (const name of ['Guaranteed Wealth Goal', 'guaranteed  wealth-goal', 'Bajaj Life Guaranteed Wealth Goal', 'P3']) {
      expect(findShownPlan(shown, Insurer.BAJAJLI, name)).toBe('P3');
    }
    expect(findShownPlan(shown, Insurer.BAJAJLI, 'ACE')).toBe('P4');
    expect(findShownPlan(shown, Insurer.BAJAJLI, 'Wealth Goal')).toBe(''); // not a guess between two plans
    expect(findShownPlan(shown, Insurer.BAJAJLI, 'Another name', 'p2')).toBe('P2'); // column ProductCode
    expect(findShownPlan(shown, Insurer.BAJAJLI, 'Guaranteed Wealth Goal', 'P99')).toBe('P3'); // unknown code: by name
    expect(findShownPlan(shown, Insurer.BAJAJLI, 'Another name', 'P1')).toBe(''); // another insurer's code
    expect(findShownPlan(shown, Insurer.TATAAIALI, 'Guaranteed Wealth Goal')).toBe('');
  });
});

test('Quotes page tabs: only Guaranteed for a guaranteed category, else all', () => {
  expect(tabsFor('Guaranteed Returns')).toEqual(['Guaranteed']);
  expect(tabsFor('guaranteed returns')).toEqual(['Guaranteed']);
  expect(tabsFor('Investment and Tax Planning')).toEqual(['Pension', 'Guaranteed', 'Participating', 'ULIP']);
});
