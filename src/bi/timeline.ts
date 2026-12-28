import { Check, Result } from './check';

/** One point of the BI popup's Benefit Timeline, as the site draws it: "Age 10 - 2026", "Start Investing", "₹ 150000.0 yearly for 10 years". */
export interface TimelinePoint {
  title: string;
  ageTime: string;
  description: string;
}

/**
 * What the popup's Benefit Timeline section showed. shown = the picture, with the points it was drawn from;
 * no data = "No Benefit timeline data available"; none = the popup has no such section; popup closed = not looked at.
 */
export interface Timeline {
  state: 'shown' | 'no data' | 'none' | 'popup closed';
  points: TimelinePoint[];
  file: string;
  problem: string;
}

const WHERE = 'Benefit Timeline';

/**
 * Investment and savings plans must show a timeline with a value at every point: an age and year, and an amount.
 * Term plans have none (INFO).
 */
export function verifyTimeline(timeline: Timeline, isTerm: boolean): Check[] {
  const wanted = 'points with age, year and amount';
  switch (timeline.state) {
    case 'popup closed':
      return [new Check('Benefit Timeline', '', 'not checked: the BI popup is not open', Result.INFO, WHERE)];
    case 'none':
      return [isTerm
        ? new Check('Benefit Timeline', '', 'this term plan\'s BI popup has none', Result.INFO, WHERE)
        : new Check('Benefit Timeline', wanted, 'no Benefit Timeline in the BI popup', Result.FAIL, 'BI popup')];
    case 'no data':
      return [new Check('Benefit Timeline', wanted, '"No Benefit timeline data available"', Result.FAIL, WHERE)];
    case 'shown':
      break;
  }
  if (timeline.points.length === 0) {
    const why = timeline.problem !== '' ? timeline.problem : 'no points';
    return [new Check('Benefit Timeline', wanted, why, Result.FAIL, WHERE)];
  }
  const checks = timeline.points.map((point) => {
    const missing: string[] = [];
    if (!/age\s*\d+/i.test(point.ageTime)) {
      missing.push('age');
    }
    if (!/\b(19|20)\d{2}\b/.test(point.ageTime)) {
      missing.push('year');
    }
    if (amount(point.description) <= 0) {
      missing.push('amount');
    }
    const found = `'${point.ageTime}', '${point.description}'` + (missing.length > 0 ? ` (no ${missing.join(', ')})` : '');
    return new Check(point.title || 'Point', 'age, year and amount', found, missing.length > 0 ? Result.FAIL : Result.PASS, WHERE);
  });
  if (timeline.file === '') {
    checks.push(new Check('Benefit Timeline picture', 'downloaded', timeline.problem || 'no file', Result.FAIL, WHERE));
  }
  return checks;
}

/** The first rupee amount of a line: "₹ 150000.0 yearly" = 150000, "Total ₹ 15,00,000 invested." = 1500000. */
export function amount(line: string): number {
  const found = /₹\s*([0-9][0-9,]*(?:\.[0-9]+)?)/.exec(line);
  return found ? Number(found[1].replace(/,/g, '')) : 0;
}
