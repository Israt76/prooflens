// Local arithmetic consistency checks. These need no outside knowledge: if a
// sentence says "rose 50% from 40 to 50", the numbers contradict themselves.

import type { Finding } from '../types';
import { NUM, parseNum, fmt, approxEqual } from '../numbers';

const UP = 'rose|rise|rises|risen|increased|increase|increases|grew|grow|grown|growth|jumped|jump|climbed|surged|soared|went up|up|gained|boosted|higher|spiked|spike';
const DOWN = 'fell|fall|falls|fallen|dropped|drop|drops|declined|decline|decreased|decrease|decreases|down|cut|plunged|plummeted|shrank|shrunk|lower|lost|slashed|reduced|reduction|dip|dipped';
const PCT = String.raw`(\d+(?:\.\d+)?)\s?(?:%|percent|per cent)`;


const CHANGE_WORDS = new RegExp(`\\b(?:${UP}|${DOWN}|hike[ds]?|hiking|raised?|raises|jump|surge|boost|gain|growth|cut|slide|slid|shed)\\b`, 'i');

/** Finds an (old, new) pair from ordering cues: "from A to B", "to B from A", "was A and is now B". */
function oldNew(s: string): { a: number; b: number; ev: string }[] {
  const pairs: { a: number; b: number; ev: string }[] = [];
  const gap = String.raw`(?:\s+[a-z]+){0,3}?`;
  const pats: [RegExp, (m: RegExpExecArray) => [string, string]][] = [
    [new RegExp(`\\bfrom\\s+(${NUM})${gap}\\s+to\\s+(${NUM})`, 'gi'), (m) => [m[1], m[2]]],
    [new RegExp(`\\bto\\s+(${NUM})${gap}\\s+from\\s+(${NUM})`, 'gi'), (m) => [m[2], m[1]]],
    [new RegExp(`\\b(?:was|were|used to be|had been|cost)\\s+(?:about\\s+)?(${NUM})${gap}[^.%]{0,30}?\\b(?:(?:is|are)\\s+now|now\\s+(?:is|are|costs?)|now)\\s+(${NUM})`, 'gi'), (m) => [m[1], m[2]]],
  ];
  for (const [re, pick] of pats) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(s))) {
      const [ra, rb] = pick(m);
      const a = parseNum(ra);
      const b = parseNum(rb);
      if (a == null || b == null || a === 0) continue;
      if (a >= 1900 && a <= 2100 && b >= 1900 && b <= 2100) continue; // year ranges
      pairs.push({ a, b, ev: m[0] });
    }
  }
  return pairs;
}

function checkPercentChange(s: string, out: Finding[]): void {
  if (/percentage points?/i.test(s)) return;
  const pcts = [...s.matchAll(new RegExp(PCT, 'gi'))].map((m) => Number(m[1]));
  if (pcts.length !== 1) return;
  if (!CHANGE_WORDS.test(s)) return;
  const pairs = oldNew(s);
  if (!pairs.length) return;
  const { a, b, ev } = pairs[0];
  const pct = pcts[0];
  const actual = ((b - a) / a) * 100;
  const upWord = new RegExp(`\\b(?:${UP}|hike[ds]?|raised?|jump|surge|boost|gain|growth)\\b`, 'i').test(s);
  const downWord = new RegExp(`\\b(?:${DOWN}|slide|slid|shed)\\b`, 'i').test(s);
  const stated = upWord && !downWord ? 1 : downWord && !upWord ? -1 : 0;
  if (stated !== 0 && actual !== 0 && Math.sign(actual) !== stated) {
    out.push({ kind: 'ARITHMETIC_ERROR', confidence: 0.95, message: `Direction mismatch: the text describes a ${stated > 0 ? 'rise' : 'fall'}, but ${fmt(a)} → ${fmt(b)} is a ${actual > 0 ? 'rise' : 'fall'} of ${fmt(Math.abs(actual))}%.`, evidence: ev });
    return;
  }
  if (approxEqual(pct, Math.abs(actual), 1, 0.05)) {
    out.push({ kind: 'ARITHMETIC_OK', confidence: 0.95, message: `${fmt(a)} → ${fmt(b)} is a ${fmt(Math.abs(actual))}% change, consistent with the stated ${fmt(pct)}%.`, evidence: ev });
    return;
  }
  const vsNew = (Math.abs(b - a) / b) * 100;
  const wrongBase = approxEqual(pct, vsNew, 0.5, 0.03);
  out.push({
    kind: 'ARITHMETIC_ERROR', confidence: 0.95,
    message: wrongBase
      ? `Wrong base: ${fmt(pct)}% is the change relative to the new value (${fmt(b)}). Relative to the original ${fmt(a)}, ${fmt(a)} → ${fmt(b)} is ${fmt(Math.abs(actual))}%.`
      : `Stated ${fmt(pct)}% change, but ${fmt(a)} → ${fmt(b)} is actually ${fmt(Math.abs(actual))}%.`,
    evidence: ev,
  });
}

