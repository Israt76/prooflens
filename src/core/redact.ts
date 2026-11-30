// Consistent placeholder redaction + local reconstruction.
// The placeholder map lives only in memory on the device; the cloud sees
// "[PERSON_1]" and can still reason about the claim, and the final answer is
// re-hydrated locally for display.

import type { PiiSpan, PiiType } from './types';
import { mergeSpans } from './pii';

export interface Redaction {
  redacted: string;
  /** placeholder -> original (device-only) */
  map: Map<string, string>;
  spans: PiiSpan[];
  counts: Partial<Record<PiiType, number>>;
}

function norm(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function redact(text: string, spans: PiiSpan[]): Redaction {
  const merged = mergeSpans(spans).map((s) => ({ ...s, text: text.slice(s.start, s.end) }));
  const byValue = new Map<string, string>();
  const map = new Map<string, string>();
  const counters: Partial<Record<PiiType, number>> = {};
  let out = '';
  let cursor = 0;
  for (const s of merged) {
    out += text.slice(cursor, s.start);
    const key = `${s.type}:${norm(s.text)}`;
    let ph = byValue.get(key);
    if (!ph) {
      counters[s.type] = (counters[s.type] ?? 0) + 1;
      ph = `[${s.type}_${counters[s.type]}]`;
      byValue.set(key, ph);
      map.set(ph, s.text);
    }
    out += ph;
    cursor = s.end;
  }
  out += text.slice(cursor);
  return { redacted: out, map, spans: merged, counts: counters };
}

/** Re-insert original values locally (never call this on data headed to the cloud). */
export function restore(text: string, map: Map<string, string>): string {
  return text.replace(/\[([A-Z_]+_\d+)\]/g, (m) => map.get(m) ?? m);
}

/** Placeholder assigned to a span (by matching its original value). */
export function placeholderForSpan(r: Redaction, text: string, span: { start: number; end: number }): string {
  const value = norm(text.slice(span.start, span.end));
  for (const [ph, orig] of r.map) if (norm(orig) === value) return ph;
  for (const [ph, orig] of r.map) if (norm(orig).includes(value) || value.includes(norm(orig))) return ph;
  return '[REDACTED]';
}
