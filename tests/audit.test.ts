// End-to-end privacy audit: the trail proves what was (and was not) sent.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { runPipeline, approveAndVerify, approveClaimInReport, type DeviceAI, type CloudClient } from '../src/core/pipeline';
import { payloadWireJson, fingerprint, type PrivacyAuditEvent } from '../src/core/audit';
import { buildCloudPrompt } from '../src/core/cloudProtocol';
import { leakedStrings, type Example } from '../src/eval/harness';
import type { SanitizedPayload } from '../src/core/types';

const ds = JSON.parse(readFileSync(new URL('../eval/dataset.json', import.meta.url), 'utf8')).examples as Example[];
const text = ds.filter((e) => e.modality === 'text');

/** A cloud client that records the exact prompt string it would put on the wire. */
function wireCloud(): CloudClient & { prompts: string[] } {
  const prompts: string[] = [];
  return {
    prompts,
    async verify(p: SanitizedPayload) {
      prompts.push(buildCloudPrompt(p));
      return { verdict: 'UNVERIFIED', evidenceStrength: 'None', confidence: 0, explanation: 'test', keyFacts: [], citations: [] };
    },
  };
}

/** Simulates a perfect certified on-device scan that finds exactly the labelled private strings. */
const oracle = (labels: string[]): DeviceAI => ({
  kind: 'on-device-ai', certifiesPrivacy: true,
  async detectPrivate(t) { return labels.filter((l) => t.includes(l)).map((l) => ({ text: l, type: 'PERSON' as const })); },
  async assess() { return []; },
});

