# TASKS — WNDRR XMAS '26

## Done
- [x] Repo scaffold, Prisma schema + init migration, env loader, local embedded Postgres
- [x] Shared logic: scoring, Street Smart, ranking/tiebreakers, lock issues, question allocation (unit tested)
- [x] Server: auth (invites, admin login, sessions), stage machine, race engine + ticker, uploads + storage (disk/S3), submissions, bonus review, judging, leaderboard, results lock/reveal, drinks, announcements, gallery, presentation slides, testing tools, audit log, readiness, run sheet
- [x] Participant app: landing, home, schedule, race (main/bonus/tracker, submission form, NO FILTER), team (captain, selfie), reveal, destination, drinks, announcements, gallery, results, more

## In progress
- [ ] Admin control centre + presentation screen
- [ ] End-to-end walkthrough in a test event (browser)

## Before go-live (needs Brendan)
- [ ] GitHub repo `wndrr-events` created and pushed
- [ ] Railway project: Postgres + volume (or bucket), env vars, domain
- [ ] Upload: WNDRR logo (if different from default), Queen Royal yacht hero photo, WNDRR Cup photo
- [ ] Confirm the secret destination details, then set `verified` in Admin → Secret destination
- [ ] Drinks menu from the venue
- [ ] Review the flagged NO FILTER questions (approve or leave disabled)
- [ ] Confirm itinerary times marked TBC
- [ ] Send invite links to participants
- [ ] Full dress rehearsal in a test event — Thu 10 Dec
