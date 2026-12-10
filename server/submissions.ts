// Challenge submissions (selfie, main, bonus) and bonus review.
import { z } from 'zod';
import { prisma } from './db';
import { HttpError, type Actor, type AuthContext } from './auth';
import { audit } from './audit';
import { loadEvent, settingsOf, withLock } from './eventService';
import { notifyAdmins, notifyEvent, notifyTeam } from './realtime';
import { isFinishBy, unlockNextAfterSubmit } from './race';
import { streetSmartScore } from '../shared/scoring';
import { stageAtLeast } from '../shared/constants';
import type { SubmissionSlot } from '../shared/types';

export const INSTAGRAM_RE = /^https?:\/\/(www\.|m\.)?instagram\.com\/(?:[A-Za-z0-9_.]+\/)?(p|reel|reels|tv)\/[A-Za-z0-9_-]+\/?(\?.*)?$/i;

export function slotsOf(c: { slots: unknown }): SubmissionSlot[] {
  return Array.isArray(c.slots) ? (c.slots as SubmissionSlot[]) : [];
}

async function requireCaptain(auth: AuthContext) {
  const p = auth.participant;
  if (!p?.teamId) throw new HttpError(403, 'You are not on a team yet.');
  const team = await prisma.team.findUnique({ where: { id: p.teamId } });
  if (!team) throw new HttpError(404, 'Team not found');
  if (team.captainId !== p.id) throw new HttpError(403, 'Only your team captain can submit.');
  return team;
}

async function challengeContext(eventId: string, teamId: string, challengeId: string) {
  const [e, challenge, race] = await Promise.all([
    loadEvent(eventId),
    prisma.challenge.findUnique({ where: { id: challengeId } }),
    prisma.raceState.findUnique({ where: { eventId } }),
  ]);
  if (!challenge || challenge.eventId !== eventId || !challenge.active) throw new HttpError(404, 'Challenge not found');
  const assignment = challenge.kind === 'MAIN' ? await prisma.teamChallengeAssignment.findUnique({ where: { teamId_challengeId: { teamId, challengeId } } }) : null;
  return { e, s: settingsOf(e), challenge, race, assignment };
}

/** Is this challenge open for a (non-late) submission right now? */
function openState(ctx: Awaited<ReturnType<typeof challengeContext>>, startedAt: Date | null): { open: boolean; late: boolean; reason?: string } {
  const { challenge, race, assignment, s, e } = ctx;
  const graceMs = s.race.uploadGraceMinutes * 60_000;
  const now = Date.now();
  if (challenge.kind === 'SELFIE') {
    return stageAtLeast(e.stage, 'TEAM_REVEAL') ? { open: true, late: false } : { open: false, late: false, reason: 'Teams have not been revealed yet.' };
  }
  if (challenge.kind === 'BONUS') {
    if (!race || race.status === 'NOT_STARTED') return { open: false, late: false, reason: 'Bonus challenges unlock when the race starts.' };
    if (race.status === 'ENDED') {
      const end = race.endedAt?.getTime() ?? 0;
      if (startedAt && startedAt.getTime() <= end && now <= end + graceMs) return { open: true, late: false };
      return { open: false, late: false, reason: 'Bonus challenges closed when the race ended.' };
    }
    return { open: true, late: false };
  }
  // MAIN
  if (!assignment) return { open: false, late: false, reason: 'This challenge is not assigned to your team.' };
  if (assignment.status === 'LOCKED') return { open: false, late: false, reason: 'This challenge has not unlocked yet.' };
  if (assignment.status === 'COMPLETE_OVERRIDE' || assignment.status === 'INCOMPLETE') return { open: false, late: false, reason: 'This challenge has been closed by the organisers.' };
  const deadline = assignment.deadlineAt?.getTime() ?? 0;
  const pausedThisRound = race?.status === 'PAUSED' && (isFinishBy(s) || (race.round === assignment.round && race.phase === 'CHALLENGE'));
  const inTime = pausedThisRound || now <= deadline || (startedAt !== null && startedAt.getTime() <= deadline && now <= deadline + graceMs);
  if (inTime && (assignment.status === 'ACTIVE' || assignment.status === 'SUBMITTED')) return { open: true, late: false };
  if (s.features.allowLateSubmissions) return { open: true, late: true };
  return { open: false, late: false, reason: 'Time is up for this challenge.' };
}

