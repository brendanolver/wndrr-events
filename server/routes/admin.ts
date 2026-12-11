// Admin API part 1 (/api/admin): event context, controls, settings, people, race, content.
import express from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { HttpError, requireAdmin, issueInvitation, currentInviteUrl, inviteUrl } from '../auth';
import { deepMerge, loadEvent, presentationOf, secretOf, setStage, settingsOf, updateSettings } from '../eventService';
import { advancePhase, isFinishBy, endRace, extendPhase, pauseRace, racePublic, relockDestination, resetRace, resumeRace, startRace, unlockDestination } from '../race';
import { allocate, poolStatus, replaceQuestion } from '../questionsService';
import { audit } from '../audit';
import { signedMediaUrl } from '../crypto';
import { codeEvents, normaliseCode } from './join';
import { notifyAdmins, notifyEvent, notifyTeam, notifyParticipant, onlineParticipantIds, refreshParticipantRooms, emitToEvent, emitToAdmins } from '../realtime';
import { COMPLETED_ASSIGNMENT, STAGE_KEYS, stageAtLeast, type StageKey } from '../../shared/constants';
import { validatePool } from '../../shared/questions';
import { READINESS_ITEMS } from '../seedData';
import { storageHealth } from '../storage';
import { slotsOf } from '../submissions';

export const adminRouter = express.Router();

export async function actx(req: express.Request) {
  const auth = requireAdmin(req);
  const e = await loadEvent(auth.eventId);
  return { auth, admin: auth.admin, eventId: e.id, e, actor: auth.actor };
}
export function baseUrl(req: express.Request) {
  return `${req.protocol}://${req.get('host')}`;
}

// ───────────────────────────── Events ─────────────────────────────

adminRouter.get('/me', async (req, res) => {
  const { admin, e } = await actx(req);
  res.json({ admin, event: { id: e.id, name: e.name, isTest: e.isTest, isPrimary: e.isPrimary, stage: e.stage } });
});

adminRouter.get('/events', async (req, res) => {
  requireAdmin(req);
  const events = await prisma.event.findMany({ orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] });
  res.json({ events: events.map((e) => ({ id: e.id, name: e.name, slug: e.slug, isTest: e.isTest, isPrimary: e.isPrimary, stage: e.stage })) });
});

adminRouter.post('/events/select', async (req, res) => {
  const auth = requireAdmin(req);
  const { eventId } = z.object({ eventId: z.string() }).parse(req.body);
  await loadEvent(eventId);
  await prisma.session.update({ where: { id: auth.sessionId }, data: { eventId } });
  res.json({ ok: true });
});

// ───────────────────────────── Overview ─────────────────────────────

adminRouter.get('/overview', async (req, res) => {
  const { e, eventId } = await actx(req);
  const s = settingsOf(e);
  const now = new Date();
  const [teams, participants, race, pendingBonus, mainSubs, scores, judges, criteria, orders, nextItems, timedOut, dupes, late] = await Promise.all([
    prisma.team.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' }, include: { members: { where: { active: true } }, captain: true, assignments: true } }),
    prisma.participant.count({ where: { eventId, active: true } }),
    racePublic(eventId),
    prisma.submission.count({ where: { eventId, status: 'SUBMITTED', challenge: { kind: 'BONUS' } } }),
    prisma.submission.findMany({ where: { eventId, status: 'SUBMITTED', challenge: { kind: 'MAIN' } }, select: { teamId: true, challengeId: true } }),
    prisma.judgeScore.findMany({ where: { eventId }, select: { teamId: true, challengeId: true, adminId: true } }),
    prisma.adminUser.count({ where: { isJudge: true } }),
    prisma.scoringCriterion.count({ where: { eventId } }),
    prisma.drinkOrder.count({ where: { eventId } }),
    prisma.itineraryItem.findMany({ where: { eventId, startsAt: { gte: new Date(now.getTime() - 15 * 60_000) } }, orderBy: { startsAt: 'asc' }, take: 3 }),
    prisma.teamChallengeAssignment.findMany({ where: { eventId, status: 'TIMED_OUT' }, include: { team: true, challenge: true } }),
    prisma.submission.findMany({ where: { eventId, duplicateFlag: true, status: { notIn: ['DRAFT', 'SUPERSEDED'] } }, include: { team: true, challenge: true } }),
    prisma.submission.findMany({ where: { eventId, isLate: true, status: 'SUBMITTED', challenge: { kind: 'MAIN' } }, include: { team: true, challenge: true } }),
  ]);
  const online = new Set(onlineParticipantIds(eventId));
  const fullyJudged = (teamId: string, challengeId: string) => {
    const byJudge = new Map<string, number>();
    for (const x of scores) if (x.teamId === teamId && x.challengeId === challengeId) byJudge.set(x.adminId, (byJudge.get(x.adminId) ?? 0) + 1);
    return judges > 0 && [...byJudge.values()].some((n) => n >= criteria); // one judge's full scores count
  };
  res.json({
    event: { id: e.id, name: e.name, stage: e.stage, paused: e.paused, pausedMessage: e.pausedMessage, isTest: e.isTest, startsAt: e.startsAt, resultsLockedAt: e.resultsLockedAt, resultsRevealAt: e.resultsRevealAt, teamRevealAt: e.teamRevealAt },
    race,
    connected: { count: online.size, total: participants },
    teams: teams.map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      selfieUrl: signedMediaUrl(t.selfieMediaId),
      captain: t.captain?.name ?? null,
      online: t.members.filter((m) => online.has(m.id)).length,
      members: t.members.length,
      readiness: { revealed: stageAtLeast(e.stage, 'TEAM_REVEAL'), captain: Boolean(t.captainId), selfie: Boolean(t.selfieMediaId), ready: t.readyOverride || (Boolean(t.captainId) && Boolean(t.selfieMediaId)), override: t.readyOverride },
      completed: t.assignments.filter((a) => COMPLETED_ASSIGNMENT.has(a.status)).length,
      destinationUnlocked: Boolean(t.destinationUnlockedAt),
      onOurWay: Boolean(t.onOurWayAt),
      arrived: Boolean(t.arrivedAt),
    })),
    outstanding: {
      bonusPending: pendingBonus,
      judgingPending: mainSubs.filter((x) => !fullyJudged(x.teamId, x.challengeId)).length,
      timedOut: timedOut.map((a) => ({ id: a.id, team: a.team.name, challenge: a.challenge.title, round: a.round })),
      duplicates: dupes.map((d) => ({ id: d.id, team: d.team.name, challenge: d.challenge.title })),
      lateMain: late.map((d) => ({ id: d.id, team: d.team.name, challenge: d.challenge.title, assignmentId: d.assignmentId })),
    },
    drinks: { enabled: s.features.drinks, orders, total: participants, locked: s.drinks.ordersLocked },
    upcoming: nextItems.map((i) => ({ id: i.id, title: i.title, startsAt: i.startsAt, timeLabel: i.timeLabel })),
  });
});

