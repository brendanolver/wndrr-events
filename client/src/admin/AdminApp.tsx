// Admin control centre (/admin/*): login gate, layout, event switcher, routes.
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { stageLabel } from '../../../shared/constants';
import { APP_VERSION } from '../../../shared/version';
import { post } from '../lib/api';
import { useMe } from '../lib/auth';
import { connectRealtime, disconnectRealtime } from '../lib/realtime';
import { cx } from '../lib/format';
import { Button, ConnectionBanner, ErrorNote, Loading } from '../components/ui';
import { AdminToasts, Select, toast, useAdmin } from './common';
import Dashboard from './Dashboard';
import People from './People';
import RaceBoard from './RaceBoard';
import Content from './Content';
import Submissions from './Submissions';
import Judging from './Judging';
import Leaderboard from './Leaderboard';
import Drinks from './Drinks';
import { Announcements, GalleryAdmin } from './Comms';
import Settings from './Settings';
import { Audit, Readiness, RunSheetPage, Testing } from './Ops';
import PresentRemote from './PresentRemote';

const NAV: { to: string; label: string; group: string; badge?: 'bonus' | 'judging' }[] = [
  { to: '/admin', label: 'Live control', group: 'Event day' },
  { to: '/admin/race', label: 'Race board', group: 'Event day' },
  { to: '/admin/submissions', label: 'Submissions', group: 'Event day', badge: 'bonus' },
  { to: '/admin/judging', label: 'Judging', group: 'Event day', badge: 'judging' },
  { to: '/admin/leaderboard', label: 'Leaderboard', group: 'Event day' },
  { to: '/admin/drinks', label: 'Drinks & arrivals', group: 'Event day' },
  { to: '/admin/announcements', label: 'Announcements', group: 'Event day' },
  { to: '/admin/presentation', label: 'Presentation', group: 'Event day' },
  { to: '/admin/people', label: 'Teams & invites', group: 'Setup' },
  { to: '/admin/content', label: 'Challenges & questions', group: 'Setup' },
  { to: '/admin/settings', label: 'Settings & itinerary', group: 'Setup' },
  { to: '/admin/gallery', label: 'Gallery', group: 'Setup' },
  { to: '/admin/readiness', label: 'Readiness', group: 'Setup' },
  { to: '/admin/runsheet', label: 'Run sheet', group: 'Setup' },
  { to: '/admin/testing', label: 'Test events', group: 'Setup' },
  { to: '/admin/audit', label: 'Audit & exports', group: 'Setup' },
];

export default function AdminApp() {
  const me = useMe();
  useEffect(() => { document.title = 'WNDRR — Admin'; }, []);
  if (me.isLoading) return <div className="min-h-dvh bg-ink"><Loading /></div>;
  if (me.data?.role !== 'admin') return <Login signedInAsParticipant={me.data?.role === 'participant'} />;
  return <Shell />;
}

function Login({ signedInAsParticipant }: { signedInAsParticipant: boolean }) {
  const qc = useQueryClient();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await post('/api/auth/admin/login', { username, password });
      await qc.invalidateQueries({ queryKey: ['auth', 'me'] });
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grain grid min-h-dvh place-items-center bg-ink px-5">
      <form onSubmit={submit} className="w-full max-w-sm">
        <img src="/brand/wndrr-logo-white.png" alt="WNDRR" className="mb-10 h-9" />
        <div className="eyebrow mb-2">Control centre</div>
        <h1 className="display mb-8 text-5xl">Admin sign in</h1>
        {signedInAsParticipant && <div className="mb-4 rounded-2xl border border-warn/30 bg-warn/10 px-4 py-3 text-sm text-warn">This browser is signed in as a participant. Signing in here replaces that session.</div>}
        <label className="mb-3 block"><div className="eyebrow mb-1">Username</div><input className="field" autoComplete="username" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} /></label>
        <label className="mb-5 block"><div className="eyebrow mb-1">Password</div><input className="field" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <ErrorNote error={err} />
        <Button type="submit" className="mt-4 w-full" loading={busy} disabled={!username || !password}>Sign in</Button>
        <a href="/" className="mt-6 block text-center text-sm font-semibold text-gold underline">← Back to guest sign in</a>
        <div className="mt-4 text-center text-xs text-mute">v{APP_VERSION}</div>
      </form>
    </div>
  );
}

