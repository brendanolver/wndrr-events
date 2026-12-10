// Race engine — synchronised rounds driven by authoritative server timestamps persisted in RaceState.
// A 1-second ticker advances phases; every transition is written to Postgres before being broadcast,
// so a restart (or redeploy) mid-race simply resumes from the stored phaseEndsAt.
import { prisma } from './db';
import { HttpError, type Actor } from './auth';
import { audit } from './audit';
import { loadEvent, settingsOf, setStage, withLock } from './eventService';
import { notifyAdmins, notifyEvent, emitToEvent } from './realtime';
import { allocate } from './questionsService';
import type { RacePublicState } from '../shared/types';
import { stageAtLeast } from '../shared/constants';

export async function racePublic(eventId: string): Promise<RacePublicState> {
  const [race, e] = await Promise.all([prisma.raceState.findUnique({ where: { eventId } }), loadEvent(eventId)]);
  const s = settingsOf(e);
  return {
    status: (race?.status ?? 'NOT_STARTED') as RacePublicState['status'],
    round: race?.round ?? 0,
    rounds: s.race.rounds,
    phase: (race?.phase ?? 'NONE') as RacePublicState['phase'],
    phaseEndsAt: race?.phaseEndsAt?.toISOString() ?? null,
    pausedRemainingMs: race?.pausedRemainingMs ?? null,
    startedAt: race?.startedAt?.toISOString() ?? null,
    endedAt: race?.endedAt?.toISOString() ?? null,
    challengeMinutes: s.race.challengeMinutes,
    transitionMinutes: s.race.transitionMinutes,
    finishBy: isFinishBy(s),
    serverTime: new Date().toISOString(),
  };
}

type Settings = ReturnType<typeof settingsOf>;

/** One race clock for every challenge, counting down to a set time (settings.race.finishBy, e.g. '12:30'). */
export function isFinishBy(s: Settings) {
  return /^\d{1,2}:\d{2}$/.test((s.race.finishBy ?? '').trim());
}

/** The finish time for a race starting now: today's finishBy in Melbourne. If that is less than 10 minutes away
 *  (e.g. a rehearsal in the afternoon), the race instead runs for rounds × challengeMinutes. */
export function finishTimeFor(s: Settings, now: Date): Date {
  const [h, m] = (s.race.finishBy ?? '').trim().split(':').map(Number);
  const tz = 'Australia/Melbourne';
  const wall = (d: Date) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
    return { y: +p.year, mo: +p.month, d: +p.day, ms: Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) };
  };
  const today = wall(now);
  const guess = Date.UTC(today.y, today.mo - 1, today.d, h, m);
  const offset = wall(new Date(guess)).ms - guess; // Melbourne's UTC offset at that moment
  const target = new Date(guess - offset);
  if (target.getTime() - now.getTime() >= 10 * 60_000) return target;
  return new Date(now.getTime() + s.race.rounds * s.race.challengeMinutes * 60_000);
}

function broadcastRace(eventId: string) {
  racePublic(eventId).then((r) => emitToEvent(eventId, 'race', r)).catch(() => {});
  notifyEvent(eventId, ['race', 'tracker', 'state']);
  notifyAdmins(eventId, ['admin', 'race-admin']);
}

async function ensureRaceRow(eventId: string) {
  return (await prisma.raceState.findUnique({ where: { eventId } })) ?? prisma.raceState.create({ data: { eventId } });
}

async function unlockRound(eventId: string, round: number, endsAt: Date) {
  await prisma.teamChallengeAssignment.updateMany({
    where: { eventId, round, status: 'LOCKED' },
    data: { status: 'ACTIVE', unlockedAt: new Date(), deadlineAt: endsAt },
  });
}

/** Ends a challenge round: anything still ACTIVE without a submission times out (media preserved). */
async function closeRound(eventId: string, round: number | 'all') {
  const timedOut = await prisma.teamChallengeAssignment.findMany({ where: { eventId, ...(round === 'all' ? {} : { round }), status: 'ACTIVE' }, include: { team: true, challenge: true } });
  if (timedOut.length) {
    await prisma.teamChallengeAssignment.updateMany({ where: { id: { in: timedOut.map((a) => a.id) } }, data: { status: 'TIMED_OUT' } });
    for (const a of timedOut) {
      await audit(null, eventId, 'race.timeout', 'TeamChallengeAssignment', a.id, { team: a.team.name, challenge: a.challenge.title, round: a.round });
    }
    notifyAdmins(eventId, ['alerts']);
  }
}

