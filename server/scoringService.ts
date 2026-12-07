// Live leaderboard, judge scoring, tie decisions, result locking.
import { z } from 'zod';
import { prisma } from './db';
import { HttpError, type Actor } from './auth';
import { audit } from './audit';
import { loadEvent, settingsOf, withLock } from './eventService';
import { notifyAdmins, notifyEvent } from './realtime';
import { buildTeamScore, lockIssues, maxScore, rankTeams, type RankedTeam } from '../shared/scoring';

export async function getLeaderboard(eventId: string) {
  const e = await loadEvent(eventId);
  const s = settingsOf(e);
  const [teams, challenges, criteria, judges, scores, assignments, mainSubs, awards, pendingBonus, decisions] = await Promise.all([
    prisma.team.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' } }),
    prisma.challenge.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' } }),
    prisma.scoringCriterion.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' } }),
    prisma.adminUser.findMany({ where: { isJudge: true }, orderBy: { username: 'asc' } }),
    prisma.judgeScore.findMany({ where: { eventId } }),
    prisma.teamChallengeAssignment.findMany({ where: { eventId } }),
    prisma.submission.findMany({ where: { eventId, status: 'SUBMITTED', challenge: { kind: 'MAIN' } }, select: { teamId: true, challengeId: true } }),
    prisma.bonusAward.findMany({ where: { eventId } }),
    prisma.submission.findMany({ where: { eventId, status: 'SUBMITTED', challenge: { kind: 'BONUS' } }, select: { teamId: true, challengeId: true } }),
    prisma.tieDecision.findMany({ where: { eventId }, orderBy: { createdAt: 'desc' } }),
  ]);
  const main = challenges.filter((c) => c.kind === 'MAIN' && c.active);
  const crit = criteria.map((c) => ({ id: c.id, key: c.key, label: c.label, maxPoints: c.maxPoints }));
  const jd = judges.map((j) => ({ id: j.id, name: j.displayName }));
  const teamScores = teams.map((t) =>
    buildTeamScore({
      teamId: t.id,
      teamName: t.name,
      mainChallengeIds: main.map((c) => c.id),
      assignments,
      submittedChallengeIds: new Set(mainSubs.filter((x) => x.teamId === t.id).map((x) => x.challengeId)),
      criteria: crit,
      judges: jd,
      scores,
      bonusAwards: awards,
    }),
  );
  const ranked = rankTeams(
    teamScores,
    s.scoring.tiebreakers,
    decisions.map((d) => ({ teamIds: d.teamIds as string[], orderedTeamIds: d.orderedTeamIds as string[] })),
  );
  const teamNames = Object.fromEntries(teams.map((t) => [t.id, t.name]));
  const challengeNames = Object.fromEntries(challenges.map((c) => [c.id, c.title]));
  const issues = lockIssues({ ranked, teamNames, challengeNames, pendingBonusSubmissions: pendingBonus });
  return {
    ranked,
    issues,
    max: maxScore(challenges, crit),
    criteria: crit,
    judges: jd,
    mainChallenges: main.map((c) => ({ id: c.id, code: c.code, title: c.title })),
    bonusChallenges: challenges.filter((c) => c.kind === 'BONUS' && c.active).map((c) => ({ id: c.id, code: c.code, title: c.title, points: c.points })),
    teams: teams.map((t) => ({ id: t.id, name: t.name, color: t.color, selfieMediaId: t.selfieMediaId })),
    scores,
    tieDecisions: decisions,
    tiebreakers: s.scoring.tiebreakers,
    locked: Boolean(e.resultsLockedAt),
    lockedAt: e.resultsLockedAt,
    revealed: Boolean(e.resultsRevealAt),
    pendingBonusCount: pendingBonus.length,
  };
}

const scoreSchema = z.object({
  teamId: z.string(),
  challengeId: z.string(),
  values: z.record(z.string(), z.number().min(0).nullable()),
  note: z.string().max(500).optional(),
});

export async function setJudgeScores(eventId: string, admin: { id: string; displayName: string }, raw: unknown) {
  const body = scoreSchema.parse(raw);
  const e = await loadEvent(eventId);
  if (e.resultsLockedAt) throw new HttpError(409, 'Results are locked — unlock them to change scores.');
  const [criteria, challenge, team] = await Promise.all([
    prisma.scoringCriterion.findMany({ where: { eventId } }),
    prisma.challenge.findUnique({ where: { id: body.challengeId } }),
    prisma.team.findUnique({ where: { id: body.teamId } }),
  ]);
  if (!challenge || challenge.eventId !== eventId || challenge.kind !== 'MAIN') throw new HttpError(404, 'Main challenge not found');
  if (!team || team.eventId !== eventId) throw new HttpError(404, 'Team not found');
  const before = await prisma.judgeScore.findMany({ where: { teamId: team.id, challengeId: challenge.id, adminId: admin.id } });
  await prisma.$transaction(async (tx) => {
    for (const [key, value] of Object.entries(body.values)) {
      const c = criteria.find((x) => x.key === key);
      if (!c) throw new HttpError(400, `Unknown criterion ${key}`);
      if (value === null) {
        await tx.judgeScore.deleteMany({ where: { teamId: team.id, challengeId: challenge.id, adminId: admin.id, criterionId: c.id } });
        continue;
      }
      if (value > c.maxPoints) throw new HttpError(400, `${c.label} is out of ${c.maxPoints}.`);
      await tx.judgeScore.upsert({
        where: { teamId_challengeId_adminId_criterionId: { teamId: team.id, challengeId: challenge.id, adminId: admin.id, criterionId: c.id } },
        create: { eventId, teamId: team.id, challengeId: challenge.id, adminId: admin.id, criterionId: c.id, points: value },
        update: { points: value },
      });
    }
  });
  await audit({ type: 'ADMIN', id: admin.id, name: admin.displayName }, eventId, before.length ? 'score.update' : 'score.create', 'JudgeScore', `${team.id}:${challenge.id}`, {
    team: team.name, challenge: challenge.title, values: body.values, previous: Object.fromEntries(before.map((b) => [criteria.find((c) => c.id === b.criterionId)?.key, b.points])), note: body.note,
  });
  notifyAdmins(eventId, ['leaderboard', 'judging', 'admin']);
}

