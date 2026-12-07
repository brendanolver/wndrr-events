# WNDRR Events — Specification (XMAS '26)

## Event
Friday 11 December 2026, Melbourne. Meeting point: WNDRR HQ, 115A Ferrars Street, Southbank VIC 3006. Arrival 10:30am sharp.
15 participants in 3 teams of 5 — HALO (Steve, Shez, Max, Chase, Guy), PABLO (Gus, Ronnit, Til, Kep, Roman), REAPER (Jake, Mark, Luca, Amber, Ange). Admins and judges: Brendan, Lucy.
Prize: The WNDRR Cup + a paid day off (whole winning team).

## Stages (persisted on Event.stage)
PRE_EVENT → TEAM_REVEAL → CAPTAIN_SELECTION → TEAM_SELFIE → RACE_BRIEFING → RACE_ACTIVE → RACE_COMPLETED → DESTINATION_REVEALED → LUNCH_PRESENTATION → RESULTS_REVEALED → YACHT_CRUISE → EVENT_COMPLETED.
Admins move stages manually. Starting the race sets RACE_ACTIVE, and the destination unlocking for every team sets DESTINATION_REVEALED. RESULTS_REVEALED requires locked results.

## Access
- Participants (main way): open the site, enter the event code, pick your name. The code decides the event (live `XMAS26`; each test event gets its own, e.g. `REHEARSAL`), and codes must be unique. The first phone to claim a name keeps it; a second claim gets 409 until an admin presses **Release** in Admin → People, which signs that name out everywhere. Wrong codes are rate-limited (30 per 15 min per IP). Admin → People → Sign-in with a code holds the on/off switch, the code and a QR-ready link (`/?code=…`).
- Participants (backup): personal invite link `/i/<token>`. The token is stored only as a SHA-256 hash, plus an AES-GCM copy so admins can re-copy it. Opening it creates a server session (HTTP-only, SameSite=Lax cookie) and redirects to `/` so the token leaves the address bar. Admins can revoke and regenerate links.
- Admins: username + scrypt password, separate sessions, can switch between the live event and test events.
- State-changing requests check the Origin header (CSRF).

## Team reveal
Allocations are fixed in the database. The animation (phones and `/present`) only shows them and never changes them. Teams are hidden from every API until the reveal.

## Captain
Any team member can confirm one captain, once. After that only an admin can change it. Only the captain can submit challenges, swap questions and confirm "On our way".

## Team selfie
Unscored. It becomes the team photo everywhere.

## Race
- 4 rounds, a fixed rotation (every team does each main challenge once, never two teams on the same one at the same time), 15-minute challenge plus 5-minute transition.
- Server ticker advances phases from the persisted `phaseEndsAt`, so a redeploy mid-race resumes cleanly. Pause freezes the remaining time; extend adds minutes.
- Locked rounds are returned to clients as empty shells.
- Late or timeout handling: when a round ends, anything unsubmitted becomes TIMED_OUT. An upload that started before the deadline gets a grace window. Admins can accept late, mark complete or mark incomplete (each needs a reason).
- Bonus challenges (B01–B08, 105 points) are open for the whole race. FIXED points are approved by an admin. Street Smart scores W1 N1 D1 R2 after stripping street types, at 2 points per letter (max 10), and the best approved attempt counts.
- Race tracker: main challenges completed per team only. No points.

## NO FILTER questions
60-question bank in 3 categories. Sensitive questions are flagged and stay disabled until an admin approves them. Each team gets 5 (2 cheeky, 2 personality, 1 creative), unique across teams, dealt when the race starts and only shown to a team once its NO FILTER round unlocks. Captains can swap up to the configured limit, and a swap is never a question already dealt.

## Uploads & media
Chunked and resumable, magic-byte type check, SHA-256 hash to flag duplicates, signed media URLs with a 6-hour TTL, and a CSP sandbox. Storage is a volume or S3. The gallery hides other teams' challenge media until the configured stage.

## Destination, drinks, arrival
The secret destination (Belasco, upstairs at W Melbourne) is hidden until a team unlocks it, which happens automatically when the race ends or manually by an admin. Drinks pre-order opens with the unlock. The menu is admin-configured (nothing is seeded) and orders move RECEIVED → SENT → READY → COLLECTED, with CSV export. The captain sends "On our way" with an ETA. Admins see arrivals.

## Judging & results
- Main challenges are scored by each judge on Quality & Accuracy (40), Creativity (30) and Humour (30). The official score is the average of both judges.
- Total = main + approved bonus. Tiebreakers: total → main → quality → creativity → humour → joint decision (recorded).
- Locking writes FinalResult snapshots and is blocked by outstanding issues. Unlocking is only possible before the reveal. Revealing pushes results to phones and `/present`.

## Presentation (`/present`)
Home (headline, clock, tracker), team reveal, and lunch slides generated from the submissions (single, video, campaign and Abbey Road side-by-side, Street Smart), then results intro, places, leaderboard and the prize. Driven from the admin remote.

## Testing & safety
Test events copy the live setup and can be simulated, reset and deleted. The audit log records every admin and participant action. There's a readiness checklist and a printable run sheet.