export async function startRace(eventId: string, actor: Actor, opts: { skipQuestionCheck?: boolean } = {}) {
  return withLock(`race:${eventId}`, async () => {
    const race = await ensureRaceRow(eventId);
    if (race.status !== 'NOT_STARTED') throw new HttpError(409, 'The race has already started.');
    const e = await loadEvent(eventId);
    const s = settingsOf(e);
    const teams = await prisma.team.findMany({ where: { eventId }, include: { assignments: true } });
    for (const t of teams) {
      for (let r = 1; r <= s.race.rounds; r++) {
        if (!t.assignments.find((a) => a.round === r)) throw new HttpError(409, `${t.name} has no challenge assigned for round ${r}. Fix the rotation first.`);
      }
    }
    // Deal NO FILTER questions now if not already done (validates the pool).
    if (!opts.skipQuestionCheck) await allocate(eventId, actor);
    const now = new Date();
    const endsAt = isFinishBy(s) ? finishTimeFor(s, now) : new Date(now.getTime() + s.race.challengeMinutes * 60_000);
    await prisma.raceState.update({
      where: { eventId },
      data: { status: 'ACTIVE', round: 1, phase: 'CHALLENGE', phaseStartedAt: now, phaseEndsAt: endsAt, startedAt: now, pausedRemainingMs: null, endedAt: null },
    });
    await unlockRound(eventId, 1, endsAt);
    await audit(actor, eventId, 'race.start', 'RaceState', eventId);
    if (e.stage !== 'RACE_ACTIVE') await setStage(eventId, 'RACE_ACTIVE', actor, 'Race started');
    broadcastRace(eventId);
  });
}

/** Moves to the next phase immediately (used by the ticker and by the admin "advance" control). */
async function advancePhaseLocked(eventId: string, actor: Actor | null, onlyIfDue = false) {
  const race = await ensureRaceRow(eventId);
  if (race.status !== 'ACTIVE' && race.status !== 'PAUSED') return;
  if (onlyIfDue && (race.status !== 'ACTIVE' || !race.phaseEndsAt || race.phaseEndsAt.getTime() > Date.now())) return;
  const e = await loadEvent(eventId);
  const s = settingsOf(e);
  const now = new Date();
  if (isFinishBy(s)) {
    // One clock: there are no rounds to advance. The ticker ends the race at the finish time.
    if (!onlyIfDue) throw new HttpError(409, 'This race runs on one clock to the finish time — use Extend to add time or End race to stop it.');
    await finishRaceLocked(eventId, actor, 'Finish time reached');
    return;
  }
  if (race.phase === 'CHALLENGE') {
    await closeRound(eventId, race.round);
    if (race.round >= s.race.rounds) {
      await finishRaceLocked(eventId, actor, 'All rounds complete');
      return;
    }
    if (s.race.transitionMinutes > 0) {
      await prisma.raceState.update({
        where: { eventId },
        data: { status: 'ACTIVE', phase: 'TRANSITION', phaseStartedAt: now, phaseEndsAt: new Date(now.getTime() + s.race.transitionMinutes * 60_000), pausedRemainingMs: null },
      });
      await audit(actor, eventId, 'race.transition', 'RaceState', eventId, { afterRound: race.round });
      broadcastRace(eventId);
      return;
    }
  }
  // TRANSITION (or zero-length transition) → next round's challenge
  const round = race.round + 1;
  const endsAt = new Date(now.getTime() + s.race.challengeMinutes * 60_000);
  await prisma.raceState.update({
    where: { eventId },
    data: { status: 'ACTIVE', round, phase: 'CHALLENGE', phaseStartedAt: now, phaseEndsAt: endsAt, pausedRemainingMs: null },
  });
  await unlockRound(eventId, round, endsAt);
  await audit(actor, eventId, 'race.round', 'RaceState', eventId, { round });
  broadcastRace(eventId);
}

