// Builds the lunch presentation slide deck (admin-only). Showcase slides never include scores.
import type { Event } from '@prisma/client';
import { prisma } from './db';
import { signedMediaUrl } from './crypto';
import { settingsOf } from './eventService';
import { finalResults } from './scoringService';
import { streetSmartScore } from '../shared/scoring';

const TTL = 8 * 3600;

export async function buildSlides(e: Event, opts: { highlightsOnly: boolean }) {
  const s = settingsOf(e);
  const [teams, challenges, subs, qa] = await Promise.all([
    prisma.team.findMany({ where: { eventId: e.id }, orderBy: { sortOrder: 'asc' }, include: { members: { where: { active: true }, orderBy: { sortOrder: 'asc' } } } }),
    prisma.challenge.findMany({ where: { eventId: e.id, active: true }, orderBy: { sortOrder: 'asc' } }),
    prisma.submission.findMany({
      where: { eventId: e.id, status: { in: ['SUBMITTED', 'APPROVED'] }, includeInPresentation: true },
      include: { media: { include: { media: true } } },
      orderBy: { submittedAt: 'asc' },
    }),
    prisma.questionAssignment.findMany({ where: { eventId: e.id, status: 'ACTIVE' }, include: { question: true }, orderBy: { slot: 'asc' } }),
  ]);
  const teamInfo = (id: string) => {
    const t = teams.find((x) => x.id === id)!;
    return { id: t.id, name: t.name, color: t.color, selfieUrl: signedMediaUrl(t.selfieMediaId, TTL) };
  };
  const mediaOf = (sub: (typeof subs)[number]) =>
    sub.media.filter((m) => m.media.status === 'STORED' && !m.media.hidden).map((m) => ({ slotKey: m.slotKey, kind: m.media.kind, mime: m.media.mime, url: signedMediaUrl(m.media.id, TTL), downloadUrl: signedMediaUrl(m.media.id, TTL, true) }));

  const slides: Record<string, unknown>[] = [];
  slides.push({ type: 'intro', title: e.name, headlineLines: s.headlineLines, dateLine: s.dateLine, tagline: s.tagline });
  for (const t of teams) {
    slides.push({ type: 'team', team: { ...teamInfo(t.id), tagline: t.tagline, members: t.members.map((m) => m.name) } });
  }

  for (const c of challenges.filter((x) => x.kind === 'MAIN')) {
    slides.push({ type: 'challenge-title', code: c.code, title: c.title, tagline: c.tagline, description: c.description });
    for (const t of teams) {
      const sub = [...subs].reverse().find((x) => x.teamId === t.id && x.challengeId === c.id);
      if (!sub) {
        slides.push({ type: 'missing', challenge: { code: c.code, title: c.title }, team: teamInfo(t.id) });
        continue;
      }
      const media = mediaOf(sub);
      const fields = (sub.fields ?? {}) as Record<string, string>;
      // NO FILTER with a video per question: one slide per answer, with its question alongside.
      const perQuestion = media.filter((m) => /^q\d$/.test(m.slotKey)).sort((a, b) => a.slotKey.localeCompare(b.slotKey));
      if (c.code === 'M04' && perQuestion.length) {
        const teamQs = qa.filter((q) => q.teamId === t.id);
        for (const m of perQuestion) {
          const n = Number(m.slotKey.slice(1));
          const q = teamQs.find((x) => x.slot === n);
          slides.push({
            type: 'submission', layout: 'video',
            challenge: { code: c.code, title: c.title, kind: c.kind },
            team: teamInfo(t.id),
            media: [m],
            questions: q ? [q.question.text] : undefined,
            questionNumber: n,
          });
        }
        continue;
      }
      const isCampaign = media.some((m) => m.slotKey === 'original') && media.some((m) => m.slotKey === 'recreation');
      slides.push({
        type: 'submission',
        layout: isCampaign ? 'compare' : media.some((m) => m.kind === 'VIDEO') ? 'video' : 'single',
        compareLabels: isCampaign ? ['THE ORIGINAL', 'THE RECREATION'] : undefined,
        challenge: { code: c.code, title: c.title, kind: c.kind },
        team: teamInfo(t.id),
        media: isCampaign ? [media.find((m) => m.slotKey === 'original'), media.find((m) => m.slotKey === 'recreation')] : media,
        link: fields.instagram_url ?? null,
        questions: c.code === 'M04' ? qa.filter((q) => q.teamId === t.id).map((q) => q.question.text) : undefined,
      });
    }
  }

  const bonusChallenges = challenges.filter((x) => x.kind === 'BONUS');
  const bonusSubs = subs.filter((x) => bonusChallenges.some((c) => c.id === x.challengeId) && (!opts.highlightsOnly || x.highlight));
  if (bonusSubs.length) {
    slides.push({ type: 'section', title: 'BONUS CHALLENGES', subtitle: opts.highlightsOnly ? 'Highlights' : 'All submissions' });
    for (const c of bonusChallenges) {
      const forC = bonusSubs.filter((x) => x.challengeId === c.id);
      // Only the latest attempt per team (Street Smart may have several).
      const latest = teams.map((t) => [...forC].reverse().find((x) => x.teamId === t.id)).filter(Boolean) as typeof forC;
      for (const sub of latest) {
        const media = mediaOf(sub);
        const fields = (sub.fields ?? {}) as Record<string, string>;
        const base = { type: 'submission', challenge: { code: c.code, title: c.title, kind: c.kind }, team: teamInfo(sub.teamId), media, explanation: fields.explanation ?? null };
        if (c.referenceMediaId) {
          slides.push({ ...base, layout: 'compare', compareLabels: [c.referenceLabel ?? 'THE ORIGINAL', 'THE RECREATION'], media: [{ slotKey: 'reference', kind: 'IMAGE', url: signedMediaUrl(c.referenceMediaId, TTL) }, ...media] });
        } else if (c.scoring === 'STREET_SMART') {
          const name = fields.street_name_verified ?? fields.street_name ?? '';
          slides.push({ ...base, layout: 'street', streetName: name, street: streetSmartScore(name) });
        } else {
          slides.push({ ...base, layout: media.some((m) => m.kind === 'VIDEO') ? 'video' : 'single' });
        }
      }
    }
  }

  slides.push({ type: 'results-intro' });
  if (e.resultsLockedAt) {
    const results = await finalResults(e.id);
    const ordered = [...results].sort((a, b) => b.rank - a.rank || a.teamName.localeCompare(b.teamName));
    for (const r of ordered) {
      slides.push({
        type: 'place',
        rank: r.rank,
        winner: r.rank === 1,
        team: { id: r.teamId, name: r.teamName, color: r.color, selfieUrl: signedMediaUrl(r.selfieMediaId, TTL), members: r.members },
        totals: { main: r.mainPoints, bonus: r.bonusPoints, total: r.totalPoints },
      });
    }
    slides.push({ type: 'leaderboard', rows: results.map((r) => ({ rank: r.rank, team: r.teamName, color: r.color, selfieUrl: signedMediaUrl(r.selfieMediaId, TTL), main: r.mainPoints, bonus: r.bonusPoints, total: r.totalPoints })) });
  } else {
    slides.push({ type: 'locked', message: 'Lock the final results in Judging → Leaderboard to load the reveal slides.' });
  }
  slides.push({ type: 'prize', prize: s.prize, trophyUrl: signedMediaUrl(s.branding.trophyMediaId, TTL) });
  return slides.map((x, i) => ({ index: i, ...x }));
}

