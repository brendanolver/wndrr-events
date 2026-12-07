// Socket.IO: authenticated rooms + "sync" invalidation messages.
//
// Design: sockets never carry hidden data. The server tells clients *which topics changed* and the
// client refetches over REST, where every permission check lives. Rooms:
//   event:<id>        everyone in an event (participants + admins)
//   team:<id>         members of a team
//   participant:<id>  a single participant
//   admin:<id>        admins viewing that event
import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { resolveSession } from './auth';

let io: Server | null = null;
const online = new Map<string, Map<string, number>>(); // eventId → participantId → socket count

export function initRealtime(server: HttpServer) {
  io = new Server(server, {
    path: '/socket.io',
    serveClient: false,
    pingInterval: 20000,
    pingTimeout: 25000,
    cors: { origin: false },
  });
  io.on('connection', async (socket) => {
    const auth = await resolveSession(socket.handshake.headers.cookie).catch(() => null);
    if (!auth) {
      socket.emit('auth', { ok: false });
      socket.disconnect(true);
      return;
    }
    socket.join(`event:${auth.eventId}`);
    if (auth.admin) {
      socket.join(`admin:${auth.eventId}`);
    } else if (auth.participant) {
      const p = auth.participant;
      socket.join(`participant:${p.id}`);
      if (p.teamId) socket.join(`team:${p.teamId}`);
      const m = online.get(auth.eventId) ?? new Map();
      m.set(p.id, (m.get(p.id) ?? 0) + 1);
      online.set(auth.eventId, m);
      notifyAdmins(auth.eventId, ['presence']);
      socket.on('disconnect', () => {
        const mm = online.get(auth.eventId);
        if (!mm) return;
        const n = (mm.get(p.id) ?? 1) - 1;
        if (n <= 0) mm.delete(p.id);
        else mm.set(p.id, n);
        notifyAdmins(auth.eventId, ['presence']);
      });
    }
    socket.emit('auth', { ok: true, serverTime: new Date().toISOString() });
    socket.on('time', (cb: unknown) => {
      if (typeof cb === 'function') cb(Date.now());
    });
  });
  return io;
}

export function onlineParticipantIds(eventId: string): string[] {
  return [...(online.get(eventId)?.keys() ?? [])];
}

/** Moves a participant's sockets to their (new) team room after allocation changes. */
export async function refreshParticipantRooms(eventId: string, participantTeam: Record<string, string | null>) {
  if (!io) return;
  const sockets = await io.in(`event:${eventId}`).fetchSockets();
  for (const s of sockets) {
    const pid = [...s.rooms].find((r) => r.startsWith('participant:'))?.slice('participant:'.length);
    if (!pid || !(pid in participantTeam)) continue;
    for (const r of s.rooms) if (r.startsWith('team:')) s.leave(r);
    const t = participantTeam[pid];
    if (t) s.join(`team:${t}`);
  }
}

export function notifyEvent(eventId: string, topics: string[]) {
  io?.to(`event:${eventId}`).emit('sync', { topics });
}
export function notifyAdmins(eventId: string, topics: string[]) {
  io?.to(`admin:${eventId}`).emit('sync', { topics });
}
export function notifyTeam(teamId: string, topics: string[]) {
  io?.to(`team:${teamId}`).emit('sync', { topics });
}
export function notifyParticipant(participantId: string, topics: string[]) {
  io?.to(`participant:${participantId}`).emit('sync', { topics });
}
/** Lightweight toast/banner — the content is only what the recipients are allowed to see. */
export function pushAnnouncement(room: string, payload: { id: string; title: string; body?: string | null }) {
  io?.to(room).emit('announcement', payload);
}
export function emitToEvent(eventId: string, name: string, payload: unknown) {
  io?.to(`event:${eventId}`).emit(name, payload);
}
export function emitToAdmins(eventId: string, name: string, payload: unknown) {
  io?.to(`admin:${eventId}`).emit(name, payload);
}
