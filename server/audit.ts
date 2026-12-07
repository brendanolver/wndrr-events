import { prisma, type Tx } from './db';
import type { Actor } from './auth';

export async function audit(actor: Actor | null, eventId: string | null, action: string, entity?: string, entityId?: string, data?: unknown, tx?: Tx) {
  const client = tx ?? prisma;
  try {
    await client.auditLog.create({
      data: {
        eventId,
        actorType: actor?.type ?? 'SYSTEM',
        actorId: actor?.id ?? null,
        actorName: actor?.name ?? 'System',
        action,
        entity: entity ?? null,
        entityId: entityId ?? null,
        data: (data ?? undefined) as never,
      },
    });
  } catch (e) {
    console.error('audit failed', e);
  }
}