/** Melbourne wall-clock 'HH:MM' on the same Melbourne day as `day`, as an instant. */
function melbourneAt(day: Date, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  const wall = (d: Date) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
    return { y: +p.year, mo: +p.month, d: +p.day, ms: Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) };
  };
  const t = wall(day);
  const guess = Date.UTC(t.y, t.mo - 1, t.d, h, m);
  return new Date(guess - (wall(new Date(guess)).ms - guess));
}

/** When guests can open the lunch presentation on their phones. Test events use today's date so rehearsals work. */
export function phoneDeckState(e: Event) {
  const cfg = settingsOf(e).phoneDeck ?? { enabled: false, opensAt: '' };
  if (!cfg.enabled || !/^\d{1,2}:\d{2}$/.test((cfg.opensAt ?? '').trim())) return { enabled: false, open: false, opensAt: null as string | null };
  const opensAt = melbourneAt(e.isTest ? new Date() : e.startsAt, cfg.opensAt.trim());
  return { enabled: true, open: Date.now() >= opensAt.getTime(), opensAt: opensAt.toISOString() };
}

const RESULT_SLIDES = new Set(['results-intro', 'place', 'leaderboard']);

/** The deck for guests' phones: same slides as the big screen, minus results until they're revealed, and no download links. */
export async function buildPhoneSlides(e: Event) {
  const state = (e.presentation ?? {}) as { highlightsOnly?: boolean };
  const slides = (await buildSlides(e, { highlightsOnly: Boolean(state.highlightsOnly) })) as Record<string, unknown>[];
  const revealed = Boolean(e.resultsRevealAt);
  const kept = slides.filter((x) => x.type !== 'locked' && (revealed || !RESULT_SLIDES.has(x.type as string)));
  const clean = JSON.parse(JSON.stringify(kept, (k, v) => (k === 'downloadUrl' ? undefined : v))) as Record<string, unknown>[];
  return clean.map((x, i) => ({ ...x, index: i }));
}