// ───────────────────────────── Stage & controls ─────────────────────────────

adminRouter.post('/stage', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const { stage, reason } = z.object({ stage: z.enum(STAGE_KEYS as [StageKey, ...StageKey[]]), reason: z.string().max(300).optional() }).parse(req.body);
  await setStage(eventId, stage, actor, reason);
  res.json({ ok: true });
});

adminRouter.post('/pause', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const { paused, message } = z.object({ paused: z.boolean(), message: z.string().max(200).optional() }).parse(req.body);
  await prisma.event.update({ where: { id: eventId }, data: { paused, pausedMessage: message ?? null } });
  await audit(actor, eventId, paused ? 'event.pause' : 'event.resume', 'Event', eventId, { message });
  notifyEvent(eventId, ['state']);
  res.json({ ok: true });
});

adminRouter.post('/reveal-teams', async (req, res) => {
  const { e, eventId, actor } = await actx(req);
  const unassigned = await prisma.participant.count({ where: { eventId, active: true, teamId: null } });
  if (unassigned > 0) throw new HttpError(409, `${unassigned} participant(s) have no team yet.`);
  if (stageAtLeast(e.stage, 'TEAM_REVEAL')) {
    // Replay on screens only — allocation is already public.
    emitToEvent(eventId, 'reveal', { replay: true });
  } else {
    await setStage(eventId, 'TEAM_REVEAL', actor, 'Team reveal triggered');
    emitToEvent(eventId, 'reveal', { replay: false });
  }
  const pres = presentationOf(e);
  await prisma.event.update({ where: { id: eventId }, data: { presentation: { ...pres, screen: 'reveal', revealNonce: Date.now() } as never } });
  emitToAdmins(eventId, 'presentation', {});
  notifyAdmins(eventId, ['presentation']);
  res.json({ ok: true });
});

adminRouter.post('/race/:action', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const action = String(req.params.action);
  switch (action) {
    case 'start': await startRace(eventId, actor); break;
    case 'pause': await pauseRace(eventId, actor); break;
    case 'resume': await resumeRace(eventId, actor); break;
    case 'advance': await advancePhase(eventId, actor); break;
    case 'end': await endRace(eventId, actor); break;
    case 'reset': await resetRace(eventId, actor); break;
    case 'extend': {
      const { minutes } = z.object({ minutes: z.number().min(-30).max(60) }).parse(req.body);
      await extendPhase(eventId, actor, minutes);
      break;
    }
    default: throw new HttpError(404, 'Unknown race action');
  }
  res.json({ ok: true, race: await racePublic(eventId) });
});

adminRouter.post('/destination/unlock', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const { teamIds } = z.object({ teamIds: z.union([z.literal('all'), z.array(z.string())]) }).parse(req.body);
  const n = await unlockDestination(eventId, teamIds, actor, 'Manual unlock');
  res.json({ ok: true, unlocked: n });
});
adminRouter.post('/destination/relock', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const { teamId } = z.object({ teamId: z.string() }).parse(req.body);
  await relockDestination(eventId, teamId, actor);
  res.json({ ok: true });
});

// ───────────────────────────── Settings ─────────────────────────────

adminRouter.get('/settings', async (req, res) => {
  const { e } = await actx(req);
  const s = settingsOf(e);
  const sec = secretOf(e);
  res.json({
    event: { id: e.id, name: e.name, startsAt: e.startsAt, timezone: e.timezone, isTest: e.isTest, stage: e.stage },
    settings: s,
    secret: sec,
    media: {
      logoUrl: signedMediaUrl(s.branding.logoMediaId),
      heroUrl: signedMediaUrl(s.branding.heroMediaId),
      trophyUrl: signedMediaUrl(s.branding.trophyMediaId),
      venuePhotoUrl: signedMediaUrl(sec.photoMediaId),
    },
  });
});

