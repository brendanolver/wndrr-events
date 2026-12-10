import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Card, ErrorNote, Loading, Pill } from '../components/ui';
import { celebrate } from '../components/media';
import { post } from '../lib/api';
import { fmtTime } from '../lib/format';
import { useDestination, type PState } from './data';
import { DirectionsButton } from './bits';
import { markSeen } from './seen';

const ETAS = ['5 min', '10 min', '15 min', '20 min', '30 min'];

export function DestinationPage({ st }: { st: PState }) {
  const q = useDestination();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const reduce = useReducedMotion();
  const celebrateMode = params.get('celebrate') === '1';
  const [step, setStep] = useState(celebrateMode && !reduce ? 0 : 3);
  const [eta, setEta] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const d = q.data;

  useEffect(() => {
    if (!d?.unlocked) return;
    markSeen(st.event.id, 'destination');
    if (step >= 3) return;
    const timers = [setTimeout(() => setStep(1), 1400), setTimeout(() => setStep(2), 2900), setTimeout(() => { setStep(3); celebrate('big'); }, 4600)];
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d?.unlocked]);

  if (q.isLoading) return <div className="min-h-dvh bg-ink"><Loading /></div>;

  if (!d?.unlocked) {
    return (
      <div className="grain grid min-h-dvh place-items-center bg-ink px-6 text-center">
        <div>
          <div className="text-5xl">🔒</div>
          <div className="display mt-4 text-4xl">Secret destination</div>
          <div className="mt-2 text-mute">Unlocks when your team finishes the race.</div>
          <Button className="mt-8" variant="ghost" onClick={() => nav('/')}>Back home</Button>
        </div>
      </div>
    );
  }

  const onOurWay = async () => {
    setBusy(true);
    setErr(null);
    try {
      await post('/api/p/destination/on-our-way', { eta: eta || undefined });
      qc.invalidateQueries({ queryKey: ['p'] });
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grain relative min-h-dvh overflow-hidden bg-ink safe-top safe-bottom">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(212,185,139,0.2),transparent_60%)]" />
      <button onClick={() => nav('/')} className="absolute left-4 top-4 z-10 grid h-10 w-10 place-items-center rounded-full bg-white/10 safe-top" aria-label="Close">×</button>
      <AnimatePresence mode="wait">
        {step < 3 ? (
          <motion.div key={step} className="grid min-h-dvh w-full place-items-center px-6 text-center" initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 1.08 }} transition={{ duration: 0.5 }}>
            {step === 0 && <div className="display w-full max-w-full text-[clamp(2.25rem,12vw,3.75rem)] leading-[0.9] [overflow-wrap:anywhere]">{d.headline ?? 'MISSION COMPLETE.'}</div>}
            {step === 1 && <div className="display w-full max-w-full text-[clamp(1.75rem,9vw,2.25rem)] leading-[0.95] text-gold [overflow-wrap:anywhere]">{d.subheadline ?? 'SECRET DESTINATION UNLOCKED.'}</div>}
            {step === 2 && <div className="serif-accent text-3xl">{d.message}</div>}
          </motion.div>
        ) : (
          <motion.div key="final" className="relative space-y-5 px-5 pb-10 pt-16" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }}>
            <div className="eyebrow !text-gold">{d.subheadline ?? 'Secret destination unlocked'}</div>
            <div>
              <div className="display text-6xl leading-[0.88]">{d.name}</div>
              {d.subtitle && <div className="display mt-2 text-xl text-gold">{d.subtitle}</div>}
            </div>
            {d.photoUrl && <img src={d.photoUrl} alt="" className="aspect-[4/3] w-full rounded-[28px] object-cover" />}
            {d.message && <div className="serif-accent text-2xl">{d.message}</div>}
            <Card>
              {d.address && <div className="font-semibold">{d.address}</div>}
              {d.lunchTime && <div className="mt-1 text-sm text-mute">Lunch from {d.lunchTime}</div>}
              <div className="mt-4"><DirectionsButton url={d.directionsUrl} label="Take me there" /></div>
            </Card>

            <Card>
              <div className="flex items-center justify-between">
                <div className="font-bold">On our way</div>
                {d.arrivedAt ? <Pill tone="ok">Arrived</Pill> : d.onOurWayAt ? <Pill tone="gold">En route</Pill> : null}
              </div>
              {d.onOurWayAt ? (
                <div className="mt-2 text-sm text-mute">Confirmed at {fmtTime(d.onOurWayAt)}{d.eta ? ` · ETA ${d.eta}` : ''}. Brendan and Lucy can see you’re coming.</div>
              ) : st.me.isCaptain ? (
                <>
                  <div className="mt-1 text-sm text-mute">Let the organisers know you’re heading over.</div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {ETAS.map((x) => (
                      <button key={x} onClick={() => setEta(x === eta ? '' : x)} className={x === eta ? 'rounded-full bg-gold px-3 py-1.5 text-sm font-bold text-ink' : 'rounded-full bg-white/10 px-3 py-1.5 text-sm font-semibold'}>{x}</button>
                    ))}
                  </div>
                  <ErrorNote error={err} />
                  <Button className="mt-4 w-full" loading={busy} onClick={onOurWay}>We’re on our way</Button>
                </>
              ) : (
                <div className="mt-2 text-sm text-mute">Your captain confirms when you’re heading over.</div>
              )}
            </Card>

            {st.drinks.enabled && (
              <Link to="/drinks" className="block">
                <Card className="border-gold/40 bg-gradient-to-br from-ink-2 to-[#1d1a14]">
                  <div className="eyebrow !text-gold">{d.drinksInfo ? 'First round' : 'Drinks'}</div>
                  <div className="display mt-1 text-2xl">{st.drinks.ordered ? 'Your drink is ordered ✓' : 'Pre-order your first drink →'}</div>
                  <div className="mt-1 text-sm font-semibold text-gold">Everyone orders their own drink on their own phone.</div>
                  {d.drinksInfo && <div className="mt-1 text-sm text-mute">{d.drinksInfo}</div>}
                </Card>
              </Link>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
