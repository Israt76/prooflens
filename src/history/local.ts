// Local-first history. Reports are kept on this device (sanitized form only)
// and are uploaded to Firestore ONLY after the user reviews the exact JSON
// and approves the sync for that report.

import type { IntegrityReport } from '../core/types';
import { toStorable } from '../firebase/storable';

const KEY = 'prooflens.history.v1';
const MAX = 100;

export interface LocalEntry {
  report: Record<string, unknown> & { id: string; createdAt: number };
  syncedAt?: number;
}

function read(): LocalEntry[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as LocalEntry[];
  } catch {
    return [];
  }
}

function write(entries: LocalEntry[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(entries.slice(0, MAX)));
  } catch {
    /* storage full or unavailable: history is best-effort */
  }
}

/** Saves the sanitized report on this device. `secrets` are checked so no private value is stored. */
export function saveLocal(report: IntegrityReport, secrets: Iterable<string>): void {
  const stored = toStorable(report, secrets) as LocalEntry['report'];
  const rest = read().filter((e) => e.report.id !== report.id);
  write([{ report: stored }, ...rest]);
}

export function listLocal(): LocalEntry[] {
  return read();
}

export function markSynced(id: string): void {
  write(read().map((e) => (e.report.id === id ? { ...e, syncedAt: Date.now() } : e)));
}

export function deleteLocal(id: string): void {
  write(read().filter((e) => e.report.id !== id));
}

/** The exact JSON that a cloud sync would upload (shown to the user before approval). */
export function syncPreview(entry: LocalEntry): string {
  return JSON.stringify(entry.report, null, 2);
}
