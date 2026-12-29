const SYNC_CHANNEL_NAME = 'inx_expo_sync_v1';

export type PortalSyncEvent =
  | { type: 'certificate_access_updated'; enabled: boolean; at: number }
  | { type: 'academic_config_updated'; at: number }
  | { type: 'teams_updated'; at: number }
  | { type: 'rooms_updated'; assignedCount?: number; at: number }
  | { type: 'judges_updated'; assignedRooms?: number; at: number }
  | { type: 'evaluations_updated'; at: number };

export function broadcastPortalSync(event: PortalSyncEvent): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    channel.postMessage(event);
    channel.close();
  } catch {
    // ignore cross-context broadcast errors
  }
}

export function subscribePortalSync(handler: (event: PortalSyncEvent) => void): () => void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return () => {};
  }
  try {
    const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    const onMessage = (msg: MessageEvent<PortalSyncEvent>) => {
      if (msg?.data && typeof msg.data.type === 'string') {
        handler(msg.data);
      }
    };
    channel.addEventListener('message', onMessage);
    return () => {
      channel.removeEventListener('message', onMessage);
      channel.close();
    };
  } catch {
    return () => {};
  }
}
