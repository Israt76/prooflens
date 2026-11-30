// Deterministic, fully local detectors for personal / sensitive information.
// These run on every input whether or not an on-device model is available,
// and they are the last line of defence in the cloud payload guard.

import type { PiiSpan, PiiType } from './types';

export function luhnValid(digits: string): boolean {
  const d = digits.replace(/\D/g, '');
  if (d.length < 13 || d.length > 19) return false;
  if (/^(\d)\1+$/.test(d)) return false;
  let sum = 0;
  let dbl = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = d.charCodeAt(i) - 48;
    if (dbl) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

export function ibanValid(raw: string): boolean {
  const s = raw.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  const rearranged = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of rearranged) {
    const v = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const c of v) rem = (rem * 10 + (c.charCodeAt(0) - 48)) % 97;
  }
  return rem === 1;
}

export function ssnValid(s: string): boolean {
  const m = /^(\d{3})-(\d{2})-(\d{4})$/.exec(s);
  if (!m) return false;
  const [, a, g, sn] = m;
  if (a === '000' || a === '666' || a[0] === '9') return false;
  if (g === '00' || sn === '0000') return false;
  return true;
}

function ipv4Valid(s: string): boolean {
  const parts = s.split('.');
  return parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}

const NAME = "(?:[A-Z]['’])?[A-Z][a-z]+(?:[-'][A-Z]?[a-z]+)?";
const FULL_NAME = `${NAME}(?: (?:[A-Z]\\.|${NAME})){0,2}`;

const NOT_NAMES = new Set([
  'The', 'All', 'Everyone', 'Team', 'Sir', 'Madam', 'Customer', 'Customers', 'Friends', 'Folks',
  'Hello', 'Hi', 'Dear', 'Thanks', 'Thank', 'Regards', 'Best', 'Sincerely', 'Support', 'Admin',
  'There', 'This', 'That', 'Today', 'Breaking', 'Urgent', 'Please', 'Share', 'Patient', 'Name',
  'Account', 'Member', 'Valued', 'User', 'Users', 'Subscriber', 'Applicant', 'Parents', 'Students',
]);

interface Rule {
  type: PiiType;
  re: RegExp;
  /** capture group holding the sensitive part (default 0 = whole match) */
  group?: number;
  validate?: (s: string) => boolean;
}

const STREET =
  '(?:Street|St|Avenue|Ave|Road|Rd|Lane|Ln|Drive|Dr|Boulevard|Blvd|Court|Ct|Way|Place|Pl|Terrace|Circle|Cir|Parkway|Pkwy|Highway|Hwy)';