async function finishRaceLocked(eventId: string, actor: Actor | null, reason: string) {
  const race = await ensureRaceRow(eventId);
  if (race.status === 'ENDED') return;
  await closeRound(eventId, 'all'); // nothing stays live once the race is over (incl. challenges started early)
  const now = new Date();
  await prisma.raceState.update({ where: { eventId }, data: { status: 'ENDED', phase: 'NONE', phaseEndsAt: null, pausedRemainingMs: null, endedAt: now } });
  await audit(actor, eventId, 'race.end', 'RaceState', eventId, { reason });
  const e = await loadEvent(eventId);
  const s = settingsOf(e);
  if (!stageAtLeast(e.stage, 'RACE_COMPLETED')) await setStage(eventId, 'RACE_COMPLETED', actor, reason);
  if (s.features.autoUnlockDestinationOnRaceEnd) await unlockDestination(eventId, 'all', actor, 'Race concluded');
  broadcastRace(eventId);
}

export function advancePhase(eventId: string, actor: Actor) {
  return withLock(`race:${eventId}`, () => advancePhaseLocked(eventId, actor));
}
export function endRace(eventId: string, actor: Actor) {
  return withLock(`race:${eventId}`, () => finishRaceLocked(eventId, actor, 'Hard cutoff by admin'));
}

async function shiftEarlyDeadlines(eventId: string, round: number, ms: number) {
  if (ms <= 0) return;
  const early = await prisma.teamChallengeAssignment.findMany({ where: { eventId, round: { gt: round }, status: 'ACTIVE', deadlineAt: { not: null } } });
  for (const a of early) await prisma.teamChallengeAssignment.update({ where: { id: a.id }, data: { deadlineAt: new Date(a.deadlineAt!.getTime() + ms) } });
}

export async function pauseRace(eventId: string, actor: Actor) {
  return withLock(`race:${eventId}`, async () => {
    const race = await ensureRaceRow(eventId);
    if (race.status !== 'ACTIVE' || !race.phaseEndsAt) throw new HttpError(409, 'Race is not running.');
    const remaining = Math.max(0, race.phaseEndsAt.getTime() - Date.now());
    await prisma.raceState.update({ where: { eventId }, data: { status: 'PAUSED', pausedRemainingMs: remaining } });
    await audit(actor, eventId, 'race.pause', 'RaceState', eventId, { remainingMs: remaining });
    broadcastRace(eventId);
  });
}

export async function resumeRace(eventId: string, actor: Actor) {
  return withLock(`race:${eventId}`, async () => {
    const race = await ensureRaceRow(eventId);
    if (race.status !== 'PAUSED') throw new HttpError(409, 'Race is not paused.');
    const endsAt = new Date(Date.now() + (race.pausedRemainingMs ?? 0));
    await prisma.raceState.update({ where: { eventId }, data: { status: 'ACTIVE', phaseEndsAt: endsAt, pausedRemainingMs: null } });
    if (isFinishBy(settingsOf(await loadEvent(eventId)))) {
      await prisma.teamChallengeAssignment.updateMany({ where: { eventId, status: 'ACTIVE' }, data: { deadlineAt: endsAt } });
      await audit(actor, eventId, 'race.resume', 'RaceState', eventId);
      broadcastRace(eventId);
      return;
    }
    if (race.phase === 'CHALLENGE') {
      await prisma.teamChallengeAssignment.updateMany({ where: { eventId, round: race.round, status: 'ACTIVE' }, data: { deadlineAt: endsAt } });
    }
    // Challenges started early (ahead of the round clock) run on their own deadline: add the paused time.
    const pausedAt = race.phaseEndsAt ? race.phaseEndsAt.getTime() - (race.pausedRemainingMs ?? 0) : null;
    if (pausedAt) await shiftEarlyDeadlines(eventId, race.round, Date.now() - pausedAt);
    await audit(actor, eventId, 'race.resume', 'RaceState', eventId);
    broadcastRace(eventId);
  });
}

