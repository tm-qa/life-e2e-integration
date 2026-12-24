import { expect, test } from '@playwright/test';
import { readAll } from '../../src/data/sheet';
import { Addon, caseName, Feature, TestCase } from '../../src/data/testcase';

function addons(cell: string): Addon[] {
  return new TestCase({ TC_No: 'x', Addons: cell }).addons();
}

function features(cell: string): Feature[] {
  return [...new TestCase({ TC_No: 'x', Functionality: cell }).features()];
}

/** The Addons cell of the sheet. */
test.describe('Addons column', () => {
  /** name : option : amount, option and amount only if there are any. */
  test('one column', () => {
    expect(addons('Accidental Death Benefit')).toEqual([new Addon('Accidental Death Benefit', '', '')]);
    expect(addons('Health Protect:20 CI Package')).toEqual([new Addon('Health Protect', '20 CI Package', '')]);
    expect(addons('Accident Cover : 50000')).toEqual([new Addon('Accident Cover', '', '50000')]);
    expect(addons('Accident Cover : : ₹ 10 Lakhs')).toEqual([new Addon('Accident Cover', '', '₹ 10 Lakhs')]);
    expect(addons('A : Return of Premium=No; B=Yes : 1,00,000\n\nC : Critical'))
      .toEqual([new Addon('A', 'Return of Premium=No; B=Yes', '1,00,000'), new Addon('C', 'Critical', '')]);
    expect(() => addons('A : B : C')).toThrow(/not 'name : option : amount'/);
  });

  /** Sheets with Addon1, Addon1_Option, Addon1_Cover still work. */
  test('earlier layout', () => {
    expect(new TestCase({ TC_No: 'x', Addon1: 'A', Addon1_Option: 'B', Addon1_Cover: '5000' }).addons()).toEqual([new Addon('A', 'B', '5000')]);
  });

  test('no add-ons', () => {
    expect(addons('')).toEqual([]);
    expect(addons('none')).toEqual([]);
  });

  /** Every Addons and Functionality cell of the delivered sheet can be read. */
  test('delivered sheet is readable', () => {
    const cases = readAll('data/life_testcases.xlsx');
    expect(cases.length).toBeGreaterThan(0);
    for (const data of cases) {
      data.addons();
      data.features();
      data.insurer();
      console.log(`${data.id()} [${data.addons().join(', ')}]`);
    }
  });
});

/** The customer is named after the case when the sheet's Name is empty (no browser). */
test.describe('case names', () => {
  test('names in words', () => {
    expect(caseName('TC_01')).toBe('Test One');
    expect(caseName('TC_07')).toBe('Test Seven');
    expect(caseName('TC_12')).toBe('Test Twelve');
    expect(caseName('TC_20')).toBe('Test Twenty');
    expect(caseName('tc 21')).toBe('Test Twenty One');
    expect(caseName('TC_105')).toBe('Test One Hundred Five');
    expect(caseName('Smoke')).toBe('Test Case');
  });

  test('empty name comes from the case', () => {
    expect(new TestCase({ TC_No: 'TC_03', Name: '' }).get('Name')).toBe('Test Three');
    expect(new TestCase({ TC_No: 'TC_03' }).get('Name')).toBe('Test Three');
  });

  test('a name in the sheet is kept', () => {
    expect(new TestCase({ TC_No: 'TC_03', Name: 'Ravi Kumar' }).get('Name')).toBe('Ravi Kumar');
  });

  test('child plan parent', () => {
    const child = new TestCase({ TC_No: 'TC_02', ProposerIsInsured: 'No' });
    expect(child.get('Name')).toBe('Test Two');
    expect(child.get('Proposer_Name')).toBe('Test Two Parent');
    expect(new TestCase({ TC_No: 'TC_02', ProposerIsInsured: 'Yes' }).get('Proposer_Name')).toBe('');
  });
});

/** The Functionality cell of the sheet: which extra functionality a case tests. */
test.describe('Functionality column', () => {
  test('empty means none', () => {
    expect(features('')).toEqual([]);
    expect(features('No')).toEqual([]);
    expect([...new TestCase({ TC_No: 'x' }).features()]).toEqual([]); // sheet without the column
  });

  test('each one', () => {
    expect(features('ShareTopPlans')).toEqual([Feature.SHARE_TOP_PLANS]);
    expect(features('ShareResult')).toEqual([Feature.SHARE_RESULT]);
    expect(features(' share result page ')).toEqual([Feature.SHARE_RESULT]);
    expect(features('ShareBI')).toEqual([Feature.SHARE_BI]);
    expect(features('SharePDP')).toEqual([Feature.SHARE_PDP]);
    expect(features('SharePDPPage')).toEqual([Feature.SHARE_PDP]);
    expect(features('PDPDownload')).toEqual([Feature.PDP_DOWNLOAD]);
    expect(features('ShareCompare')).toEqual([Feature.COMPARE]);
    expect(features('CompareFlow')).toEqual([Feature.COMPARE]);
    expect(features('compare')).toEqual([Feature.COMPARE]);
    expect(features('LeadFlow')).toEqual([Feature.LEAD]);
    expect(features('Lead Check')).toEqual([Feature.LEAD]);
    expect(features('ActivityPoints')).toEqual([Feature.ACTIVITY_POINTS]);
    expect(features('activity points')).toEqual([Feature.ACTIVITY_POINTS]);
  });

  test('several and all', () => {
    expect(features('ShareResult; LeadFlow')).toEqual([Feature.SHARE_RESULT, Feature.LEAD]);
    expect(features('CompareFlow,ActivityPoints')).toEqual([Feature.COMPARE, Feature.ACTIVITY_POINTS]);
    expect(features('ShareBI\nSharePDP')).toEqual([Feature.SHARE_BI, Feature.SHARE_PDP]);
    expect(features('All')).toEqual(Feature.values());
  });

  test('older Share column still works', () => {
    expect([...new TestCase({ TC_No: 'x', Share: 'ShareResultPage' }).features()]).toEqual([Feature.SHARE_RESULT]);
  });

  test('wrong value is reported', () => {
    expect(() => features('ShareCheckout')).toThrow(/ShareCheckout.*LeadFlow/);
  });
});
