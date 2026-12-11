// Pure scoring logic — no database access, fully unit-tested (tests/scoring.test.ts).

const EPS = 1e-9;

// ───────────────────────────── Street Smart ─────────────────────────────

/** Generic street-type words that are stripped so teams can't earn letters from "Road", "Dr", etc. */
export const STREET_SUFFIXES = [
  'street', 'st', 'road', 'rd', 'lane', 'ln', 'avenue', 'ave', 'place', 'pl', 'parade', 'pde',
  'drive', 'dr', 'drv', 'way', 'boulevard', 'blvd', 'bvd', 'court', 'ct', 'terrace', 'tce', 'crescent', 'cres',
  'close', 'cl', 'alley', 'aly', 'arcade', 'walk', 'grove', 'highway', 'hwy', 'esplanade', 'esp',
  'square', 'sq', 'row', 'mews', 'circuit', 'cct', 'promenade', 'prom', 'quay', 'track', 'trail', 'link',
  'wharf', 'north', 'south', 'east', 'west',
];
// Note: compass suffixes ("Flinders Street West") are stripped only when trailing *after* a street type,
// handled by the loop below which repeatedly removes trailing generic words.

export const WNDRR_LIMITS: Record<string, number> = { W: 1, N: 1, D: 1, R: 2 };

export interface StreetSmartResult {
  cleanedName: string;
  matched: string[]; // e.g. ['W','N','D','R','R']
  count: number;
  points: number;
}

