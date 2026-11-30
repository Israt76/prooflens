// Firebase bootstrap: App, App Check, AI Logic, Auth, Firestore, Remote Config.
// The app degrades gracefully: with no Firebase config it still runs fully on
// device (that is the point of ProofLens), and simply disables cloud features.

import { initializeApp, type FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider, ReCaptchaV3Provider, type AppCheck } from 'firebase/app-check';
import { getAI, GoogleAIBackend, type AI } from 'firebase/ai';

const env = import.meta.env;

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: env.VITE_FIREBASE_APP_ID as string | undefined,
};

export const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);

let app: FirebaseApp | null = null;
let appCheck: AppCheck | null = null;
let ai: AI | null = null;
export let appCheckStatus: 'enabled' | 'debug' | 'not-configured' = 'not-configured';

export function getFirebaseApp(): FirebaseApp | null {
  if (!isFirebaseConfigured) return null;
  if (app) return app;
  app = initializeApp(firebaseConfig as Record<string, string>);
  const siteKey = env.VITE_RECAPTCHA_SITE_KEY as string | undefined;
  // A debug token bypasses App Check, so it is honoured only in `npm run dev`, never in a deployed build.
  const debugToken = env.DEV ? (env.VITE_APPCHECK_DEBUG_TOKEN as string | undefined) : undefined;
  if (debugToken) {
    (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
      debugToken === 'true' ? true : debugToken;
  }
  if (siteKey) {
    // Keys created in Google Cloud (reCAPTCHA Enterprise; free "Essentials" tier on projects
    // without billing) need the Enterprise provider; classic v3 keys need the v3 provider.
    const provider = (env.VITE_APPCHECK_PROVIDER as string | undefined) === 'v3' ? new ReCaptchaV3Provider(siteKey) : new ReCaptchaEnterpriseProvider(siteKey);
    appCheck = initializeAppCheck(app, { provider, isTokenAutoRefreshEnabled: true });
    appCheckStatus = debugToken ? 'debug' : 'enabled';
  }
  return app;
}

export function getAppCheck(): AppCheck | null {
  getFirebaseApp();
  return appCheck;
}

export function getAILogic(): AI | null {
  const a = getFirebaseApp();
  if (!a) return null;
  if (!ai) ai = getAI(a, { backend: new GoogleAIBackend() });
  return ai;
}
