// Session authentication: invitation links for participants, passwords for admins.
// Sessions are opaque random tokens in an HTTP-only cookie; only their sha256 is stored.
import type { NextFunction, Request, Response } from 'express';
import { parse as parseCookie } from 'cookie';
import { prisma } from './db';
import { env } from './env';
import { randomToken, sha256, encrypt, decrypt } from './crypto';

export const COOKIE = 'wndrr_sid';

export interface Actor {
  type: 'ADMIN' | 'PARTICIPANT';
  id: string;
  name: string;
}

export interface AuthContext {
  sessionId: string;
  actor: Actor;
  eventId: string; // participant's event, or admin's selected event
  participant?: { id: string; name: string; teamId: string | null; eventId: string };
  admin?: { id: string; username: string; displayName: string; isJudge: boolean };
}

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthContext;
  }
}

export async function createSession(res: Response, data: { participantId?: string; adminId?: string; eventId?: string | null; userAgent?: string }) {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + env.sessionDays * 86400_000);
  await prisma.session.create({
    data: {
      id: sha256(token),
      participantId: data.participantId ?? null,
      adminId: data.adminId ?? null,
      eventId: data.eventId ?? null,
      expiresAt,
      userAgent: data.userAgent?.slice(0, 300) ?? null,
    },
  });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    secure: env.isProd,
    sameSite: 'lax',
    expires: expiresAt,
    path: '/',
  });
}

export async function destroySession(req: Request, res: Response) {
  if (req.auth) await prisma.session.delete({ where: { id: req.auth.sessionId } }).catch(() => {});
  res.clearCookie(COOKIE, { path: '/' });
}

export async function primaryEventId(): Promise<string | null> {
  const e = await prisma.event.findFirst({ where: { isPrimary: true }, select: { id: true } });
  return e?.id ?? null;
}

/** Resolves a session token (from cookie header) into an AuthContext. Used by HTTP and Socket.IO. */
export async function resolveSession(cookieHeader: string | undefined): Promise<AuthContext | null> {
  if (!cookieHeader) return null;
  const token = parseCookie(cookieHeader)[COOKIE];
  if (!token) return null;
  const id = sha256(token);
  const s = await prisma.session.findUnique({
    where: { id },
    include: { participant: true, admin: true },
  });
  if (!s || s.expiresAt < new Date()) return null;
  // Touch at most once a minute.
  if (Date.now() - s.lastSeenAt.getTime() > 60_000) {
    prisma.session.update({ where: { id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  }
  if (s.admin) {
    const eventId = s.eventId ?? (await primaryEventId());
    if (!eventId) return null;
    return {
      sessionId: id,
      actor: { type: 'ADMIN', id: s.admin.id, name: s.admin.displayName },
      eventId,
      admin: { id: s.admin.id, username: s.admin.username, displayName: s.admin.displayName, isJudge: s.admin.isJudge },
    };
  }
  if (s.participant && s.participant.active) {
    return {
      sessionId: id,
      actor: { type: 'PARTICIPANT', id: s.participant.id, name: s.participant.name },
      eventId: s.participant.eventId,
      participant: { id: s.participant.id, name: s.participant.name, teamId: s.participant.teamId, eventId: s.participant.eventId },
    };
  }
  return null;
}

export async function sessionMiddleware(req: Request, _res: Response, next: NextFunction) {
  try {
    req.auth = (await resolveSession(req.headers.cookie)) ?? undefined;
  } catch (e) {
    console.error('session resolve failed', e);
  }
  next();
}

export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

export function requireParticipant(req: Request): AuthContext & { participant: NonNullable<AuthContext['participant']> } {
  if (!req.auth?.participant) throw new HttpError(401, 'Please open your personal invitation link.');
  return req.auth as AuthContext & { participant: NonNullable<AuthContext['participant']> };
}
export function requireAdmin(req: Request): AuthContext & { admin: NonNullable<AuthContext['admin']> } {
  if (!req.auth?.admin) throw new HttpError(401, 'Admin login required.');
  return req.auth as AuthContext & { admin: NonNullable<AuthContext['admin']> };
}
export function requireAny(req: Request): AuthContext {
  if (!req.auth) throw new HttpError(401, 'Not signed in.');
  return req.auth;
}

/** CSRF defence: state-changing requests must come from our own origin (SameSite=Lax covers most of this too). */
export function originCheck(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin ?? (req.headers.referer ? new URL(req.headers.referer).origin : undefined);
  if (!origin) return next(); // non-browser clients without cookies are harmless
  const host = req.headers['x-forwarded-host'] ?? req.headers.host;
  try {
    if (new URL(origin).host === host) return next();
  } catch { /* fallthrough */ }
  if (!env.isProd && /localhost|127\.0\.0\.1/.test(origin)) return next();
  next(new HttpError(403, 'Cross-origin request blocked.'));
}

// ───────────────────────────── Invitations ─────────────────────────────

export async function issueInvitation(participantId: string): Promise<string> {
  const token = randomToken(24);
  await prisma.$transaction([
    prisma.participantInvitation.updateMany({ where: { participantId, revokedAt: null }, data: { revokedAt: new Date() } }),
    prisma.participantInvitation.create({ data: { participantId, tokenHash: sha256(token), tokenEncrypted: encrypt(token) } }),
  ]);
  return token;
}

export function inviteUrl(token: string, base = env.publicUrl) {
  return `${base}/i/${token}`;
}

export async function currentInviteUrl(participantId: string, base = env.publicUrl): Promise<string | null> {
  const inv = await prisma.participantInvitation.findFirst({ where: { participantId, revokedAt: null }, orderBy: { createdAt: 'desc' } });
  if (!inv) return null;
  const t = decrypt(inv.tokenEncrypted);
  return t ? inviteUrl(t, base) : null;
}