export function stripStreetSuffixes(raw: string): string {
  const words = raw
    .replace(/[^A-Za-z\s'-]/g, ' ')
    .split(/[\s-]+/)
    .map((w) => w.replace(/'/g, ''))
    .filter(Boolean);
  // Remove trailing generic words, but never strip the name down to nothing.
  while (words.length > 1 && STREET_SUFFIXES.includes(words[words.length - 1].toLowerCase())) {
    words.pop();
  }
  return words.join(' ');
}

export function streetSmartScore(rawName: string, pointsPerLetter = 2, maxPoints = 10): StreetSmartResult {
  const cleanedName = stripStreetSuffixes(rawName ?? '');
  const letters = cleanedName.toUpperCase().replace(/[^A-Z]/g, '');
  const counts: Record<string, number> = {};
  for (const ch of letters) counts[ch] = (counts[ch] ?? 0) + 1;
  const matched: string[] = [];
  for (const letter of ['W', 'N', 'D', 'R']) {
    const n = Math.min(counts[letter] ?? 0, WNDRR_LIMITS[letter]);
    for (let i = 0; i < n; i++) matched.push(letter);
  }
  const count = matched.length;
  return { cleanedName, matched, count, points: Math.min(count * pointsPerLetter, maxPoints) };
}

// ───────────────────────────── Main challenge judging ─────────────────────────────

export interface CriterionDef { id: string; key: string; label: string; maxPoints: number }
export interface JudgeDef { id: string; name: string }
export interface ScoreRow { teamId: string; challengeId: string; adminId: string; criterionId: string; points: number }

export type JudgingStatus = 'NOT_SUBMITTED' | 'PENDING' | 'PARTIAL' | 'JUDGED' | 'RESOLVED_ZERO' | 'UNRESOLVED_TIMEOUT';

export interface MainChallengeScore {
  challengeId: string;
  status: JudgingStatus;
  /** Each judge's total (null = not fully scored by that judge). */
  judgeTotals: Record<string, number | null>;
  /** Official = average of the totals of the judges who scored every criterion; set once at least one judge has. */
  official: number | null;
  /** Best available figure for the live leaderboard (official, else average of complete judges, else 0). */
  provisional: number;
  /** Average per criterion across complete judges. */
  perCriterion: Record<string, number>;
}

export function judgeTotal(rows: ScoreRow[], criteria: CriterionDef[]): number | null {
  if (criteria.length === 0) return null;
  let total = 0;
  for (const c of criteria) {
    const r = rows.find((x) => x.criterionId === c.id);
    if (!r) return null;
    total += r.points;
  }
  return total;
}

/**
 * assignmentStatus is the TeamChallengeAssignment status. A challenge with scores counts as
 * judged regardless of submission (admins may manually score as an event-day fallback).
 */
export function scoreMainChallenge(params: {
  challengeId: string;
  teamId: string;
  assignmentStatus: string | null;
  hasSubmission: boolean;
  criteria: CriterionDef[];
  judges: JudgeDef[];
  scores: ScoreRow[];
}): MainChallengeScore {
  const { challengeId, teamId, criteria, judges, assignmentStatus, hasSubmission } = params;
  const rows = params.scores.filter((s) => s.teamId === teamId && s.challengeId === challengeId);
  const judgeTotals: Record<string, number | null> = {};
  const complete: string[] = [];
  for (const j of judges) {
    const t = judgeTotal(rows.filter((r) => r.adminId === j.id), criteria);
    judgeTotals[j.id] = t;
    if (t !== null) complete.push(j.id);
  }
  const perCriterion: Record<string, number> = {};
  for (const c of criteria) {
    const vals = complete.map((jid) => rows.find((r) => r.adminId === jid && r.criterionId === c.id)!.points);
    perCriterion[c.key] = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  }
  const avgComplete = complete.length
    ? complete.reduce((sum, jid) => sum + (judgeTotals[jid] as number), 0) / complete.length
    : 0;

  let status: JudgingStatus;
  let official: number | null = null;
  // One judge's full scores are enough (event-day call, 11 Dec 2026). If more than one judge
  // has scored it in full, the official score is the average of those judges.
  if (judges.length > 0 && complete.length > 0) {
    status = 'JUDGED';
    official = avgComplete;
  } else if (complete.length > 0 || rows.length > 0) {
    status = 'PARTIAL';
  } else if (assignmentStatus === 'INCOMPLETE') {
    status = 'RESOLVED_ZERO';
    official = 0;
  } else if (hasSubmission || assignmentStatus === 'SUBMITTED' || assignmentStatus === 'COMPLETE_OVERRIDE') {
    status = 'PENDING';
  } else if (assignmentStatus === 'TIMED_OUT') {
    status = 'UNRESOLVED_TIMEOUT';
  } else {
    status = 'NOT_SUBMITTED';
  }
  return { challengeId, status, judgeTotals, official, provisional: official ?? avgComplete, perCriterion };
}

// ───────────────────────────── Team totals & ranking ─────────────────────────────

export interface TeamScore {
  teamId: string;
  teamName: string;
  main: Record<string, MainChallengeScore>;
  mainSubtotal: number;
  bonus: Record<string, number>; // challengeId → awarded points
  bonusSubtotal: number;
  total: number;
  criterionTotals: Record<string, number>; // criterion key → sum across main challenges
  provisional: boolean; // true while any main challenge isn't final
}

export function buildTeamScore(params: {
  teamId: string;
  teamName: string;
  mainChallengeIds: string[];
  assignments: { teamId: string; challengeId: string; status: string }[];
  submittedChallengeIds: Set<string>; // for this team
  criteria: CriterionDef[];
  judges: JudgeDef[];
  scores: ScoreRow[];
  bonusAwards: { teamId: string; challengeId: string; points: number }[];
}): TeamScore {
  const main: Record<string, MainChallengeScore> = {};
  const criterionTotals: Record<string, number> = {};
  for (const c of params.criteria) criterionTotals[c.key] = 0;
  let mainSubtotal = 0;
  let provisional = false;
  for (const cid of params.mainChallengeIds) {
    const a = params.assignments.find((x) => x.teamId === params.teamId && x.challengeId === cid);
    const s = scoreMainChallenge({
      challengeId: cid,
      teamId: params.teamId,
      assignmentStatus: a?.status ?? null,
      hasSubmission: params.submittedChallengeIds.has(cid),
      criteria: params.criteria,
      judges: params.judges,
      scores: params.scores,
    });
    main[cid] = s;
    mainSubtotal += s.provisional;
    for (const k of Object.keys(s.perCriterion)) criterionTotals[k] += s.perCriterion[k];
    if (s.official === null) provisional = true;
  }
  const bonus: Record<string, number> = {};
  let bonusSubtotal = 0;
  for (const b of params.bonusAwards.filter((x) => x.teamId === params.teamId)) {
    bonus[b.challengeId] = b.points;
    bonusSubtotal += b.points;
  }
  return {
    teamId: params.teamId,
    teamName: params.teamName,
    main,
    mainSubtotal,
    bonus,
    bonusSubtotal,
    total: mainSubtotal + bonusSubtotal,
    criterionTotals,
    provisional,
  };
}

export const DEFAULT_TIEBREAKERS = ['total', 'main', 'criterion:quality', 'criterion:creativity', 'criterion:humour'];

function metric(t: TeamScore, key: string): number {
  if (key === 'total') return t.total;
  if (key === 'main') return t.mainSubtotal;
  if (key === 'bonus') return t.bonusSubtotal;
  if (key.startsWith('criterion:')) return t.criterionTotals[key.slice('criterion:'.length)] ?? 0;
  return 0;
}

export interface RankedTeam extends TeamScore {
  rank: number;
  behindLeader: number;
  /** Team ids this team is still tied with after all automatic tiebreakers. */
  tiedWith: string[];
  /** Tied on total points (before tiebreakers) with these teams. */
  pointsTiedWith: string[];
  decidedBy: string | null; // which tiebreaker separated it from the team directly above, if any
}

export interface TieDecisionLike { teamIds: string[]; orderedTeamIds: string[] }

export function rankTeams(teams: TeamScore[], tiebreakers: string[] = DEFAULT_TIEBREAKERS, decisions: TieDecisionLike[] = []): RankedTeam[] {
  const keys = tiebreakers.length ? tiebreakers : DEFAULT_TIEBREAKERS;
  const cmp = (a: TeamScore, b: TeamScore): number => {
    for (const k of keys) {
      const d = metric(b, k) - metric(a, k);
      if (Math.abs(d) > EPS) return d;
    }
    return 0;
  };
  const sorted = [...teams].sort((a, b) => cmp(a, b) || a.teamName.localeCompare(b.teamName));

  // Group fully-tied teams, then apply a recorded joint decision if one covers the group exactly.
  const groups: TeamScore[][] = [];
  for (const t of sorted) {
    const last = groups[groups.length - 1];
    if (last && cmp(last[0], t) === 0) last.push(t);
    else groups.push([t]);
  }
  const ordered: { team: TeamScore; tiedWith: string[] }[] = [];
  for (const g of groups) {
    if (g.length === 1) {
      ordered.push({ team: g[0], tiedWith: [] });
      continue;
    }
    const ids = g.map((t) => t.teamId).sort();
    const decision = decisions.find((d) => [...d.teamIds].sort().join('|') === ids.join('|'));
    if (decision) {
      const byId = new Map(g.map((t) => [t.teamId, t]));
      for (const id of decision.orderedTeamIds) if (byId.has(id)) ordered.push({ team: byId.get(id)!, tiedWith: [] });
    } else {
      for (const t of g) ordered.push({ team: t, tiedWith: ids.filter((x) => x !== t.teamId) });
    }
  }

  const leader = ordered[0]?.team.total ?? 0;
  const result: RankedTeam[] = [];
  ordered.forEach(({ team, tiedWith }, i) => {
    const prev = result[i - 1];
    let rank = i + 1;
    if (prev && tiedWith.length && prev.tiedWith.includes(team.teamId)) rank = prev.rank;
    let decidedBy: string | null = null;
    if (prev && Math.abs(prev.total - team.total) <= EPS && !tiedWith.length) {
      decidedBy = keys.find((k) => Math.abs(metric(prev, k) - metric(team, k)) > EPS) ?? 'joint-decision';
    }
    result.push({
      ...team,
      rank,
      behindLeader: leader - team.total,
      tiedWith,
      pointsTiedWith: teams.filter((t) => t.teamId !== team.teamId && Math.abs(t.total - team.total) <= EPS).map((t) => t.teamId),
      decidedBy,
    });
  });
  return result;
}

// ───────────────────────────── Maximums ─────────────────────────────

export function maxScore(challenges: { kind: string; active: boolean; points: number; scoring: string }[], criteria: CriterionDef[]) {
  const perMain = criteria.reduce((s, c) => s + c.maxPoints, 0);
  const mainCount = challenges.filter((c) => c.kind === 'MAIN' && c.active).length;
  const bonus = challenges.filter((c) => c.kind === 'BONUS' && c.active).reduce((s, c) => s + c.points, 0);
  return { perMain, main: perMain * mainCount, bonus, total: perMain * mainCount + bonus };
}

// ───────────────────────────── Lock validation ─────────────────────────────

export interface LockIssue { type: 'JUDGING' | 'TIMEOUT' | 'BONUS' | 'TIE'; message: string; teamId?: string; challengeId?: string }

export function lockIssues(params: {
  ranked: RankedTeam[];
  teamNames: Record<string, string>;
  challengeNames: Record<string, string>;
  pendingBonusSubmissions: { teamId: string; challengeId: string }[];
}): LockIssue[] {
  const issues: LockIssue[] = [];
  for (const t of params.ranked) {
    for (const [cid, s] of Object.entries(t.main)) {
      const where = `${params.teamNames[t.teamId] ?? t.teamId} — ${params.challengeNames[cid] ?? cid}`;
      if (s.status === 'PENDING') issues.push({ type: 'JUDGING', message: `${where}: not judged yet`, teamId: t.teamId, challengeId: cid });
      if (s.status === 'PARTIAL') issues.push({ type: 'JUDGING', message: `${where}: only partially judged`, teamId: t.teamId, challengeId: cid });
      if (s.status === 'UNRESOLVED_TIMEOUT') issues.push({ type: 'TIMEOUT', message: `${where}: timed out — accept late submission or resolve as incomplete`, teamId: t.teamId, challengeId: cid });
      if (s.status === 'NOT_SUBMITTED') issues.push({ type: 'TIMEOUT', message: `${where}: no submission — resolve as incomplete or score manually`, teamId: t.teamId, challengeId: cid });
    }
  }
  for (const b of params.pendingBonusSubmissions) {
    issues.push({ type: 'BONUS', message: `${params.teamNames[b.teamId] ?? b.teamId} — ${params.challengeNames[b.challengeId] ?? b.challengeId}: bonus submission awaiting review`, teamId: b.teamId, challengeId: b.challengeId });
  }
  const seen = new Set<string>();
  for (const t of params.ranked) {
    if (!t.tiedWith.length) continue;
    const key = [t.teamId, ...t.tiedWith].sort().join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    issues.push({ type: 'TIE', message: `Unresolved tie: ${[t.teamId, ...t.tiedWith].map((id) => params.teamNames[id] ?? id).join(' vs ')} — record a joint decision` });
  }
  return issues;
}

export function fmtPoints(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, '');
}
