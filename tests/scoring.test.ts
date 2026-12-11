import { describe, expect, it } from 'vitest';
import {
  buildTeamScore, lockIssues, maxScore, rankTeams, scoreMainChallenge, streetSmartScore, stripStreetSuffixes,
  type CriterionDef, type JudgeDef, type ScoreRow, type TeamScore,
} from '../shared/scoring';
import { CHALLENGES, CRITERIA, ROTATION } from '../server/seedData';

describe('Street Smart', () => {
  it('strips generic street types before matching', () => {
    expect(stripStreetSuffixes('Wonderland Road')).toBe('Wonderland');
    expect(stripStreetSuffixes('Drewery Lane')).toBe('Drewery');
    expect(stripStreetSuffixes('Flinders Street West')).toBe('Flinders');
  });
  it('never strips the name to nothing', () => {
    expect(stripStreetSuffixes('Street')).toBe('Street');
  });
  it('caps letters at W1 N1 D1 R2 and scores 2 points each', () => {
    const r = streetSmartScore('Wonderland Road');
    // W-O-N-D-E-R-L-A-N-D → W1 N1 D1 R1 (Road stripped, so its R/D don't count)
    expect(r.matched).toEqual(['W', 'N', 'D', 'R']);
    expect(r.points).toBe(8);
  });
  it('awards the 10-point max for all five letters', () => {
    const r = streetSmartScore('Drewery Warrandyte Rd');
    expect(r.count).toBe(5);
    expect(r.points).toBe(10);
  });
  it('letters inside the street type never count', () => {
    // "Drewery Drive" → "Drewery": W1 D1 R2 (the D and R of "Drive" are ignored)
    const r = streetSmartScore('Drewery Drive');
    expect(r.cleanedName).toBe('Drewery');
    expect(r.matched).toEqual(['W', 'D', 'R', 'R']);
    expect(r.points).toBe(8);
  });
  it('handles punctuation and case', () => {
    expect(streetSmartScore("o'connell st").matched).toEqual(['N']);
  });
});

const criteria: CriterionDef[] = CRITERIA.map((c) => ({ id: c.key, key: c.key, label: c.label, maxPoints: c.maxPoints }));
const judges: JudgeDef[] = [{ id: 'brendan', name: 'Brendan' }, { id: 'lucy', name: 'Lucy' }];
const row = (teamId: string, challengeId: string, adminId: string, q: number, c: number, h: number): ScoreRow[] => [
  { teamId, challengeId, adminId, criterionId: 'quality', points: q },
  { teamId, challengeId, adminId, criterionId: 'creativity', points: c },
  { teamId, challengeId, adminId, criterionId: 'humour', points: h },
];

describe('Main challenge judging', () => {
  it('official score is the average of both judges', () => {
    const scores = [...row('t1', 'm1', 'brendan', 30, 20, 20), ...row('t1', 'm1', 'lucy', 36, 24, 26)];
    const s = scoreMainChallenge({ challengeId: 'm1', teamId: 't1', assignmentStatus: 'SUBMITTED', hasSubmission: true, criteria, judges, scores });
    expect(s.status).toBe('JUDGED');
    expect(s.official).toBe(78); // (70 + 86) / 2
    expect(s.perCriterion.quality).toBe(33);
  });
  it('one judge scoring every criterion is enough to be official', () => {
    const s = scoreMainChallenge({ challengeId: 'm1', teamId: 't1', assignmentStatus: 'SUBMITTED', hasSubmission: true, criteria, judges, scores: row('t1', 'm1', 'brendan', 30, 20, 20) });
    expect(s.status).toBe('JUDGED');
    expect(s.official).toBe(70);
  });
  it('ignores a judge who only scored some criteria', () => {
    const scores = [...row('t1', 'm1', 'brendan', 30, 20, 20), { teamId: 't1', challengeId: 'm1', adminId: 'lucy', criterionId: 'quality', points: 40 }];
    const s = scoreMainChallenge({ challengeId: 'm1', teamId: 't1', assignmentStatus: 'SUBMITTED', hasSubmission: true, criteria, judges, scores });
    expect(s.status).toBe('JUDGED');
    expect(s.official).toBe(70);
  });
  it('is PARTIAL when no judge has scored every criterion', () => {
    const scores = [{ teamId: 't1', challengeId: 'm1', adminId: 'lucy', criterionId: 'quality', points: 40 }];
    const s = scoreMainChallenge({ challengeId: 'm1', teamId: 't1', assignmentStatus: 'SUBMITTED', hasSubmission: true, criteria, judges, scores });
    expect(s.status).toBe('PARTIAL');
    expect(s.official).toBeNull();
  });
  it('maps assignment states without scores', () => {
    const base = { challengeId: 'm1', teamId: 't1', criteria, judges, scores: [] };
    expect(scoreMainChallenge({ ...base, assignmentStatus: 'SUBMITTED', hasSubmission: true }).status).toBe('PENDING');
    expect(scoreMainChallenge({ ...base, assignmentStatus: 'TIMED_OUT', hasSubmission: false }).status).toBe('UNRESOLVED_TIMEOUT');
    const inc = scoreMainChallenge({ ...base, assignmentStatus: 'INCOMPLETE', hasSubmission: false });
    expect(inc.status).toBe('RESOLVED_ZERO');
    expect(inc.official).toBe(0);
  });
});

