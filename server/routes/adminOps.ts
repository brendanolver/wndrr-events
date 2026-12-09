// Admin API part 2: submissions, judging, bonus queue, leaderboard/results, drinks, arrivals,
// announcements, gallery moderation, presentation, testing/reset, audit, exports, run sheet.
import express from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { HttpError } from '../auth';
import { actx } from './admin';
import { loadEvent, presentationOf, secretOf, setStage, settingsOf, updateSettings, withLock } from '../eventService';
import { reviewBonus, slotsOf } from '../submissions';
import { finalResults, getLeaderboard, lockResults, notifyResultsRevealed, recordTieDecision, setJudgeScores, unlockResults } from '../scoringService';
import { audit } from '../audit';
import { signedMediaUrl } from '../crypto';
import { notifyAdmins, notifyEvent, notifyParticipant, notifyTeam, pushAnnouncement, emitToAdmins } from '../realtime';
import { hardDeleteMedia } from '../uploads';
import { streetSmartScore } from '../../shared/scoring';
import { DRINK_ORDER_STATUSES, DRINK_ORDER_STATUS_LABELS, STAGES } from '../../shared/constants';
import { createTestEvent, deleteTestEvent, resetTestEvent, simulate } from '../testing';
import { buildSlides } from '../presentation';
import { parseMenuText } from '../../shared/menu';

export const adminOpsRouter = express.Router();

const mediaView = (m: { id: string; kind: string; mime: string; sha256: string | null; duplicateOfId: string | null; hidden: boolean; status: string }) => ({
  id: m.id, kind: m.kind, mime: m.mime, url: signedMediaUrl(m.id), downloadUrl: signedMediaUrl(m.id, 6 * 3600, true), duplicate: Boolean(m.duplicateOfId), hidden: m.hidden, status: m.status,
});

// ───────────────────────────── Submissions ─────────────────────────────

adminOpsRouter.get('/submissions', async (req, res) => {
  const { eventId } = await actx(req);
  const kind = typeof req.query.kind === 'string' ? req.query.kind : undefined;
  const subs = await prisma.submission.findMany({
    where: { eventId, status: { not: 'DRAFT' }, ...(kind ? { challenge: { kind } } : {}) },
    include: { team: true, challenge: true, submittedBy: true, media: { include: { media: true } }, assignment: true },
    orderBy: { submittedAt: 'desc' },
  });
  res.json({
    submissions: subs.map((s) => ({
      id: s.id, status: s.status, isLate: s.isLate, duplicateFlag: s.duplicateFlag, submittedAt: s.submittedAt, fields: s.fields, consentConfirmed: s.consentConfirmed,
      includeInPresentation: s.includeInPresentation, highlight: s.highlight, reviewNote: s.reviewNote, reviewedBy: s.reviewedBy, reviewedAt: s.reviewedAt,
      proposedPoints: s.proposedPoints, awardedPoints: s.awardedPoints,
      team: { id: s.team.id, name: s.team.name, color: s.team.color, selfieUrl: signedMediaUrl(s.team.selfieMediaId) },
      challenge: { id: s.challenge.id, code: s.challenge.code, title: s.challenge.title, kind: s.challenge.kind, points: s.challenge.points, scoring: s.challenge.scoring, slots: slotsOf(s.challenge), referenceUrl: signedMediaUrl(s.challenge.referenceMediaId) },
      submittedBy: s.submittedBy?.name ?? null,
      assignment: s.assignment ? { id: s.assignment.id, status: s.assignment.status, round: s.assignment.round } : null,
      media: s.media.map((m) => ({ slotKey: m.slotKey, ...mediaView(m.media) })),
    })),
  });
});

adminOpsRouter.put('/submissions/:id', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const b = z.object({ includeInPresentation: z.boolean().optional(), highlight: z.boolean().optional() }).parse(req.body);
  const s = await prisma.submission.update({ where: { id: String(req.params.id), eventId }, data: b });
  await audit(actor, eventId, 'submission.presentation', 'Submission', s.id, b);
  notifyAdmins(eventId, ['submissions', 'presentation', 'bonus']);
  res.json({ ok: true });
});

// ───────────────────────────── Judging ─────────────────────────────

