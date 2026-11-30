// Free-tier evidence path: retrieval → Gemini (no tools) → strict local validation.
import { describe, it, expect } from 'vitest';
import { validateVerification, buildEvidenceQuery, buildEvidencePrompt, claimKeywords, type Passage } from '../src/core/evidence';
import { buildSanitizedPayload, applyManualRedactions, PrivacyViolation } from '../src/core/payload';
import { payloadWireJson } from '../src/core/audit';
import { makeEvidenceCloudClient } from '../src/device/cloudClient';
import { retrieveWikipedia } from '../src/device/wikipedia';
import type { Claim } from '../src/core/types';

const OCT: Passage = { id: 'S1', title: 'Octopus', url: 'https://en.wikipedia.org/wiki/Octopus', text: 'The octopus is a soft-bodied, eight-limbed mollusc. Octopuses have three hearts: two pump blood through the gills and one pumps it through the body. They have blue blood.' };
const OCT2: Passage = { id: 'S2', title: 'Cephalopod', url: 'https://en.wikipedia.org/wiki/Cephalopod', text: 'Cephalopods such as octopuses have three hearts and a closed circulatory system, unlike most molluscs.' };
const OFF: Passage = { id: 'S3', title: 'Baseball', url: 'https://en.wikipedia.org/wiki/Baseball', text: 'Baseball is a bat-and-ball sport played between two teams of nine players each, taking turns batting and fielding.' };
const CLAIM = 'Octopuses have three hearts.';
const ans = (o: object) => JSON.stringify(o);

describe('validateVerification', () => {
  it('accepts a verdict backed by verbatim quotes from relevant retrieved sources; citations come from retrieval', () => {
    const r = validateVerification(ans({ verdict: 'SUPPORTED', confidence: 0.95, explanation: 'Both sources state that octopuses have three hearts [S1][S2].', quotes: [{ source: 'S1', quote: 'Octopuses have three hearts: two pump blood through the gills' }, { source: 'S2', quote: 'Cephalopods such as octopuses have three hearts' }] }), [OCT, OCT2], CLAIM);
    expect(r.verdict).toBe('SUPPORTED');
    expect(r.evidenceStrength).toBe('Strong');
    expect(r.citations.map((c) => c.uri)).toEqual([OCT.url, OCT2.url]);
    expect(r.confidence).toBeLessThanOrEqual(0.9);
  });
  it('rejects a quote that does not appear in the source (fabricated)', () => {
    const r = validateVerification(ans({ verdict: 'FALSE', confidence: 0.9, explanation: 'The source says octopuses have only one heart, contradicting the claim [S1].', quotes: [{ source: 'S1', quote: 'Octopuses have only a single heart like humans' }] }), [OCT], CLAIM);
    expect(r.verdict).toBe('UNVERIFIED');
    expect(r.citations).toHaveLength(0);
  });
  it('rejects quotes from unrelated sources', () => {
    const r = validateVerification(ans({ verdict: 'FALSE', confidence: 0.9, explanation: 'The source about the sport shows the claim is wrong [S3].', quotes: [{ source: 'S3', quote: 'Baseball is a bat-and-ball sport played between two teams' }] }), [OFF], CLAIM);
    expect(r.verdict).toBe('UNVERIFIED');
    expect(r.citations).toHaveLength(0);
  });
  it('rejects citations to sources that were never retrieved', () => {
    const r = validateVerification(ans({ verdict: 'SUPPORTED', confidence: 0.9, explanation: 'A source says so clearly and repeatedly [S9].', quotes: [{ source: 'S9', quote: 'Octopuses have three hearts: two pump blood through the gills' }] }), [OCT], CLAIM);
    expect(r.verdict).toBe('UNVERIFIED');
  });
  it('a missing or empty explanation means no verdict', () => {
    const r = validateVerification(ans({ verdict: 'SUPPORTED', confidence: 0.9, explanation: '', quotes: [{ source: 'S1', quote: 'Octopuses have three hearts: two pump blood through the gills' }] }), [OCT], CLAIM);
    expect(r.verdict).toBe('UNVERIFIED');
    expect(r.explanation).toMatch(/explanation was missing/);
  });
  it('garbage output and no passages both yield UNVERIFIED', () => {
    expect(validateVerification('not json', [OCT], CLAIM).verdict).toBe('UNVERIFIED');
    expect(validateVerification(ans({ verdict: 'FALSE', confidence: 1, explanation: 'Definitely false according to my knowledge.', quotes: [] }), [], CLAIM).verdict).toBe('UNVERIFIED');
  });
  it('one validated source gives Moderate strength and capped confidence', () => {
    const r = validateVerification(ans({ verdict: 'SUPPORTED', confidence: 1, explanation: 'The Octopus article states three hearts directly [S1].', quotes: [{ source: 'S1', quote: 'Octopuses have three hearts: two pump blood through the gills' }] }), [OCT], CLAIM);
    expect(r.verdict).toBe('SUPPORTED');
    expect(r.evidenceStrength).toBe('Moderate');
    expect(r.confidence).toBeLessThanOrEqual(0.7);
  });
});

