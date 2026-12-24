import * as fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { verifyComparePdf } from '../../src/pages/compare';

/** The comparison PDF after ticking 3 features and recommending a plan (text of a real one), no browser. */
const TICKED = ['Premium Payment Term', 'Life Cover/Death Benefit', 'Payout Options'];
const NOT_TICKED = ['Policy Term', 'Cover Upto Age', 'Selected Rider', 'Inception Year', 'Claim Settlement Ratio', 'Solvency Ratio',
  'Number Of Lives Insured', 'Asset Under Management', 'Branches Across India'];
const pdf = () => fs.readFileSync('tests/resources/compare-samples/three-ticked-recommended.txt', 'utf8');

test.describe('Compare PDF', () => {
  test('only the ticked features', () => {
    const checks = verifyComparePdf(pdf(), TICKED, NOT_TICKED, true);
    expect(checks.map((c) => c.result), checks.map(String).join('\n')).toEqual(['PASS', 'PASS', 'PASS']);
  });

  test('a missing ticked feature fails', () => {
    expect(verifyComparePdf(pdf(), ['Premium Payment Term', 'Inception Year'], [], false)[0].result).toBe('FAIL');
  });

  test('plan names are not features', () => {
    // The second plan is "Life Plus : With Accidental Death Benefit"; the feature of that name was not ticked.
    const checks = verifyComparePdf(pdf(), TICKED, ['Accidental Death Benefit'], false);
    expect(checks[1].result, checks[1].found).toBe('PASS');
  });

  test('an unticked feature in the PDF fails', () => {
    // "Policy Term" is only in the disclaimer ("policy terms"), which is not searched; "Payout Options" is in the comparison.
    const checks = verifyComparePdf(pdf(), ['Premium Payment Term'], ['Policy Term', 'Payout Options'], false);
    expect(checks[1].result).toBe('FAIL');
    expect(checks[1].found).toContain('Payout Options');
    expect(checks[1].found).not.toContain('Policy Term');
  });
});