adminRouter.put('/settings', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const patch = z.record(z.string(), z.unknown()).parse(req.body);
  delete patch.readiness;
  const access = patch.access as { code?: unknown } | undefined;
  if (access && typeof access.code === 'string') {
    const code = normaliseCode(access.code);
    if (code.length < 4) throw new HttpError(400, 'Use at least 4 letters or numbers for the event code.');
    const clash = (await codeEvents()).find(({ e, s }) => e.id !== eventId && normaliseCode(s.access.code) === code);
    if (clash) throw new HttpError(409, `“${code}” is already the code for ${clash.e.name}. Pick another.`);
    access.code = code;
  }
  const raceNow = await prisma.raceState.findUnique({ where: { eventId } });
  const newFinish = (patch.race as { finishBy?: unknown } | undefined)?.finishBy;
  if (newFinish !== undefined && (raceNow?.status === 'ACTIVE' || raceNow?.status === 'PAUSED') && String(newFinish ?? '').trim() !== String(settingsOf(await loadEvent(eventId)).race.finishBy ?? '').trim()) {
    throw new HttpError(409, 'The race is running — use Extend on the race controls to change the finish time.');
  }
  const merged = await updateSettings(eventId, patch);
  await audit(actor, eventId, 'settings.update', 'Event', eventId, patch);
  notifyEvent(eventId, ['state', 'home', 'race', 'drinks', 'gallery']);
  notifyAdmins(eventId, ['settings', 'admin']);
  res.json({ settings: merged });
});

adminRouter.put('/secret', async (req, res) => {
  const { e, eventId, actor } = await actx(req);
  const patch = z.record(z.string(), z.unknown()).parse(req.body);
  const merged = deepMerge(secretOf(e), patch);
  await prisma.event.update({ where: { id: eventId }, data: { secret: merged as never } });
  await audit(actor, eventId, 'secret.update', 'Event', eventId, patch);
  notifyEvent(eventId, ['destination']);
  notifyAdmins(eventId, ['settings', 'readiness']);
  res.json({ secret: merged });
});

adminRouter.put('/event', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const body = z.object({ name: z.string().min(1).max(100).optional(), startsAt: z.string().datetime({ offset: true }).optional(), timezone: z.string().max(60).optional() }).parse(req.body);
  await prisma.event.update({ where: { id: eventId }, data: { ...body, startsAt: body.startsAt ? new Date(body.startsAt) : undefined } });
  await audit(actor, eventId, 'event.update', 'Event', eventId, body);
  notifyEvent(eventId, ['state', 'home']);
  res.json({ ok: true });
});

// ───────────────────────────── Readiness ─────────────────────────────

adminRouter.get('/readiness', async (req, res) => {
  const { e, eventId } = await actx(req);
  const s = settingsOf(e);
  const sec = secretOf(e);
  const [abbey, menuItems, questions, teams, storage] = await Promise.all([
    prisma.challenge.findFirst({ where: { eventId, code: 'B01' } }),
    prisma.drinkMenuItem.count({ where: { eventId } }),
    prisma.question.findMany({ where: { eventId } }),
    prisma.team.count({ where: { eventId } }),
    storageHealth(),
  ]);
  const flaggedUnreviewed = questions.filter((q) => q.flagged && !q.approved && q.active).length;
  const pool = validatePool(questions, s.questions.perCategory, teams, s.questions.replacementBuffer);
  const auto: Record<string, { ok: boolean; detail: string }> = {
    logo: { ok: Boolean(s.branding.logoMediaId), detail: s.branding.logoMediaId ? 'Uploaded' : 'Using the WNDRR wordmark from Tuesday — upload the approved file to confirm' },
    hero: { ok: Boolean(s.branding.heroMediaId), detail: s.branding.heroMediaId ? 'Uploaded' : 'No hero photo yet (participants see a dark textured placeholder)' },
    trophy: { ok: Boolean(s.branding.trophyMediaId), detail: s.branding.trophyMediaId ? 'Uploaded' : 'Not uploaded' },
    abbey: { ok: Boolean(abbey?.referenceMediaId), detail: abbey?.referenceMediaId ? 'Uploaded' : 'Upload on Challenges → B01' },
    venue: { ok: sec.verified, detail: sec.verified ? 'Marked verified' : 'Not marked verified (Settings → Secret destination)' },
    menu: { ok: menuItems > 0, detail: `${menuItems} drinks on the menu` },
    questions: { ok: pool.ok && flaggedUnreviewed === 0, detail: pool.ok ? `${pool.eligible} eligible questions${flaggedUnreviewed ? `, ${flaggedUnreviewed} flagged still active without approval` : ''}` : pool.messages.join('; ') },
    storage: { ok: storage.ok, detail: storage.detail },
  };
  res.json({
    items: READINESS_ITEMS.map((i) => ({ ...i, manual: s.readiness[i.key] ?? { done: false }, auto: i.auto ? auto[i.auto] : null })),
  });
});

