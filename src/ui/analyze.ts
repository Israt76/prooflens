// Analyze page: input → DEVICE → HYBRID ROUTER → CLOUD → Claim Integrity Report.

import { state } from '../state';
import { runPipeline, approveClaimInReport, applyManualToReport, type LocalAnalysis, type StageEvent } from '../core/pipeline';
import type { IntegrityReport, OcrResult, SanitizedPayload } from '../core/types';
import { loadImage, runOcr } from '../ocr/ocr';
import { redactionBoxes, drawRedacted } from '../ocr/redactImage';
import { placeholderForSpan } from '../core/redact';
import { payloadWireJson } from '../core/audit';
import { applyManualRedactions } from '../core/payload';
import { saveLocal } from '../history/local';
import { renderReport, mountSearchSuggestions } from './report';
import { esc, $, $$, toast, fmtMs, phHtml } from './dom';

interface Sample {
  id: string;
  title: string;
  desc: string;
  icon: string;
  cls: 'd' | 'r' | 'c';
  text?: string;
  image?: string;
}

export const DEMOS: Sample[] = [
  {
    id: 'demo-chart', icon: '📊', cls: 'd', title: '1 · Misleading chart — solved on device',
    desc: 'Truncated axis + exaggerated bars. Zero bytes leave the device.', image: '/eval/images/c01.png',
  },
  {
    id: 'demo-private', icon: '🔏', cls: 'r', title: '2 · Private screenshot — redacted on device',
    desc: 'Name, email, phone and address redacted on device. The cloud call needs a certified on-device privacy scan — or your explicit approval of the exact payload.', image: '/eval/images/s08.png',
  },
  {
    id: 'demo-hard', icon: '☁️', cls: 'c', title: '3 · Hard claim — grounded cloud reasoning',
    desc: 'Needs real-world evidence: after the on-device scan, you approve the sanitized payload; Gemini judges it against sources ProofLens retrieves, quotes verified word-for-word.',
    text: 'Octopuses have a closed circulatory system, in which the blood remains inside blood vessels.',
  },
];

const MORE: Sample[] = [
  { id: 'm1', icon: '', cls: 'd', title: 'Arithmetic error (text)', desc: '', text: 'Unemployment claims rose 50% this year, from 40,000 to 50,000.' },
  { id: 'm2', icon: '', cls: 'd', title: 'Internal contradiction', desc: '', text: 'The unemployment rate is 3.8%, the lowest in decades. Economists warn that the unemployment rate is 6.1% and climbing.' },
  { id: 'm3', icon: '', cls: 'r', title: 'Claim about a private person', desc: '', text: 'My neighbor Tom Becker was arrested for fraud last week.' },
  { id: 'm4', icon: '', cls: 'r', title: 'Opinion', desc: '', text: 'Pineapple on pizza is the best topping ever invented.' },
  { id: 'm5', icon: '', cls: 'c', title: 'PII + public claim (text)', desc: '', text: 'From: Jane Doe <jane.doe@examplemail.com>\nTo: Neighborhood list\nThe city will shut off all tap water for 3 days starting Monday to add fluoride. Share this before it\'s deleted!!\n— Jane Doe, 14 Maple Street, Montclair NJ 07042' },
  { id: 'm6', icon: '', cls: 'r', title: 'Cherry-picked chart', desc: '', image: '/eval/images/c06.png' },
  { id: 'm7', icon: '', cls: 'c', title: 'Social post screenshot', desc: '', image: '/eval/images/s01.png' },
  { id: 'm8', icon: '', cls: 'd', title: 'Chat screenshot with arithmetic', desc: '', image: '/eval/images/s12.png' },
];

let mode: 'text' | 'image' = 'text';
let imageBlob: Blob | null = null;
let imageEl: HTMLImageElement | null = null;
let running = false;
let lastLocal: LocalAnalysis | null = null;
let runSeq = 0;
let pasteBound = false;
let reviewables = new Map<string, SanitizedPayload>();
let lastReport: IntegrityReport | null = null;
let unsub: (() => void) | null = null;

