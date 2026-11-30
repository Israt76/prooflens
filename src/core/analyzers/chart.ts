// Misleading-chart detection from OCR geometry: finds the y-axis tick labels,
// x-axis labels and value labels, then checks for truncated baselines,
// visual exaggeration and cherry-picked windows. Fully local.

import type { Finding, OcrResult, OcrWord } from '../types';
import { parseNum, fmt } from '../numbers';

export interface ChartGeometry {
  isChart: boolean;
  yTicks: { value: number; y: number }[];
  xLabels: { value: number; x: number }[];
  valueLabels: number[];
  title: string;
}

const MAGNITUDE = /\b(dominat\w*|rocket\w*|skyrocket\w*|soar\w*|explod\w*|huge|massive|enormous|dramatic\w*|tower\w*|dwarf\w*|doubl\w*|tripl\w*|crush\w*|collaps\w*|plummet\w*|surg\w*|spik\w*|record|historic|unprecedented|far (?:more|less|higher|lower)|way (?:more|higher))\b/i;
const LONG_TERM = /\b(decades?|centur(?:y|ies)|long[- ]term|always|histor(?:y|ic|ical|ically)|all[- ]time|never before|never been|ever recorded|on record|ever|generations?)\b/i;

function numericWords(ocr: OcrResult): { w: OcrWord; v: number }[] {
  const out: { w: OcrWord; v: number }[] = [];
  for (const w of ocr.words) {
    if (!/^[$€£]?\d/.test(w.text)) continue;
    const t = w.text.replace(/[^\d.,]/g, '').replace(/[.,]+$/, '');
    const v = parseNum(t);
    if (v == null) continue;
    out.push({ w, v });
  }
  return out;
}

/**
 * Axis tick labels are evenly spaced and linear in y. OCR often drops a
 * decimal point or a digit ("2.7" -> "27", "71" -> "7"), so fit value = a + b*y
 * with a Theil–Sen estimator and keep only ticks that agree with the fit.
 */
export function robustTicks(pts: { value: number; y: number }[]): { value: number; y: number }[] {
  if (pts.length < 3) return [];
  const sorted = [...pts].sort((a, b) => a.y - b.y);
  const slopes: number[] = [];
  for (let i = 0; i < sorted.length; i++)
    for (let j = i + 1; j < sorted.length; j++)
      if (sorted[j].y - sorted[i].y > 1) slopes.push((sorted[j].value - sorted[i].value) / (sorted[j].y - sorted[i].y));
  if (!slopes.length) return [];
  const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const b = med(slopes);
  if (!(b < 0)) return []; // values must decrease downward
  const a = med(sorted.map((p) => p.value - b * p.y));
  const ys = sorted.map((p) => p.y);
  const step = Math.abs(b) * med(ys.slice(1).map((y, i) => y - ys[i]).filter((d) => d > 1));
  const tol = Math.max(step * 0.3, 1e-9);
  const inliers = sorted.filter((p) => Math.abs(p.value - (a + b * p.y)) <= tol);
  if (inliers.length < 3) return [];
  // Replace values with the fitted (rounded) ones so a misread tick cannot skew min/max.
  const decimals = Math.max(0, ...inliers.map((p) => (String(p.value).split('.')[1] ?? '').length));
  return inliers.map((p) => ({ y: p.y, value: Number((a + b * p.y).toFixed(Math.min(decimals, 4))) }));
}

