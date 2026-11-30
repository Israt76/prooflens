// Firestore history — used ONLY for reports the user explicitly chose to sync,
// after reviewing the exact JSON. Nothing is written automatically.

import { getFirestore, collection, doc, setDoc, getDocs, query, orderBy, limit, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { getFirebaseApp } from './app';
import type { IntegrityReport } from '../core/types';
import { assertClean } from '../core/payload';
import { contentStrings } from './storable';

/**
 * Uploads a report the user approved. `approvedJson` must equal the JSON the
 * user reviewed; the data is re-checked by the privacy guard before upload.
 */
export async function syncApprovedReport(uid: string, stored: Record<string, unknown> & { id: string }, approvedJson: string): Promise<void> {
  const app = getFirebaseApp();
  if (!app) throw new Error('Firebase is not configured');
  if (JSON.stringify(stored, null, 2) !== approvedJson) throw new Error('Approved data does not match the data to upload.');
  assertClean(contentStrings(stored).join('\n'), []);
  await setDoc(doc(getFirestore(app), 'users', uid, 'reports', stored.id), { ...stored, savedAt: serverTimestamp() });
}

export async function listReports(uid: string, max = 50): Promise<IntegrityReport[]> {
  const app = getFirebaseApp();
  if (!app) return [];
  const q = query(collection(getFirestore(app), 'users', uid, 'reports'), orderBy('createdAt', 'desc'), limit(max));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as IntegrityReport);
}

export async function deleteReport(uid: string, id: string): Promise<void> {
  const app = getFirebaseApp();
  if (!app) return;
  await deleteDoc(doc(getFirestore(app), 'users', uid, 'reports', id));
}
