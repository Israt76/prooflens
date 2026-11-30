// Regression tests for the final audit: chunked scanning, approval-only sending,
// local-first history, report recalculation, and chart-title redaction.
import { describe, it, expect, beforeEach } from 'vitest';
import { runPipeline, approveClaimInReport, chunkRanges, rangesCover, SCAN_CHUNK_CHARS, type DeviceAI } from '../src/core/pipeline';
import { capturingCloud } from '../src/eval/harness';
import { payloadWireJson, type PrivacyAuditEvent } from '../src/core/audit';
import type { SanitizedPayload, OcrResult } from '../src/core/types';

function recordingDevice(names: string[], opts: { failOn?: number } = {}): DeviceAI & { seen: string[] } {
  const seen: string[] = [];
  return {
    kind: 'on-device-ai', certifiesPrivacy: true, seen,
    async detectPrivate(t) {
      if (t.length > SCAN_CHUNK_CHARS) throw new RangeError('chunk too large');
      seen.push(t);
      if (opts.failOn !== undefined && seen.length - 1 === opts.failOn) throw new Error('model crashed');
      return names.filter((n) => t.includes(n)).map((text) => ({ text, type: 'PERSON' as const }));
    },
    async assess() { return []; },
  };
}

const filler = (n: number) => Array.from({ length: n }, (_, i) => `The committee met on day ${i} and discussed routine scheduling matters.`).join(' ');

describe('1 · whole-input chunked privacy scan', () => {
  it('chunks cover every character and respect the size limit', () => {
    for (const len of [1, 500, 2400, 2401, 9000, 30000]) {
      const t = 'word '.repeat(Math.ceil(len / 5)).slice(0, len);
      const r = chunkRanges(t);
      expect(rangesCover(r, t.length)).toBe(true);
      for (const [a, b] of r) expect(b - a).toBeLessThanOrEqual(SCAN_CHUNK_CHARS);
    }
  });
  it('a name far beyond the old 6,000-character limit is scanned and redacted', async () => {
    const text = `${filler(200)} Sent by Zebulon Quarrington: the Eiffel Tower is in Berlin.`;
    expect(text.length).toBeGreaterThan(12000);
    const dev = recordingDevice(['Zebulon Quarrington']);
    let held: SanitizedPayload[] = [];
    const rep = await runPipeline({ text }, { online: true, cloud: capturingCloud(), device: dev, onReviewable: (h) => (held = h.map((x) => x.payload)) });
    expect(dev.seen.length).toBeGreaterThan(5);
    expect(dev.seen.join('').length).toBeGreaterThanOrEqual(text.length);
    expect(rep.privacyScan).toBe('certified');
    expect(JSON.stringify(rep)).not.toContain('Zebulon');
    expect(JSON.stringify(held)).not.toContain('Zebulon');
  });
  it('if any chunk fails, the input is NOT certified and nothing is prepared as certified', async () => {
    const text = `${filler(120)} Octopuses have three hearts.`;
    const events: PrivacyAuditEvent[] = [];
    const rep = await runPipeline({ text }, { online: true, cloud: capturingCloud(), device: recordingDevice([], { failOn: 2 }), audit: (e) => events.push(e) });
    expect(rep.privacyScan).toBe('failed');
    expect(rep.claims.every((c) => c.holdReason !== 'awaiting-approval')).toBe(true);
    const scan = events.find((e) => e.type === 'privacy-scan');
    expect(scan && scan.type === 'privacy-scan' && scan.status).toBe('failed');
  });
});

describe('2 · explicit approval required even after a certified scan', () => {
  it('no payload is sent automatically; approval with the exact bytes is required', async () => {
    const cloud = capturingCloud();
    let held: { claimId: string; payload: SanitizedPayload }[] = [];
    const rep = await runPipeline({ text: 'Octopuses have three hearts.' }, { online: true, cloud, device: recordingDevice([]), onReviewable: (h) => (held = h) });
    expect(rep.claims[0].route).toBe('CLOUD_SANITIZED');
    expect(cloud.calls).toHaveLength(0);
    await expect(approveClaimInReport(rep, held[0].claimId, held[0].payload, cloud, { approvedWire: 'something else' })).rejects.toThrow(/does not match/);
    expect(cloud.calls).toHaveLength(0);
  });
});

