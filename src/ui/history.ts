// History page — local-first. Reports live on this device; a report is uploaded
// to Firestore only after the user reviews the exact JSON and approves the sync.

import { state } from '../state';
import { listLocal, deleteLocal, markSynced, syncPreview, type LocalEntry } from '../history/local';
import { syncApprovedReport, listReports, deleteReport } from '../firebase/store';
import { signInGuest, signInGoogle } from '../firebase/auth';
import { renderReport, mountSearchSuggestions } from './report';
import { esc, phHtml, toast, VERDICT_LABEL } from './dom';
import type { IntegrityReport } from '../core/types';

function openSync(entry: LocalEntry, onDone: () => void): void {
  const json = syncPreview(entry);
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="sy-title">
    <h3 id="sy-title">Sync this report to Firebase?</h3>
    <div class="notice warn">This uploads the sanitized report below to your private Firestore history. Placeholders such as <span class="ph">[PERSON_1]</span> are uploaded as-is; the original values stay on this device. Check that nothing private remains.</div>
    <p class="hint" style="margin:12px 0 6px">Exact data to upload:</p>
    <pre>${phHtml(json)}</pre>
    <label class="toggle" style="margin:6px 0 14px"><input type="checkbox" id="sy-ok"> I reviewed this data and approve uploading it.</label>
    <div class="row" style="justify-content:flex-end"><button class="btn ghost" type="button" id="sy-cancel">Keep local only</button><button class="btn primary" type="button" id="sy-go" disabled>Approve &amp; sync</button></div>
  </div>`;
  document.body.appendChild(back);
  const close = () => {
    back.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);
  back.addEventListener('click', (e) => e.target === back && close());
  back.querySelector('#sy-cancel')!.addEventListener('click', close);
  const ok = back.querySelector('#sy-ok') as HTMLInputElement;
  const go = back.querySelector('#sy-go') as HTMLButtonElement;
  setTimeout(() => ok.focus(), 0);
  ok.addEventListener('change', () => (go.disabled = !ok.checked));
  go.addEventListener('click', async () => {
    if (!ok.checked || !state.user) return;
    go.disabled = true;
    try {
      await syncApprovedReport(state.user.uid, entry.report, json);
      markSynced(entry.report.id);
      toast('Synced after your approval');
      close();
      onDone();
    } catch (e) {
      toast(`Sync failed (${(e as Error).name})`);
      go.disabled = false;
    }
  });
}

export async function renderHistory(root: HTMLElement): Promise<void> {
  root.innerHTML = `<section class="hero" style="grid-template-columns:1fr"><div><h1>History</h1><p>Reports are saved <b>on this device</b> in sanitized form. Nothing is uploaded unless you choose <b>Sync</b> and approve the exact data.</p></div></section><div id="hist"></div><div id="hist-detail" style="margin-top:16px"></div>`;
  const el = root.querySelector('#hist') as HTMLElement;
  const detail = root.querySelector('#hist-detail') as HTMLElement;
  const entries = listLocal();
  const show = (r: IntegrityReport) => {
    detail.innerHTML = `<div class="panel">${renderReport(r, null)}</div>`;
    mountSearchSuggestions(detail, r);
    detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const canSync = state.firebase && !!state.user && state.online;
  el.innerHTML = `<div class="panel"><h2>On this device (${entries.length})</h2>
    ${entries.length ? `<table><thead><tr><th>When</th><th>First claim (as stored)</th><th>Verdict</th><th>Cloud copy</th><th></th></tr></thead><tbody>
    ${entries.map((e, i) => {
      const r = e.report as unknown as IntegrityReport;
      return `<tr><td class="mono">${new Date(r.createdAt).toLocaleString()}</td><td>${phHtml(r.claims?.[0]?.redacted ?? '—')}</td><td><span class="vchip v-${esc(r.overall)}">${esc(VERDICT_LABEL[r.overall] ?? r.overall)}</span></td><td>${e.syncedAt ? `synced ${new Date(e.syncedAt).toLocaleDateString()}` : 'local only'}</td>
      <td style="white-space:nowrap"><button class="btn sm" type="button" data-open="${i}">Open</button> ${canSync && !e.syncedAt ? `<button class="btn sm" type="button" data-sync="${i}">Sync…</button> ` : ''}<button class="btn sm ghost" type="button" data-del="${i}">Delete</button></td></tr>`;
    }).join('')}</tbody></table>` : '<div class="empty"><div class="big">✨</div>No reports yet. Run an analysis — it is saved here automatically, on this device only.</div>'}
    ${!state.firebase ? '<p class="hint">Cloud sync is unavailable: Firebase is not configured.</p>' : !state.user ? '<div class="row" style="margin-top:12px"><span class="hint">Sign in to enable optional, approval-based cloud sync:</span><button class="btn sm" type="button" id="g">Google</button><button class="btn sm" type="button" id="a">Guest</button></div>' : ''}
  </div><div id="cloud-list"></div>`;
  el.querySelector('#g')?.addEventListener('click', () => signInGoogle().catch((e) => toast(e.name)));
  el.querySelector('#a')?.addEventListener('click', () => signInGuest().catch((e) => toast(e.name)));
  el.querySelectorAll<HTMLElement>('[data-open]').forEach((b) => b.addEventListener('click', () => show(entries[Number(b.dataset.open)].report as unknown as IntegrityReport)));
  el.querySelectorAll<HTMLElement>('[data-del]').forEach((b) =>
    b.addEventListener('click', () => {
      deleteLocal(entries[Number(b.dataset.del)].report.id);
      void renderHistory(root);
    }),
  );
  el.querySelectorAll<HTMLElement>('[data-sync]').forEach((b) => b.addEventListener('click', () => openSync(entries[Number(b.dataset.sync)], () => void renderHistory(root))));

  if (canSync && state.user) {
    const cl = el.querySelector('#cloud-list') as HTMLElement;
    try {
      const cloud = await listReports(state.user.uid);
      cl.innerHTML = `<div class="panel" style="margin-top:16px"><h2>Synced to Firebase (${cloud.length})</h2>${cloud.length ? `<table><tbody>${cloud.map((r, i) => `<tr><td class="mono">${new Date(r.createdAt).toLocaleString()}</td><td>${phHtml(r.claims[0]?.redacted ?? '—')}</td><td style="white-space:nowrap"><button class="btn sm" type="button" data-copen="${i}">Open</button> <button class="btn sm ghost" type="button" data-cdel="${i}">Delete from cloud</button></td></tr>`).join('')}</tbody></table>` : '<p class="hint">Nothing synced.</p>'}</div>`;
      cl.querySelectorAll<HTMLElement>('[data-copen]').forEach((b) => b.addEventListener('click', () => show(cloud[Number(b.dataset.copen)])));
      cl.querySelectorAll<HTMLElement>('[data-cdel]').forEach((b) =>
        b.addEventListener('click', async () => {
          await deleteReport(state.user!.uid, cloud[Number(b.dataset.cdel)].id);
          toast('Deleted from cloud');
          void renderHistory(root);
        }),
      );
    } catch (e) {
      cl.innerHTML = `<div class="notice warn" style="margin-top:16px">Could not load cloud copies (${esc((e as Error).name)}).</div>`;
    }
  }
}
