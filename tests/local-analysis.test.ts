// General local-analysis behaviour, written BEFORE the analyzer changes with
// freshly invented phrasings (none copied from any evaluation split).
import { describe, it, expect } from 'vitest';
import { runPipeline } from '../src/core/pipeline';
import { analyzeArithmetic } from '../src/core/analyzers/arithmetic';
import { analyzeContradictions } from '../src/core/analyzers/contradictions';
import { analyzeChart, type ChartGeometry } from '../src/core/analyzers/chart';
import { classifyCheckability } from '../src/core/claims';

const kinds = (s: string) => analyzeArithmetic(s).map((f) => f.kind);
const verdictOf = async (text: string) => (await runPipeline({ text }, { online: true, cloud: null })).claims[0];

describe('percentage-change claims', () => {
  it.each([
    ['The library hiked late fees by 30 percent, from $2 to $3.', 'ARITHMETIC_ERROR'],
    ['Parking went from $10 to $12, an increase of 20%.', 'ARITHMETIC_OK'],
    ['Parking went from $10 to $13, a jump of 20%.', 'ARITHMETIC_ERROR'],
    ['Attendance climbed to 750 from 500, a 50% rise.', 'ARITHMETIC_OK'],
    ['Attendance climbed to 700 from 500, a 50% rise.', 'ARITHMETIC_ERROR'],
    ['Water use dropped by 10% to 450 gallons from 600 gallons.', 'ARITHMETIC_ERROR'],
    ['Fares are up 5 percent: they were $2.00 and are now $2.10.', 'ARITHMETIC_OK'],
    ['The roster shrank from 30 players to 24, which is a 25% cut.', 'ARITHMETIC_ERROR'],
  ])('%s', (s, kind) => {
    expect(kinds(s)).toContain(kind);
  });
});

describe('denominator mistakes', () => {
  it('flags a change computed against the new value instead of the old one', () => {
    const f = analyzeArithmetic('Subscriptions rose from 400 to 500, a 20% increase.');
    const err = f.find((x) => x.kind === 'ARITHMETIC_ERROR');
    expect(err?.message).toMatch(/wrong base|new value|25%/i);
  });
  it.each([
    ['Among 80 nurses surveyed, 20 reported burnout — 40% of staff.', 'ARITHMETIC_ERROR'],
    ['Of the 50 jars tested, 10 were contaminated, or 20%.', 'ARITHMETIC_OK'],
    ['Only 9 out of 36 bridges passed inspection (25%).', 'ARITHMETIC_OK'],
  ])('%s', (s, kind) => {
    expect(kinds(s)).toContain(kind);
  });
});

describe('totals', () => {
  it.each([
    ['The east wing has 45 rooms and the west wing has 35, so the hotel has 90 rooms in total.', 'ARITHMETIC_ERROR'],
    ['Team A scored 12 points and Team B scored 9 points, 21 points combined.', 'ARITHMETIC_OK'],
    ['We collected 300 cans in week one and 250 in week two, together 600 cans.', 'ARITHMETIC_ERROR'],
  ])('%s', (s, kind) => {
    expect(kinds(s)).toContain(kind);
  });
});

describe('contradictions', () => {
  it('same action + same object with different counts', () => {
    const r = analyzeContradictions(['The board hired 12 new teachers in August.', 'Later the board said it hired 7 new teachers.']);
    expect([...r.values()].flat().some((f) => f.kind === 'CONTRADICTION')).toBe(true);
  });
  it('different objects are not contradictions', () => {
    const r = analyzeContradictions(['The board hired 12 teachers.', 'The board hired 7 coaches.']);
    expect([...r.values()].flat().some((f) => f.kind === 'CONTRADICTION')).toBe(false);
  });
  it('different years are not contradictions', () => {
    const r = analyzeContradictions(['In 2019 the club had 200 members.', 'In 2024 the club had 350 members.']);
    expect([...r.values()].flat().some((f) => f.kind === 'CONTRADICTION')).toBe(false);
  });
});

describe('opinions and uncheckable claims', () => {
  it.each([
    'Winter is the dreamiest time of year, hands down.',
    'Nothing compares to a home-cooked meal.',
    'Her new novel is simply brilliant.',
    'Vinyl just sounds warmer than streaming, period.',
    'This is the cutest puppy ever.',
  ])('%s → OPINION', (s) => {
    expect(classifyCheckability(s, false)).toBe('OPINION');
  });
  it.each([
    'The museum opened in 1998.',
    'The bridge is the longest suspension bridge in the state.',
    'Coffee contains caffeine.',
  ])('%s → FACTUAL', (s) => {
    expect(classifyCheckability(s, false)).toBe('FACTUAL');
  });
});

describe('charts', () => {
  const geo = (o: Partial<ChartGeometry>): ChartGeometry => ({ isChart: true, yTicks: [], xLabels: [], valueLabels: [], title: '', ...o });
  const ticks = (vals: number[]) => vals.map((v, i) => ({ value: v, y: 100 + i * 50 })).reverse().map((t, i, a) => ({ value: t.value, y: a.length - i }));
  it('missing baseline + exaggerated scaling is MISLEADING', () => {
    const f = analyzeChart(geo({ yTicks: [{ value: 104, y: 10 }, { value: 102, y: 60 }, { value: 100, y: 110 }], valueLabels: [101, 103.5], title: 'Sales by region' }), 'Sales by region');
    expect(f.map((x) => x.kind)).toContain('VISUAL_EXAGGERATION');
  });
  it('zero-based axis is not flagged', () => {
    const f = analyzeChart(geo({ yTicks: [{ value: 100, y: 10 }, { value: 50, y: 60 }, { value: 0, y: 110 }], valueLabels: [40, 90], title: 'Revenue' }), 'Revenue');
    expect(f).toHaveLength(0);
  });
  it('long-term language over a short window is cherry-picked', () => {
    const f = analyzeChart(geo({ yTicks: [{ value: 60, y: 10 }, { value: 40, y: 60 }, { value: 20, y: 110 }], xLabels: [{ value: 2022, x: 1 }, { value: 2023, x: 2 }], title: 'Rents have risen for generations' }), 'Rents have risen for generations');
    expect(f.map((x) => x.kind)).toContain('CHERRY_PICKED_WINDOW');
  });
  void ticks;
});

describe('false certainty', () => {
  it('certainty language is flagged but never decides a verdict alone', async () => {
    const c = await verdictOf('This supplement is guaranteed to reverse aging, no doubt about it.');
    expect(c.manipulation.map((m) => m.category)).toContain('FALSE_CERTAINTY');
    expect(c.verdict).not.toBe('FALSE');
  });
});

describe('end-to-end local verdicts', () => {
  it.each([
    ['The library hiked late fees by 30 percent, from $2 to $3.', 'FALSE'],
    ['Among 80 nurses surveyed, 20 reported burnout — 40% of staff.', 'FALSE'],
    ['The east wing has 45 rooms and the west wing has 35, so the hotel has 90 rooms in total.', 'FALSE'],
    ['Nothing compares to a home-cooked meal.', 'NOT_CHECKABLE'],
  ])('%s → %s', async (s, v) => {
    const c = await verdictOf(s);
    expect(c.verdict).toBe(v);
    expect(c.route).not.toBe('CLOUD_SANITIZED');
  });
});
