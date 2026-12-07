import { describe, expect, it } from 'vitest';
import { allocateQuestions, isEligible, pickReplacement, validatePool, type PoolQuestion } from '../shared/questions';
import { DEFAULT_SETTINGS, QUESTIONS } from '../server/seedData';

// Deterministic RNG for repeatable tests.
const rng = (seed = 42) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

const seededPool: PoolQuestion[] = QUESTIONS.map(([, category, flag], i) => ({
  id: `q${i + 1}`, category, active: !flag, flagged: Boolean(flag), approved: false, replaceable: true,
}));
const per = DEFAULT_SETTINGS.questions.perCategory;
const teams = ['halo', 'pablo', 'reaper'];

describe('NO FILTER question bank', () => {
  it('has 54 questions (6 dropped in review, 7 Dec)', () => expect(QUESTIONS).toHaveLength(54));

  it('flagged questions are not eligible until approved', () => {
    const flagged = { ...seededPool[0], flagged: true, approved: false };
    expect(isEligible(flagged)).toBe(false);
    expect(isEligible({ ...flagged, active: true, approved: true })).toBe(true);
    expect(isEligible({ ...flagged, active: true, approved: false })).toBe(false);
  });

  it('the seeded pool (flagged ones excluded) can deal every team plus the replacement buffer', () => {
    const v = validatePool(seededPool, per, teams.length, DEFAULT_SETTINGS.questions.replacementBuffer);
    expect(v.messages).toEqual([]);
    expect(v.ok).toBe(true);
  });

  it('allocates unique questions across all teams with the right category mix', () => {
    for (let seed = 1; seed < 30; seed++) {
      const out = allocateQuestions(seededPool, per, teams, rng(seed));
      const all = Object.values(out).flat();
      expect(new Set(all).size).toBe(all.length);
      for (const t of teams) {
        const qs = out[t].map((id) => seededPool.find((q) => q.id === id)!);
        expect(qs).toHaveLength(Object.values(per).reduce((a, b) => a + b, 0));
        expect(qs.every(isEligible)).toBe(true);
        for (const [cat, n] of Object.entries(per)) expect(qs.filter((q) => q.category === cat)).toHaveLength(n);
      }
    }
  });

  it('throws rather than duplicating when the pool is too small', () => {
    const tiny = seededPool.filter((q) => q.category !== 'CREATIVE').concat(seededPool.filter((q) => q.category === 'CREATIVE').slice(0, 1));
    expect(() => allocateQuestions(tiny, per, teams, rng())).toThrow();
  });

  it('replacement never re-deals a used question and prefers the same category', () => {
    const out = allocateQuestions(seededPool, per, teams, rng(7));
    const used = new Set(Object.values(out).flat());
    for (let i = 0; i < 20; i++) {
      const id = pickReplacement(seededPool, used, 'CHEEKY', rng(i + 1));
      expect(id).not.toBeNull();
      expect(used.has(id!)).toBe(false);
      const q = seededPool.find((x) => x.id === id)!;
      expect(isEligible(q)).toBe(true);
    }
    const r = pickReplacement(seededPool, used, 'PERSONALITY', rng(3))!;
    expect(seededPool.find((q) => q.id === r)!.category).toBe('PERSONALITY');
  });

  it('returns null when nothing is left', () => {
    const used = new Set(seededPool.map((q) => q.id));
    expect(pickReplacement(seededPool, used, 'CHEEKY')).toBeNull();
  });
});
