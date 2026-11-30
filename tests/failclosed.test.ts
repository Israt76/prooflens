// Structural fail-closed privacy gate: automatic cloud escalation requires a
// completed Firebase ONLY_ON_DEVICE PII scan for the same input.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { runPipeline, approveAndVerify, approveClaimInReport, type DeviceAI } from '../src/core/pipeline';
import { payloadWireJson } from '../src/core/audit';
import { FAIL_CLOSED_REASON } from '../src/core/router';
import { capturingCloud, type Example } from '../src/eval/harness';
import type { SanitizedPayload } from '../src/core/types';

const certified = (names: string[] = []): DeviceAI => ({
  kind: 'on-device-ai',
  certifiesPrivacy: true,
  async detectPrivate(t) { return names.filter((n) => t.includes(n)).map((text) => ({ text, type: 'PERSON' as const })); },
  async assess() { return []; },
});
const failing: DeviceAI = {
  kind: 'on-device-ai', certifiesPrivacy: true,
  async detectPrivate() { throw new Error('LanguageModel unavailable'); },
  async assess() { throw new Error('LanguageModel unavailable'); },
};
const uncertified: DeviceAI = { ...certified(), certifiesPrivacy: false };

const EXTERNAL = 'Got this from Priya Raman at the dentist: fluoride in tap water lowers IQ.';

describe('fail-closed privacy gate', () => {
  it('with a certified scan, routes to CLOUD_SANITIZED but still sends nothing until approval', async () => {
    const cloud = capturingCloud();
    let held: { claimId: string; payload: SanitizedPayload }[] = [];
    const rep = await runPipeline({ text: EXTERNAL }, { online: true, cloud, device: certified(['Priya Raman']), onReviewable: (h) => (held = h) });
    expect(rep.privacyScan).toBe('certified');
    expect(rep.claims[0].route).toBe('CLOUD_SANITIZED');
    expect(rep.claims[0].holdReason).toBe('awaiting-approval');
    expect(cloud.calls).toHaveLength(0);
    expect(rep.cloudPayloads).toHaveLength(0);
    expect(JSON.stringify(held)).not.toContain('Priya');
    const next = await approveClaimInReport(rep, held[0].claimId, held[0].payload, cloud, { approvedWire: payloadWireJson(held[0].payload) });
    expect(cloud.calls).toEqual([held[0].payload]);
    expect(next.claims[0].inferencePath).toBe('Device → Cloud (user-approved)');
  });

  for (const [name, device] of [['unavailable (no model)', null], ['failed (model threw)', failing], ['uncertified (non-Firebase dev path)', uncertified]] as const) {
    it(`blocks automatic escalation when the scan is ${name}`, async () => {
      const cloud = capturingCloud();
      const sent: SanitizedPayload[] = [];
      const rep = await runPipeline({ text: EXTERNAL }, { online: true, cloud, device, onPayload: (p) => sent.push(p) });
      expect(rep.privacyScan).not.toBe('certified');
      expect(rep.claims[0].route).toBe('UNVERIFIABLE');
      expect(rep.claims[0].routerReason.startsWith(FAIL_CLOSED_REASON)).toBe(true);
      expect(rep.cloudPayloads).toHaveLength(0);
      expect(cloud.calls).toHaveLength(0);
      expect(sent).toHaveLength(0);
    });
  }

  it('emits zero cloud payloads in fail-closed mode across the whole dataset', async () => {
    const ds = JSON.parse(readFileSync(new URL('../eval/dataset.json', import.meta.url), 'utf8')).examples as Example[];
    const cloud = capturingCloud();
    for (const ex of ds.filter((e) => e.modality === 'text')) {
      const rep = await runPipeline({ text: ex.text }, { online: true, cloud, device: null });
      expect(rep.cloudPayloads, ex.id).toHaveLength(0);
    }
    expect(cloud.calls).toHaveLength(0);
  });

  it('prepares a reviewable payload but sends it only after explicit approval', async () => {
    const cloud = capturingCloud();
    let pending: { claimId: string; payload: SanitizedPayload }[] = [];
    const rep = await runPipeline({ text: 'Octopuses have three hearts.' }, { online: true, cloud, device: null, onReviewable: (p) => (pending = p) });
    expect(rep.claims[0].reviewable).toBe(true);
    expect(pending).toHaveLength(1);
    expect(cloud.calls).toHaveLength(0); // nothing sent yet
    const wire = payloadWireJson(pending[0].payload);
    const approved = await approveAndVerify(rep.claims[0], pending[0].payload, cloud, { approvedWire: wire });
    expect(cloud.calls).toEqual([pending[0].payload]);
    expect(approved.route).toBe('CLOUD_SANITIZED');
    expect(approved.userApproved).toBe(true);
    expect(approved.inferencePath).toBe('Device (deterministic) → Cloud (user-approved)');
    await expect(approveAndVerify(approved, pending[0].payload, cloud, { approvedWire: wire })).rejects.toThrow();
  });

  it('offline still works: no payloads, graceful UNVERIFIABLE even with a certified scan', async () => {
    const cloud = capturingCloud();
    const rep = await runPipeline({ text: EXTERNAL }, { online: false, cloud, device: certified(['Priya Raman']) });
    expect(rep.claims[0].route).toBe('UNVERIFIABLE');
    expect(rep.claims[0].routerReason).toMatch(/Offline/);
    expect(cloud.calls).toHaveLength(0);
  });

  it('LOCAL_ONLY claims remain fully usable without the on-device model', async () => {
    const cloud = capturingCloud();
    const a = await runPipeline({ text: 'Rent increased by 10% from $1,800 to $2,300 per month.' }, { online: true, cloud, device: null });
    expect(a.claims[0].route).toBe('LOCAL_ONLY');
    expect(a.claims[0].verdict).toBe('FALSE');
    const b = await runPipeline({ text: 'Going from 40 to 50 is a 25% increase.' }, { online: true, cloud, device: null });
    expect(b.claims[0].verdict).toBe('SUPPORTED');
    const c = await runPipeline({ text: 'Pineapple on pizza is the best topping ever invented.' }, { online: true, cloud, device: null });
    expect(c.claims[0].verdict).toBe('NOT_CHECKABLE');
    expect(cloud.calls).toHaveLength(0);
  });

  it('structured identifiers are still redacted deterministically without the model', async () => {
    let pending: { claimId: string; payload: SanitizedPayload }[] = [];
    const t = 'From: Jane Doe <jane.doe@examplemail.com>, (973) 555-0142, SSN 123-45-6789, card 4111 1111 1111 1111.\nThe Pacific is the largest ocean on Earth.';
    await runPipeline({ text: t }, { online: true, cloud: capturingCloud(), device: null, onReviewable: (p) => (pending = p) });
    const blob = JSON.stringify(pending);
    for (const v of ['Jane', 'jane.doe', '555-0142', '123-45-6789', '4111']) expect(blob).not.toContain(v);
  });
});