adminOpsRouter.get('/judging', async (req, res) => {
  const { eventId, admin } = await actx(req);
  const lb = await getLeaderboard(eventId);
  const subs = await prisma.submission.findMany({
    where: { eventId, challenge: { kind: 'MAIN' }, status: { in: ['SUBMITTED', 'APPROVED'] } },
    include: { media: { include: { media: true } }, challenge: true },
    orderBy: { submittedAt: 'desc' },
  });
  const assignments = await prisma.teamChallengeAssignment.findMany({ where: { eventId } });
  const items = [];
  for (const c of lb.mainChallenges) {
    for (const t of lb.teams) {
      const sub = subs.find((s) => s.teamId === t.id && s.challengeId === c.id);
      const a = assignments.find((x) => x.teamId === t.id && x.challengeId === c.id);
      const team = lb.ranked.find((r) => r.teamId === t.id)!;
      const sc = team.main[c.id];
      const byJudge: Record<string, Record<string, number>> = {};
      for (const row of lb.scores.filter((x) => x.teamId === t.id && x.challengeId === c.id)) {
        const key = lb.criteria.find((k) => k.id === row.criterionId)?.key;
        if (!key) continue;
        (byJudge[row.adminId] ??= {})[key] = row.points;
      }
      items.push({
        teamId: t.id, teamName: t.name, teamColor: t.color, challengeId: c.id, challengeTitle: c.title, challengeCode: c.code,
        round: a?.round ?? null, assignmentStatus: a?.status ?? null, assignmentId: a?.id ?? null,
        submission: sub ? { id: sub.id, submittedAt: sub.submittedAt, isLate: sub.isLate, duplicateFlag: sub.duplicateFlag, fields: sub.fields, media: sub.media.map((m) => ({ slotKey: m.slotKey, ...mediaView(m.media) })) } : null,
        status: sc.status, official: sc.official, provisional: sc.provisional, judgeTotals: sc.judgeTotals, byJudge, mine: byJudge[admin.id] ?? {},
      });
    }
  }
  res.json({ items, criteria: lb.criteria, judges: lb.judges, me: admin.id, locked: lb.locked });
});

adminOpsRouter.post('/judging/score', async (req, res) => {
  const { eventId, admin } = await actx(req);
  if (!admin.isJudge) throw new HttpError(403, 'Only judges can score.');
  await setJudgeScores(eventId, { id: admin.id, displayName: admin.displayName }, req.body);
  res.json({ ok: true });
});

// ───────────────────────────── Bonus queue ─────────────────────────────

adminOpsRouter.post('/bonus/:id/review', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const b = z.object({ action: z.enum(['APPROVE', 'REJECT', 'RESUBMIT', 'REVERSE']), reason: z.string().max(300).optional(), streetName: z.string().max(120).optional() }).parse(req.body);
  const sub = await reviewBonus(eventId, actor, String(req.params.id), b.action, { reason: b.reason, streetName: b.streetName });
  res.json({ ok: true, status: sub.status, awardedPoints: sub.awardedPoints });
});

adminOpsRouter.post('/bonus/street-smart-preview', async (req, res) => {
  await actx(req);
  const { name } = z.object({ name: z.string().max(120) }).parse(req.body);
  res.json(streetSmartScore(name));
});

// ───────────────────────────── Leaderboard & results ─────────────────────────────

adminOpsRouter.get('/leaderboard', async (req, res) => {
  const { eventId } = await actx(req);
  const lb = await getLeaderboard(eventId);
  res.json({ ...lb, teams: lb.teams.map((t) => ({ ...t, selfieUrl: signedMediaUrl(t.selfieMediaId) })) });
});

adminOpsRouter.post('/tie-decision', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const b = z.object({ teamIds: z.array(z.string()).min(2), orderedTeamIds: z.array(z.string()).min(2), reason: z.string().min(1).max(500) }).parse(req.body);
  await recordTieDecision(eventId, actor, b.teamIds, b.orderedTeamIds, b.reason);
  res.json({ ok: true });
});
adminOpsRouter.delete('/tie-decision/:id', async (req, res) => {
  const { eventId, actor, e } = await actx(req);
  if (e.resultsLockedAt) throw new HttpError(409, 'Results are locked.');
  await prisma.tieDecision.delete({ where: { id: String(req.params.id), eventId } });
  await audit(actor, eventId, 'tie.decision.delete', 'TieDecision', String(req.params.id));
  notifyAdmins(eventId, ['leaderboard']);
  res.json({ ok: true });
});