function team(teamId: string, total: number, main: number, crit: Record<string, number> = {}): TeamScore {
  return { teamId, teamName: teamId.toUpperCase(), main: {}, mainSubtotal: main, bonus: {}, bonusSubtotal: total - main, total, criterionTotals: { quality: 0, creativity: 0, humour: 0, ...crit }, provisional: false };
}

describe('Ranking and tiebreakers', () => {
  it('ranks by total', () => {
    const r = rankTeams([team('a', 200, 150), team('b', 250, 180), team('c', 220, 200)]);
    expect(r.map((t) => t.teamId)).toEqual(['b', 'c', 'a']);
    expect(r[2].behindLeader).toBe(50);
  });
  it('breaks a points tie on main challenge points, then quality', () => {
    const r = rankTeams([team('a', 240, 200), team('b', 240, 210)]);
    expect(r[0].teamId).toBe('b');
    expect(r[0].rank).toBe(1);
    expect(r[1].rank).toBe(2);
    expect(r[1].decidedBy).toBe('main');
    const r2 = rankTeams([team('a', 240, 200, { quality: 100 }), team('b', 240, 200, { quality: 110 })]);
    expect(r2[0].teamId).toBe('b');
    expect(r2[1].decidedBy).toBe('criterion:quality');
  });
  it('leaves an unresolvable tie as joint rank until a decision is recorded', () => {
    const tied = [team('a', 240, 200), team('b', 240, 200), team('c', 100, 100)];
    const r = rankTeams(tied);
    expect(r[0].rank).toBe(1);
    expect(r[1].rank).toBe(1);
    expect(r[0].tiedWith).toHaveLength(1);
    const issues = lockIssues({ ranked: r, teamNames: { a: 'A', b: 'B', c: 'C' }, challengeNames: {}, pendingBonusSubmissions: [] });
    expect(issues.some((i) => i.type === 'TIE')).toBe(true);
    const decided = rankTeams(tied, undefined, [{ teamIds: ['a', 'b'], orderedTeamIds: ['b', 'a'] }]);
    expect(decided.map((t) => [t.teamId, t.rank])).toEqual([['b', 1], ['a', 2], ['c', 3]]);
    expect(decided[1].decidedBy).toBe('joint-decision');
  });
});

describe('Team totals', () => {
  it('sums averaged main scores and approved bonus awards', () => {
    const scores = [...row('t1', 'm1', 'brendan', 40, 30, 30), ...row('t1', 'm1', 'lucy', 30, 20, 20)];
    const t = buildTeamScore({
      teamId: 't1', teamName: 'HALO', mainChallengeIds: ['m1', 'm2'],
      assignments: [{ teamId: 't1', challengeId: 'm1', status: 'SUBMITTED' }, { teamId: 't1', challengeId: 'm2', status: 'INCOMPLETE' }],
      submittedChallengeIds: new Set(['m1']), criteria, judges, scores,
      bonusAwards: [{ teamId: 't1', challengeId: 'b1', points: 15 }, { teamId: 't2', challengeId: 'b1', points: 15 }],
    });
    expect(t.mainSubtotal).toBe(85);
    expect(t.bonusSubtotal).toBe(15);
    expect(t.total).toBe(100);
    expect(t.provisional).toBe(false);
  });
});

describe('Seeded event configuration', () => {
  it('judging criteria total 100 (40/30/30)', () => {
    expect(CRITERIA.reduce((s, c) => s + c.maxPoints, 0)).toBe(100);
  });
  it('8 bonus challenges worth 105 points', () => {
    const bonus = CHALLENGES.filter((c) => c.kind === 'BONUS');
    expect(bonus).toHaveLength(8);
    expect(bonus.reduce((s, c) => s + c.points, 0)).toBe(105);
  });
  it('max score = 4 × 100 + 105', () => {
    const m = maxScore(CHALLENGES.map((c) => ({ kind: c.kind, active: true, points: c.points, scoring: c.scoring })), criteria);
    expect(m.total).toBe(505);
  });
  it('rotation gives every team each main challenge exactly once and never two teams the same one at once', () => {
    const teams = ['halo', 'pablo', 'reaper'];
    for (const t of teams) {
      const codes = Object.values(ROTATION).map((r) => r[t]);
      expect(new Set(codes).size).toBe(4);
    }
    for (const round of Object.values(ROTATION)) expect(new Set(Object.values(round)).size).toBe(3);
  });
});