const RULES: Rule[] = [
  { type: 'EMAIL', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  {
    type: 'URL_TOKEN',
    re: /\bhttps?:\/\/[^\s]+?[?&](?:token|key|session|sid|auth|access_token|code|uid|user|email)=[^\s&]+[^\s]*/gi,
  },
  { type: 'SSN', re: /\b\d{3}-\d{2}-\d{4}\b/g, validate: ssnValid },
  {
    type: 'CARD',
    re: /\b(?:\d[ -]?){12,18}\d\b/g,
    validate: luhnValid,
  },
  {
    type: 'IBAN',
    re: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g,
    validate: ibanValid,
  },
  {
    type: 'PHONE',
    re: /(?<![\w$.,])(?:\+?1[\s.-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4}\b/g,
  },
  {
    type: 'PHONE',
    re: /(?<![\w])\+(?:[2-9]\d{0,2})(?:[\s.-]\d{1,4}){2,5}\b/g,
    validate: (s) => s.replace(/\D/g, '').length >= 9,
  },
  { type: 'IP', re: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, validate: ipv4Valid },
  {
    type: 'DOB',
    re: /\b(?:DOB|D\.O\.B\.?|date of birth|birth ?date|born(?: on)?)\s*[:\-]?\s*((?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})|(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.? \d{1,2},? \d{4})|(?:\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]* \d{4}))/gi,
    group: 1,
  },
  {
    type: 'ADDRESS',
    re: new RegExp(
      `\\b\\d{1,6} (?:[NSEW]\\.? )?(?:[A-Z][a-z]+ ){1,3}${STREET}\\.?(?:,? (?:Apt|Apartment|Unit|Suite|Ste|#)\\.? ?[A-Za-z0-9-]+)?(?:, [A-Z][a-z]+(?: [A-Z][a-z]+){0,2})?(?:,? [A-Z]{2})?(?: \\d{5}(?:-\\d{4})?)?`,
      'g',
    ),
  },
  {
    type: 'GOV_ID',
    re: /\b(?:passport|driver'?s? licen[cs]e|licen[cs]e|DL|national id|tax id|TIN|EIN)(?: (?:number|no\.?|#))?\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{5,})\b/gi,
    group: 1,
    validate: (s) => /\d/.test(s),
  },
  {
    type: 'ACCOUNT',
    re: /\b(?:account|acct|policy|member|patient|case|order|routing|MRN|claim|invoice|customer|employee|student|badge)(?: (?:number|no\.?|ID|#))?\s*[:#]\s*([A-Z0-9][A-Z0-9-]{4,})\b/gi,
    group: 1,
    validate: (s) => /\d/.test(s),
  },
  {
    type: 'ACCOUNT',
    re: /\b(?:account|acct|card|policy|member)(?: number| no\.?)? ending (?:in )?(\d{4})\b/gi,
    group: 1,
  },
  { type: 'HANDLE', re: /(?<![\w@.])@[A-Za-z0-9_](?:[A-Za-z0-9_.]{0,28}[A-Za-z0-9_])\b/g },
  // --- person names (heuristic, context-anchored) ---
  {
    type: 'PERSON',
    re: new RegExp(`\\b(?:Mr|Mrs|Ms|Mx|Miss|Dr|Prof|Aunt|Auntie|Uncle|Grandma|Grandpa|Cousin|Coach|Officer|Pastor|Nurse)\\.? (${FULL_NAME})`, 'g'),
    group: 1,
  },
  {
    type: 'PERSON',
    re: new RegExp(
      `(?:^|\\n|\\b)(?:ATTN|FROM|TO|NAME|PATIENT|Ship to|Deliver to|Bill to|Sold to|Recipient|Sender|Owner|Driver|Guest|Passenger|Client|Buyer|Seller|Witness|Requested by|Name|Full name|Patient|Patient name|From|To|Cc|Dear|Hi|Hello|Hey|Signed|Sincerely|Regards|Best|Thanks|Cheers|Employee|Customer|Cardholder|Account holder|Attn|Contact|Tenant|Applicant|Student|Insured|Policyholder|Prepared by|Submitted by|Reported by|Posted by|Author)\\s*[:,]?[ \\t]+(${FULL_NAME})`,
      'g',
    ),
    group: 1,
  },
  {
    type: 'PERSON',
    re: new RegExp(
      `\\b[Mm]y (?:neighbou?r|friend|coworker|co-worker|boss|cousin|sister|brother|landlord|landlady|ex|colleague|manager|teacher|doctor|aunt|uncle|roommate|nanny|tenant|classmate|son|daughter|wife|husband|partner|mom|dad|mother|father)(?: named| called)?,? (${FULL_NAME})`,
      'g',
    ),
    group: 1,
  },
  {
    // "my sister-in-law Bianca Russo", "my old roommate Sam Field": a lowercase
    // relation word followed by a capitalised First Last name.
    type: 'PERSON',
    re: new RegExp(`\\b[Mm]y (?:[a-z]+(?:-[a-z]+)* ){1,2}(${NAME} ${NAME})`, 'g'),
    group: 1,
  },
  {
    // appositive after a role: "Our CFO, Martin Gale," / "the principal, Ana Ruiz,"
    type: 'PERSON',
    re: new RegExp(`\\b(?:[Oo]ur|[Mm]y|[Tt]he|[Hh]is|[Hh]er|[Tt]heir) (?:CEO|CFO|CTO|COO|founder|owner|manager|boss|director|principal|teacher|supervisor|landlord|lawyer|attorney|doctor|pediatrician|dentist|nurse|professor|advisor|coach|neighbou?r|pastor|accountant|therapist|realtor|contractor|babysitter|tutor|mechanic|plumber|vet|pharmacist|dermatologist),? (?:(?:Dr|Mr|Mrs|Ms|Prof)\\.? )?(${FULL_NAME})`, 'g'),
    group: 1,
  },
  {
    // "Jordan Blake from accounting", "Sam Ortiz from next door"
    type: 'PERSON',
    re: new RegExp(`\\b(${NAME} ${NAME}) (?:from|in|at) (?:accounting|HR|human resources|marketing|sales|IT|legal|finance|payroll|the office|work|next door|down the street|upstairs|downstairs|my office|my class|class|school|church|the gym|the club|the PTA|unit \\w+|apartment \\w+)\\b`, 'g'),
    group: 1,
  },
  {
    // "Jane Doe @janedoe" or display-name line directly above a handle (social screenshots)
    type: 'PERSON',
    re: new RegExp(`(${NAME} ${NAME})(?:[ \\t]*\\n[ \\t]*|[ \\t]+)(?=@[A-Za-z0-9_])`, 'g'),
    group: 1,
  },
  {
    // possessive: "Kevin O'Brien's phone", "Ana Silva's email"
    type: 'PERSON',
    re: new RegExp(`\\b(${NAME}(?: ${NAME}){1,2})['’]s (?:phone|cell|mobile|email|account|house|home|car|address|number|kid|son|daughter|wife|husband)\\b`, 'g'),
    group: 1,
  },
  {
    // self-introductions: "Hi, this is Dana Whitfield", "Sarah Kim here."
    type: 'PERSON',
    re: new RegExp(`\\b(?:[Hh]i|[Hh]ello|[Hh]ey)[,!]? (?:this is|it'?s|I'?m) (${FULL_NAME})`, 'g'),
    group: 1,
  },
  {
    type: 'PERSON',
    re: new RegExp(`(?:^|[.!?\\n]\\s*)(${NAME} ${NAME}) here\\b`, 'g'),
    group: 1,
  },
  {
    // sign-off: "— Jane Doe" / "-- Jane Doe" at a line start
    type: 'PERSON',
    re: new RegExp(`(?:^|\\n)[ \\t]*(?:—|–|--|-)[ \\t]*(${FULL_NAME})[ \\t]*(?=\\n|$)`, 'g'),
    group: 1,
  },
];

function cleanPerson(text: string): string | null {
  const words = text.split(' ');
  while (words.length && NOT_NAMES.has(words[0])) words.shift();
  while (words.length && NOT_NAMES.has(words[words.length - 1])) words.pop();
  if (!words.length) return null;
  return words.join(' ');
}

export function detectDeterministic(text: string): PiiSpan[] {
  const spans: PiiSpan[] = [];
  for (const rule of RULES) {
    const re = new RegExp(rule.re.source, rule.re.flags.includes('d') ? rule.re.flags : rule.re.flags + 'd');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      if (m[0].length === 0) {
        re.lastIndex++;
        continue;
      }
      const g = rule.group ?? 0;
      const idx = m.indices?.[g];
      if (!idx || m[g] == null) continue;
      let start = idx[0];
      let value = m[g].replace(/[.,;:)\]]+$/, '');
      if (rule.type === 'PERSON') {
        const cleaned = cleanPerson(value);
        if (!cleaned) continue;
        start = start + value.indexOf(cleaned);
        value = cleaned;
      }
      if (rule.validate && !rule.validate(value)) continue;
      spans.push({ type: rule.type, start, end: start + value.length, text: value, source: 'deterministic' });
    }
  }
  const all = [...spans];
  // Propagate: once a name is known to be private, every other mention of it
  // (full name or surname-less first name) in the same input is private too.
  for (const s of spans.filter((x) => x.type === 'PERSON')) {
    for (const token of new Set([s.text, ...s.text.split(' ').filter((w) => w.length > 2 && !NOT_NAMES.has(w))])) {
      const re = new RegExp(`\\b${escapeRe(token)}\\b`, 'g');
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        all.push({ type: 'PERSON', start: m.index, end: m.index + token.length, text: token, source: 'deterministic' });
      }
    }
  }
  return mergeSpans(all).map((sp) => ({ ...sp, text: text.slice(sp.start, sp.end) }));
}