adminOpsRouter.post('/results/lock', async (req, res) => {
  const { eventId, actor } = await actx(req);
  await lockResults(eventId, actor);
  res.json({ ok: true });
});
adminOpsRouter.post('/results/unlock', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const { reason } = z.object({ reason: z.string().min(1).max(300) }).parse(req.body);
  await unlockResults(eventId, actor, reason);
  res.json({ ok: true });
});
adminOpsRouter.post('/results/reveal', async (req, res) => {
  const { eventId, actor } = await actx(req);
  await setStage(eventId, 'RESULTS_REVEALED', actor, 'Official results reveal');
  notifyResultsRevealed(eventId);
  res.json({ ok: true });
});
adminOpsRouter.get('/results', async (req, res) => {
  const { eventId } = await actx(req);
  const r = await finalResults(eventId);
  res.json({ results: r.map((x) => ({ ...x, selfieUrl: signedMediaUrl(x.selfieMediaId) })) });
});

// ───────────────────────────── Drinks ─────────────────────────────

adminOpsRouter.get('/drinks', async (req, res) => {
  const { e, eventId } = await actx(req);
  const s = settingsOf(e);
  const [categories, people, orders] = await Promise.all([
    prisma.drinkCategory.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' }, include: { items: { orderBy: { sortOrder: 'asc' } } } }),
    prisma.participant.findMany({ where: { eventId, active: true }, include: { team: true }, orderBy: { sortOrder: 'asc' } }),
    prisma.drinkOrder.findMany({ where: { eventId }, include: { drinkItem: { include: { category: true } } } }),
  ]);
  const rows = people.map((p) => {
    const o = orders.find((x) => x.participantId === p.id);
    return { participantId: p.id, name: p.name, teamId: p.teamId ?? null, team: p.team?.name ?? null, order: o ? { id: o.id, drink: o.noDrink ? 'No drink' : o.drinkItem?.name ?? '(removed item)', category: o.drinkItem?.category.name ?? null, status: o.status, updatedAt: o.updatedAt, noDrink: o.noDrink } : null };
  });
  const consolidated: Record<string, number> = {};
  for (const o of orders) {
    if (o.noDrink) continue;
    const k = o.drinkItem?.name ?? '(removed item)';
    consolidated[k] = (consolidated[k] ?? 0) + 1;
  }
  res.json({
    enabled: s.features.drinks, locked: s.drinks.ordersLocked, intro: s.drinks.intro,
    categories, rows,
    consolidated: Object.entries(consolidated).sort((a, b) => b[1] - a[1]).map(([name, qty]) => ({ name, qty })),
    totals: { orders: orders.length, drinks: orders.filter((o) => !o.noDrink).length, noDrink: orders.filter((o) => o.noDrink).length, outstanding: people.length - orders.length },
    statuses: DRINK_ORDER_STATUSES.map((k) => ({ key: k, label: DRINK_ORDER_STATUS_LABELS[k] })),
  });
});

adminOpsRouter.get('/drinks/export.csv', async (req, res) => {
  const { eventId } = await actx(req);
  const orders = await prisma.drinkOrder.findMany({ where: { eventId }, include: { participant: { include: { team: true } }, drinkItem: { include: { category: true } } } });
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Name', 'Team', 'Drink', 'Category', 'Status', 'Ordered at'].map(esc).join(',')];
  for (const o of orders) lines.push([o.participant.name, o.participant.team?.name, o.noDrink ? 'No drink' : o.drinkItem?.name, o.drinkItem?.category.name, DRINK_ORDER_STATUS_LABELS[o.status], o.updatedAt.toISOString()].map(esc).join(','));
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="drinks-orders.csv"');
  res.send(lines.join('\n'));
});

