# TASKS — WNDRR XMAS '26

## Done
- [x] Repo scaffold, Prisma schema + init migration, env loader, local embedded Postgres
- [x] Shared logic: scoring, Street Smart, ranking/tiebreakers, lock issues, question allocation (unit tested)
- [x] Server: auth (invites, admin login, sessions), stage machine, race engine + ticker, uploads + storage (disk/S3), submissions, bonus review, judging, leaderboard, results lock/reveal, drinks, announcements, gallery, presentation slides, testing tools, audit log, readiness, run sheet
- [x] Participant app: landing, home, schedule, race (main/bonus/tracker, submission form, NO FILTER), team (captain, selfie), reveal, destination, drinks, announcements, gallery, results, more

- [x] Admin control centre + presentation screen
- [x] Local walkthrough in a test event: invite login, live team reveal, captain, selfie upload, race start, challenge view, tracker, admin dashboard, judging, leaderboard, /present reveal + lunch slides
- [x] Railway project `wndrr-events` (Postgres + /data volume) deployed: https://web-production-67915bd8.up.railway.app — production secrets in local gitignored `.admin-credentials`

## Before go-live (needs Brendan)
- [ ] GitHub repo `wndrr-events` created and pushed
- [ ] Link the Railway `web` service to the GitHub repo for auto-deploy (currently deployed with `railway up`)
- [ ] Optional: move the Railway service region closer to Melbourne (currently US West)
- [ ] Upload: WNDRR logo (if different from default), Queen Royal yacht hero photo, WNDRR Cup photo
- [ ] Confirm the secret destination details, then set `verified` in Admin → Secret destination
- [ ] Drinks menu from the venue
- [ ] Review the flagged NO FILTER questions (approve or leave disabled)
- [ ] Confirm itinerary times marked TBC
- [ ] Send invite links to participants
- [ ] Full dress rehearsal in a test event — Thu 10 Dec
