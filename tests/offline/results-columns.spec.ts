import * as os from 'node:os';
import * as path from 'node:path';
import { expect, test } from '@playwright/test';
import ExcelJS from 'exceljs';
import { writeResults } from '../../src/data/sheet';
import { RESULT_COLUMNS } from '../../src/flow/journey';

test('the last columns: what failed, and the quotes page as a link with the failure as its comment', async () => {
  const url = 'https://pro.turtlemintinsurance.com/life-insurance/results/AI4SM1TJ502';
  const comment = "Step '11 Open plan': No quote: Sheet has PlanOption 'X', the site offers only: Y (plan P95)\n   page: " + url;
  const row = () => Object.fromEntries(RESULT_COLUMNS.map((c) => [c, '']));
  const failed = { ...row(), TC_No: 'TC_08', Status: 'FAIL', Comment: comment, Result_URL: url };
  const passed = { ...row(), TC_No: 'TC_09', Status: 'PASS', Result_URL: url };
  const file = path.join(os.tmpdir(), `results-${process.pid}.xlsx`);
  await writeResults(file, [failed, passed]);

  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(file);
  const sheet = book.getWorksheet('Results')!;
  const header = (sheet.getRow(1).values as string[]).filter(Boolean);
  expect(header.slice(-2)).toEqual(['Comment', 'Result_URL']);
  const link = sheet.getRow(2).getCell(header.length);
  expect(link.hyperlink).toBe(url);
  expect(JSON.stringify(link.note)).toContain('No quote: Sheet has');
  expect(sheet.getRow(2).getCell(header.length - 1).value).toBe(comment);
  expect(sheet.getRow(3).getCell(header.length).note).toBeUndefined(); // a passed case has no comment
});
