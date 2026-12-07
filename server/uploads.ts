// Resumable chunked uploads + signed media serving.
//
// Flow: POST /api/uploads (create) → PUT /api/uploads/:id/chunk?offset=N (repeat, 4 MB each)
//       → POST /api/uploads/:id/complete (verify size, sniff type, sha256, move to storage).
// If a chunk fails the client asks GET /api/uploads/:id for receivedBytes and resumes from there.
// Temp files live on the volume, so an upload even survives an app restart.
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import crypto from 'node:crypto';
import { z } from 'zod';
import { prisma } from './db';
import { HttpError, requireAny } from './auth';
import { signedMediaUrl, verifyMediaSignature } from './crypto';
import { tmpPathFor, storeFromTemp, serveObject, deleteObject } from './storage';
import { ACCEPTED_IMAGE_MIME, ACCEPTED_VIDEO_MIME, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, UPLOAD_CHUNK_BYTES } from '../shared/constants';
import { audit } from './audit';

export const uploadsRouter = express.Router();
export const mediaRouter = express.Router();

const createSchema = z.object({
  purpose: z.enum(['SUBMISSION', 'GALLERY', 'SELFIE', 'BRANDING', 'REFERENCE']),
  mime: z.string().min(3).max(100),
  size: z.number().int().positive(),
  name: z.string().max(200).optional(),
  galleryCategory: z.string().max(40).optional(),
  caption: z.string().max(300).optional(),
});

function normaliseMime(mime: string, name?: string): string {
  const m = mime.toLowerCase();
  if (m && m !== 'application/octet-stream') return m === 'image/jpg' ? 'image/jpeg' : m;
  const ext = (name ?? '').toLowerCase().split('.').pop();
  const byExt: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/x-m4v', webm: 'video/webm', '3gp': 'video/3gpp' };
  return byExt[ext ?? ''] ?? m;
}

uploadsRouter.post('/', async (req, res) => {
  const auth = requireAny(req);
  const body = createSchema.parse(req.body);
  const mime = normaliseMime(body.mime, body.name);
  const kind = ACCEPTED_IMAGE_MIME.includes(mime) ? 'IMAGE' : ACCEPTED_VIDEO_MIME.includes(mime) ? 'VIDEO' : null;
  if (!kind) throw new HttpError(415, `Unsupported file type (${mime || 'unknown'}). Use a photo (JPEG/PNG/HEIC) or video (MP4/MOV).`);
  const max = kind === 'IMAGE' ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  if (body.size > max) throw new HttpError(413, `File is too large (max ${Math.round(max / 1024 / 1024)} MB).`);
  if ((body.purpose === 'BRANDING' || body.purpose === 'REFERENCE') && !auth.admin) throw new HttpError(403, 'Admins only.');
  const media = await prisma.media.create({
    data: {
      eventId: auth.eventId,
      teamId: auth.participant?.teamId ?? null,
      uploaderParticipantId: auth.participant?.id ?? null,
      uploaderAdminId: auth.admin?.id ?? null,
      kind,
      mime,
      originalName: body.name?.slice(0, 200) ?? null,
      size: body.size,
      purpose: body.purpose,
      galleryCategory: body.galleryCategory ?? null,
      caption: body.caption ?? null,
    },
  });
  await fsp.writeFile(tmpPathFor(media.id), Buffer.alloc(0));
  res.json({ id: media.id, chunkSize: UPLOAD_CHUNK_BYTES, receivedBytes: 0 });
});

async function ownedUpload(req: Request) {
  const auth = requireAny(req);
  const m = await prisma.media.findUnique({ where: { id: String(req.params.id) } });
  if (!m || m.eventId !== auth.eventId) throw new HttpError(404, 'Upload not found');
  const owner = auth.admin ? m.uploaderAdminId === auth.admin.id || Boolean(auth.admin) : m.uploaderParticipantId === auth.participant?.id;
  if (!owner) throw new HttpError(403, 'Not your upload');
  return m;
}

uploadsRouter.get('/:id', async (req, res) => {
  const m = await ownedUpload(req);
  res.json({ id: m.id, status: m.status, size: m.size, receivedBytes: m.receivedBytes, url: m.status === 'STORED' ? signedMediaUrl(m.id) : null });
});

uploadsRouter.put('/:id/chunk', express.raw({ type: () => true, limit: UPLOAD_CHUNK_BYTES + 1024 * 1024 }), async (req, res) => {
  const m = await ownedUpload(req);
  if (m.status !== 'UPLOADING') throw new HttpError(409, 'Upload already finished.');
  const offset = Number(req.query.offset);
  const buf = req.body as Buffer;
  if (!Buffer.isBuffer(buf) || buf.length === 0) throw new HttpError(400, 'Empty chunk');
  if (offset !== m.receivedBytes) {
    res.status(409).json({ error: 'Offset mismatch', receivedBytes: m.receivedBytes });
    return;
  }
  if (offset + buf.length > m.size) throw new HttpError(400, 'Chunk exceeds declared size');
  const fh = await fsp.open(tmpPathFor(m.id), 'r+').catch(async () => fsp.open(tmpPathFor(m.id), 'w'));
  try {
    await fh.write(buf, 0, buf.length, offset);
    await fh.sync().catch(() => {});
  } finally {
    await fh.close();
  }
  const updated = await prisma.media.update({ where: { id: m.id }, data: { receivedBytes: offset + buf.length } });
  res.json({ receivedBytes: updated.receivedBytes });
});

