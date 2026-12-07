// Sign-in by event code + name (/api/join). Everyone shares one code; the first phone to claim
// a name keeps it. Anyone else picking that name is turned away until an admin releases it.
// Personal invite links (/i/:token) keep working alongside this.
import express from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../db';
import { createSession, destroySession, HttpError, primaryEventId } from '../auth';
import { settingsOf, withLock } from '../eventService';
import { audit } from '../audit';
import { notifyAdmins } from '../realtime';

export const joinRouter = express.Router();

// Only failed attempts count, so 15 people on the same venue Wi-Fi never lock each other out.
const limiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 30,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many wrong codes — wait 15 minutes or ask Brendan or Lucy.' },
});

export const normaliseCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Every event that currently accepts code sign-in, with its normalised code. */
export async function codeEvents() {
  const events = await prisma.event.findMany({ orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }] });
  return events.map((e) => ({ e, s: settingsOf(e) })).filter(({ s }) => s.access.nameLogin && normaliseCode(s.access.code));
}

/** The code decides the event (live or a rehearsal); a /join/<slug> link must match that event's code. */
async function resolveEvent(slug: string | undefined, code: string) {
  const wanted = normaliseCode(code);
  const candidates = await codeEvents();
  const match = candidates.find(({ e, s }) => normaliseCode(s.access.code) === wanted && (!slug || e.slug === slug));
  if (match) return match.e;
  if (!candidates.length) throw new HttpError(404, 'Signing in with a code isn’t switched on — use your personal link.');
  throw new HttpError(401, 'That code isn’t right. Check the sign at HQ or ask Brendan or Lucy.');
}

async function claimedIds(eventId: string) {
  const rows = await prisma.session.findMany({
    where: { participant: { eventId }, expiresAt: { gt: new Date() } },
    select: { participantId: true },
  });
  return new Set(rows.map((r) => r.participantId));
}

const checkSchema = z.object({ slug: z.string().max(100).optional(), code: z.string().min(1).max(40) });

/** Code check → list of names to pick from (names are only shown to people who have the code). */
joinRouter.post('/check', limiter, async (req, res) => {
  const body = checkSchema.parse(req.body);
  const e = await resolveEvent(body.slug, body.code);
  const [people, claimed] = await Promise.all([
    prisma.participant.findMany({ where: { eventId: e.id, active: true }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    claimedIds(e.id),
  ]);
  const mine = req.auth?.participant?.id;
  res.json({
    event: { name: e.name, isTest: e.isTest },
    people: people.map((p) => ({ id: p.id, name: p.name, taken: claimed.has(p.id) && p.id !== mine })),
  });
});

joinRouter.post('/', limiter, async (req, res) => {
  const body = checkSchema.extend({ participantId: z.string().min(1).max(60) }).parse(req.body);
  const e = await resolveEvent(body.slug, body.code);
  await withLock(`claim:${body.participantId}`, async () => {
    const p = await prisma.participant.findUnique({ where: { id: body.participantId } });
    if (!p || p.eventId !== e.id || !p.active) throw new HttpError(404, 'Name not found — pick again.');
    if (req.auth?.participant?.id === p.id) return; // already signed in as this person on this phone
    const existing = await prisma.session.count({ where: { participantId: p.id, expiresAt: { gt: new Date() } } });
    if (existing > 0) throw new HttpError(409, `${p.name} is already signed in on another phone. If that’s you, ask Brendan or Lucy to release your name.`);
    if (req.auth) await destroySession(req, res);
    await createSession(res, { participantId: p.id, userAgent: req.headers['user-agent'] });
    await audit({ type: 'PARTICIPANT', id: p.id, name: p.name }, e.id, 'name.login', 'Participant', p.id);
  });
  notifyAdmins(e.id, ['teams', 'admin']);
  res.json({ ok: true });
});