export async function startSubmission(auth: AuthContext, challengeId: string, idempotencyKey: string) {
  const team = await requireCaptain(auth);
  const existing = await prisma.submission.findUnique({ where: { idempotencyKey } });
  if (existing) {
    if (existing.teamId !== team.id) throw new HttpError(409, 'Duplicate request');
    return existing;
  }
  const ctx = await challengeContext(auth.eventId, team.id, challengeId);
  const state = openState(ctx, new Date());
  if (!state.open) throw new HttpError(409, state.reason ?? 'Challenge closed');
  if (ctx.challenge.kind === 'BONUS' && ctx.challenge.scoring !== 'STREET_SMART') {
    const approved = await prisma.submission.findFirst({ where: { teamId: team.id, challengeId, status: 'APPROVED' } });
    if (approved) throw new HttpError(409, 'This bonus challenge has already been accepted for your team.');
  }
  return prisma.submission.create({
    data: {
      eventId: auth.eventId,
      teamId: team.id,
      challengeId,
      assignmentId: ctx.assignment?.id ?? null,
      submittedById: auth.participant!.id,
      idempotencyKey,
      status: 'DRAFT',
    },
  });
}

const finalizeSchema = z.object({
  fields: z.record(z.string(), z.string().max(2000)).default({}),
  media: z.record(z.string(), z.string()).default({}),
  consent: z.boolean().default(false),
});