adminOpsRouter.put('/drinks/settings', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const b = z.object({ enabled: z.boolean().optional(), locked: z.boolean().optional(), intro: z.string().max(300).optional() }).parse(req.body);
  await updateSettings(eventId, { ...(b.enabled !== undefined ? { features: { drinks: b.enabled } } : {}), drinks: { ...(b.locked !== undefined ? { ordersLocked: b.locked } : {}), ...(b.intro !== undefined ? { intro: b.intro } : {}) } } as never);
  await audit(actor, eventId, 'drinks.settings', 'Event', eventId, b);
  notifyEvent(eventId, ['drinks', 'state']);
  notifyAdmins(eventId, ['drinks']);
  res.json({ ok: true });
});

adminOpsRouter.post('/drinks/categories', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const { name } = z.object({ name: z.string().min(1).max(60) }).parse(req.body);
  const max = await prisma.drinkCategory.aggregate({ where: { eventId }, _max: { sortOrder: true } });
  const c = await prisma.drinkCategory.create({ data: { eventId, name, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
  await audit(actor, eventId, 'drinks.category.create', 'DrinkCategory', c.id, { name });
  notifyAdmins(eventId, ['drinks']);
  res.json({ category: c });
});
adminOpsRouter.put('/drinks/categories/:id', async (req, res) => {
  const { eventId } = await actx(req);
  const b = z.object({ name: z.string().min(1).max(60).optional(), sortOrder: z.number().int().optional() }).parse(req.body);
  await prisma.drinkCategory.update({ where: { id: String(req.params.id), eventId }, data: b });
  notifyAdmins(eventId, ['drinks']);
  notifyEvent(eventId, ['drinks']);
  res.json({ ok: true });
});
adminOpsRouter.delete('/drinks/categories/:id', async (req, res) => {
  const { eventId, actor } = await actx(req);
  await prisma.drinkCategory.delete({ where: { id: String(req.params.id), eventId } });
  await audit(actor, eventId, 'drinks.category.delete', 'DrinkCategory', String(req.params.id));
  notifyAdmins(eventId, ['drinks']);
  notifyEvent(eventId, ['drinks']);
  res.json({ ok: true });
});
adminOpsRouter.post('/drinks/import', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const b = z.object({ text: z.string().min(1).max(20_000), replace: z.boolean().default(false) }).parse(req.body);
  const parsed = parseMenuText(b.text);
  if (!parsed.ok) throw new HttpError(400, parsed.error);
  const cats = parsed.categories;
  await withLock(`drinks-import:${eventId}`, async () => {
    if (b.replace) {
      const orders = await prisma.drinkOrder.count({ where: { eventId, drinkItemId: { not: null } } });
      if (orders) throw new HttpError(409, `${orders} drink order(s) already placed — replacing the menu would orphan them. Add to it, or edit items one by one.`);
    }
    await prisma.$transaction(async (tx) => {
      if (b.replace) await tx.drinkCategory.deleteMany({ where: { eventId } });
      const existing = await tx.drinkCategory.findMany({ where: { eventId }, include: { _count: { select: { items: true } } } });
      let sort = existing.reduce((m, c) => Math.max(m, c.sortOrder), 0);
      for (const c of cats) {
        const found = existing.find((x) => x.name.toLowerCase() === c.name.toLowerCase());
        const cat = found ?? (await tx.drinkCategory.create({ data: { eventId, name: c.name, sortOrder: ++sort } }));
        const start = found?._count.items ?? 0;
        await tx.drinkMenuItem.createMany({ data: c.items.map((it, i) => ({ eventId, categoryId: cat.id, name: it.name, description: it.description, available: true, sortOrder: start + i + 1 })) });
      }
    });
  });
  const items = cats.reduce((n, c) => n + c.items.length, 0);
  await audit(actor, eventId, 'drinks.import', 'Event', eventId, { replace: b.replace, categories: cats.length, items });
  notifyAdmins(eventId, ['drinks', 'readiness']);
  notifyEvent(eventId, ['drinks']);
  res.json({ ok: true, categories: cats.length, items });
});

const itemSchema = z.object({ categoryId: z.string(), name: z.string().min(1).max(80), description: z.string().max(200).nullable().optional(), available: z.boolean().optional(), sortOrder: z.number().int().optional() });
adminOpsRouter.post('/drinks/items', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const b = itemSchema.parse(req.body);
  const cat = await prisma.drinkCategory.findUnique({ where: { id: b.categoryId } });
  if (!cat || cat.eventId !== eventId) throw new HttpError(400, 'Unknown category');
  const item = await prisma.drinkMenuItem.create({ data: { eventId, ...b } });
  await audit(actor, eventId, 'drinks.item.create', 'DrinkMenuItem', item.id, b);
  notifyAdmins(eventId, ['drinks']);
  notifyEvent(eventId, ['drinks']);
  res.json({ item });
});
adminOpsRouter.put('/drinks/items/:id', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const b = itemSchema.partial().parse(req.body);
  const item = await prisma.drinkMenuItem.update({ where: { id: String(req.params.id), eventId }, data: b });
  await audit(actor, eventId, 'drinks.item.update', 'DrinkMenuItem', item.id, b);
  notifyAdmins(eventId, ['drinks']);
  notifyEvent(eventId, ['drinks']);
  res.json({ item });
});
adminOpsRouter.delete('/drinks/items/:id', async (req, res) => {
  const { eventId, actor } = await actx(req);
  await prisma.drinkMenuItem.delete({ where: { id: String(req.params.id), eventId } });
  await audit(actor, eventId, 'drinks.item.delete', 'DrinkMenuItem', String(req.params.id));
  notifyAdmins(eventId, ['drinks']);
  notifyEvent(eventId, ['drinks']);
  res.json({ ok: true });
});
adminOpsRouter.put('/drinks/orders/:id', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const { status } = z.object({ status: z.enum(DRINK_ORDER_STATUSES) }).parse(req.body);
  const o = await prisma.drinkOrder.update({ where: { id: String(req.params.id), eventId }, data: { status } });
  await audit(actor, eventId, 'drinks.order.status', 'DrinkOrder', o.id, { status });
  notifyParticipant(o.participantId, ['drinks']);
  notifyAdmins(eventId, ['drinks']);
  res.json({ ok: true });
});
adminOpsRouter.post('/drinks/orders/bulk-status', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const { status, from, teamId } = z.object({ status: z.enum(DRINK_ORDER_STATUSES), from: z.enum(DRINK_ORDER_STATUSES).optional(), teamId: z.string().optional() }).parse(req.body);
  if (teamId) {
    const team = await prisma.team.findUnique({ where: { id: teamId } });
    if (!team || team.eventId !== eventId) throw new HttpError(404, 'Team not found');
  }
  const r = await prisma.drinkOrder.updateMany({ where: { eventId, ...(from ? { status: from } : {}), ...(teamId ? { noDrink: false, participant: { is: { teamId } } } : {}) }, data: { status } });
  await audit(actor, eventId, 'drinks.order.bulk-status', 'Event', eventId, { status, from, teamId, count: r.count });
  notifyEvent(eventId, ['drinks']);
  notifyAdmins(eventId, ['drinks']);
  res.json({ ok: true, count: r.count });
});
adminOpsRouter.post('/drinks/orders/for/:participantId', async (req, res) => {
  // Fallback: an admin places/changes an order for someone whose phone died.
  const { eventId, actor } = await actx(req);
  const b = z.object({ drinkItemId: z.string().nullable(), noDrink: z.boolean().default(false) }).parse(req.body);
  const p = await prisma.participant.findUnique({ where: { id: String(req.params.participantId) } });
  if (!p || p.eventId !== eventId) throw new HttpError(404, 'Participant not found');
  await prisma.drinkOrder.upsert({
    where: { participantId: p.id },
    create: { eventId, participantId: p.id, drinkItemId: b.noDrink ? null : b.drinkItemId, noDrink: b.noDrink },
    update: { drinkItemId: b.noDrink ? null : b.drinkItemId, noDrink: b.noDrink },
  });
  await audit(actor, eventId, 'drinks.order.admin', 'Participant', p.id, b);
  notifyParticipant(p.id, ['drinks', 'state']);
  notifyAdmins(eventId, ['drinks']);
  res.json({ ok: true });
});

