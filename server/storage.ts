// Media storage. Two drivers:
//   disk — a Railway persistent volume (STORAGE_DIR / RAILWAY_VOLUME_MOUNT_PATH). Default.
//   s3   — any S3-compatible bucket (Railway Buckets, R2, AWS). Enabled when S3_BUCKET/BUCKET is set.
// Uploads always arrive as resumable chunks into a temp file first (see uploads.ts), then move here.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Response } from 'express';
import { env } from './env';

let s3Client: import('@aws-sdk/client-s3').S3Client | null = null;
async function s3() {
  if (!s3Client) {
    const { S3Client } = await import('@aws-sdk/client-s3');
    s3Client = new S3Client({
      region: env.s3.region,
      endpoint: env.s3.endpoint || undefined,
      forcePathStyle: env.s3.forcePathStyle,
      credentials: env.s3.accessKeyId ? { accessKeyId: env.s3.accessKeyId, secretAccessKey: env.s3.secretAccessKey } : undefined,
    });
  }
  return s3Client;
}

const mediaDir = path.join(env.storageDir, 'media');
const tmpDir = path.join(env.storageDir, 'tmp');

export async function initStorage() {
  await fsp.mkdir(tmpDir, { recursive: true });
  if (env.storageDriver === 'disk') await fsp.mkdir(mediaDir, { recursive: true });
  console.log(`[storage] driver=${env.storageDriver} dir=${env.storageDir}${env.storageDriver === 's3' ? ` bucket=${env.s3.bucket}` : ''}`);
}

export function tmpPathFor(mediaId: string) {
  return path.join(tmpDir, `${mediaId}.part`);
}

function diskPath(key: string) {
  const p = path.join(mediaDir, key);
  if (!p.startsWith(mediaDir)) throw new Error('bad key');
  return p;
}

export async function storeFromTemp(tmpFile: string, key: string, mime: string) {
  if (env.storageDriver === 'disk') {
    const dest = diskPath(key);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.rename(tmpFile, dest);
    return;
  }
  const { Upload } = await import('@aws-sdk/lib-storage');
  const up = new Upload({
    client: await s3(),
    params: { Bucket: env.s3.bucket, Key: key, Body: fs.createReadStream(tmpFile), ContentType: mime },
    partSize: 8 * 1024 * 1024,
    queueSize: 3,
  });
  await up.done();
  await fsp.unlink(tmpFile).catch(() => {});
}

export async function storeBuffer(key: string, buf: Buffer, mime: string) {
  if (env.storageDriver === 'disk') {
    const dest = diskPath(key);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.writeFile(dest, buf);
    return;
  }
  const { PutObjectCommand } = await import('@aws-sdk/client-s3');
  await (await s3()).send(new PutObjectCommand({ Bucket: env.s3.bucket, Key: key, Body: buf, ContentType: mime }));
}

export async function deleteObject(key: string) {
  if (env.storageDriver === 'disk') {
    await fsp.unlink(diskPath(key)).catch(() => {});
    return;
  }
  const { DeleteObjectCommand } = await import('@aws-sdk/client-s3');
  await (await s3()).send(new DeleteObjectCommand({ Bucket: env.s3.bucket, Key: key })).catch(() => {});
}

export async function objectExists(key: string): Promise<boolean> {
  if (env.storageDriver === 'disk') return fs.existsSync(diskPath(key));
  const { HeadObjectCommand } = await import('@aws-sdk/client-s3');
  try {
    await (await s3()).send(new HeadObjectCommand({ Bucket: env.s3.bucket, Key: key }));
    return true;
  } catch {
    return false;
  }
}

/** Streams (disk, with Range support for video seeking) or redirects to a short-lived presigned URL (s3). */
export async function serveObject(res: Response, key: string, mime: string, filename: string, download: boolean) {
  const disposition = `${download ? 'attachment' : 'inline'}; filename="${filename.replace(/[^\w.\- ]/g, '_')}"`;
  if (env.storageDriver === 'disk') {
    res.setHeader('Content-Disposition', disposition);
    res.sendFile(diskPath(key), { headers: { 'Content-Type': mime }, maxAge: '1h', acceptRanges: true });
    return;
  }
  const { GetObjectCommand } = await import('@aws-sdk/client-s3');
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
  const url = await getSignedUrl(
    await s3(),
    new GetObjectCommand({ Bucket: env.s3.bucket, Key: key, ResponseContentDisposition: disposition, ResponseContentType: mime }),
    { expiresIn: 3600 },
  );
  res.redirect(302, url);
}

export async function storageHealth(): Promise<{ ok: boolean; driver: string; detail: string }> {
  try {
    const key = `_health/${Date.now()}.txt`;
    await storeBuffer(key, Buffer.from('ok'), 'text/plain');
    const ok = await objectExists(key);
    await deleteObject(key);
    const persistent = env.storageDriver === 's3' || Boolean(process.env.RAILWAY_VOLUME_MOUNT_PATH) || !env.isProd;
    return { ok: ok && persistent, driver: env.storageDriver, detail: persistent ? `${env.storageDriver} writable` : 'disk is writable but no Railway volume is mounted — media will be lost on redeploy' };
  } catch (e) {
    return { ok: false, driver: env.storageDriver, detail: String(e) };
  }
}
