// Environment configuration. Loads .env in development (Node's built-in loader).
import fs from 'node:fs';
import path from 'node:path';

if (fs.existsSync(path.resolve('.env')) && process.env.NODE_ENV !== 'production') {
  try { process.loadEnvFile(path.resolve('.env')); } catch { /* ignore */ }
}

const isProd = process.env.NODE_ENV === 'production';

function required(name: string, devDefault?: string): string {
  const v = process.env[name] ?? (isProd ? undefined : devDefault);
  if (!v) throw new Error(`Missing required environment variable ${name}`);
  return v;
}

export const env = {
  isProd,
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: required('DATABASE_URL'),
  sessionSecret: required('SESSION_SECRET', 'local-dev-secret-change-me-0123456789abcdef'),
  publicUrl: (process.env.PUBLIC_URL ?? (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : 'http://localhost:5173')).replace(/\/$/, ''),
  storageDriver: (process.env.STORAGE_DRIVER ?? (process.env.S3_BUCKET || process.env.BUCKET ? 's3' : 'disk')) as 'disk' | 's3',
  storageDir: path.resolve(process.env.STORAGE_DIR ?? process.env.RAILWAY_VOLUME_MOUNT_PATH ?? './storage'),
  s3: {
    bucket: process.env.S3_BUCKET ?? process.env.BUCKET ?? '',
    region: process.env.S3_REGION ?? process.env.REGION ?? 'auto',
    endpoint: process.env.S3_ENDPOINT ?? process.env.ENDPOINT ?? '',
    accessKeyId: process.env.S3_ACCESS_KEY_ID ?? process.env.ACCESS_KEY_ID ?? '',
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? process.env.SECRET_ACCESS_KEY ?? '',
    forcePathStyle: (process.env.S3_FORCE_PATH_STYLE ?? 'false') === 'true',
  },
  admins: [
    { username: 'brendan', displayName: 'Brendan', password: process.env.ADMIN_BRENDAN_PASSWORD },
    { username: 'lucy', displayName: 'Lucy', password: process.env.ADMIN_LUCY_PASSWORD },
  ],
  adminForcePasswordReset: process.env.ADMIN_FORCE_PASSWORD_RESET === 'true',
  sessionDays: Number(process.env.SESSION_DAYS ?? 60),
};