// ───────────────────────────── Arrivals ─────────────────────────────

adminOpsRouter.get('/arrivals', async (req, res) => {
  const { eventId, e } = await actx(req);
  const s = settingsOf(e);
  const teams = await prisma.team.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' }, include: { members: { where: { active: true }, include: { drinkOrder: true } }, assignments: true } });
  res.json({
    teams: teams.map((t) => ({
      id: t.id, name: t.name, color: t.color, selfieUrl: signedMediaUrl(t.selfieMediaId),
      completed: t.assignments.filter((a) => a.status === 'SUBMITTED' || a.status === 'COMPLETE_OVERRIDE').length,
      total: s.race.rounds,
      drinksOrdered: t.members.filter((m) => m.drinkOrder).length,
      members: t.members.length,
      destinationUnlockedAt: t.destinationUnlockedAt, onOurWayAt: t.onOurWayAt, eta: t.eta, arrivedAt: t.arrivedAt,
    })),
  });
});

// ───────────────────────────── Announcements ─────────────────────────────

adminOpsRouter.get('/announcements', async (req, res) => {
  const { eventId } = await actx(req);
  const list = await prisma.announcement.findMany({ where: { eventId }, orderBy: { createdAt: 'desc' }, include: { _count: { select: { reads: true } } } });
  res.json({ announcements: list });
});
adminOpsRouter.post('/announcements', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const b = z.object({
    title: z.string().min(1).max(120),
    body: z.string().max(1000).optional(),
    audience: z.enum(['ALL', 'TEAM', 'PARTICIPANT']).default('ALL'),
    teamId: z.string().optional(),
    participantId: z.string().optional(),
    showOnHome: z.boolean().default(true),
  }).parse(req.body);
  if (b.audience === 'TEAM' && !b.teamId) throw new HttpError(400, 'Pick a team.');
  if (b.audience === 'PARTICIPANT' && !b.participantId) throw new HttpError(400, 'Pick a participant.');
  const a = await prisma.announcement.create({
    data: { eventId, title: b.title, body: b.body ?? null, audience: b.audience, teamId: b.audience === 'TEAM' ? b.teamId! : null, participantId: b.audience === 'PARTICIPANT' ? b.participantId! : null, showOnHome: b.showOnHome, createdBy: actor.name },
  });
  await audit(actor, eventId, 'announcement.send', 'Announcement', a.id, b);
  const room = b.audience === 'ALL' ? `event:${eventId}` : b.audience === 'TEAM' ? `team:${b.teamId}` : `participant:${b.participantId}`;
  pushAnnouncement(room, { id: a.id, title: a.title, body: a.body });
  if (b.audience === 'ALL') notifyEvent(eventId, ['announcements', 'home', 'state']);
  else if (b.audience === 'TEAM') notifyTeam(b.teamId!, ['announcements', 'home', 'state']);
  else notifyParticipant(b.participantId!, ['announcements', 'home', 'state']);
  notifyAdmins(eventId, ['announcements']);
  res.json({ announcement: a });
});
adminOpsRouter.delete('/announcements/:id', async (req, res) => {
  const { eventId, actor } = await actx(req);
  await prisma.announcement.delete({ where: { id: String(req.params.id), eventId } });
  await audit(actor, eventId, 'announcement.delete', 'Announcement', String(req.params.id));
  notifyEvent(eventId, ['announcements', 'home', 'state']);
  res.json({ ok: true });
});