describe('evidence query and prompt', () => {
  it('query contains no placeholders or stop words', () => {
    expect(buildEvidenceQuery('[PERSON_1] says the Great Wall of China is visible from space.')).toBe('great wall china visible space');
    expect(claimKeywords('[EMAIL_1] and the')).toEqual([]);
  });
  it('prompt contains the exact approved wire JSON and the passages, and no tool use', () => {
    const p = buildSanitizedPayload({ id: 'c1', text: '', redacted: CLAIM, checkability: 'FACTUAL', findings: [], manipulation: [], piiCount: 0 } as Claim, [], []);
    const prompt = buildEvidencePrompt(p, [OCT]);
    expect(prompt).toContain(payloadWireJson(p));
    expect(prompt).toContain('[S1] Octopus');
    expect(payloadWireJson(p)).toContain('"evidenceQuery": "octopuses three hearts"');
  });
});

describe('cloud client (free tier)', () => {
  const p = buildSanitizedPayload({ id: 'c1', text: '', redacted: CLAIM, checkability: 'FACTUAL', findings: [], manipulation: [], piiCount: 0 } as Claim, [], []);
  it('sends only the approved evidence query to retrieval, and validates the model answer', async () => {
    const queries: string[] = [];
    const prompts: string[] = [];
    const c = makeEvidenceCloudClient({
      retrieve: async (q) => { queries.push(q); return [OCT]; },
      generate: async (prompt) => { prompts.push(prompt); return ans({ verdict: 'SUPPORTED', confidence: 0.9, explanation: 'The Octopus article states three hearts directly [S1].', quotes: [{ source: 'S1', quote: 'Octopuses have three hearts: two pump blood through the gills' }] }); },
    });
    const r = await c.verify(p);
    expect(queries).toEqual([p.evidenceQuery]);
    expect(prompts[0]).toContain(payloadWireJson(p));
    expect(r.verdict).toBe('SUPPORTED');
  });
  it('no passages → UNVERIFIED without calling the model; retrieval failure → UNVERIFIED', async () => {
    let called = 0;
    const none = makeEvidenceCloudClient({ retrieve: async () => [], generate: async () => { called++; return '{}'; } });
    expect((await none.verify(p)).verdict).toBe('UNVERIFIED');
    expect(called).toBe(0);
    const broken = makeEvidenceCloudClient({ retrieve: async () => { throw new Error('offline'); }, generate: async () => '{}' });
    expect((await broken.verify(p)).verdict).toBe('UNVERIFIED');
  });
});

describe('wikipedia retrieval', () => {
  it('builds keyless CORS requests and returns passages with real page URLs', async () => {
    const urls: string[] = [];
    const fake = (async (url: string) => {
      urls.push(url);
      const body = url.includes('list=search')
        ? { query: { search: [{ pageid: 7, title: 'Octopus' }] } }
        : { query: { pages: { '7': { title: 'Octopus', extract: OCT.text, fullurl: OCT.url } } } };
      return { ok: true, json: async () => body } as Response;
    }) as typeof fetch;
    const ps = await retrieveWikipedia('octopuses three hearts', { fetchImpl: fake });
    expect(ps).toEqual([{ id: 'S1', title: 'Octopus', url: OCT.url, text: OCT.text }]);
    expect(urls.every((u) => u.startsWith('https://en.wikipedia.org/w/api.php?') && u.includes('origin=*'))).toBe(true);
    expect(urls[0]).toContain('srsearch=octopuses%20three%20hearts');
  });
});

