// Claim Integrity Report rendering.

import type { ClaimReport, IntegrityReport } from '../core/types';
import { esc, restoredHtml, phHtml, VERDICT_LABEL, ROUTE_LABEL, fmtMs } from './dom';

function bar(label: string, v: number, color: string, threshold?: number): string {
  const t = threshold != null ? `<i style="position:absolute;left:${threshold * 100}%;top:-3px;bottom:-3px;width:2px;background:var(--text);opacity:.5"></i>` : '';
  return `<div class="bar"><span>${esc(label)}</span><div class="track" style="position:relative"><div class="fill" style="width:${Math.round(v * 100)}%;background:${color}"></div>${t}</div><span class="num">${v.toFixed(2)}</span></div>`;
}

function manipulationCount(r: IntegrityReport): number {
  const set = new Set<string>();
  for (const c of r.claims) for (const m of c.manipulation) set.add(`${c.claimId}:${m.category}`);
  return set.size;
}

const ROUTES = new Set(['LOCAL_ONLY', 'CLOUD_SANITIZED', 'UNVERIFIABLE']);
const VERDICTS = new Set(['SUPPORTED', 'FALSE', 'MISLEADING', 'MIXED', 'UNVERIFIED', 'NOT_CHECKABLE']);

/** Reports can come from storage or imported files: never trust enum fields in markup. */
function safeClaim(c: ClaimReport): ClaimReport {
  return {
    ...c,
    route: ROUTES.has(c.route) ? c.route : 'UNVERIFIABLE',
    verdict: VERDICTS.has(c.verdict) ? c.verdict : 'UNVERIFIED',
    citations: (c.citations ?? []).filter((x) => /^https:\/\/en\.wikipedia\.org\//.test(x.uri)),
  };
}

export function renderClaim(c0: ClaimReport, map: Map<string, string> | null, idx: number): string {
  const c = safeClaim(c0);
  const text = map ? restoredHtml(c.redacted, map) : phHtml(c.redacted);
  const attr = c.attribution ? `<span class="attr">Attributed to: ${map ? restoredHtml(c.attribution, map) : phHtml(c.attribution)} <em>(kept on device)</em></span>` : '';
  const findings = c.findings.filter((f) => f.kind !== 'MANIPULATION');
  return `
  <article class="claim">
    <div class="claim-head">
      <span class="mono" style="color:var(--faint);padding-top:2px">#${idx + 1}</span>
      <div class="q">${text}${attr}</div>
      <span class="route ${c.route}">${ROUTE_LABEL[c.route]}</span>
      <span class="vchip v-${c.verdict}">${VERDICT_LABEL[c.verdict]}</span>
    </div>
    <div class="claim-body">
      <div>
        <h4>Hybrid router decision</h4>
        <div class="reason${c.holdReason === 'fail-closed' ? ' blocked' : ''}">${esc(c.routerReason)}</div>
        ${c.reviewable ? `<div class="row" style="margin:-4px 0 12px"><button class="btn sm${c.holdReason === 'awaiting-approval' ? ' primary' : ''}" type="button" data-review="${esc(c.claimId)}">🔍 Review sanitized payload…</button><span class="hint">Nothing is sent unless you approve it.</span></div>` : ''}
        ${c.userApproved ? '<div class="notice" style="margin:-4px 0 12px">✓ Sent only after you reviewed and approved the exact payload.</div>' : ''}
        <h4>Explanation</h4>
        <p style="margin:0 0 12px">${map ? restoredHtml(c.explanation, map) : phHtml(c.explanation)}</p>
        ${findings.length ? `<h4>Local evidence (on device)</h4><ul class="findings">${findings.map((f) => `<li><span class="kind">${esc(f.kind)} · ${f.confidence.toFixed(2)}</span>${esc(f.message)}</li>`).join('')}</ul>` : ''}
        ${c.citations.length ? `<h4>Verified sources (retrieved by ProofLens)</h4><div class="cites">${c.citations.map((s, i) => `<a href="${esc(s.uri)}" target="_blank" rel="noopener noreferrer">↗ [S${i + 1}] ${esc(s.title)}</a>`).join('')}</div>` : ''}
        ${c.quotes?.length ? `<h4 style="margin-top:10px">Quotes matched word-for-word</h4><ul class="findings">${c.quotes.map((q) => `<li><span class="kind">${esc(q.sourceId)}</span>“${esc(q.quote)}”</li>`).join('')}</ul>` : ''}
      </div>
      <div>
        <h4>Router features</h4>
        <div class="bars">
          ${bar('Privacy risk', c.features.privacyRisk, 'var(--device)')}
          ${bar('External knowledge', c.features.externalKnowledge, 'var(--cloud)')}
          ${bar('Local confidence', c.features.localConfidence, 'var(--router)')}
          ${bar('Complexity', c.features.complexity, 'var(--mixed)')}
        </div>
        <dl class="kv" style="margin-top:12px">
          <dt>Evidence</dt><dd>${c.userApproved ? (c.citations.length ? `${c.citations.length} verified source${c.citations.length > 1 ? 's' : ''}` : 'no verified source → UNVERIFIED') : c.route === 'LOCAL_ONLY' ? 'on-device analysis' : 'not checked in the cloud'}</dd>
          <dt>Evidence strength</dt><dd>${esc(c.evidenceStrength)}</dd>
          <dt>Confidence</dt><dd>${Math.round(c.confidence * 100)}%</dd>
          <dt>Inference path</dt><dd>${esc(c.inferencePath)}${c.cloudLatencyMs ? ` · ${fmtMs(c.cloudLatencyMs)}` : ''}</dd>
          <dt>Private fields withheld</dt><dd>${c.privateFieldsWithheld}</dd>
          <dt>On-device privacy scan</dt><dd>${c.features.privacyScanOk ? '✓ completed (ONLY_ON_DEVICE)' : '✗ unavailable — cloud fails closed'}</dd>
          <dt>Network</dt><dd>${c.features.online ? 'online' : 'offline'}</dd>
        </dl>
        ${c.manipulation.length ? `<h4 style="margin-top:12px">Manipulation indicators</h4><div class="tags">${c.manipulation.map((m) => `<span class="tag" title="${esc(m.phrase)}">${esc(m.category.replace('_', ' ').toLowerCase())}</span>`).join('')}</div>` : ''}
      </div>
    </div>
  </article>`;
}

export function renderReport(r0: IntegrityReport, map: Map<string, string> | null): string {
  const r = { ...r0, overall: VERDICTS.has(r0.overall) ? r0.overall : 'UNVERIFIED', overallLabel: VERDICTS.has(r0.overall) ? r0.overallLabel : 'UNVERIFIED' } as IntegrityReport;
  const privTotal = Object.values(r.privateCounts).reduce((a, b) => a + (b ?? 0), 0);
  const privDetail = Object.entries(r.privateCounts).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(', ');
  return `
  <div class="verdict-banner">
    <div class="verdict-badge v-${r.overall}"><small>CLAIM INTEGRITY</small>${esc(r.overallLabel)}</div>
    <div class="metrics">
      <div class="metric"><div class="k">Evidence strength</div><div class="v">${esc(r.evidenceStrength)}</div></div>
      <div class="metric"><div class="k">Manipulation indicators</div><div class="v">${manipulationCount(r)} detected</div></div>
      <div class="metric"><div class="k">Private info withheld</div><div class="v">${r.privateInfoWithheld ? `Yes · ${privTotal}` : 'None found'}</div>${privDetail ? `<div class="hint">${esc(privDetail)}</div>` : ''}</div>
      <div class="metric"><div class="k">Processing</div><div class="v">${r.processing === 'Device' ? '🔒 Device' : '🔒 Device → ☁️ Cloud'}</div><div class="hint">${r.privacyScan === 'certified' ? 'on-device privacy scan ✓' : 'privacy scan unavailable · fail-closed'}</div></div>
      <div class="metric"><div class="k">Confidence</div><div class="v">${Math.round(r.confidence * 100)}%</div><div class="hint">device ${fmtMs(r.timings.deviceMs)}${r.timings.cloudMs ? ` · cloud ${fmtMs(r.timings.cloudMs)}` : ''}</div></div>
    </div>
  </div>
  <div class="claims" style="margin-top:14px">
    ${r.claims.length ? r.claims.map((c, i) => renderClaim(c, map, i)).join('') : '<div class="notice">No checkable claims were found in this input.</div>'}
  </div>`;
}

/** Kept for call-site compatibility; search-suggestion HTML is no longer rendered (no paid grounding). */
export function mountSearchSuggestions(_root: ParentNode, _r: IntegrityReport): void {}
