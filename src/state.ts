// Application state + service wiring (device model, cloud model, auth, config).

import { isFirebaseConfigured, getFirebaseApp, appCheckStatus } from './firebase/app';
import { loadAppConfig, type AppConfig } from './firebase/remoteConfig';
import { watchAuth, type AuthUser } from './firebase/auth';
import { createDeviceAI, createDirectDeviceAI, deviceStatus, type DeviceStatus } from './device/onDevice';
import { createCloudClient } from './device/cloudClient';
import type { CloudClient, DeviceAI } from './core/pipeline';
import type { SanitizedPayload } from './core/types';
import { AUDIT_RETENTION_MS, minimizeAuditEvent, type PrivacyAuditEvent } from './core/audit';

type Listener = () => void;

const mockCloud: CloudClient = {
  async verify(p) {
    await new Promise((r) => setTimeout(r, 900));
    return {
      verdict: 'FALSE',
      evidenceStrength: 'Moderate',
      confidence: 0.8,
      explanation: `[DEV MOCK — not a real model response] Sanitized claim received: "${p.claim.slice(0, 80)}".`,
      keyFacts: [],
      citations: [{ title: 'example.org (mock citation)', uri: 'https://example.org/' }],
    };
  },
};

export interface PayloadLogEntry {
  at: number;
  payload: SanitizedPayload;
}

class AppState {
  config: AppConfig | null = null;
  user: AuthUser | null = null;
  authReady = false;
  device: DeviceStatus = 'unsupported';
  deviceDownload: number | null = null;
  simulateOffline = false;
  payloadLog: PayloadLogEntry[] = [];
  auditLog: PrivacyAuditEvent[] = [];
  private listeners = new Set<Listener>();

  get firebase(): boolean {
    return isFirebaseConfigured;
  }

  get appCheck(): string {
    return appCheckStatus;
  }

  get online(): boolean {
    return navigator.onLine && !this.simulateOffline;
  }

  on(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(): void {
    for (const l of this.listeners) l();
  }

  async init(): Promise<void> {
    getFirebaseApp();
    try {
      // Sent payloads are no longer persisted (older builds kept up to 100 copies).
      localStorage.removeItem('prooflens.payloadLog');
      const au = localStorage.getItem('prooflens.auditLog');
      if (au) {
        const cutoff = Date.now() - AUDIT_RETENTION_MS;
        this.auditLog = (JSON.parse(au) as PrivacyAuditEvent[]).filter((e) => e && e.at >= cutoff).map(minimizeAuditEvent);
        localStorage.setItem('prooflens.auditLog', JSON.stringify(this.auditLog));
      }
    } catch {
      /* storage unavailable */
    }
    watchAuth((u) => {
      this.user = u;
      this.authReady = true;
      this.emit();
    });
    window.addEventListener('online', () => this.emit());
    window.addEventListener('offline', () => this.emit());
    [this.config, this.device] = await Promise.all([loadAppConfig(), deviceStatus()]);
    this.emit();
  }

  async refreshDevice(): Promise<void> {
    this.device = await deviceStatus();
    this.emit();
  }

  /** On-device model, if available and enabled. Never falls back to cloud. */
  deviceAI(): DeviceAI | null {
    // Development-only UI harness (compiled out of production): ?mockdevice=1 simulates a
    // certified on-device scan so the Device → Cloud visuals can be exercised headlessly.
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('mockdevice')) {
      return { kind: 'on-device-ai', certifiesPrivacy: true, async detectPrivate() { return []; }, async assess() { return []; } };
    }
    if (this.config && !this.config.deviceAiEnabled) return null;
    if (this.device !== 'available') return null;
    return this.firebase ? createDeviceAI() : createDirectDeviceAI();
  }

  private cloudCache: { model: string; client: CloudClient | null } | null = null;

  cloudClient(): CloudClient | null {
    // Development-only UI harness: ?mockcloud=1 swaps in a canned cloud responder
    // so the full Device → Cloud flow can be exercised without a Firebase project.
    // It is compiled out of production builds.
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('mockcloud')) return mockCloud;
    if (!this.firebase || !this.config) return null;
    if (this.cloudCache?.model !== this.config.cloudModel) {
      this.cloudCache = { model: this.config.cloudModel, client: createCloudClient(this.config.cloudModel) };
    }
    return this.cloudCache.client;
  }

  /** Payloads sent in THIS session only (memory, never storage). */
  logPayload(p: SanitizedPayload): void {
    this.payloadLog.unshift({ at: Date.now(), payload: p });
    this.payloadLog = this.payloadLog.slice(0, 20);
  }

  logAudit(e: PrivacyAuditEvent): void {
    this.auditLog.unshift(minimizeAuditEvent(e));
    this.auditLog = this.auditLog.slice(0, 300);
    try {
      localStorage.setItem('prooflens.auditLog', JSON.stringify(this.auditLog));
    } catch {
      /* ignore */
    }
  }

  clearAuditLog(): void {
    this.auditLog = [];
    this.clearPayloadLog();
    try {
      localStorage.removeItem('prooflens.auditLog');
    } catch {
      /* ignore */
    }
  }

  clearPayloadLog(): void {
    this.payloadLog = [];
    try {
      localStorage.removeItem('prooflens.payloadLog');
    } catch {
      /* ignore */
    }
  }
}

export const state = new AppState();