export async function finalizeSubmission(auth: AuthContext, submissionId: string, raw: unknown) {
  const team = await requireCaptain(auth);
  const body = finalizeSchema.parse(raw);
  return withLock(`submit:${team.id}`, async () => {
    const sub = await prisma.submission.findUnique({ where: { id: submissionId } });
    if (!sub || sub.teamId !== team.id) throw new HttpError(404, 'Submission not found');
    if (sub.status !== 'DRAFT') return sub; // idempotent: already finalised
    const ctx = await challengeContext(auth.eventId, team.id, sub.challengeId);
    const { challenge } = ctx;
    const state = openState(ctx, sub.startedAt);
    if (!state.open) throw new HttpError(409, state.reason ?? 'Challenge closed');

    // Validate every slot.
    const slots = slotsOf(challenge);
    const fields: Record<string, string> = {};
    const mediaLinks: { slotKey: string; mediaId: string }[] = [];
    for (const slot of slots) {
      if (slot.kind === 'url' || slot.kind === 'text') {
        const v = (body.fields[slot.key] ?? '').trim();
        if (!v && slot.required) throw new HttpError(400, `${slot.label} is required.`);
        if (v && slot.validate === 'instagram' && !INSTAGRAM_RE.test(v)) throw new HttpError(400, 'That doesn’t look like an Instagram post or reel link (instagram.com/p/… or /reel/…).');
        if (v) fields[slot.key] = v;
      } else {
        const mid = body.media[slot.key];
        if (!mid) {
          if (slot.required) throw new HttpError(400, `${slot.label} is required.`);
          continue;
        }
        const m = await prisma.media.findUnique({ where: { id: mid } });
        if (!m || m.eventId !== auth.eventId || m.uploaderParticipantId !== auth.participant!.id) throw new HttpError(400, `${slot.label}: upload not found.`);
        if (m.status !== 'STORED') throw new HttpError(409, `${slot.label} hasn’t finished uploading yet.`);
        if (slot.kind === 'image' && m.kind !== 'IMAGE') throw new HttpError(400, `${slot.label} must be a photo.`);
        if (slot.kind === 'video' && m.kind !== 'VIDEO') throw new HttpError(400, `${slot.label} must be a video.`);
        mediaLinks.push({ slotKey: slot.key, mediaId: m.id });
      }
    }
    if (!mediaLinks.length && !Object.keys(fields).length) throw new HttpError(400, slots.some((x) => x.kind === 'video') ? 'Add at least one video before submitting.' : 'Add something before submitting.');
    if (challenge.requiresConsent && !body.consent) throw new HttpError(400, 'Please confirm consent before submitting.');

    // Duplicate media check: same file hash used anywhere else in this event's submissions.
    let duplicateFlag = false;
    for (const l of mediaLinks) {
      const m = await prisma.media.findUnique({ where: { id: l.mediaId } });
      if (!m?.sha256) continue;
      const other = await prisma.submissionMedia.findFirst({
        where: { mediaId: { not: m.id }, media: { sha256: m.sha256, eventId: auth.eventId }, submission: { status: { notIn: ['DRAFT', 'SUPERSEDED'] } } },
      });
      if (other || m.duplicateOfId) duplicateFlag = true;
    }
    if (new Set(mediaLinks.map((l) => l.mediaId)).size !== mediaLinks.length) throw new HttpError(400, 'Each photo slot needs a different file.');

    let proposedPoints: number | null = null;
    if (challenge.scoring === 'FIXED') proposedPoints = challenge.points;
    if (challenge.scoring === 'STREET_SMART') proposedPoints = streetSmartScore(fields.street_name ?? '', 2, challenge.points).points;

    const now = new Date();
    const result = await prisma.$transaction(async (tx) => {
      // Supersede earlier pending attempts (never approved ones).
      await tx.submission.updateMany({
        where: { teamId: team.id, challengeId: challenge.id, id: { not: sub.id }, status: { in: challenge.kind === 'BONUS' ? ['SUBMITTED', 'RESUBMIT', 'DRAFT'] : ['SUBMITTED', 'DRAFT', 'APPROVED'] } },
        data: { status: 'SUPERSEDED' },
      });
      for (const l of mediaLinks) await tx.submissionMedia.create({ data: { submissionId: sub.id, ...l } });
      for (const l of mediaLinks) await tx.media.update({ where: { id: l.mediaId }, data: { teamId: team.id, purpose: challenge.kind === 'SELFIE' ? 'SELFIE' : 'SUBMISSION' } });
      const updated = await tx.submission.update({
        where: { id: sub.id },
        data: {
          status: challenge.kind === 'SELFIE' ? 'APPROVED' : 'SUBMITTED',
          fields: fields as never,
          consentConfirmed: body.consent,
          submittedAt: now,
          isLate: state.late,
          proposedPoints,
          duplicateFlag,
        },
      });
      if (challenge.kind === 'MAIN' && ctx.assignment && !state.late) {
        await tx.teamChallengeAssignment.update({ where: { id: ctx.assignment.id }, data: { status: 'SUBMITTED', completedAt: ctx.assignment.completedAt ?? now } });
      }
      if (challenge.kind === 'SELFIE' && mediaLinks[0]) {
        await tx.team.update({ where: { id: team.id }, data: { selfieMediaId: mediaLinks[0].mediaId } });
      }
      return updated;
    });

    await audit({ type: 'PARTICIPANT', id: auth.participant!.id, name: auth.participant!.name }, auth.eventId, 'submission.submit', 'Submission', sub.id, {
      team: team.name, challenge: challenge.title, late: state.late, duplicateFlag,
    });
    notifyTeam(team.id, ['race', 'team', 'gallery']);
    notifyAdmins(auth.eventId, ['admin', 'submissions', 'bonus', 'leaderboard', 'alerts']);
    if (challenge.kind !== 'BONUS') notifyEvent(auth.eventId, ['tracker', 'team']);
    // One-clock race: the next main challenge opens as soon as this one is in.
    if (challenge.kind === 'MAIN' && ctx.assignment && result.status === 'SUBMITTED') await unlockNextAfterSubmit(auth.eventId, team.id, ctx.assignment.round);
    return result;
  });
}

// ───────────────────────────── Bonus review ─────────────────────────────

async function recomputeAward(tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0], eventId: string, teamId: string, challengeId: string, adminName: string) {
  const best = await tx.submission.findFirst({
    where: { teamId, challengeId, status: 'APPROVED' },
    orderBy: [{ awardedPoints: 'desc' }, { submittedAt: 'asc' }],
  });
  if (!best) {
    await tx.bonusAward.deleteMany({ where: { teamId, challengeId } });
    return null;
  }
  return tx.bonusAward.upsert({
    where: { teamId_challengeId: { teamId, challengeId } },
    create: { eventId, teamId, challengeId, submissionId: best.id, points: best.awardedPoints ?? 0, awardedBy: adminName },
    update: { submissionId: best.id, points: best.awardedPoints ?? 0, awardedBy: adminName, awardedAt: new Date() },
  });
}

