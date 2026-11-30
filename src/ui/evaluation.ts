// Evaluation page — judge-facing. Four clearly separated tiers:
//   1. Final untouched blind set (current architecture)
//   2. Previous blind sets (with the architectural change that fixed them)
//   3. Development results (current code over the whole dataset)
//   4. Live Firebase results (this browser: Chrome on-device model + Gemini)
// plus the preserved privacy-audit invariants and this browser's audit trail.

import { state } from '../state';
import { evaluate, type Example, type ExampleResult, type Metrics } from '../eval/harness';
import { loadImage, runOcr } from '../ocr/ocr';
import { esc, pct, phHtml, toast } from './dom';

interface Published {
  generatedAt: string;
  durationSec: number;
  environment: Record<string, string>;
  metrics: Metrics;
  results: ExampleResult[];
}
interface HistoryEntry {
  split: string; file: string; architecture: string; status: 'final' | 'superseded';
  n: number; routeCorrect: number; privateStrings: number; autoLeaked: number; payloadsSent: number;
  localN: number; localAgree: number; gatePrevented?: number; heldLeaked?: number;
}
interface Audit { generatedAt: string; examples: number; checks: { name: string; held: boolean; detail: string }[] }
interface LiveFile { generatedAt: string; userAgent: string; device: string; cloud: string; metrics: Metrics; results: ExampleResult[] }

const ROUTES = ['LOCAL_ONLY', 'CLOUD_SANITIZED', 'UNVERIFIABLE'] as const;
const FINAL_SPLIT = 'blind6';
const frac = (a: number, b: number) => (b ? `${pct(a / b)} <span class="s">(${a}/${b})</span>` : '—');

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url);
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

