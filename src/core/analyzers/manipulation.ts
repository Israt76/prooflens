// Manipulation-language and false-certainty indicators (lexicon + patterns).
// These never decide a verdict alone; they inform the report and the router.

import type { Finding, ManipulationIndicator } from '../types';

const LEXICON: Record<ManipulationIndicator['category'], RegExp[]> = {
  URGENCY: [
    /\bshare (?:this )?(?:before|now|immediately|asap|with everyone)\b[^.!]*/i,
    /\bbefore (?:it'?s|they) (?:deleted|removed|taken down|banned|censored)\b/i,
    /\bact (?:now|fast|immediately)\b/i,
    /\bdon'?t wait\b/i,
    /\bwake up\b/i,
    /\bspread the word\b/i,
    /\bshare widely\b/i,
    /\bbefore it'?s too late\b/i,
    /\bonly \d+ (?:hours|days) left\b/i,
  ],
  OUTRAGE: [
    /\b(?:shocking|outrageous|disgusting|horrifying|unbelievable|insane|terrifying|jaw-dropping|scandalous|sickening)\b/i,
    /\byou won'?t believe\b/i,
    /\bthis should make (?:you|everyone) (?:angry|furious|sick)\b/i,
    /!{2,}/,
  ],
  FALSE_CERTAINTY: [
    /\b100\s?% (?:proven|certain|true|guaranteed|effective|safe)\b/i,
    /\b(?:scientifically|medically|clinically) proven\b/i,
    /\b(?:undeniabl[ey]|indisputabl[ey]|irrefutabl[ey]|unquestionabl[ey])\b/i,
    /\b(?:it is|it's) a (?:proven )?fact\b/i,
    /\bno doubt(?: about it)?\b/i,
    /\bguaranteed to\b/i,
    /\bcompletely (?:cures?|eliminates?|prevents?)\b/i,
    /\bcures? (?:all|every|cancer|diabetes)\b/i,
    /\bsettled science\b/i,
  ],
  VAGUE_AUTHORITY: [
    /\b(?:experts|scientists|doctors|studies|researchers|insiders|sources) (?:say|agree|confirm|have shown|show|admit)\b/i,
    /\ba (?:new )?study (?:shows|proves|found)\b/i,
    /\baccording to (?:a|one) (?:new |recent )?(?:study|report|survey)\b/i,
    /\beveryone knows\b/i,
    /\bit is well known\b/i,
    /\bmany people are saying\b/i,
  ],
  CONSPIRACY: [
    /\bthey don'?t want you to know\b/i,
    /\b(?:the )?(?:mainstream )?media (?:won'?t|will not|refuses to) (?:tell|report|show)\b/i,
    /\bwhat they'?re (?:not telling|hiding)\b/i,
    /\bcover[- ]?up\b/i,
    /\bbig pharma\b/i,
    /\bwake up,? sheeple\b/i,
    /\bsecretly\b/i,
  ],
  ABSOLUTE: [
    /\b(?:always|never|everyone|no one|nobody|every single|all of them)\b/i,
  ],
};

export function analyzeManipulation(sentence: string): { indicators: ManipulationIndicator[]; findings: Finding[] } {
  const indicators: ManipulationIndicator[] = [];
  for (const [cat, patterns] of Object.entries(LEXICON) as [ManipulationIndicator['category'], RegExp[]][]) {
    for (const re of patterns) {
      const m = re.exec(sentence);
      if (m) {
        indicators.push({ category: cat, phrase: m[0].trim().slice(0, 60) });
        break; // one indicator per category per sentence
      }
    }
  }
  // ABSOLUTE alone is weak; only keep it when another indicator is present.
  const strong = indicators.filter((i) => i.category !== 'ABSOLUTE');
  const kept = strong.length ? indicators : [];
  const findings: Finding[] = [];
  const certainty = kept.find((i) => i.category === 'FALSE_CERTAINTY');
  if (certainty) {
    findings.push({ kind: 'FALSE_CERTAINTY', confidence: 0.5, message: `Overstated certainty ("${certainty.phrase}") — real evidence is rarely absolute.` });
  }
  if (kept.length >= 1) {
    findings.push({
      kind: 'MANIPULATION', confidence: Math.min(0.3 + 0.12 * kept.length, 0.7),
      message: `${kept.length} manipulation indicator${kept.length > 1 ? 's' : ''}: ${kept.map((k) => k.category.toLowerCase().replace('_', ' ')).join(', ')}.`,
    });
  }
  return { indicators: kept, findings };
}
