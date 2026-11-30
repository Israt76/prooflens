// Live diagnostics: genuine checks of each hybrid component in THIS browser.
// Uses only fictional text. The cloud check runs only after explicit approval.

import { state } from '../state';
import { lastDeviceInference } from '../device/onDevice';
import { retrieveWikipedia } from '../device/wikipedia';
import { buildSanitizedPayload } from '../core/payload';
import { payloadWireJson } from '../core/audit';
import { isFirebaseConfigured, appCheckStatus } from '../firebase/app';
import { esc, phHtml } from './dom';
import type { Claim } from '../core/types';

interface Row { check: string; ok: boolean | null; detail: string; ms?: number }
const results: Row[] = [];
const SAMPLE = 'From: Rosalind Achterberg <r.achterberg@mail.example>, (973) 555-0101. Octopuses have a closed circulatory system, in which the blood remains inside blood vessels.';
const CLAIM = { id: 'diag', text: '', redacted: 'Octopuses have a closed circulatory system, in which the blood remains inside blood vessels.', checkability: 'FACTUAL', findings: [], manipulation: [], piiCount: 0 } as Claim;

function table(): string {
  return results.length
    ? `<table style="margin-top:12px"><tbody>${results.map((r) => `<tr><td>${r.ok == null ? '…' : r.ok ? '<span class="ok-t">✅</span>' : '<span class="bad-t">❌</span>'}</td><td>${esc(r.check)}</td><td class="hint">${esc(r.detail)}</td><td class="num">${r.ms != null ? `${Math.round(r.ms)} ms` : ''}</td></tr>`).join('')}</tbody></table>`
    : '';
}

export function diagnosticsHtml(): string {
  const p = buildSanitizedPayload(CLAIM, [], []);
  return `<div class="panel" style="margin-top:16px" id="diag">
    <h2>Live diagnostics (genuine inference in this browser)</h2>
    <p class="hint" style="margin-top:-6px">Runs each hybrid component for real, using fictional text only. Download the JSON as evidence of what actually ran.</p>
    <dl class="kv"><dt>Firebase configured</dt><dd>${isFirebaseConfigured ? 'yes' : 'no'}</dd><dt>App Check</dt><dd>${esc(appCheckStatus)}</dd><dt>Remote Config</dt><dd>${esc(state.config?.source ?? '—')} · model ${esc(state.config?.cloudModel ?? '—')}</dd><dt>Chrome on-device model</dt><dd>${esc(state.device)}</dd><dt>Network</dt><dd>${state.online ? 'online' : 'offline'}</dd></dl>
    <div class="row" style="margin-top:12px">
      <button class="btn sm" type="button" id="dg-device">1 · On-device privacy scan</button>
      <button class="btn sm" type="button" id="dg-wiki">2 · Evidence retrieval</button>
    </div>
    <details style="margin-top:12px"><summary>3 · Cloud check — exact payload to approve</summary><pre>${phHtml(payloadWireJson(p))}</pre>
      <label class="toggle"><input type="checkbox" id="dg-ok"> I approve sending this fictional payload to Gemini (free tier; Google may use it to improve its products)</label>
      <div class="row" style="margin-top:8px"><button class="btn sm" type="button" id="dg-cloud" disabled>Run cloud check</button></div></details>
    <div id="dg-out" aria-live="polite">${table()}</div>
    <div class="row" style="margin-top:10px"><a class="btn sm ghost" id="dg-dl" download="prooflens-diagnostics.json" href="#">⬇ Download diagnostics JSON</a></div>
  </div>`;
}