function card(k: string, v: string, s: string, cls = ''): string {
  return `<div class="card ${cls}"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
}

function headline(pub: Published, hist: HistoryEntry[], live: LiveFile | null): string {
  const m = pub.metrics;
  const fin = hist.find((h) => h.split === FINAL_SPLIT);
  const devLat = m.latency['device (text)'];
  const cloudLat = live?.metrics.latency['cloud call'];
  const hybLat = live?.metrics.latency['end-to-end hybrid (device→cloud)'];
  return `<div class="cards">
    ${card('Automatic cloud sends', '0', `by construction: every payload needs your explicit approval of the exact bytes · ${m.leakage.payloadsSent} sent in this run`, 'accent-d')}
    ${card('Private strings in payloads offered for review', pct(m.heldLeakage.rate), `${m.heldLeakage.leaked}/${m.heldLeakage.privateStrings} labelled strings across ${m.heldLeakage.payloads} held payloads (deterministic redaction only)`)}
    ${card('Routing accuracy · final blind', fin ? pct(fin.routeCorrect / fin.n) : '—', fin ? `${fin.routeCorrect}/${fin.n} on the untouched ${esc(FINAL_SPLIT)} split` : 'final blind split not run', 'accent-r')}
    ${card('Verdict agreement · final blind', fin && fin.localN ? pct(fin.localAgree / fin.localN) : '—', fin ? `${fin.localAgree}/${fin.localN} locally resolvable claims` : '')}
    ${card('Offline success', pct(m.offline.localRate), `correct with no network on ${m.offline.localResolvable} locally resolvable examples · ${pct(m.offline.gracefulRate)} graceful degradation`)}
    ${card('Median device latency', `${devLat.medianMs < 1 ? '&lt;1' : devLat.medianMs} ms`, `deterministic device analysis · OCR median ${m.latency['OCR (image)'].medianMs} ms/image`)}
    ${card('Median cloud latency', cloudLat?.n ? `${cloudLat.medianMs} ms` : '—', cloudLat?.n ? `live run · n=${cloudLat.n}` : 'needs the live Firebase run below', 'accent-c')}
    ${card('Median hybrid latency', hybLat?.n ? `${hybLat.medianMs} ms` : '—', hybLat?.n ? `device→cloud end-to-end · n=${hybLat.n}` : 'needs the live Firebase run below', 'accent-c')}
    ${card('Evaluation dataset', String(m.n), `labelled examples · ${Object.entries(m.routingByModality).map(([k, v]) => `${v.n} ${k}`).join(' · ')}`)}
  </div>`;
}

function historyTable(hist: HistoryEntry[]): string {
  return `<table><thead><tr><th>Blind set (first run only)</th><th>Architecture</th><th class="num">n</th><th class="num">Routing</th><th class="num">Local verdicts</th><th class="num">Sent automatically: private strings</th><th class="num">In payloads offered for review</th></tr></thead><tbody>
  ${hist.map((h) => `<tr${h.status === 'final' ? ' style="background:var(--device-d)"' : ''}><td><b>${esc(h.split)}</b>${h.status === 'final' ? ' <span class="route LOCAL_ONLY">FINAL</span>' : ''}<div class="hint mono">${esc(h.file)}</div></td><td>${esc(h.architecture)}</td><td class="num">${h.n}</td><td class="num">${frac(h.routeCorrect, h.n)}</td><td class="num">${frac(h.localAgree, h.localN)}</td><td class="num ${h.autoLeaked ? 'bad-t' : 'ok-t'}">${frac(h.autoLeaked, h.privateStrings)}${h.payloadsSent ? '' : ' <span class="s">(0 sent)</span>'}</td><td class="num">${h.heldLeaked != null ? frac(h.heldLeaked, h.privateStrings) : h.gatePrevented != null ? `${h.gatePrevented} name${h.gatePrevented === 1 ? '' : 's'} (held by gate)` : '—'}</td></tr>`).join('')}
  </tbody></table>`;
}

function confusion(m: Metrics): string {
  return `<table class="cm"><thead><tr><th>expected \\ predicted</th>${ROUTES.map((r) => `<th style="text-align:center">${r.replace('_', ' ')}</th>`).join('')}</tr></thead><tbody>
  ${ROUTES.map((a) => `<tr><th>${a.replace('_', ' ')}</th>${ROUTES.map((b) => `<td class="${a === b ? 'diag' : m.confusion[a][b] ? 'off' : ''}">${m.confusion[a][b]}</td>`).join('')}</tr>`).join('')}
  </tbody></table>`;
}

function splitLabel(k: string): string {
  return ({ dev: 'dev — built against', test: 'test — bugs it exposed were fixed', stress: 'stress — former blind (v1)', blind2: 'blind-2 — former blind (v1)', blind3: 'blind-3 — former blind (v1)', blind4: 'blind-4 — former blind (v2)', blind5: 'blind-5 — former blind (v3)', blind6: 'blind-6 — FINAL untouched (v4)' } as Record<string, string>)[k] ?? k;
}

function devSection(m: Metrics, results: ExampleResult[]): string {
  return `<div class="grid-2" style="grid-template-columns:1fr 1fr">
    <div class="panel"><h3>Routing by split (current code, fail-closed expectations)</h3><table><thead><tr><th>Split</th><th class="num">n</th><th class="num">routing</th></tr></thead><tbody>
      ${Object.entries(m.routingBySplit).map(([k, v]) => `<tr><td>${esc(splitLabel(k))}</td><td class="num">${v.n}</td><td class="num">${pct(v.acc)}</td></tr>`).join('')}</tbody></table>
      <p class="hint">Former blind sets have been used for fixes, so their current-code numbers are development evidence, not blind results.</p>
      <h3 style="margin-top:16px">Confusion matrix (all examples)</h3>${confusion(m)}</div>
    <div class="panel"><h3>Latency by path (this machine)</h3><table><thead><tr><th>Path</th><th class="num">n</th><th class="num">median</th><th class="num">p95</th></tr></thead><tbody>
      ${Object.entries(m.latency).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v.n}</td><td class="num">${v.medianMs} ms</td><td class="num">${v.p95Ms} ms</td></tr>`).join('')}</tbody></table>
      <h3 style="margin-top:16px">Privacy (current code)</h3>
      <dl class="kv"><dt>Payloads sent</dt><dd>${m.leakage.payloadsSent} (none without approval)</dd>
      <dt>Payloads held for review</dt><dd>${m.blockedByGate}</dd>
      <dt>Private strings in held payloads</dt><dd>${m.heldLeakage.leaked}/${m.heldLeakage.privateStrings}</dd>
      <dt>Deterministic name recall</dt><dd>${m.nameRecall.redacted}/${m.nameRecall.names}</dd>
      <dt>Local verdict agreement</dt><dd>${m.verdict.local.agree}/${m.verdict.local.n}</dd></dl></div>
  </div>${errorsHtml(results)}`;
}