// ───────────────────────────── Gallery moderation ─────────────────────────────

adminOpsRouter.get('/gallery', async (req, res) => {
  const { eventId } = await actx(req);
  const media = await prisma.media.findMany({
    where: { eventId, status: 'STORED', purpose: { in: ['GALLERY', 'SUBMISSION', 'SELFIE'] } },
    include: { submissionLinks: { include: { submission: { include: { challenge: true, team: true } } } } },
    orderBy: { createdAt: 'desc' },
  });
  const teams = await prisma.team.findMany({ where: { eventId } });
  const people = await prisma.participant.findMany({ where: { eventId } });
  res.json({
    items: media.map((m) => {
      const link = m.submissionLinks[0];
      return {
        ...mediaView(m),
        purpose: m.purpose,
        category: m.galleryCategory,
        caption: m.caption,
        createdAt: m.createdAt,
        size: m.size,
        team: teams.find((t) => t.id === m.teamId)?.name ?? null,
        uploader: people.find((p) => p.id === m.uploaderParticipantId)?.name ?? (m.uploaderAdminId ? 'Admin' : null),
        challenge: link ? `${link.submission.challenge.title} (${link.submission.status.toLowerCase()})` : null,
      };
    }),
  });
});
adminOpsRouter.put('/media/:id', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const b = z.object({ hidden: z.boolean().optional(), caption: z.string().max(300).nullable().optional(), galleryCategory: z.string().max(40).nullable().optional() }).parse(req.body);
  const m = await prisma.media.update({ where: { id: String(req.params.id), eventId }, data: b });
  await audit(actor, eventId, 'media.update', 'Media', m.id, b);
  notifyEvent(eventId, ['gallery']);
  notifyAdmins(eventId, ['gallery', 'presentation']);
  res.json({ ok: true });
});
adminOpsRouter.delete('/media/:id', async (req, res) => {
  const { eventId, actor } = await actx(req);
  const { reason } = z.object({ reason: z.string().min(1).max(300) }).parse(req.body ?? {});
  const m = await prisma.media.findUnique({ where: { id: String(req.params.id) } });
  if (!m || m.eventId !== eventId) throw new HttpError(404, 'Not found');
  await hardDeleteMedia(m.id, actor, reason);
  notifyEvent(eventId, ['gallery', 'race']);
  notifyAdmins(eventId, ['gallery', 'submissions', 'presentation']);
  res.json({ ok: true });
});

