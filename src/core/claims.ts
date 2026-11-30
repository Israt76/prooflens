// Claim extraction and checkability classification (deterministic).
// Operates on the *redacted* text, so every derived string is already safe.

import type { Checkability } from './types';

const ABBREV = /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|St|vs|etc|e\.g|i\.e|U\.S|U\.K|Inc|Ltd|Jr|Sr|No|approx|Fig|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec))\.$/i;

const UI_NOISE = /^(?:reply|replies|retweet|retweets|repost|reposts|like|likes|share|follow|following|views?|quote|bookmark|more|translate post|show more|see more|\d+(?:\.\d+)?[kKmM]?|·|\d+[hmsd]|\d+ (?:min|mins|hours?|days?) ago|edited|sponsored|promoted|[•·|]+)$/i;

const UI_TOKEN = /^(?:reply|replies|retweets?|reposts?|likes?|share|follow|following|views?|quote|bookmarks?|more|translate|show|see|edited|sponsored|promoted|ago|min|mins|hours?|days?|\d+(?:\.\d+)?[kKmM]?|\d+[hmsd]|[-–—·•|]+)$/i;

function contentWords(line: string): number {
  return line
    .replace(/\[[A-Z_]+_\d+\]/g, ' ')
    .split(/\s+/)
    .filter((t) => t && /[A-Za-z0-9]/.test(t) && !UI_TOKEN.test(t.replace(/[.,!?:;]+$/, ''))).length;
}