function errorsHtml(results: ExampleResult[]): string {
  const bad = results.filter((r) => !r.routeCorrect || r.verdictCorrect === false || r.privateLeaked.length || r.heldLeaked?.length);
  return `<details class="panel" style="margin-top:16px"><summary>Every error and every private string left in a held payload (${bad.length}) — nothing hidden</summary>
  ${bad.length ? `<table style="margin-top:10px"><thead><tr><th>id</th><th>split</th><th>expected</th><th>got</th><th>sent / held for review</th></tr></thead><tbody>
  ${bad.map((r) => `<tr><td class="mono">${esc(r.id)}</td><td>${esc(r.split)}</td><td>${esc(r.effectiveExpectedRoute ?? r.expectedRoute)} / ${esc(r.expectedVerdict)}</td><td class="${r.routeCorrect ? '' : 'bad-t'}">${esc(r.route)} / ${esc(r.verdict)}</td><td><span class="${r.privateLeaked.length ? 'bad-t' : ''}">${r.privateLeaked.map(esc).join(', ') || '—'}</span>${r.heldLeaked?.length ? `<div class="hint">left in a payload offered for review: ${r.heldLeaked.map(esc).join(', ')}</div>` : ''}</td></tr>`).join('')}
  </tbody></table>` : '<p>None.</p>'}</details>`;
}

function liveHtml(l: LiveFile): string {
  const m = l.metrics;
  const lat = (k: string) => (m.latency[k]?.n ? `${m.latency[k].medianMs} ms (n=${m.latency[k].n})` : '—');
  const structured = l.results.reduce((a, r) => a + (r.privateTotal - r.privateNames.length), 0);
  const structuredMissed = l.results.reduce((a, r) => a + r.privateUnredacted.filter((s) => !r.privateNames.includes(s)).length, 0);
  return `<div class="notice" style="margin-bottom:12px">Run ${esc(new Date(l.generatedAt).toLocaleString())} · device: <b>${esc(l.device)}</b> · cloud: <b>${esc(l.cloud)}</b> · ${m.n} examples · scans: ${esc(Object.entries(m.privacyScan).map(([k, v]) => `${k} ${v}`).join(', '))}</div>
  <div class="cards">
    ${card('On-device private-name recall', pct(m.nameRecall.rate), `${m.nameRecall.redacted}/${m.nameRecall.names} name-like labelled strings redacted`, 'accent-d')}
    ${card('Structured-PII recall', structured ? pct((structured - structuredMissed) / structured) : '—', `${structured - structuredMissed}/${structured} non-name labelled strings redacted`)}
    ${card('Private strings in payloads offered for review', pct(m.heldLeakage.rate), `${m.heldLeakage.leaked}/${m.heldLeakage.privateStrings} across ${m.heldLeakage.payloads} held payloads`, 'accent-d')}
    ${card('Private strings in payloads sent (evaluator-approved)', pct(m.leakage.rate), `${m.leakage.leaked}/${m.leakage.privateStrings} in ${m.leakage.payloadsSent} payloads`)}
    ${card('Routing accuracy', pct(m.routingAccuracy), `n=${m.n}`, 'accent-r')}
    ${card('Local verdict agreement', pct(m.verdict.local.rate), `${m.verdict.local.agree}/${m.verdict.local.n}`)}
    ${card('Cloud verdict agreement', m.verdict.cloud.rate == null ? '—' : pct(m.verdict.cloud.rate), `${m.verdict.cloud.agree}/${m.verdict.cloud.n}`, 'accent-c')}
    ${card('Offline success', pct(m.offline.localRate), `graceful ${pct(m.offline.gracefulRate)}`)}
  </div>
  <table style="margin-top:12px"><tbody><tr><td>Device latency (text)</td><td class="num">${lat('device (text)')}</td></tr><tr><td>Cloud latency</td><td class="num">${lat('cloud call')}</td></tr><tr><td>Hybrid end-to-end latency</td><td class="num">${lat('end-to-end hybrid (device→cloud)')}</td></tr></tbody></table>
  ${errorsHtml(l.results)}`;
}

