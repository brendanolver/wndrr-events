# WNDRR Events

Event-day web app for WNDRR team events. First event: **WNDRR XMAS '26** (Friday 11 December 2026, Melbourne).

Mobile-first participant app, an admin control centre for Brendan and Lucy, and a presentation screen for the lunch reveal. One Node service and one Postgres database on Railway.

| Path | Who | What |
|---|---|---|
| `/` | Participants | Enter the event code, pick your name (first phone keeps it; admins can Release) |
| `/i/<token>` | Participants | Backup: personal invite link → sets a session cookie → redirects to `/` |
| `/` | Participants | Home, schedule, race, team, gallery, drinks, results |
| `/admin` | Brendan, Lucy | Live control, teams, race board, judging, leaderboard, drinks, settings, testing |
| `/present` | Admin session on the TV laptop | Team reveal, live tracker, lunch presentation, winner reveal |

## Stack

React 19 + TypeScript + Vite + Tailwind 4 + Framer Motion · Express 5 + Socket.IO · Prisma 6 + PostgreSQL · Zod · Vitest.
Server-side sessions (HTTP-only cookie). Media goes to a Railway volume or any S3-compatible bucket, never only the container filesystem.

## Local development

```bash
npm install
cp .env.example .env        # then fill in admin passwords
npm run db:local            # terminal 1: embedded Postgres on :5433 (leave running)
npx prisma migrate deploy   # first time only
npm run dev                 # API on :3000, app on http://localhost:5173
```

The first boot seeds the primary event (`xmas-26`) with 15 participants, 3 teams, challenges, the question bank and itinerary. Admin logins are `brendan` and `lucy` with the passwords from `.env`.

The event code, its QR link, Release buttons and backup invite links are in **Admin → People**. For testing, use **Admin → Testing → Create test event**. It copies the live setup into a separate event that you can simulate, reset and delete without touching the real one.

```bash
npm test            # unit tests (scoring, street smart, question allocation, seeded config)
npm run typecheck
npm run build       # client → dist/client, server → dist/server
```

## Deploying to Railway

1. Create a Railway project `wndrr-events` with a **Postgres** database and one service from this GitHub repo.
2. Add a **volume** to the service (mount path e.g. `/data`). Or attach a Railway Bucket and set `STORAGE_DRIVER=s3`.
3. Service variables:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`
   - `SESSION_SECRET` = 64+ random characters
   - `ADMIN_BRENDAN_PASSWORD`, `ADMIN_LUCY_PASSWORD` — these are the passwords (usernames `brendan` / `lucy`, any case). Change one in Railway → it redeploys → the new password works and the old one stops.
   - `NODE_ENV=production`
   - `STORAGE_DIR` is optional (it defaults to the volume mount path)
4. Build command `npm run build`, start command `npm start` (runs `prisma migrate deploy` first, which never resets data). Healthcheck path `/healthz`.
5. Generate a domain, then open `/admin`.

Migrations: create them locally with `npm run db:migrate:dev -- --name <change>` and commit them. Production only ever runs `prisma migrate deploy`. Never run `migrate reset` or `db push --force-reset` against production.

## Uploads

- Chunked (4 MB) and resumable. A captain can switch tabs, lose signal or lock the phone briefly, and the upload carries on or resumes.
- Photos up to 40 MB (HEIC accepted). Large JPEG/PNG files are downscaled on the phone first. Videos up to 750 MB (MOV/MP4).
- Every file is SHA-256 hashed so reused footage gets flagged to the judges.
- Media is served through short-lived signed URLs. If a video codec won't play in a browser, the viewer offers a download link.
- Video fallback for the day: if venue Wi-Fi fails, a captain can AirDrop to a judge, who uploads from **Admin → Race board** (manual complete).

## Scaling notes

The service runs as a single instance. Race timers, the in-process locks and Socket.IO rooms assume that, and it's plenty for about 20 concurrent users. If it ever needs more than one instance, add the Socket.IO Postgres/Redis adapter and move `withLock` to Postgres advisory locks first.
