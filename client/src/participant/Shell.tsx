// Signed-in participant shell: header, banners, bottom nav and the auto-takeovers
// (team reveal, destination unlock, results) that fire when the event moves on.
import { useEffect, useRef } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../lib/api';
import { onSocket } from '../lib/realtime';
import { stageAtLeast } from '@shared/constants';
import { AnnouncementToasts, ConnectionBanner, Loading, Button } from '../components/ui';
import { activeUploadCount } from '../lib/uploads';
import { cx } from '../lib/format';
import { useParticipantState } from './data';
import { Home } from './Home';
import { Schedule } from './Schedule';
import { RacePage } from './Race';
import { TeamPage } from './Team';
import { More } from './More';
import { RevealPage } from './Reveal';
import { DestinationPage } from './Destination';
import { DrinksPage } from './Drinks';
import { PresentationPage } from './Presentation';
import { AnnouncementsPage } from './Announcements';
import { GalleryPage, GalleryUploadFinisher } from './Gallery';
import { ResultsPage } from './Results';
import { hasSeen } from './seen';


export function Shell() {
  const st = useParticipantState();
  const qc = useQueryClient();
  const nav = useNavigate();
  const loc = useLocation();
  const prevUnlocked = useRef<boolean | null>(null);

  // Session revoked / expired → back to landing.
  useEffect(() => {
    if (st.error instanceof ApiError && st.error.status === 401) qc.invalidateQueries({ queryKey: ['auth', 'me'] });
  }, [st.error, qc]);

  const data = st.data;
  const eventId = data?.event.id;

  // Team reveal takeover — once per device, replayable by the organisers.
  useEffect(() => {
    if (!data || !eventId) return;
    if (stageAtLeast(data.event.stage, 'TEAM_REVEAL') && data.event.teamRevealAt && !hasSeen(eventId, 'reveal') && loc.pathname !== '/reveal') nav('/reveal');
  }, [data, eventId, loc.pathname, nav]);
  useEffect(() => onSocket('reveal', (p) => {
    if ((p as { replay?: boolean })?.replay !== undefined) {
      qc.invalidateQueries({ queryKey: ['p'] });
      nav('/reveal');
    }
  }), [nav, qc]);

  // Destination unlock takeover (fires on the transition, not on every load).
  useEffect(() => {
    if (!data) return;
    const u = Boolean(data.team?.destinationUnlocked);
    if (prevUnlocked.current === false && u) nav('/destination?celebrate=1');
    else if (prevUnlocked.current === null && u && eventId && !hasSeen(eventId, 'destination')) nav('/destination?celebrate=1');
    prevUnlocked.current = u;
  }, [data, eventId, nav]);

  // Results takeover.
  useEffect(() => {
    if (!data || !eventId) return;
    const r = data.event.resultsRevealed;
    if (r && !hasSeen(eventId, 'results') && loc.pathname !== '/results') nav('/results');
  }, [data, eventId, loc.pathname, nav]);

  // Warn before closing the tab mid-upload.
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (activeUploadCount() > 0) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, []);

  if (st.isLoading) return <div className="min-h-dvh bg-ink"><Loading /></div>;
  if (!data) {
    return (
      <div className="grid min-h-dvh place-items-center bg-ink px-6 text-center">
        <div className="space-y-4">
          <div className="font-semibold">Can’t reach the event server.</div>
          <div className="text-sm text-mute">{(st.error as Error)?.message}</div>
          <Button onClick={() => st.refetch()}>Try again</Button>
        </div>
      </div>
    );
  }

  const full = loc.pathname === '/reveal' || loc.pathname === '/destination' || loc.pathname === '/results';

  return (
    <div className="min-h-dvh bg-ink text-fg">
      <ConnectionBanner />
      <GalleryUploadFinisher />
      <AnnouncementToasts onOpen={() => nav('/announcements')} />
      {data.event.isTest && <div className="sticky top-0 z-40 bg-warn py-1 text-center text-[11px] font-black uppercase tracking-[0.2em] text-ink safe-top">Test event — nothing here counts</div>}
      {data.event.paused && (
        <div className="sticky top-0 z-40 border-b border-gold/30 bg-ink-2 px-4 py-3 text-center text-sm safe-top">
          <span className="font-bold text-gold">Paused.</span> {data.event.pausedMessage || 'Hold tight — Brendan and Lucy will resume shortly.'}
        </div>
      )}
      <main className={cx('mx-auto w-full max-w-xl', !full && 'pb-28')}>
        <Routes>
          <Route path="/" element={<Home st={data} />} />
          <Route path="/schedule" element={<Schedule />} />
          <Route path="/race" element={<RacePage st={data} />} />
          <Route path="/team" element={<TeamPage st={data} />} />
          <Route path="/more" element={<More st={data} />} />
          <Route path="/reveal" element={<RevealPage st={data} />} />
          <Route path="/destination" element={<DestinationPage st={data} />} />
          <Route path="/drinks" element={<DrinksPage st={data} />} />
          <Route path="/presentation" element={<PresentationPage st={data} />} />
          <Route path="/announcements" element={<AnnouncementsPage />} />
          <Route path="/gallery" element={<GalleryPage st={data} />} />
          <Route path="/results" element={<ResultsPage st={data} />} />
          <Route path="*" element={<Home st={data} />} />
        </Routes>
      </main>
      {!full && <BottomNav unread={data.unread} raceLive={data.race.status === 'ACTIVE' || data.race.status === 'PAUSED'} />}
    </div>
  );
}

function BottomNav({ unread, raceLive }: { unread: number; raceLive: boolean }) {
  const items = [
    { to: '/', label: 'Home', icon: IconHome, end: true },
    { to: '/schedule', label: 'Schedule', icon: IconClock },
    { to: '/race', label: 'Race', icon: IconFlag, dot: raceLive },
    { to: '/team', label: 'Team', icon: IconTeam },
    { to: '/more', label: 'More', icon: IconMore, badge: unread },
  ];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-ink/90 backdrop-blur-xl safe-bottom" aria-label="Main">
      <div className="mx-auto grid max-w-xl grid-cols-5">
        {items.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => cx('relative flex flex-col items-center gap-1 pb-2 pt-3 text-[10px] font-bold uppercase tracking-[0.12em]', isActive ? 'text-gold' : 'text-mute')}>
            <span className="relative">
              <i.icon />
              {i.dot && <span className="absolute -right-1 -top-0.5 h-2 w-2 animate-pulse rounded-full bg-gold" />}
              {!!i.badge && <span className="absolute -right-2.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-gold px-1 text-[9px] text-ink">{i.badge}</span>}
            </span>
            {i.label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

const svg = (d: React.ReactNode) => () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
);
const IconHome = svg(<><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h14V9.5" /></>);
const IconClock = svg(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>);
const IconFlag = svg(<><path d="M5 21V4" /><path d="M5 4h11l-2 4 2 4H5" /></>);
const IconTeam = svg(<><circle cx="9" cy="8" r="3.2" /><path d="M3 20c.6-3.4 3-5.5 6-5.5s5.4 2.1 6 5.5" /><circle cx="17" cy="9" r="2.5" /><path d="M16.5 14.6c2.3.3 3.9 2 4.5 5.4" /></>);
const IconMore = svg(<><circle cx="5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="19" cy="12" r="1.4" /></>);
