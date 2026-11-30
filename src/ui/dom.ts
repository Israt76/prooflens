// Tiny DOM helpers. All user-derived text goes through esc().

export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function $(sel: string, root: ParentNode = document): HTMLElement {
  const el = root.querySelector(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el as HTMLElement;
}

export function $$(sel: string, root: ParentNode = document): HTMLElement[] {
  return [...root.querySelectorAll(sel)] as HTMLElement[];
}

/** Highlights [TYPE_n] placeholders (escaped first). */
export function phHtml(text: string): string {
  return esc(text).replace(/\[([A-Z_]+_\d+)\]/g, '<span class="ph">[$1]</span>');
}

/** Restores placeholders for display only, marking restored values as private. */
export function restoredHtml(text: string, map: Map<string, string> | null): string {
  if (!map || !map.size) return phHtml(text);
  return esc(text).replace(/\[([A-Z_]+_\d+)\]/g, (m) => {
    const v = map.get(m);
    return v ? `<span class="priv" title="Private — restored locally, never sent (${esc(m)})">${esc(v)}</span>` : `<span class="ph">${m}</span>`;
  });
}

export function toast(msg: string, ms = 2600): void {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

export function fmtMs(ms: number): string {
  if (ms < 1) return '<1 ms';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

export function pct(x: number | null | undefined, d = 1): string {
  if (x == null || Number.isNaN(x)) return '—';
  return `${(x * 100).toFixed(d)}%`;
}

export const VERDICT_LABEL: Record<string, string> = {
  FALSE: 'FALSE',
  MISLEADING: 'MISLEADING',
  MIXED: 'MIXED',
  SUPPORTED: 'SUPPORTED',
  UNVERIFIED: 'UNVERIFIED',
  NOT_CHECKABLE: 'NOT CHECKABLE',
};

export const ROUTE_LABEL: Record<string, string> = {
  LOCAL_ONLY: '🔒 LOCAL ONLY',
  CLOUD_SANITIZED: '☁️ CLOUD · SANITIZED',
  UNVERIFIABLE: '⏸ UNVERIFIABLE',
};
