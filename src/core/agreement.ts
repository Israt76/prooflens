// Logical agreement between a verdict and verified evidence quotes.
//
// Authentic, relevant quotes are necessary but NOT sufficient, and keyword or
// number overlap alone never establishes a verdict. A quote sentence counts as
// SUPPORTING the claim only if, structurally:
//   • it is about the same subject (in the sentence, or the source title for an
//     omitted subject such as "Its elevation …");
//   • it covers the claim's content words and states the same relation: the
//     claim's verb is present and the subject/object roles are not reversed
//     (passive voice is accounted for);
//   • a comparison ("larger than") has the same dimension, direction and order;
//   • negation, scoped to the clause that carries the claim's predicate, agrees;
//   • every number, year and duration in the claim is matched in ONE clause,
//     bound to the claim's subject (not to another entity or another date), with
//     exact equality for exact quantities and stated precision respected.
// A sentence CONTRADICTS the claim only when the same structure is established
// and one of: a bound value conflicts, the scoped polarity is opposite, the
// comparison is reversed, or an asymmetric relation is reversed.
//   SUPPORTED          → some sentence supports and none contradicts.
//   FALSE              → some sentence contradicts and none supports.
//   MISLEADING / MIXED → some sentence is about the same relation and supports,
//                        contradicts or matches a specific fact.
// Everything else is reported as not agreeing (→ UNVERIFIED).

import { STOP } from './keywords';

type Kind = 'number' | 'year' | 'duration';
export interface Fact {
  kind: Kind;
  value: number; // durations are in days
  unit: string; // normalized unit ('' for unitless)
  raw: string;
  pos: number; // token index
  approx: boolean; // "about", "roughly", "every month" …
  bound: '>' | '<' | null; // "more than", "under" …
  prec: number; // smallest stated unit (e.g. 1 for "206", 0.01 for "8848.86", 1e5 for "3.9 million")
  partial?: boolean; // "500 of them", "including 30", "12 of the 50": a part, not the total
}

const WORDNUM: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, dozen: 12,
};
const SCALE: Record<string, number> = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 };
const DAYS: Record<string, number> = {
  second: 1 / 86400, minute: 1 / 1440, hour: 1 / 24, day: 1, week: 7, fortnight: 14, month: 30.44, year: 365.25, decade: 3652.5, century: 36525,
};
const ADVERB: Record<string, string> = { hourly: 'hour', daily: 'day', nightly: 'day', weekly: 'week', monthly: 'month', yearly: 'year', annually: 'year' };
const UNIT_ALIASES: [RegExp, string][] = [
  [/^(?:km|kms|kilomet(?:re|er)s?)$/, 'km'],
  [/^(?:mi|miles?)$/, 'mi'],
  [/^(?:m|met(?:re|er)s?)$/, 'm'],
  [/^(?:cm|centimet(?:re|er)s?)$/, 'cm'],
  [/^(?:ft|feet|foot)$/, 'ft'],
  [/^(?:kg|kilograms?|kilos?)$/, 'kg'],
  [/^(?:lb|lbs|pounds?)$/, 'lb'],
  [/^(?:%|percent)$/, '%'],
  [/^(?:°c|celsius)$/, 'C'],
  [/^(?:°f|fahrenheit)$/, 'F'],
  [/^(?:people|persons|inhabitants|residents|population)$/, 'people'],
];
const STOP_UNIT = new Set(['of', 'and', 'or', 'the', 'a', 'an', 'in', 'on', 'at', 'to', 'by', 'from', 'with', 'per', 'is', 'are', 'was', 'were', 'times', 'which', 'that', 'than', 'more', 'less', 'about', 'around', 'over', 'nearly', 'some', 'each', 'every']);
const TIME_UNIT = /^(second|minute|hour|day|week|fortnight|month|year|decade|centur(?:y|ie))s?$/;
const APPROX = new Set(['about', 'approximately', 'around', 'roughly', 'nearly', 'almost', 'circa', 'some', 'estimated', 'approx', '~']);
const BOUND_GT = new Set(['over', 'above', 'exceeding']);
const BOUND_LT = new Set(['under', 'below']);
const MONTHS = new Set(['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']);

const AUX = new Set(['is', 'are', 'was', 'were', 'be', 'been', 'being', 'am', 'has', 'have', 'had', 'does', 'do', 'did']);
const BE = new Set(['is', 'are', 'was', 'were', 'be', 'been', 'being', 'am']);
const DO = new Set(['does', 'do', 'did']);
const IRR: Record<string, string> = {
  wrote: 'writ', written: 'writ', write: 'writ', writes: 'writ', built: 'build', bought: 'buy', sold: 'sell', led: 'lead', taught: 'teach',
  ate: 'eat', eaten: 'eat', sank: 'sink', sunk: 'sink', began: 'begin', begun: 'begin', won: 'win', flew: 'fly', flown: 'fly',
  became: 'become', gave: 'give', given: 'give', made: 'make', held: 'hold', went: 'go', gone: 'go', came: 'come', ran: 'run',
  drew: 'draw', drawn: 'draw', grew: 'grow', grown: 'grow', knew: 'know', known: 'know', beat: 'beat', beaten: 'beat',
  fought: 'fight', thought: 'think', brought: 'bring', caught: 'catch', saw: 'see', seen: 'see', took: 'take', taken: 'take',
  fell: 'fall', fallen: 'fall', rose: 'rise', risen: 'rise', lost: 'lose', spoke: 'speak', spoken: 'speak', stole: 'steal', stolen: 'steal',
  froze: 'freeze', frozen: 'freeze', shot: 'shoot', struck: 'strike', swam: 'swim', sang: 'sing', sung: 'sing', told: 'tell', found: 'found',
};
/** Relations whose reversal makes the claim false (A orbits B ⇒ not B orbits A). */
const ASYM = new Set(['orbit', 'revolv', 'invent', 'writ', 'discover', 'defeat', 'beat', 'conquer', 'precede', 'preced', 'succeed', 'found', 'build', 'design', 'paint', 'compos', 'kill', 'eat', 'hunt', 'prey', 'caus', 'teach', 'replac', 'acquir', 'buy', 'own', 'invad', 'annex', 'colonis', 'coloniz', 'creat', 'direct', 'father', 'parent', 'win']);
const NEGATORS = new Set(['not', 'never', 'no', 'cannot', 'cant', 'isnt', 'arent', 'wasnt', 'werent', 'doesnt', 'dont', 'didnt', 'wont', 'hasnt', 'havent', 'hadnt', 'neither', 'nor']);
const MYTH = new Set(['myth', 'misconception', 'untrue', 'incorrect', 'false', 'falsehood', 'misbelief']);