describe('manual redaction in the review dialog', () => {
  const claim = { id: 'c1', text: '', redacted: 'Got this from Priya Raman at the dentist: fluoride in tap water lowers IQ.', checkability: 'FACTUAL', findings: [], manipulation: [], piiCount: 0 } as Claim;
  it('replaces every occurrence in all fields, rebuilds the evidence query, and keeps the guard', () => {
    const p = buildSanitizedPayload(claim, ['Priya Raman also said hello'], []);
    expect(p.evidenceQuery).toContain('priya');
    const { payload, map } = applyManualRedactions(p, ['Priya Raman'], []);
    expect(payloadWireJson(payload)).not.toMatch(/Priya|priya/);
    expect([...map.values()]).toEqual(['Priya Raman']);
    expect(payload.claim).toContain('[MANUAL_1]');
    expect(payload.context[0]).toContain('[MANUAL_1]');
    expect(payload.evidenceQuery).not.toContain('priya');
    expect(Object.isFrozen(payload)).toBe(true);
  });
  it('is cumulative and numbered consistently', () => {
    const p = buildSanitizedPayload(claim, [], []);
    const a = applyManualRedactions(p, ['Priya'], []);
    const b = applyManualRedactions(a.payload, ['dentist'], []);
    expect(b.payload.claim).toContain('[MANUAL_1]');
    expect(b.payload.claim).toContain('[MANUAL_2]');
  });
  it('still refuses payloads that contain known secrets', () => {
    const p = buildSanitizedPayload(claim, [], []);
    expect(() => applyManualRedactions(p, ['dentist'], ['Priya Raman'])).toThrow(PrivacyViolation);
  });
});

