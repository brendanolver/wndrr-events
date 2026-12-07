// Tokens, password hashing, encryption and signed media URLs.
import crypto from 'node:crypto';
import { env } from './env';

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (s: string | Buffer) => crypto.createHash('sha256').update(s).digest('hex');

const encKey = crypto.createHash('sha256').update(`enc:${env.sessionSecret}`).digest();
const signKey = crypto.createHash('sha256').update(`sig:${env.sessionSecret}`).digest();

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}
export function decrypt(blob: string): string | null {
  try {
    const [iv, tag, data] = blob.split('.').map((s) => Buffer.from(s, 'base64url'));
    const d = crypto.createDecipheriv('aes-256-gcm', encKey, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`;
}
export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltB64, keyB64] = stored.split('$');
  if (scheme !== 'scrypt') return false;
  const key = Buffer.from(keyB64, 'base64url');
  const test = crypto.scryptSync(password, Buffer.from(saltB64, 'base64url'), key.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(key, test);
}

export function hmac(value: string): string {
  return crypto.createHmac('sha256', signKey).update(value).digest('base64url');
}

/** Short-lived signed URL for a private media object. */
export function signedMediaUrl(mediaId: string | null | undefined, ttlSeconds = 6 * 3600, download = false): string | null {
  if (!mediaId) return null;
  // Round expiry to 10 minutes so URLs are stable across polls (better browser caching).
  const exp = Math.ceil((Date.now() / 1000 + ttlSeconds) / 600) * 600;
  const sig = hmac(`${mediaId}.${exp}`);
  return `/media/${mediaId}?e=${exp}&s=${sig}${download ? '&dl=1' : ''}`;
}
export function verifyMediaSignature(mediaId: string, exp: string, sig: string): boolean {
  const e = Number(exp);
  if (!e || e < Date.now() / 1000) return false;
  const expected = hmac(`${mediaId}.${e}`);
  return expected.length === sig.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
}
