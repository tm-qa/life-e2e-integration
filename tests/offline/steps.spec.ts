import * as os from 'node:os';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { lines } from '../../src/bi/pdf-text';
import { type Entry, sameScreen, STATUS, Steps } from '../../src/core/steps';

/** A white page with dark boxes, e.g. a toggle or a badge appearing. */
function page(boxes: number, height = 300): PNG {
  const image = new PNG({ width: 400, height });
  image.data.fill(255);
  for (let i = 0; i < boxes; i++) {
    for (let y = 10; y < 30; y++) {
      for (let x = 10 + i * 30; x < 30 + i * 30; x++) {
        const at = (y * 400 + x) * 4;
        image.data[at] = image.data[at + 1] = image.data[at + 2] = 64;
      }
    }
  }
  return image;
}

/** A step that leaves the screen as it was gets no second picture; any visible change keeps it (no browser). */
test.describe('same screen', () => {
  test('same screen', () => expect(sameScreen(page(3), page(3))).toBe(true));
  test('small change is kept', () => expect(sameScreen(page(3), page(6))).toBe(false)); // three boxes = 1,200 pixels, e.g. a premium changing
  test('a few pixels are the same screen', () => expect(sameScreen(page(3), page(4))).toBe(true)); // one 20x20 box = 400 pixels, e.g. a clock
  test('other size is kept', () => {
    expect(sameScreen(page(3), page(3, 600))).toBe(false);
    expect(sameScreen(null, page(3))).toBe(false);
  });
});

/** Records what would go into the report instead of writing it. */
class Recorded extends Steps {
  readonly written: string[] = [];

  protected override async write(step: string, entries: Entry[]): Promise<void> {
    this.written.push(`${step} (${entries.length})`);
  }
}

/** A step with no picture and nothing else to show is left out of the report; one with checks stays (no browser). */
test('empty steps are left out', async () => {
  const steps = new Recorded('T', { url: () => 'about:blank' } as unknown as Page, os.tmpdir());
  await steps.runWithoutPicture('empty', 'test', async () => {});
  await steps.runWithoutPicture('with checks', 'test', () => steps.line('PASS  something', STATUS.PASS));
  await steps.runWithoutPicture('with a file', 'test', () => steps.file('Checks', 'text/plain', Buffer.from('PASS')));
  expect(steps.written).toEqual(['2 with checks (1)', '3 with a file (1)']);
});

/** The PDF text is put together in lines as PDFBox does: the BI checks were written for that layout. */
test.describe('PDF lines', () => {
  const item = (str: string, x: number, y: number) => ({ str, x, y, width: str.length * 2.7, height: 5.4 });

  test('a value printed a little lower stays on its label line', () => {
    expect(lines([item('Bonus Type', 60, 492.8), item('Sum Assured on Death (at inception of the', 288, 496.0),
      item('1,190,000', 466, 492.8), item('policy) Rs.', 326, 489.0)]))
      .toEqual(['Bonus Type Sum Assured on Death (at inception of the 1,190,000', 'policy) Rs.']);
  });

  test('a cell of two lines stays two lines', () => {
    expect(lines([item('Riders Opted if', 10, 500), item('8', 60, 497), item('116B058V01', 80, 497), item('Any', 10, 494)]))
      .toEqual(['Riders Opted if 8 116B058V01', 'Any']);
  });
});
