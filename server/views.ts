// Builders for participant-safe payloads. Everything a participant can see goes through here,
// so the reveal rules (teams, challenges, destination, scores) live in one place.
import { prisma } from './db';
import { signedMediaUrl } from './crypto';
import { racePublic } from './race';
import { settingsOf, secretOf } from './eventService';
import { COMPLETED_ASSIGNMENT, stageAtLeast } from '../shared/constants';
import { slotsOf } from './submissions';
import type { Event } from '@prisma/client';

export const teamsRevealed = (e: Event) => stageAtLeast(e.stage, 'TEAM_REVEAL');

export function brandingUrls(e: Event) {
  const s = settingsOf(e);
  return {
    logoUrl: signedMediaUrl(s.branding.logoMediaId) ?? '/brand/wndrr-logo-white.png',
    heroUrl: signedMediaUrl(s.branding.heroMediaId),
    trophyUrl: signedMediaUrl(s.branding.trophyMediaId),
  };
}

export function publicEventInfo(e: Event) {
  const s = settingsOf(e);
  return {
    id: e.id,
    name: e.name,
    isTest: e.isTest,
    startsAt: e.startsAt.toISOString(),
    timezone: e.timezone,
    stage: e.stage,
    paused: e.paused,
    pausedMessage: e.pausedMessage,
    teamRevealAt: e.teamRevealAt?.toISOString() ?? null,
    resultsRevealed: Boolean(e.resultsRevealAt),
    headlineLines: s.headlineLines,
    dateLine: s.dateLine,
    tagline: s.tagline,
    intro: s.intro,
    meetingLocation: s.meetingLocation,
    reminders: s.reminders,
    prize: s.prize,
    features: { drinks: s.features.drinks, gallery: s.features.gallery, announcements: s.features.announcements },
    race: { challengeMinutes: s.race.challengeMinutes, transitionMinutes: s.race.transitionMinutes, rounds: s.race.rounds, warningMinutes: s.race.warningMinutes, scheduledStartLabel: s.race.scheduledStartLabel, finishBy: s.race.finishBy ?? '' },
    ...brandingUrls(e),
  };
}

export async function teamCards(e: Event) {
  if (!teamsRevealed(e)) return [];
  const teams = await prisma.team.findMany({
    where: { eventId: e.id },
    orderBy: { sortOrder: 'asc' },
    include: { members: { where: { active: true }, orderBy: { sortOrder: 'asc' } } },
  });
  return teams.map((t) => ({
    id: t.id,
    name: t.name,
    color: t.color,
    tagline: t.tagline,
    captainId: t.captainId,
    selfieUrl: signedMediaUrl(t.selfieMediaId),
    members: t.members.map((m) => ({ id: m.id, name: m.name })),
  }));
}

/** Progress-only tracker: completed main challenges per team. No points, no locations, no content. */
export async function tracker(e: Event) {
  if (!teamsRevealed(e)) return [];
  const s = settingsOf(e);
  const teams = await prisma.team.findMany({ where: { eventId: e.id }, orderBy: { sortOrder: 'asc' }, include: { assignments: true } });
  return teams.map((t) => {
    const done = t.assignments.filter((a) => COMPLETED_ASSIGNMENT.has(a.status)).length;
    const total = s.race.rounds;
    return { teamId: t.id, name: t.name, color: t.color, selfieUrl: signedMediaUrl(t.selfieMediaId), completed: done, total, percent: total ? Math.round((done / total) * 100) : 0 };
  });
}

function challengeCard(c: {
  id: string; code: string; kind: string; title: string; tagline: string | null; description: string | null; instructions: string | null;
  requirements: unknown; hints: unknown; slots: unknown; points: number; scoring: string; submissionLabel: string | null; requiresConsent: boolean;
  consentText: string | null; referenceMediaId: string | null; referenceLabel: string | null; externalLink: string | null; externalLinkLabel: string | null;
}) {
  return {
    id: c.id,
    code: c.code,
    kind: c.kind,
    title: c.title,
    tagline: c.tagline,
    description: c.description,
    instructions: c.instructions,
    requirements: (c.requirements as string[]) ?? [],
    hints: (c.hints as string[]) ?? [],
    slots: slotsOf(c),
    points: c.points,
    scoring: c.scoring,
    submissionLabel: c.submissionLabel,
    requiresConsent: c.requiresConsent,
    consentText: c.consentText,
    referenceUrl: signedMediaUrl(c.referenceMediaId),
    referenceLabel: c.referenceLabel,
    externalLink: c.externalLink,
    externalLinkLabel: c.externalLinkLabel,
  };
}

type SubWithMedia = Awaited<ReturnType<typeof loadTeamSubmissions>>[number];
async function loadTeamSubmissions(teamId: string) {
  return prisma.submission.findMany({
    where: { teamId, status: { notIn: ['DRAFT', 'SUPERSEDED'] } },
    include: { media: { include: { media: true } } },
    orderBy: { submittedAt: 'desc' },
  });
}

function submissionView(s: SubWithMedia, includePoints: boolean) {
  return {
    id: s.id,
    challengeId: s.challengeId,
    status: s.status,
    submittedAt: s.submittedAt?.toISOString() ?? null,
    isLate: s.isLate,
    fields: s.fields,
    reviewNote: s.status === 'REJECTED' || s.status === 'RESUBMIT' ? s.reviewNote : null,
    proposedPoints: includePoints ? s.proposedPoints : null,
    media: s.media.map((m) => ({ slotKey: m.slotKey, kind: m.media.kind, url: signedMediaUrl(m.media.id), mediaId: m.media.id })),
  };
}

