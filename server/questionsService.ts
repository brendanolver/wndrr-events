// NO FILTER question allocation + replacement, persisted in QuestionAssignment.
import { prisma } from './db';
import { HttpError, type Actor } from './auth';
import { allocateQuestions, pickReplacement, validatePool } from '../shared/questions';
import { loadEvent, settingsOf, withLock } from './eventService';
import { audit } from './audit';
import { notifyAdmins, notifyTeam } from './realtime';

export async function poolStatus(eventId: string) {
  const e = await loadEvent(eventId);
  const s = settingsOf(e);
  const [questions, teams, assignments] = await Promise.all([
    prisma.question.findMany({ where: { eventId } }),
    prisma.team.count({ where: { eventId } }),
    prisma.questionAssignment.findMany({ where: { eventId } }),
  ]);
  const allocated = assignments.length > 0;
  const validation = validatePool(questions, s.questions.perCategory, teams, s.questions.replacementBuffer, allocated ? new Set(assignments.map((a) => a.questionId)) : new Set());
  if (allocated) {
    // After allocation only replacements matter.
    validation.messages = validation.eligible < 1 ? ['No spare questions left for replacements'] : [];
    validation.ok = validation.eligible > 0;
  }
  return { allocated, validation };
}

export async function allocate(eventId: string, actor: Actor | null, opts: { force?: boolean } = {}) {
  return withLock(`questions:${eventId}`, async () => {
    const e = await loadEvent(eventId);
    const s = settingsOf(e);
    const existing = await prisma.questionAssignment.count({ where: { eventId } });
    if (existing > 0) {
      if (!opts.force) return { allocated: false, reason: 'already allocated' };
      const race = await prisma.raceState.findUnique({ where: { eventId } });
      if (race && race.status !== 'NOT_STARTED') throw new HttpError(409, 'Questions cannot be re-dealt once the race has started.');
      await prisma.questionAssignment.deleteMany({ where: { eventId } });
    }
    const [questions, teams] = await Promise.all([
      prisma.question.findMany({ where: { eventId } }),
      prisma.team.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' } }),
    ]);
    const v = validatePool(questions, s.questions.perCategory, teams.length, s.questions.replacementBuffer);
    if (!v.ok) throw new HttpError(409, `Question pool not ready: ${v.messages.join('; ')}`);
    const alloc = allocateQuestions(questions, s.questions.perCategory, teams.map((t) => t.id));
    await prisma.$transaction(
      Object.entries(alloc).flatMap(([teamId, qids]) =>
        qids.map((questionId, i) => prisma.questionAssignment.create({ data: { eventId, teamId, questionId, slot: i + 1 } })),
      ),
    );
    await audit(actor, eventId, 'questions.allocate', 'Event', eventId, { force: Boolean(opts.force) });
    notifyAdmins(eventId, ['questions']);
    return { allocated: true };
  });
}

export async function replaceQuestion(eventId: string, teamId: string, assignmentId: string, reason: string | undefined, actor: Actor) {
  return withLock(`questions:${eventId}`, async () => {
    const e = await loadEvent(eventId);
    const s = settingsOf(e);
    const a = await prisma.questionAssignment.findUnique({ where: { id: assignmentId }, include: { question: true } });
    if (!a || a.eventId !== eventId || a.teamId !== teamId) throw new HttpError(404, 'Question not found');
    if (a.status !== 'ACTIVE') throw new HttpError(409, 'That question was already replaced.');
    const replacedCount = await prisma.questionAssignment.count({ where: { teamId, status: 'REPLACED' } });
    if (actor.type === 'PARTICIPANT' && replacedCount >= s.questions.maxReplacementsPerTeam) {
      throw new HttpError(409, `Your team has used all ${s.questions.maxReplacementsPerTeam} replacements — ask Brendan or Lucy if you need another.`);
    }
    const [pool, used] = await Promise.all([
      prisma.question.findMany({ where: { eventId } }),
      prisma.questionAssignment.findMany({ where: { eventId }, select: { questionId: true } }),
    ]);
    const nextId = pickReplacement(pool, new Set(used.map((u) => u.questionId)), a.question.category);
    if (!nextId) throw new HttpError(409, 'No replacement questions are left. Skip this one — no penalty.');
    const created = await prisma.$transaction(async (tx) => {
      await tx.questionAssignment.update({ where: { id: a.id }, data: { status: 'REPLACED', replacedAt: new Date(), replacedReason: reason ?? null, replacedBy: actor.name } });
      return tx.questionAssignment.create({ data: { eventId, teamId, questionId: nextId, slot: a.slot } });
    });
    await audit(actor, eventId, 'questions.replace', 'QuestionAssignment', a.id, { from: a.questionId, to: nextId, reason });
    notifyTeam(teamId, ['race']);
    notifyAdmins(eventId, ['questions']);
    return created;
  });
}
