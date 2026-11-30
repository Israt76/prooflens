// Privacy audit trail. Events contain ONLY statuses, routes, counts, byte sizes and
// fingerprints of sanitized payloads. They never contain raw input, a fingerprint of
// raw input, or payload text: if the on-device scan missed something private and the
// user approved it, the audit trail must not become a second copy of it.

import type { PrivacyScanStatus, Route, SanitizedPayload } from './types';

export type PrivacyAuditEvent =
  | { type: 'input'; inputId: string; at: number; rawChars: number }
  | { type: 'privacy-scan'; inputId: string; at: number; status: PrivacyScanStatus; mode: 'Firebase AI Logic ONLY_ON_DEVICE' | 'Prompt API (uncertified)' | 'none'; detections: number; chunks: number; scannedChars: number; totalChars: number; error?: string }
  | { type: 'route'; inputId: string; at: number; claimId: string; route: Route; gate: 'open' | 'closed' }
  | { type: 'payload-sent'; inputId: string; at: number; claimId: string; trigger: 'user-approved'; scanStatus: PrivacyScanStatus; fingerprint: string; bytes: number }
  | { type: 'payload-held'; inputId: string; at: number; claimId: string; fingerprint: string; reason: 'awaiting-approval' | 'fail-closed' }
  | { type: 'guard-blocked'; inputId: string; at: number; claimId: string; message: string };

/** 32-bit FNV-1a fingerprint (hex) — enough to show two byte strings are identical. */
export function fingerprint(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** The exact JSON object the cloud model receives (also what the UI shows). */
export function payloadWireView(p: SanitizedPayload): { claim: string; context: string[]; localFindings: string[]; evidenceQuery: string } {
  return { claim: p.claim, context: [...p.context], localFindings: [...p.localFindings], evidenceQuery: p.evidenceQuery };
}

export function payloadWireJson(p: SanitizedPayload): string {
  return JSON.stringify(payloadWireView(p), null, 2);
}

/** Audit events kept in storage must not carry text: strips fields older builds stored. */
export function minimizeAuditEvent(e: PrivacyAuditEvent): PrivacyAuditEvent {
  const { wire: _w, rawFingerprint: _r, ...rest } = e as PrivacyAuditEvent & { wire?: unknown; rawFingerprint?: unknown };
  return rest as PrivacyAuditEvent;
}

/** How long this browser keeps audit events. */
export const AUDIT_RETENTION_MS = 30 * 24 * 3600 * 1000;

export function newInputId(): string {
  return `in_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
