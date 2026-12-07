// Full-screen 16:9 presentation display (TV/projector). Admin session required.
// Screens: home (headline + countdown/race clock + progress, never points), reveal (team reveal
// animation built from the REAL stored allocations), lunch (slides from server/presentation.ts).
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { EventSettings, RacePublicState } from '../../../shared/types';
import { stageAtLeast, stageLabel } from '../../../shared/constants';
import { put } from '../lib/api';
import { useMe } from '../lib/auth';
import { countdownParts, fmtDuration, useNow } from '../lib/clock';
import { connectRealtime, onSocket } from '../lib/realtime';
import { Loading } from '../components/ui';
import { celebrate } from '../components/media';
import { useAdmin } from '../admin/common';
import { SlideView, type PresentationData } from './slides';

const W = 1920;
const H = 1080;

/** Fixed 1920×1080 canvas scaled to fit any screen. */
function Stage({ children }: { children: ReactNode }) {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / W, window.innerHeight / H));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  return (
    <div className="fixed inset-0 overflow-hidden bg-black">
      <div
        className="grain absolute left-1/2 top-1/2 overflow-hidden bg-ink text-fg"
        style={{ width: W, height: H, transform: `translate(-50%, -50%) scale(${scale})`, transformOrigin: 'center' }}
      >
        {children}
      </div>
    </div>
  );
}

interface SettingsData { settings: EventSettings; media: { logoUrl: string | null; heroUrl: string | null; trophyUrl: string | null }; event: { name: string; startsAt: string } }
interface OverviewLite {
  event: { stage: string; startsAt: string; teamRevealAt: string | null; isTest: boolean; name: string };
  race: RacePublicState;
  teams: { id: string; name: string; color: string; selfieUrl: string | null; completed: number }[];
}
interface TeamsLite { teams: { id: string; name: string; color: string; tagline: string | null; captainId: string | null; selfieUrl: string | null }[]; participants: { id: string; name: string; teamId: string | null; active: boolean }[] }

export default function PresentScreen() {
  const me = useMe();
  const qc = useQueryClient();
  const isAdmin = me.data?.role === 'admin';
  useEffect(() => {
    if (!isAdmin) return;
    connectRealtime(qc);
    document.title = 'WNDRR — Presentation';
  }, [isAdmin, qc]);

  if (me.isLoading) return <div className="min-h-dvh bg-ink"><Loading /></div>;
  if (!isAdmin) {
    return (
      <div className="grid min-h-dvh place-items-center bg-ink p-8 text-center">
        <div>
          <img src="/brand/wndrr-logo-white.png" alt="WNDRR" className="mx-auto mb-8 h-10" />
          <div className="display text-4xl">Presentation screen</div>
          <p className="mt-3 text-mute">Sign in as Brendan or Lucy on this device first.</p>
          <a href="/admin" className="mt-6 inline-block rounded-full bg-gold px-6 py-3 font-bold text-ink">Admin sign in</a>
        </div>
      </div>
    );
  }
  return <Presenter />;
}