function checkMultiples(s: string, out: Finding[]): void {
  const re = new RegExp(`\\b(doubled|tripled|quadrupled|halved|quintupled|in half|by half)\\b[^.]*?\\bfrom\\s+(${NUM})\\s+(?:\\w+\\s+){0,2}?to\\s+(${NUM})`, 'gi');
  const re2 = new RegExp(`\\bfrom\\s+(${NUM})\\s+(?:\\w+\\s+){0,2}?to\\s+(${NUM})[^.]{0,40}?\\b(doubl\\w*|tripl\\w*|quadrupl\\w*|halv\\w*)`, 'gi');
  const factor: Record<string, number> = { doubl: 2, tripl: 3, quadrupl: 4, halv: 0.5, quintupl: 5, 'in half': 0.5, 'by half': 0.5 };
  const handle = (word: string, aRaw: string, bRaw: string, evidence: string) => {
    const a = parseNum(aRaw);
    const b = parseNum(bRaw);
    if (a == null || b == null || a === 0) return;
    const k = Object.keys(factor).find((p) => word.toLowerCase().startsWith(p));
    if (!k) return;
    const expected = factor[k];
    const ratio = b / a;
    if (Math.abs(ratio - expected) / expected <= 0.12) {
      out.push({ kind: 'ARITHMETIC_OK', confidence: 0.95, message: `${fmt(a)} → ${fmt(b)} is ×${ratio.toFixed(2)}, consistent with "${word}".`, evidence });
    } else {
      out.push({ kind: 'ARITHMETIC_ERROR', confidence: 0.95, message: `"${word}" implies ×${expected}, but ${fmt(a)} → ${fmt(b)} is ×${ratio.toFixed(2)}.`, evidence });
    }
  };
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) handle(m[1], m[2], m[3], m[0]);
  while ((m = re2.exec(s))) handle(m[3], m[1], m[2], m[0]);
}