type StepState = { label: string; done: boolean; t?: number };
const stages: Record<'device' | 'router' | 'cloud', { status: string; steps: StepState[] }> = {
  device: { status: 'idle', steps: [] },
  router: { status: 'idle', steps: [] },
  cloud: { status: 'idle', steps: [] },
};

function stageHtml(key: 'device' | 'router' | 'cloud'): string {
  const meta = {
    device: ['🔒 DEVICE', 'Private analysis · raw input never leaves'],
    router: ['⚡ HYBRID ROUTER', 'Deciding per claim'],
    cloud: ['☁️ CLOUD', 'Deep verification · sanitized only'],
  }[key];
  const s = stages[key];
  const label = { idle: 'IDLE', active: 'RUNNING', done: 'DONE', skipped: 'SKIPPED' }[s.status] ?? s.status;
  const steps = s.steps.length
    ? s.steps.map((st) => `<li class="${st.done ? 'done' : ''}"><span class="ck">${st.done ? '✓' : '<span class="spin"></span>'}</span><span>${st.label}</span><span class="t">${st.t != null ? fmtMs(st.t) : ''}</span></li>`).join('')
    : `<li><span></span><span class="hint">${key === 'device' ? 'Waiting for input' : key === 'router' ? 'Routes each claim: LOCAL_ONLY · CLOUD_SANITIZED · UNVERIFIABLE' : 'Called only when the router escalates'}</span><span></span></li>`;
  return `<div class="stage ${key} ${s.status}"><div class="head">${meta[0]}<span class="state">${label}</span></div><div class="sub">${meta[1]}</div><ul class="steps">${steps}</ul></div>`;
}

type TrailKey = 'scan' | 'router' | 'payload' | 'cloud' | 'sources' | 'report';
type TrailState = 'idle' | 'active' | 'done' | 'skipped' | 'blocked' | 'waiting';
const TRAIL: { key: TrailKey; label: string; cls: string }[] = [
  { key: 'scan', label: '🔒 Device privacy scan', cls: 'd' },
  { key: 'router', label: '⚡ Hybrid router', cls: 'r' },
  { key: 'payload', label: '📦 Sanitized payload', cls: 'c' },
  { key: 'cloud', label: '☁️ Cloud verification', cls: 'c' },
  { key: 'sources', label: '🔗 Sources', cls: 'c' },
  { key: 'report', label: '📋 Claim Integrity Report', cls: 'r' },
];
const trail: Record<TrailKey, { s: TrailState; note?: string }> = { scan: { s: 'idle' }, router: { s: 'idle' }, payload: { s: 'idle' }, cloud: { s: 'idle' }, sources: { s: 'idle' }, report: { s: 'idle' } };

function setTrail(k: TrailKey, st: TrailState, note?: string): void {
  trail[k] = { s: st, note };
  renderStages();
}

function renderStages(): void {
  const el = document.getElementById('pipeline');
  if (!el) return;
  const arrow = (on: boolean) => `<div class="arrow${on ? ' on' : ''}" aria-hidden="true">→</div>`;
  const devToRouter = stages.router.status !== 'idle';
  const routerToCloud = stages.cloud.status === 'active' || stages.cloud.status === 'done';
  el.innerHTML = `${stageHtml('device')}${arrow(devToRouter)}${stageHtml('router')}${arrow(routerToCloud)}${stageHtml('cloud')}`;
  const tr = document.getElementById('trail');
  if (tr) {
    tr.innerHTML = TRAIL.map((t, i) => `${i ? '<span class="trail-sep" aria-hidden="true">›</span>' : ''}<span class="trail-step ${t.cls} ${trail[t.key].s}" title="${esc(trail[t.key].note ?? '')}">${t.label}${trail[t.key].note ? `<small>${esc(trail[t.key].note!)}</small>` : ''}</span>`).join('');
  }
}