function Presenter() {
  const qc = useQueryClient();
  const pres = useAdmin<PresentationData>('/presentation', ['presentation', 'leaderboard', 'submissions', 'gallery']);
  const settings = useAdmin<SettingsData>('/settings', ['settings']);
  const ov = useAdmin<OverviewLite>('/overview', ['admin', 'race', 'tracker', 'state', 'team'], { refetchInterval: 30_000 });
  const teams = useAdmin<TeamsLite>('/teams', ['teams', 'team']);
  const [cursor, setCursor] = useState(true);

  // Direct socket pushes → refetch immediately.
  useEffect(() => {
    const offs = [
      onSocket('presentation', () => qc.invalidateQueries({ queryKey: ['admin', '/presentation'] })),
      onSocket('reveal', () => { qc.invalidateQueries({ queryKey: ['admin', '/presentation'] }); qc.invalidateQueries({ queryKey: ['admin', '/overview'] }); qc.invalidateQueries({ queryKey: ['admin', '/teams'] }); }),
      onSocket('stage', () => qc.invalidateQueries({ queryKey: ['admin', '/overview'] })),
      onSocket('race', () => qc.invalidateQueries({ queryKey: ['admin', '/overview'] })),
    ];
    return () => offs.forEach((f) => f());
  }, [qc]);

  // Keyboard: ←/→ slides, F fullscreen.
  const state = pres.data?.state;
  const slides = pres.data?.slides ?? [];
  const slideIdx = Math.min(state?.slide ?? 0, Math.max(0, slides.length - 1));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'f' || e.key === 'F') {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else document.documentElement.requestFullscreen().catch(() => {});
      }
      if ((e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') && slides.length) {
        e.preventDefault();
        put('/api/admin/presentation', { screen: 'lunch', slide: Math.min(slides.length - 1, slideIdx + 1) }).catch(() => {});
      }
      if ((e.key === 'ArrowLeft' || e.key === 'PageUp') && slides.length) {
        e.preventDefault();
        put('/api/admin/presentation', { screen: 'lunch', slide: Math.max(0, slideIdx - 1) }).catch(() => {});
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [slides.length, slideIdx]);

  // Hide the cursor when idle.
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const move = () => {
      setCursor(true);
      clearTimeout(idle.current);
      idle.current = setTimeout(() => setCursor(false), 2500);
    };
    move();
    window.addEventListener('mousemove', move);
    return () => { window.removeEventListener('mousemove', move); clearTimeout(idle.current); };
  }, []);

  if (!pres.data || !settings.data || !ov.data) return <div className="min-h-dvh bg-ink"><Loading label="Loading presentation…" /></div>;
  const screen = state?.screen ?? 'home';
  const logoUrl = settings.data.media.logoUrl ?? '/brand/wndrr-logo-white.png';
  const revealed = stageAtLeast(ov.data.event.stage, 'TEAM_REVEAL');

  return (
    <div style={{ cursor: cursor ? 'default' : 'none' }}>
      <Stage>
        {ov.data.event.isTest && <div className="absolute right-6 top-6 z-50 rounded-full bg-warn px-4 py-1.5 text-sm font-black text-ink">TEST EVENT</div>}
        <AnimatePresence mode="wait">
          {screen === 'home' && (
            <motion.div key="home" className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <HomeScreen s={settings.data} ov={ov.data} logoUrl={logoUrl} />
            </motion.div>
          )}
          {screen === 'reveal' && (
            <motion.div key={`reveal-${state?.revealNonce ?? 0}`} className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              {revealed && teams.data ? <RevealScreen data={teams.data} logoUrl={logoUrl} /> : <Holding logoUrl={logoUrl} line="Teams revealed soon." />}
            </motion.div>
          )}
          {screen === 'lunch' && slides[slideIdx] && (
            <motion.div key={`slide-${slideIdx}-${slides[slideIdx].type}`} className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.45 }}>
              <SlideView slide={slides[slideIdx]} logoUrl={logoUrl} trophyFallback={settings.data.media.trophyUrl} />
              <div className="absolute bottom-6 right-8 text-sm tabular text-white/25">{slideIdx + 1}/{slides.length}</div>
            </motion.div>
          )}
        </AnimatePresence>
      </Stage>
    </div>
  );
}

function Holding({ logoUrl, line }: { logoUrl: string; line: string }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center">
      <img src={logoUrl} alt="WNDRR" className="h-20" />
      <div className="serif-accent mt-10 text-6xl text-gold">{line}</div>
    </div>
  );
}

// ───────────────────────── Home ─────────────────────────