// Quantifiers, modality and time.
const UNIVERSAL = new Set(['all', 'every', 'each', 'always', 'everywhere', 'everyone', 'everybody']);
const PARTIAL: Record<string, number> = {
  some: 1, several: 1, certain: 1, sometimes: 1, occasionally: 1, various: 1,
  many: 2, often: 2, frequently: 2, commonly: 2,
  most: 3, mostly: 3, usually: 3, generally: 3, typically: 3, majority: 3, largely: 3, mainly: 3,
};
const LOW = new Set(['few', 'rarely', 'seldom', 'hardly']);
const HEDGE = new Set(['may', 'might', 'could', 'possibly', 'potentially', 'perhaps', 'likely', 'unlikely', 'probably', 'suggest', 'suggests', 'suggested', 'expected', 'projected', 'predicted', 'forecast', 'believed', 'thought', 'alleged', 'allegedly', 'reportedly', 'purportedly', 'linked', 'associated', 'risk', 'possible', 'speculated', 'hypothesized', 'hypothesised']);
const FORMER = new Set(['former', 'formerly', 'previously', 'ceased', 'defunct', 'abolished', 'dissolved', 'retired', 'discontinued', 'decommissioned']);
const CURRENT = new Set(['currently', 'now', 'still', 'today', 'presently', 'remains', 'remain', 'current', 'nowadays']);
const PLANNED = new Set(['planned', 'plans', 'plan', 'planning', 'scheduled', 'proposed', 'proposes', 'propose', 'intends', 'intend', 'intended', 'aims', 'aim', 'slated', 'upcoming', 'prospective', 'envisioned', 'envisaged']);
const TOTAL = new Set(['total', 'altogether', 'overall', 'combined']);
const FRAME = new Set(['claim', 'claims', 'claimed', 'claiming', 'say', 'says', 'said', 'saying', 'believe', 'believes', 'belief', 'beliefs', 'rumor', 'rumors', 'rumour', 'rumours', 'rumored', 'rumoured', 'myth', 'myths', 'misconception', 'misconceptions', 'idea', 'notion', 'legend', 'theory', 'theories', 'theorist', 'theorists', 'conspiracy', 'allege', 'alleges', 'alleged', 'allegedly', 'purport', 'purports', 'purported', 'purportedly', 'assert', 'asserts', 'asserted', 'argue', 'argues', 'argued', 'insist', 'insists', 'insisted', 'contend', 'contends', 'contended', 'hoax']);
const DEBUNK = new Set(['false', 'falsely', 'disproven', 'disproved', 'debunked', 'myth', 'myths', 'misconception', 'misconceptions', 'unfounded', 'baseless', 'hoax', 'untrue', 'incorrect', 'wrong', 'refuted', 'discredited', 'fabricated', 'erroneous', 'inaccurate']);
// Population subgroups: evidence about one of these is not evidence about everyone (or another subgroup).
const PLURAL: Record<string, string> = { children: 'child', men: 'man', women: 'woman', larvae: 'larva', teeth: 'tooth', mice: 'mouse', geese: 'goose' };
const SUBGROUP_WORDS = ['adult', 'child', 'kid', 'infant', 'newborn', 'baby', 'toddler', 'teen', 'teenager', 'adolescent', 'youth', 'elderly', 'senior', 'man', 'woman', 'male', 'female', 'boy', 'girl', 'pregnant', 'smoker', 'nonsmoker', 'patient', 'student', 'juvenile', 'larva', 'calf', 'pup', 'cub', 'chick', 'embryo', 'fetus', 'foetus', 'veteran', 'retiree', 'minor', 'worker', 'queen', 'drone'];
// Prepositions that introduce a location or condition ("in its London office", "at the summit").
const PREP = new Set(['in', 'at', 'on', 'under', 'during', 'near', 'within', 'inside', 'outside', 'among', 'across']);
const PP_IGNORE = new Set(['exactly', 'precisely', 'approximately', 'average', 'general', 'particular', 'addition', 'fact', 'practice', 'contrast', 'turn', 'order', 'part', 'total', 'recent', 'years', 'year', 'time', 'times', 'which', 'whole']);
// Abstention cues: context the claim must share, or there is no definitive verdict.
const UNCERTAIN = new Set(['study', 'studies', 'research', 'researchers', 'preliminary', 'inconclusive', 'unclear', 'uncertain', 'unknown', 'debated', 'debate', 'controversial', 'disputed', 'contested', 'hypothesis', 'hypothesized', 'hypothesised', 'evidence', 'limited', 'conflicting', 'emerging', 'observational', 'correlation', 'correlated', 'trial', 'trials', 'experiment', 'experiments', 'survey', 'surveys', 'findings', 'found']);
const AGE = new Set(['age', 'aged', 'ages', 'old', 'older', 'younger', 'elderly']);
const CONDITION = new Set(['if', 'unless', 'only', 'except', 'excluding', 'provided', 'assuming', 'whether', 'when', 'whenever']);
const TEMPORAL = new Set(['during', 'since', 'historically', 'between', 'until', 'till', 'then']);
const QUALIFIER_WORDS = new Set([...PLANNED, ...TOTAL, ...UNIVERSAL, ...Object.keys(PARTIAL), ...LOW, ...HEDGE, ...FORMER, ...CURRENT, 'will', 'shall', 'longer', 'once', 'until']);

interface Quant { univ: boolean; rank: number | null; low: boolean; notAll: boolean }
function quantOf(toks: Tok[]): Quant {
  const q: Quant = { univ: false, rank: null, low: false, notAll: false };
  toks.forEach((t, i) => {
    if (t.fact) return;
    const prevNot = /^(not|nor)$/.test(toks[i - 1]?.w ?? '');
    if (UNIVERSAL.has(t.w)) {
      if (prevNot) q.notAll = true;
      else q.univ = true;
    } else if (PARTIAL[t.w] !== undefined) q.rank = Math.max(q.rank ?? 0, PARTIAL[t.w]);
    else if (LOW.has(t.w) && toks[i - 1]?.w !== 'a') q.low = true;
    else if (t.w === 'few' && toks[i - 1]?.w === 'a') q.rank = Math.max(q.rank ?? 0, 1);
  });
  return q;
}
/** Can evidence quantified as `e` establish a claim quantified as `c`? */
function quantAgreement(c: Quant, e: Quant): 'ok' | 'narrower' | 'contradict' {
  if (e.notAll) return c.univ ? 'contradict' : 'narrower';
  if (c.univ) return e.univ ? 'ok' : 'narrower';
  if (c.low) return e.low ? 'ok' : 'narrower';
  if (c.rank != null) {
    if (e.univ) return 'ok';
    if (e.low) return 'narrower';
    if (e.rank != null) return e.rank >= c.rank ? 'ok' : 'narrower';
    return c.rank <= 2 ? 'ok' : 'narrower'; // a generic statement establishes "some"/"many", not "most"
  }
  // generic claim ("Bats eat insects")
  if (e.univ) return 'ok';
  if (e.low || (e.rank != null && e.rank < 2)) return 'narrower';
  return 'ok';
}
const hedgedIn = (toks: Tok[]) => toks.some((t) => !t.fact && HEDGE.has(t.w));
function formerIn(toks: Tok[]): boolean {
  return toks.some((t, i) => {
    if (FORMER.has(t.w)) return true;
    if (t.w === 'longer' && toks[i - 1]?.w === 'no') return true;
    if (t.w === 'used' && toks[i + 1]?.w === 'to') return true;
    if (t.w === 'once' && BE.has(toks[i - 1]?.w ?? '')) return true;
    if (/^(until|till|to)$/.test(t.w) && toks[i + 1]?.fact && /^\d{4}$/.test(toks[i + 1].w)) return true; // "until 1960", "from 1976 to 2003"
    return false;
  });
}
const currentIn = (toks: Tok[]) => toks.some((t) => CURRENT.has(t.w));
const futureIn = (toks: Tok[]) => toks.some((t) => t.w === 'will' || t.w === 'shall');