async function assertNotLocked(eventId: string) {
  const e = await loadEvent(eventId);
  if (e.resultsLockedAt) throw new HttpError(409, 'Results are locked. Unlock them before changing scores.');
}

export async function reviewBonus(
  eventId: string,
  actor: Actor,
  submissionId: string,
  action: 'APPROVE' | 'REJECT' | 'RESUBMIT' | 'REVERSE',
  opts: { reason?: string; streetName?: string } = {},
) {
  await assertNotLocked(eventId);
  const sub0 = await prisma.submission.findUnique({ where: { id: submissionId }, include: { challenge: true, team: true } });
  if (!sub0 || sub0.eventId !== eventId || sub0.challenge.kind !== 'BONUS') throw new HttpError(404, 'Bonus submission not found');
  return withLock(`bonus:${sub0.teamId}:${sub0.challengeId}`, async () => {
    const result = await prisma.$transaction(async (tx) => {
      const sub = await tx.submission.findUniqueOrThrow({ where: { id: submissionId } });
      const fields = (sub.fields ?? {}) as Record<string, string>;
      if (action === 'APPROVE') {
        if (sub.status === 'APPROVED' && opts.streetName === undefined) return { sub, changed: false }; // concurrent double-approve → no-op
        if (sub.status === 'DRAFT' || sub.status === 'SUPERSEDED') throw new HttpError(409, 'This submission is no longer active.');
        let points = sub0.challenge.points;
        const newFields = { ...fields };
        if (sub0.challenge.scoring === 'STREET_SMART') {
          const name = opts.streetName?.trim() || fields.street_name || '';
          if (opts.streetName?.trim()) newFields.street_name_verified = opts.streetName.trim();
          points = streetSmartScore(name, 2, sub0.challenge.points).points;
        }
        const updated = await tx.submission.update({
          where: { id: sub.id },
          data: { status: 'APPROVED', awardedPoints: points, reviewedBy: actor.name, reviewedAt: new Date(), reviewNote: opts.reason ?? null, fields: newFields as never },
        });
        await recomputeAward(tx, eventId, sub.teamId, sub.challengeId, actor.name);
        return { sub: updated, changed: true };
      }
      if (action === 'REVERSE') {
        if (sub.status !== 'APPROVED' && sub.status !== 'REJECTED') throw new HttpError(409, 'Only reviewed submissions can be reversed.');
        const updated = await tx.submission.update({ where: { id: sub.id }, data: { status: 'SUBMITTED', awardedPoints: null, reviewedBy: actor.name, reviewedAt: new Date(), reviewNote: opts.reason ?? 'Review reversed' } });
        await recomputeAward(tx, eventId, sub.teamId, sub.challengeId, actor.name);
        return { sub: updated, changed: true };
      }
      if (!opts.reason?.trim()) throw new HttpError(400, 'Please give a reason so the team knows what to fix.');
      const updated = await tx.submission.update({
        where: { id: sub.id },
        data: { status: action === 'REJECT' ? 'REJECTED' : 'RESUBMIT', awardedPoints: null, reviewedBy: actor.name, reviewedAt: new Date(), reviewNote: opts.reason },
      });
      await recomputeAward(tx, eventId, sub.teamId, sub.challengeId, actor.name);
      return { sub: updated, changed: true };
    });
    if (result.changed) {
      await audit(actor, eventId, `bonus.${action.toLowerCase()}`, 'Submission', submissionId, {
        team: sub0.team.name, challenge: sub0.challenge.title, reason: opts.reason, streetName: opts.streetName, points: result.sub.awardedPoints,
      });
      notifyTeam(sub0.teamId, ['race']);
      notifyAdmins(eventId, ['bonus', 'leaderboard', 'admin']);
    }
    return result.sub;
  });
}
