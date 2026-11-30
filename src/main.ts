import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/800.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import './styles/main.css';

import { state } from './state';
import { prepareDeviceModel, createDirectDeviceAI } from './device/onDevice';
import { signInGoogle, signInGuest, signOut } from './firebase/auth';
import { renderAnalyze } from './ui/analyze';
import { renderHistory } from './ui/history';
import { renderEvaluation } from './ui/evaluation';
import { renderAbout } from './ui/about';
import { esc, toast } from './ui/dom';

const app = document.getElementById('app')!;

const LOGO = `<svg width="28" height="28" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#111a2e"/><circle cx="28" cy="28" r="15" fill="none" stroke="#7cf0c5" stroke-width="5"/><path d="M39 39l12 12" stroke="#7aa7ff" stroke-width="6" stroke-linecap="round"/><path d="M21 28l5 5 9-10" fill="none" stroke="#ffb547" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

app.innerHTML = `
  <header class="topbar">
    <a class="brand" href="#/">${LOGO} ProofLens <small>hybrid AI</small></a>
    <nav class="nav">
      <a href="#/" data-route="">Analyze</a>
      <a href="#/history" data-route="history">History</a>
      <a href="#/evaluation" data-route="evaluation">Evaluation</a>
      <a href="#/how" data-route="how">How it works</a>
    </nav>
    <div class="spacer"></div>
    <div class="chips" id="chips"></div>
  </header>
  <main id="view"></main>
  <footer>ProofLens · built for #BuildHybridAI 2026 with Firebase AI Logic · MIT licensed · all demo personal data is fictional</footer>`;

function chips(): string {
  const dev = state.device;
  const devChip =
    dev === 'available'
      ? state.firebase
        ? `<span class="chip ok" title="Chrome built-in model via Firebase AI Logic (ONLY_ON_DEVICE) — certifies the privacy scan"><span class="dot"></span>On-device AI ready</span>`
        : `<span class="chip warn" title="Chrome model reachable without Firebase: used for detection, but it does not certify the privacy scan, so cloud escalation stays fail-closed"><span class="dot"></span>On-device AI (uncertified)</span>`
      : dev === 'downloadable' || dev === 'downloading'
        ? `<button class="chip warn" id="dl-model" title="Download Chrome's on-device model (one time)"><span class="dot"></span>${state.deviceDownload != null ? `Downloading ${Math.round(state.deviceDownload * 100)}%` : 'Enable on-device AI'}</button>`
        : `<span class="chip" title="Chrome's built-in model is not available in this browser; deterministic on-device detectors are used"><span class="dot"></span>Device: deterministic</span>`;
  const cloud = !state.firebase
    ? `<span class="chip" title="Add Firebase config to enable cloud verification"><span class="dot"></span>Cloud: not configured</span>`
    : state.config && !state.config.router.cloudEnabled
      ? `<span class="chip warn" title="Disabled by Remote Config"><span class="dot"></span>Cloud: disabled</span>`
      : `<span class="chip cloud" title="${esc(state.config?.cloudModel ?? '')} (free tier) + Wikipedia evidence, verified quotes"><span class="dot"></span>Cloud: ${esc(state.config?.cloudModel ?? 'Gemini')}</span>`;
  const net = state.online
    ? `<span class="chip ok"><span class="dot"></span>Online</span>`
    : `<span class="chip bad"><span class="dot"></span>Offline${state.simulateOffline ? ' (simulated)' : ''}</span>`;
  const auth = !state.firebase
    ? ''
    : state.user
      ? `<button class="chip" id="signout" title="Sign out">${esc(state.user.isAnonymous ? 'Guest' : state.user.displayName ?? state.user.email ?? 'Signed in')} · sign out</button>`
      : `<button class="chip" id="signin">Sign in</button>`;
  return devChip + cloud + net + auth;
}

function renderChips(): void {
  const el = document.getElementById('chips')!;
  el.innerHTML = chips();
  el.querySelector('#dl-model')?.addEventListener('click', async () => {
    try {
      state.deviceDownload = 0;
      state.emit();
      if (state.firebase) {
        await prepareDeviceModel((p) => {
          state.deviceDownload = p;
          renderChips();
        });
      } else {
        // dev fallback: creating a session from a click triggers the download
        await createDirectDeviceAI()?.detectPrivate('hello');
      }
      state.deviceDownload = null;
      await state.refreshDevice();
      toast('On-device model ready');
    } catch (e) {
      state.deviceDownload = null;
      state.emit();
      toast(`Could not enable on-device AI: ${(e as Error).message}`);
    }
  });
  el.querySelector('#signin')?.addEventListener('click', () => {
    signInGoogle().catch(() => signInGuest().catch((e) => toast(e.message)));
  });
  el.querySelector('#signout')?.addEventListener('click', () => void signOut());
}

let currentRoute = '__';
function route(): void {
  const r = location.hash.replace(/^#\/?/, '').split('?')[0];
  document.querySelectorAll<HTMLElement>('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.route === r));
  if (r === currentRoute) return;
  currentRoute = r;
  const view = document.getElementById('view')!;
  window.scrollTo(0, 0);
  if (r === 'history') void renderHistory(view);
  else if (r === 'evaluation') void renderEvaluation(view);
  else if (r === 'how') renderAbout(view);
  else renderAnalyze(view);
}

state.on(renderChips);
state.on(() => {
  if (currentRoute === 'history') {
    currentRoute = '__';
    route();
  }
});
window.addEventListener('hashchange', route);
renderChips();
route();
void state.init();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('/sw.js').catch(() => undefined);
}
