// Express application: API, invitation links, signed media, compiled React client.
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import rateLimit from 'express-rate-limit';
import { ZodError, z } from 'zod';
import { prisma } from './db';
import { env } from './env';
import { HttpError, createSession, destroySession, originCheck, sessionMiddleware, primaryEventId } from './auth';
import { sha256, verifyPassword } from './crypto';
import { uploadsRouter, mediaRouter } from './uploads';
import { joinRouter } from './routes/join';
import { participantRouter } from './routes/participant';
import { adminRouter } from './routes/admin';
import { adminOpsRouter } from './routes/adminOps';
import { audit } from './audit';
import { APP_VERSION } from '../shared/version';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
    if (env.isProd) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    next();
  });

  app.get('/healthz', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ ok: true, version: APP_VERSION, time: new Date().toISOString() });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(sessionMiddleware);

  // ── Invitation link → session cookie → redirect home (token never stays in the URL bar) ──
  const inviteLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 60, standardHeaders: true, legacyHeaders: false });
  app.get('/i/:token', inviteLimiter, async (req, res) => {
    const token = String(req.params.token);
    const inv = await prisma.participantInvitation.findUnique({ where: { tokenHash: sha256(token) }, include: { participant: true } });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (!inv || inv.revokedAt || !inv.participant.active) {
      res.redirect(302, '/?invite=invalid');
      return;
    }
    if (req.auth?.participant?.id !== inv.participantId) {
      if (req.auth) await destroySession(req, res);
      await createSession(res, { participantId: inv.participantId, userAgent: req.headers['user-agent'] });
    }
    await prisma.participantInvitation.update({ where: { id: inv.id }, data: { lastUsedAt: new Date(), useCount: { increment: 1 } } });
    await audit({ type: 'PARTICIPANT', id: inv.participantId, name: inv.participant.name }, inv.participant.eventId, 'invite.open', 'Participant', inv.participantId);
    res.redirect(302, '/');
  });

  app.use('/api', originCheck);

  // ── Auth ──
  const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts — try again in 15 minutes.' } });
  app.post('/api/auth/admin/login', loginLimiter, async (req, res) => {
    const { username, password } = z.object({ username: z.string().min(1).max(60), password: z.string().min(1).max(200) }).parse(req.body);
    const admin = await prisma.adminUser.findUnique({ where: { username: username.trim().toLowerCase() } });
    if (!admin || !verifyPassword(password, admin.passwordHash)) throw new HttpError(401, 'Incorrect username or password.');
    if (req.auth) await destroySession(req, res);
    await createSession(res, { adminId: admin.id, eventId: await primaryEventId(), userAgent: req.headers['user-agent'] });
    await audit({ type: 'ADMIN', id: admin.id, name: admin.displayName }, null, 'admin.login', 'AdminUser', admin.id);
    res.json({ ok: true });
  });
  app.post('/api/auth/logout', async (req, res) => {
    await destroySession(req, res);
    res.json({ ok: true });
  });
  app.get('/api/auth/me', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const a = req.auth;
    if (!a) {
      res.json({ role: null });
      return;
    }
    res.json({
      role: a.admin ? 'admin' : 'participant',
      eventId: a.eventId,
      participant: a.participant ? { id: a.participant.id, name: a.participant.name } : null,
      admin: a.admin ?? null,
      serverTime: new Date().toISOString(),
    });
  });

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use('/api/join', joinRouter);
  app.use('/api/uploads', uploadsRouter);
  app.use('/api/p', participantRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/admin', adminOpsRouter);
  app.use('/media', mediaRouter);
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found')));

  // ── Compiled client (production) ──
  const clientDir = path.resolve('dist/client');
  if (fs.existsSync(clientDir)) {
    app.use('/assets', express.static(path.join(clientDir, 'assets'), { immutable: true, maxAge: '1y' }));
    app.use(express.static(clientDir, { index: false, maxAge: '1h', setHeaders: (res, p) => { if (p.endsWith('sw.js') || p.endsWith('.webmanifest')) res.setHeader('Cache-Control', 'no-cache'); } }));
    app.get(/^(?!\/(api|media|socket\.io)\/).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(clientDir, 'index.html'));
    });
  }

  // ── Errors ──
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({ error: err.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ') });
      return;
    }
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message, details: err.details });
      return;
    }
    const e = err as { type?: string; status?: number };
    if (e?.type === 'entity.too.large') {
      res.status(413).json({ error: 'Request too large' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong — please try again.' });
  });
  return app;
}