function checkFractions(s: string, out: Finding[]): void {
  // "120 out of 400 (45%)", "3 in 4 people — 75% —", "18 of 24 students, or 75%"
  const re = new RegExp(`(${NUM})\\s+(?:out of|in|of)\\s+(${NUM})\\b[^.%]{0,40}?${PCT}`, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const a = parseNum(m[1]);
    const b = parseNum(m[2]);
    const pct = Number(m[3]);
    if (a == null || b == null || b === 0 || a > b) continue;
    const actual = (a / b) * 100;
    if (approxEqual(pct, actual, 1.5, 0.04)) {
      out.push({ kind: 'ARITHMETIC_OK', confidence: 0.95, message: `${fmt(a)} of ${fmt(b)} is ${fmt(actual)}%, consistent with the stated ${fmt(pct)}%.`, evidence: m[0] });
    } else {
      out.push({ kind: 'ARITHMETIC_ERROR', confidence: 0.95, message: `${fmt(a)} of ${fmt(b)} is ${fmt(actual)}%, not ${fmt(pct)}%.`, evidence: m[0] });
    }
  }
  // "Among 80 nurses surveyed, 20 reported ... 40%" / "Of the 50 jars tested, 10 were ..., or 20%"
  const re5 = new RegExp(`(?:^|[,;:]\\s*|\\b)(?:of|among|out of)\\s+(?:the\\s+|all\\s+|those\\s+)?(${NUM})\\s+[a-z]+(?:\\s+[a-z]+){0,3}?,\\s+(?:only\\s+|just\\s+)?(${NUM})\\b[^.%]{0,60}?${PCT}`, 'gi');
  while ((m = re5.exec(s))) {
    const b = parseNum(m[1]);
    const a = parseNum(m[2]);
    const pct = Number(m[3]);
    if (a == null || b == null || b === 0 || a > b) continue;
    const actual = (a / b) * 100;
    const ok = approxEqual(pct, actual, 1.5, 0.04);
    out.push({ kind: ok ? 'ARITHMETIC_OK' : 'ARITHMETIC_ERROR', confidence: 0.95, message: ok ? `${fmt(a)} of ${fmt(b)} is ${fmt(actual)}%, consistent with the stated ${fmt(pct)}%.` : `${fmt(a)} of ${fmt(b)} is ${fmt(actual)}%, not ${fmt(pct)}%.`, evidence: m[0] });
  }
  // "We polled 250 parents and 175 of them, about 80%, ..."
  const re4 = new RegExp(`(${NUM})\\s+[a-z]+(?:\\s+[a-z]+)?,?\\s+and\\s+(${NUM})\\s+of\\s+them\\b[^.%]{0,30}?${PCT}`, 'gi');
  while ((m = re4.exec(s))) {
    const b = parseNum(m[1]);
    const a = parseNum(m[2]);
    const pct = Number(m[3]);
    if (a == null || b == null || b === 0 || a > b) continue;
    const actual = (a / b) * 100;
    const ok = approxEqual(pct, actual, 1.5, 0.04);
    out.push({ kind: ok ? 'ARITHMETIC_OK' : 'ARITHMETIC_ERROR', confidence: 0.95, message: ok ? `${fmt(a)} of ${fmt(b)} is ${fmt(actual)}%, consistent with the stated ${fmt(pct)}%.` : `${fmt(a)} of ${fmt(b)} is ${fmt(actual)}%, not ${fmt(pct)}%.`, evidence: m[0] });
  }
  // "Out of 50 applicants, 30 were accepted — a 70% acceptance rate"
  const re3 = new RegExp(`\\bout of\\s+(${NUM})\\s+[a-z]+(?:\\s+[a-z]+)?,\\s+(${NUM})\\b[^.%]{0,50}?${PCT}`, 'gi');
  while ((m = re3.exec(s))) {
    const b = parseNum(m[1]);
    const a = parseNum(m[2]);
    const pct = Number(m[3]);
    if (a == null || b == null || b === 0 || a > b) continue;
    const actual = (a / b) * 100;
    const ok = approxEqual(pct, actual, 1.5, 0.04);
    out.push({ kind: ok ? 'ARITHMETIC_OK' : 'ARITHMETIC_ERROR', confidence: 0.95, message: ok ? `${fmt(a)} of ${fmt(b)} is ${fmt(actual)}%, consistent with the stated ${fmt(pct)}%.` : `${fmt(a)} of ${fmt(b)} is ${fmt(actual)}%, not ${fmt(pct)}%.`, evidence: m[0] });
  }
  // "X% of N is/are/= M"
  const re2 = new RegExp(`${PCT}\\s+of\\s+(${NUM})\\s+(?:\\w+\\s+){0,2}?(?:is|are|equals|=|means|comes to|works out to)\\s+(?:about\\s+|roughly\\s+)?(${NUM})`, 'gi');
  while ((m = re2.exec(s))) {
    const pct = Number(m[1]);
    const n = parseNum(m[2]);
    const v = parseNum(m[3]);
    if (n == null || v == null) continue;
    const actual = (pct / 100) * n;
    const ok = approxEqual(v, actual, 0.5, 0.03);
    out.push({
      kind: ok ? 'ARITHMETIC_OK' : 'ARITHMETIC_ERROR', confidence: 0.95,
      message: ok ? `${fmt(pct)}% of ${fmt(n)} is ${fmt(actual)}, consistent.` : `${fmt(pct)}% of ${fmt(n)} is ${fmt(actual)}, not ${fmt(v)}.`,
      evidence: m[0],
    });
  }
}

const TOTAL_AFTER = /\b(?:a total of|for a total of|totals?|totall?ing(?: of)?|together(?: they [a-z]+)?|altogether|combined total of|in all,?|sum of|adds? up to|comes? to)\s*$/i;
const TOTAL_BEFORE = /^\s*(?:[a-z-]+\s+){0,5}?(?:in total|in all|combined|altogether|overall|total)\b/i;

