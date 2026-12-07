import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Button, Card, Loading } from '../components/ui';
import { celebrate } from '../components/media';
import { fmtPoints } from '../lib/format';
import { useResults, type PState } from './data';
import { markSeen } from './seen';

export function ResultsPage({ st }: { st: PState }) {
  const q = useResults();
  const nav = useNavigate();
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);
  const results = q.data?.results ?? [];
  const winner = results.find((r) => r.rank === 1);
  const winners = results.filter((r) => r.rank === 1);
  const mineWon = winners.some((w) => w.teamId === st.me.teamId);

  useEffect(() => {
    if (!q.data?.revealed) return;
    markSeen(st.event.id, 'results');
    if (reduce) { setStep(2); return; }
    const t = [setTimeout(() => setStep(1), 1500), setTimeout(() => { setStep(2); celebrate('big'); }, 3200)];
    return () => t.forEach(clearTimeout);
  }, [q.data?.revealed, reduce, st.event.id]);

  if (q.isLoading) return <div className="min-h-dvh bg-ink"><Loading /></div>;
  if (!q.data?.revealed || !winner) {
    return (
      <div className="grid min-h-dvh place-items-center bg-ink px-6 text-center">
        <div>
          <div className="display text-4xl">Not yet.</div>
          <div className="mt-2 text-mute">The champion is announced live at lunch.</div>
          <Button className="mt-6" variant="ghost" onClick={() => nav('/')}>Back home</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="grain relative min-h-dvh overflow-hidden bg-ink safe-top safe-bottom">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(212,185,139,0.25),transparent_60%)]" />
      <button onClick={() => nav('/')} className="absolute left-4 top-4 z-10 grid h-10 w-10 place-items-center rounded-full bg-white/10 safe-top" aria-label="Close">×</button>
      <AnimatePresence mode="wait">
        {step < 2 ? (
          <motion.div key={step} className="grid min-h-dvh place-items-center px-6 text-center" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 1.1 }}>
            {step === 0 ? <div className="display text-5xl leading-[0.92]">AND YOUR<br />CHAMPION IS…</div> : <div className="display text-7xl" style={{ color: winner.color }}>{winners.map((w) => w.teamName).join(' & ')}</div>}
          </motion.div>
        ) : (
          <motion.div key="final" className="relative space-y-5 px-5 pb-12 pt-16" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }}>
            <div className="text-center">
              <div className="eyebrow !text-gold">{q.data.prize?.title ?? 'The WNDRR Cup'}</div>
              <div className="display mt-2 text-6xl leading-[0.9]" style={{ color: winner.color }}>{winners.map((w) => w.teamName).join(' & ')}</div>
              {mineWon && <div className="serif-accent mt-2 text-2xl">That’s you. Enjoy the day off.</div>}
            </div>
            {winner.selfieUrl && <img src={winner.selfieUrl} alt="" className="aspect-[4/5] w-full rounded-[28px] object-cover" style={{ boxShadow: `0 0 0 3px ${winner.color}` }} />}
            {q.data.trophyUrl && <img src={q.data.trophyUrl} alt="The WNDRR Cup" className="mx-auto h-40 object-contain" />}
            <div className="space-y-2">
              {results.map((r) => (
                <Card key={r.teamId} className={r.rank === 1 ? 'border-gold/50' : ''}>
                  <div className="flex items-center gap-4">
                    <div className="display w-8 text-3xl text-gold">{r.rank}</div>
                    <div className="flex-1">
                      <div className="display text-2xl" style={{ color: r.color }}>{r.teamName}</div>
                      <div className="text-xs text-mute">{r.members.join(' · ')}</div>
                    </div>
                    <div className="text-right">
                      <div className="display tabular text-2xl">{fmtPoints(r.totalPoints)}</div>
                      <div className="text-[10px] uppercase tracking-wider text-mute">Main {fmtPoints(r.mainPoints)} · Bonus {fmtPoints(r.bonusPoints)}</div>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
            {q.data.prize && (
              <Card className="border-gold/30">
                <div className="display text-xl text-gold">{q.data.prize.title}</div>
                <ul className="mt-2 space-y-1 text-sm">{q.data.prize.lines.map((l) => <li key={l}>+ {l}</li>)}</ul>
                {q.data.prize.footnote && <div className="mt-2 text-xs text-mute">{q.data.prize.footnote}</div>}
              </Card>
            )}
            <Button variant="ghost" className="w-full" onClick={() => nav('/')}>Back to home</Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