// ───────────────────────────── Presentation ─────────────────────────────

adminOpsRouter.get('/presentation', async (req, res) => {
  const { e, eventId } = await actx(req);
  const state = presentationOf(e);
  const slides = await buildSlides(e, { highlightsOnly: Boolean(state.highlightsOnly) });
  res.json({ state, slides, stage: e.stage, resultsLocked: Boolean(e.resultsLockedAt), resultsRevealed: Boolean(e.resultsRevealAt), eventId });
});
adminOpsRouter.put('/presentation', async (req, res) => {
  const { e, eventId } = await actx(req);
  const b = z.object({ screen: z.enum(['home', 'reveal', 'lunch']).optional(), slide: z.number().int().min(0).optional(), highlightsOnly: z.boolean().optional(), revealNonce: z.number().optional() }).parse(req.body);
  const next = { ...presentationOf(e), ...b };
  await prisma.event.update({ where: { id: eventId }, data: { presentation: next as never } });
  emitToAdmins(eventId, 'presentation', next);
  notifyAdmins(eventId, ['presentation']);
  res.json({ state: next });
});

// ───────────────────────────── Testing ─────────────────────────────

adminOpsRouter.post('/testing/create', async (req, res) => {
  const { actor } = await actx(req);
  const ev = await createTestEvent(actor);
  res.json({ event: { id: ev.id, name: ev.name } });
});
adminOpsRouter.post('/testing/simulate', async (req, res) => {
  const { e, actor } = await actx(req);
  if (!e.isTest) throw new HttpError(403, 'Simulations only run on test events. Switch to a test event first.');
  const { what } = z.object({ what: z.enum(['captains', 'selfies', 'main', 'bonus', 'scores', 'approvals', 'drinks', 'all']) }).parse(req.body);
  res.json(await simulate(e.id, what, actor));
});
adminOpsRouter.post('/testing/reset', async (req, res) => {
  const { e, actor } = await actx(req);
  if (!e.isTest) throw new HttpError(403, 'Only test events can be reset. The live event is protected.');
  const { confirm } = z.object({ confirm: z.literal(e.name) }).parse(req.body);
  void confirm;
  await resetTestEvent(e.id, actor);
  res.json({ ok: true });
});
adminOpsRouter.delete('/testing/event', async (req, res) => {
  const { e, auth, actor } = await actx(req);
  if (!e.isTest) throw new HttpError(403, 'The live event cannot be deleted.');
  const { confirm } = z.object({ confirm: z.literal(e.name) }).parse(req.body);
  void confirm;
  await deleteTestEvent(e.id, actor);
  await prisma.session.update({ where: { id: auth.sessionId }, data: { eventId: null } });
  res.json({ ok: true });
});

// ───────────────────────────── Audit, exports, run sheet ─────────────────────────────

adminOpsRouter.get('/audit', async (req, res) => {
  const { eventId } = await actx(req);
  const limit = Math.min(Number(req.query.limit ?? 200), 1000);
  res.json({ logs: await prisma.auditLog.findMany({ where: { eventId }, orderBy: { createdAt: 'desc' }, take: limit }) });
});