adminRouter.put('/readiness/:key', async (req, res) => {
  const { e, eventId, actor } = await actx(req);
  const body = z.object({ done: z.boolean(), note: z.string().max(300).optional() }).parse(req.body);
  const s = settingsOf(e);
  s.readiness[String(req.params.key)] = { done: body.done, note: body.note, by: actor.name, at: new Date().toISOString() };
  await prisma.event.update({ where: { id: eventId }, data: { settings: s as never } });
  await audit(actor, eventId, 'readiness.update', 'Event', eventId, { key: String(req.params.key), done: body.done });
  notifyAdmins(eventId, ['readiness']);
  res.json({ ok: true });
});

// ───────────────────────────── Itinerary ─────────────────────────────

const itinSchema = z.object({
  startsAt: z.string().datetime({ offset: true }).nullable().optional(),
  endsAt: z.string().datetime({ offset: true }).nullable().optional(),
  timeLabel: z.string().max(60).nullable().optional(),
  title: z.string().min(1).max(120),
  description: z.string().max(1000).nullable().optional(),
  locationName: z.string().max(120).nullable().optional(),
  address: z.string().max(300).nullable().optional(),
  directionsUrl: z.string().max(1000).nullable().optional(),
  visibility: z.enum(['PUBLIC', 'HIDDEN']).optional(),
  isSecret: z.boolean().optional(),
  provisional: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});
const toItin = (b: z.infer<typeof itinSchema>) => ({
  ...b,
  startsAt: b.startsAt === undefined ? undefined : b.startsAt ? new Date(b.startsAt) : null,
  endsAt: b.endsAt === undefined ? undefined : b.endsAt ? new Date(b.endsAt) : null,
});

adminRouter.get('/itinerary', async (req, res) => {
  const { eventId } = await actx(req);
  res.json({ items: await prisma.itineraryItem.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' } }) });
});
adminRouter.post('/itinerary', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const b = itinSchema.parse(req.body);
  const max = await prisma.itineraryItem.aggregate({ where: { eventId }, _max: { sortOrder: true } });
  const item = await prisma.itineraryItem.create({ data: { eventId, ...toItin(b), sortOrder: b.sortOrder ?? (max._max.sortOrder ?? 0) + 1 } as never });
  await audit(actor, eventId, 'itinerary.create', 'ItineraryItem', item.id, b);
  notifyEvent(eventId, ['itinerary', 'home']);
  res.json({ item });
});
adminRouter.put('/itinerary/:id', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const b = itinSchema.partial().parse(req.body);
  const item = await prisma.itineraryItem.update({ where: { id: String(req.params.id), eventId }, data: toItin(b as never) as never });
  await audit(actor, eventId, 'itinerary.update', 'ItineraryItem', item.id, b);
  notifyEvent(eventId, ['itinerary', 'home']);
  res.json({ item });
});
adminRouter.delete('/itinerary/:id', async (req, res) => {
  const { eventId, actor } = await actx(req);
  await prisma.itineraryItem.delete({ where: { id: String(req.params.id), eventId } });
  await audit(actor, eventId, 'itinerary.delete', 'ItineraryItem', String(req.params.id));
  notifyEvent(eventId, ['itinerary', 'home']);
  res.json({ ok: true });
});

// ───────────────────────────── Teams & participants ─────────────────────────────

adminRouter.get('/teams', async (req, res) => {
  const { eventId, e } = await actx(req);
  const access = settingsOf(e).access;
  const base = baseUrl(req);
  const [teams, people, sessions] = await Promise.all([
    prisma.team.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' } }),
    prisma.participant.findMany({ where: { eventId }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], include: { invitations: { where: { revokedAt: null }, orderBy: { createdAt: 'desc' }, take: 1 } } }),
    prisma.session.groupBy({ by: ['participantId'], where: { participantId: { not: null }, participant: { eventId }, expiresAt: { gt: new Date() } }, _max: { lastSeenAt: true }, _count: { _all: true } }),
  ]);
  const online = new Set(onlineParticipantIds(eventId));
  const lastSeen = new Map(sessions.map((s) => [s.participantId, s._max.lastSeenAt]));
  const devices = new Map(sessions.map((s) => [s.participantId, s._count._all]));
  res.json({
    access: { nameLogin: access.nameLogin, code: access.code, joinUrl: `${base}/` },
    teams: teams.map((t) => ({ ...t, selfieUrl: signedMediaUrl(t.selfieMediaId) })),
    participants: await Promise.all(
      people.map(async (p) => ({
        id: p.id,
        name: p.name,
        teamId: p.teamId,
        active: p.active,
        sortOrder: p.sortOrder,
        online: online.has(p.id),
        lastSeenAt: lastSeen.get(p.id) ?? null,
        devices: devices.get(p.id) ?? 0,
        invite: p.invitations[0] ? { createdAt: p.invitations[0].createdAt, lastUsedAt: p.invitations[0].lastUsedAt, useCount: p.invitations[0].useCount, url: await currentInviteUrl(p.id, base) } : null,
      })),
    ),
  });
});