export async function recordTieDecision(eventId: string, actor: Actor, teamIds: string[], orderedTeamIds: string[], reason: string) {
  if (!reason.trim()) throw new HttpError(400, 'Record the reason for the joint decision.');
  if ([...teamIds].sort().join('|') !== [...orderedTeamIds].sort().join('|')) throw new HttpError(400, 'Order must include exactly the tied teams.');
  const e = await loadEvent(eventId);
  if (e.resultsLockedAt) throw new HttpError(409, 'Results are locked.');
  const d = await prisma.tieDecision.create({ data: { eventId, teamIds: [...teamIds].sort(), orderedTeamIds, reason, decidedBy: actor.name } });
  await audit(actor, eventId, 'tie.decision', 'TieDecision', d.id, { teamIds, orderedTeamIds, reason });
  notifyAdmins(eventId, ['leaderboard']);
  return d;
}

function breakdownOf(t: RankedTeam, lb: Awaited<ReturnType<typeof getLeaderboard>>) {
  return {
    main: lb.mainChallenges.map((c) => ({ challengeId: c.id, title: c.title, points: t.main[c.id]?.official ?? 0, perCriterion: t.main[c.id]?.perCriterion ?? {} })),
    bonus: lb.bonusChallenges.map((c) => ({ challengeId: c.id, title: c.title, max: c.points, points: t.bonus[c.id] ?? 0 })),
    criterionTotals: t.criterionTotals,
    decidedBy: t.decidedBy,
  };
}

export async function lockResults(eventId: string, actor: Actor) {
  return withLock(`results:${eventId}`, async () => {
    const e = await loadEvent(eventId);
    if (e.resultsLockedAt) throw new HttpError(409, 'Results are already locked.');
    const lb = await getLeaderboard(eventId);
    if (lb.issues.length) throw new HttpError(409, 'Resolve outstanding items before locking.', lb.issues);
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.finalResult.deleteMany({ where: { eventId } });
      for (const t of lb.ranked) {
        await tx.finalResult.create({
          data: { eventId, teamId: t.teamId, rank: t.rank, mainPoints: t.mainSubtotal, bonusPoints: t.bonusSubtotal, totalPoints: t.total, breakdown: breakdownOf(t, lb) as never, lockedAt: now, lockedBy: actor.name },
        });
      }
      await tx.event.update({ where: { id: eventId }, data: { resultsLockedAt: now, resultsLockedBy: actor.name } });
    });
    await audit(actor, eventId, 'results.lock', 'Event', eventId, { ranking: lb.ranked.map((t) => ({ team: t.teamName, rank: t.rank, total: t.total })) });
    notifyAdmins(eventId, ['leaderboard', 'admin', 'presentation']);
  });
}

export async function unlockResults(eventId: string, actor: Actor, reason: string) {
  const e = await loadEvent(eventId);
  if (e.resultsRevealAt) throw new HttpError(409, 'Results have already been revealed to everyone.');
  await prisma.$transaction([
    prisma.finalResult.deleteMany({ where: { eventId } }),
    prisma.event.update({ where: { id: eventId }, data: { resultsLockedAt: null, resultsLockedBy: null } }),
  ]);
  await audit(actor, eventId, 'results.unlock', 'Event', eventId, { reason });
  notifyAdmins(eventId, ['leaderboard', 'admin', 'presentation']);
}

/** Final results snapshot — only ever served after the official reveal (or to admins). */
export async function finalResults(eventId: string) {
  const rows = await prisma.finalResult.findMany({ where: { eventId }, include: { team: { include: { members: { where: { active: true }, orderBy: { sortOrder: 'asc' } } } } }, orderBy: { rank: 'asc' } });
  return rows.map((r) => ({
    teamId: r.teamId,
    teamName: r.team.name,
    color: r.team.color,
    selfieMediaId: r.team.selfieMediaId,
    members: r.team.members.map((m) => m.name),
    rank: r.rank,
    mainPoints: r.mainPoints,
    bonusPoints: r.bonusPoints,
    totalPoints: r.totalPoints,
    breakdown: r.breakdown,
  }));
}

export function notifyResultsRevealed(eventId: string) {
  notifyEvent(eventId, ['results', 'state', 'home']);
}