describe('wikipedia retrieval robustness', () => {
  const search = (hits: { pageid: number; title: string }[]) => ({ query: { search: hits } });
  const page = (id: number, title: string, extract: string, fullurl?: string) => ({ query: { pages: { [String(id)]: { title, extract, fullurl } } } });
  const resp = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    ({ ok: status >= 200 && status < 300, status, headers: { get: (k: string) => headers[k.toLowerCase()] ?? null }, json: async () => body }) as unknown as Response;

  it('finds evidence beyond the API extract limit while bounding the prompt', async () => {
    const evidence = 'Octopuses have a closed circulatory system, in which the blood remains inside blood vessels.';
    const f = (async (url: string) => {
      if (url.includes('list=search')) return resp(search([{ pageid: 1, title: 'Octopus' }]));
      expect(new URL(url).searchParams.has('exchars')).toBe(false);
      return resp(page(1, 'Octopus', `${'Octopuses live in the ocean. '.repeat(100)}\n${evidence}`));
    }) as unknown as typeof fetch;
    const [passage] = await retrieveWikipedia('octopuses closed circulatory system', { fetchImpl: f, chars: 120 });
    expect(passage.text).toContain(evidence);
    expect(passage.text.length).toBeLessThanOrEqual(120);
  });

  it('retries once on 429 (honouring Retry-After) and then succeeds', async () => {
    let n = 0;
    const f = (async (url: string) => {
      n++;
      if (n === 1) return resp({}, 429, { 'retry-after': '0.01' });
      return url.includes('list=search') ? resp(search([{ pageid: 1, title: 'Octopus' }])) : resp(page(1, 'Octopus', 'Octopuses have three hearts and blue blood.', 'https://en.wikipedia.org/wiki/Octopus'));
    }) as unknown as typeof fetch;
    const ps = await retrieveWikipedia('octopuses three hearts', { fetchImpl: f });
    expect(ps).toHaveLength(1);
  });
  it('persistent rate limiting surfaces as UNVERIFIED, never as a guess', async () => {
    const f = (async () => resp({}, 429, { 'retry-after': '0.01' })) as unknown as typeof fetch;
    const p = buildSanitizedPayload({ id: 'c1', text: '', redacted: 'Octopuses have three hearts.', checkability: 'FACTUAL', findings: [], manipulation: [], piiCount: 0 } as Claim, [], []);
    let called = 0;
    const c = makeEvidenceCloudClient({ retrieve: (q, signal) => retrieveWikipedia(q, { fetchImpl: f, signal }), generate: async () => { called++; return '{}'; } });
    const r = await c.verify(p);
    expect(r.verdict).toBe('UNVERIFIED');
    expect(r.explanation).toMatch(/rate-limiting/);
    expect(r.citations).toHaveLength(0);
    expect(called).toBe(0);
  });
  it('network failure → UNVERIFIED', async () => {
    const f = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    const p = buildSanitizedPayload({ id: 'c1', text: '', redacted: 'Octopuses have three hearts.', checkability: 'FACTUAL', findings: [], manipulation: [], piiCount: 0 } as Claim, [], []);
    const c = makeEvidenceCloudClient({ retrieve: (q, signal) => retrieveWikipedia(q, { fetchImpl: f, signal }), generate: async () => '{}' });
    expect((await c.verify(p)).explanation).toMatch(/could not be reached/);
  });
  it('falls back to a shorter query when the full one finds nothing', async () => {
    const queries: string[] = [];
    const f = (async (url: string) => {
      if (url.includes('list=search')) {
        const q = decodeURIComponent(/srsearch=([^&]*)/.exec(url)![1]);
        queries.push(q);
        return resp(search(q.split(' ').length > 4 ? [] : [{ pageid: 2, title: 'Great Wall of China' }]));
      }
      return resp(page(2, 'Great Wall of China', 'The Great Wall of China is generally not visible to the naked eye from low Earth orbit.', 'https://en.wikipedia.org/wiki/Great_Wall_of_China'));
    }) as unknown as typeof fetch;
    const ps = await retrieveWikipedia('great wall china visible space naked eye', { fetchImpl: f });
    expect(queries).toEqual(['great wall china visible space naked eye', 'great wall china visible']);
    expect(ps[0].title).toBe('Great Wall of China');
  });
  it('drops irrelevant results and never cites a non-Wikipedia URL', async () => {
    const f = (async (url: string) => {
      if (url.includes('list=search')) return resp(search([{ pageid: 3, title: 'Baseball' }, { pageid: 4, title: 'Octopus' }]));
      if (url.includes('pageids=3')) return resp(page(3, 'Baseball', 'Baseball is a bat-and-ball sport played between two teams.', 'https://en.wikipedia.org/wiki/Baseball'));
      return resp(page(4, 'Octopus', 'Octopuses have three hearts and blue blood.', 'https://evil.example/phish'));
    }) as unknown as typeof fetch;
    const ps = await retrieveWikipedia('octopuses three hearts', { fetchImpl: f });
    expect(ps.map((p) => p.title)).toEqual(['Octopus']);
    expect(ps[0].url).toBe('https://en.wikipedia.org/?curid=4');
    expect(ps[0].id).toBe('S1');
  });
  it('no relevant evidence → UNVERIFIED without a model call', async () => {
    const f = (async (url: string) => (url.includes('list=search') ? resp(search([{ pageid: 3, title: 'Baseball' }])) : resp(page(3, 'Baseball', 'Baseball is a bat-and-ball sport.', 'https://en.wikipedia.org/wiki/Baseball')))) as unknown as typeof fetch;
    let called = 0;
    const p = buildSanitizedPayload({ id: 'c1', text: '', redacted: 'Octopuses have three hearts.', checkability: 'FACTUAL', findings: [], manipulation: [], piiCount: 0 } as Claim, [], []);
    const c = makeEvidenceCloudClient({ retrieve: (q, signal) => retrieveWikipedia(q, { fetchImpl: f, signal }), generate: async () => { called++; return '{}'; } });
    expect((await c.verify(p)).verdict).toBe('UNVERIFIED');
    expect(called).toBe(0);
  });
});

describe('cloud trace separates connectivity from verification', () => {
  const P = { id: 'S1', title: 'Octopus', url: 'https://en.wikipedia.org/wiki/Octopus', text: 'Octopuses have three hearts and blue blood.' };
  const payload = () => buildSanitizedPayload({ id: 'c1', text: '', redacted: 'Octopuses have three hearts.', checkability: 'FACTUAL', findings: [], manipulation: [], piiCount: 0 } as Claim, [], []);
  it('model responded but answer not verifiable → connected, not verified', async () => {
    const c = makeEvidenceCloudClient({ retrieve: async () => [P], generate: async () => JSON.stringify({ verdict: 'SUPPORTED', confidence: 0.9, explanation: 'x', quotes: [] }) });
    const r = await c.verify(payload());
    expect(r.trace).toMatchObject({ modelCalled: true, modelResponded: true, modelVerdict: 'SUPPORTED' });
    expect(r.verdict).toBe('UNVERIFIED');
  });
  it('no evidence → model never called', async () => {
    const c = makeEvidenceCloudClient({ retrieve: async () => [], generate: async () => '{}' });
    expect((await c.verify(payload())).trace).toMatchObject({ modelCalled: false, modelResponded: false });
  });
});