describe('3 · history stays local; cloud sync needs approval of the exact JSON', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
  });
  it('saveLocal stores the sanitized report only, on the device', async () => {
    const { saveLocal, listLocal, syncPreview } = await import('../src/history/local');
    const t = 'From: Jane Doe <jane.doe@examplemail.com>\nThe Pacific is the largest ocean on Earth.';
    let secrets: string[] = [];
    const rep = await runPipeline({ text: t }, { online: true, cloud: null, onLocal: (l) => (secrets = [...l.redaction.map.values()]) });
    saveLocal(rep, secrets);
    const entries = listLocal();
    expect(entries).toHaveLength(1);
    expect(entries[0].syncedAt).toBeUndefined();
    expect(syncPreview(entries[0])).not.toMatch(/Jane|jane\.doe/);
  });
  it('the Firestore module exposes only an approval-gated sync (no automatic save)', async () => {
    const store = await import('../src/firebase/store');
    expect(Object.keys(store)).not.toContain('saveReport');
    expect(Object.keys(store)).toContain('syncApprovedReport');
  });
});

describe('5 · report is fully recalculated after manual cloud verification', () => {
  it('overall verdict, evidence, confidence, processing and timings update', async () => {
    let held: { claimId: string; payload: SanitizedPayload }[] = [];
    const rep = await runPipeline({ text: 'Octopuses have three hearts.' }, { online: true, cloud: capturingCloud(), device: recordingDevice([]), onReviewable: (h) => (held = h) });
    expect(rep.overall).toBe('UNVERIFIED');
    let t = 0;
    const cloud = { async verify() { t += 1200; return { verdict: 'SUPPORTED' as const, evidenceStrength: 'Strong' as const, confidence: 0.9, explanation: 'ok', keyFacts: [], citations: [{ title: 'A', uri: 'https://a.example' }, { title: 'B', uri: 'https://b.example' }] }; } };
    const next = await approveClaimInReport(rep, held[0].claimId, held[0].payload, cloud, { approvedWire: payloadWireJson(held[0].payload), now: () => t });
    expect(next.overall).toBe('SUPPORTED');
    expect(next.overallLabel).toBe('SUPPORTED');
    expect(next.evidenceStrength).toBe('Strong');
    expect(next.confidence).toBeCloseTo(0.9);
    expect(next.processing).toBe('Device → Cloud');
    expect(next.timings.cloudMs).toBe(1200);
    expect(next.timings.totalMs).toBeGreaterThanOrEqual(1200);
    expect(next.cloudPayloads).toEqual([held[0].payload]);
  });
});

describe('6 · privacy review regressions', () => {
  it('a name found by the on-device scan is also redacted inside a chart title', async () => {
    const word = (text: string, x: number, y: number, start: number) => ({ text, bbox: { x0: x, y0: y, x1: x + 40, y1: y + 12 }, start, end: start + text.length });
    const title = 'Sales by Wilhelmina Okonkwo-Barnes team soar';
    const lines = [title, '100', '50', '0'];
    const text = lines.join('\n');
    let pos = 0;
    const words = [] as ReturnType<typeof word>[];
    title.split(' ').forEach((w, i) => { words.push(word(w, 300 + i * 50, 10, pos)); pos += w.length + 1; });
    [['100', 40], ['50', 200], ['0', 360]].forEach(([v, y]) => { words.push(word(v as string, 20, y as number, pos)); pos += (v as string).length + 1; });
    const ocr: OcrResult = { text, words, width: 800, height: 500 };
    let held: SanitizedPayload[] = [];
    const rep = await runPipeline({ ocr }, { online: true, cloud: capturingCloud(), device: recordingDevice(['Wilhelmina Okonkwo-Barnes']), onReviewable: (h) => (held = h.map((x) => x.payload)) });
    expect(JSON.stringify(rep)).not.toContain('Wilhelmina');
    expect(JSON.stringify(held)).not.toContain('Wilhelmina');
  });
  it('audit events never carry model error messages (which could echo input)', async () => {
    const events: PrivacyAuditEvent[] = [];
    const dev: DeviceAI = { kind: 'on-device-ai', certifiesPrivacy: true, async detectPrivate() { throw new Error('failed on text: Jane Doe lives at 1 Main St'); }, async assess() { return []; } };
    await runPipeline({ text: 'Jane Doe says octopuses have three hearts.' }, { online: true, cloud: null, device: dev, audit: (e) => events.push(e) });
    expect(JSON.stringify(events)).not.toContain('Jane');
  });
});

