// Internal contradiction detection across sentences of the same input.

import type { Finding } from '../types';
import { NUM, parseNum, fmt } from '../numbers';

const STOP = new Set(['the', 'a', 'an', 'this', 'that', 'its', 'their', 'our', 'total', 'new', 'number', 'rate', 'level', 'it', 'which', 'and', 'of', 'in']);
const TIME = /\b(19|20)\d{2}\b|\b(last|next|previous|prior) (year|month|week|quarter|decade)\b|\byesterday\b|\bin the past\b|\bpreviously\b|\bused to\b|\bearlier\b|\bago\b/i;

interface Measure {
  key: string;
  value: number;
  unit: string;
  sentenceIdx: number;
  raw: string;
}

const UP = /\b(rose|risen|increased|grew|jumped|climbed|surged|soared|went up|spiked|doubled|tripled)\b/i;
const DOWN = /\b(fell|dropped|declined|decreased|plunged|plummeted|shrank|went down|halved|was cut|were cut)\b/i;

function measures(sentence: string, idx: number): Measure[] {
  const out: Measure[] = [];
  const re = new RegExp(`\\b([a-z]+(?:\\s+[a-z]+)?)\\s+(?:is|was|are|were|stood at|stands at|reached|hit|totaled|totalled|of|at|came to|numbered)\\s+(?:about\\s+|exactly\\s+|just\\s+)?(${NUM})\\s?(%|percent|people|deaths|cases|students|users|votes|dollars|jobs|homes|points)?`, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(sentence))) {
    const words = m[1].toLowerCase().split(/\s+/).filter((w) => !STOP.has(w));
    if (!words.length) continue;
    const v = parseNum(m[2]);
    if (v == null) continue;
    // Skip years masquerading as values
    if (v >= 1900 && v <= 2100 && !m[3]) continue;
    out.push({ key: words[words.length - 1], value: v, unit: (m[3] ?? '').replace('percent', '%'), sentenceIdx: idx, raw: m[0] });
  }
  // General "<action> N <object>" (e.g. "hired 12 new teachers", "approved 9 parks").
  const re2 = new RegExp(`\\b([a-z]{3,}?)(?:ed|es|s|d)?\\s+(?:about\\s+|nearly\\s+|over\\s+|more than\\s+|at least\\s+|only\\s+)?(${NUM})\\s+(?:new\\s+|more\\s+|additional\\s+)?([a-z]{3,})`, 'gi');
  while ((m = re2.exec(sentence))) {
    const v = parseNum(m[2]);
    if (v == null || (v >= 1900 && v <= 2100)) continue;
    const verb = m[1].toLowerCase();
    if (STOP.has(verb) || ['was', 'were', 'are', 'from', 'than', 'with', 'about', 'and', 'the', 'for', 'per'].includes(verb)) continue;
    out.push({ key: `${verb} ${m[3].toLowerCase()}`, value: v, unit: '', sentenceIdx: idx, raw: m[0] });
  }
  return out;
}

/** Crude stem so paraphrased nouns compare equal (participants/participation, attendees/attendance). */
export function stemKey(w: string): string {
  const x = w.toLowerCase().replace(/(?:ations?|ants?|ees?|ances?|ers?|ings?|ments?|ies|es|s)$/, '');
  return x.slice(0, 6);
}

const NOUN_STOP = new Set(['the', 'a', 'an', 'of', 'and', 'same', 'that', 'this', 'its', 'their', 'later', 'new', 'more', 'about', 'nearly', 'over', 'total', 'million', 'billion', 'thousand', 'percent', 'people', 'per', 'year', 'years', 'day', 'days', 'time', 'times']);

