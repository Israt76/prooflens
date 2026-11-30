// Manual redaction, end to end: claim, context, findings, evidence query,
// the prompt on the wire, the audit trail, saved history and the sync preview.
import { describe, it, expect, beforeEach } from 'vitest';
import { runPipeline, approveClaimInReport, applyManualToReport, type DeviceAI } from '../src/core/pipeline';
import { applyManualRedactions, buildSanitizedPayload, PrivacyViolation } from '../src/core/payload';
import { payloadWireJson, type PrivacyAuditEvent } from '../src/core/audit';
import { buildEvidencePrompt } from '../src/core/evidence';
import type { SanitizedPayload, Claim } from '../src/core/types';
import type { CloudClient } from '../src/core/pipeline';

const scanNothing: DeviceAI = { kind: 'on-device-ai', certifiesPrivacy: true, async detectPrivate() { return []; }, async assess() { return []; } };
function wire(): CloudClient & { prompts: string[] } {
  const prompts: string[] = [];
  return { prompts, async verify(p: SanitizedPayload) { prompts.push(buildEvidencePrompt(p, [])); return { verdict: 'UNVERIFIED', evidenceStrength: 'None', confidence: 0.2, explanation: 'none', keyFacts: [], citations: [] }; } };
}
const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
});

describe('manual redaction across every surface', () => {
  it('a missed name is removed from claim, context, query, wire, audit, history and sync preview', async () => {
    const TERM = 'Thaddeus Oyelowo';
    const text = `${TERM} posted that octopuses have three hearts. ${TERM} also posted that honey never spoils in sealed jars.`;
    let held: { claimId: string; payload: SanitizedPayload }[] = [];
    let secrets: string[] = [];
    const events: PrivacyAuditEvent[] = [];
    const rep = await runPipeline({ text }, { online: true, cloud: wire(), device: scanNothing, onReviewable: (h) => (held = h), onLocal: (l) => (secrets = [...l.redaction.map.values()]), audit: (e) => events.push(e) });
    expect(held.length).toBeGreaterThan(0);
    const first = held[0];
    expect(payloadWireJson(first.payload)).toContain('Thaddeus'); // the scan missed it — exactly the case manual redaction is for
    const { payload, map } = applyManualRedactions(first.payload, [TERM], secrets);
    const shown = payloadWireJson(payload);
    expect(shown).not.toMatch(/thaddeus|oyelowo/i);
    expect(payload.claim).not.toMatch(/thaddeus/i);
    expect(payload.context.join(' ')).not.toMatch(/thaddeus/i);
    expect(payload.evidenceQuery).not.toMatch(/thaddeus|oyelowo/i);
    const cloud = wire();
    const next = applyManualToReport(await approveClaimInReport(rep, first.claimId, payload, cloud, { approvedWire: shown, audit: (e) => events.push(e) }), map);
    expect(cloud.prompts).toHaveLength(1);
    expect(cloud.prompts[0]).not.toMatch(/thaddeus|oyelowo/i);
    expect(JSON.stringify(events)).not.toMatch(/thaddeus|oyelowo/i);
    const { saveLocal, listLocal, syncPreview } = await import('../src/history/local');
    saveLocal(next, [...secrets, TERM]);
    expect(listLocal()).toHaveLength(1);
    expect(syncPreview(listLocal()[0])).not.toMatch(/thaddeus|oyelowo/i);
    expect(store.get('prooflens.history.v1')).not.toMatch(/thaddeus|oyelowo/i);
  });

  it('local findings are redacted too', () => {
    const claim = { id: 'c1', text: '', redacted: 'Rent increased by 10% from $1,800 to $2,300 at Kowalczyk Towers.', checkability: 'FACTUAL', findings: [{ kind: 'ARITHMETIC_ERROR', confidence: 0.95, message: 'Kowalczyk Towers: stated 10%, actual 27.8%.' }], manipulation: [], piiCount: 0 } as Claim;
    const p = buildSanitizedPayload(claim, [], []);
    const { payload } = applyManualRedactions(p, ['Kowalczyk Towers'], []);
    expect(payload.localFindings.join(' ')).not.toMatch(/kowalczyk/i);
    expect(payload.localFindings[0]).toContain('[MANUAL_1]');
  });

  it('case-insensitive, regex-safe, and ignores empty or 1-character terms', () => {
    const claim = { id: 'c1', text: '', redacted: 'The C++ (Dev) team at ACME says octopuses have three hearts.', checkability: 'FACTUAL', findings: [], manipulation: [], piiCount: 0 } as Claim;
    const p = buildSanitizedPayload(claim, [], []);
    const r = applyManualRedactions(p, ['c++ (dev)', 'acme', ' ', 'a'], []);
    expect(r.payload.claim).toMatch(/^The \[MANUAL_\d\] team at \[MANUAL_\d\] says octopuses have three hearts\.$/);
    expect([...r.map.values()].sort()).toEqual(['acme', 'c++ (dev)']);
    expect(r.map.size).toBe(2);
  });

  it('the guard still refuses if a known private value would remain', () => {
    const claim = { id: 'c1', text: '', redacted: 'Octopuses have three hearts.', checkability: 'FACTUAL', findings: [], manipulation: [], piiCount: 0 } as Claim;
    const p = buildSanitizedPayload(claim, [], []);
    expect(() => applyManualRedactions(p, ['hearts'], ['three'])).toThrow(PrivacyViolation);
  });

  it('approval of the pre-redaction bytes cannot send the redacted payload, and vice versa', async () => {
    let held: { claimId: string; payload: SanitizedPayload }[] = [];
    const rep = await runPipeline({ text: 'Thaddeus Oyelowo posted that octopuses have three hearts.' }, { online: true, cloud: wire(), device: scanNothing, onReviewable: (h) => (held = h) });
    const before = payloadWireJson(held[0].payload);
    const { payload } = applyManualRedactions(held[0].payload, ['Thaddeus Oyelowo'], []);
    const cloud = wire();
    await expect(approveClaimInReport(rep, held[0].claimId, payload, cloud, { approvedWire: before })).rejects.toThrow(/does not match/);
    expect(cloud.prompts).toHaveLength(0);
  });
});