export function chartGeometry(ocr: OcrResult): ChartGeometry {
  const nums = numericWords(ocr);
  const cx = (w: OcrWord) => (w.bbox.x0 + w.bbox.x1) / 2;
  const cy = (w: OcrWord) => (w.bbox.y0 + w.bbox.y1) / 2;
  // y-axis: numbers in the left 22% sharing a right edge (x1) within tolerance.
  const left = nums.filter((n) => cx(n.w) < ocr.width * 0.22);
  let col: { w: OcrWord; v: number }[] = [];
  for (const anchor of left) {
    const c = left.filter((n) => Math.abs(n.w.bbox.x1 - anchor.w.bbox.x1) < ocr.width * 0.025);
    if (c.length > col.length) col = c;
  }
  let yTicks = robustTicks(col.map((n) => ({ value: n.v, y: cy(n.w) })));
  let orientation: 'vertical' | 'horizontal' = 'vertical';
  if (yTicks.length < 3) {
    // Horizontal bar charts: the value axis runs along the bottom, increasing left -> right.
    const low = nums.filter((n) => cy(n.w) > ocr.height * 0.72);
    let row: { w: OcrWord; v: number }[] = [];
    for (const anchor of low) {
      const r = low.filter((n) => Math.abs(cy(n.w) - cy(anchor.w)) < ocr.height * 0.02);
      if (r.length > row.length) row = r;
    }
    const isYears = row.length > 0 && row.every((n) => n.v >= 1900 && n.v <= 2100);
    if (!isYears) {
      // map x -> pseudo-y by negating, so robustTicks' "decreasing downward" rule applies
      const fitted = robustTicks(row.map((n) => ({ value: n.v, y: -cx(n.w) })));
      if (fitted.length >= 3) {
        yTicks = fitted;
        orientation = 'horizontal';
        for (const n of row) col.push(n);
      }
    }
  }
  // x-axis: numbers in the bottom 25% sharing a baseline.
  const bottom = orientation === 'horizontal' ? [] : nums.filter((n) => cy(n.w) > ocr.height * 0.72 && !yTicks.some((t) => Math.abs(t.y - cy(n.w)) < 2 && n.v === t.value));
  let xLabels: { value: number; x: number }[] = [];
  for (const anchor of bottom) {
    const row = bottom.filter((n) => Math.abs(cy(n.w) - cy(anchor.w)) < ocr.height * 0.02);
    if (row.length > xLabels.length) xLabels = row.map((n) => ({ value: n.v, x: cx(n.w) }));
  }
  xLabels.sort((a, b) => a.x - b.x);
  const used = new Set<OcrWord>(col.map((n) => n.w));
  for (const n of nums) {
    if (xLabels.some((l) => l.value === n.v && Math.abs(l.x - cx(n.w)) < 1)) used.add(n.w);
  }
  const titleZone = ocr.words.filter((w) => cy(w) < ocr.height * 0.14 && !used.has(w));
  const title = titleZone.map((w) => w.text).join(' ').trim();
  const valueLabels = nums
    .filter((n) => !used.has(n.w) && cy(n.w) > ocr.height * 0.14 && cx(n.w) > ocr.width * 0.15)
    .map((n) => n.v)
    .filter((v) => !(v >= 1900 && v <= 2100));
  return { isChart: yTicks.length >= 3, yTicks, xLabels, valueLabels, title };
}

export function analyzeChart(geo: ChartGeometry, claimText: string): Finding[] {
  const out: Finding[] = [];
  if (!geo.isChart) return out;
  const values = geo.yTicks.map((t) => t.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const magnitude = MAGNITUDE.test(claimText) || MAGNITUDE.test(geo.title);
  if (min > 0 && (max - min) / max < 0.6) {
    out.push({
      kind: 'TRUNCATED_AXIS',
      confidence: magnitude ? 0.88 : 0.6,
      message: `The y-axis starts at ${fmt(min)}, not 0 (range ${fmt(min)}–${fmt(max)}), which visually magnifies small differences${magnitude ? ' — and the caption uses dramatic language' : ''}.`,
      evidence: `y-axis ticks: ${values.map(fmt).join(', ')}`,
    });
  }
  // OCR sometimes drops a decimal point in bar labels ("8.1" -> "81"): repair when
  // dividing by 10/100 lands the value inside the axis range.
  const repaired = geo.valueLabels.map((v) => {
    if (v >= min && v <= max * 1.2) return v;
    for (const d of [10, 100]) if (v / d >= min && v / d <= max) return v / d;
    return v;
  });
  const vals = repaired.filter((v) => v >= min && v <= max * 1.2);
  if (min > 0 && vals.length >= 2) {
    const hi = Math.max(...vals);
    const lo = Math.min(...vals);
    if (lo > min && lo > 0) {
      const visual = (hi - min) / (lo - min);
      const actual = hi / lo;
      const factor = visual / actual;
      if (factor >= 2) {
        out.push({
          kind: 'VISUAL_EXAGGERATION',
          confidence: 0.92,
          message: `Bars look ${visual.toFixed(1)}× different, but the labelled values (${fmt(lo)} vs ${fmt(hi)}) differ by only ${actual.toFixed(2)}× — a ${factor.toFixed(1)}× visual exaggeration.`,
          evidence: `values: ${vals.map(fmt).join(', ')}; baseline ${fmt(min)}`,
        });
      }
      if (/\bdoubl\w*/i.test(claimText) && actual < 1.6) {
        out.push({ kind: 'ARITHMETIC_ERROR', confidence: 0.9, message: `The caption implies doubling, but the chart's own values show ×${actual.toFixed(2)}.` });
      }
    }
  }
  const years = geo.xLabels.map((l) => l.value).filter((v) => v >= 1900 && v <= 2100);
  if (years.length >= 2 && LONG_TERM.test(claimText + ' ' + geo.title)) {
    const span = Math.max(...years) - Math.min(...years);
    if (span < 10) {
      out.push({
        kind: 'CHERRY_PICKED_WINDOW',
        confidence: span <= 4 ? 0.85 : 0.7,
        message: `The caption makes a long-term claim, but the chart only covers ${Math.min(...years)}–${Math.max(...years)} (${span} year${span === 1 ? '' : 's'}).`,
      });
    }
  }
  return out;
}
