# CLAUDE.md — WNDRR Events

Event-day app for WNDRR team events (first: WNDRR XMAS '26, Fri 11 Dec 2026). See README.md for running and deploying, and SPECIFICATION.md for behaviour.

## Layout
- `server/` Express 5 + Socket.IO API. `routes/participant.ts` (/api/p), `routes/admin.ts` + `routes/adminOps.ts` (/api/admin), `uploads.ts` (/api/uploads, /media), `race.ts` (race engine + ticker), `views.ts` (every participant-visible payload; reveal rules live here), `scoringService.ts`, `presentation.ts`, `testing.ts`, `seedData.ts` (first-run content).
- `shared/` pure logic used by both sides: `scoring.ts`, `questions.ts`, `constants.ts`, `types.ts`. Unit tested in `tests/`.
- `client/src/` React app. `participant/`, `admin/`, `present/`, shared `components/` + `lib/` (api, realtime, clock, uploads).
- `prisma/schema.prisma` + `prisma/migrations/`.

## Rules that must hold
- Hidden info never leaves the server early: future challenges, NO FILTER questions, the secret destination, other teams' media, scores before reveal. Enforce in `views.ts` / route handlers, never by hiding UI.
- Points are never sent to participants before `RESULTS_REVEALED`. The live leaderboard is admin-only.
- Socket messages carry no private data. They emit `sync {topics}` and clients refetch over REST (permission-checked). Client queries set `meta.topics`.
- All timers come from server timestamps persisted in `RaceState`. Clients use `lib/clock.ts` offsets.
- Test events (`isTest`) are fully separate rows. Reset/delete/simulate must refuse the primary/live event.
- No demo scores or fake submissions in the live event. The secret destination stays `verified: false` until confirmed.
- The Curious bar must not appear anywhere. No footwear/sunglasses/sunscreen reminders — except the yacht's "no heels allowed inside the boat" note, in the itinerary only (Brendan approved 2026-12-09).
- Production migrations: `prisma migrate deploy` only. Never reset.
- Never commit `.env`, `.admin-credentials` or any secret.

## Commands
`npm run db:local` (embedded Postgres :5433) · `npm run dev` · `npm test` · `npm run typecheck` · `npm run build`

## Versioning
`package.json` version bumps on every change (patch, rolls to the next minor at .9).
The version is read from `package.json` by `shared/version.ts`, shown in the admin sidebar/sign-in page and returned by `/healthz`. Add a `CHANGELOG.md` entry with every bump.
