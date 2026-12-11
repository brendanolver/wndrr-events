# Changelog

Newest first. Every change bumps the patch version in `package.json` (rolls to the next minor at .9).

## v1.2.4 — 2026-12-11
- **One judge is enough (event-day call by Brendan):** a main challenge counts as judged — and stops blocking Lock results — once any one judge has scored all its criteria. If more than one judge scores it in full, the official score is the average of those judges; a judge who only scored some criteria is ignored. Before this, every admin account (all are judges) had to score everything, so scores sat at PARTIAL and results couldn't be locked. Dashboard "to judge" count and the Judging / Content / Ops wording updated to match.

## v1.2.3 — 2026-12-10
- **App icon / favicon:** the WNDRR "W" monogram from wndrr.com's favicon, recoloured to the app's gold (#d4b98b) on black (#0b0b0b). Browser tab (favicon.ico 16/32/48 + 32px PNG), iPhone home screen (180px), Android/PWA (192, 512, and a padded maskable 512). Service-worker cache renamed to `wndrr-static-v2` so phones that already opened the app drop the old cached icons.

## v1.2.2 — 2026-12-10
- **Back to guest sign in from admin:** "← Back to guest sign in" on the admin sign-in page; "Sign out → guest sign in" (with a confirm) under Sign out in the admin sidebar and phone menu, and on the organiser screen an admin sees at the guest address. One browser holds one session, so going to the guest sign in from admin signs admin out.

## v1.2.1 — 2026-12-10
- **Bottom of every bonus challenge — "Where to next?"**: "Next bonus: … →" (the next one the team hasn't submitted yet) and "Finish up — order drinks →" (reveals the secret destination once all main challenges are done). While main challenges are still to do, the second button is "Back to main challenge: … →" with a note that drinks unlock once all mains are done.
- **Everyone orders their own drink on their own phone:** a callout at the top of the drinks menu ("One drink each — order on your own phone"), on the destination reveal's drinks card, under the Drinks menu / Finish buttons, in the race briefing, on the Home link, and on the "Order in" confirmation (reminding teammates to order theirs).
- **After ordering a drink:** "See the schedule →" button on the drinks page.

## v1.2.0 — 2026-12-10
- **Phone presentation videos:** a "▶ Play video" button under any slide with a video opens it in a full-width player with normal controls (× to close). The scaled-down slide's own video controls were too small to tap on a phone.
- **Dry run (local, phone size), all passed:** one-clock briefing and "FINISH BY · Time left for all challenges" clock; each submit unlocks the next challenge and shows "Next challenge: …"; Recreate the Campaign asks for 2 photos and no link; NO FILTER has 5 video uploads that follow question swaps, one can be skipped; last challenge shows Bonus challenges above Drinks menu; "Finished now — drinks menu" on the bonus tab reveals the bar for that team only (other teams stay locked until race end), Mission Complete centred, drink order placed; phone presentation has one slide per NO FILTER answer, no download links, results slides only after the reveal; schedule shows 88 NewQuay Promenade.

## v1.1.9 — 2026-12-10
- **Lunch presentation on phones** (More → Lunch presentation, `/presentation`): the big-screen slides on a 16:9 canvas scaled to the phone, swipe or arrows, sideways for bigger. Opens at `phoneDeck.opensAt` (default 13:30 Melbourne on the event day; test events use today's date) — Settings → Features has the toggle and time. Signed-in guests only; no download links; the results slides appear only once results are revealed on the big screen. NO FILTER videos included (Brendan confirmed). Home links to it at lunch.
- **Last challenge card:** Bonus challenges now sits above Drinks menu (stacked, full width).

## v1.1.8 — 2026-12-10
- **Yacht address:** 88 NewQuay Promenade, Docklands VIC 3008 (confirmed by Brendan from the booking), replacing 131 Harbour Esplanade. Updates the depart / boarding / cruise itinerary items and their directions links on live and rehearsal events on boot (`yacht-address-88-newquay-2026-12`), the seed, and the Home "All aboard" card.
- **Note on v1.1.7:** `finishBy: '12:30'` is also in the default settings, so every event switched to the one-clock race as soon as v1.1.7 deployed (the live event's boot update logged "skipped" because the default already applied). A rehearsal race that was running in rounds at that moment ends at the end of its current round. Reset and restart the rehearsal race to test the new clock.

## v1.1.7 — 2026-12-10
- **One race clock to 12:30pm.** New setting `race.finishBy` ('12:30'; blank = the old timed rounds). The race runs on a single clock to the finish time: no per-challenge limit, and submitting a main challenge unlocks the team's next one straight away. At the finish time everything still live closes and the race ends. Pause and Extend move the finish for everyone; Advance phase is hidden/refused; changing the finish time while the race runs is refused (use Extend). If 12:30 is less than 10 minutes away when the race starts (e.g. an afternoon rehearsal), the clock runs for rounds × challenge minutes instead. Phones show "FINISH BY 12:30PM · Time left for all challenges"; briefing and Home text updated; Settings has a "Finish by" field. Applied on boot to live and rehearsal events whose race isn't running (`race-finish-by-1230-2026-12`; a running race is left alone and retried on the next boot).
- **Finished — time for drinks** card at the bottom of the bonus challenges: once all main challenges are done, "Finished now — drinks menu" reveals the secret destination and the drink order (same as the Drinks menu button).
- **Mission complete** headline now fits and centres on phone screens.

## v1.1.6 — 2026-12-10
- **Finish the race → reveal the bar.** When a team has finished all its main challenges, tapping "Drinks menu" unlocks the secret destination for that team only. Every phone on the team plays the reveal, which has the first-drink pre-order on it. The server checks the team really has finished (`POST /api/p/race/finish`), so the venue stays hidden from teams still racing. Admin unlock and the race-end unlock work as before.

## v1.1.5 — 2026-12-10 (dry-run fixes, round 2)
- **NO FILTER: a video per question.** Five separate video uploads (Question 1–5), each with the team's dealt question shown above it. Any can be skipped (swapped question or no answer), but at least one video is needed. Judges see "Question N" on each video; the presentation gives each answer its own slide with its question. Applied to live and rehearsal events on boot (`no-filter-video-per-question-2026-12`).
- **Next challenge button.** Under a finished main challenge: "Next challenge: …" opens it straight away; if it hasn't started yet the captain gets "Start next challenge" (starts it early, then opens it). After the last main challenge: a choice of two buttons, "Bonus challenges" or "Drinks menu" (drink orders still open only once the destination is revealed — a note says so until then).
- Home and the challenge screen now show the team's own clock when they're ahead.

## v1.1.4 — 2026-12-10 (dry-run fixes)
- **Finish early, start early:** once a team has submitted its current main challenge, the captain can start the next one straight away (“Finished early? Round N is ready”). It gets the full challenge time on its own clock, shown as “ROUND N OF 4 · AHEAD”. Pausing the race adds the paused time to it; extending the round doesn't (it stays inside its round). Endpoint: `POST /api/p/race/next` (captain only).
- **No in-between rounds:** transition time set to 0 for live and test events, so the next challenge starts as soon as a round ends.
- **Recreate the Campaign:** no Instagram link needed, just the screenshot of the original post plus the team's recreation.

## v1.1.3 — 2026-12-09
- Drinks menu fix: the v1.1.2 move skipped the live event because its section had been renamed in Admin ("Non-alcoholic Cocktails"). The update now finds Heaps Normal in any section, moves it to **Non-alcoholic Beer** under Beer & cider, and keeps admins' section names.

## v1.1.2 — 2026-12-09
- Drinks menu: Heaps Normal XPA moved to its own **Non-alcoholic beer** section under Beer & cider; the 0% cocktails section is now **Non-alcoholic cocktails** (one-time update on boot; the item is moved, so any order for it is kept).

## v1.1.1 — 2026-12-09
- Drinks menu: the **Non-alcoholic** section (0% cocktails + Heaps Normal XPA) now sits straight under Cocktails (one-time reorder on boot).

## v1.1.0 — 2026-12-09
- One-time content updates on boot (`server/contentUpdates.ts`), recorded per event in the audit log so each runs once:
  - **Belasco first-drink menu** — 37 drinks in 7 categories from the venue's Nov '26 list. Only fills an event whose menu is empty.
  - **NO FILTER review** — approves 7 flagged questions, rewords 2, switches off 6 (as agreed 7 Dec).

## v1.0.9 — 2026-12-09
- Drinks: **Paste menu** on Drinks & arrivals loads a whole menu at once (`## Category` headings, one `Name | description` per line). Can add to the menu or replace it; replacing is refused once orders exist so none get orphaned.

## v1.0.8 — 2026-12-09
- Heels note corrected: heels are only banned *inside* the boat. It now lives only in the schedule item ("No heels allowed inside the boat."); removed from the home-screen cruise card.

## v1.0.7 — 2026-12-09
- Yacht cruise: no heels on board — wear flats or sneakers (home-screen cruise card + schedule item for new/test events). CLAUDE.md footwear rule now allows this one note.

## v1.0.6 — 2026-12-09
- Drinks: each team's arrival card now has **Copy team order** (that team's drinks, ready to paste to the bar) and a button that moves just that team's drinks to the next step (Sent to bar → Ready → Collected).

## v1.0.5 — 2026-12-09
- Yacht cruise: DJ Gaz Kempster is on board (schedule item for new/test events, and the home-screen card during the cruise).

## v1.0.4 — 2026-12-09
- Version number now shows in the admin screen (sidebar, mobile menu and sign-in page).
- `/healthz` now reports the version, so you can confirm what's live on Railway after a deploy.
- Added this CHANGELOG.

## v1.0.3 — 2026-12-07
- NO FILTER question bank reviewed: 7 approved, 2 reworded, 6 dropped.

## v1.0.2 — 2026-12-07
- Admin passwords follow the Railway variables (change one in Railway → redeploy → new password works).

## v1.0.1 — 2026-12-07
- Sign in with event code + name.

## v1.0.0 — 2026-12-07
- First build: backend, participant app, admin control centre, presentation screen, Railway config.