let stepStart = 0;
function startStep(key: 'device' | 'router' | 'cloud', label: string): void {
  const s = stages[key];
  const last = s.steps[s.steps.length - 1];
  const now = performance.now();
  if (last && !last.done) {
    last.done = true;
    last.t = now - stepStart;
  }
  s.status = 'active';
  s.steps.push({ label, done: false });
  stepStart = now;
  renderStages();
}

function finishStage(key: 'device' | 'router' | 'cloud', status = 'done'): void {
  const s = stages[key];
  const last = s.steps[s.steps.length - 1];
  if (last && !last.done) {
    last.done = true;
    last.t = performance.now() - stepStart;
  }
  s.status = status;
  renderStages();
}

function resetStages(): void {
  for (const k of ['device', 'router', 'cloud'] as const) stages[k] = { status: 'idle', steps: [] };
  for (const t of TRAIL) trail[t.key] = { s: 'idle' };
  renderStages();
}

const DEVICE_LABELS: Record<string, string> = {
  pii: 'Deterministic PII detectors (regex + validators)',
  'pii-ai': 'On-device AI privacy scan (ONLY_ON_DEVICE)',
  claims: 'Redact → extract claims',
  analyze: 'Arithmetic · contradictions · chart · language',
  'assess-ai': 'On-device AI checkability & framing',
};

function onStage(e: StageEvent): void {
  if (e.stage === 'device') {
    startStep('device', DEVICE_LABELS[e.step] ?? e.step);
    if (trail.scan.s === 'idle') setTrail('scan', 'active');
  }
  if (e.stage === 'router') {
    const scan = (lastLocal as LocalAnalysis | null)?.privacyScan;
    const gateHeld = e.decisions.some((d) => d.reason.startsWith('Cloud verification blocked'));
    if (scan === 'certified') setTrail('scan', 'done', 'ONLY_ON_DEVICE ✓');
    else if (gateHeld) setTrail('scan', 'blocked', scan === 'failed' ? 'failed → fail-closed' : scan === 'uncertified-device' ? 'uncertified → fail-closed' : 'unavailable → fail-closed');
    else setTrail('scan', 'skipped', 'model unavailable · not needed');
    setTrail('router', 'done', `${e.decisions.length} claim${e.decisions.length === 1 ? '' : 's'} routed`);
    const wants = e.decisions.some((d) => d.route === 'CLOUD_SANITIZED');
    if (wants || gateHeld) {
      setTrail('payload', wants ? 'waiting' : 'blocked', wants ? 'awaiting your approval' : 'held · fail-closed');
      setTrail('cloud', 'idle', 'only after approval');
      setTrail('sources', 'idle');
    } else {
      setTrail('payload', 'skipped', '0 bytes');
      setTrail('cloud', 'skipped', 'not needed');
      setTrail('sources', 'skipped');
    }
    finishStage('device');
    stages.router.status = 'active';
    stages.router.steps = e.decisions.map((d, i) => ({ label: `#${i + 1} → <b>${d.route.replace('_', ' ')}</b>`, done: true }));
    if (!e.decisions.length) stages.router.steps = [{ label: 'No checkable claims', done: true }];
    finishStage('router');
    if (!e.decisions.some((d) => d.route === 'CLOUD_SANITIZED')) {
      stages.cloud.steps = [{ label: 'Nothing escalated — <b>0 bytes sent</b>', done: true }];
      finishStage('cloud', 'skipped');
    } else {
      stages.cloud.steps = [{ label: 'Waiting for your approval — <b>0 bytes sent so far</b>', done: true }];
      stages.cloud.status = 'idle';
      renderStages();
    }
  }
  if (e.stage === 'cloud') {
    setTrail('payload', 'done', 'guard-checked');
    setTrail('cloud', 'active');
    startStep('cloud', `Evidence retrieval + Gemini check of ${esc(e.claimId ?? '')}`);
  }
  if (e.stage === 'done') {
    if (stages.cloud.status === 'active') {
      finishStage('cloud');
      setTrail('cloud', 'done');
    }
    setTrail('report', 'done');
  }
}