// Comparatives: word → dimensions + direction.
const CMP: Record<string, [string[], 1 | -1]> = {
  larger: [['size'], 1], bigger: [['size'], 1], greater: [['size', 'qty'], 1], smaller: [['size'], -1],
  taller: [['height'], 1], higher: [['height', 'level'], 1], shorter: [['height', 'length'], -1], lower: [['height', 'level'], -1],
  longer: [['length'], 1], older: [['age'], 1], younger: [['age'], -1], heavier: [['mass'], 1], lighter: [['mass'], -1],
  faster: [['speed'], 1], slower: [['speed'], -1], hotter: [['temp'], 1], warmer: [['temp'], 1], colder: [['temp'], -1], cooler: [['temp'], -1],
  deeper: [['depth'], 1], shallower: [['depth'], -1], wider: [['width'], 1], narrower: [['width'], -1], farther: [['dist'], 1], further: [['dist'], 1],
  nearer: [['dist'], -1], closer: [['dist'], -1], brighter: [['bright'], 1], dimmer: [['bright'], -1], denser: [['density'], 1],
  stronger: [['strength'], 1], weaker: [['strength'], -1], richer: [['wealth'], 1], poorer: [['wealth'], -1],
  exceeds: [['qty', 'size'], 1], exceeded: [['qty', 'size'], 1], outnumbers: [['qty'], 1], outnumbered: [['qty'], 1], surpasses: [['qty', 'size'], 1], outweighs: [['mass'], 1],
};

export const stemW = (w: string) => IRR[w] ?? PLURAL[w] ?? w.replace(/ies$/, 'y').replace(/(?:es|s|ed|ing)$/, '').replace(/e$/, '');

interface Tok { o: string; w: string; comma: boolean; fact: boolean; cmp: boolean }

