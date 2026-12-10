// Participant API (/api/p). Every handler enforces reveal rules server-side.
import express from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { HttpError, requireParticipant } from '../auth';
import { loadEvent, settingsOf, withLock } from '../eventService';
import { signedMediaUrl } from '../crypto';
import { racePublic, startNextEarly, revealForFinishedTeam } from '../race';
import { destinationView, itineraryView, publicEventInfo, raceView, teamCards, teamsRevealed, tracker } from '../views';
import { finalizeSubmission, startSubmission } from '../submissions';
import { replaceQuestion } from '../questionsService';
import { finalResults } from '../scoringService';
import { audit } from '../audit';
import { buildPhoneSlides, phoneDeckState } from '../presentation';
import { notifyAdmins, notifyEvent, notifyTeam } from '../realtime';
import { stageAtLeast } from '../../shared/constants';

export const participantRouter = express.Router();

async function ctx(req: express.Request) {
  const auth = requireParticipant(req);
  const e = await loadEvent(auth.eventId);
  const p = auth.participant;
  const actor = { type: 'PARTICIPANT' as const, id: p.id, name: p.name };
  // Team membership is hidden until the reveal.
  const teamId = teamsRevealed(e) ? p.teamId : null;
  return { auth, e, p, actor, teamId };
}

