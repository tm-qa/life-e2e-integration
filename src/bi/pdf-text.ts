import * as fs from 'node:fs';
import * as path from 'node:path';

interface Item {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The text of a PDF, line by line in reading order: pieces at the same height form a line, left to right, with a space
 * where there is a gap. The BI checks were written for this layout (as PDFBox gives it with "sort by position").
 */
export async function pdfText(file: string): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  let document;
  try {
    document = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0, isEvalSupported: false }).promise;
  } catch (e) {
    throw new Error(`The downloaded BI is not a readable PDF: ${path.basename(file)} (${(e as Error).message})`);
  }
  const pages: string[] = [];
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number);
    const content = await page.getTextContent();
    // Where the text stands on the page as it is shown: a landscape page is stored turned by 90 degrees.
    const view: number[] = page.getViewport({ scale: 1 }).transform;
    const items: Item[] = [];
    for (const item of content.items as Array<{ str?: string; transform: number[]; width: number; height: number }>) {
      if (item.str === undefined || item.str === '') {
        continue;
      }
      const shown: number[] = pdfjs.Util.transform(view, item.transform);
      const size = Math.hypot(shown[2], shown[3]) || item.height || 1;
      const turned = Math.abs(shown[1]) > Math.abs(shown[0]); // text running up or down the page
      const width = turned ? item.width * Math.abs(view[1] || view[0]) : item.width * Math.abs(view[0] || view[1]);
      // y grows downwards in shown coordinates: stored as minus y, so that "higher is bigger" as before.
      items.push({ str: item.str, x: shown[4], y: -shown[5], width, height: size });
    }
    pages.push(lines(items).join('\n'));
    page.cleanup();
  }
  await document.destroy();
  return pages.join('\n') + '\n';
}

/** How high PDF text is taken to be, part of its font size: pieces this close in height stand on one line. */
// Measured on 15 BIs of all five insurers: with 0.6 every BI check finds the same values as with PDFBox (the Java reader).
const LINE_HEIGHT = 0.6;

/**
 * Lines as PDFBox makes them ("sort by position"): the pieces from top to bottom; a piece joins the line when its
 * baseline is close to the baseline of the line's first piece; then each line from left to right. A table cell of two
 * lines therefore stays two lines, as in PDFBox.
 */
export function lines(items: Item[]): string[] {
  const rows: Item[][] = [];
  let lowest = 0; // baseline of the line's first piece
  let tallest = 0;
  // y is stored "higher is bigger", so top to bottom is biggest y first.
  for (const item of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows[rows.length - 1];
    const height = item.height * LINE_HEIGHT;
    const overlap = row !== undefined && (Math.abs(item.y - lowest) < 0.1
      || (item.y <= lowest + tallest && item.y >= lowest) || (lowest <= item.y + height && lowest >= item.y));
    if (overlap) {
      row.push(item);
      tallest = Math.max(tallest, height);
    } else {
      rows.push([item]);
      lowest = item.y;
      tallest = height;
    }
  }
  return rows.map((row) => {
    let line = '';
    let end = -Infinity;
    for (const item of row.sort((a, b) => a.x - b.x)) {
      const gap = item.x - end;
      // a gap, or a piece that starts left of where the last ended (a cell's second line): a space between
      if (line !== '' && (gap > item.height * 0.15 || gap < -item.height) && !line.endsWith(' ') && !item.str.startsWith(' ')) {
        line += ' ';
      }
      line += item.str;
      end = Math.max(end, item.x + item.width);
    }
    return line.replace(/\s+$/, '');
  }).filter((line) => line.trim() !== '');
}