function rawHighlightHtml(local: LocalAnalysis): string {
  const t = local.rawText;
  let out = '';
  let cur = 0;
  for (const s of local.redaction.spans) {
    out += esc(t.slice(cur, s.start));
    const ph = placeholderForSpan(local.redaction, t, s);
    out += `<span class="priv" title="${esc(s.type)} → ${esc(ph)} (${esc(s.source)})">${esc(t.slice(s.start, s.end))}</span>`;
    cur = s.end;
  }
  out += esc(t.slice(cur));
  return out;
}

function renderBoundary(local: LocalAnalysis, payloads: SanitizedPayload[]): void {
  const el = document.getElementById('boundary');
  if (!el) return;
  const n = local.redaction.map.size;
  const left = `
    <div class="side local">
      <div class="cap">🔒 ORIGINAL — DEVICE ONLY <span style="margin-left:auto;font-weight:600">${n} private item${n === 1 ? '' : 's'} found</span></div>
      <div class="body">
        ${imageEl ? '<div id="redacted-img" style="margin-bottom:10px"></div>' : ''}
        <pre style="color:var(--text)">${rawHighlightHtml(local)}</pre>
      </div>
    </div>`;
  const bytes = payloads.reduce((a, p) => a + new TextEncoder().encode(payloadWireJson(p)).length, 0);
  const right = `
    <div class="side sent">
      <div class="cap">☁️ EXACTLY WHAT LEAVES YOUR DEVICE <span style="margin-left:auto;font-weight:600">${payloads.length} payload${payloads.length === 1 ? '' : 's'} · ${bytes} bytes</span></div>
      <div class="body">
        ${payloads.length
          ? payloads.map((p) => `<pre aria-label="Exact JSON sent to the cloud">${phHtml(payloadWireJson(p))}</pre>`).join('<hr style="border:0;border-top:1px solid var(--line);margin:10px 0">')
          : `<div class="zero"><b>0 bytes</b><span>Nothing was sent to the cloud.</span><span class="hint">${local.claims.length ? 'Every claim was resolved or stopped on this device.' : ''}</span></div>`}
        <p class="hint" style="margin:10px 0 0">${imageEl ? 'Images never leave the device — only redacted claim text can. ' : ''}Placeholders like <span class="ph">[PERSON_1]</span> are restored only on this screen.</p>
      </div>
    </div>`;
  el.innerHTML = left + right;
  if (imageEl) {
    const placeholderOf = (s: { start: number; end: number }) => placeholderForSpan(local.redaction, local.rawText, s);
    const boxes = redactionBoxes(lastOcr!, local.redaction.spans, local.ocrOffset, placeholderOf);
    const c = drawRedacted(imageEl, boxes);
    c.style.width = '100%';
    document.getElementById('redacted-img')?.appendChild(c);
  }
}

let lastOcr: OcrResult | null = null;

async function analyze(): Promise<void> {
  if (running) return;
  const text = ($('#input-text') as HTMLTextAreaElement).value.trim();
  if (mode === 'text' && !text) return toast('Paste some text or pick a demo case first.');
  if (mode === 'image' && !imageEl) return toast('Drop a screenshot or chart first.');
  running = true;
  const btn = $('#analyze-btn') as HTMLButtonElement;
  btn.disabled = true;
  btn.innerHTML = '<span class="spin"></span> Analyzing on device…';
  resetStages();
  $('#report').innerHTML = '';
  $('#boundary').innerHTML = '<div class="notice pulse" style="grid-column:1/-1">Analyzing privately on this device…</div>';
  lastOcr = null;
  lastLocal = null;
  reviewables = new Map();
  runSeq++;
  document.querySelector('.modal-back')?.remove();
  try {
    let ocr: OcrResult | undefined;
    if (mode === 'image' && imageEl) {
      startStep('device', 'Local OCR (Tesseract.js, self-hosted)');
      ocr = await runOcr(imageEl);
      lastOcr = ocr;
    }
    const report = await runPipeline(
      { text: mode === 'text' ? text : undefined, ocr },
      {
        online: state.online,
        config: state.config?.router,
        device: state.deviceAI(),
        cloud: state.online ? state.cloudClient() : null,
        onStage,
        onLocal: (l) => (lastLocal = l),
        onPayload: (p) => state.logPayload(p),
        onReviewable: (items) => (reviewables = new Map(items.map((i) => [i.claimId, i.payload]))),
        audit: (e) => state.logAudit(e),
      },
    );
    lastReport = report;
    renderReportPanel(report);
    saveToDevice(report);
    document.getElementById('report')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) {
    console.error('[ProofLens] analysis failed:', (e as Error).name);
    $('#report').innerHTML = `<div class="notice warn">Analysis failed (${esc((e as Error).name)}). Nothing was sent.</div>`;
  } finally {
    running = false;
    btn.disabled = false;
    btn.textContent = 'Analyze';
    document.body.dataset.runs = String(Number(document.body.dataset.runs ?? 0) + 1);
  }
}

