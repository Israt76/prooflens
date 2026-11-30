// Pure helper (no Firebase import) so it can be unit-tested and used locally.
import type { IntegrityReport } from '../core/types';
import { assertClean, assertNoSecrets } from '../core/payload';

// Metadata that is not user content: ids, timestamps and URLs of sources ProofLens retrieved.
const SKIP_KEYS = new Set(['id', 'claimId', 'inputId', 'uri', 'searchEntryPoint', 'createdAt', 'savedAt', 'syncedAt']);

/** All user-content strings of an object (numbers and metadata keys excluded). */
export function contentStrings(v: unknown, out: string[] = [], key = ''): string[] {
  if (SKIP_KEYS.has(key)) return out;
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => contentStrings(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) contentStrings(x, out, k);
  return out;
}

/** Sanitized, JSON-safe copy of a report. Throws if any private value is present. */
export function toStorable(report: IntegrityReport, secrets: Iterable<string>): Record<string, unknown> {
  const list = [...secrets];
  const plain = JSON.parse(JSON.stringify(report)) as Record<string, unknown> & { claims?: Record<string, unknown>[] };
  // No third-party HTML is ever stored (legacy search-suggestion field).
  if (Array.isArray(plain.claims)) for (const c of plain.claims) delete c.searchEntryPoint;
  // Detectors run over user-content strings only (a 13-digit timestamp can pass a Luhn check).
  assertClean(contentStrings(plain).join('\n'), list);
  // Secrets must not appear anywhere, metadata included.
  assertNoSecrets(JSON.stringify(plain), list);
  return plain;
}
