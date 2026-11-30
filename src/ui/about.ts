import { state } from '../state';
import { esc } from './dom';
import { diagnosticsHtml, bindDiagnostics } from './diagnostics';

export function renderAbout(root: HTMLElement): void {
  const cfg = state.config;
  root.innerHTML = `
  <section class="hero" style="grid-template-columns:1fr"><div><h1>How ProofLens works</h1><p>A hybrid system where the <b>device</b> owns raw data and the <b>cloud</b> only ever sees what the device decides is safe and necessary.</p></div></section>
  <div class="panel">
    <h2>Architecture</h2>
    <div class="arch">
      <div class="node">Raw input<small>text · screenshot · chart</small></div><span class="to">→</span>
      <div class="node d">🔒 Local privacy zone<small>OCR · detectors · on-device AI</small></div><span class="to">→</span>
      <div class="node r">⚡ Hybrid router<small>privacy · knowledge · confidence · complexity · network</small></div><span class="to">→</span>
      <div class="node c">☁️ Evidence-checked cloud<small>approved sanitized claim · Wikipedia sources · Gemini · verified quotes</small></div>
    </div>
    <p class="hint" style="text-align:center">Outcomes per claim: <span class="route LOCAL_ONLY">LOCAL_ONLY</span> · <span class="route CLOUD_SANITIZED">CLOUD_SANITIZED</span> · <span class="route UNVERIFIABLE">UNVERIFIABLE</span></p>
  </div>
  <div class="panel" style="margin-top:16px">
    <h2>Privacy guarantees (enforced in code, tested)</h2>
    <div class="guarantees">
      <div class="guarantee"><b>Nothing leaves without your approval</b><p>No scan can promise it found every private detail, so ProofLens never sends anything automatically. Each cloud payload is shown byte-for-byte; it is sent only after you tick a confirmation and approve it, and the approved bytes must match the bytes sent.</p></div>
      <div class="guarantee"><b>Fail-closed routing</b><p>Cloud verification is <i>offered</i> only when the Firebase <code>ONLY_ON_DEVICE</code> privacy scan covered the entire input (scanned in chunks). If any part could not be scanned, claims needing evidence stop at UNVERIFIABLE.</p></div>
      <div class="guarantee"><b>Raw input only touches ONLY_ON_DEVICE models</b><p>Firebase AI Logic hybrid inference is configured with <code>InferenceMode.ONLY_ON_DEVICE</code> for every prompt containing raw input; it throws instead of falling back to the cloud, and ProofLens also rejects any response whose <code>inferenceSource</code> is not on-device.</p></div>
      <div class="guarantee"><b>Deterministic redaction always runs</b><p>Regex + validators (Luhn, SSN, IBAN), context-anchored name rules and local OCR redact structured identifiers on every input — but they never unlock automatic escalation, because rules miss names.</p></div>
      <div class="guarantee"><b>Fail-closed privacy guard</b><p>The only way to create a cloud payload is <code>buildSanitizedPayload()</code>. It throws if any redacted value, the digits of a private number, or anything the detectors recognise is present. The cloud client re-checks at the network boundary.</p></div>
      <div class="guarantee"><b>Images never leave the device</b><p>Screenshots are OCR'd locally (self-hosted Tesseract.js, no CDN). Only redacted claim text can be escalated.</p></div>
      <div class="guarantee"><b>Private subjects stay private</b><p>Claims that are about a private person are never escalated — verifying them would mean disclosing the person.</p></div>
      <div class="guarantee"><b>History stays on this device</b><p>Reports are saved locally in sanitized form. A report is uploaded to Firestore only if you choose Sync and approve the exact JSON. The placeholder map lives in memory only.</p></div>
    </div>
  </div>
  <div class="panel" style="margin-top:16px">
    <h2>Firebase services in use</h2>
    <table><tbody>
      <tr><td><b>Firebase AI Logic</b></td><td>Hybrid inference: <code>ONLY_ON_DEVICE</code> (Chrome built-in model) scans the whole raw input; <code>ONLY_IN_CLOUD</code> Gemini (free tier, no paid tools) judges user-approved sanitized claims against passages ProofLens retrieves from Wikipedia. Quotes must match the retrieved text word-for-word and come from relevant sources; otherwise the claim is UNVERIFIED.</td></tr>
      <tr><td><b>Authentication</b></td><td>Google sign-in or anonymous guest.</td></tr>
      <tr><td><b>Cloud Firestore</b></td><td>Optional per-user copy of sanitized reports — written only after you approve the exact data.</td></tr>
      <tr><td><b>App Check</b></td><td>reCAPTCHA v3 attestation protecting AI Logic and Firestore. Status: ${esc(state.appCheck)}.</td></tr>
      <tr><td><b>Remote Config</b></td><td>Router thresholds, cloud kill-switch, cloud model, on-device toggle. Current source: ${esc(cfg?.source ?? '—')}.</td></tr>
      <tr><td><b>Hosting</b></td><td>Static hosting with security headers; service worker for offline use.</td></tr>
    </tbody></table>
    ${cfg ? `<h3 style="margin-top:16px">Active router configuration</h3><pre class="mono" style="margin:0">${esc(JSON.stringify({ ...cfg.router, cloudModel: cfg.cloudModel, deviceAiEnabled: cfg.deviceAiEnabled }, null, 2))}</pre>` : ''}
  </div>${diagnosticsHtml()}`;
  bindDiagnostics(root);
}