function prep(text: string): string {
  let t = text.replace(/\[[A-Z_]+_\d+\]/g, ' ');
  for (let i = 0; i < 3; i++) t = t.replace(/(\d),(\d{3})/g, '$1$2');
  return t
    .replace(/['’]s\b/g, '')
    .replace(/°\s?([CFcf])\b/g, ' °$1')
    .replace(/(\d)(%)/g, '$1 %')
    .replace(/(\d)(km|kg|cm|mi|ft|m)\b/g, '$1 $2')
    .replace(/\s+-\s+|—|–/g, ' , ');
}

function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  for (const piece of prep(text).split(/\s+/)) {
    const comma = /[,;:]["”’)]*$/.test(piece);
    const o = piece.replace(/^[("“'‘[]+|[)"”'’.!?:,;\]]+$/g, '');
    if (!o) {
      if (comma && out.length) out[out.length - 1].comma = true;
      continue;
    }
    out.push({ o, w: o.toLowerCase().replace(/['’]/g, ''), comma, fact: false, cmp: false });
  }
  return out;
}

function unitOf(toks: Tok[], i: number): { unit: string; kind: Kind; mult: number; used: number } {
  let j = i;
  let mult = 1;
  while (toks[j] && SCALE[toks[j].w]) mult *= SCALE[toks[j++].w];
  let t = toks[j]?.w ?? '';
  let extra = 0;
  if (t === 'degrees' || t === 'degree' || t === '°') { t = toks[j + 1]?.w ?? ''; extra = 1; }
  const time = TIME_UNIT.exec(t);
  if (time) return { unit: 'days', kind: 'duration', mult: mult * DAYS[time[1].replace(/ie$/, 'y')], used: j - i + 1 + extra };
  for (const [re, u] of UNIT_ALIASES) if (re.test(t)) return { unit: u, kind: 'number', mult, used: j - i + 1 + extra };
  if (t && /^[a-z]{3,}$/.test(t) && !STOP_UNIT.has(t) && !AUX.has(t) && !MONTHS.has(t)) return { unit: stemW(t), kind: 'number', mult, used: j - i + 1 };
  return { unit: '', kind: 'number', mult, used: j - i };
}

/** Facts in a token list; marks the tokens they consume. */
function factsOf(toks: Tok[]): Fact[] {
  const facts: Fact[] = [];
  const qualifier = (i: number): { approx: boolean; bound: '>' | '<' | null; used: number[] } => {
    const a = toks[i - 1]?.w ?? '';
    const b = toks[i - 2]?.w ?? '';
    if ((a === 'than' && /^(more|greater|over)$/.test(b)) || (a === 'least' && b === 'at')) return { approx: false, bound: '>', used: [i - 1, i - 2] };
    if ((a === 'than' && /^(less|fewer)$/.test(b)) || (a === 'most' && b === 'at') || (a === 'to' && b === 'up')) return { approx: false, bound: '<', used: [i - 1, i - 2] };
    if (BOUND_GT.has(a)) return { approx: false, bound: '>', used: [i - 1] };
    if (BOUND_LT.has(a)) return { approx: false, bound: '<', used: [i - 1] };
    if (APPROX.has(a) || (APPROX.has(b) && a === 'an')) return { approx: true, bound: null, used: [i - 1] };
    return { approx: false, bound: null, used: [] };
  };
  for (let i = 0; i < toks.length; i++) {
    const tok = toks[i].w;
    const tu = TIME_UNIT.exec(tok);
    if (tu && i > 0 && /^(every|each|per|a|an)$/.test(toks[i - 1].w) && !/^\d/.test(toks[i - 2]?.w ?? '')) {
      facts.push({ kind: 'duration', value: DAYS[tu[1].replace(/ie$/, 'y')], unit: 'days', raw: `${toks[i - 1].w} ${tok}`, pos: i, approx: true, bound: null, prec: 0 });
      toks[i].fact = toks[i - 1].fact = true;
      if (/^(once)$/.test(toks[i - 2]?.w ?? '')) toks[i - 2].fact = true;
      continue;
    }
    if (ADVERB[tok]) {
      facts.push({ kind: 'duration', value: DAYS[ADVERB[tok]], unit: 'days', raw: tok, pos: i, approx: true, bound: null, prec: 0 });
      toks[i].fact = true;
      continue;
    }
    let value: number | null = null;
    let decimals = 0;
    if (/^\d+(?:\.\d+)?$/.test(tok)) {
      value = Number(tok);
      decimals = tok.includes('.') ? tok.split('.')[1].length : 0;
    } else if (WORDNUM[tok] !== undefined) value = WORDNUM[tok];
    if (value === null) continue;
    // "Apollo 11", "Windows 10", "July 20": part of a name, not a quantity.
    const prev = toks[i - 1];
    const nx = toks[i + 1]?.w ?? '';
    const quantityNext = !!SCALE[nx] || TIME_UNIT.test(nx) || UNIT_ALIASES.some(([re]) => re.test(nx));
    if (prev && /^[A-Z]/.test(prev.o) && !STOP.has(prev.w) && /^\d+$/.test(tok) && !/^\d{4}$/.test(tok) && !quantityNext) continue;
    const q = qualifier(i);
    if (/^\d{4}$/.test(tok) && value >= 1000 && value <= 2100) {
      const next = toks[i + 1]?.w ?? '';
      // "2,000 employees" is a count, not the year 2000
      const countNoun = /^[a-z]{3,}$/.test(next) && !STOP_UNIT.has(next) && !STOP.has(next) && !AUX.has(next) && !MONTHS.has(next) && !/ed$/.test(next);
      if (!SCALE[next] && !UNIT_ALIASES.some(([re]) => re.test(next)) && !TIME_UNIT.test(next) && !countNoun) {
        facts.push({ kind: 'year', value, unit: 'year', raw: tok, pos: i, approx: q.approx, bound: q.bound, prec: 1 });
        toks[i].fact = true;
        for (const k of q.used) toks[k].fact = true;
        continue;
      }
    }
    const u = unitOf(toks, i + 1);
    facts.push({
      kind: u.kind, value: value * u.mult, unit: u.unit, raw: toks.slice(i, i + 1 + u.used).map((t) => t.w).join(' '), pos: i,
      approx: q.approx, bound: q.bound, prec: Math.pow(10, -decimals) * u.mult,
    });
    for (let k = i; k <= i + u.used; k++) toks[k].fact = true;
    for (const k of q.used) toks[k].fact = true;
    i += u.used;
  }
  // Parts of a whole: "500 of them", "12 of the 50", "30 out of", "including 30", "of which 12", "in X alone".
  for (const f of facts) {
    let end = f.pos;
    while (toks[end + 1]?.fact && end + 1 < toks.length && facts.every((g) => g === f || g.pos !== end + 1)) end++;
    const a1 = toks[end + 1]?.w ?? '';
    const a2 = toks[end + 2]?.w ?? '';
    const b1 = toks[f.pos - 1]?.w ?? '';
    const b2 = toks[f.pos - 2]?.w ?? '';
    if ((a1 === 'of' && /^(them|these|those|which|whom|it)$/.test(a2)) || (a1 === 'out' && a2 === 'of') || a1 === 'alone'
      || (a1 === 'of' && /^(the|its|their|his|her|these|those)$/.test(a2))
      || /^(including|includes|include|included)$/.test(b1) || (b2 === 'of' && /^(which|whom)$/.test(b1)) || (b2 === 'among' && b1 === 'them')) f.partial = true;
  }
  // "Of the university's 40,000 students, 12,000 are …": what follows the comma is a subset.
  if (toks[0]?.w === 'of') {
    const k = toks.findIndex((t) => t.comma);
    if (k > 0 && facts.some((f) => f.pos < k)) for (const f of facts) if (f.pos > k) f.partial = true;
  }
  return facts;
}

/** Kept for callers that only need the facts of a text. */
export function extractFacts(text: string): Fact[] {
  return factsOf(tokenize(text));
}

type Cmp = 'match' | 'conflict' | 'unknown';
function compatible(a: Fact, b: Fact): boolean {
  if (a.kind !== b.kind) return false;
  return a.kind !== 'number' || a.unit === b.unit;
}
/** Claim fact `c` against evidence fact `q`. */
function compare(c: Fact, q: Fact): Cmp {
  if (!!c.partial !== !!q.partial) return 'unknown'; // a part says nothing exact about the total, and vice versa
  if (c.kind === 'year' && !c.bound && !q.bound) return c.value === q.value ? 'match' : 'conflict';
  if (q.bound && !c.bound) {
    // Evidence only bounds the value: it can contradict but never pin the claim's number.
    if (q.bound === '>' ? c.value < q.value : c.value > q.value) return 'conflict';
    return 'unknown';
  }
  if (c.bound && !q.bound) return (c.bound === '>' ? q.value > c.value : q.value < c.value) ? 'match' : 'conflict';
  if (c.bound && q.bound) return c.bound === q.bound && c.value === q.value ? 'match' : 'unknown';
  if (c.approx || q.approx || c.kind === 'duration') {
    const tol = c.kind === 'duration' ? 0.15 : 0.02;
    if (c.kind === 'duration' && !c.approx && !q.approx) {
      // Two exact durations ("27.3 days" vs "27.3 days") use stated precision.
      const p = Math.max(c.prec, q.prec, 1e-9);
      return Math.round(c.value / p) === Math.round(q.value / p) ? 'match' : 'conflict';
    }
    return Math.abs(c.value - q.value) <= tol * Math.max(Math.abs(c.value), Math.abs(q.value), 1e-9) ? 'match' : 'conflict';
  }
  // Exact quantities: equal at the coarser stated precision (8,849 ≈ 8,848.86; 205 ≠ 206).
  const p = Math.max(c.prec, q.prec);
  return Math.round(c.value / p) === Math.round(q.value / p) ? 'match' : 'conflict';
}

// ───────────────────────── sentence structure ─────────────────────────

interface Clause { toks: Tok[]; facts: Fact[]; elliptical: boolean }

function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/).map((s) => s.trim()).filter(Boolean);
}

const isVerbish = (t: Tok) => AUX.has(t.w) || t.w in IRR || /ed$/.test(t.w);

function clausesOf(sentence: string): Clause[] {
  const s = sentence
    .replace(/\([^)]*\)/g, ' ')
    .replace(/,\s*(?:(?:\w+\s+)?of\s+)?(?:which|who|whom|whose|where|when)\b[^,;]*(?:,|(?=[;.!?]|$))/gi, ',');
  const parts = s.split(/;|,?\s+(?:but|whereas|while|although|though|however|yet)\s+|,\s+and\s+|\s+and\s+(?=(?:[^\s;,]+\s+){0,3}[^\s;,]*\d)/i);
  const out: Clause[] = [];
  for (const p of parts) {
    if (!p || !p.trim()) continue;
    const toks = tokenize(p);
    if (!toks.length) continue;
    const facts = factsOf(toks);
    const elliptical = !toks.some((t) => !t.fact && isVerbish(t));
    // "… 9 million people in 2006 and 15 million in 2020": the elided unit carries over.
    if (elliptical && out.length) {
      const prevUnit = [...out[out.length - 1].facts].reverse().find((f) => f.kind === 'number' && f.unit);
      if (prevUnit) for (const f of facts) if (f.kind === 'number' && !f.unit) f.unit = prevUnit.unit;
    }
    out.push({ toks, facts, elliptical });
  }
  return out;
}

const content = (t: Tok) => !t.fact && !t.cmp && !STOP.has(t.w) && !QUALIFIER_WORDS.has(t.w) && !NEGATORS.has(t.w) && !AUX.has(t.w) && !/^(once|twice|than)$/.test(t.w) && t.w.length >= 2 && !/^[^a-z0-9]+$/.test(t.w);

interface CmpParse { dims: string[]; dir: 1 | -1; left: Set<string>; right: Set<string>; word: string }

function parseComparison(toks: Tok[]): CmpParse | null {
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i].w;
    if (toks[i].fact) continue;
    let dims: string[] | null = null;
    let dir: 1 | -1 = 1;
    let end = -1;
    if (/^(more|less|fewer)$/.test(w)) {
      const j = toks.findIndex((t, k) => k > i && k <= i + 3 && t.w === 'than');
      if (j < 0) continue;
      // "more populous than" (adjective) or "more lifetime emissions than" (a quantity of the noun)
      const between = toks.slice(i + 1, j);
      const last = between[between.length - 1];
      dims = !last ? ['qty'] : /(?:ous|ive|ful|ic|al|ble|ent|ant)$/.test(last.w) ? [`adj:${stemW(last.w)}`] : [`noun:${stemW(last.w)}`];
      dir = w === 'more' ? 1 : -1;
      end = j;
    } else if (CMP[w]) {
      [dims, dir] = CMP[w];
      if (/s$|ed$/.test(w)) end = i;
      else {
        // "larger than" or "lower lifecycle emissions than" (a quantity of the noun)
        const j = toks.findIndex((t, k) => k > i && k <= i + 4 && t.w === 'than');
        if (j < 0) continue;
        if (j > i + 1) {
          const noun = stemW(toks[j - 1].w);
          dims = [`noun:${noun}`];
          dir = CMP[w][1];
        }
        end = j;
      }
    } else if (/^[a-z]{3,}er$/.test(w) && toks[i + 1]?.w === 'than') {
      dims = [`word:${w}`];
      end = i + 1;
    } else continue;
    if (toks[end + 1] && toks[end + 1].fact) continue; // "more than 6,000 km" is a bound, not a comparison
    for (let k = i; k <= end; k++) toks[k].cmp = true;
    const left = new Set(toks.slice(0, i).filter(content).map((t) => stemW(t.w)));
    const right = new Set(toks.slice(end + 1).filter(content).map((t) => stemW(t.w)));
    return { dims, dir, left, right, word: w };
  }
  return null;
}

interface ClaimShape {
  S: string[]; // subject stems
  P: string[]; // predicate/object stems
  verb: string | null; // lexical verb stem, or null for aux/copula claims
  hasVerb: boolean;
  passive: boolean;
  neg: boolean;
  cmp: CmpParse | null;
  facts: Fact[];
  all: Set<string>; // every content stem in the claim (for proper-noun ownership)
  quant: Quant;
  hedged: boolean;
  /** tense of a copular/possessive claim ("is the capital" vs "was the capital"); lexical verbs: null */
  tense: 'present' | 'current' | 'past' | 'future' | null;
  /** capitalised subject words (proper names): all must appear in the evidence or its title */
  SProper: string[];
  /** a completed past event ("opened", "was built") */
  event: boolean;
  /** the claim is about a plan ("plans to build") */
  planned: boolean;
  total: boolean;
  /** lower-case words of the claim (to tell which abstention cues it already shares) */
  words: Set<string>;
  /** an undated present-tense or generic claim (a dated source cannot settle it) */
  undated: boolean;
}

const BASE_VERBS = new Set(['produc', 'caus', 'orbit', 'contain', 'eat', 'hunt', 'liv', 'cover', 'emit', 'use', 'need', 'kill', 'prevent', 'reduc', 'increas', 'cur', 'help', 'mak', 'tak', 'grow', 'consum', 'requir', 'includ', 'lead', 'speak', 'travel', 'boil', 'freez', 'melt', 'sleep', 'spread', 'protect', 'affect', 'form', 'flow', 'border', 'weigh', 'measur', 'cost', 'earn', 'generat', 'absorb', 'releas', 'outnumber', 'exceed', 'surpass', 'pump', 'see', 'hear', 'fly', 'swim', 'run', 'lay', 'giv', 'feed', 'drink', 'breath', 'survive', 'surviv', 'shrink', 'expand', 'rotat', 'revolv', 'circl', 'reach', 'span', 'cross', 'connect', 'separat', 'host', 'hold', 'own', 'employ', 'support', 'oppos', 'ban', 'allow', 'remain', 'last', 'spoil', 'rot', 'glow', 'shin', 'turn', 'rais', 'lower', 'improv', 'damag', 'harm', 'heal', 'protect', 'trigger', 'contribut', 'account', 'represent', 'mean', 'equal', 'resembl', 'share', 'lose', 'gain', 'win', 'hav', 'lack']);
const DET = new Set(['the', 'a', 'an', 'more', 'less', 'fewer', 'at', 'in', 'on', 'to', 'from', 'by', 'with', 'about', 'around', 'than', 'its', 'their', 'his', 'her', 'this', 'that', 'these', 'those', 'every', 'each', 'per', 'over', 'under', 'into', 'through', 'across', 'no', 'not', 'some', 'all', 'many', 'most', 'up', 'down', 'out', 'only', 'almost', 'nearly', 'roughly', 'approximately']);

function verbIndex(toks: Tok[]): { idx: number; passive: boolean } {
  let seenContent = false;
  // 1) auxiliaries, irregular past forms and -ed forms after the first content word
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.fact || t.cmp) { if (/^\d/.test(t.w) && seenContent) continue; continue; }
    if (seenContent && AUX.has(t.w)) {
      // "was founded", "is orbited by", "does not have"
      let j = i + 1;
      while (toks[j] && (NEGATORS.has(toks[j].w) || /^(also|often|first|widely|still)$/.test(toks[j].w))) j++;
      const n = toks[j];
      if (n && BE.has(t.w) && (/ed$/.test(n.w) || (n.w in IRR && n.w !== IRR[n.w]))) return { idx: j, passive: true };
      if (n && DO.has(t.w) && !n.fact && !AUX.has(n.w)) return { idx: j, passive: false };
      return { idx: i, passive: false };
    }
    if (seenContent && /^[a-z]/.test(t.o) && (t.w in IRR || (/ed$/.test(t.w) && t.w.length > 4))) return { idx: i, passive: false };
    if (content(t)) seenContent = true;
  }
  // 2) present-tense verbs: score candidates (base-verb lexicon, -s ending, what follows)
  let best = -1;
  let bestScore = 1;
  seenContent = false;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.fact || t.cmp) continue;
    if (seenContent && /^[a-z]/.test(t.o) && !STOP.has(t.w) && !NEGATORS.has(t.w) && !QUALIFIER_WORDS.has(t.w)) {
      const n = toks[i + 1];
      let sc = BASE_VERBS.has(stemW(t.w)) ? 3 : 0;
      if (/[^su]s$/.test(t.w) && t.w.length > 3) sc += 1;
      if (!n || DET.has(n.w) || n.fact || n.cmp || /^[A-Z]/.test(n.o) || NEGATORS.has(n.w)) sc += 2;
      else if (content(n) && /^[a-z]/.test(n.o)) sc -= 1;
      if (sc > bestScore) { bestScore = sc; best = i; }
    }
    if (content(t)) seenContent = true;
  }
  return { idx: best, passive: false };
}