adminRouter.put('/teams/:id', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const b = z.object({
    name: z.string().min(1).max(40).optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    tagline: z.string().max(120).nullable().optional(),
    readyOverride: z.boolean().optional(),
    captainId: z.string().nullable().optional(),
    eta: z.string().max(60).nullable().optional(),
    arrived: z.boolean().optional(),
    onOurWay: z.boolean().optional(),
  }).parse(req.body);
  const team = await prisma.team.findUnique({ where: { id: String(req.params.id) } });
  if (!team || team.eventId !== eventId) throw new HttpError(404, 'Team not found');
  if (b.captainId) {
    const p = await prisma.participant.findUnique({ where: { id: b.captainId } });
    if (!p || p.teamId !== team.id) throw new HttpError(400, 'Captain must be on this team.');
  }
  const { arrived, onOurWay, ...rest } = b;
  await prisma.team.update({
    where: { id: team.id },
    data: {
      ...rest,
      captainConfirmedAt: b.captainId !== undefined ? (b.captainId ? new Date() : null) : undefined,
      arrivedAt: arrived === undefined ? undefined : arrived ? new Date() : null,
      onOurWayAt: onOurWay === undefined ? undefined : onOurWay ? team.onOurWayAt ?? new Date() : null,
    },
  });
  await audit(actor, eventId, 'team.update', 'Team', team.id, b);
  notifyEvent(eventId, ['team', 'tracker', 'state']);
  notifyTeam(team.id, ['race', 'destination']);
  notifyAdmins(eventId, ['teams', 'arrivals', 'admin']);
  res.json({ ok: true });
});

adminRouter.post('/participants', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const b = z.object({ name: z.string().min(1).max(60), teamId: z.string().nullable().optional() }).parse(req.body);
  const max = await prisma.participant.aggregate({ where: { eventId }, _max: { sortOrder: true } });
  const p = await prisma.participant.create({ data: { eventId, name: b.name.trim(), teamId: b.teamId ?? null, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
  await issueInvitation(p.id);
  await audit(actor, eventId, 'participant.create', 'Participant', p.id, b);
  notifyEvent(eventId, ['team', 'tracker']);
  notifyAdmins(eventId, ['teams']);
  res.json({ participant: p });
});

adminRouter.put('/participants/:id', async (req, res) => {
  const { e, eventId, actor } = await actx(req);
  const b = z.object({ name: z.string().min(1).max(60).optional(), teamId: z.string().nullable().optional(), active: z.boolean().optional(), sortOrder: z.number().int().optional() }).parse(req.body);
  const p = await prisma.participant.findUnique({ where: { id: String(req.params.id) } });
  if (!p || p.eventId !== eventId) throw new HttpError(404, 'Participant not found');
  if (b.teamId !== undefined && b.teamId !== p.teamId) {
    if (b.teamId) {
      const t = await prisma.team.findUnique({ where: { id: b.teamId } });
      if (!t || t.eventId !== eventId) throw new HttpError(400, 'Unknown team');
    }
    if (stageAtLeast(e.stage, 'TEAM_REVEAL')) await audit(actor, eventId, 'participant.team-change-after-reveal', 'Participant', p.id, { from: p.teamId, to: b.teamId });
    // A captain who moves teams stops being captain.
    await prisma.team.updateMany({ where: { captainId: p.id }, data: { captainId: null, captainConfirmedAt: null } });
  }
  if (b.active === false) await prisma.team.updateMany({ where: { captainId: p.id }, data: { captainId: null, captainConfirmedAt: null } });
  const updated = await prisma.participant.update({ where: { id: p.id }, data: { ...b, name: b.name?.trim() } });
  await audit(actor, eventId, 'participant.update', 'Participant', p.id, b);
  if (b.teamId !== undefined) await refreshParticipantRooms(eventId, { [p.id]: updated.teamId });
  notifyEvent(eventId, ['team', 'tracker', 'state']);
  notifyAdmins(eventId, ['teams']);
  res.json({ participant: updated });
});

adminRouter.delete('/participants/:id', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const p = await prisma.participant.findUnique({ where: { id: String(req.params.id) }, include: { submissions: { take: 1 } } });
  if (!p || p.eventId !== eventId) throw new HttpError(404, 'Participant not found');
  if (p.submissions.length) throw new HttpError(409, 'This person has submissions — deactivate them instead.');
  await prisma.team.updateMany({ where: { captainId: p.id }, data: { captainId: null } });
  await prisma.participant.delete({ where: { id: p.id } });
  await audit(actor, eventId, 'participant.delete', 'Participant', p.id, { name: p.name });
  notifyEvent(eventId, ['team', 'tracker']);
  notifyAdmins(eventId, ['teams']);
  res.json({ ok: true });
});

adminRouter.post('/participants/:id/invite', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const p = await prisma.participant.findUnique({ where: { id: String(req.params.id) } });
  if (!p || p.eventId !== eventId) throw new HttpError(404, 'Participant not found');
  const token = await issueInvitation(p.id);
  await audit(actor, eventId, 'invite.regenerate', 'Participant', p.id);
  res.json({ url: inviteUrl(token, baseUrl(req)) });
});

