// Remote Config controls hybrid-routing behaviour without redeploying.

import { getRemoteConfig, fetchAndActivate, getValue } from 'firebase/remote-config';
import { getFirebaseApp } from './app';
import type { RouterConfig } from '../core/types';
import { DEFAULT_ROUTER_CONFIG } from '../core/router';

export interface AppConfig {
  router: RouterConfig;
  cloudModel: string;
  deviceAiEnabled: boolean;
  source: 'defaults' | 'remote';
}

export const REMOTE_DEFAULTS = {
  router_local_confidence_threshold: DEFAULT_ROUTER_CONFIG.localConfidenceThreshold,
  router_max_privacy_risk: DEFAULT_ROUTER_CONFIG.maxPrivacyRiskForCloud,
  router_external_knowledge_threshold: DEFAULT_ROUTER_CONFIG.externalKnowledgeThreshold,
  router_complexity_escalation: DEFAULT_ROUTER_CONFIG.complexityEscalation,
  cloud_enabled: DEFAULT_ROUTER_CONFIG.cloudEnabled,
  cloud_model: 'gemini-3.8-flash',
  device_ai_enabled: true,
};

function fromDefaults(): AppConfig {
  return {
    router: { ...DEFAULT_ROUTER_CONFIG },
    cloudModel: (import.meta.env.VITE_CLOUD_MODEL as string) || REMOTE_DEFAULTS.cloud_model,
    deviceAiEnabled: true,
    source: 'defaults',
  };
}

export async function loadAppConfig(): Promise<AppConfig> {
  const app = getFirebaseApp();
  if (!app) return fromDefaults();
  try {
    const rc = getRemoteConfig(app);
    rc.settings.minimumFetchIntervalMillis = import.meta.env.DEV ? 60_000 : 3_600_000;
    rc.defaultConfig = REMOTE_DEFAULTS;
    await Promise.race([fetchAndActivate(rc), new Promise((r) => setTimeout(r, 4000))]);
    const num = (k: keyof typeof REMOTE_DEFAULTS) => getValue(rc, k).asNumber();
    return {
      router: {
        localConfidenceThreshold: num('router_local_confidence_threshold'),
        maxPrivacyRiskForCloud: num('router_max_privacy_risk'),
        externalKnowledgeThreshold: num('router_external_knowledge_threshold'),
        complexityEscalation: num('router_complexity_escalation'),
        cloudEnabled: getValue(rc, 'cloud_enabled').asBoolean(),
      },
      cloudModel: getValue(rc, 'cloud_model').asString() || REMOTE_DEFAULTS.cloud_model,
      deviceAiEnabled: getValue(rc, 'device_ai_enabled').asBoolean(),
      source: 'remote',
    };
  } catch (e) {
    console.warn('[ProofLens] Remote Config unavailable, using defaults', e);
    return fromDefaults();
  }
}
