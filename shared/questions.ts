// Pure NO FILTER question allocation logic (unit-tested in tests/questions.test.ts).
import { QUESTION_CATEGORIES } from './constants';

export interface PoolQuestion { id: string; category: string; active: boolean; flagged: boolean; approved: boolean; replaceable: boolean }

/** A question may be dealt if it is active and, when flagged as sensitive, explicitly approved. */
export function isEligible(q: PoolQuestion): boolean {
  return q.active && (!q.flagged || q.approved);
}

export interface PoolValidation {
  ok: boolean;
  needed: number;
  eligible: number;
  byCategory: Record<string, { needed: number; eligible: number }>;
  messages: string[];
}

export function validatePool(pool: PoolQuestion[], perCategory: Record<string, number>, teamCount: number, replacementBuffer: number, alreadyUsed: Set<string> = new Set()): PoolValidation {
  const eligible = pool.filter((q) => isEligible(q) && !alreadyUsed.has(q.id));
  const byCategory: PoolValidation['byCategory'] = {};
  const messages: string[] = [];
  let needed = 0;
  for (const cat of QUESTION_CATEGORIES) {
    const n = (perCategory[cat] ?? 0) * teamCount;
    const e = eligible.filter((q) => q.category === cat).length;
    byCategory[cat] = { needed: n, eligible: e };
    needed += n;
    if (e < n) messages.push(`${cat}: need ${n} eligible questions, only ${e} available`);
  }
  if (eligible.length < needed + replacementBuffer) {
    messages.push(`Need ${needed} questions plus ${replacementBuffer} spare for replacements; ${eligible.length} eligible`);
  }
  return { ok: messages.length === 0, needed, eligible: eligible.length, byCategory, messages };
}

export type Rng = () => number;

export function shuffle<T>(arr: T[], rng: Rng = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Returns teamId → ordered question ids (one per slot). Unique across all teams. Throws if the pool is too small. */
export function allocateQuestions(pool: PoolQuestion[], perCategory: Record<string, number>, teamIds: string[], rng: Rng = Math.random, alreadyUsed: Set<string> = new Set()): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  const used = new Set(alreadyUsed);
  const byCat: Record<string, string[]> = {};
  for (const cat of QUESTION_CATEGORIES) {
    byCat[cat] = shuffle(pool.filter((q) => isEligible(q) && q.category === cat && !used.has(q.id)).map((q) => q.id), rng);
  }
  for (const teamId of teamIds) {
    const picks: string[] = [];
    for (const cat of QUESTION_CATEGORIES) {
      for (let i = 0; i < (perCategory[cat] ?? 0); i++) {
        const id = byCat[cat].shift();
        if (!id) throw new Error(`Not enough eligible ${cat} questions`);
        used.add(id);
        picks.push(id);
      }
    }
    result[teamId] = shuffle(picks, rng);
  }
  return result;
}

/** Picks a replacement that has never been dealt in this event, preferring the same category. */
export function pickReplacement(pool: PoolQuestion[], used: Set<string>, preferredCategory: string, rng: Rng = Math.random): string | null {
  const candidates = pool.filter((q) => isEligible(q) && q.replaceable && !used.has(q.id));
  const same = candidates.filter((q) => q.category === preferredCategory);
  const list = same.length ? same : candidates;
  if (!list.length) return null;
  return list[Math.floor(rng() * list.length)].id;
}