describe('storage guard ignores numeric metadata', () => {
  it('a timestamp that passes the Luhn check never blocks saving', async () => {
    const { toStorable } = await import('../src/firebase/storable');
    const rep = await runPipeline({ text: 'Going from 40 to 50 is a 25% increase.' }, { online: true, cloud: null });
    // 4111111111111 is not 13-digit-Luhn by design; pick a known Luhn-valid 13-digit value
    const luhnTs = 4222222222222;
    expect(() => toStorable({ ...rep, createdAt: luhnTs, timings: { ...rep.timings, totalMs: 4111111111111111 } }, [])).not.toThrow();
  });
  it('but a card number inside user content is still refused', async () => {
    const { toStorable } = await import('../src/firebase/storable');
    const rep = await runPipeline({ text: 'Going from 40 to 50 is a 25% increase.' }, { online: true, cloud: null });
    const bad = { ...rep, claims: [{ ...rep.claims[0], explanation: 'card 4111 1111 1111 1111' }] };
    expect(() => toStorable(bad, [])).toThrow();
  });
});

describe('manual redactions reach the stored report', () => {
  it('terms the user redacted in the review dialog are removed from every report text before saving', async () => {
    const { applyManualToReport } = await import('../src/core/pipeline');
    const { toStorable } = await import('../src/firebase/storable');
    const rep = await runPipeline({ text: 'The Bartholomew family newsletter says octopuses have three hearts.' }, { online: true, cloud: null });
    expect(() => toStorable(rep, ['Bartholomew'])).toThrow();
    const fixed = applyManualToReport(rep, new Map([['[MANUAL_1]', 'Bartholomew']]));
    expect(() => toStorable(fixed, ['Bartholomew'])).not.toThrow();
    expect(JSON.stringify(fixed)).not.toContain('Bartholomew');
  });
});

describe('7 · rendering untrusted stored reports', () => {
  it('malicious enum fields, citations and legacy HTML never reach markup', async () => {
    const { renderReport } = await import('../src/ui/report');
    const rep = await runPipeline({ text: 'Going from 40 to 50 is a 25% increase.' }, { online: true, cloud: null });
    const evil = {
      ...rep,
      overall: '"><img src=x onerror=alert(1)>' as never,
      claims: [{ ...rep.claims[0], route: '"><script>x</script>' as never, verdict: '<b>' as never, redacted: '<img src=x onerror=alert(2)>', citations: [{ title: 'x', uri: 'javascript:alert(3)' }], searchEntryPoint: '<img src=x onerror=alert(4)>' }],
    };
    const html = renderReport(evil, null);
    expect(html).not.toMatch(/<img|<script|javascript:/i); // escaped text like &lt;img … onerror&gt; is inert
    expect(html).toContain('&lt;img');
  });
  it('stored reports never keep third-party HTML', async () => {
    const { toStorable } = await import('../src/firebase/storable');
    const rep = await runPipeline({ text: 'Going from 40 to 50 is a 25% increase.' }, { online: true, cloud: null });
    const stored = toStorable({ ...rep, claims: [{ ...rep.claims[0], searchEntryPoint: '<div>x</div>' }] }, []) as { claims: Record<string, unknown>[] };
    expect(stored.claims[0].searchEntryPoint).toBeUndefined();
  });
});