function numberTokens(s: string): { v: number; start: number; end: number; raw: string }[] {
  const re = new RegExp(NUM, 'gi');
  const out: { v: number; start: number; end: number; raw: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (/^[a-z]/i.test(m[0])) continue; // skip number words for totals
    const after = s.slice(m.index + m[0].length, m.index + m[0].length + 9);
    if (/^\s?(?:%|percent)/i.test(after)) continue;
    const v = parseNum(m[0]);
    if (v == null) continue;
    if (v >= 1900 && v <= 2100 && !/[$,]/.test(m[0])) continue;
    out.push({ v, start: m.index, end: m.index + m[0].length, raw: m[0] });
  }
  return out;
}

function checkTotals(s: string, out: Finding[]): void {
  const nums = numberTokens(s);
  if (nums.length >= 3) {
    // the total is the number right after a total cue, or right before one
    let ti = nums.findIndex((n) => TOTAL_AFTER.test(s.slice(Math.max(0, n.start - 40), n.start)));
    if (ti < 0) ti = nums.findIndex((n) => TOTAL_BEFORE.test(s.slice(n.end, n.end + 30)));
    if (ti >= 2) {
      const addends = nums.slice(0, ti);
      const c = nums[ti].v;
      const sum = addends.reduce((x, y) => x + y.v, 0);
      const ok = Math.abs(sum - c) <= Math.max(0.5, c * 0.01);
      out.push({
        kind: ok ? 'ARITHMETIC_OK' : 'ARITHMETIC_ERROR', confidence: 0.92,
        message: ok ? `${addends.map((a) => fmt(a.v)).join(' + ')} = ${fmt(c)}, consistent.` : `${addends.map((a) => fmt(a.v)).join(' + ')} = ${fmt(sum)}, not the stated total of ${fmt(c)}.`,
        evidence: s.slice(nums[0].start, nums[ti].end),
      });
    }
  }
  // explicit "A + B = C"
  const re2 = /(\d+(?:\.\d+)?)\s*([+\-x×*])\s*(\d+(?:\.\d+)?)\s*=\s*(\d+(?:\.\d+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = re2.exec(s))) {
    const a = Number(m[1]);
    const b = Number(m[3]);
    const c = Number(m[4]);
    const r = m[2] === '+' ? a + b : m[2] === '-' ? a - b : a * b;
    const ok = Math.abs(r - c) < 1e-9;
    out.push({ kind: ok ? 'ARITHMETIC_OK' : 'ARITHMETIC_ERROR', confidence: 0.97, message: ok ? `${m[0]} is correct.` : `${m[1]} ${m[2]} ${m[3]} = ${fmt(r)}, not ${m[4]}.`, evidence: m[0] });
  }
}

function checkShares(s: string, out: Finding[]): void {
  // Mutually exclusive shares of one group that add to more than 100%.
  if (!/\b(said|voted|chose|prefer(?:red)?|support(?:ed)?|oppose[d]?|agree[d]?|disagree[d]?|answered|picked|are|were)\b/i.test(s)) return;
  if (/\b(multiple|more than one|could choose|select all)\b/i.test(s)) return;
  const pcts = [...s.matchAll(new RegExp(PCT, 'gi'))].map((m) => Number(m[1]));
  if (pcts.length < 2 || pcts.length > 4) return;
  if (!/\b(while|and|but|whereas|with the rest|rest)\b/i.test(s)) return;
  if (!/\b(of (?:respondents|voters|people|users|students|participants|those surveyed|americans|adults|customers|parents|employees|patients)|respondents|voters|surveyed|poll)\b/i.test(s)) return;
  const sum = pcts.reduce((a, b) => a + b, 0);
  if (sum > 100.5) {
    out.push({ kind: 'ARITHMETIC_ERROR', confidence: 0.85, message: `Shares of the same group add up to ${fmt(sum)}%, which exceeds 100%.`, evidence: pcts.map((p) => `${p}%`).join(' + ') });
  }
}

export function analyzeArithmetic(sentence: string): Finding[] {
  const out: Finding[] = [];
  checkPercentChange(sentence, out);
  checkMultiples(sentence, out);
  checkFractions(sentence, out);
  checkTotals(sentence, out);
  checkShares(sentence, out);
  return out;
}