/** Checks the real file signature so a renamed file can't masquerade as an image/video. */
function sniff(head: Buffer): 'IMAGE' | 'VIDEO' | null {
  if (head[0] === 0xff && head[1] === 0xd8) return 'IMAGE'; // JPEG
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'IMAGE'; // PNG
  if (head.subarray(0, 4).toString('ascii') === 'GIF8') return 'IMAGE';
  if (head.subarray(0, 4).toString('ascii') === 'RIFF' && head.subarray(8, 12).toString('ascii') === 'WEBP') return 'IMAGE';
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'VIDEO'; // WebM/Matroska
  const box = head.subarray(4, 8).toString('ascii');
  if (box === 'ftyp') {
    const brand = head.subarray(8, 12).toString('ascii').toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1', 'avif'].includes(brand)) return 'IMAGE';
    return 'VIDEO'; // isom, mp41, mp42, qt, m4v, 3gp…
  }
  if (['moov', 'mdat', 'wide', 'free', 'skip', 'pnot'].includes(box)) return 'VIDEO'; // older QuickTime
  return null;
}

const EXT: Record<string, string> = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/heic': '.heic', 'image/heif': '.heif', 'image/webp': '.webp', 'image/gif': '.gif',
  'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm', 'video/3gpp': '.3gp', 'video/x-m4v': '.m4v',
};

uploadsRouter.post('/:id/complete', async (req, res) => {
  const m = await ownedUpload(req);
  if (m.status === 'STORED') {
    res.json({ id: m.id, status: m.status, url: signedMediaUrl(m.id), duplicateOfId: m.duplicateOfId });
    return;
  }
  if (m.status !== 'UPLOADING') throw new HttpError(409, 'Upload was cancelled.');
  const tmp = tmpPathFor(m.id);
  const stat = await fsp.stat(tmp).catch(() => null);
  if (!stat || stat.size !== m.size || m.receivedBytes !== m.size) {
    res.status(409).json({ error: 'Upload incomplete', receivedBytes: m.receivedBytes });
    return;
  }
  const fh = await fsp.open(tmp, 'r');
  const head = Buffer.alloc(16);
  await fh.read(head, 0, 16, 0);
  await fh.close();
  const detected = sniff(head);
  if (detected !== m.kind) {
    await prisma.media.update({ where: { id: m.id }, data: { status: 'FAILED' } });
    await fsp.unlink(tmp).catch(() => {});
    throw new HttpError(415, 'That file doesn’t look like a valid photo or video.');
  }
  const hash = await new Promise<string>((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(tmp).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
  const key = `${m.eventId}/${m.purpose.toLowerCase()}/${m.id}${EXT[m.mime] ?? ''}`;
  await storeFromTemp(tmp, key, m.mime);
  const dup = await prisma.media.findFirst({
    where: { eventId: m.eventId, sha256: hash, status: 'STORED', id: { not: m.id }, purpose: { in: ['SUBMISSION', 'SELFIE', 'GALLERY'] } },
    orderBy: { createdAt: 'asc' },
  });
  const stored = await prisma.media.update({
    where: { id: m.id },
    data: { status: 'STORED', sha256: hash, storageKey: key, storedAt: new Date(), duplicateOfId: dup?.id ?? null },
  });
  res.json({ id: stored.id, status: stored.status, url: signedMediaUrl(stored.id), duplicateOfId: stored.duplicateOfId });
});

uploadsRouter.delete('/:id', async (req, res) => {
  const m = await ownedUpload(req);
  if (m.status === 'UPLOADING') {
    await prisma.media.update({ where: { id: m.id }, data: { status: 'FAILED' } });
    await fsp.unlink(tmpPathFor(m.id)).catch(() => {});
  }
  res.json({ ok: true });
});

// ───────────────────────────── serving ─────────────────────────────

mediaRouter.get('/:id', async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const { e, s, dl } = req.query as Record<string, string | undefined>;
  if (!e || !s || !verifyMediaSignature(id, e, s)) {
    res.status(403).send('Link expired — refresh the page.');
    return;
  }
  const m = await prisma.media.findUnique({ where: { id } });
  if (!m || m.status !== 'STORED' || !m.storageKey) {
    res.status(404).send('Not found');
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.setHeader('Cache-Control', 'private, max-age=3600');
  const ext = EXT[m.mime] ?? '';
  const filename = (m.originalName && /\.[a-z0-9]+$/i.test(m.originalName) ? m.originalName : `wndrr-${m.id}${ext}`);
  await serveObject(res, m.storageKey, m.mime, filename, dl === '1');
});

/** Permanently removes a media object (e.g. consent withdrawn). Keeps the DB row as an audit trail. */
export async function hardDeleteMedia(mediaId: string, actor: Parameters<typeof audit>[0], reason: string) {
  const m = await prisma.media.findUnique({ where: { id: mediaId } });
  if (!m) throw new HttpError(404, 'Media not found');
  if (m.storageKey) await deleteObject(m.storageKey);
  await prisma.media.update({ where: { id: mediaId }, data: { status: 'DELETED', hidden: true } });
  await audit(actor, m.eventId, 'media.delete', 'Media', mediaId, { reason });
}
