import { codeEvents, normaliseCode } from './routes/join';
// Test events: a full copy of the live configuration for rehearsals. Nothing here can touch an
// event that isn't flagged isTest — every entry point checks.
import crypto from 'node:crypto';
import { prisma } from './db';
import { HttpError, type Actor } from './auth';
import { audit } from './audit';
import { createSeedEvent } from './seed';
import { deleteObject, storeBuffer } from './storage';
import { loadEvent } from './eventService';
import { reviewBonus, slotsOf } from './submissions';
import { notifyAdmins, notifyEvent } from './realtime';

async function assertTest(eventId: string) {
  const e = await loadEvent(eventId);
  if (!e.isTest) throw new HttpError(403, 'This action only works on test events.');
  return e;
}

async function freeTestCode() {
  const used = new Set((await codeEvents()).map(({ s }) => normaliseCode(s.access.code)));
  if (!used.has('REHEARSAL')) return 'REHEARSAL';
  for (let i = 0; i < 50; i++) {
    const c = `TEST${Math.floor(1000 + Math.random() * 9000)}`;
    if (!used.has(c)) return c;
  }
  return `TEST${Date.now()}`;
}

export async function createTestEvent(actor: Actor) {
  const primary = await prisma.event.findFirst({ where: { isPrimary: true } });
  const stamp = new Date().toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  const ev = await createSeedEvent({ slug: `test-${Date.now()}`, name: `TEST — ${primary?.name ?? 'Event'} (${stamp})`, isTest: true, isPrimary: false });
  if (primary) {
    // Mirror the live configuration so rehearsals reflect real edits.
    // Its own sign-in code, so rehearsal phones can never land in the live event.
    const settings = { ...((primary.settings as Record<string, unknown>) ?? {}), access: { nameLogin: true, code: await freeTestCode() } };
    await prisma.event.update({ where: { id: ev.id }, data: { settings: settings as never, secret: primary.secret as never, startsAt: primary.startsAt } });
    const [liveChallenges, liveQuestions, liveCats, liveTeams, livePeople] = await Promise.all([
      prisma.challenge.findMany({ where: { eventId: primary.id } }),
      prisma.question.findMany({ where: { eventId: primary.id } }),
      prisma.drinkCategory.findMany({ where: { eventId: primary.id }, include: { items: true } }),
      prisma.team.findMany({ where: { eventId: primary.id } }),
      prisma.participant.findMany({ where: { eventId: primary.id } }),
    ]);
    for (const c of liveChallenges) {
      const { id: _id, eventId: _e, createdAt: _c, updatedAt: _u, ...rest } = c;
      await prisma.challenge.upsert({ where: { eventId_code: { eventId: ev.id, code: c.code } }, create: { ...rest, eventId: ev.id } as never, update: rest as never });
    }
    for (const q of liveQuestions) {
      await prisma.question.upsert({
        where: { eventId_number: { eventId: ev.id, number: q.number } },
        create: { eventId: ev.id, number: q.number, text: q.text, category: q.category, active: q.active, flagged: q.flagged, flagReason: q.flagReason, approved: q.approved, replaceable: q.replaceable },
        update: { text: q.text, category: q.category, active: q.active, flagged: q.flagged, flagReason: q.flagReason, approved: q.approved, replaceable: q.replaceable },
      });
    }
    await prisma.drinkCategory.deleteMany({ where: { eventId: ev.id } });
    for (const cat of liveCats) {
      const nc = await prisma.drinkCategory.create({ data: { eventId: ev.id, name: cat.name, sortOrder: cat.sortOrder } });
      for (const it of cat.items) await prisma.drinkMenuItem.create({ data: { eventId: ev.id, categoryId: nc.id, name: it.name, description: it.description, available: it.available, sortOrder: it.sortOrder } });
    }
    // Mirror team names/colours and participant names/allocations.
    const testTeams = await prisma.team.findMany({ where: { eventId: ev.id } });
    for (const lt of liveTeams) {
      const tt = testTeams.find((t) => t.slug === lt.slug);
      if (tt) await prisma.team.update({ where: { id: tt.id }, data: { name: lt.name, color: lt.color, tagline: lt.tagline } });
    }
    const testPeople = await prisma.participant.findMany({ where: { eventId: ev.id }, orderBy: { sortOrder: 'asc' } });
    const live = livePeople.filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder);
    for (const [i, tp] of testPeople.entries()) {
      const lp = live[i];
      if (!lp) continue;
      const lt = liveTeams.find((t) => t.id === lp.teamId);
      const tt = lt ? testTeams.find((t) => t.slug === lt.slug) : null;
      await prisma.participant.update({ where: { id: tp.id }, data: { name: lp.name, teamId: tt?.id ?? tp.teamId } });
    }
  }
  await audit(actor, ev.id, 'test.create', 'Event', ev.id);
  return ev;
}

