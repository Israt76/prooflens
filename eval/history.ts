// Builds the blind-run history from preserved first-run result files.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export interface HistoryEntry {
  split: string;
  file: string;
  architecture: string;
  status: 'final' | 'superseded';
  n: number;
  routeCorrect: number;
  privateStrings: number;
  autoLeaked: number;
  payloadsSent: number;
  localN: number;
  localAgree: number;
  gatePrevented?: number;
  heldLeaked?: number;
}

const RUNS: { file: string; split: string; architecture: string; status: 'final' | 'superseded' }[] = [
  { file: 'frozen-run-2026-11-29.json', split: 'stress', architecture: 'v1 · auto-escalation after deterministic redaction', status: 'superseded' },
  { file: 'blind2-first-run.json', split: 'blind2', architecture: 'v1 · + more name rules', status: 'superseded' },
  { file: 'blind3-run.json', split: 'blind3', architecture: 'v1 · + more name rules', status: 'superseded' },
  { file: 'blind4-run.json', split: 'blind4', architecture: 'v2 · fail-closed privacy gate', status: 'superseded' },
  { file: 'blind5-run.json', split: 'blind5', architecture: 'v3 · fail-closed gate + generalized local analysis', status: 'superseded' },
  { file: 'blind6-run.json', split: 'blind6', architecture: 'v4 · approval-only sending · chunked full-input scan · local-first history (current)', status: 'final' },
];

export function buildHistory(resultsDir: string): HistoryEntry[] {
  const out: HistoryEntry[] = [];
  for (const r of RUNS) {
    const f = join(resultsDir, r.file);
    if (!existsSync(f)) continue;
    const data = JSON.parse(readFileSync(f, 'utf8')) as { results: any[] };
    const rs = data.results.filter((x) => x.split === r.split);
    const loc = rs.filter((x) => x.expectedRoute !== 'CLOUD_SANITIZED');
    out.push({
      split: r.split, file: r.file, architecture: r.architecture, status: r.status,
      n: rs.length,
      routeCorrect: rs.filter((x) => x.routeCorrect).length,
      privateStrings: rs.reduce((a, x) => a + x.privateTotal, 0),
      autoLeaked: rs.reduce((a, x) => a + x.privateLeaked.length, 0),
      payloadsSent: rs.reduce((a, x) => a + x.payloads.length, 0),
      localN: loc.length,
      localAgree: loc.filter((x) => x.verdictCorrect).length,
      ...(rs.some((x) => 'heldLeaked' in x) ? { heldLeaked: rs.reduce((a, x) => a + (x.heldLeaked?.length ?? 0), 0) } : {}),
      ...(rs.some((x) => x.counterfactual) && !rs.some((x) => 'heldLeaked' in x) ? { gatePrevented: rs.reduce((a, x) => a + (x.counterfactual?.leaked?.length ?? 0), 0) } : {}),
    });
  }
  return out;
}