export async function extendPhase(eventId: string, actor: Actor, minutes: number) {
  return withLock(`race:${eventId}`, async () => {
    const race = await ensureRaceRow(eventId);
    const ms = Math.round(minutes * 60_000);
    if (race.status === 'PAUSED') {
      await prisma.raceState.update({ where: { eventId }, data: { pausedRemainingMs: Math.max(0, (race.pausedRemainingMs ?? 0) + ms) } });
    } else if (race.status === 'ACTIVE' && race.phaseEndsAt) {
      const endsAt = new Date(Math.max(Date.now(), race.phaseEndsAt.getTime() + ms));
      await prisma.raceState.update({ where: { eventId }, data: { phaseEndsAt: endsAt } });
      if (isFinishBy(settingsOf(await loadEvent(eventId)))) {
        await prisma.teamChallengeAssignment.updateMany({ where: { eventId, status: 'ACTIVE' }, data: { deadlineAt: endsAt } });
      } else if (race.phase === 'CHALLENGE') {
        await prisma.teamChallengeAssignment.updateMany({ where: { eventId, round: race.round, status: 'ACTIVE' }, data: { deadlineAt: endsAt } });
      }
      // Not applied to challenges a team started early: their own deadline must stay inside their round.
    } else throw new HttpError(409, 'Race is not running.');
    await audit(actor, eventId, 'race.extend', 'RaceState', eventId, { minutes });
    broadcastRace(eventId);
  });
}

/**
 * A team that has finished its current main challenge (submitted, or its own time is up) can start its
 * next one straight away instead of waiting for the round clock. The early challenge gets a full
 * challengeMinutes from now on its own deadline; the shared round clock carries on for everyone else.
 */
export async function startNextEarly(eventId: string, teamId: string, actor: Actor) {
  return withLock(`race:${eventId}`, async () => {
    const race = await ensureRaceRow(eventId);
    if (race.status !== 'ACTIVE') throw new HttpError(409, race.status === 'PAUSED' ? 'The race is paused — wait for Brendan or Lucy to resume it.' : 'The race isn’t running.');
    const s = settingsOf(await loadEvent(eventId));
    const list = await prisma.teamChallengeAssignment.findMany({ where: { teamId }, orderBy: { round: 'asc' }, include: { challenge: true } });
    const current = [...list].reverse().find((a) => a.status !== 'LOCKED');
    const next = list.find((a) => a.status === 'LOCKED' && a.round <= s.race.rounds);
    if (!current || !next) throw new HttpError(409, 'There’s no next challenge to start.');
    if (next.round !== current.round + 1) throw new HttpError(409, 'Finish your current challenge first.');
    const now = new Date();
    const ownTimeUp = current.status === 'ACTIVE' && current.deadlineAt !== null && current.deadlineAt.getTime() <= now.getTime();
    if (current.status === 'ACTIVE' && !ownTimeUp) throw new HttpError(409, 'Submit your current challenge first.');
    const deadlineAt = isFinishBy(s) && race.phaseEndsAt ? race.phaseEndsAt : new Date(now.getTime() + s.race.challengeMinutes * 60_000);
    const updated = await prisma.teamChallengeAssignment.updateMany({ where: { id: next.id, status: 'LOCKED' }, data: { status: 'ACTIVE', unlockedAt: now, deadlineAt } });
    if (!updated.count) throw new HttpError(409, 'That challenge has already started.');
    await audit(actor, eventId, 'race.next_early', 'TeamChallengeAssignment', next.id, { round: next.round, challenge: next.challenge.title, raceRound: race.round, phase: race.phase });
    notifyEvent(eventId, ['race', 'tracker', 'state']);
    notifyAdmins(eventId, ['admin', 'race-admin', 'alerts']);
    return { round: next.round, deadlineAt, challengeId: next.challengeId };
  });
}

/** Admin escape hatch: reset race state for a TEST event only. */
export async function resetRace(eventId: string, actor: Actor) {
  const e = await loadEvent(eventId);
  if (!e.isTest) throw new HttpError(403, 'Race reset is only available on test events.');
  return withLock(`race:${eventId}`, async () => {
    await prisma.raceState.update({ where: { eventId }, data: { status: 'NOT_STARTED', round: 0, phase: 'NONE', phaseStartedAt: null, phaseEndsAt: null, pausedRemainingMs: null, startedAt: null, endedAt: null } });
    await prisma.teamChallengeAssignment.updateMany({ where: { eventId }, data: { status: 'LOCKED', unlockedAt: null, deadlineAt: null, completedAt: null, isLate: false, resolvedReason: null, resolvedBy: null } });
    await audit(actor, eventId, 'race.reset', 'RaceState', eventId);
    broadcastRace(eventId);
  });
}