function negatedAt(toks: Tok[], v: number, firstPred: number): boolean {
  for (let p = 0; p < toks.length; p++) {
    const w = toks[p].w;
    if (NEGATORS.has(w)) {
      if (w === 'not' && /^(only|all|every|always|necessarily)$/.test(toks[p + 1]?.w ?? '')) continue;
      if (w === 'no' && toks[p + 1]?.w === 'longer') continue; // "no longer" is a change of state, handled as FORMER
      if (v >= 0 ? p >= v - 3 && p <= v + 2 : firstPred >= 0 && p < firstPred) return true;
    }
    if (MYTH.has(w) && /^(that|belief)$/.test(toks[p + 1]?.w ?? '') && (v < 0 || p < v)) return true;
  }
  return false;
}

function analyzeClaim(claim: string): ClaimShape {
  const toks = tokenize(claim);
  const facts = factsOf(toks);
  const cmp = parseComparison(toks);
  const { idx, passive } = verbIndex(toks);
  const verbTok = idx >= 0 ? toks[idx] : null;
  const verb = verbTok && !AUX.has(verbTok.w) ? stemW(verbTok.w) : null;
  const S: string[] = [];
  const P: string[] = [];
  toks.forEach((t, i) => {
    if (i === idx || !content(t)) return;
    (idx < 0 || i < idx ? S : P).push(stemW(t.w));
  });
  const firstPred = toks.findIndex((t, i) => i > idx && content(t));
  const auxWord = idx >= 0 && !verb ? toks[idx].w : '';
  const tense: ClaimShape['tense'] = futureIn(toks) ? 'future'
    : currentIn(toks) ? 'current'
    : !verb && /^(is|are|am|has|have|does|do)$/.test(auxWord) ? 'present'
    : (!verb && /^(was|were|had|did)$/.test(auxWord)) || formerIn(toks) ? 'past'
    : null;
  // Proper names in the subject's head ("Eiffel Tower", not "… of China" in "Great Wall of China").
  const headEnd = toks.findIndex((t, i) => (idx < 0 || i < idx) && i > 0 && /^(of|in|at|from|on)$/.test(t.w));
  const SProper = [...new Set(toks.filter((t, i) => (idx < 0 || i < idx) && (headEnd < 0 || i < headEnd) && content(t) && /^[A-Z]/.test(t.o)).map((t) => stemW(t.w)))];
  const vw = verbTok?.w ?? '';
  const event = !!verb && (/ed$/.test(vw) || (vw in IRR && !/^(write|writes|beat)$/.test(vw)) || (passive && /^(was|were)$/.test(toks[idx - 1]?.w ?? toks[idx - 2]?.w ?? '')));
  return {
    words: new Set(toks.map((t) => t.w)),
    undated: !facts.some((f) => f.kind === 'year') && !event && tense !== 'past' && !passive,
    SProper, event, planned: toks.some((t) => PLANNED.has(t.w)), total: toks.some((t) => TOTAL.has(t.w)),
    quant: quantOf(toks), hedged: hedgedIn(toks), tense,
    S: [...new Set(S)], P: [...new Set(P)], verb, hasVerb: idx >= 0, passive, neg: negatedAt(toks, idx, firstPred), cmp, facts,
    all: new Set([...S, ...P, ...(verb ? [verb] : [])]),
  };
}