async function purgeMedia(eventId: string) {
  const media = await prisma.media.findMany({ where: { eventId } });
  for (const m of media) if (m.storageKey) await deleteObject(m.storageKey);
  await prisma.media.deleteMany({ where: { eventId } });
}

export async function resetTestEvent(eventId: string, actor: Actor) {
  await assertTest(eventId);
  await prisma.$transaction([
    prisma.bonusAward.deleteMany({ where: { eventId } }),
    prisma.submission.deleteMany({ where: { eventId } }),
    prisma.judgeScore.deleteMany({ where: { eventId } }),
    prisma.finalResult.deleteMany({ where: { eventId } }),
    prisma.tieDecision.deleteMany({ where: { eventId } }),
    prisma.questionAssignment.deleteMany({ where: { eventId } }),
    prisma.drinkOrder.deleteMany({ where: { eventId } }),
    prisma.announcement.deleteMany({ where: { eventId } }),
    prisma.eventStateTransition.deleteMany({ where: { eventId } }),
    prisma.raceState.update({ where: { eventId }, data: { status: 'NOT_STARTED', round: 0, phase: 'NONE', phaseStartedAt: null, phaseEndsAt: null, pausedRemainingMs: null, startedAt: null, endedAt: null } }),
    prisma.teamChallengeAssignment.updateMany({ where: { eventId }, data: { status: 'LOCKED', unlockedAt: null, deadlineAt: null, completedAt: null, isLate: false, resolvedReason: null, resolvedBy: null } }),
    prisma.team.updateMany({ where: { eventId }, data: { captainId: null, captainConfirmedAt: null, selfieMediaId: null, readyOverride: false, destinationUnlockedAt: null, onOurWayAt: null, eta: null, arrivedAt: null } }),
    prisma.event.update({ where: { id: eventId }, data: { stage: 'PRE_EVENT', paused: false, pausedMessage: null, teamRevealAt: null, resultsLockedAt: null, resultsLockedBy: null, resultsRevealAt: null, presentation: { screen: 'home', slide: 0, highlightsOnly: false } as never } }),
  ]);
  await purgeMedia(eventId);
  await audit(actor, eventId, 'test.reset', 'Event', eventId);
  notifyEvent(eventId, ['state', 'home', 'team', 'race', 'tracker', 'results', 'gallery', 'drinks', 'announcements', 'destination', 'itinerary']);
  notifyAdmins(eventId, ['admin', 'leaderboard', 'bonus', 'submissions', 'judging', 'drinks', 'presentation', 'teams']);
}

export async function deleteTestEvent(eventId: string, actor: Actor) {
  await assertTest(eventId);
  await purgeMedia(eventId);
  await prisma.event.delete({ where: { id: eventId } });
  await audit(actor, null, 'test.delete', 'Event', eventId);
}

// ───────────────────────────── Simulation ─────────────────────────────

const STREETS = ['Wendover Drive', 'Drewery Lane', 'Flinders Street', 'Swanston Street', 'Hardware Lane', 'Degraves Street', 'Warburton Lane', 'Rainbow Alley'];

