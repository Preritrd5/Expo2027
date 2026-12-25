import type { PublicUserSession } from '../shared/types.ts';

export const TAB_ID_STORAGE_KEY = 'inx_tab_id_v1';
export const TAB_AUTH_STORAGE_PREFIX = 'inx_tab_auth_v1:';
export const TAB_PRESENCE_CHANNEL = 'inx_tab_presence_v1';

export interface TabAuthSessionRecord {
  tabId: string;
  sid?: string;
  token: string;
  refreshToken?: string;
  expiresAt?: number;
  user: PublicUserSession;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface BroadcastChannelLike {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (ev: { data: unknown }) => void): void;
  removeEventListener(type: 'message', listener: (ev: { data: unknown }) => void): void;
  close(): void;
}

interface PresenceMessage {
  type: 'PROBE_TAB_OWNER' | 'CLAIM_TAB_OWNER';
  tabId: string;
  senderId: string;
}

function createId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `tab_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
}

function getDefaultSessionStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // ignore storage access restrictions
  }
  return null;
}

function defaultCreateChannel(name: string): BroadcastChannelLike | null {
  try {
    if (typeof globalThis.BroadcastChannel === 'function') {
      return new globalThis.BroadcastChannel(name) as unknown as BroadcastChannelLike;
    }
  } catch {
    // BroadcastChannel unavailable
  }
  return null;
}

export class TabSessionManager {
  private readonly runtimeId = createId();
  private readonly getStorage: () => StorageLike | null;
  private readonly createChannel: (name: string) => BroadcastChannelLike | null;
  private activeTabId: string | null = null;
  private presenceChannel: BroadcastChannelLike | null = null;
  private presenceListener: ((ev: { data: unknown }) => void) | null = null;
  private activeSessionPresent = false;
  private pendingResolve: Promise<{
    session: TabAuthSessionRecord | null;
    isDuplicateTab: boolean;
  }> | null = null;

  constructor(options?: {
    storage?: StorageLike | null;
    createChannel?: (name: string) => BroadcastChannelLike | null;
  }) {
    this.getStorage =
      options && 'storage' in options
        ? () => options.storage ?? null
        : getDefaultSessionStorage;
    this.createChannel = options?.createChannel ?? defaultCreateChannel;
  }

  getRuntimeId(): string {
    return this.runtimeId;
  }

  private getAuthStorageKey(tabId: string): string {
    return `${TAB_AUTH_STORAGE_PREFIX}${tabId}`;
  }

  getOrCreateTabId(): string {
    if (this.activeTabId) return this.activeTabId;
    const storage = this.getStorage();
    const existing = storage?.getItem(TAB_ID_STORAGE_KEY)?.trim();
    if (existing) {
      this.activeTabId = existing;
      return existing;
    }
    const fresh = createId();
    storage?.setItem(TAB_ID_STORAGE_KEY, fresh);
    this.activeTabId = fresh;
    return fresh;
  }

  rotateTabId(): string {
    const storage = this.getStorage();
    const previous = this.activeTabId || storage?.getItem(TAB_ID_STORAGE_KEY)?.trim();
    if (previous) {
      storage?.removeItem(this.getAuthStorageKey(previous));
    }
    const fresh = createId();
    storage?.setItem(TAB_ID_STORAGE_KEY, fresh);
    this.activeTabId = fresh;
    this.activeSessionPresent = false;
    return fresh;
  }

  readStoredSession(): TabAuthSessionRecord | null {
    const storage = this.getStorage();
    if (!storage) return null;
    const tabId = storage.getItem(TAB_ID_STORAGE_KEY)?.trim();
    if (!tabId) return null;
    const raw = storage.getItem(this.getAuthStorageKey(tabId));
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as TabAuthSessionRecord;
      if (!parsed || typeof parsed.token !== 'string' || !parsed.user?.id || parsed.tabId !== tabId) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  saveSession(data: Omit<TabAuthSessionRecord, 'tabId'>): TabAuthSessionRecord {
    const tabId = this.getOrCreateTabId();
    const record: TabAuthSessionRecord = {
      tabId,
      sid: data.sid,
      token: data.token,
      refreshToken: data.refreshToken,
      expiresAt: data.expiresAt,
      user: data.user,
    };
    const storage = this.getStorage();
    storage?.setItem(this.getAuthStorageKey(tabId), JSON.stringify(record));
    this.activeSessionPresent = true;
    this.ensurePresenceResponder();
    return record;
  }

  clearSession(): void {
    const storage = this.getStorage();
    const tabId = this.activeTabId || storage?.getItem(TAB_ID_STORAGE_KEY)?.trim();
    if (tabId && storage) {
      storage.removeItem(this.getAuthStorageKey(tabId));
    }
    this.activeSessionPresent = false;
  }

  private ensurePresenceResponder(): void {
    if (this.presenceChannel) return;
    const channel = this.createChannel(TAB_PRESENCE_CHANNEL);
    if (!channel) return;
    const listener = (ev: { data: unknown }) => {
      const msg = ev.data as Partial<PresenceMessage> | null;
      if (!msg || typeof msg !== 'object') return;
      if (
        msg.type === 'PROBE_TAB_OWNER' &&
        msg.tabId &&
        msg.tabId === this.activeTabId &&
        this.activeSessionPresent &&
        msg.senderId !== this.runtimeId
      ) {
        channel.postMessage({
          type: 'CLAIM_TAB_OWNER',
          tabId: msg.tabId,
          senderId: this.runtimeId,
        } satisfies PresenceMessage);
      }
    };
    channel.addEventListener('message', listener);
    this.presenceChannel = channel;
    this.presenceListener = listener;
  }

  dispose(): void {
    if (this.presenceChannel && this.presenceListener) {
      this.presenceChannel.removeEventListener('message', this.presenceListener);
    }
    this.presenceChannel?.close();
    this.presenceChannel = null;
    this.presenceListener = null;
    this.activeSessionPresent = false;
  }

  /**
   * Resolves the current tab's stored session on boot/reload while guarding against
   * duplicated browser tabs (which inherit a copy of sessionStorage from an active parent tab).
   * - Normal page reload: parent unloaded -> no CLAIM arrives -> preserves the tab's own session.
   * - Duplicated tab: parent tab is still active -> responds CLAIM_TAB_OWNER -> copied session
   *   is discarded locally in the new tab (never revoking the parent tab's server session).
   */
  async resolveInitialSession(options?: {
    probeTimeoutMs?: number;
  }): Promise<{ session: TabAuthSessionRecord | null; isDuplicateTab: boolean }> {
    if (this.pendingResolve) {
      return this.pendingResolve;
    }
    const run = this.executeResolveInitialSession(options).finally(() => {
      this.pendingResolve = null;
    });
    this.pendingResolve = run;
    return run;
  }

  private async executeResolveInitialSession(options?: {
    probeTimeoutMs?: number;
  }): Promise<{ session: TabAuthSessionRecord | null; isDuplicateTab: boolean }> {
    const stored = this.readStoredSession();
    if (!stored) {
      this.getOrCreateTabId();
      this.activeSessionPresent = false;
      this.ensurePresenceResponder();
      return { session: null, isDuplicateTab: false };
    }

    const probeTimeoutMs = options?.probeTimeoutMs ?? 35;
    const channel = this.createChannel(TAB_PRESENCE_CHANNEL);
    if (!channel) {
      this.activeTabId = stored.tabId;
      this.activeSessionPresent = true;
      return { session: stored, isDuplicateTab: false };
    }

    const duplicateDetected = await new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (isDup: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        channel.removeEventListener('message', onMessage);
        channel.close();
        resolve(isDup);
      };

      const onMessage = (ev: { data: unknown }) => {
        const msg = ev.data as Partial<PresenceMessage> | null;
        if (
          msg?.type === 'CLAIM_TAB_OWNER' &&
          msg.tabId === stored.tabId &&
          msg.senderId !== this.runtimeId
        ) {
          finish(true);
        }
      };

      channel.addEventListener('message', onMessage);
      const timer = setTimeout(() => finish(false), probeTimeoutMs);
      channel.postMessage({
        type: 'PROBE_TAB_OWNER',
        tabId: stored.tabId,
        senderId: this.runtimeId,
      } satisfies PresenceMessage);
    });

    if (duplicateDetected) {
      // Clear copied tokens ONLY inside this duplicated tab's sessionStorage and allocate a fresh tabId
      const storage = this.getStorage();
      storage?.removeItem(this.getAuthStorageKey(stored.tabId));
      this.activeTabId = stored.tabId;
      this.rotateTabId();
      this.ensurePresenceResponder();
      return { session: null, isDuplicateTab: true };
    }

    this.activeTabId = stored.tabId;
    this.activeSessionPresent = true;
    this.ensurePresenceResponder();
    return { session: stored, isDuplicateTab: false };
  }
}

export const tabSessionManager = new TabSessionManager();