adminOpsRouter.get('/export/scores.csv', async (req, res) => {
  const { eventId } = await actx(req);
  const lb = await getLeaderboard(eventId);
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Rank', 'Team', ...lb.mainChallenges.map((c) => c.title), 'Main subtotal', ...lb.bonusChallenges.map((c) => c.title), 'Bonus subtotal', 'Total', 'Provisional'];
  const lines = [head.map(esc).join(',')];
  for (const t of lb.ranked) {
    lines.push([t.rank, t.teamName, ...lb.mainChallenges.map((c) => t.main[c.id]?.provisional ?? 0), t.mainSubtotal, ...lb.bonusChallenges.map((c) => t.bonus[c.id] ?? 0), t.bonusSubtotal, t.total, t.provisional ? 'yes' : 'no'].map(esc).join(','));
  }
  lines.push('');
  lines.push(['Judge scores'].map(esc).join(','));
  lines.push(['Team', 'Challenge', 'Judge', 'Criterion', 'Points'].map(esc).join(','));
  for (const s of lb.scores) {
    lines.push([lb.teams.find((t) => t.id === s.teamId)?.name, lb.mainChallenges.find((c) => c.id === s.challengeId)?.title, lb.judges.find((j) => j.id === s.adminId)?.name, lb.criteria.find((c) => c.id === s.criterionId)?.label, s.points].map(esc).join(','));
  }
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="scores.csv"');
  res.send(lines.join('\n'));
});

adminOpsRouter.get('/export/teams.csv', async (req, res) => {
  const { eventId } = await actx(req);
  const people = await prisma.participant.findMany({ where: { eventId }, include: { team: true, captainOf: true }, orderBy: { sortOrder: 'asc' } });
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Name', 'Team', 'Captain', 'Active'].map(esc).join(',')];
  for (const p of people) lines.push([p.name, p.team?.name, p.captainOf ? 'yes' : '', p.active ? 'yes' : 'no'].map(esc).join(','));
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="teams.csv"');
  res.send(lines.join('\n'));
});

adminOpsRouter.get('/runsheet', async (req, res) => {
  const { e, eventId } = await actx(req);
  const s = settingsOf(e);
  const [itinerary, teams, assignments, challenges, questions, qa, criteria] = await Promise.all([
    prisma.itineraryItem.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' } }),
    prisma.team.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' }, include: { members: { where: { active: true }, orderBy: { sortOrder: 'asc' } }, captain: true } }),
    prisma.teamChallengeAssignment.findMany({ where: { eventId }, include: { challenge: true } }),
    prisma.challenge.findMany({ where: { eventId, active: true }, orderBy: { sortOrder: 'asc' } }),
    prisma.question.findMany({ where: { eventId }, orderBy: { number: 'asc' } }),
    prisma.questionAssignment.findMany({ where: { eventId, status: 'ACTIVE' }, include: { question: true }, orderBy: { slot: 'asc' } }),
    prisma.scoringCriterion.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' } }),
  ]);
  res.json({
    event: { name: e.name, startsAt: e.startsAt, timezone: e.timezone },
    settings: s,
    secret: secretOf(e),
    itinerary,
    teams: teams.map((t) => ({ id: t.id, name: t.name, color: t.color, captain: t.captain?.name ?? null, members: t.members.map((m) => m.name) })),
    rotation: Array.from({ length: s.race.rounds }, (_, i) => ({ round: i + 1, teams: teams.map((t) => ({ team: t.name, challenge: assignments.find((a) => a.teamId === t.id && a.round === i + 1)?.challenge.title ?? '—' })) })),
    challenges: challenges.map((c) => ({ code: c.code, kind: c.kind, title: c.title, instructions: c.instructions, requirements: c.requirements, points: c.points, scoring: c.scoring })),
    questions: questions.map((q) => ({ number: q.number, text: q.text, category: q.category, eligible: q.active && (!q.flagged || q.approved) })),
    dealt: teams.map((t) => ({ team: t.name, questions: qa.filter((a) => a.teamId === t.id).map((a) => a.question.text) })),
    criteria,
    stages: STAGES,
  });
});

// Unused-import guard for tree-shaking clarity.
void loadEvent;
