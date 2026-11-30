// The privacy boundary. `buildSanitizedPayload` is the ONLY way to create a
// SanitizedPayload, and it fails closed: if any original private value, or
// anything the detectors recognise as private, is present, it throws.

import type { Claim, SanitizedPayload } from './types';
import { detectDeterministic, escapeRe } from './pii';
import { buildEvidenceQuery } from './evidence';

export class PrivacyViolation extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PrivacyViolation';
  }
}

const PLACEHOLDER = /\[[A-Z_]+_\d+\]/g;

function digits(s: string): string {
  return s.replace(/\D/g, '');
}

/** Throws PrivacyViolation if `text` contains any of the given private values. */
export function assertNoSecrets(text: string, secrets: Iterable<string>): void {
  const lower = text.toLowerCase();
  const textDigits = digits(text);
  for (const secret of secrets) {
    const s = secret.trim();
    if (s.length < 2) continue;
    if (lower.includes(s.toLowerCase())) {
      throw new PrivacyViolation(`Payload contains a private value (${s.length} chars).`);
    }
    const d = digits(s);
    if (d.length >= 6 && textDigits.includes(d)) {
      throw new PrivacyViolation('Payload contains the digits of a private number.');
    }
  }
}

/** Throws PrivacyViolation if `text` contains any secret or detectable PII. */
export function assertClean(text: string, secrets: Iterable<string>): void {
  assertNoSecrets(text, secrets);
  const stripped = text.replace(PLACEHOLDER, ' ');
  const hits = detectDeterministic(stripped);
  if (hits.length) {
    throw new PrivacyViolation(`Detectors found ${hits.length} private item(s) (${[...new Set(hits.map((h) => h.type))].join(', ')}) in the payload.`);
  }
}

export function buildSanitizedPayload(
  claim: Claim,
  context: string[],
  secrets: Iterable<string>,
): SanitizedPayload {
  const secretList = [...secrets];
  const localFindings = [...claim.findings.map((f) => f.message), ...claim.manipulation.map((m) => `manipulation:${m.category}`)];
  const body = {
    version: 1 as const,
    claimId: claim.id,
    claim: claim.redacted,
    context: context.slice(0, 2),
    localFindings,
    placeholders: [...new Set(claim.redacted.match(PLACEHOLDER) ?? [])],
    evidenceQuery: buildEvidenceQuery(claim.redacted),
  };
  assertClean(JSON.stringify(body), secretList);
  return Object.freeze(body) as unknown as SanitizedPayload;
}

/**
 * Applies the user's manual redactions to a held payload and re-validates it.
 * Every occurrence (case-insensitive) of each term is replaced with a [MANUAL_n]
 * placeholder in all fields, the evidence query is rebuilt, and the result must
 * pass the same fail-closed guard (now also checking the manual terms).
 * Returns the new payload and the placeholder → term map (kept on device).
 */
export function applyManualRedactions(
  payload: SanitizedPayload,
  terms: string[],
  secrets: Iterable<string>,
): { payload: SanitizedPayload; map: Map<string, string> } {
  const clean = [...new Set(terms.map((t) => t.trim()).filter((t) => t.length >= 2))].sort((a, b) => b.length - a.length);
  const map = new Map<string, string>();
  const used = new Set((payloadText(payload).match(/\[MANUAL_(\d+)\]/g) ?? []).map((m) => Number(/\d+/.exec(m)![0])));
  let n = used.size ? Math.max(...used) : 0;
  const sub = (s: string) => {
    let out = s;
    for (const t of clean) {
      const re = new RegExp(escapeRe(t), 'gi');
      if (!re.test(out)) continue;
      let ph = [...map].find(([, v]) => v.toLowerCase() === t.toLowerCase())?.[0];
      if (!ph) {
        ph = `[MANUAL_${++n}]`;
        map.set(ph, t);
      }
      out = out.replace(new RegExp(escapeRe(t), 'gi'), ph);
    }
    return out;
  };
  const claim = sub(payload.claim);
  const body = {
    version: 1 as const,
    claimId: payload.claimId,
    claim,
    context: payload.context.map(sub),
    localFindings: payload.localFindings.map(sub),
    placeholders: [...new Set(claim.match(PLACEHOLDER) ?? [])],
    evidenceQuery: buildEvidenceQuery(claim),
  };
  assertClean(JSON.stringify(body), [...secrets, ...clean]);
  return { payload: Object.freeze(body) as unknown as SanitizedPayload, map };
}

function payloadText(p: SanitizedPayload): string {
  return [p.claim, ...p.context, ...p.localFindings].join('\n');
}
