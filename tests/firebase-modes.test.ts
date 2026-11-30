import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls: any[] = [];
vi.mock('firebase/ai', () => ({
  InferenceSource: { ON_DEVICE: 'on_device', IN_CLOUD: 'in_cloud' },
  InferenceMode: { PREFER_ON_DEVICE: 'prefer_on_device', ONLY_ON_DEVICE: 'only_on_device', ONLY_IN_CLOUD: 'only_in_cloud', PREFER_IN_CLOUD: 'prefer_in_cloud' },
  getGenerativeModel: (_ai: unknown, params: any) => {
    calls.push(params);
    return {
      initializeDeviceModel: async () => {},
      generateContent: async () => ({
        response: {
          inferenceSource: params.mode === 'only_on_device' ? (globalThis as any).__fakeSource ?? 'on_device' : 'in_cloud',
          text: () => (params.mode === 'only_on_device' ? '{"items":[{"text":"Ursula Quill","type":"PERSON"}]}' : '{"verdict":"FALSE","evidenceStrength":"Moderate","confidence":0.8,"explanation":"e"}'),
          candidates: [{ groundingMetadata: { groundingChunks: [{ web: { uri: 'https://x.example', title: 'X' } }] } }],
        },
      }),
    };
  },
}));
vi.mock('../src/firebase/app', () => ({ getAILogic: () => ({}) }));

beforeEach(() => { calls.length = 0; (globalThis as any).__fakeSource = undefined; });

describe('Firebase AI Logic inference modes', () => {
  it('every on-device model touching raw input uses ONLY_ON_DEVICE', async () => {
    const { createDeviceAI } = await import('../src/device/onDevice');
    const d = createDeviceAI()!;
    expect(d.certifiesPrivacy).toBe(true);
    expect(await d.detectPrivate('Ursula Quill said hi')).toEqual([{ text: 'Ursula Quill', type: 'PERSON' }]);
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(c.mode).toBe('only_on_device');
  });
  it('refuses a result that did not run on device', async () => {
    const { createDeviceAI } = await import('../src/device/onDevice');
    (globalThis as any).__fakeSource = 'in_cloud';
    await expect(createDeviceAI()!.detectPrivate('x')).rejects.toThrow(/did not run on device/);
  });
  it('cloud client uses ONLY_IN_CLOUD without paid tools (free tier) and verifies against retrieved passages', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string) => ({
      ok: true,
      json: async () => (String(url).includes('list=search')
        ? { query: { search: [{ pageid: 1, title: 'Octopus' }] } }
        : { query: { pages: { '1': { title: 'Octopus', fullurl: 'https://en.wikipedia.org/wiki/Octopus', extract: 'Octopuses have three hearts: two pump blood through the gills and one through the body.' } } } }),
    })) as unknown as typeof fetch;
    try {
      const { createCloudClient } = await import('../src/device/cloudClient');
      const { buildSanitizedPayload } = await import('../src/core/payload');
      const c = createCloudClient('gemini-3.8-flash')!;
      const cloudCall = calls.find((x) => x.mode === 'only_in_cloud');
      expect(cloudCall.inCloudParams.tools).toBeUndefined();
      expect(cloudCall.inCloudParams.model).toBe('gemini-3.8-flash');
      const p = buildSanitizedPayload({ id: 'c1', text: '', redacted: 'Octopuses have three hearts.', checkability: 'FACTUAL', findings: [], manipulation: [], piiCount: 0 }, [], []);
      const r = await c.verify(p);
      // the mocked model answer has no quotes, so the validator must refuse a verdict
      expect(r.verdict).toBe('UNVERIFIED');
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
