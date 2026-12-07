// Socket.IO client: connection status, topic-based query invalidation, clock sync, toasts.
import { io, type Socket } from 'socket.io-client';
import type { QueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { recordTimeSample } from './clock';

export type ConnState = 'connecting' | 'online' | 'offline';
let socket: Socket | null = null;
let state: ConnState = 'connecting';
const stateListeners = new Set<() => void>();
const eventListeners = new Map<string, Set<(p: unknown) => void>>();

function setState(s: ConnState) {
  state = s;
  stateListeners.forEach((l) => l());
}
export function useConnection(): ConnState {
  return useSyncExternalStore((cb) => { stateListeners.add(cb); return () => stateListeners.delete(cb); }, () => state);
}

/** Subscribe to a raw socket event (e.g. 'reveal', 'race', 'presentation'). */
export function onSocket(name: string, fn: (p: unknown) => void): () => void {
  const set = eventListeners.get(name) ?? new Set();
  set.add(fn);
  eventListeners.set(name, set);
  return () => set.delete(fn);
}
function emitLocal(name: string, payload: unknown) {
  eventListeners.get(name)?.forEach((fn) => fn(payload));
}

function syncClock() {
  if (!socket?.connected) return;
  for (let i = 0; i < 3; i++) {
    setTimeout(() => {
      const sent = Date.now();
      socket?.emit('time', (serverMs: number) => recordTimeSample(serverMs, sent, Date.now()));
    }, i * 400);
  }
}

/** Invalidate react-query entries whose meta.topics (or key[1]) intersect the changed topics. */
export function invalidateTopics(qc: QueryClient, topics: string[]) {
  const set = new Set(topics);
  qc.invalidateQueries({
    predicate: (q) => {
      const metaTopics = (q.meta?.topics as string[] | undefined) ?? [String(q.queryKey[1] ?? '')];
      return metaTopics.some((t) => set.has(t));
    },
  });
}

export function connectRealtime(qc: QueryClient) {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
  setState('connecting');
  socket = io({ path: '/socket.io', transports: ['websocket', 'polling'], reconnection: true, reconnectionDelay: 1000, reconnectionDelayMax: 8000 });
  socket.on('connect', () => {
    setState('online');
    syncClock();
    // Pull authoritative state after any (re)connect.
    qc.invalidateQueries();
  });
  socket.on('disconnect', () => setState(navigator.onLine ? 'connecting' : 'offline'));
  socket.on('connect_error', () => setState(navigator.onLine ? 'connecting' : 'offline'));
  socket.on('sync', (p: { topics: string[] }) => invalidateTopics(qc, p.topics ?? []));
  for (const name of ['announcement', 'reveal', 'race', 'stage', 'destination', 'presentation', 'auth']) {
    socket.on(name, (payload: unknown) => emitLocal(name, payload));
  }
  window.addEventListener('online', () => { if (!socket?.connected) socket?.connect(); });
  window.addEventListener('offline', () => setState('offline'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (!socket?.connected) socket?.connect();
      else syncClock();
      qc.invalidateQueries();
    }
  });
  setInterval(syncClock, 5 * 60_000);
  return socket;
}

export function disconnectRealtime() {
  socket?.disconnect();
  socket = null;
}
