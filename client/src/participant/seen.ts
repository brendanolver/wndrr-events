// Per-device "already watched this takeover" flags (team reveal, destination, results).
const key = (eventId: string, what: string) => `wndrr:${eventId}:seen:${what}`;
export const markSeen = (eventId: string, what: string) => { try { localStorage.setItem(key(eventId, what), '1'); } catch { /* private mode */ } };
export const hasSeen = (eventId: string, what: string) => { try { return localStorage.getItem(key(eventId, what)) === '1'; } catch { return false; } };