export function bindDiagnostics(root: HTMLElement): void {
  const out = root.querySelector('#dg-out') as HTMLElement;
  const dl = root.querySelector('#dg-dl') as HTMLAnchorElement;
  const refresh = () => {
    out.innerHTML = table();
    dl.href = URL.createObjectURL(new Blob([JSON.stringify({ at: new Date().toISOString(), userAgent: navigator.userAgent, firebase: isFirebaseConfigured, appCheck: appCheckStatus, model: state.config?.cloudModel, device: state.device, results }, null, 2)], { type: 'application/json' }));
  };
  refresh();
  const run = async (check: string, fn: () => Promise<{ ok: boolean; detail: string }>) => {
    const row: Row = { check, ok: null, detail: 'running…' };
    results.push(row);
    refresh();
    const t0 = performance.now();
    try {
      Object.assign(row, await fn());
    } catch (e) {
      row.ok = false;
      row.detail = `failed (${(e as Error).name})`;
    }
    row.ms = performance.now() - t0;
    refresh();
  };
  root.querySelector('#dg-device')?.addEventListener('click', () =>
    run('On-device privacy scan (Firebase AI Logic ONLY_ON_DEVICE)', async () => {
      const d = state.deviceAI();
      if (!d) return { ok: false, detail: `no on-device model (status: ${state.device})` };
      const found = await d.detectPrivate(SAMPLE);
      const names = found.map((f) => f.type).join(', ') || 'nothing';
      return { ok: d.certifiesPrivacy && lastDeviceInference.source === 'on_device', detail: `inferenceSource=${lastDeviceInference.source ?? 'n/a'} · certified=${d.certifiesPrivacy} · detected: ${names}` };
    }),
  );
  root.querySelector('#dg-wiki')?.addEventListener('click', () =>
    run('Evidence retrieval (Wikipedia, free, keyless)', async () => {
      const ps = await retrieveWikipedia('octopuses closed circulatory system blood remains inside vessels');
      return { ok: ps.length > 0, detail: ps.length ? `${ps.length} passages: ${ps.map((p) => p.title).join(' · ')}` : 'no passages' };
    }),
  );
  const ok = root.querySelector('#dg-ok') as HTMLInputElement;
  const btn = root.querySelector('#dg-cloud') as HTMLButtonElement;
  ok?.addEventListener('change', () => (btn.disabled = !ok.checked));
  btn?.addEventListener('click', async () => {
    if (!ok.checked) return;
    const c = state.cloudClient();
    if (!c) {
      results.push({ check: 'Cloud connectivity (Gemini, ONLY_IN_CLOUD)', ok: false, detail: 'cloud not configured (Firebase config missing or AI Logic disabled)' });
      refresh();
      return;
    }
    btn.disabled = true;
    // Two separate results: reaching Gemini is not the same as verifying a fact.
    const conn: Row = { check: 'Cloud connectivity (Firebase AI Logic → Gemini, ONLY_IN_CLOUD)', ok: null, detail: 'running…' };
    const fact: Row = { check: 'Factual verification (known answer: SUPPORTED, with a verified quote)', ok: null, detail: 'waiting for the cloud call…' };
    results.push(conn, fact);
    refresh();
    const t0 = performance.now();
    try {
      const r = await c.verify(buildSanitizedPayload(CLAIM, [], []));
      const t = r.trace;
      if (!t?.modelCalled) {
        conn.ok = false;
        conn.detail = `not reached: Gemini was not called because no evidence was retrieved (${t?.passages ?? 0} passages)`;
      } else {
        conn.ok = t.modelResponded;
        conn.detail = `Gemini responded in ${Math.round(t.modelMs ?? 0)} ms · answer parsed as JSON: ${t.modelVerdict ? 'yes' : 'no'} · model's raw verdict: ${t.modelVerdict ?? 'none'}`;
      }
      conn.ms = t?.modelMs;
      const verified = r.verdict === 'SUPPORTED' && (r.quotes?.length ?? 0) > 0;
      fact.ok = verified;
      fact.detail = `reported verdict=${r.verdict} · evidence=${r.evidenceStrength} · quotes verified word-for-word: ${r.quotes?.length ?? 0} · sources: ${r.citations.map((x) => x.title).join(' · ') || 'none'}${verified ? '' : ` · why: ${r.explanation.slice(0, 220)}`}`;
      fact.ms = performance.now() - t0;
    } catch (e) {
      const code = (e as { code?: unknown }).code;
      conn.ok = false;
      conn.detail = `failed (${(e as Error).name}${typeof code === 'string' ? `: ${code.slice(0, 60)}` : ''}). Common causes: AI Logic not enabled, App Check not registered for this domain, or the free-tier rate limit.`;
      fact.ok = false;
      fact.detail = 'not run: the cloud call failed';
      conn.ms = performance.now() - t0;
    }
    btn.disabled = !ok.checked;
    refresh();
  });
}
