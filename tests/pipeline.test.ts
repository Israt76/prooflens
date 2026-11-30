import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { runPipeline, analyzeLocally, type DeviceAI } from '../src/core/pipeline';
import { capturingCloud, leakedStrings, type Example } from '../src/eval/harness';

const ds = JSON.parse(readFileSync(new URL('../eval/dataset.json', import.meta.url), 'utf8')).examples as Example[];
const textExamples = ds.filter((e) => e.modality === 'text');

describe('end-to-end privacy properties', () => {
  it('every value the device redacted is absent from every cloud payload (all text examples)', async () => {
    for (const ex of textExamples) {
      const local = await analyzeLocally({ text: ex.text }, {});
      const cloud = capturingCloud();
      const rep = await runPipeline({ text: ex.text }, { online: true, cloud });
      const blob = JSON.stringify(rep.cloudPayloads).toLowerCase();
      for (const v of local.redaction.map.values()) expect(blob.includes(v.toLowerCase()), `${ex.id}: ${v}`).toBe(false);
      expect(cloud.calls).toEqual(rep.cloudPayloads);
    }
  });
  it('labelled private strings never leak on the splits already used for development (regression guard)', async () => {
    // blind3 is excluded on purpose: it is the current blind set, and its leaks are reported, not patched.
    for (const ex of textExamples.filter((e) => e.split !== 'blind3')) {
      const rep = await runPipeline({ text: ex.text }, { online: true, cloud: capturingCloud() });
      expect(leakedStrings(ex.private, rep.cloudPayloads), ex.id).toEqual([]);
    }
  });
  it('offline runs never produce payloads', async () => {
    for (const ex of textExamples) {
      const rep = await runPipeline({ text: ex.text }, { online: false, cloud: capturingCloud() });
      expect(rep.cloudPayloads).toHaveLength(0);
    }
  });
  it('raw text is never part of the stored report', async () => {
    const t = 'From: Jane Doe <jane.doe@examplemail.com>\nThe Great Wall of China is visible from space.';
    const rep = await runPipeline({ text: t }, { online: true, cloud: capturingCloud() });
    expect(JSON.stringify(rep)).not.toMatch(/Jane|jane\.doe/);
  });
  it('on-device model can only add redactions; its failure falls back to deterministic', async () => {
    const device: DeviceAI = {
      kind: 'on-device-ai',
      certifiesPrivacy: true,
      async detectPrivate() { return [{ text: 'Ursula Quill', type: 'PERSON' }, { text: 'not in text', type: 'PERSON' }]; },
      async assess() { return []; },
    };
    const t = 'Ursula Quill told everyone the Moon landing was staged.';
    const rep = await runPipeline({ text: t }, { online: true, cloud: capturingCloud(), device });
    expect(rep.deviceModel).toBe('on-device-ai');
    expect(JSON.stringify(rep.cloudPayloads)).not.toContain('Ursula');
    const broken: DeviceAI = { kind: 'on-device-ai', certifiesPrivacy: true, async detectPrivate() { throw new Error('model unavailable'); }, async assess() { throw new Error('x'); } };
    const rep2 = await runPipeline({ text: t }, { online: true, cloud: capturingCloud(), device: broken });
    expect(rep2.deviceModel).toBe('deterministic');
    expect(rep2.privacyScan).toBe('failed');
    expect(rep2.cloudPayloads).toHaveLength(0);
  });
});

describe('local analysis', () => {
  it('demo case 1: arithmetic error resolved fully on device', async () => {
    const cloud = capturingCloud();
    const rep = await runPipeline({ text: 'Unemployment claims rose 50% this year, from 40,000 to 50,000.' }, { online: true, cloud });
    expect(rep.claims[0].route).toBe('LOCAL_ONLY');
    expect(rep.claims[0].verdict).toBe('FALSE');
    expect(cloud.calls).toHaveLength(0);
  });
});