interface SentenceVerdict {
  supports: boolean; contradicts: boolean; aligned: boolean;
  /** literally matches at least part of the claim (same relation and polarity, a fact matched or full support) */
  supportish: boolean;
  /** matches, but the evidence narrows it (some/most), hedges it (may) or dates it (former) */
  qualified: boolean;
  matched: string[]; conflicts: string[]; why: string;
}

function evaluateSentence(c: ClaimShape, sentence: string, titleStems: Set<string>): SentenceVerdict {
  const clauses = clausesOf(sentence);
  const res: SentenceVerdict = { supports: false, contradicts: false, aligned: false, supportish: false, qualified: false, matched: [], conflicts: [], why: '' };
  if (!clauses.length) return { ...res, why: 'empty' };
  const stemsIn = (cl: Clause) => new Set(cl.toks.filter(content).map((t) => stemW(t.w)));
  const sentStems = new Set(clauses.flatMap((cl) => [...stemsIn(cl)]));
  const allWords = [...c.S, ...c.P, ...(c.verb ? [c.verb] : [])];
  const inSent = (s: string) => sentStems.has(s);
  const anchored = (!c.S.length || c.S.some((s) => inSent(s) || titleStems.has(s))) && c.SProper.every((s) => inSent(s) || titleStems.has(s));

  // Verb position in a clause (lexical verb stem, or the first aux after the subject).
  const verbPos = (cl: Clause): number => {
    if (c.verb) return cl.toks.findIndex((t) => !t.fact && stemW(t.w) === c.verb);
    const firstS = cl.toks.findIndex((t) => content(t) && c.S.includes(stemW(t.w)));
    const after = cl.toks.findIndex((t, i) => i > firstS && AUX.has(t.w));
    return after >= 0 ? after : cl.toks.findIndex((t) => AUX.has(t.w));
  };
  const SUB = new Set(SUBGROUP_WORDS.map(stemW));
  const claimSub = c.S.filter((s) => SUB.has(s));
  const popOf = (cl: Clause): 'same' | 'narrower' | 'different' => {
    const v0 = verbPos(cl);
    const region = cl.toks.slice(0, v0 >= 0 ? v0 : cl.toks.length).filter((t) => !t.fact).map((t) => stemW(t.w));
    const evSub = region.filter((s) => SUB.has(s));
    if (claimSub.length) return evSub.some((s) => claimSub.includes(s)) ? 'same' : evSub.length ? 'different' : 'same';
    return evSub.length ? 'narrower' : 'same';
  };
  const hits = (cl: Clause, set: string[]) => cl.toks.filter((t) => content(t) && set.includes(stemW(t.w))).length;

  // ── facts: bound to one clause, to the claim's subject, and to the claim's date ──
  const owned = (cl: Clause, f: Fact): boolean => {
    let lastS = -1;
    cl.toks.forEach((t, i) => { if (i < f.pos && content(t) && c.S.includes(stemW(t.w))) lastS = i; });
    for (let k = lastS + 1; k < f.pos; k++) {
      const t = cl.toks[k];
      const proper = /^[A-Z]/.test(t.o) && !STOP.has(t.w) && !MONTHS.has(t.w) && !c.all.has(stemW(t.w)) && !titleStems.has(stemW(t.w)) && !t.fact;
      const next = cl.toks[k + 1];
      if (proper && next && (isVerbish(next) || next.fact || /(?:[^su]s)$/.test(next.w))) return true; // belongs to another entity
    }
    return false;
  };
  const eligible: boolean[] = [];
  clauses.forEach((cl, i) => {
    const own = hits(cl, allWords) > 0 || (c.verb ? false : cl.toks.some((t) => AUX.has(t.w)));
    eligible[i] = (own || (cl.elliptical && i > 0 && eligible[i - 1])) && popOf(cl) !== 'different';
  });
  const claimYear = c.facts.find((f) => f.kind === 'year');
  type FactRes = { m: number; conflicts: string[]; matched: string[] };
  const factRes = (cl: Clause): FactRes => {
    const r: FactRes = { m: 0, conflicts: [], matched: [] };
    const qs = cl.facts.filter((f) => !owned(cl, f));
    for (const f of c.facts) {
      const same = qs.filter((q) => compatible(f, q));
      const outcomes = same.map((q) => [q, compare(f, q)] as const);
      if (outcomes.some(([, o]) => o === 'match')) { r.m++; r.matched.push(f.raw); }
      else {
        const bad = outcomes.find(([, o]) => o === 'conflict');
        if (bad) r.conflicts.push(`claim says “${f.raw}”, evidence says “${bad[0].raw}”`);
      }
    }
    return r;
  };
  let factState: 'n/a' | 'all' | 'conflict' | 'ambiguous' | 'none' = 'n/a';
  let bestFacts: FactRes | null = null;
  if (c.facts.length) {
    let cands = clauses.map((cl, i) => ({ cl, i })).filter(({ i }) => eligible[i]);
    if (claimYear) {
      cands = cands.filter(({ cl }) => cl.facts.some((f) => f.kind === 'year' && !owned(cl, f)));
      const sameYear = cands.filter(({ cl }) => cl.facts.some((f) => f.kind === 'year' && compare(claimYear, f) === 'match'));
      if (sameYear.length) cands = sameYear;
    }
    const results = cands.map(({ cl }) => factRes(cl));
    const full = results.filter((r) => r.m === c.facts.length && !r.conflicts.length);
    const bad = results.filter((r) => r.conflicts.length);
    if (full.length && !bad.length) { factState = 'all'; bestFacts = full[0]; }
    else if (full.length && bad.length) { factState = 'ambiguous'; bestFacts = bad[0]; }
    else if (bad.length) { factState = 'conflict'; bestFacts = bad[0]; }
    else { factState = 'none'; bestFacts = results.sort((a, b) => b.m - a.m)[0] ?? null; }
    res.matched = bestFacts?.matched ?? [];
    res.conflicts = factState === 'conflict' ? bestFacts!.conflicts : [];
  }
  const factsMatched = factState === 'all' ? c.facts.length : bestFacts?.m ?? 0;

  // ── coverage (bag of content words; a source title may stand in for the subject) ──
  const covered = allWords.filter((w) => inSent(w) || (c.S.includes(w) && titleStems.has(w))).length;
  const total = allWords.length + c.facts.length;
  const cov = total ? (covered + factsMatched) / total : 0;
  // For contradictions, a fact the evidence states differently is addressed, not missing.
  const covC = total ? (covered + factsMatched + (bestFacts?.conflicts.length ?? 0)) / total : 0;

  // ── main clause: the one carrying the claim's predicate ──
  let main = clauses[0];
  let best = -1;
  const mainCands = clauses.some((cl) => popOf(cl) !== 'different') ? clauses.filter((cl) => popOf(cl) !== 'different') : clauses;
  main = mainCands[0];
  for (const cl of mainCands) {
    const f = c.facts.length ? factRes(cl).m : 0;
    const score = 2 * hits(cl, c.P) + 2 * f + hits(cl, c.S) + (verbPos(cl) >= 0 ? 2 : 0);
    if (score > best) { best = score; main = cl; }
  }
  // An elliptical clause ("… and 15 million in 2020") borrows the verb and subject of the clause before it.
  const mi = clauses.indexOf(main);
  if (main.elliptical && verbPos(main) < 0 && mi > 0) {
    const host = clauses.slice(0, mi).reverse().find((cl) => !cl.elliptical);
    if (host) main = host;
  }
  const v = verbPos(main);

  // ── relation: verb present, subject/object roles not reversed ──
  let relation: 'same' | 'reversed' | 'unknown' = 'unknown';
  if (v >= 0) {
    const sPos = main.toks.map((t, i) => (content(t) && c.S.includes(stemW(t.w)) ? i : -1)).filter((i) => i >= 0);
    const sBefore = sPos.some((i) => i < v);
    const sAfter = sPos.some((i) => i > v);
    let b = v - 1;
    while (b > 0 && /^(formerly|previously|originally|also|often|first|widely|still|now|once|not|never|later|then)$/.test(main.toks[b].w)) b--;
    const sentPassive = BE.has(main.toks[b]?.w ?? '') && (/ed$/.test(main.toks[v].w) || (main.toks[v].w in IRR && main.toks[v].w !== IRR[main.toks[v].w]));
    const gapped = !c.verb && sAfter && !sBefore && main.toks.slice(v, sPos.find((i) => i > v)).some((t) => t.comma);
    if (!sPos.length || gapped) relation = 'same';
    else if (sentPassive !== c.passive) relation = sAfter && !sBefore ? 'same' : 'reversed';
    else relation = sBefore ? 'same' : 'reversed';
  }

  // ── comparison ──
  let cmpState: 'n/a' | 'agree' | 'conflict' | 'unknown' = 'n/a';
  if (c.cmp) {
    cmpState = 'unknown';
    for (const cl of clauses) {
      const s = parseComparison(cl.toks.map((t) => ({ ...t, cmp: false })));
      if (!s || !s.dims.some((d) => c.cmp!.dims.includes(d))) continue;
      const ov = (a: Set<string>, b: Set<string>) => [...a].some((x) => b.has(x));
      // Only words that distinguish the two sides ("electric cars" vs "gasoline cars") decide the order.
      const cL = new Set([...c.cmp.left].filter((x) => !c.cmp!.right.has(x)));
      const cR = new Set([...c.cmp.right].filter((x) => !c.cmp!.left.has(x)));
      const same = ov(s.left, cL) && ov(s.right, cR);
      const swapped = ov(s.left, cR) && ov(s.right, cL);
      if (same === swapped) continue;
      const sameDir = s.dir === c.cmp.dir;
      cmpState = same === sameDir ? 'agree' : 'conflict';
      if (cmpState === 'conflict') res.conflicts.push(`the evidence states the comparison the other way (“${s.word}”)`);
      break;
    }
  }

  // ── polarity, scoped to the main clause ──
  const firstPred = main.toks.findIndex((t) => content(t) && c.P.includes(stemW(t.w)));
  const neg = negatedAt(main.toks, v, firstPred);
  const polarity = neg === c.neg ? 'same' : 'opposite';
  if (polarity === 'opposite' && relation === 'same') res.conflicts.push(c.neg ? 'the evidence states it positively while the claim negates it' : 'the evidence negates what the claim asserts');

  // ── quantifier, modality and time, all scoped to the main clause ──
  const firstSIdx = main.toks.findIndex((t) => content(t) && c.S.includes(stemW(t.w)));
  const quant = quantAgreement(c.quant, quantOf(main.toks.slice(firstSIdx >= 0 ? Math.max(0, firstSIdx - 2) : 0)));
  const hedged = !c.hedged && hedgedIn(main.toks);
  const evFormer = formerIn(main.toks) && !currentIn(main.toks);
  const auxV = v >= 0 ? main.toks[v].w : '';
  let time: 'ok' | 'former' | 'uncertain' = 'ok';
  if ((c.tense === 'present' || c.tense === 'current') && evFormer) time = 'former';
  else if (c.tense === 'current' && !currentIn(main.toks) && !/^(is|are|am|has|have|does|do)$/.test(auxV)) time = 'uncertain';
  else if (c.tense === 'past' && !evFormer && /^(is|are|am|has|have)$/.test(auxV) && !main.facts.some((f) => f.kind === 'year')) time = 'uncertain';
  else if (c.tense === 'future' && !futureIn(main.toks)) time = 'uncertain';
  // planned vs completed
  const evPlanned = main.toks.some((t, i) => PLANNED.has(t.w) || (t.w === 'set' && main.toks[i + 1]?.w === 'to') || (t.w === 'under' && main.toks[i + 1]?.w === 'construction')) || futureIn(main.toks);
  let plan: 'ok' | 'uncertain' = 'ok';
  if ((c.event && evPlanned) || (c.planned && !evPlanned)) plan = 'uncertain';
  // reported, not endorsed: "Some people claim that …", "It is a myth that …"
  const frameAt = main.toks.findIndex((t) => FRAME.has(t.w));
  const framed = frameAt >= 0 && frameAt < (firstSIdx >= 0 ? firstSIdx : v >= 0 ? v : main.toks.length);
  const debunked = clauses.some((cl) => cl.toks.some((t, i) => DEBUNK.has(t.w) || (t.w === 'no' && main.toks[i + 1]?.w === 'evidence')));
  // population, location and condition scope
  const pop = popOf(main);
  const partialAt = main.facts.filter((f) => f.partial).map((f) => f.pos);
  const limit = partialAt.length ? Math.min(...partialAt) : main.toks.length;
  const extras: string[] = [];
  for (let i = 0; i < limit; i++) {
    if (!PREP.has(main.toks[i].w) || main.toks[i].fact) continue;
    const words: Tok[] = [];
    for (let j = i + 1; j < limit; j++) {
      const t = main.toks[j];
      if (PREP.has(t.w) || isVerbish(t) || /^(and|but|or|which|that|than|while)$/.test(t.w)) break;
      words.push(t);
      if (t.comma) break;
    }
    if (words.some((t) => UNIVERSAL.has(t.w) || (PARTIAL[t.w] ?? 0) >= 3)) continue; // "in most countries": a quantifier, handled above
    for (const t of words) {
      const st = stemW(t.w);
      if (content(t) && !c.all.has(st) && !titleStems.has(st) && !PP_IGNORE.has(t.w)) extras.push(t.w);
    }
  }
  const scope: 'ok' | 'narrower' | 'different' = pop === 'different' ? 'different' : pop === 'narrower' || (extras.length && !c.event) ? 'narrower' : 'ok';
  // ── conservative abstention: context in the evidence that the claim does not share ──
  const cue = (set: Set<string>) => main.toks.some((t, i) => set.has(t.w) && !c.words.has(t.w) && !(t.w === 'only' && main.toks[i - 1]?.w === 'not'));
  const abstain: string[] = [];
  if (cue(UNCERTAIN)) abstain.push('the evidence reports a study or scientific uncertainty, not an established fact');
  if (cue(AGE) || main.facts.some((f) => f.kind === 'duration' && f.bound && main.toks.slice(Math.max(0, f.pos - 3), f.pos).some((t) => AGE.has(t.w) || t.w === 'over' || t.w === 'under'))) abstain.push('the evidence is restricted to an age group');
  if (cue(CONDITION)) abstain.push('the evidence holds only under a condition');
  const dated = c.undated && (main.facts.some((f) => f.kind === 'year' && !f.partial) || cue(TEMPORAL) || (main.toks.some((t) => t.w === 'as') && main.toks.some((t, i) => t.w === 'of' && main.toks[i - 1]?.w === 'as')));
  if (dated) abstain.push('the evidence is about a specific time, and the claim is not');
  const qualifiersOk = quant === 'ok' && !hedged && time === 'ok' && plan === 'ok' && scope === 'ok' && !framed && !abstain.length;
  if (quant === 'contradict') res.conflicts.push('the evidence says this is not true of all of them');
  if (time === 'former') res.conflicts.push('the evidence describes this as a former state, not a current one');

  const structureOk = c.cmp ? cmpState === 'agree' : relation === 'same';
  const relationOk = c.cmp ? cmpState !== 'unknown' : relation === 'same';
  res.aligned = anchored && covC >= 0.6 && (c.cmp ? cmpState !== 'unknown' : relation !== 'unknown');
  const wouldSupport = anchored && cov >= 0.7 && structureOk && polarity === 'same' && (factState === 'n/a' || factState === 'all');
  res.supports = wouldSupport && qualifiersOk;
  const asymReversal = !c.cmp && relation === 'reversed' && !!c.verb && ASYM.has(c.verb) && polarity === 'same' && cov >= 0.8;
  if (asymReversal) res.conflicts.push('the evidence states the relation the other way round');
  // A negated statement only refutes the claim if it is at least as general and not merely hedged.
  const negationRefutes = polarity === 'opposite' && !hedged && (c.quant.univ || quant === 'ok');
  const framedDebunk = framed && debunked && relationOk;
  if (framedDebunk) res.conflicts.push('the evidence reports this claim and says it is false');
  // Abstention blocks contradictions too, except an established "no longer so" for a present claim.
  const abstainHard = abstain.some((a) => !a.startsWith('the evidence is about a specific time'));
  res.contradicts = anchored && covC >= 0.6 && scope === 'ok' && plan === 'ok' && (!framed || framedDebunk) && !abstainHard && (!dated || time === 'former') && (
    framedDebunk ||
    (factState === 'conflict' && relationOk && !hedged) ||
    (negationRefutes && relationOk) ||
    cmpState === 'conflict' ||
    asymReversal ||
    (quant === 'contradict' && relationOk && polarity === 'same') ||
    (time === 'former' && relationOk && polarity === 'same')
  );
  res.supportish = wouldSupport || (res.aligned && structureOk && polarity === 'same' && factsMatched > 0);
  // MISLEADING needs a specific narrowing (some/most, may, former, subgroup/place), not mere abstention.
  res.qualified = wouldSupport && !qualifiersOk && !abstain.length;
  res.why = !anchored ? 'the evidence is about a different subject'
    : covC < 0.6 ? 'the quoted evidence does not cover enough of the claim'
    : c.cmp && cmpState === 'unknown' ? 'the evidence does not state the same comparison'
    : !c.cmp && relation === 'unknown' ? 'the evidence does not state the claim’s relation (the verb or link is missing)'
    : !c.cmp && relation === 'reversed' ? 'the evidence states the relation with the roles reversed'
    : factState === 'ambiguous' ? 'the evidence gives different values for different dates or entities, so the claim’s number cannot be pinned down'
    : factState === 'none' ? `a specific fact in the claim (${c.facts.map((f) => f.raw).join(', ')}) is not stated for the same subject and date`
    : polarity === 'opposite' ? 'the evidence negates what the claim asserts'
    : quant !== 'ok' ? 'the evidence is about some or most cases, not what the claim generalises to'
    : hedged ? 'the evidence only says this may be so'
    : time !== 'ok' ? 'the evidence does not establish the same time (current vs former)'
    : plan !== 'ok' ? 'the evidence describes a plan, not a completed event (or the reverse)'
    : abstain.length ? abstain[0]
    : framed ? 'the evidence only reports that someone claims this; it does not endorse it'
    : scope === 'different' ? 'the evidence is about a different group'
    : scope === 'narrower' ? `the evidence is about a narrower group, place or condition (${extras.slice(0, 3).join(', ') || 'a subgroup'})`
    : 'agreement could not be established';
  return res;
}