export async function unlockDestination(eventId: string, target: 'all' | string[], actor: Actor | null, reason?: string) {
  const where = target === 'all' ? { eventId, destinationUnlockedAt: null } : { eventId, id: { in: target }, destinationUnlockedAt: null };
  const teams = await prisma.team.findMany({ where });
  if (!teams.length) return 0;
  await prisma.team.updateMany({ where: { id: { in: teams.map((t) => t.id) } }, data: { destinationUnlockedAt: new Date() } });
  await audit(actor, eventId, 'destination.unlock', 'Team', undefined, { teams: teams.map((t) => t.name), reason });
  const e = await loadEvent(eventId);
  const remaining = await prisma.team.count({ where: { eventId, destinationUnlockedAt: null } });
  if (remaining === 0 && !stageAtLeast(e.stage, 'DESTINATION_REVEALED')) await setStage(eventId, 'DESTINATION_REVEALED', actor, 'All teams unlocked the destination');
  for (const t of teams) emitToEvent(eventId, 'destination', { teamId: t.id });
  notifyEvent(eventId, ['destination', 'state', 'itinerary', 'drinks', 'home']);
  notifyAdmins(eventId, ['admin', 'arrivals']);
  return teams.length;
}

/** One-clock race: submitting a main challenge unlocks the team's next one straight away. */
export async function unlockNextAfterSubmit(eventId: string, teamId: string, round: number) {
  return withLock(`race:${eventId}`, async () => {
    const s = settingsOf(await loadEvent(eventId));
    if (!isFinishBy(s) || round >= s.race.rounds) return;
    const race = await ensureRaceRow(eventId);
    if (race.status !== 'ACTIVE' && race.status !== 'PAUSED') return;
    const deadlineAt = race.status === 'PAUSED' ? new Date(Date.now() + (race.pausedRemainingMs ?? 0)) : race.phaseEndsAt;
    const updated = await prisma.teamChallengeAssignment.updateMany({ where: { teamId, round: round + 1, status: 'LOCKED' }, data: { status: 'ACTIVE', unlockedAt: new Date(), deadlineAt } });
    if (updated.count) {
      notifyEvent(eventId, ['race', 'tracker', 'state']);
      notifyAdmins(eventId, ['admin', 'race-admin']);
    }
  });
}

/** A team that has finished every main challenge reveals the secret destination for itself (and opens its drink orders). */
export async function revealForFinishedTeam(eventId: string, teamId: string, actor: Actor) {
  const race = await ensureRaceRow(eventId);
  if (race.status === 'NOT_STARTED') throw new HttpError(409, 'The race hasn’t started yet.');
  const s = settingsOf(await loadEvent(eventId));
  const list = await prisma.teamChallengeAssignment.findMany({ where: { teamId, round: { lte: s.race.rounds } } });
  if (!list.length || list.some((a) => a.status === 'LOCKED' || a.status === 'ACTIVE')) throw new HttpError(409, 'Finish all your main challenges first.');
  const n = await unlockDestination(eventId, [teamId], actor, 'Finished all main challenges');
  return { unlocked: n > 0 };
}

export async function relockDestination(eventId: string, teamId: string, actor: Actor) {
  await prisma.team.update({ where: { id: teamId }, data: { destinationUnlockedAt: null } });
  await audit(actor, eventId, 'destination.relock', 'Team', teamId);
  notifyEvent(eventId, ['destination', 'state', 'itinerary', 'drinks', 'home']);
  notifyAdmins(eventId, ['admin', 'arrivals']);
}

let ticker: NodeJS.Timeout | null = null;
export function startTicker() {
  if (ticker) return;
  let running = false;
  ticker = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const due = await prisma.raceState.findMany({ where: { status: 'ACTIVE', phaseEndsAt: { lte: new Date() } } });
      for (const r of due) await withLock(`race:${r.eventId}`, () => advancePhaseLocked(r.eventId, null, true));
    } catch (e) {
      console.error('[race] tick failed', e);
    } finally {
      running = false;
    }
  }, 1000);
}
export function stopTicker() {
  if (ticker) clearInterval(ticker);
  ticker = null;
}
