import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { stageAtLeast } from '@shared/constants';
import { Card, Pill, SectionTitle } from '../components/ui';
import { fmtAgo, fmtTime } from '../lib/format';
import { useNow } from '../lib/clock';
import { useHome, type PState } from './data';
import { Countdown, DirectionsButton, Hero } from './bits';
import { LiveRaceClock, finishLabel } from './Race';

export function Home({ st }: { st: PState }) {
  const home = useHome();
  const e = st.event;
  const pre = !stageAtLeast(e.stage, 'TEAM_REVEAL');
  const now = useNow(30_000);
  const upcoming = (home.data?.itinerary ?? []).filter((i) => !i.endsAt || Date.parse(i.endsAt) > now).slice(0, 3);

  return (
    <div>
      <Hero heroUrl={e.heroUrl}>
        <div className="flex min-h-[64dvh] flex-col justify-between px-5 pb-8 pt-6 safe-top">
          <div className="flex items-center justify-between">
            <img src={e.logoUrl} alt="WNDRR" className="h-5 w-auto" />
            <Pill tone="mute">Hi {st.me.name}</Pill>
          </div>
          <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: [0.2, 0.8, 0.2, 1] }}>
            {e.headlineLines.map((l, i) => (
              <div key={i} className={i === 1 ? 'display text-[17vw] leading-[0.86] text-gold sm:text-[88px]' : 'display text-[17vw] leading-[0.86] sm:text-[88px]'}>{l}</div>
            ))}
            <div className="mt-5 text-xs font-bold tracking-[0.24em] text-fg/80">{e.dateLine}</div>
            <div className="serif-accent mt-2 text-[26px] leading-tight">{e.tagline}</div>
          </motion.div>
        </div>
      </Hero>

      <div className="space-y-5 px-5">
        <NextUp st={st} />

        {(home.data?.announcements.length ?? 0) > 0 && (
          <section>
            <SectionTitle eyebrow="Announcements" action={<Link to="/announcements" className="text-xs font-semibold text-gold">All</Link>} />
            <div className="space-y-2">
              {home.data!.announcements.map((a) => (
                <Card key={a.id} className={a.read ? '' : 'border-gold/40'}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="font-bold">{a.title}</div>
                    <div className="shrink-0 text-[11px] text-mute">{fmtAgo(a.createdAt)}</div>
                  </div>
                  {a.body && <div className="mt-1 whitespace-pre-line text-sm text-mute">{a.body}</div>}
                </Card>
              ))}
            </div>
          </section>
        )}

        {pre && (
          <section>
            <SectionTitle eyebrow="Before you arrive" />
            <Card className="!p-0">
              {e.reminders.map((r) => (
                <div key={r.label} className="flex gap-4 border-b border-line px-5 py-4 last:border-0">
                  <div className="w-20 shrink-0 text-[11px] font-black uppercase tracking-[0.16em] text-gold">{r.label}</div>
                  <div className="text-sm font-medium">{r.value}</div>
                </div>
              ))}
            </Card>
          </section>
        )}

        {!stageAtLeast(e.stage, 'RACE_COMPLETED') && (
          <section>
            <SectionTitle eyebrow="Meeting point" />
            <Card>
              <div className="text-lg font-bold">{e.meetingLocation.name}</div>
              <div className="mt-1 text-sm text-mute">{e.meetingLocation.address}</div>
              <div className="mt-4"><DirectionsButton url={e.meetingLocation.directionsUrl} /></div>
            </Card>
          </section>
        )}

        {upcoming.length > 0 && (
          <section>
            <SectionTitle eyebrow="Coming up" action={<Link to="/schedule" className="text-xs font-semibold text-gold">Full schedule</Link>} />
            <Card className="!p-0">
              {upcoming.map((i) => (
                <div key={i.id} className="flex gap-4 border-b border-line px-5 py-4 last:border-0">
                  <div className="w-16 shrink-0 text-sm font-bold tabular text-gold">{i.timeLabel ?? fmtTime(i.startsAt)}</div>
                  <div>
                    <div className="font-semibold">{i.title}</div>
                    {i.locationName && <div className="text-xs text-mute">{i.masked ? '🔒 ' : ''}{i.locationName}</div>}
                  </div>
                </div>
              ))}
            </Card>
          </section>
        )}

        <section>
          <SectionTitle eyebrow="What’s at stake" />
          <Card className="relative overflow-hidden border-gold/30">
            <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-gold/10 blur-2xl" />
            {e.trophyUrl && <img src={e.trophyUrl} alt="" className="mb-4 h-32 w-full rounded-2xl object-cover" />}
            <div className="display text-2xl text-gold">{e.prize.title}</div>
            <ul className="mt-3 space-y-1">
              {e.prize.lines.map((l) => <li key={l} className="font-semibold">+ {l}</li>)}
            </ul>
            {e.prize.footnote && <div className="mt-3 text-xs text-mute">{e.prize.footnote}</div>}
          </Card>
        </section>
      </div>
    </div>
  );
}