adminRouter.post('/participants/:id/revoke', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const p = await prisma.participant.findUnique({ where: { id: String(req.params.id) } });
  if (!p || p.eventId !== eventId) throw new HttpError(404, 'Participant not found');
  const { signOut } = z.object({ signOut: z.boolean().default(true) }).parse(req.body ?? {});
  await prisma.participantInvitation.updateMany({ where: { participantId: p.id, revokedAt: null }, data: { revokedAt: new Date() } });
  if (signOut) await prisma.session.deleteMany({ where: { participantId: p.id } });
  await audit(actor, eventId, 'invite.revoke', 'Participant', p.id, { signOut });
  res.json({ ok: true });
});

/** Sign this person out everywhere so their name can be claimed again (e.g. they switched phones). */
adminRouter.post('/participants/:id/release', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const p = await prisma.participant.findUnique({ where: { id: String(req.params.id) } });
  if (!p || p.eventId !== eventId) throw new HttpError(404, 'Participant not found');
  const { count } = await prisma.session.deleteMany({ where: { participantId: p.id } });
  await audit(actor, eventId, 'participant.release', 'Participant', p.id, { name: p.name, sessions: count });
  notifyParticipant(p.id, ['state']); // their open app refetches, gets 401 and returns to sign-in
  notifyAdmins(eventId, ['teams', 'admin']);
  res.json({ ok: true, signedOut: count });
});

// ───────────────────────────── Race board (assignments) ─────────────────────────────

adminRouter.get('/race', async (req, res) => {
  const { eventId, e } = await actx(req);
  const s = settingsOf(e);
  const [race, teams, challenges, assignments, subs] = await Promise.all([
    racePublic(eventId),
    prisma.team.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' } }),
    prisma.challenge.findMany({ where: { eventId, kind: 'MAIN' }, orderBy: { sortOrder: 'asc' } }),
    prisma.teamChallengeAssignment.findMany({ where: { eventId }, orderBy: { round: 'asc' } }),
    prisma.submission.findMany({
      where: { eventId, challenge: { kind: 'MAIN' }, status: { notIn: ['DRAFT', 'SUPERSEDED'] } },
      include: { media: { include: { media: true } } },
      orderBy: { submittedAt: 'desc' },
    }),
  ]);
  res.json({
    race,
    rounds: s.race.rounds,
    teams: teams.map((t) => ({ id: t.id, name: t.name, color: t.color })),
    challenges: challenges.map((c) => ({ id: c.id, code: c.code, title: c.title })),
    assignments: assignments.map((a) => {
      const sub = subs.find((x) => x.teamId === a.teamId && x.challengeId === a.challengeId);
      return {
        ...a,
        submission: sub ? { id: sub.id, status: sub.status, submittedAt: sub.submittedAt, isLate: sub.isLate, duplicateFlag: sub.duplicateFlag, fields: sub.fields, media: sub.media.map((m) => ({ slotKey: m.slotKey, kind: m.media.kind, url: signedMediaUrl(m.media.id) })) } : null,
      };
    }),
  });
});

adminRouter.put('/assignments/:id', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const { challengeId } = z.object({ challengeId: z.string() }).parse(req.body);
  const a = await prisma.teamChallengeAssignment.findUnique({ where: { id: String(req.params.id) } });
  if (!a || a.eventId !== eventId) throw new HttpError(404, 'Assignment not found');
  if (a.status !== 'LOCKED') throw new HttpError(409, 'Only locked (future) rounds can be changed.');
  const other = await prisma.teamChallengeAssignment.findUnique({ where: { teamId_challengeId: { teamId: a.teamId, challengeId } } });
  await prisma.$transaction(async (tx) => {
    if (other && other.id !== a.id) {
      if (other.status !== 'LOCKED') throw new HttpError(409, 'That challenge is already active/done for this team in another round.');
      // Swap the two rounds' challenges (temporary placeholder avoids the unique constraint).
      await tx.teamChallengeAssignment.update({ where: { id: other.id }, data: { round: -other.round } });
      await tx.teamChallengeAssignment.update({ where: { id: a.id }, data: { round: other.round } });
      await tx.teamChallengeAssignment.update({ where: { id: other.id }, data: { round: a.round } });
    } else {
      await tx.teamChallengeAssignment.update({ where: { id: a.id }, data: { challengeId } });
    }
  });
  await audit(actor, eventId, 'rotation.update', 'TeamChallengeAssignment', a.id, { challengeId });
  notifyAdmins(eventId, ['race-admin']);
  res.json({ ok: true });
});