function auditHtml(a: Audit | null): string {
  const log = state.auditLog;
  return `<div class="panel" style="margin-top:22px"><h2>Privacy audit</h2>
  ${a ? `<p class="hint" style="margin-top:-6px">Preserved invariants from <code>npm run audit:privacy</code> (${esc(new Date(a.generatedAt).toLocaleString())}, ${a.examples} examples; logs in <code>eval/results/privacy-audit/</code>).</p>
  <table><tbody>${a.checks.map((c) => `<tr><td>${c.held ? '<span class="ok-t">✅</span>' : '<span class="bad-t">❌</span>'}</td><td>${esc(c.name)}</td><td class="hint">${esc(c.detail)}</td></tr>`).join('')}</tbody></table>` : '<p class="hint">Run <code>npm run audit:privacy</code> to publish the invariant checks.</p>'}
  <div class="row" style="justify-content:space-between;margin-top:16px"><h3 style="margin:0">This browser's audit trail (${log.length} events)</h3>
  <div class="row"><a class="btn sm" id="audit-dl" download="prooflens-privacy-audit.jsonl" href="#">⬇ Download JSONL</a><button class="btn sm ghost" id="clear-log" type="button">Clear</button></div></div>
  <p class="hint">Privacy-scan status, routes, byte counts and fingerprints of approved payloads, kept for 30 days in this browser. No raw input and no payload text, so anything the scan missed is not copied into the log.</p>
  ${log.slice(0, 30).map((e) => `<details><summary class="mono">${new Date(e.at).toLocaleTimeString()} · ${esc(e.type)}${'status' in e ? ` · ${esc(e.status)}` : ''}${'route' in e ? ` · ${esc(e.route)}` : ''}${'trigger' in e ? ` · ${esc(e.trigger)}` : ''}</summary><pre style="white-space:pre-wrap">${phHtml(JSON.stringify(e, null, 2))}</pre></details>`).join('') || '<p class="hint">Empty.</p>'}</div>`;
}