async function visibleAnnouncements(eventId: string, participantId: string, teamId: string | null) {
  return prisma.announcement.findMany({
    where: {
      eventId,
      OR: [{ audience: 'ALL' }, ...(teamId ? [{ audience: 'TEAM', teamId }] : []), { audience: 'PARTICIPANT', participantId }],
    },
    include: { reads: { where: { participantId } } },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
}

participantRouter.get('/state', async (req, res) => {
  const { e, p, teamId } = await ctx(req);
  const s = settingsOf(e);
  const [team, race, anns, order] = await Promise.all([
    teamId ? prisma.team.findUnique({ where: { id: teamId } }) : null,
    racePublic(e.id),
    visibleAnnouncements(e.id, p.id, teamId),
    prisma.drinkOrder.findUnique({ where: { participantId: p.id } }),
  ]);
  res.json({
    event: publicEventInfo(e),
    me: { id: p.id, name: p.name, teamId, isCaptain: Boolean(team && team.captainId === p.id) },
    team: team
      ? { id: team.id, name: team.name, color: team.color, captainId: team.captainId, hasSelfie: Boolean(team.selfieMediaId), selfieUrl: signedMediaUrl(team.selfieMediaId), destinationUnlocked: Boolean(team.destinationUnlockedAt), onOurWay: Boolean(team.onOurWayAt), arrived: Boolean(team.arrivedAt), readyOverride: team.readyOverride }
      : null,
    race,
    unread: anns.filter((a) => a.reads.length === 0).length,
    drinks: { enabled: s.features.drinks, locked: s.drinks.ordersLocked, ordered: Boolean(order) },
    deck: phoneDeckState(e),
    serverTime: new Date().toISOString(),
  });
});

participantRouter.get('/home', async (req, res) => {
  const { e, p, teamId } = await ctx(req);
  const anns = await visibleAnnouncements(e.id, p.id, teamId);
  res.json({
    announcements: anns.filter((a) => a.showOnHome).slice(0, 5).map((a) => ({ id: a.id, title: a.title, body: a.body, createdAt: a.createdAt, read: a.reads.length > 0 })),
    itinerary: await itineraryView(e, teamId),
  });
});

participantRouter.get('/teams', async (req, res) => {
  const { e } = await ctx(req);
  res.json({ revealed: teamsRevealed(e), teamRevealAt: e.teamRevealAt, teams: await teamCards(e) });
});

/** Names only (no allocations) for the shuffle animation, served only once the reveal has begun. */
participantRouter.get('/reveal', async (req, res) => {
  const { e } = await ctx(req);
  if (!teamsRevealed(e)) {
    res.json({ revealed: false });
    return;
  }
  const people = await prisma.participant.findMany({ where: { eventId: e.id, active: true }, orderBy: { sortOrder: 'asc' } });
  res.json({ revealed: true, teamRevealAt: e.teamRevealAt, names: people.map((x) => x.name), teams: await teamCards(e) });
});

participantRouter.get('/tracker', async (req, res) => {
  const { e } = await ctx(req);
  res.json({ teams: await tracker(e), race: await racePublic(e.id) });
});

participantRouter.get('/race', async (req, res) => {
  const { e, teamId } = await ctx(req);
  res.json(await raceView(e, teamId));
});

participantRouter.post('/team/captain', async (req, res) => {
  const { e, p, teamId, actor } = await ctx(req);
  if (!teamId) throw new HttpError(409, 'Teams have not been revealed yet.');
  const { captainId } = z.object({ captainId: z.string() }).parse(req.body);
  await withLock(`captain:${teamId}`, async () => {
    const candidate = await prisma.participant.findUnique({ where: { id: captainId } });
    if (!candidate || candidate.teamId !== teamId || !candidate.active) throw new HttpError(400, 'Pick someone from your own team.');
    // Only succeeds if no captain is set yet — changes after that go through Brendan or Lucy.
    const updated = await prisma.team.updateMany({ where: { id: teamId, captainId: null }, data: { captainId, captainConfirmedAt: new Date() } });
    if (updated.count === 0) throw new HttpError(409, 'Your team already has a captain. Ask Brendan or Lucy to change it.');
    await audit(actor, e.id, 'captain.confirm', 'Team', teamId, { captain: candidate.name, confirmedBy: p.name });
  });
  notifyTeam(teamId, ['team', 'state', 'race']);
  notifyAdmins(e.id, ['admin', 'teams']);
  res.json({ ok: true });
});

participantRouter.post('/race/next', async (req, res) => {
  const { e, p, teamId, actor } = await ctx(req);
  if (!teamId) throw new HttpError(409, 'Teams have not been revealed yet.');
  const team = await prisma.team.findUnique({ where: { id: teamId } });
  if (team?.captainId !== p.id) throw new HttpError(403, 'Only your captain can start the next challenge.');
  res.json(await startNextEarly(e.id, teamId, actor));
});

participantRouter.get('/presentation', async (req, res) => {
  const { e } = await ctx(req);
  const deck = phoneDeckState(e);
  if (!deck.open) return res.json({ ...deck, slides: [] });
  const s = settingsOf(e);
  res.json({ ...deck, slides: await buildPhoneSlides(e), logoUrl: signedMediaUrl(s.branding.logoMediaId), trophyUrl: signedMediaUrl(s.branding.trophyMediaId) });
});

participantRouter.post('/race/finish', async (req, res) => {
  const { e, teamId, actor } = await ctx(req);
  if (!teamId) throw new HttpError(409, 'Teams have not been revealed yet.');
  res.json(await revealForFinishedTeam(e.id, teamId, actor));
});

participantRouter.post('/submissions/start', async (req, res) => {
  const { auth, teamId } = await ctx(req);
  if (!teamId) throw new HttpError(409, 'Teams have not been revealed yet.');
  const body = z.object({ challengeId: z.string(), idempotencyKey: z.string().min(8).max(100) }).parse(req.body);
  const sub = await startSubmission(auth, body.challengeId, body.idempotencyKey);
  res.json({ id: sub.id, status: sub.status, startedAt: sub.startedAt });
});

participantRouter.post('/submissions/:id/finalize', async (req, res) => {
  const { auth, teamId } = await ctx(req);
  if (!teamId) throw new HttpError(409, 'Teams have not been revealed yet.');
  const sub = await finalizeSubmission(auth, String(req.params.id), req.body);
  res.json({ id: sub.id, status: sub.status, isLate: sub.isLate, duplicateFlag: sub.duplicateFlag });
});

participantRouter.post('/questions/:id/replace', async (req, res) => {
  const { e, teamId, actor } = await ctx(req);
  if (!teamId) throw new HttpError(409, 'No team');
  const { reason } = z.object({ reason: z.string().max(200).optional() }).parse(req.body ?? {});
  const race = await raceView(e, teamId);
  if (!race.questions.length) throw new HttpError(409, 'Your questions are not unlocked yet.');
  await replaceQuestion(e.id, teamId, String(req.params.id), reason, actor);
  res.json({ ok: true });
});

participantRouter.get('/destination', async (req, res) => {
  const { e, teamId } = await ctx(req);
  res.json(await destinationView(e, teamId));
});

participantRouter.post('/destination/on-our-way', async (req, res) => {
  const { e, p, teamId, actor } = await ctx(req);
  if (!teamId) throw new HttpError(409, 'No team');
  const team = await prisma.team.findUnique({ where: { id: teamId } });
  if (!team?.destinationUnlockedAt) throw new HttpError(409, 'Destination not unlocked yet.');
  if (team.captainId !== p.id) throw new HttpError(403, 'Only your captain can confirm.');
  const { eta } = z.object({ eta: z.string().max(60).optional() }).parse(req.body ?? {});
  await prisma.team.update({ where: { id: teamId }, data: { onOurWayAt: team.onOurWayAt ?? new Date(), eta: eta ?? team.eta } });
  await audit(actor, e.id, 'team.on-our-way', 'Team', teamId, { eta });
  notifyTeam(teamId, ['destination', 'state']);
  notifyAdmins(e.id, ['arrivals', 'admin']);
  res.json({ ok: true });
});

participantRouter.get('/itinerary', async (req, res) => {
  const { e, teamId } = await ctx(req);
  res.json({ items: await itineraryView(e, teamId), timezone: e.timezone });
});

participantRouter.get('/drinks', async (req, res) => {
  const { e, p, teamId } = await ctx(req);
  const s = settingsOf(e);
  const team = teamId ? await prisma.team.findUnique({ where: { id: teamId } }) : null;
  const available = s.features.drinks && Boolean(team?.destinationUnlockedAt);
  const order = await prisma.drinkOrder.findUnique({ where: { participantId: p.id }, include: { drinkItem: true } });
  const categories = available
    ? await prisma.drinkCategory.findMany({ where: { eventId: e.id }, orderBy: { sortOrder: 'asc' }, include: { items: { where: { available: true }, orderBy: { sortOrder: 'asc' } } } })
    : [];
  res.json({
    enabled: s.features.drinks,
    available,
    locked: s.drinks.ordersLocked,
    intro: s.drinks.intro,
    categories: categories.filter((c) => c.items.length).map((c) => ({ id: c.id, name: c.name, items: c.items.map((i) => ({ id: i.id, name: i.name, description: i.description })) })),
    order: order ? { drinkItemId: order.drinkItemId, drinkName: order.drinkItem?.name ?? null, noDrink: order.noDrink, status: order.status, updatedAt: order.updatedAt } : null,
  });
});

participantRouter.post('/drinks/order', async (req, res) => {
  const { e, p, teamId, actor } = await ctx(req);
  const s = settingsOf(e);
  const body = z.object({ drinkItemId: z.string().nullable(), noDrink: z.boolean().default(false) }).parse(req.body);
  if (!s.features.drinks) throw new HttpError(409, 'Drinks pre-ordering is not available.');
  if (s.drinks.ordersLocked) throw new HttpError(409, 'Orders are locked — ask at the bar.');
  const team = teamId ? await prisma.team.findUnique({ where: { id: teamId } }) : null;
  if (!team?.destinationUnlockedAt) throw new HttpError(409, 'Drinks open when your team unlocks the secret destination.');
  if (!body.noDrink) {
    const item = body.drinkItemId ? await prisma.drinkMenuItem.findUnique({ where: { id: body.drinkItemId } }) : null;
    if (!item || item.eventId !== e.id || !item.available) throw new HttpError(400, 'That drink is not available.');
  }
  const order = await prisma.drinkOrder.upsert({
    where: { participantId: p.id },
    create: { eventId: e.id, participantId: p.id, drinkItemId: body.noDrink ? null : body.drinkItemId, noDrink: body.noDrink },
    update: { drinkItemId: body.noDrink ? null : body.drinkItemId, noDrink: body.noDrink, status: 'RECEIVED' },
  });
  await audit(actor, e.id, 'drinks.order', 'DrinkOrder', order.id, { drinkItemId: order.drinkItemId, noDrink: order.noDrink });
  notifyAdmins(e.id, ['drinks', 'admin', 'arrivals']);
  res.json({ ok: true });
});

participantRouter.get('/announcements', async (req, res) => {
  const { e, p, teamId } = await ctx(req);
  const anns = await visibleAnnouncements(e.id, p.id, teamId);
  res.json({ announcements: anns.map((a) => ({ id: a.id, title: a.title, body: a.body, audience: a.audience, createdAt: a.createdAt, read: a.reads.length > 0 })) });
});

participantRouter.post('/announcements/read', async (req, res) => {
  const { p } = await ctx(req);
  const { ids } = z.object({ ids: z.array(z.string()).max(200) }).parse(req.body);
  await prisma.announcementRead.createMany({ data: ids.map((announcementId) => ({ announcementId, participantId: p.id })), skipDuplicates: true });
  res.json({ ok: true });
});

// ───────────────────────────── Gallery ─────────────────────────────

participantRouter.get('/gallery', async (req, res) => {
  const { e, teamId } = await ctx(req);
  const s = settingsOf(e);
  if (!s.features.gallery) {
    res.json({ enabled: false, items: [] });
    return;
  }
  const othersVisible = stageAtLeast(e.stage, s.features.galleryShowChallengeMediaFromStage as never);
  const [teams, galleryMedia, subMedia] = await Promise.all([
    prisma.team.findMany({ where: { eventId: e.id } }),
    prisma.media.findMany({ where: { eventId: e.id, purpose: 'GALLERY', status: 'STORED', hidden: false }, orderBy: { createdAt: 'desc' } }),
    teamsRevealed(e)
      ? prisma.submissionMedia.findMany({
          where: { media: { eventId: e.id, status: 'STORED', hidden: false }, submission: { status: { in: ['SUBMITTED', 'APPROVED'] } } },
          include: { media: true, submission: { include: { challenge: true } } },
        })
      : Promise.resolve([]),
  ]);
  const teamName = Object.fromEntries(teams.map((t) => [t.id, t.name]));
  // Visibility of a submission's media for this viewer.
  const canSee = (mediaTeamId: string | null, kind: string) => kind === 'SELFIE' || othersVisible || (mediaTeamId !== null && mediaTeamId === teamId);
  const subByHash = new Map<string, { teamId: string; kind: string }>();
  for (const sm of subMedia) if (sm.media.sha256) subByHash.set(sm.media.sha256, { teamId: sm.submission.teamId, kind: sm.submission.challenge.kind });

  const items: unknown[] = [];
  for (const sm of subMedia) {
    const kind = sm.submission.challenge.kind;
    if (!canSee(sm.submission.teamId, kind)) continue;
    if (kind === 'SELFIE' && teams.find((t) => t.id === sm.submission.teamId)?.selfieMediaId !== sm.media.id) continue;
    items.push({
      id: sm.media.id,
      kind: sm.media.kind,
      url: signedMediaUrl(sm.media.id),
      downloadUrl: signedMediaUrl(sm.media.id, 6 * 3600, true),
      category: kind === 'SELFIE' ? 'TEAM_SELFIE' : kind,
      teamId: sm.submission.teamId,
      teamName: teamName[sm.submission.teamId],
      caption: sm.submission.challenge.title,
      createdAt: sm.media.createdAt,
    });
  }
  for (const m of galleryMedia) {
    // A gallery upload that duplicates a challenge photo inherits that photo's visibility.
    const origin = m.sha256 ? subByHash.get(m.sha256) : undefined;
    if (origin && !canSee(origin.teamId, origin.kind)) continue;
    items.push({
      id: m.id,
      kind: m.kind,
      url: signedMediaUrl(m.id),
      downloadUrl: signedMediaUrl(m.id, 6 * 3600, true),
      category: m.galleryCategory ?? 'MEMORIES',
      teamId: m.teamId,
      teamName: m.teamId && teamsRevealed(e) ? teamName[m.teamId] : null,
      caption: m.caption,
      createdAt: m.createdAt,
    });
  }
  items.sort((a, b) => +new Date((b as { createdAt: Date }).createdAt) - +new Date((a as { createdAt: Date }).createdAt));
  res.json({ enabled: true, items, teams: teamsRevealed(e) ? teams.map((t) => ({ id: t.id, name: t.name })) : [] });
});

participantRouter.post('/gallery', async (req, res) => {
  const { e, p, actor } = await ctx(req);
  const body = z.object({ mediaId: z.string(), category: z.string().max(40).optional(), caption: z.string().max(300).optional() }).parse(req.body);
  const m = await prisma.media.findUnique({ where: { id: body.mediaId } });
  if (!m || m.uploaderParticipantId !== p.id || m.purpose !== 'GALLERY') throw new HttpError(404, 'Upload not found');
  await prisma.media.update({ where: { id: m.id }, data: { galleryCategory: body.category ?? m.galleryCategory ?? 'MEMORIES', caption: body.caption ?? m.caption } });
  await audit(actor, e.id, 'gallery.upload', 'Media', m.id);
  notifyEvent(e.id, ['gallery']);
  res.json({ ok: true });
});

participantRouter.get('/results', async (req, res) => {
  const { e } = await ctx(req);
  if (!stageAtLeast(e.stage, 'RESULTS_REVEALED') || !e.resultsRevealAt) {
    res.json({ revealed: false });
    return;
  }
  const s = settingsOf(e);
  const results = await finalResults(e.id);
  res.json({
    revealed: true,
    results: results.map((r) => ({ ...r, selfieUrl: signedMediaUrl(r.selfieMediaId), selfieMediaId: undefined })),
    prize: s.prize,
    trophyUrl: signedMediaUrl(s.branding.trophyMediaId),
  });
});