async function placeholderMedia(eventId: string, teamId: string, label: string, color: string, purpose: string) {
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1500" viewBox="0 0 1200 1500"><rect width="1200" height="1500" fill="#111"/><rect x="40" y="40" width="1120" height="1420" fill="none" stroke="${color}" stroke-width="6"/><text x="600" y="700" fill="${color}" font-family="Arial Black,Arial" font-size="88" text-anchor="middle">TEST</text><text x="600" y="820" fill="#fff" font-family="Arial" font-size="48" text-anchor="middle">${label.replace(/[<&>"]/g, '')}</text><text x="600" y="900" fill="#888" font-family="Arial" font-size="32" text-anchor="middle">${new Date().toISOString()}</text></svg>`;
  const buf = Buffer.from(svg);
  const key = `${eventId}/simulated/${id}.svg`;
  await storeBuffer(key, buf, 'image/svg+xml');
  return prisma.media.create({
    data: { eventId, teamId, kind: 'IMAGE', mime: 'image/svg+xml', size: buf.length, receivedBytes: buf.length, sha256: crypto.randomBytes(32).toString('hex'), storageKey: key, status: 'STORED', purpose, originalName: `${label}.svg`, storedAt: new Date() },
  });
}

export async function simulate(eventId: string, what: string, actor: Actor) {
  await assertTest(eventId);
  const out: Record<string, number> = {};
  const teams = await prisma.team.findMany({ where: { eventId }, include: { members: { where: { active: true }, orderBy: { sortOrder: 'asc' } } } });
  const does = (k: string) => what === k || what === 'all';

  if (does('captains')) {
    out.captains = 0;
    for (const t of teams) if (!t.captainId && t.members[0]) {
      await prisma.team.update({ where: { id: t.id }, data: { captainId: t.members[0].id, captainConfirmedAt: new Date() } });
      t.captainId = t.members[0].id;
      out.captains++;
    }
  }
  if (does('selfies')) {
    out.selfies = 0;
    const selfie = await prisma.challenge.findFirst({ where: { eventId, kind: 'SELFIE' } });
    for (const t of teams) if (!t.selfieMediaId) {
      const m = await placeholderMedia(eventId, t.id, `${t.name} selfie`, t.color, 'SELFIE');
      if (selfie) {
        const sub = await prisma.submission.create({ data: { eventId, teamId: t.id, challengeId: selfie.id, idempotencyKey: crypto.randomUUID(), status: 'APPROVED', submittedAt: new Date(), submittedById: t.captainId } });
        await prisma.submissionMedia.create({ data: { submissionId: sub.id, mediaId: m.id, slotKey: 'photo' } });
      }
      await prisma.team.update({ where: { id: t.id }, data: { selfieMediaId: m.id } });
      out.selfies++;
    }
  }
  if (does('main')) {
    out.main = 0;
    let targets = await prisma.teamChallengeAssignment.findMany({ where: { eventId, status: { in: ['ACTIVE', 'TIMED_OUT'] } }, include: { challenge: true, team: true } });
    if (!targets.length && what === 'all') targets = await prisma.teamChallengeAssignment.findMany({ where: { eventId, status: 'LOCKED' }, include: { challenge: true, team: true } });
    for (const a of targets) {
      const sub = await prisma.submission.create({
        data: { eventId, teamId: a.teamId, challengeId: a.challengeId, assignmentId: a.id, idempotencyKey: crypto.randomUUID(), status: 'SUBMITTED', submittedAt: new Date(), consentConfirmed: true, submittedById: a.team.captainId, fields: a.challenge.code === 'M03' ? { instagram_url: 'https://www.instagram.com/p/TEST123/' } as never : {} as never },
      });
      for (const slot of slotsOf(a.challenge)) {
        if (slot.kind === 'url' || slot.kind === 'text') continue;
        const m = await placeholderMedia(eventId, a.teamId, `${a.team.name} · ${a.challenge.title} · ${slot.label}`, a.team.color, 'SUBMISSION');
        await prisma.submissionMedia.create({ data: { submissionId: sub.id, mediaId: m.id, slotKey: slot.key } });
      }
      await prisma.teamChallengeAssignment.update({ where: { id: a.id }, data: { status: 'SUBMITTED', completedAt: new Date() } });
      out.main++;
    }
  }
  if (does('bonus')) {
    out.bonus = 0;
    const bonus = await prisma.challenge.findMany({ where: { eventId, kind: 'BONUS', active: true } });
    for (const t of teams) {
      const picks = bonus.filter(() => Math.random() < 0.7);
      for (const c of picks) {
        const exists = await prisma.submission.findFirst({ where: { teamId: t.id, challengeId: c.id, status: { in: ['SUBMITTED', 'APPROVED'] } } });
        if (exists) continue;
        const fields: Record<string, string> = {};
        if (c.scoring === 'STREET_SMART') fields.street_name = STREETS[Math.floor(Math.random() * STREETS.length)];
        if (slotsOf(c).some((s) => s.key === 'explanation')) fields.explanation = `Test explanation for ${t.name}`;
        const { streetSmartScore } = await import('../shared/scoring');
        const sub = await prisma.submission.create({
          data: { eventId, teamId: t.id, challengeId: c.id, idempotencyKey: crypto.randomUUID(), status: 'SUBMITTED', submittedAt: new Date(), consentConfirmed: true, submittedById: t.captainId, fields: fields as never, proposedPoints: c.scoring === 'STREET_SMART' ? streetSmartScore(fields.street_name).points : c.points },
        });
        for (const slot of slotsOf(c)) {
          if (slot.kind === 'url' || slot.kind === 'text') continue;
          const m = await placeholderMedia(eventId, t.id, `${t.name} · ${c.title}`, t.color, 'SUBMISSION');
          await prisma.submissionMedia.create({ data: { submissionId: sub.id, mediaId: m.id, slotKey: slot.key } });
        }
        out.bonus++;
      }
    }
  }
  if (does('approvals')) {
    out.approvals = 0;
    const pending = await prisma.submission.findMany({ where: { eventId, status: 'SUBMITTED', challenge: { kind: 'BONUS' } } });
    for (const p of pending) {
      await reviewBonus(eventId, actor, p.id, Math.random() < 0.85 ? 'APPROVE' : 'REJECT', { reason: 'Simulated review' });
      out.approvals++;
    }
  }
  if (does('scores')) {
    out.scores = 0;
    const [judges, criteria, subs] = await Promise.all([
      prisma.adminUser.findMany({ where: { isJudge: true } }),
      prisma.scoringCriterion.findMany({ where: { eventId } }),
      prisma.submission.findMany({ where: { eventId, status: 'SUBMITTED', challenge: { kind: 'MAIN' } } }),
    ]);
    for (const s of subs) for (const j of judges) for (const c of criteria) {
      const points = Math.round(c.maxPoints * (0.55 + Math.random() * 0.45));
      await prisma.judgeScore.upsert({
        where: { teamId_challengeId_adminId_criterionId: { teamId: s.teamId, challengeId: s.challengeId, adminId: j.id, criterionId: c.id } },
        create: { eventId, teamId: s.teamId, challengeId: s.challengeId, adminId: j.id, criterionId: c.id, points },
        update: { points },
      });
      out.scores++;
    }
  }
  if (does('drinks')) {
    out.drinks = 0;
    let items = await prisma.drinkMenuItem.findMany({ where: { eventId, available: true } });
    if (!items.length) {
      const cat = (await prisma.drinkCategory.findFirst({ where: { eventId } })) ?? (await prisma.drinkCategory.create({ data: { eventId, name: 'Test drinks' } }));
      for (const n of ['TEST Spritz', 'TEST Lager', 'TEST Sparkling', 'TEST Soda']) await prisma.drinkMenuItem.create({ data: { eventId, categoryId: cat.id, name: n } });
      items = await prisma.drinkMenuItem.findMany({ where: { eventId, available: true } });
    }
    const people = await prisma.participant.findMany({ where: { eventId, active: true } });
    for (const p of people) {
      const no = Math.random() < 0.1;
      await prisma.drinkOrder.upsert({
        where: { participantId: p.id },
        create: { eventId, participantId: p.id, noDrink: no, drinkItemId: no ? null : items[Math.floor(Math.random() * items.length)].id },
        update: {},
      });
      out.drinks++;
    }
  }
  await audit(actor, eventId, 'test.simulate', 'Event', eventId, { what, out });
  notifyEvent(eventId, ['state', 'team', 'race', 'tracker', 'gallery', 'drinks']);
  notifyAdmins(eventId, ['admin', 'leaderboard', 'bonus', 'submissions', 'judging', 'drinks', 'teams', 'presentation']);
  return out;
}