interface MeData { admin: { id: string; username: string; displayName: string; isJudge: boolean }; event: { id: string; name: string; isTest: boolean; isPrimary: boolean; stage: string } }
interface EventsData { events: { id: string; name: string; isTest: boolean; isPrimary: boolean; stage: string }[] }
interface Counts { outstanding: { bonusPending: number; judgingPending: number } }

function Shell() {
  const qc = useQueryClient();
  const loc = useLocation();
  const me = useAdmin<MeData>('/me', ['admin', 'state']);
  const events = useAdmin<EventsData>('/events', ['admin']);
  const counts = useAdmin<Counts>('/overview', ['admin', 'bonus', 'judging', 'leaderboard']);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    connectRealtime(qc);
    return () => disconnectRealtime();
  }, [qc]);
  useEffect(() => setMenu(false), [loc.pathname]);

  const switchEvent = async (eventId: string) => {
    try {
      await post('/api/admin/events/select', { eventId });
      connectRealtime(qc); // rejoin rooms for the newly selected event
      await qc.invalidateQueries();
      toast('Switched event');
    } catch (e) {
      toast((e as Error).message, 'bad');
    }
  };
  const logout = async (to: '/admin' | '/' = '/admin') => {
    await post('/api/auth/logout').catch(() => {});
    disconnectRealtime();
    qc.clear();
    window.location.assign(to);
  };
  const toGuest = () => { if (window.confirm('Sign out of admin and go to the guest sign in?')) void logout('/'); };

  if (me.isLoading) return <div className="min-h-dvh bg-ink"><Loading /></div>;
  if (!me.data) {
    // Selected event may have been deleted — fall back to choosing one.
    return (
      <div className="mx-auto max-w-md p-8">
        <ErrorNote error={me.error} />
        <div className="mt-4 space-y-2">
          {(events.data?.events ?? []).map((e) => <Button key={e.id} variant="dark" className="w-full" onClick={() => switchEvent(e.id)}>{e.name}{e.isTest ? ' (test)' : ''}</Button>)}
        </div>
      </div>
    );
  }
  const ev = me.data.event;
  const badge = (b?: 'bonus' | 'judging') => {
    const n = b === 'bonus' ? counts.data?.outstanding.bonusPending : b === 'judging' ? counts.data?.outstanding.judgingPending : 0;
    return n ? <span className="ml-auto rounded-full bg-gold px-2 text-[11px] font-black text-ink">{n}</span> : null;
  };
  const navList = (onDark?: boolean): ReactNode => (
    ['Event day', 'Setup'].map((g) => (
      <div key={g} className="mb-5">
        <div className="eyebrow mb-2 px-3">{g}</div>
        {NAV.filter((n) => n.group === g).map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/admin'}
            className={({ isActive }) => cx('flex items-center rounded-xl px-3 py-2 text-sm font-semibold transition', isActive ? 'bg-gold text-ink' : onDark ? 'text-fg hover:bg-white/5' : 'text-mute hover:bg-white/5 hover:text-fg')}>
            {n.label}{badge(n.badge)}
          </NavLink>
        ))}
      </div>
    ))
  );

  const sidebarHead = (
    <div className="mb-6 px-3">
      <img src="/brand/wndrr-logo-white.png" alt="WNDRR" className="mb-4 h-6" />
      <Select
        value={ev.id}
        onChange={switchEvent}
        options={(events.data?.events ?? [{ ...ev }]).map((e) => ({ value: e.id, label: `${e.name}${e.isPrimary ? ' · LIVE' : ''}${e.isTest ? ' · TEST' : ''}` }))}
        className="!text-sm"
      />
      <div className="mt-2 text-xs text-mute">{stageLabel(ev.stage)}</div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-ink">
      <ConnectionBanner />
      <AdminToasts />
      {ev.isTest && (
        <div className="sticky top-0 z-40 bg-warn px-4 py-1.5 text-center text-xs font-black uppercase tracking-[0.2em] text-ink no-print">
          Test event — {ev.name} · nothing here affects the live event
        </div>
      )}
      <div className="flex">
        <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 overflow-y-auto border-r border-line bg-ink-2/50 py-6 lg:block no-print">
          {sidebarHead}
          <nav className="px-3">{navList()}</nav>
          <div className="mt-4 border-t border-line px-6 pt-4 text-xs text-mute">
            {me.data.admin.displayName}{me.data.admin.isJudge ? ' · judge' : ''}
            <button className="ml-2 underline" onClick={() => logout()}>Sign out</button>
            <button className="mt-2 block text-gold underline" onClick={toGuest}>Sign out → guest sign in</button>
            <div className="mt-2">v{APP_VERSION}</div>
          </div>
        </aside>
        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-ink/90 px-4 py-3 backdrop-blur lg:hidden no-print">
            <button onClick={() => setMenu(true)} className="rounded-xl bg-white/10 px-3 py-2 text-sm font-bold">Menu</button>
            <div className="min-w-0 flex-1 truncate text-sm font-bold">{NAV.find((n) => n.to === loc.pathname)?.label ?? 'Admin'}</div>
            <span className="text-xs text-mute">{stageLabel(ev.stage)}</span>
          </header>
          <div className="scrollbar-none flex gap-1 overflow-x-auto border-b border-line px-3 py-2 lg:hidden no-print">
            {NAV.filter((n) => n.group === 'Event day').map((n) => (
              <NavLink key={n.to} to={n.to} end={n.to === '/admin'} className={({ isActive }) => cx('flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold', isActive ? 'bg-gold text-ink' : 'bg-white/5 text-mute')}>
                {n.label}{badge(n.badge)}
              </NavLink>
            ))}
          </div>
          <main>
            <Routes>
              <Route index element={<Dashboard />} />
              <Route path="race" element={<RaceBoard />} />
              <Route path="submissions" element={<Submissions />} />
              <Route path="judging" element={<Judging />} />
              <Route path="leaderboard" element={<Leaderboard />} />
              <Route path="drinks" element={<Drinks />} />
              <Route path="announcements" element={<Announcements />} />
              <Route path="presentation" element={<PresentRemote />} />
              <Route path="people" element={<People />} />
              <Route path="content" element={<Content />} />
              <Route path="settings" element={<Settings />} />
              <Route path="gallery" element={<GalleryAdmin />} />
              <Route path="readiness" element={<Readiness />} />
              <Route path="runsheet" element={<RunSheetPage />} />
              <Route path="testing" element={<Testing />} />
              <Route path="audit" element={<Audit />} />
              <Route path="*" element={<Dashboard />} />
            </Routes>
          </main>
        </div>
      </div>
      {menu && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/70" onClick={() => setMenu(false)} />
          <div className="absolute inset-y-0 left-0 w-72 overflow-y-auto bg-ink-2 py-6 safe-top">
            {sidebarHead}
            <nav className="px-3">{navList(true)}</nav>
            <div className="px-6 text-xs text-mute">{me.data.admin.displayName} · <button className="underline" onClick={() => logout()}>Sign out</button><button className="mt-2 block text-gold underline" onClick={toGuest}>Sign out → guest sign in</button><div className="mt-2">v{APP_VERSION}</div></div>
          </div>
        </div>
      )}
    </div>
  );
}