function renderReportPanel(report: IntegrityReport): void {
  const local = lastLocal as LocalAnalysis | null;
  if (local) renderBoundary(local, report.cloudPayloads);
  const pending = report.claims.filter((c) => c.reviewable);
  const awaiting = pending.filter((c) => c.holdReason === 'awaiting-approval');
  const banner = pending.length
    ? `<div class="notice ${awaiting.length ? '' : 'warn'}" style="margin-bottom:14px;display:flex;gap:12px;align-items:center;flex-wrap:wrap">
        <span>${awaiting.length
          ? `☁️ <b>${awaiting.length} claim${awaiting.length > 1 ? 's need' : ' needs'} cloud evidence.</b> Nothing has been sent. Review the exact sanitized payload and approve it to check it against sources ProofLens retrieves (Wikipedia) with Gemini.`
          : `🛑 <b>Cloud verification blocked</b> — the on-device privacy scan was unavailable, so ProofLens failed closed. You can still review the payload manually.`}</span>
        <button class="btn sm ${awaiting.length ? 'primary' : ''}" type="button" data-review="${esc(pending[0].claimId)}">🔍 Review payload…</button></div>`
    : '';
  $('#report').innerHTML = `<div class="panel"><h2><span class="n">03</span>Claim Integrity Report</h2>${banner}${renderReport(report, local?.redaction.map ?? null)}<div id="save-status" class="hint" style="margin-top:12px"></div></div>`;
  mountSearchSuggestions($('#report'), report);
  bindReviewButtons();
  if (local?.deviceErrors.length) {
    $('#save-status').insertAdjacentHTML('beforebegin', `<div class="notice warn" style="margin-top:12px">${esc(local.deviceErrors.join(' · '))} — deterministic detectors were used and cloud verification fails closed.</div>`);
  }
}

function bindReviewButtons(): void {
  $$('[data-review]').forEach((b) => b.addEventListener('click', () => openReview(b.dataset.review!)));
}

