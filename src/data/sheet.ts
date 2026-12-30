import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import ExcelJS from 'exceljs';
import * as text from '../core/text';
import { Insurer } from './insurer';
import { TestCase } from './testcase';

/**
 * Reads the TestCases sheet and writes the results workbook. The input file is never changed.
 * Reading is synchronous (Playwright lists the tests before anything runs), so the .xlsx (a zip of XML files) is read here.
 */

/** The files inside a zip, by name. */
function unzip(file: string): Map<string, Buffer> {
  const zip = fs.readFileSync(file);
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) {
    end--;
  }
  if (end < 0) {
    throw new Error(`${file} is not an .xlsx file`);
  }
  const entries = new Map<string, Buffer>();
  let at = zip.readUInt32LE(end + 16);
  const count = zip.readUInt16LE(end + 10);
  for (let i = 0; i < count; i++) {
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const extraLength = zip.readUInt16LE(at + 30);
    const commentLength = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + size);
    entries.set(name, method === 8 ? zlib.inflateRawSync(data) : Buffer.from(data));
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function unescape(xml: string): string {
  return xml
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, '&');
}

/** The text of every <t> inside: rich text is split into runs. */
function textOf(xml: string): string {
  return [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t\s*\/>/g)].map((m) => unescape(m[1] ?? '')).join('');
}

function attribute(tag: string, name: string): string | undefined {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
}

function columnIndex(ref: string): number {
  let index = 0;
  for (const c of ref.replace(/[0-9]/g, '')) {
    index = index * 26 + (c.charCodeAt(0) - 64);
  }
  return index - 1;
}

/** Built-in date formats of Excel (14-22, 45-47) and own formats with day, month or year in them. */
function dateStyles(styles: string | undefined): Set<number> {
  const dates = new Set<number>();
  if (!styles) {
    return dates;
  }
  const custom = new Map<number, string>();
  for (const m of styles.matchAll(/<numFmt\s[^>]*>/g)) {
    custom.set(Number(attribute(m[0], 'numFmtId')), unescape(attribute(m[0], 'formatCode') ?? ''));
  }
  const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? '';
  [...xfs.matchAll(/<xf\s[^>]*>/g)].forEach((m, index) => {
    const id = Number(attribute(m[0], 'numFmtId') ?? 0);
    const code = (custom.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]/g, '');
    if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47) || /[dy]|m(?!s)/i.test(code)) {
      dates.add(index);
    }
  });
  return dates;
}