adminRouter.post('/assignments/:id/action', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const { action, reason } = z.object({ action: z.enum(['MARK_COMPLETE', 'MARK_INCOMPLETE', 'ACCEPT_LATE', 'REOPEN']), reason: z.string().max(300).optional() }).parse(req.body);
  const a = await prisma.teamChallengeAssignment.findUnique({ where: { id: String(req.params.id) }, include: { team: true, challenge: true } });
  if (!a || a.eventId !== eventId) throw new HttpError(404, 'Assignment not found');
  if (action !== 'REOPEN' && action !== 'ACCEPT_LATE' && !reason?.trim()) throw new HttpError(400, 'Record a reason for the override.');
  const now = new Date();
  const data: Record<string, unknown> = { resolvedReason: reason ?? null, resolvedBy: actor.name };
  if (action === 'MARK_COMPLETE') Object.assign(data, { status: 'COMPLETE_OVERRIDE', completedAt: a.completedAt ?? now });
  if (action === 'MARK_INCOMPLETE') Object.assign(data, { status: 'INCOMPLETE' });
  if (action === 'ACCEPT_LATE') {
    const sub = await prisma.submission.findFirst({ where: { assignmentId: a.id, status: 'SUBMITTED' } });
    if (!sub) throw new HttpError(409, 'There is no submission to accept yet.');
    Object.assign(data, { status: 'SUBMITTED', isLate: true, completedAt: sub.submittedAt ?? now });
  }
  if (action === 'REOPEN') {
    const race = await prisma.raceState.findUnique({ where: { eventId } });
    const oneClock = isFinishBy(settingsOf(await loadEvent(eventId))) && (race?.status === 'ACTIVE' || race?.status === 'PAUSED');
    const live = race?.phase === 'CHALLENGE' && (oneClock || race.round === a.round) && race.phaseEndsAt;
    Object.assign(data, { status: live ? 'ACTIVE' : 'TIMED_OUT', deadlineAt: live ? race!.phaseEndsAt : a.deadlineAt, resolvedReason: null, resolvedBy: null });
  }
  await prisma.teamChallengeAssignment.update({ where: { id: a.id }, data });
  await audit(actor, eventId, `assignment.${action.toLowerCase()}`, 'TeamChallengeAssignment', a.id, { team: a.team.name, challenge: a.challenge.title, reason });
  notifyEvent(eventId, ['tracker']);
  notifyTeam(a.teamId, ['race']);
  notifyAdmins(eventId, ['race-admin', 'admin', 'leaderboard', 'judging']);
  res.json({ ok: true });
});

// ───────────────────────────── Challenges ─────────────────────────────

const slotSchema = z.object({
  key: z.string().regex(/^[a-z0-9_]+$/),
  label: z.string().min(1).max(120),
  kind: z.enum(['image', 'video', 'media', 'url', 'text']),
  required: z.boolean(),
  help: z.string().max(200).optional(),
  validate: z.literal('instagram').optional(),
  multiline: z.boolean().optional(),
});
const challengeSchema = z.object({
  title: z.string().min(1).max(80),
  tagline: z.string().max(120).nullable(),
  description: z.string().max(300).nullable(),
  instructions: z.string().max(4000).nullable(),
  requirements: z.array(z.string().max(300)).max(20),
  hints: z.array(z.string().max(300)).max(20),
  slots: z.array(slotSchema).min(1).max(6),
  points: z.number().int().min(0).max(1000),
  scoring: z.enum(['NONE', 'JUDGED', 'FIXED', 'STREET_SMART']),
  submissionLabel: z.string().max(60).nullable(),
  requiresConsent: z.boolean(),
  consentText: z.string().max(500).nullable(),
  referenceMediaId: z.string().nullable(),
  referenceLabel: z.string().max(120).nullable(),
  externalLink: z.string().max(500).nullable(),
  externalLinkLabel: z.string().max(60).nullable(),
  active: z.boolean(),
  sortOrder: z.number().int(),
}).partial();

adminRouter.get('/challenges', async (req, res) => {
  const { eventId } = await actx(req);
  const list = await prisma.challenge.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' }, include: { _count: { select: { submissions: true } } } });
  res.json({ challenges: list.map((c) => ({ ...c, slots: slotsOf(c), referenceUrl: signedMediaUrl(c.referenceMediaId), submissionCount: c._count.submissions })) });
});

adminRouter.put('/challenges/:id', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const b = challengeSchema.parse(req.body);
  const c = await prisma.challenge.findUnique({ where: { id: String(req.params.id) } });
  if (!c || c.eventId !== eventId) throw new HttpError(404, 'Challenge not found');
  const updated = await prisma.challenge.update({ where: { id: c.id }, data: b as never });
  await audit(actor, eventId, 'challenge.update', 'Challenge', c.id, b);
  notifyEvent(eventId, ['race']);
  notifyAdmins(eventId, ['challenges', 'leaderboard']);
  res.json({ challenge: updated });
});

adminRouter.post('/challenges', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const b = challengeSchema.required({ title: true }).parse(req.body);
  const count = await prisma.challenge.count({ where: { eventId, kind: 'BONUS' } });
  let code = `B${String(count + 1).padStart(2, '0')}`;
  while (await prisma.challenge.findUnique({ where: { eventId_code: { eventId, code } } })) code = `B${Math.floor(Math.random() * 90 + 10)}`;
  const c = await prisma.challenge.create({
    data: { eventId, kind: 'BONUS', code, scoring: 'FIXED', points: 10, slots: [{ key: 'photo', label: 'Photo', kind: 'image', required: true }] as never, submissionLabel: 'Photo', sortOrder: 100 + count, ...(b as object), title: b.title } as never,
  });
  await audit(actor, eventId, 'challenge.create', 'Challenge', c.id, b);
  notifyEvent(eventId, ['race']);
  notifyAdmins(eventId, ['challenges', 'leaderboard']);
  res.json({ challenge: c });
});