export function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const PRIORITY: Record<PiiType, number> = {
  SSN: 10, CARD: 10, IBAN: 10, GOV_ID: 9, EMAIL: 9, URL_TOKEN: 9, PHONE: 8, DOB: 8,
  ACCOUNT: 7, ADDRESS: 7, IP: 6, HANDLE: 5, PERSON: 4,
};

/** Merge overlapping spans: the union is kept so nothing sensitive is dropped. */
export function mergeSpans(spans: PiiSpan[]): PiiSpan[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: PiiSpan[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s.start < last.end) {
      if (s.end > last.end) {
        last.end = s.end;
      }
      if (PRIORITY[s.type] > PRIORITY[last.type]) last.type = s.type;
      continue;
    }
    out.push({ ...s });
  }
  return out;
}

/**
 * Locate model-proposed private strings (from the on-device model) inside the
 * text and convert them to spans. Strings that are not found verbatim are
 * ignored, so a hallucinating model can only ever *add* redactions.
 */
export function spansFromStrings(text: string, items: { text: string; type: PiiType }[]): PiiSpan[] {
  const spans: PiiSpan[] = [];
  for (const it of items) {
    const needle = it.text?.trim();
    if (!needle || needle.length < 2) continue;
    const re = new RegExp(escapeRe(needle), 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      spans.push({ type: it.type, start: m.index, end: m.index + m[0].length, text: m[0], source: 'on-device-ai' });
    }
  }
  return spans;
}
