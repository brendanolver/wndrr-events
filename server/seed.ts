// Idempotent seeding: admins from env vars, and the primary event the first time the app boots.
import { prisma } from './db';
import { env } from './env';
import { hashPassword, randomToken, verifyPassword } from './crypto';
import { issueInvitation } from './auth';
import { applyContentUpdates } from './contentUpdates';
import {
  CHALLENGES, CRITERIA, DEFAULT_SECRET, DEFAULT_SETTINGS, DRINK_CATEGORIES, EVENT_NAME, EVENT_SLUG,
  EVENT_STARTS_AT, ITINERARY, QUESTIONS, ROTATION, TEAMS, mel,
} from './seedData';

export async function ensureAdmins() {
  for (const a of env.admins) {
    const existing = await prisma.adminUser.findUnique({ where: { username: a.username } });
    if (!existing) {
      const password = a.password ?? (env.isProd ? null : `${a.username}-${randomToken(6)}`);
      if (!password) {
        console.warn(`[seed] ADMIN_${a.username.toUpperCase()}_PASSWORD not set — admin "${a.username}" not created`);
        continue;
      }
      await prisma.adminUser.create({ data: { username: a.username, displayName: a.displayName, passwordHash: hashPassword(password) } });
      console.log(`[seed] created admin ${a.username}${a.password ? '' : ` (dev password: ${password})`}`);
    } else if (a.password && !verifyPassword(a.password, existing.passwordHash)) {
      // The Railway variable is the password: changing it (which redeploys) takes effect on boot,
      // and signs that admin out everywhere so only the new password works.
      await prisma.adminUser.update({ where: { id: existing.id }, data: { passwordHash: hashPassword(a.password) } });
      const { count } = await prisma.session.deleteMany({ where: { adminId: existing.id } });
      console.log(`[seed] password updated for ${a.username} from ADMIN_${a.username.toUpperCase()}_PASSWORD (${count} session(s) signed out)`);
    }
  }
}

interface CreateOpts {
  slug: string;
  name: string;
  isTest: boolean;
  isPrimary: boolean;
  namePrefix?: string;
}

/** Creates a full event from the seed content (teams, people, challenges, rotation, questions…). */
export async function createSeedEvent(opts: CreateOpts) {
  const event = await prisma.event.create({
    data: {
      slug: opts.slug,
      name: opts.name,
      isTest: opts.isTest,
      isPrimary: opts.isPrimary,
      startsAt: EVENT_STARTS_AT,
      settings: DEFAULT_SETTINGS as never,
      secret: DEFAULT_SECRET as never,
      presentation: { screen: 'home', slide: 0, highlightsOnly: false } as never,
    },
  });
  const eventId = event.id;
  await prisma.raceState.create({ data: { eventId } });

  const teamIds: Record<string, string> = {};
  let order = 0;
  for (const [i, t] of TEAMS.entries()) {
    const team = await prisma.team.create({ data: { eventId, name: t.name, slug: t.slug, color: t.color, tagline: t.tagline, sortOrder: i } });
    teamIds[t.slug] = team.id;
    for (const name of t.members) {
      const p = await prisma.participant.create({ data: { eventId, name: `${opts.namePrefix ?? ''}${name}`, teamId: team.id, sortOrder: order++ } });
      await issueInvitation(p.id);
    }
  }

  for (const [i, it] of ITINERARY.entries()) {
    await prisma.itineraryItem.create({
      data: {
        eventId,
        sortOrder: i,
        startsAt: it.time ? mel(it.time) : null,
        endsAt: it.end ? mel(it.end) : null,
        timeLabel: it.timeLabel ?? null,
        title: it.title,
        description: it.description ?? null,
        locationName: it.locationName ?? null,
        address: it.address ?? null,
        directionsUrl: it.directionsUrl ?? null,
        isSecret: it.isSecret ?? false,
        provisional: it.provisional ?? false,
      },
    });
  }

  const challengeIds: Record<string, string> = {};
  for (const [i, c] of CHALLENGES.entries()) {
    const row = await prisma.challenge.create({
      data: {
        eventId,
        kind: c.kind,
        code: c.code,
        title: c.title,
        tagline: c.tagline ?? null,
        description: c.description ?? null,
        instructions: c.instructions,
        requirements: c.requirements as never,
        hints: (c.hints ?? []) as never,
        slots: c.slots as never,
        points: c.points,
        scoring: c.scoring,
        submissionLabel: c.submissionLabel,
        requiresConsent: c.requiresConsent ?? false,
        consentText: c.consentText ?? null,
        referenceLabel: c.referenceLabel ?? null,
        externalLink: c.externalLink ?? null,
        externalLinkLabel: c.externalLinkLabel ?? null,
        sortOrder: i,
      },
    });
    challengeIds[c.code] = row.id;
  }

  for (const [round, map] of Object.entries(ROTATION)) {
    for (const [slug, code] of Object.entries(map)) {
      await prisma.teamChallengeAssignment.create({
        data: { eventId, teamId: teamIds[slug], challengeId: challengeIds[code], round: Number(round) },
      });
    }
  }

  await prisma.question.createMany({
    data: QUESTIONS.map(([text, category, flag], i) => ({
      eventId,
      number: i + 1,
      text,
      category,
      flagged: Boolean(flag),
      flagReason: flag ?? null,
      active: !flag, // flagged questions are disabled by default until approved
      approved: false,
    })),
  });

  await prisma.scoringCriterion.createMany({ data: CRITERIA.map((c, i) => ({ eventId, ...c, sortOrder: i })) });
  await prisma.drinkCategory.createMany({ data: DRINK_CATEGORIES.map((name, i) => ({ eventId, name, sortOrder: i })) });
  return event;
}

export async function ensureSeed() {
  await ensureAdmins();
  const count = await prisma.event.count({ where: { isPrimary: true } });
  if (count === 0) {
    const e = await createSeedEvent({ slug: EVENT_SLUG, name: EVENT_NAME, isTest: false, isPrimary: true });
    console.log(`[seed] created primary event ${e.slug}`);
  }
  await applyContentUpdates();
}
