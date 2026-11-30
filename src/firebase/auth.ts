import {
  getAuth, onAuthStateChanged, signInAnonymously, signInWithPopup, GoogleAuthProvider, signOut as fbSignOut, type User,
} from 'firebase/auth';
import { getFirebaseApp } from './app';

export type AuthUser = Pick<User, 'uid' | 'displayName' | 'isAnonymous' | 'photoURL' | 'email'>;

export function watchAuth(cb: (u: AuthUser | null) => void): void {
  const app = getFirebaseApp();
  if (!app) {
    cb(null);
    return;
  }
  onAuthStateChanged(getAuth(app), (u) => cb(u));
}

export async function signInGuest(): Promise<void> {
  const app = getFirebaseApp();
  if (!app) throw new Error('Firebase is not configured');
  await signInAnonymously(getAuth(app));
}

export async function signInGoogle(): Promise<void> {
  const app = getFirebaseApp();
  if (!app) throw new Error('Firebase is not configured');
  await signInWithPopup(getAuth(app), new GoogleAuthProvider());
}

export async function signOut(): Promise<void> {
  const app = getFirebaseApp();
  if (app) await fbSignOut(getAuth(app));
}