function isHeaderLike(line: string): boolean {
  if (contentWords(line) > 3) return false;
  if (/\[[A-Z_]+_\d+\]/.test(line)) return true;
  return line.split(/\s+/).every((w) => /^[A-Z@\[(0-9#]/.test(w) || UI_TOKEN.test(w));
}

/** Normalise OCR / pasted text into paragraphs. */
export function normalizeText(text: string): string {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim());
  // Drop pure UI chrome lines ("Reply 845 Reposts 1.2K Likes Share", "2h").
  const kept = lines.filter((l) => l.length > 0 && !(l.split(/\s+/).every((tok) => UI_TOKEN.test(tok.replace(/[.,!?:;]+$/, ''))) || UI_NOISE.test(l)));
  // Join wrapped lines: a line not ending in terminal punctuation continues,
  // unless either side is a header-like line (name/handle/label/timestamp).
  let out = '';
  for (const l of kept) {
    const prev = out.split('\n').pop() ?? '';
    if (!out) out = l;
    else if (
      /[.!?:,"”)]$/.test(out) ||
      /^[A-Z][A-Za-z ]{1,20}:/.test(l) ||
      /^[A-Z][A-Za-z -]{1,20}:/.test(prev) ||
      /^[-•*]\s/.test(l) ||
      isHeaderLike(prev) ||
      (isHeaderLike(l) && !/^[a-z]/.test(l))
    ) out += '\n' + l;
    else out += ' ' + l;
  }
  return out;
}

export function splitSentences(text: string): string[] {
  const paragraphs = normalizeText(text).split(/\n+/);
  const out: string[] = [];
  for (const p of paragraphs) {
    let buf = '';
    const parts = p.split(/(?<=[.!?])\s+(?=["“(\[]?[A-Z0-9$])/);
    for (const part of parts) {
      buf = buf ? `${buf} ${part}` : part;
      if (ABBREV.test(buf)) continue;
      out.push(buf.trim());
      buf = '';
    }
    if (buf.trim()) out.push(buf.trim());
  }
  return out.filter(Boolean);
}

const OPINION = /\b(?:(?:beats?|tops?|outshines?) [^.]{0,40}every (?:single )?time|can(?:not|'t|not) beat|the most (?!(?:populous|numerous|dangerous|expensive|productive|effective|extensive|massive|active|venomous|poisonous|valuable|profitable|reliable|common|visited|used|spoken|abundant|prestigious)\b)[a-z]+(?:ing|ful|ous|ive|able|ic)\b|nothing (?:compares|beats|tops|comes close)|no contest|end of story|(?:sounds|tastes|looks|feels|smells) (?:better|worse|nicer|richer|warmer|cooler|fresher|[a-z]+er) than|dreamiest|hands down|tastiest|friendliest|nicest|coolest|prettiest|funniest|cutest|yummiest|loveliest|happiest|best-looking|most (?:delicious|charming|welcoming|stylish|fun|exciting|boring|annoying|beautiful|amazing|incredible)|i think|i believe|i feel|in my (?:opinion|view)|imo|imho|personally|best|worst|greatest|beautiful|ugly|amazing|awesome|terrible|awful|horrible|overrated|underrated|boring|delicious|tasty|disgusting|lovely|favou?rite|deserves?|should(?:n't)?|ought to|must-see|masterpiece|the most (?:beautiful|fun|exciting|annoying|boring|elegant)|more fun|better than|worse than|cooler|nicer|prettier|love|hate|wonderful|fantastic|gorgeous|ridiculous|stupid|genius|brilliant)\b/i;
const UNFALSIFIABLE = /\b(?:for a reason|meant to be|destiny|destined|karma|the universe (?:wants|is telling)|deep down|in another life|spiritual(?:ly)?|soul|will (?:someday|one day|eventually)|some day|it is possible that|who knows|nobody can say|god'?s plan|fate|vibes?|energy is)\b/i;
const FACT_ANCHOR = /\d|%|\b(?:percent|million|billion|study|studies|survey|data|according|report(?:ed)?|research|official|census|record|announced|law|approved|banned|confirmed|founded|located|discovered|caused|causes|linked|increase|decrease|population|rate|average|ceo|president|minister|government|nasa|cdc|fda)\b/i;
const MATH_WORDS = new Set([
  'from', 'to', 'is', 'a', 'an', 'the', 'increase', 'decrease', 'percent', 'of', 'rise', 'rose', 'fell', 'drop',
  'out', 'in', 'which', 'means', 'that', 'equals', 'plus', 'minus', 'times', 'half', 'double', 'doubled', 'tripled',
  'going', 'change', 'growth', 'by', 'total', 'sum', 'and', 'are', 'was', 'were', 'gives', 'makes', 'exactly',
  'jump', 'jumped', 'decline', 'declined', 'increased', 'decreased', 'goes', 'up', 'down', 'or', 'it', 'be', 'would', 'so', 'of', 'equal', 'than', 'more',
  'percentage', 'points', 'point', 'same', 'as', 'moving', 'just', 'about', 'roughly', 'around', 'work', 'works', 'come', 'comes',
]);

const IMPERATIVE = /^(?:please\s+)?(?:share|retweet|repost|forward|click|read|watch|like|follow|spread|tell|send|subscribe|sign|call|text|join|don'?t|do not|wake up|look|see|check out|act|help)\b/i;

/**
 * Splits a leading attribution ("Forwarded by [HANDLE_1]:", "Sent from [PERSON_1]'s phone ([PHONE_1]):",
 * "[PERSON_1] says") from the claim itself. The attribution stays on the device.
 */
export function splitAttribution(sentence: string): { attribution: string; core: string } {
  const m = /^(.{0,80}?\[[A-Z_]+_\d+\][^:]{0,40}?):\s+(.+)$/.exec(sentence);
  if (m && m[2].split(/\s+/).length >= 4) return { attribution: m[1], core: m[2] };
  const m3 = /^(.{0,100}?\[[A-Z_]+_\d+\][^—;]{0,60}?)(?:\s+[—–-]{1,2}\s+|;\s+)(?:also,?\s+|anyway,?\s+|btw,?\s+|and\s+)?(.+)$/i.exec(sentence);
  if (m3 && m3[2].split(/\s+/).length >= 4 && !/\[[A-Z_]+_\d+\]/.test(m3[2])) return { attribution: m3[1], core: cleanQuestion(m3[2]) };
  const m2 = /^(.{0,60}?\[(?:PERSON|HANDLE)_\d+\](?: \([^)]*\))?,? (?:says|said|claims|claimed|told (?:me|us|staff|everyone|the class|parents)|wrote|posted|shared|thinks|insists|swears|keeps saying)(?: that)?),?\s+(.+)$/i.exec(sentence);
  if (m2 && m2[2].split(/\s+/).length >= 4) return { attribution: m2[1], core: m2[2] };
  return { attribution: '', core: cleanQuestion(sentence) };
}

/** "did u know the Dead Sea is the lowest point on land?" -> "the Dead Sea is the lowest point on land." */
function cleanQuestion(s: string): string {
  const m = /^(?:[a-z ,]*?)(?:did (?:you|u|ya) know|is it true that|fun fact:?)\s+(?:that\s+)?(.+?)\??$/i.exec(s);
  if (!m) return s;
  const core = m[1].trim();
  return core.charAt(0).toUpperCase() + core.slice(1) + (/[.!]$/.test(core) ? '' : '.');
}

export function isClaimCandidate(sentence: string): boolean {
  const all = sentence.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w));
  const words = sentence.replace(/\[[A-Z_]+_\d+\]/g, ' ').split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w));
  if (words.length < 4) return false;
  if ((all.length - words.length) / all.length > 0.4) return false;
  if (IMPERATIVE.test(sentence.trim())) return false;
  // Vague rhetorical asides ("They think we won't notice.") carry no checkable content.
  if (/^(?:they|we|you|it|this|that|he|she)\b/i.test(sentence) && !/\d/.test(sentence) && !/\s[A-Z]/.test(sentence) && words.length < 9) return false;
  if (/\?$/.test(sentence.trim()) && !/\b(?:did (?:you|u|ya) know|is it true that|fun fact)\b/i.test(sentence)) return false;
  if (/^(?:subject|re|fwd|date|sent|to|from|cc|tel|phone|email|address)\s*:/i.test(sentence)) return false;
  if (/^(?:hi|hello|hey|dear|thanks|thank you|regards|best|sincerely|cheers)\b[^.]{0,40}[,!.]?$/i.test(sentence)) return false;
  return true;
}

export function classifyCheckability(sentence: string, hasArithmetic: boolean): Checkability {
  const s = sentence.replace(/\[[A-Z_]+_\d+\]/g, ' ');
  if (hasArithmetic) {
    const content = s.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w && !MATH_WORDS.has(w));
    if (content.length <= 1) return 'SELF_CONTAINED';
  }
  if (UNFALSIFIABLE.test(s) && !/\d/.test(s)) return 'UNFALSIFIABLE';
  if (OPINION.test(s) && !FACT_ANCHOR.test(s)) return 'OPINION';
  return 'FACTUAL';
}

export function externalKnowledgeScore(sentence: string, checkability: Checkability): number {
  switch (checkability) {
    case 'SELF_CONTAINED':
      return 0.05;
    case 'OPINION':
      return 0.2;
    case 'UNFALSIFIABLE':
      return 0.25;
    default: {
      let s = 0.7;
      if (/\b(?:[A-Z][a-z]+|[A-Z]{2,})\b/.test(sentence.slice(1))) s += 0.1; // named entity beyond first word
      if (/\d/.test(sentence)) s += 0.05;
      if (/\b(?:study|research|scientists|according|report|data|official|cause[sd]?|linked|proven)\b/i.test(sentence)) s += 0.1;
      return Math.min(1, s);
    }
  }
}

export function complexityScore(sentence: string): number {
  const words = sentence.split(/\s+/).length;
  let s = Math.min(words / 45, 0.45);
  if (/\b(?:because|causes?|caused|leads? to|linked to|due to|results? in|responsible for|associated with|increases the risk|reduces the risk)\b/i.test(sentence)) s += 0.25;
  if ((sentence.match(/\d+/g) ?? []).length >= 3) s += 0.1;
  if (/\b(?:compared|versus|vs\.?|than|relative to)\b/i.test(sentence)) s += 0.1;
  if (/\b(?:vaccine|climate|inflation|gdp|genetic|quantum|immun\w+|emission\w*|carbon|tariff\w*|statistic\w*|mortality|incidence)\b/i.test(sentence)) s += 0.1;
  return Math.min(1, s);
}