/** Everything a participant's Race tab needs. Future rounds are returned as locked shells only. */
export async function raceView(e: Event, teamId: string | null) {
  const race = await racePublic(e.id);
  const s = settingsOf(e);
  if (!teamId || !teamsRevealed(e)) return { race, main: [], bonus: [], bonusOpen: false, questions: [], selfie: null };
  const [assignments, subs, bonusChallenges, selfieChallenge, qa] = await Promise.all([
    prisma.teamChallengeAssignment.findMany({ where: { teamId }, include: { challenge: true }, orderBy: { round: 'asc' } }),
    loadTeamSubmissions(teamId),
    race.status === 'NOT_STARTED' ? Promise.resolve([]) : prisma.challenge.findMany({ where: { eventId: e.id, kind: 'BONUS', active: true }, orderBy: { sortOrder: 'asc' } }),
    prisma.challenge.findFirst({ where: { eventId: e.id, kind: 'SELFIE', active: true } }),
    prisma.questionAssignment.findMany({ where: { teamId, status: 'ACTIVE' }, include: { question: true }, orderBy: { slot: 'asc' } }),
  ]);
  const main = assignments
    .filter((a) => a.round <= s.race.rounds)
    .map((a) => {
      const visible = a.status !== 'LOCKED';
      const sub = subs.find((x) => x.challengeId === a.challengeId);
      return {
        assignmentId: a.id,
        round: a.round,
        status: a.status,
        unlockedAt: a.unlockedAt?.toISOString() ?? null,
        deadlineAt: a.deadlineAt?.toISOString() ?? null,
        isLate: a.isLate,
        challenge: visible ? challengeCard(a.challenge) : null,
        submission: visible && sub ? submissionView(sub, false) : null,
      };
    });
  // NO FILTER questions are revealed only once that challenge unlocks for this team.
  const noFilter = assignments.find((a) => a.challenge.code === 'M04' || a.challenge.title.toUpperCase().includes('NO FILTER'));
  const questionsVisible = noFilter && noFilter.status !== 'LOCKED';
  const replacedCount = questionsVisible ? await prisma.questionAssignment.count({ where: { teamId, status: 'REPLACED' } }) : 0;
  return {
    race,
    main,
    bonusOpen: race.status === 'ACTIVE' || race.status === 'PAUSED',
    bonus: bonusChallenges.map((c) => {
      const attempts = subs.filter((x) => x.challengeId === c.id);
      return { challenge: challengeCard(c), submissions: attempts.map((x) => submissionView(x, false)) };
    }),
    questions: questionsVisible
      ? qa.map((q) => ({ assignmentId: q.id, slot: q.slot, text: q.question.text, category: q.question.category }))
      : [],
    questionReplacementsLeft: Math.max(0, s.questions.maxReplacementsPerTeam - replacedCount),
    selfie: selfieChallenge
      ? { challenge: challengeCard(selfieChallenge), submission: (() => { const x = subs.find((y) => y.challengeId === selfieChallenge.id); return x ? submissionView(x, false) : null; })() }
      : null,
  };
}

export async function destinationView(e: Event, teamId: string | null) {
  if (!teamId) return { unlocked: false };
  const team = await prisma.team.findUnique({ where: { id: teamId } });
  if (!team?.destinationUnlockedAt) return { unlocked: false };
  const sec = secretOf(e);
  return {
    unlocked: true,
    unlockedAt: team.destinationUnlockedAt.toISOString(),
    headline: sec.headline,
    subheadline: sec.subheadline,
    message: sec.message,
    name: sec.name,
    subtitle: sec.subtitle,
    address: sec.address,
    directionsUrl: sec.directionsUrl,
    drinksInfo: sec.drinksInfo,
    lunchTime: sec.lunchTime,
    photoUrl: signedMediaUrl(sec.photoMediaId),
    onOurWayAt: team.onOurWayAt?.toISOString() ?? null,
    eta: team.eta,
    arrivedAt: team.arrivedAt?.toISOString() ?? null,
  };
}

export async function itineraryView(e: Event, teamId: string | null) {
  const team = teamId ? await prisma.team.findUnique({ where: { id: teamId } }) : null;
  const unlocked = Boolean(team?.destinationUnlockedAt);
  const items = await prisma.itineraryItem.findMany({ where: { eventId: e.id, visibility: 'PUBLIC' }, orderBy: [{ sortOrder: 'asc' }] });
  return items.map((i) => {
    const masked = i.isSecret && !unlocked;
    return {
      id: i.id,
      startsAt: i.startsAt?.toISOString() ?? null,
      endsAt: i.endsAt?.toISOString() ?? null,
      timeLabel: i.timeLabel,
      title: i.title,
      description: masked ? null : i.description,
      locationName: masked ? 'Secret destination' : i.locationName,
      address: masked ? null : i.address,
      directionsUrl: masked ? null : i.directionsUrl,
      isSecret: i.isSecret,
      masked,
      provisional: i.provisional,
    };
  });
}

export { submissionView, loadTeamSubmissions, challengeCard };