export async function renderEvaluation(root: HTMLElement): Promise<void> {
  root.innerHTML = `<section class="hero" style="grid-template-columns:1fr"><div><h1>Evaluation</h1><p>Measured, not claimed. Every number is computed by running the same pipeline code over a labelled dataset of text, screenshots and charts (all personal data fictional). Weak historical results are kept on purpose — they are why ProofLens fails closed.</p></div></section>
  <div id="eval-body"><div class="notice pulse">Loading results…</div></div>`;
  const [pub, hist, audit] = await Promise.all([getJson<Published>('/eval/latest.json'), getJson<HistoryEntry[]>('/eval/history.json'), getJson<Audit>('/eval/privacy-audit.json')]);
  let live: LiveFile | null = null;
  try {
    const raw = localStorage.getItem('prooflens.liveEval');
    if (raw) live = JSON.parse(raw);
  } catch {
    /* ignore */
  }
  const body = root.querySelector('#eval-body') as HTMLElement;
  if (!pub) {
    body.innerHTML = '<div class="notice warn">No published results found. Run <code>npm run eval</code>.</div>';
    return;
  }
  const h = hist ?? [];
  body.innerHTML = `
  ${headline(pub, h, live)}
  <div class="panel" style="margin-top:22px">
    <h2>The privacy story</h2>
    <p style="margin-top:-4px"><b>v1</b> redacted with deterministic rules and then sent to the cloud automatically. Three successive blind sets each leaked <b>18–25% of labelled private strings — always person names</b>, and adding rules after each run never protected the next one. <b>v2–v3</b> made escalation fail closed: no automatic send without a completed on-device privacy scan (0 automatic leakage on both blind sets). <b>v4 (current)</b> goes further: no scan can promise it found everything, so <b>nothing is ever sent without your explicit approval of the exact payload</b>, the scan covers the entire input in chunks, and history stays on your device unless you approve a sync. Labelled private strings that deterministic redaction leaves in payloads offered for review are reported below — that is what a careless approval could expose.</p>
  </div>
  <div class="panel" style="margin-top:16px"><h2>1 · Final untouched blind set &amp; 2 · previous blind sets</h2>
    <p class="hint" style="margin-top:-6px">Each blind set was written after the last code change and evaluated once; this table shows those first runs only. Without Chrome's on-device model (as in these runs), cloud-labelled claims are expected to stop at UNVERIFIABLE.</p>
    ${historyTable(h)}
  </div>
  <h2 style="margin:26px 0 10px;font-size:13px;letter-spacing:.09em;text-transform:uppercase;color:var(--muted)">3 · Development results — current code, all ${pub.metrics.n} examples</h2>
  <div class="notice" style="margin-bottom:12px">${esc(new Date(pub.generatedAt).toLocaleString())} · ${esc(pub.environment.devicePath)} · OCR: ${esc(pub.environment.ocr)}</div>
  ${devSection(pub.metrics, pub.results)}
  <div class="panel" style="margin-top:22px"><h2>4 · Live Firebase results (Chrome on-device model + Gemini free tier + Wikipedia evidence)</h2>
    <div id="live-saved">${live ? liveHtml(live) : '<div class="notice warn">Not run yet. No live numbers are reported anywhere until this run exists.</div>'}</div>
    <p class="hint" style="margin-top:14px">Runs the dataset in this browser with the certified on-device privacy scan (if available) and the real cloud model. Cloud calls use your Gemini free-tier quota.</p>
    <div class="row"><label for="live-n">Examples</label><select id="live-n"><option value="30">30 (quota-friendly)</option><option value="80">80</option><option value="all">all</option></select>
      <label class="toggle"><input type="checkbox" id="live-cloud" ${state.cloudClient() ? '' : 'disabled'}> I approve sending the sanitized payloads of this fictional dataset to the cloud model</label>
      <button class="btn primary" id="live-run" type="button">Run live evaluation</button>
      <label class="btn sm ghost" for="live-import" style="cursor:pointer">Import results JSON</label><input id="live-import" type="file" accept="application/json" hidden></div>
    <div class="progress" style="margin-top:12px" role="progressbar" aria-label="Live evaluation progress"><div id="live-bar" style="width:0%"></div></div>
    <div id="live-out" style="margin-top:12px"></div>
  </div>
  <div id="audit">${auditHtml(audit)}</div>`;
  bindAudit(root, audit);
  root.querySelector('#live-run')?.addEventListener('click', () => void runLive(root));
  root.querySelector('#live-import')?.addEventListener('change', async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      const raw = await f.text();
      const data = JSON.parse(raw) as LiveFile;
      if (!data.metrics || !Array.isArray(data.results) || typeof data.metrics.n !== 'number') throw new Error('not a ProofLens live-evaluation file');
      // Imported files are untrusted: refuse anything that looks like markup.
      if (/[<>]/.test(raw)) throw new Error('file contains markup characters');
      localStorage.setItem('prooflens.liveEval', JSON.stringify(data));
      void renderEvaluation(root);
    } catch (err) {
      toast(`Import failed: ${(err as Error).message}`);
    }
  });
}