describe('privacy audit trail', () => {
  it('fail-closed mode: zero payload-sent events across every text example', async () => {
    const events: PrivacyAuditEvent[] = [];
    const cloud = wireCloud();
    for (const ex of text) await runPipeline({ text: ex.text }, { online: true, cloud, device: null, audit: (e) => events.push(e) });
    expect(events.filter((e) => e.type === 'payload-sent')).toHaveLength(0);
    expect(cloud.prompts).toHaveLength(0);
    expect(events.filter((e) => e.type === 'privacy-scan').every((e) => e.type === 'privacy-scan' && e.status === 'unavailable')).toBe(true);
    expect(events.some((e) => e.type === 'payload-held')).toBe(true);
    // the trail never contains raw private values
    const trail = JSON.stringify(events);
    for (const ex of text) for (const p of ex.private) expect(trail.includes(p), `${ex.id}:${p}`).toBe(false);
  });

  it('even with a certified Firebase ONLY_ON_DEVICE scan, nothing is sent without approval', async () => {
    const events: PrivacyAuditEvent[] = [];
    const cloud = wireCloud();
    for (const ex of text.filter((e) => e.route === 'CLOUD_SANITIZED')) {
      await runPipeline({ text: ex.text }, { online: true, cloud, device: oracle(ex.private), audit: (e) => events.push(e) });
    }
    expect(events.filter((e) => e.type === 'payload-sent')).toHaveLength(0);
    expect(cloud.prompts).toHaveLength(0);
    const heldAwaiting = events.filter((e) => e.type === 'payload-held' && e.reason === 'awaiting-approval');
    expect(heldAwaiting.length).toBeGreaterThan(20);
    for (const h of heldAwaiting) {
      const scan = events.find((e) => e.type === 'privacy-scan' && e.inputId === h.inputId);
      expect(scan && scan.type === 'privacy-scan' && scan.status === 'certified' && scan.scannedChars === scan.totalChars).toBe(true);
    }
  });

  it('with a certified scan that finds the private strings, no labelled private string is in any payload offered for approval', async () => {
    let leaks = 0;
    for (const ex of text) {
      let held: SanitizedPayload[] = [];
      await runPipeline({ text: ex.text }, { online: true, cloud: wireCloud(), device: oracle(ex.private), onReviewable: (h) => (held = h.map((x) => x.payload)) });
      leaks += leakedStrings(ex.private, held).length;
    }
    expect(leaks).toBe(0);
  });

  it('the payload shown to the user is byte-identical to what goes on the wire', async () => {
    const events: PrivacyAuditEvent[] = [];
    const cloud = wireCloud();
    const ex = text.find((e) => e.id === 't-pc-01')!;
    let held: { claimId: string; payload: SanitizedPayload }[] = [];
    const rep = await runPipeline({ text: ex.text }, { online: true, cloud, device: oracle(ex.private), onReviewable: (h) => (held = h) });
    const shown = payloadWireJson(held[0].payload); // what the review dialog renders
    await approveClaimInReport(rep, held[0].claimId, held[0].payload, cloud, { approvedWire: shown, audit: (e) => events.push(e) });
    expect(cloud.prompts[0]).toContain(shown);
    const sent = events.find((e) => e.type === 'payload-sent');
    expect(sent && sent.type === 'payload-sent' && sent.fingerprint).toBe(fingerprint(shown));
    expect(sent && sent.type === 'payload-sent' && sent.bytes).toBe(new TextEncoder().encode(shown).length);
    expect(JSON.stringify(events)).not.toContain(held[0].payload.claim); // no payload text is retained
  });

  it('manual approval: required, exact-match enforced, and logged as user-approved', async () => {
    const events: PrivacyAuditEvent[] = [];
    const cloud = wireCloud();
    let held: { claimId: string; payload: SanitizedPayload }[] = [];
    const rep = await runPipeline({ text: 'Octopuses have three hearts.' }, { online: true, cloud, device: null, onReviewable: (h) => (held = h), audit: (e) => events.push(e) });
    expect(cloud.prompts).toHaveLength(0);
    const shown = payloadWireJson(held[0].payload);
    await expect(approveAndVerify(rep.claims[0], held[0].payload, cloud, { approvedWire: shown + ' ' })).rejects.toThrow(/does not match/);
    await expect(approveAndVerify(rep.claims[0], held[0].payload, cloud, { approvedWire: undefined as unknown as string })).rejects.toThrow(/does not match/);
    expect(cloud.prompts).toHaveLength(0);
    await approveAndVerify(rep.claims[0], held[0].payload, cloud, { approvedWire: shown, audit: (e) => events.push(e) });
    expect(cloud.prompts).toHaveLength(1);
    expect(cloud.prompts[0]).toContain(shown);
    const sent = events.filter((e) => e.type === 'payload-sent');
    expect(sent).toHaveLength(1);
    expect(sent[0].type === 'payload-sent' && sent[0].trigger).toBe('user-approved');
  });
});

describe('audit retention', () => {
  it('events never carry raw-input fingerprints or payload text; legacy fields are stripped', async () => {
    const { minimizeAuditEvent } = await import('../src/core/audit');
    const events: PrivacyAuditEvent[] = [];
    await runPipeline({ text: 'Call Zygmunt Brzezicki at 555-0142. Going from 40 to 50 is a 25% increase.' }, { online: true, cloud: null, audit: (e) => events.push(e) });
    const dump = JSON.stringify(events);
    expect(dump).not.toMatch(/rawFingerprint|"wire"|Zygmunt|Brzezicki|0142/);
    const legacy = { type: 'payload-sent', inputId: 'x', at: 1, claimId: 'c', trigger: 'user-approved', scanStatus: 'certified', fingerprint: 'ab', bytes: 3, wire: '{"claim":"Missed Name"}' } as unknown as PrivacyAuditEvent;
    expect(JSON.stringify(minimizeAuditEvent(legacy))).not.toContain('Missed Name');
    const legacyIn = { type: 'input', inputId: 'x', at: 1, rawFingerprint: 'deadbeef', rawChars: 9 } as unknown as PrivacyAuditEvent;
    expect(JSON.stringify(minimizeAuditEvent(legacyIn))).not.toContain('deadbeef');
  });
});
