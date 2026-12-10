// Small participant-only building blocks: countdown, race clock, hero, page header.
import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import type { RacePublicState } from '@shared/types';
import { countdownParts, fmtDuration, useNow } from '../lib/clock';
import { cx, fmtTime } from '../lib/format';

export function PageHeader({ eyebrow, title, right }: { eyebrow?: string; title: ReactNode; right?: ReactNode }) {
  return (
    <header className="flex items-end justify-between gap-3 px-5 pb-4 pt-8 safe-top">
      <div>
        {eyebrow && <div className="eyebrow mb-2">{eyebrow}</div>}
        <h1 className="display text-4xl leading-none">{title}</h1>
      </div>
      {right}
    </header>
  );
}

export function Countdown({ to, label }: { to: string; label?: string }) {
  const now = useNow(1000);
  const ms = Date.parse(to) - now;
  const p = countdownParts(ms);
  if (ms <= 0) return null;
  const cells = [
    { v: p.days, l: 'Days' },
    { v: p.hours, l: 'Hrs' },
    { v: p.minutes, l: 'Min' },
    { v: p.seconds, l: 'Sec' },
  ];
  return (
    <div>
      {label && <div className="eyebrow mb-3">{label}</div>}
      <div className="grid grid-cols-4 gap-2">
        {cells.map((c) => (
          <div key={c.l} className="rounded-2xl border border-line bg-ink-2 py-3 text-center">
            <div className="display tabular text-3xl">{String(c.v).padStart(2, '0')}</div>
            <div className="mt-1 text-[10px] font-bold uppercase tracking-[0.18em] text-mute">{c.l}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function raceRemaining(race: RacePublicState, now: number): number | null {
  if (race.status === 'PAUSED') return race.pausedRemainingMs ?? null;
  if (race.status !== 'ACTIVE' || !race.phaseEndsAt) return null;
  return Math.max(0, Date.parse(race.phaseEndsAt) - now);
}

/** Persistent, server-synced race clock. */
export function RaceClock({ race, warningMinutes = 3, compact, ownPace }: {
  race: RacePublicState; warningMinutes?: number; compact?: boolean;
  /** The team started this challenge early, so it runs on its own deadline rather than the round clock. */
  ownPace?: { round: number; deadlineAt: string } | null;
}) {
  const now = useNow(500);
  if (race.finishBy) ownPace = null; // one clock for everyone
  const rem = ownPace && race.status === 'ACTIVE' ? Math.max(0, Date.parse(ownPace.deadlineAt) - now) : raceRemaining(race, now);
  if (race.status === 'NOT_STARTED') return null;
  if (race.status === 'ENDED') {
    return <div className="rounded-2xl border border-gold/40 bg-gold/10 px-4 py-3 text-center font-bold text-gold">RACE COMPLETE</div>;
  }
  if (ownPace && race.status === 'ACTIVE') {
    const warnOwn = rem !== null && rem <= warningMinutes * 60_000;
    return (
      <div className={cx('flex items-center justify-between rounded-2xl border px-4', compact ? 'py-2' : 'py-3', warnOwn ? 'border-bad/60 bg-bad/15' : 'border-gold/40 bg-gold/10')}>
        <div>
          <div className={cx('text-[11px] font-black uppercase tracking-[0.18em]', warnOwn ? 'text-bad' : 'text-gold')}>ROUND {ownPace.round} OF {race.rounds} · AHEAD</div>
          {!compact && <div className="text-xs text-mute">Your own clock — you started early</div>}
        </div>
        <div className={cx('display tabular', compact ? 'text-2xl' : 'text-4xl', warnOwn && 'text-bad')} aria-live="off">{fmtDuration(rem ?? 0)}</div>
      </div>
    );
  }
  const transition = race.phase === 'TRANSITION' && !race.finishBy;
  const warn = rem !== null && rem <= warningMinutes * 60_000 && !transition;
  const label = race.status === 'PAUSED' ? 'PAUSED' : race.finishBy ? `FINISH BY ${fmtTime(race.phaseEndsAt).toUpperCase()}` : transition ? `MOVE TO ROUND ${race.round + 1}` : `ROUND ${race.round} OF ${race.rounds}`;
  return (
    <div className={cx('flex items-center justify-between rounded-2xl border px-4', compact ? 'py-2' : 'py-3', warn ? 'border-bad/60 bg-bad/15' : transition ? 'border-white/15 bg-white/5' : 'border-gold/40 bg-gold/10')}>
      <div>
        <div className={cx('text-[11px] font-black uppercase tracking-[0.18em]', warn ? 'text-bad' : 'text-gold')}>{label}</div>
        {!compact && <div className="text-xs text-mute">{transition ? 'Transition — get to your next spot' : race.status === 'PAUSED' ? 'Timer frozen by the organisers' : race.finishBy ? 'Time left for all challenges' : 'Time left in this challenge'}</div>}
      </div>
      <motion.div
        key={warn ? 'warn' : 'ok'}
        animate={warn ? { scale: [1, 1.04, 1] } : {}}
        transition={{ repeat: warn ? Infinity : 0, duration: 1 }}
        className={cx('display tabular', compact ? 'text-2xl' : 'text-4xl', warn && 'text-bad')}
        aria-live="off"
      >
        {rem === null ? '--:--' : fmtDuration(rem)}
      </motion.div>
    </div>
  );
}

export function Hero({ heroUrl, children }: { heroUrl: string | null; children: ReactNode }) {
  return (
    <section className="grain relative overflow-hidden">
      {heroUrl ? (
        <img src={heroUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_70%_20%,rgba(212,185,139,0.22),transparent_55%),linear-gradient(180deg,#141414,#0B0B0B)]" />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-black/30 to-ink" />
      <div className="relative">{children}</div>
    </section>
  );
}

export function InfoRow({ label, value, href }: { label: string; value: ReactNode; href?: string | null }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line py-3 last:border-0">
      <div className="text-xs font-bold uppercase tracking-[0.14em] text-mute">{label}</div>
      <div className="text-right text-sm font-semibold">{href ? <a href={href} target="_blank" rel="noreferrer" className="text-gold underline underline-offset-2">{value}</a> : value}</div>
    </div>
  );
}

export function DirectionsButton({ url, label = 'Directions' }: { url?: string | null; label?: string }) {
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-bold text-ink active:scale-[0.98]">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" /></svg>
      {label}
    </a>
  );
}