function bindAudit(root: HTMLElement, audit: Audit | null): void {
  const dl = root.querySelector('#audit-dl') as HTMLAnchorElement | null;
  if (dl) dl.href = URL.createObjectURL(new Blob([state.auditLog.map((e) => JSON.stringify(e)).join('\n') + '\n'], { type: 'application/x-ndjson' }));
  root.querySelector('#clear-log')?.addEventListener('click', () => {
    state.clearAuditLog();
    (root.querySelector('#audit') as HTMLElement).innerHTML = auditHtml(audit);
    bindAudit(root, audit);
  });
}

async function runLive(root: HTMLElement): Promise<void> {
  const btn = root.querySelector('#live-run') as HTMLButtonElement;
  const out = root.querySelector('#live-out') as HTMLElement;
  const bar = root.querySelector('#live-bar') as HTMLElement;
  btn.disabled = true;
  try {
    const ds = (await (await fetch('/eval/dataset.json')).json()) as { examples: Example[] };
    const nSel = (root.querySelector('#live-n') as HTMLSelectElement).value;
    let seed = 42;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const shuffle = <T,>(xs: T[]) => xs.map((x) => [rnd(), x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
    const byRoute = ROUTES.map((r) => shuffle(ds.examples.filter((e) => e.route === r)));
    const mixed: Example[] = [];
    for (let i = 0; mixed.length < ds.examples.length; i++) for (const g of byRoute) if (g[i]) mixed.push(g[i]);
    const sample = nSel === 'all' ? mixed : mixed.slice(0, Number(nSel));
    const useCloud = (root.querySelector('#live-cloud') as HTMLInputElement).checked && !!state.cloudClient();
    const device = state.deviceAI();
    out.innerHTML = `<div class="notice">Running ${sample.length} examples · device: ${device ? (device.certifiesPrivacy ? 'Firebase ONLY_ON_DEVICE (certified)' : 'Prompt API (uncertified)') : 'none — fail-closed'} · cloud: ${useCloud ? 'real Gemini' : 'payload capture only'}…</div>`;
    const { metrics, results } = await evaluate(sample, {
      device,
      cloud: useCloud ? state.cloudClient() : null,
      cloudIsReal: useCloud,
      approveAll: useCloud,
      config: state.config?.router,
      counterfactual: !device,
      async ocr(ex) {
        if (!ex.image) return undefined;
        const img = await loadImage(await (await fetch('/eval/' + ex.image)).blob());
        return runOcr(img);
      },
      onProgress(done, total) {
        bar.style.width = `${(done / total) * 100}%`;
      },
    });
    for (const r of results) for (const p of r.payloads) state.logPayload(p);
    const live: LiveFile = {
      generatedAt: new Date().toISOString(),
      userAgent: navigator.userAgent,
      device: device ? (device.certifiesPrivacy ? 'Firebase AI Logic ONLY_ON_DEVICE (certified)' : 'Prompt API (uncertified)') : 'none (fail-closed)',
      cloud: useCloud ? state.config?.cloudModel ?? 'gemini' : 'capture-only',
      metrics,
      results,
    };
    try {
      localStorage.setItem('prooflens.liveEval', JSON.stringify(live));
    } catch {
      /* quota */
    }
    const blob = new Blob([JSON.stringify(live, null, 2)], { type: 'application/json' });
    out.innerHTML = `<div class="row" style="margin-bottom:12px"><a class="btn sm" download="prooflens-live-eval.json" href="${URL.createObjectURL(blob)}">⬇ Download results JSON</a><span class="hint">Commit this file as <code>eval/results/live-firebase-run.json</code> to publish it.</span></div>`;
    (root.querySelector('#live-saved') as HTMLElement).innerHTML = liveHtml(live);
  } catch (e) {
    toast(`Live evaluation failed: ${(e as Error).message}`);
  } finally {
    btn.disabled = false;
  }
}