function NextUp({ st }: { st: PState }) {
  const e = st.event;
  const s = e.stage;
  const team = st.team;
  const card = (eyebrow: string, title: string, body?: string, to?: string, cta?: string, extra?: React.ReactNode) => (
    <Card className="border-gold/40 bg-gradient-to-br from-ink-2 to-[#1d1a14]">
      <div className="eyebrow !text-gold">{eyebrow}</div>
      <div className="display mt-2 text-3xl leading-none">{title}</div>
      {body && <div className="mt-2 text-sm text-mute">{body}</div>}
      {extra && <div className="mt-4">{extra}</div>}
      {to && cta && <Link to={to} className="mt-5 flex h-12 items-center justify-center rounded-full bg-gold font-bold text-ink active:scale-[0.98]">{cta}</Link>}
    </Card>
  );

  if (!stageAtLeast(s, 'TEAM_REVEAL')) {
    return card('Pre-event', 'See you Friday.', 'Arrival 10:30am sharp at WNDRR HQ. Teams are revealed when everyone’s there.', undefined, undefined, <Countdown to={e.startsAt} label="Countdown" />);
  }
  if (!team) return card('Teams', 'Teams incoming.', 'Hang tight — your team appears here in a moment.');
  if (s === 'TEAM_REVEAL' || s === 'CAPTAIN_SELECTION') {
    if (!team.captainId) return card(`Team ${team.name}`, 'Choose your captain.', 'One person runs the phone for submissions. Decide together, then confirm.', '/team', 'Pick captain');
    return card(`Team ${team.name}`, 'Captain locked in.', 'Next up: your team selfie.', '/team', 'See your team');
  }
  if (s === 'TEAM_SELFIE') {
    if (!team.hasSelfie) return card('Team selfie', 'Strike a pose.', st.me.isCaptain ? 'You’re captain — take the team selfie and upload it.' : 'Your captain uploads the team selfie.', '/team', st.me.isCaptain ? 'Take team selfie' : 'View team');
    return card('Team selfie', 'Looking good.', 'Race briefing starts shortly.', '/team', 'View team');
  }
  if (s === 'RACE_BRIEFING' || (s === 'RACE_ACTIVE' && st.race.status === 'NOT_STARTED')) {
    return card('The Amazing Race', 'Briefing time.', e.race.finishBy ? `${e.race.rounds} challenges at your own pace · all done by ${finishLabel(e.race.finishBy)} · plus bonus points all race long.` : `${e.race.rounds} challenges · ${e.race.challengeMinutes} minutes each · plus bonus points all race long.`, '/race', 'Open the race');
  }
  if (st.race.status === 'ACTIVE' || st.race.status === 'PAUSED') {
    return card('Race live', 'Go go go.', undefined, '/race', 'Open challenges', <LiveRaceClock st={st} />);
  }
  if (!stageAtLeast(s, 'LUNCH_PRESENTATION')) {
    if (team.destinationUnlocked) {
      return card('Mission complete', 'Secret destination unlocked.', team.onOurWay ? 'You’re on your way — see you there.' : 'Head there now.', '/destination', 'Show me where', st.drinks.enabled && !st.drinks.ordered && !st.drinks.locked ? <Link to="/drinks" className="text-sm font-semibold text-gold underline">Order your own first drink on your phone →</Link> : null);
    }
    return card('Race complete', 'Nice work.', 'Hold tight — your next destination unlocks shortly.');
  }
  const deckLink = st.deck?.open ? <Link to="/presentation" className="text-sm font-semibold text-gold underline">Watch the presentation on your phone →</Link> : null;
  if (!e.resultsRevealed) return card('Lunch', 'Eyes on the screen.', 'Every team’s work gets shown before the winner is crowned.', st.deck?.open ? '/presentation' : undefined, st.deck?.open ? 'Watch on your phone' : undefined);
  if (!stageAtLeast(s, 'YACHT_CRUISE')) return card('Results', 'The champion is crowned.', undefined, '/results', 'See results', deckLink);
  if (s === 'YACHT_CRUISE') return card('Next stop', 'All aboard.', 'Queen Royal Yacht Charter — 88 NewQuay Promenade, Docklands. DJ Gaz Kempster is on board.', '/schedule', 'Schedule');
  return card('That’s a wrap', 'What a day.', 'Relive it in the gallery.', '/gallery', 'Open gallery');
}