/** Review dialog: inspect the exact payload, optionally redact more, then approve the final bytes. */
function openReview(claimId: string): void {
  const held = reviewables.get(claimId);
  const report = lastReport;
  if (!held || !report || document.querySelector('.modal-back')) return;
  const seq = runSeq;
  const cloud = state.online ? state.cloudClient() : null;
  const claim = report.claims.find((c) => c.claimId === claimId);
  const certified = claim?.holdReason === 'awaiting-approval';
  const secrets = lastLocal ? [...lastLocal.redaction.map.values()] : [];
  let cur = held;
  const manual = new Map<string, string>();
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="rv-title">
      <h3 id="rv-title">Review sanitized payload</h3>
      <div class="notice warn">${certified
        ? 'The on-device privacy scan covered the whole input and replaced private items with placeholders. Automated detection can still miss things — <b>read the payload and redact anything private that remains</b>.'
        : 'The on-device privacy scan did <b>not</b> complete for this input, so only deterministic detectors redacted it. They catch structured identifiers reliably but <b>can miss people\'s names</b>. Read carefully and redact anything private.'}</div>
      <p class="hint" style="margin:12px 0 6px">This is exactly what would be sent to Gemini (no image, no original text):</p>
      <pre id="rv-wire" tabindex="0" aria-label="Exact payload"></pre>
      <p class="hint" style="margin:6px 0">The <code>evidenceQuery</code> is also sent to Wikipedia's public search to fetch sources. Free-tier Gemini requests may be used by Google to improve its products.</p>
      <div class="row" style="margin:10px 0">
        <label for="rv-term" class="hint">Redact more:</label>
        <input id="rv-term" type="text" placeholder="type or select text in the payload" style="flex:1;min-width:180px;background:var(--bg-2);border:1px solid var(--line);border-radius:9px;color:var(--text);padding:7px 10px;font:inherit">
        <button class="btn sm" type="button" id="rv-redact">Redact</button>
      </div>
      <div id="rv-manual" class="hint" aria-live="polite"></div>
      <label class="toggle" style="margin:10px 0 14px"><input type="checkbox" id="rv-ok"> I checked this exact payload and it contains no private information.</label>
      <div class="row" style="justify-content:flex-end">
        <button class="btn ghost" id="rv-cancel" type="button">Keep it on my device</button>
        <button class="btn primary" id="rv-send" type="button" disabled>${cloud ? 'Approve &amp; send to cloud' : state.online ? 'Cloud not configured' : 'Offline'}</button>
      </div>
    </div>`;
  document.body.appendChild(back);
  const wireEl = back.querySelector('#rv-wire') as HTMLElement;
  const ok = back.querySelector('#rv-ok') as HTMLInputElement;
  const send = back.querySelector('#rv-send') as HTMLButtonElement;
  const termEl = back.querySelector('#rv-term') as HTMLInputElement;
  const render = () => {
    wireEl.innerHTML = phHtml(payloadWireJson(cur));
    (back.querySelector('#rv-manual') as HTMLElement).textContent = manual.size ? `You redacted ${manual.size} item${manual.size > 1 ? 's' : ''} manually; they stay on this device.` : '';
    ok.checked = false; // any change requires approving the new exact content
    send.disabled = true;
  };
  render();
  const redact = () => {
    const sel = window.getSelection()?.toString().trim() ?? '';
    const term = termEl.value.trim() || (wireEl.contains(window.getSelection()?.anchorNode ?? null) ? sel : '');
    if (!term) return toast('Type the text to redact, or select it in the payload.');
    if (/^\[[A-Z_]+_\d+\]$/.test(term)) return toast('That is already a placeholder.');
    if (!payloadWireJson(cur).toLowerCase().includes(term.toLowerCase())) return toast('That text is not in the payload.');
    try {
      const r = applyManualRedactions(cur, [term], secrets);
      cur = r.payload;
      for (const [ph, v] of r.map) {
        manual.set(ph, v);
        lastLocal?.redaction.map.set(ph, v); // for on-screen restore only
      }
      termEl.value = '';
      render();
    } catch (e) {
      toast(`Redaction refused by the privacy guard (${(e as Error).name}).`);
    }
  };
  back.querySelector('#rv-redact')!.addEventListener('click', redact);
  termEl.addEventListener('keydown', (e) => e.key === 'Enter' && redact());
  const close = () => {
    back.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !send.dataset.busy && close();
  document.addEventListener('keydown', onKey);
  setTimeout(() => termEl.focus(), 0);
  back.addEventListener('click', (e) => e.target === back && !send.dataset.busy && close());
  back.querySelector('#rv-cancel')!.addEventListener('click', () => !send.dataset.busy && close());
  ok.addEventListener('change', () => (send.disabled = !ok.checked || !cloud));
  send.addEventListener('click', async () => {
    if (!ok.checked || !cloud || send.dataset.busy) return;
    const approvedWire = payloadWireJson(cur); // the final exact content the user approved
    send.dataset.busy = '1';
    send.disabled = true;
    send.innerHTML = '<span class="spin"></span> Sending…';
    setTrail('payload', 'done', manual.size ? 'you redacted + approved' : 'you approved');
    setTrail('cloud', 'active');
    startStep('cloud', `Evidence retrieval + Gemini check of ${esc(claimId)}`);
    try {
      const next0 = await approveClaimInReport(report, claimId, cur, cloud, {
        approvedWire,
        onPayload: (p) => state.logPayload(p),
        audit: (e) => state.logAudit(e),
        inputId: lastLocal?.inputId,
      });
      const next = applyManualToReport(next0, manual);
      if (seq !== runSeq) {
        close();
        return toast('A new analysis started; this result was not shown.');
      }
      finishStage('cloud');
      lastReport = next;
      reviewables.delete(claimId);
      const updated = next.claims.find((c) => c.claimId === claimId)!;
      setTrail('cloud', 'done');
      setTrail('sources', updated.citations.length ? 'done' : 'skipped', updated.citations.length ? `${updated.citations.length} verified` : 'none → UNVERIFIED');
      setTrail('report', 'done', 'recalculated');
      renderReportPanel(next);
      close();
      toast('Sent after your approval — report recalculated');
      saveToDevice(next);
    } catch (e) {
      delete send.dataset.busy;
      if (seq === runSeq) {
        finishStage('cloud');
        setTrail('cloud', 'blocked', 'call failed');
      }
      toast(`Cloud check failed (${(e as Error).name}). Nothing else was sent.`);
      send.disabled = false;
      send.textContent = 'Approve & send to cloud';
    }
  });
}

/** Local-first history: the sanitized report is kept on this device only. */
function saveToDevice(report: IntegrityReport): void {
  const el = document.getElementById('save-status');
  try {
    saveLocal(report, lastLocal ? [...lastLocal.redaction.map.values()] : []);
    if (el) el.innerHTML = '✓ Saved on this device (sanitized). Nothing is uploaded unless you choose <b>Sync</b> in History and approve the exact data.';
  } catch (e) {
    if (el) el.textContent = `Not saved: ${(e as Error).name}`;
  }
}

async function loadSample(s: Sample): Promise<void> {
  if (s.text) {
    setMode('text');
    ($('#input-text') as HTMLTextAreaElement).value = s.text;
  } else if (s.image) {
    const res = await fetch(s.image);
    await setImage(await res.blob());
  }
  await analyze();
}

async function setImage(blob: Blob): Promise<void> {
  imageBlob = blob;
  imageEl = await loadImage(blob);
  setMode('image');
  const drop = $('#drop');
  drop.innerHTML = '';
  const img = document.createElement('img');
  img.src = imageEl.src;
  img.alt = 'Selected image (stays on this device)';
  drop.appendChild(img);
}

function setMode(m: 'text' | 'image'): void {
  mode = m;
  $$('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.mode === m));
  $('#input-text').style.display = m === 'text' ? '' : 'none';
  $('#drop').style.display = m === 'image' ? '' : 'none';
}

export function renderAnalyze(root: HTMLElement): void {
  root.innerHTML = `
  <section class="hero">
    <div>
      <h1>Verify what you see online —<br><span class="g1">privately on device</span>, <span class="g2">deeply in the cloud</span> only when needed.</h1>
      <p>ProofLens analyzes screenshots, charts and posts on your device first, strips private information, and sends a sanitized claim to Gemini only when real-world evidence is required — and only after you approve the exact payload. Verdicts need sources quoted word-for-word.</p>
    </div>
    <div class="legend"><span class="pill device">🔒 DEVICE — Private</span><span class="pill router">⚡ HYBRID ROUTER — Deciding</span><span class="pill cloud">☁️ CLOUD — Deep verification</span></div>
  </section>
  <div class="grid-2">
    <div class="stack">
      <div class="panel">
        <h2><span class="n">01</span>Input</h2>
        <div class="tabs"><button data-mode="text" class="active">Text</button><button data-mode="image">Screenshot / chart</button></div>
        <textarea id="input-text" aria-label="Text to verify" placeholder="Paste a post, message, article excerpt or claim…"></textarea>
        <label id="drop" class="drop" style="display:none">
          <div><div class="big">🖼️</div><b>Drop an image</b> or click to choose<div class="hint">PNG/JPEG · processed locally, never uploaded</div></div>
          <input id="file" type="file" accept="image/png,image/jpeg,image/webp" hidden>
        </label>
        <div class="row" style="margin-top:12px">
          <button id="analyze-btn" class="btn primary" style="flex:1">Analyze</button>
        </div>
        <div class="row" style="margin-top:10px;justify-content:space-between">
          <label class="toggle"><input type="checkbox" id="offline-toggle" ${state.simulateOffline ? 'checked' : ''}> Simulate offline</label>
          <span class="hint" id="net-hint"></span>
        </div>
      </div>
      <div class="panel">
        <h2>Demo cases</h2>
        <div class="demos">
          ${DEMOS.map((d) => `<button class="demo" data-demo="${d.id}"><span class="ic ${d.cls}">${d.icon}</span><span><b>${esc(d.title)}</b><span>${esc(d.desc)}</span></span></button>`).join('')}
        </div>
        <div class="row" style="margin-top:10px">
          <select id="more" aria-label="More sample inputs"><option value="">More samples…</option>${MORE.map((m) => `<option value="${m.id}">${esc(m.title)}</option>`).join('')}</select>
        </div>
      </div>
    </div>
    <div class="stack">
      <div class="panel">
        <h2><span class="n">02</span>Hybrid pipeline</h2>
        <div class="pipeline" id="pipeline"></div>
        <div class="trail" id="trail" aria-live="polite" aria-label="Processing path"></div>
      </div>
      <div class="panel">
        <h2>Privacy boundary</h2>
        <div class="boundary" id="boundary"><div class="notice" style="grid-column:1/-1">Run an analysis to see the original (device-only) next to the exact payload that leaves the device.</div></div>
      </div>
      <div id="report"></div>
    </div>
  </div>`;
  renderStages();
  $$('.tabs button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode as 'text' | 'image')));
  $('#analyze-btn').addEventListener('click', () => void analyze());
  ($('#input-text') as HTMLTextAreaElement).addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') void analyze();
  });
  $$('[data-demo]').forEach((b) => b.addEventListener('click', () => void loadSample(DEMOS.find((d) => d.id === b.dataset.demo)!)));
  $('#more').addEventListener('change', (e) => {
    const v = (e.target as HTMLSelectElement).value;
    const s = MORE.find((m) => m.id === v);
    if (s) void loadSample(s);
    (e.target as HTMLSelectElement).value = '';
  });
  const drop = $('#drop');
  const file = $('#file') as HTMLInputElement;
  file.addEventListener('change', () => file.files?.[0] && void setImage(file.files[0]));
  drop.addEventListener('dragover', (e) => {
    e.preventDefault();
    drop.classList.add('over');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    const f = e.dataTransfer?.files?.[0];
    if (f && f.type.startsWith('image/')) void setImage(f);
  });
  if (!pasteBound) window.addEventListener('paste', (e) => {
    const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
    const f = item?.getAsFile();
    if (f && document.getElementById('drop')) void setImage(f);
  });
  pasteBound = true;
  ($('#offline-toggle') as HTMLInputElement).addEventListener('change', (e) => {
    state.simulateOffline = (e.target as HTMLInputElement).checked;
    state.emit();
  });
  const upd = () => {
    const h = document.getElementById('net-hint');
    if (h) h.textContent = state.online ? (state.cloudClient() ? 'Cloud available' : 'Cloud not configured') : 'Offline: device-only mode';
  };
  upd();
  unsub?.();
  unsub = state.on(upd);
  if (imageBlob && imageEl) void setImage(imageBlob);
}
