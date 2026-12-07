// Team reveal takeover. Purely presentational: names shuffle, then land in the REAL teams
// returned by the server. The animation never decides or changes anything.
import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { Button, Loading } from '../components/ui';
import { celebrate } from '../components/media';
import { useReveal, type PState } from './data';
import { markSeen } from './seen';

type Phase = 'intro' | 'shuffle' | 'teams' | 'yours';

export function RevealPage({ st }: { st: PState }) {
  const q = useReveal();
  const nav = useNavigate();
  const reduce = useReducedMotion();
  const [phase, setPhase] = useState<Phase>('intro');
  const [tick, setTick] = useState(0);
  const names = useMemo(() => q.data?.names ?? [], [q.data]);
  const teams = q.data?.teams ?? [];
  const mine = teams.find((t) => t.members.some((m) => m.id === st.me.id));

  useEffect(() => {
    if (!q.data?.revealed) return;
    if (reduce) { setPhase('yours'); return; }
    const t1 = setTimeout(() => setPhase('shuffle'), 1600);
    const t2 = setTimeout(() => setPhase('teams'), 5200);
    const t3 = setTimeout(() => { setPhase('yours'); celebrate('big'); }, 5200 + teams.length * 1100 + 1200);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [q.data?.revealed, reduce, teams.length]);

  useEffect(() => {
    if (phase !== 'shuffle') return;
    const id = setInterval(() => setTick((x) => x + 1), 90);
    return () => clearInterval(id);
  }, [phase]);

  const done = () => {
    markSeen(st.event.id, 'reveal');
    nav('/team', { replace: true });
  };

  if (q.isLoading) return <div className="min-h-dvh bg-ink"><Loading /></div>;
  if (!q.data?.revealed) {
    return (
      <div className="grid min-h-dvh place-items-center bg-ink px-6 text-center">
        <div><div className="display text-4xl">Not yet.</div><div className="mt-2 text-mute">The reveal happens live. Stay close.</div><Button className="mt-6" variant="ghost" onClick={() => nav('/')}>Back home</Button></div>
      </div>
    );
  }

  const shuffled = names.map((_, i) => names[(i * 7 + tick * 3) % names.length]);

  return (
    <div className="grain relative min-h-dvh overflow-hidden bg-ink px-5 py-10 safe-top safe-bottom">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(212,185,139,0.14),transparent_65%)]" />
      <button onClick={done} className="absolute right-4 top-4 z-10 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold safe-top">Skip</button>
      <AnimatePresence mode="wait">
        {phase === 'intro' && (
          <motion.div key="intro" className="relative grid min-h-[80dvh] place-items-center text-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, scale: 1.1 }}>
            <div>
              <div className="eyebrow !text-gold">WNDRR XMAS ’26</div>
              <div className="display mt-3 text-6xl leading-[0.9]">THE<br />TEAMS.</div>
            </div>
          </motion.div>
        )}
        {phase === 'shuffle' && (
          <motion.div key="shuffle" className="relative grid min-h-[80dvh] grid-cols-3 content-center gap-2" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            {shuffled.map((n, i) => (
              <div key={i} className="rounded-xl border border-line bg-ink-2 py-3 text-center text-sm font-bold">{n}</div>
            ))}
          </motion.div>
        )}
        {(phase === 'teams' || phase === 'yours') && (
          <motion.div key="teams" className="relative space-y-4 pt-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {teams.map((t, i) => {
              const isMine = t.id === mine?.id;
              return (
                <motion.div
                  key={t.id}
                  initial={reduce ? false : { opacity: 0, y: 40, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: phase === 'yours' && isMine ? 1.02 : 1 }}
                  transition={{ delay: reduce || phase === 'yours' ? 0 : i * 1.1, type: 'spring', damping: 20 }}
                  className="rounded-[28px] border p-5"
                  style={{ borderColor: isMine && phase === 'yours' ? t.color : 'rgba(255,255,255,0.08)', background: `linear-gradient(135deg, ${t.color}22, #171717)` }}
                >
                  <div className="flex items-center justify-between">
                    <div className="display text-4xl" style={{ color: t.color }}>{t.name}</div>
                    {isMine && phase === 'yours' && <span className="rounded-full bg-gold px-3 py-1 text-[11px] font-black uppercase tracking-wider text-ink">Your team</span>}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {t.members.map((m, j) => (
                      <motion.span
                        key={m.id}
                        initial={reduce ? false : { opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: reduce || phase === 'yours' ? 0 : i * 1.1 + 0.3 + j * 0.12 }}
                        className={m.id === st.me.id ? 'rounded-full bg-white px-3 py-1 text-sm font-bold text-ink' : 'rounded-full bg-white/10 px-3 py-1 text-sm font-semibold'}
                      >
                        {m.name}
                      </motion.span>
                    ))}
                  </div>
                </motion.div>
              );
            })}
            {phase === 'yours' && (
              <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }} className="pt-4">
                {mine && <div className="mb-4 text-center text-lg">You’re on <span className="display" style={{ color: mine.color }}>{mine.name}</span>.</div>}
                <Button size="lg" className="w-full" onClick={done}>Meet your team</Button>
              </motion.div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