export interface Agreement {
  agrees: boolean;
  reason: string;
  matched: string[];
  conflicts: string[];
}

export function checkAgreement(claim: string, quotes: string[], verdict: 'SUPPORTED' | 'FALSE' | 'MISLEADING' | 'MIXED', sourceTitles: string[] = []): Agreement {
  const shape = analyzeClaim(claim);
  const titleStems = new Set(sourceTitles.flatMap((t) => tokenize(t).map((x) => stemW(x.w))));
  const sentences = quotes.flatMap(splitSentences);
  const evals = sentences.map((s) => evaluateSentence(shape, s, titleStems));
  const supporting = evals.filter((e) => e.supports);
  const contradicting = evals.filter((e) => e.contradicts);
  const matched = [...new Set(evals.flatMap((e) => e.matched))];
  const conflicts = [...new Set(contradicting.flatMap((e) => e.conflicts))];
  const base = { matched, conflicts };
  const why = evals.find((e) => e.aligned)?.why ?? evals[0]?.why ?? 'no evidence sentence';
  if (!shape.hasVerb && !shape.cmp) return { ...base, agrees: false, reason: 'the claim’s relation could not be parsed, so agreement cannot be checked' };
  switch (verdict) {
    case 'SUPPORTED':
      if (contradicting.length) return { ...base, agrees: false, reason: `SUPPORTED does not agree with the evidence: ${conflicts[0] ?? 'a quote contradicts the claim'}` };
      if (!supporting.length) return { ...base, agrees: false, reason: why };
      return { ...base, agrees: true, reason: matched.length ? `matched: ${matched.join(', ')}` : 'the evidence states the same relation' };
    case 'FALSE':
      if (supporting.length) return { ...base, agrees: false, reason: 'a quote states the claim as true' };
      if (!contradicting.length) return { ...base, agrees: false, reason: `no established contradiction (${why})` };
      return { ...base, agrees: true, reason: conflicts[0] ?? 'contradicted' };
    case 'MIXED': {
      // Needs an established match AND an established contradiction.
      if (!evals.some((e) => e.supportish)) return { ...base, agrees: false, reason: `no part of the claim is established by the quotes (${why})` };
      if (!contradicting.length) return { ...base, agrees: false, reason: 'no part of the claim is contradicted by the quotes' };
      return { ...base, agrees: true, reason: `partly matched (${matched.join(', ') || 'same relation'}); ${conflicts[0]}` };
    }
    default: {
      // MISLEADING: literally matches, but the evidence contradicts a part or qualifies it
      // (only some/most, only "may", or no longer true).
      if (!evals.some((e) => e.supportish)) return { ...base, agrees: false, reason: `no part of the claim is established by the quotes (${why})` };
      const qualified = evals.find((e) => e.qualified);
      if (!contradicting.length && !qualified) return { ...base, agrees: false, reason: 'the quotes support the claim as stated; nothing in them makes it misleading' };
      return { ...base, agrees: true, reason: conflicts[0] ?? qualified?.why ?? 'qualified by the evidence' };
    }
  }
}