function HomeScreen({ s, ov, logoUrl }: { s: SettingsData; ov: OverviewLite; logoUrl: string }) {
  const now = useNow(1000);
  const st = s.settings;
  const race = ov.race;
  const startsIn = Date.parse(ov.event.startsAt) - now;
  const raceLeft = race.status === 'PAUSED' ? race.pausedRemainingMs : race.status === 'ACTIVE' && race.phaseEndsAt ? Math.max(0, Date.parse(race.phaseEndsAt) - now) : null;
  const showTracker = stageAtLeast(ov.event.stage, 'RACE_ACTIVE') && race.status !== 'NOT_STARTED';
  const cd = countdownParts(startsIn);
  return (
    <div className="absolute inset-0">
      {s.media.heroUrl && (
        <>
          <img src={s.media.heroUrl} alt="" className="absolute inset-0 h-full w-full object-cover opacity-45" />
          <div className="absolute inset-0 bg-gradient-to-r from-ink via-ink/80 to-ink/20" />
        </>
      )}
      <div className="relative flex h-full flex-col justify-between px-28 py-20">
        <img src={logoUrl} alt="WNDRR" className="h-14 w-auto self-start" />
        <div className="grid grid-cols-[1.2fr_1fr] items-end gap-16">
          <div>
            {st.headlineLines.map((l, i) => <div key={i} className="display text-[210px]">{l}</div>)}
            <div className="mt-8 text-4xl font-bold tracking-[0.2em] text-gold">{st.dateLine}</div>
            <div className="serif-accent mt-4 text-5xl text-mute">{st.tagline}</div>
          </div>
          <div className="pb-4">
            {raceLeft !== null ? (
              <div>
                <div className="eyebrow !text-2xl">{race.status === 'PAUSED' ? 'Paused' : race.phase === 'TRANSITION' ? `Next round in` : `Round ${race.round} of ${race.rounds}`}</div>
                <div className={`mt-2 text-[180px] font-black leading-none tabular ${race.status === 'PAUSED' ? 'text-warn' : ''}`}>{fmtDuration(raceLeft)}</div>
              </div>
            ) : race.status === 'ENDED' ? (
              <div className="display text-8xl text-gold">Race complete.</div>
            ) : startsIn > 0 ? (
              <div>
                <div className="eyebrow !text-2xl">Starts in</div>
                <div className="mt-4 flex gap-8 tabular">
                  {[['days', cd.days], ['hrs', cd.hours], ['min', cd.minutes], ['sec', cd.seconds]].filter(([k, v]) => k !== 'days' || (v as number) > 0).map(([k, v]) => (
                    <div key={k as string}><div className="text-[120px] font-black leading-none">{String(v).padStart(2, '0')}</div><div className="eyebrow mt-2 !text-xl">{k}</div></div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="display text-7xl text-gold">{stageLabel(ov.event.stage)}</div>
            )}
          </div>
        </div>
        {showTracker ? (
          <div className="grid grid-cols-3 gap-10">
            {ov.teams.map((t) => (
              <div key={t.id}>
                <div className="flex items-center gap-4">
                  {t.selfieUrl ? <img src={t.selfieUrl} alt="" className="h-16 w-16 rounded-2xl object-cover" style={{ boxShadow: `0 0 0 3px ${t.color}` }} /> : <div className="h-16 w-16 rounded-2xl" style={{ background: t.color }} />}
                  <div className="display text-5xl" style={{ color: t.color }}>{t.name}</div>
                  <div className="ml-auto text-3xl font-black tabular">{t.completed}/{race.rounds}</div>
                </div>
                <div className="mt-4 flex gap-2">
                  {Array.from({ length: race.rounds }, (_, i) => (
                    <motion.div key={i} className="h-4 flex-1 rounded-full" animate={{ background: i < t.completed ? t.color : 'rgba(255,255,255,0.1)' }} transition={{ duration: 0.8 }} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-2xl text-mute">{st.meetingLocation.name} · {st.meetingLocation.address.split('\n')[0]}</div>
        )}
      </div>
    </div>
  );
}

// ───────────────────────── Team reveal ─────────────────────────

/** Deterministic shuffle (presentational order only — allocations come from the server untouched). */
function seededOrder<T>(arr: T[], seed: number): T[] {
  const a = [...arr];
  let x = seed || 1;
  const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function RevealScreen({ data, logoUrl }: { data: TeamsLite; logoUrl: string }) {
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const people = useMemo(() => data.participants.filter((p) => p.active && p.teamId), [data]);
  const order = useMemo(() => seededOrder(people, Date.now() % 100000), [people]);
  const [phase, setPhase] = useState<'intro' | 'shuffle' | 'deal' | 'done'>(reduced ? 'done' : 'intro');
  const [placed, setPlaced] = useState(reduced ? order.length : 0);
  const [flicker, setFlicker] = useState(0);

  useEffect(() => {
    if (reduced) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    timers.push(setTimeout(() => setPhase('shuffle'), 2200));
    timers.push(setTimeout(() => setPhase('deal'), 5200));
    return () => timers.forEach(clearTimeout);
  }, [reduced]);
  useEffect(() => {
    if (phase !== 'shuffle') return;
    const id = setInterval(() => setFlicker((f) => f + 1), 90);
    return () => clearInterval(id);
  }, [phase]);
  useEffect(() => {
    if (phase !== 'deal') return;
    if (placed >= order.length) {
      const t = setTimeout(() => setPhase('done'), 900);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setPlaced((n) => n + 1), placed === 0 ? 400 : 1300);
    return () => clearTimeout(t);
  }, [phase, placed, order.length]);
  useEffect(() => {
    if (phase === 'done' && !reduced) celebrate('big');
  }, [phase, reduced]);

  const current = phase === 'deal' && placed < order.length ? order[placed] : null;
  const placedIds = new Set(order.slice(0, placed).map((p) => p.id));

  return (
    <div className="absolute inset-0 px-20 py-16">
      <div className="flex items-center justify-between">
        <img src={logoUrl} alt="WNDRR" className="h-12" />
        <div className="eyebrow !text-xl">The teams</div>
      </div>
      <LayoutGroup>
        <div className="mt-10 grid h-[760px] grid-cols-3 gap-10">
          {data.teams.map((t) => {
            const members = order.filter((p) => p.teamId === t.id && placedIds.has(p.id));
            const full = phase === 'done';
            return (
              <div key={t.id} className="flex flex-col rounded-[40px] border-2 p-10 transition-colors duration-700" style={{ borderColor: full ? t.color : 'rgba(255,255,255,0.08)', background: full ? `${t.color}14` : 'rgba(255,255,255,0.02)' }}>
                <motion.div className="display text-8xl" style={{ color: t.color }} initial={false} animate={{ opacity: phase === 'intro' ? 0.25 : 1 }}>{t.name}</motion.div>
                {t.tagline && full && <div className="serif-accent mt-3 text-3xl text-mute">{t.tagline}</div>}
                <ul className="mt-10 space-y-4">
                  {members.map((p) => (
                    <motion.li key={p.id} layoutId={`p-${p.id}`} transition={{ type: 'spring', damping: 22, stiffness: 140 }} className="text-6xl font-black">{p.name}</motion.li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
        <div className="pointer-events-none absolute inset-x-0 top-[44%] flex justify-center">
          <AnimatePresence>
            {phase === 'intro' && (
              <motion.div key="intro" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="rounded-[40px] bg-ink/95 px-20 py-12 text-center shadow-2xl">
                <div className="display text-[150px]">Three teams.</div>
                <div className="serif-accent text-6xl text-gold">Fifteen names. One shot.</div>
              </motion.div>
            )}
            {phase === 'shuffle' && (
              <motion.div key="shuffle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="rounded-[40px] bg-ink/95 px-24 py-12 text-center shadow-2xl">
                <div className="display text-[160px] tabular">{people[flicker % Math.max(1, people.length)]?.name}</div>
              </motion.div>
            )}
            {current && (
              <motion.div key={current.id} layoutId={`p-${current.id}`} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: 'spring', damping: 20, stiffness: 160 }}
                className="rounded-[40px] bg-ink/95 px-24 py-12 text-[150px] font-black shadow-2xl">
                {current.name}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </LayoutGroup>
    </div>
  );
}
