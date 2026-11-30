// Free, keyless evidence retrieval from Wikipedia (MediaWiki Action API, CORS via origin=*).
// Only the approved, sanitized evidence query is sent. Passages are what the
// verifier must quote verbatim; citation URLs come from this retrieval only.
//
// Robustness: per-request timeout, one polite retry on 429/503 (honouring
// Retry-After up to 3 s), a shorter fallback query when nothing is found,
// relevance filtering, and URL allow-listing. Failures throw EvidenceError
// so the caller can report UNVERIFIED instead of guessing.

import type { Passage } from '../core/evidence';
import { claimKeywords, isRelevant, keywordOverlap } from '../core/keywords';

const API = 'https://en.wikipedia.org/w/api.php';
const HEADERS = { 'Api-User-Agent': 'ProofLens/1.0 (BuildHybridAI 2026 demo; https://github.com/israt76)' };
const WIKI_URL = /^https:\/\/en\.wikipedia\.org\/(?:wiki\/[^\s?#]+|\?curid=\d+)$/;

type Fetch = typeof fetch;

export class EvidenceError extends Error {
  constructor(public readonly reason: 'rate-limited' | 'network' | 'http', message: string) {
    super(message);
    this.name = 'EvidenceError';
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson(url: string, f: Fetch, signal?: AbortSignal, timeoutMs = 10_000): Promise<any> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    if (signal?.aborted) throw new EvidenceError('network', 'evidence retrieval cancelled');
    signal?.addEventListener('abort', onAbort);
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res: Response;
    try {
      res = await f(url, { headers: HEADERS, signal: ctrl.signal });
    } catch {
      throw new EvidenceError('network', 'evidence source unreachable');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
    if (res.status === 429 || res.status === 503) {
      if (attempt === 0) {
        const ra = Number(res.headers?.get?.('retry-after'));
        await sleep(Math.min(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 1000, 3000));
        continue;
      }
      throw new EvidenceError('rate-limited', 'evidence source is rate-limiting requests');
    }
    if (!res.ok) throw new EvidenceError('http', `evidence source returned HTTP ${res.status}`);
    const body = await res.json();
    if (body?.error?.code === 'maxlag') {
      if (attempt === 0) {
        await sleep(1000);
        continue;
      }
      throw new EvidenceError('rate-limited', 'evidence source is busy');
    }
    return body;
  }
  throw new EvidenceError('rate-limited', 'evidence source is rate-limiting requests');
}

async function search(q: string, f: Fetch, max: number, signal?: AbortSignal): Promise<{ pageid: number; title: string }[]> {
  const body = await getJson(`${API}?action=query&list=search&format=json&origin=*&maxlag=5&srlimit=${max}&srprop=&srsearch=${encodeURIComponent(q)}`, f, signal);
  return Array.isArray(body?.query?.search) ? body.query.search : [];
}

export async function retrieveWikipedia(
  query: string,
  opts: { fetchImpl?: Fetch; signal?: AbortSignal; max?: number; chars?: number } = {},
): Promise<Passage[]> {
  const q = query.trim();
  if (!q) return [];
  const f = opts.fetchImpl ?? fetch.bind(globalThis);
  const max = opts.max ?? 3;
  let hits = await search(q, f, max, opts.signal);
  // Fallback: a shorter query (first 4 keywords) when the full one finds nothing.
  const words = q.split(/\s+/);
  if (!hits.length && words.length > 4) hits = await search(words.slice(0, 4).join(' '), f, max, opts.signal);
  const keywords = claimKeywords(q);
  const passages: Passage[] = [];
  for (const h of hits.slice(0, max)) {
    if (typeof h?.pageid !== 'number') continue;
    // TextExtracts caps exchars at 1,200. Rank paragraphs from the full extract
    // so facts buried in the article can make it into the bounded model input.
    const ex = await getJson(`${API}?action=query&prop=extracts|info&inprop=url&explaintext=1&exsectionformat=plain&format=json&origin=*&maxlag=5&pageids=${h.pageid}`, f, opts.signal);
    const page = ex?.query?.pages?.[String(h.pageid)];
    const paragraphs: string[] = typeof page?.extract === 'string' ? page.extract.trim().split(/\n+/) : [];
    const ranked = paragraphs
      .map((text) => ({ text, score: keywordOverlap(keywords, text) }))
      .sort((a, b) => b.score - a.score);
    const text = ranked.filter((entry) => entry.score > 0)
      .map((entry) => entry.text).join('\n\n[… omitted …]\n\n').slice(0, opts.chars ?? 6000);
    const title = typeof page?.title === 'string' ? page.title : String(h.title ?? '');
    if (!text || !title) continue;
    // Never cite a URL we did not derive from Wikipedia itself.
    const url = typeof page?.fullurl === 'string' && WIKI_URL.test(page.fullurl) ? page.fullurl : `https://en.wikipedia.org/?curid=${h.pageid}`;
    // Drop irrelevant search results before anything is shown to the model.
    if (!isRelevant(keywords, `${title} ${text}`)) continue;
    passages.push({ id: `S${passages.length + 1}`, title, url, text });
  }
  return passages;
}