/** Phrasing-independent measures: "N <noun>", "put <noun phrase> at N", "<noun> will cost N". */
function stemMeasures(sentence: string, idx: number): Measure[] {
  const out: Measure[] = [];
  const add = (words: string[], raw: string, num: string) => {
    const v = parseNum(num);
    if (v == null || (v >= 1900 && v <= 2100 && !/[$,]/.test(num))) return;
    const unit = /[$€£]/.test(num) ? '$' : '';
    for (const w of words) {
      if (!w || NOUN_STOP.has(w.toLowerCase()) || w.length < 4) continue;
      out.push({ key: `S:${stemKey(w)}`, value: v, unit, sentenceIdx: idx, raw });
    }
  };
  let m: RegExpExecArray | null;
  const n1 = new RegExp(`(${NUM})\\s+(?:new\\s+|more\\s+)?([a-z]{4,})`, 'gi');
  while ((m = n1.exec(sentence))) add([m[2]], m[0], m[1]);
  const put = new RegExp(`\\b(?:put|puts|estimated|estimates|placed|pegged|pegs|set)\\s+((?:[a-z]+\\s+){1,5}?)at\\s+(?:about\\s+|nearly\\s+)?(${NUM})`, 'gi');
  while ((m = put.exec(sentence))) add(m[1].trim().split(/\s+/), m[0], m[2]);
  const cost = new RegExp(`\\b([a-z]{4,})\\s+(?:will\\s+|would\\s+)?(?:cost|costs|totaled|totalled|reached)\\s+(?:about\\s+|nearly\\s+)?(${NUM})`, 'gi');
  while ((m = cost.exec(sentence))) add([m[1], 'cost'], m[0], m[2]);
  return out;
}

export function analyzeContradictions(sentences: string[]): Map<number, Finding[]> {
  const result = new Map<number, Finding[]>();
  const add = (i: number, f: Finding) => {
    const arr = result.get(i) ?? [];
    arr.push(f);
    result.set(i, arr);
  };
  const all = sentences.flatMap((s, i) => [...measures(s, i), ...stemMeasures(s, i)]);
  const seenPairs = new Set<string>();
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i];
      const b = all[j];
      if (a.sentenceIdx === b.sentenceIdx) continue;
      if (a.key !== b.key || (a.unit && b.unit && a.unit !== b.unit)) continue;
      if (TIME.test(sentences[a.sentenceIdx]) !== TIME.test(sentences[b.sentenceIdx])) continue;
      if (TIME.test(sentences[a.sentenceIdx]) && TIME.test(sentences[b.sentenceIdx])) continue;
      const rel = Math.abs(a.value - b.value) / Math.max(Math.abs(a.value), Math.abs(b.value), 1e-9);
      const pairKey = `${a.sentenceIdx}-${b.sentenceIdx}`;
      if (rel > 0.05 && !seenPairs.has(pairKey)) {
        seenPairs.add(pairKey);
        const f: Finding = {
          kind: 'CONTRADICTION', confidence: 0.88,
          message: `The text gives two different values for the same quantity ("${a.key.replace(/^S:/, '')}…"): ${fmt(a.value)} and ${fmt(b.value)}.`,
          evidence: `"${a.raw}" vs "${b.raw}"`,
        };
        add(a.sentenceIdx, f);
        add(b.sentenceIdx, f);
      }
    }
  }
  // Direction contradictions: "<subject> rose" vs "<subject> fell" in the same input.
  const subjects: { key: string; dir: 1 | -1; idx: number }[] = [];
  sentences.forEach((s, idx) => {
    if (TIME.test(s)) return;
    const re = /\b([a-z]+)\s+(?:has\s+|have\s+|had\s+)?(?:\w+ly\s+)?(rose|risen|increased|grew|jumped|climbed|surged|soared|went up|spiked|doubled|tripled|fell|dropped|declined|decreased|plunged|plummeted|shrank|went down|halved)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s))) {
      const key = m[1].toLowerCase();
      if (STOP.has(key) || key.length < 4) continue;
      subjects.push({ key, dir: UP.test(m[2]) ? 1 : DOWN.test(m[2]) ? -1 : 1, idx });
    }
  });
  for (let i = 0; i < subjects.length; i++) {
    for (let j = i + 1; j < subjects.length; j++) {
      const a = subjects[i];
      const b = subjects[j];
      if (a.idx !== b.idx && a.key === b.key && a.dir !== b.dir) {
        const f: Finding = {
          kind: 'CONTRADICTION', confidence: 0.85,
          message: `The text says "${a.key}" both increased and decreased over the same (unspecified) period.`,
        };
        add(a.idx, f);
        add(b.idx, f);
      }
    }
  }
  return result;
}
