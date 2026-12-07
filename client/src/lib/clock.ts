// Server-synchronised clock. Timers are computed from server timestamps + measured offset,
// never from the device clock alone.
import { useEffect, useState, useSyncExternalStore } from 'react';

let offsetMs = 0;
let bestRtt = Infinity;
const listeners = new Set<() => void>();

export function serverNow(): number {
  return Date.now() + offsetMs;
}

/** Update offset from a round-trip measurement (most accurate sample wins). */
export function recordTimeSample(serverMs: number, sentAt: number, receivedAt: number) {
  const rtt = receivedAt - sentAt;
  if (rtt > bestRtt * 1.5 && bestRtt !== Infinity) return;
  bestRtt = Math.min(bestRtt, rtt);
  offsetMs = serverMs - (sentAt + rtt / 2);
  listeners.forEach((l) => l());
}

/** Coarse fallback from an API payload's serverTime (used until a socket sample arrives). */
export function recordServerTime(iso: string | undefined | null) {
  if (!iso || bestRtt !== Infinity) return;
  const t = Date.parse(iso);
  if (!Number.isNaN(t)) offsetMs = t - Date.now();
}

/** Re-renders every `interval` ms with the current server time. */
export function useNow(interval = 1000): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const id = setInterval(() => setNow(serverNow()), interval);
    return () => clearInterval(id);
  }, [interval]);
  useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => offsetMs);
  return now;
}

export function fmtDuration(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function countdownParts(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return { days: Math.floor(total / 86400), hours: Math.floor((total % 86400) / 3600), minutes: Math.floor((total % 3600) / 60), seconds: total % 60 };
}