adminRouter.delete('/challenges/:id', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const c = await prisma.challenge.findUnique({ where: { id: String(req.params.id) }, include: { _count: { select: { submissions: true } } } });
  if (!c || c.eventId !== eventId) throw new HttpError(404, 'Challenge not found');
  if (c.kind !== 'BONUS') throw new HttpError(409, 'Only bonus challenges can be removed. Deactivate others instead.');
  if (c._count.submissions > 0) throw new HttpError(409, 'This challenge has submissions — deactivate it instead.');
  await prisma.challenge.delete({ where: { id: c.id } });
  await audit(actor, eventId, 'challenge.delete', 'Challenge', c.id, { title: c.title });
  notifyEvent(eventId, ['race']);
  notifyAdmins(eventId, ['challenges', 'leaderboard']);
  res.json({ ok: true });
});

// ───────────────────────────── Questions ─────────────────────────────

adminRouter.get('/questions', async (req, res) => {
  const { eventId } = await actx(req);
  const [questions, assignments, teams, status] = await Promise.all([
    prisma.question.findMany({ where: { eventId }, orderBy: { number: 'asc' } }),
    prisma.questionAssignment.findMany({ where: { eventId }, include: { question: true }, orderBy: [{ slot: 'asc' }, { createdAt: 'asc' }] }),
    prisma.team.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' } }),
    poolStatus(eventId),
  ]);
  res.json({
    questions: questions.map((q) => ({ ...q, assignedTo: assignments.find((a) => a.questionId === q.id)?.teamId ?? null })),
    assignments: teams.map((t) => ({ teamId: t.id, teamName: t.name, items: assignments.filter((a) => a.teamId === t.id).map((a) => ({ id: a.id, slot: a.slot, status: a.status, text: a.question.text, category: a.question.category, replacedReason: a.replacedReason, replacedBy: a.replacedBy, replacedAt: a.replacedAt })) })),
    status,
  });
});

const questionSchema = z.object({
  text: z.string().min(5).max(300),
  category: z.enum(['CHEEKY', 'PERSONALITY', 'CREATIVE']),
  active: z.boolean(),
  flagged: z.boolean(),
  flagReason: z.string().max(100).nullable(),
  approved: z.boolean(),
  replaceable: z.boolean(),
}).partial();

adminRouter.put('/questions/:id', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const b = questionSchema.parse(req.body);
  const q = await prisma.question.update({ where: { id: String(req.params.id), eventId }, data: b });
  await audit(actor, eventId, 'question.update', 'Question', q.id, b);
  notifyAdmins(eventId, ['questions']);
  res.json({ question: q });
});
adminRouter.post('/questions', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const b = questionSchema.required({ text: true, category: true }).parse(req.body);
  const max = await prisma.question.aggregate({ where: { eventId }, _max: { number: true } });
  const q = await prisma.question.create({ data: { eventId, number: (max._max.number ?? 0) + 1, ...b } });
  await audit(actor, eventId, 'question.create', 'Question', q.id, b);
  notifyAdmins(eventId, ['questions']);
  res.json({ question: q });
});
adminRouter.post('/questions/allocate', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const { force } = z.object({ force: z.boolean().default(false) }).parse(req.body ?? {});
  res.json(await allocate(eventId, actor, { force }));
});
adminRouter.post('/questions/replace', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const { assignmentId, reason } = z.object({ assignmentId: z.string(), reason: z.string().max(200).optional() }).parse(req.body);
  const a = await prisma.questionAssignment.findUnique({ where: { id: assignmentId } });
  if (!a || a.eventId !== eventId) throw new HttpError(404, 'Not found');
  await replaceQuestion(eventId, a.teamId, a.id, reason ?? 'Replaced by admin', actor);
  res.json({ ok: true });
});

// ───────────────────────────── Scoring criteria ─────────────────────────────

adminRouter.get('/criteria', async (req, res) => {
  const { eventId } = await actx(req);
  res.json({ criteria: await prisma.scoringCriterion.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' } }) });
});
adminRouter.put('/criteria', async (req, res) => {
  const { eventId, e, actor } = await actx(req);
  if (e.resultsLockedAt) throw new HttpError(409, 'Results are locked.');
  const list = z.array(z.object({ id: z.string().optional(), key: z.string().regex(/^[a-z0-9_]+$/), label: z.string().min(1).max(60), maxPoints: z.number().int().min(1).max(1000) })).min(1).max(8).parse(req.body);
  const existing = await prisma.scoringCriterion.findMany({ where: { eventId } });
  await prisma.$transaction(async (tx) => {
    for (const ex of existing) {
      if (!list.find((l) => l.id === ex.id)) {
        const used = await tx.judgeScore.count({ where: { criterionId: ex.id } });
        if (used) throw new HttpError(409, `“${ex.label}” already has scores and can’t be removed.`);
        await tx.scoringCriterion.delete({ where: { id: ex.id } });
      }
    }
    for (const [i, l] of list.entries()) {
      if (l.id) await tx.scoringCriterion.update({ where: { id: l.id }, data: { key: l.key, label: l.label, maxPoints: l.maxPoints, sortOrder: i } });
      else await tx.scoringCriterion.create({ data: { eventId, key: l.key, label: l.label, maxPoints: l.maxPoints, sortOrder: i } });
    }
  });
  await audit(actor, eventId, 'criteria.update', 'Event', eventId, list);
  notifyAdmins(eventId, ['leaderboard', 'judging']);
  res.json({ ok: true });
});
