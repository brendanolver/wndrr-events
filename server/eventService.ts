// Event loading, typed settings, stage transitions, per-event serialisation lock.
import { prisma } from './db';
import { DEFAULT_SECRET, DEFAULT_SETTINGS } from './seedData';
import type { EventSettings, PresentationState, SecretDestination } from '../shared/types';
import { STAGE_KEYS, type StageKey } from '../shared/constants';
import { HttpError, type Actor } from './auth';
import { audit } from './audit';
import { notifyAdmins, notifyEvent, emitToEvent } from './realtime';

// ───────── lock: serialise critical mutations per key (single app instance — see README) ─────────
const chains = new Map<string, Promise<unknown>>();
export function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = chains.get(key) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  chains.set(key, next.finally(() => { if (chains.get(key) === next) chains.delete(key); }).catch(() => {}));
  return next;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
export function deepMerge<T>(base: T, over: unknown): T {
  if (!isObj(base) || !isObj(over)) return (over === undefined ? base : (over as T));
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over)) {
    out[k] = isObj(v) && isObj(out[k]) ? deepMerge(out[k], v) : v;
  }
  return out as T;
}

export function settingsOf(e: { settings: unknown }): EventSettings {
  return deepMerge(DEFAULT_SETTINGS, e.settings);
}
export function secretOf(e: { secret: unknown }): SecretDestination {
  return deepMerge(DEFAULT_SECRET, e.secret);
}
export function presentationOf(e: { presentation: unknown }): PresentationState {
  return (isObj(e.presentation) ? e.presentation : {}) as PresentationState;
}

export async function loadEvent(eventId: string) {
  const e = await prisma.event.findUnique({ where: { id: eventId } });
  if (!e) throw new HttpError(404, 'Event not found');
  return e;
}

export async function updateSettings(eventId: string, patch: Partial<EventSettings> | Record<string, unknown>) {
  return withLock(`settings:${eventId}`, async () => {
    const e = await loadEvent(eventId);
    const merged = deepMerge(settingsOf(e), patch);
    await prisma.event.update({ where: { id: eventId }, data: { settings: merged as never } });
    return merged;
  });
}

export async function setStage(eventId: string, stage: StageKey, actor: Actor | null, reason?: string) {
  if (!STAGE_KEYS.includes(stage)) throw new HttpError(400, 'Unknown stage');
  const e = await loadEvent(eventId);
  if (e.stage === stage) return e;
  if (stage === 'RESULTS_REVEALED' && !e.resultsLockedAt) throw new HttpError(409, 'Lock the final results before revealing them.');
  const data: Record<string, unknown> = { stage };
  if (stage === 'TEAM_REVEAL' && !e.teamRevealAt) data.teamRevealAt = new Date();
  if (stage === 'RESULTS_REVEALED' && !e.resultsRevealAt) data.resultsRevealAt = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.event.update({ where: { id: eventId }, data });
    await tx.eventStateTransition.create({ data: { eventId, fromStage: e.stage, toStage: stage, actor: actor?.name ?? 'System', reason: reason ?? null } });
    return u;
  });
  await audit(actor, eventId, 'stage.set', 'Event', eventId, { from: e.stage, to: stage, reason });
  emitToEvent(eventId, 'stage', { stage });
  notifyEvent(eventId, ['state', 'home', 'team', 'race', 'results', 'gallery', 'itinerary']);
  notifyAdmins(eventId, ['admin']);
  return updated;
}