/** Excel's day number -> dd/MM/yyyy (a real date would otherwise come out as a number). */
function excelDate(serial: number): string {
  const day = new Date(Date.UTC(1899, 11, 30) + Math.round(serial * 86_400_000));
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(day.getUTCDate())}/${two(day.getUTCMonth() + 1)}/${day.getUTCFullYear()}`;
}

/** The rows below the header line, as column name -> value. */
export function table(file: string, sheetName: string): Record<string, string>[] {
  const files = unzip(file);
  const read = (name: string) => files.get(name)?.toString('utf8');
  const workbook = read('xl/workbook.xml') ?? '';
  const sheetTag = [...workbook.matchAll(/<sheet\s[^>]*>/g)].map((m) => m[0]).find((tag) => unescape(attribute(tag, 'name') ?? '') === sheetName);
  if (!sheetTag) {
    throw new Error(`${file} has no sheet named ${sheetName}`);
  }
  const relationId = attribute(sheetTag, 'r:id');
  const relations = read('xl/_rels/workbook.xml.rels') ?? '';
  const relation = [...relations.matchAll(/<Relationship\s[^>]*>/g)].map((m) => m[0]).find((tag) => attribute(tag, 'Id') === relationId);
  const target = attribute(relation ?? '', 'Target') ?? '';
  const sheetXml = read(target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '')) ?? '';
  const shared = [...(read('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
  const dates = dateStyles(read('xl/styles.xml'));

  const grid: string[][] = [];
  for (const row of sheetXml.matchAll(/<row\s[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rowNumber = Number(attribute(row[0], 'r')) - 1;
    const cells: string[] = [];
    for (const cell of (row[1] ?? '').matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = ' ' + cell[1];
      const body = cell[2] ?? '';
      const type = attribute(tag, 't');
      const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value = '';
      if (type === 's') {
        value = shared[Number(raw)] ?? '';
      } else if (type === 'inlineStr') {
        value = textOf(body);
      } else if (type === 'b') {
        value = raw === '1' ? 'TRUE' : 'FALSE';
      } else if (raw !== undefined) {
        value = unescape(raw);
        if (type !== 'str' && type !== 'e' && dates.has(Number(attribute(tag, 's') ?? -1)) && !Number.isNaN(Number(value))) {
          value = excelDate(Number(value));
        } else if (type !== 'str' && type !== 'e' && /^-?\d+(\.\d+)?(E[+-]?\d+)?$/i.test(value)) {
          value = String(Number(value)); // as Excel shows a plain number: 400605, 1.5
        }
      }
      cells[columnIndex(attribute(tag, 'r') ?? 'A')] = value;
    }
    grid[rowNumber] = cells;
  }
  const headers = (grid[0] ?? []).map((h) => (h ?? '').trim());
  const rows: Record<string, string>[] = [];
  for (let r = 1; r < grid.length; r++) {
    if (!grid[r]) {
      continue;
    }
    const values: Record<string, string> = {};
    headers.forEach((header, c) => {
      values[header] = grid[r][c] ?? '';
    });
    rows.push(values);
  }
  return rows;
}

export function readAll(file: string): TestCase[] {
  return table(file, 'TestCases').map((values) => new TestCase(values)).filter((c) => c.id() !== '');
}

/** The plan's code in the Products sheet, '' when it has none; for a site that does not list its top plans. */
export function productCode(file: string, insurer: Insurer, planName: string): string {
  const names = [insurer.name, ...insurer.names];
  const row = table(file, 'Products').find((r) => names.some((n) => text.same(r.Insurer ?? '', n))
    && [r.ProductCode, r.Plan, ...names.map((n) => `${n} ${r.Plan}`)].some((shown) => text.same(shown ?? '', planName)));
  return row?.ProductCode ?? '';
}

/**
 * Rows of these insurers (one insurer after the other): Run = Y, or just the given cases (whatever their Run value):
 * onlyCase is one TC_No or several, e.g. "TC_07, TC_10".
 */
export function read(file: string, insurers: Insurer[], onlyCase: string): TestCase[] {
  const all = readAll(file);
  const wanted = onlyCase.split(/[,;|\s]+/).filter((c) => c !== '');
  const selected = insurers.flatMap((insurer) => all.filter((c) => c.insurer() === insurer))
    .filter((c) => (wanted.length === 0 ? c.is('Run', 'Y') || c.is('Run', 'Yes') : wanted.some((w) => c.is('TC_No', w))));
  selected.forEach((c) => {
    c.addons(); // a wrong Addons or Functionality value stops the run before a browser opens
    c.features();
  });
  if (selected.length === 0) {
    throw new Error(`No rows to run in ${file} for insurer=${insurers.join(', ')}${onlyCase === '' ? ' with Run = Y' : ', case=' + onlyCase}`);
  }
  return selected;
}

/** One line per case; columns are the keys of all rows, in the order they first come. */
export async function writeResults(file: string, rows: Record<string, string>[]): Promise<void> {
  if (rows.length === 0) {
    return;
  }
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Results', { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] });
  sheet.columns = columns.map((column) => ({ header: column, key: column, width: 22 }));
  sheet.getRow(1).font = { bold: true };
  for (const row of rows) {
    const added = sheet.addRow(Object.fromEntries(columns.map((c) => [c, row[c] ?? ''])));
    const url = row.Result_URL ?? '';
    if (url.startsWith('http')) { // a link, and on a failed case what failed as the cell's comment
      const cell = added.getCell('Result_URL');
      cell.value = { text: url, hyperlink: url };
      cell.font = { color: { argb: 'FF0563C1' }, underline: true };
      if (row.Status === 'FAIL' && (row.Comment ?? '') !== '') {
        cell.note = row.Comment.slice(0, 2000);
      }
    }
  }
  if (columns.includes('Comment')) {
    sheet.getColumn('Comment').width = 70;
    sheet.getColumn('Comment').alignment = { wrapText: true, vertical: 'top' };
  }
  if (columns.includes('Result_URL')) {
    sheet.getColumn('Result_URL').width = 60;
  }
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  try {
    await book.xlsx.writeFile(file);
  } catch (e) {
    throw new Error(`Cannot write ${file} (is it open in Excel?): ${(e as Error).message}`);
  }
}

/**
 * results.xlsx from all the cases finished so far (results.jsonl), in TC_No order. Written to a file of its own and then
 * renamed, so cases that finish at the same time never leave a half-written workbook.
 */
export async function rebuildResults(folder: string): Promise<void> {
  const lines = path.join(folder, 'results.jsonl');
  if (!fs.existsSync(lines)) {
    return;
  }
  const rows: Record<string, string>[] = fs.readFileSync(lines, 'utf8').split('\n').filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
  rows.sort((a, b) => (a.TC_No ?? '').localeCompare(b.TC_No ?? '', undefined, { numeric: true }));
  const file = path.join(folder, 'results.xlsx');
  const temp = `${file}.${process.pid}.tmp`;
  await writeResults(temp, rows);
  fs.renameSync(temp, file);
}
