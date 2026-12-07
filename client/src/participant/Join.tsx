// Sign-in: event code → pick your name → confirm. Shown at "/" when signed out, and at
// "/join/<slug>" for a specific (e.g. rehearsal) event even when signed in elsewhere.
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Confirm, ErrorNote } from '../components/ui';
import { post } from '../lib/api';
import { cx } from '../lib/format';

interface Person { id: string; name: string; taken: boolean }

export function Join({ slug, signedInAs }: { slug?: string; signedInAs?: string | null }) {
  const loc = useLocation();
  const nav = useNavigate();
  const qc = useQueryClient();
  const params = new URLSearchParams(loc.search);
  const invalidInvite = params.get('invite') === 'invalid';
  const [code, setCode] = useState(params.get('code') ?? sessionStorage.getItem('wndrr:code') ?? '');
  const [people, setPeople] = useState<Person[] | null>(null);
  const [eventName, setEventName] = useState<{ name: string; isTest: boolean } | null>(null);
  const [pick, setPick] = useState<Person | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [joinErr, setJoinErr] = useState<unknown>(null);
  const autoTried = useRef(false);

  const check = async (c = code) => {
    if (!c.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await post<{ event: { name: string; isTest: boolean }; people: Person[] }>('/api/join/check', { slug, code: c });
      sessionStorage.setItem('wndrr:code', c);
      setPeople(r.people);
      setEventName(r.event);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  // A code in the link (?code=…) skips straight to the name list.
  useEffect(() => {
    if (!autoTried.current && params.get('code')) {
      autoTried.current = true;
      check(params.get('code')!);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const join = async () => {
    if (!pick) return;
    setBusy(true);
    setJoinErr(null);
    try {
      await post('/api/join', { slug, code, participantId: pick.id });
      setPick(null);
      qc.clear();
      await qc.invalidateQueries({ queryKey: ['auth', 'me'] });
      nav('/', { replace: true });
      if (signedInAs) window.location.replace('/'); // switching person/event: full reload resets realtime rooms
    } catch (e) {
      setJoinErr(e);
      check(); // refresh who's taken
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grain relative flex min-h-dvh flex-col justify-between overflow-hidden bg-ink px-6 py-10 safe-top safe-bottom">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(212,185,139,0.12),transparent_60%)]" />
      <img src="/brand/wndrr-logo-white.png" alt="WNDRR" className="relative h-6 w-auto self-start" />

      <div className="relative my-8">
        <div className="display text-[16vw] leading-[0.86] sm:text-7xl">WNDRR.</div>
        <div className="display text-[16vw] leading-[0.86] text-gold sm:text-7xl">XMAS ’26</div>
        <div className="mt-5 text-sm font-semibold tracking-[0.2em] text-mute">11.12.26 — MELBOURNE</div>
        <div className="serif-accent mt-2 text-2xl">One crew. Three teams. One champion.</div>
      </div>

      <div className="relative space-y-4">
        {invalidInvite && !people && (
          <div className="rounded-2xl border border-bad/30 bg-bad/10 p-4 text-sm">
            <div className="font-bold text-bad">That invite link isn’t working.</div>
            <div className="mt-1 text-mute">No stress — sign in with the event code instead.</div>
          </div>
        )}
        {signedInAs && (
          <div className="rounded-2xl border border-gold/30 bg-gold/10 p-4 text-sm">
            You’re signed in as <span className="font-bold">{signedInAs}</span>. Signing in here switches this phone over.
          </div>
        )}

        <AnimatePresence mode="wait">
          {!people ? (
            <motion.form key="code" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-3" onSubmit={(e) => { e.preventDefault(); check(); }}>
              <label className="eyebrow block" htmlFor="code">Event code</label>
              <input
                id="code"
                className="field text-center text-2xl font-black uppercase tracking-[0.3em]"
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                placeholder="CODE"
                maxLength={40}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <ErrorNote error={err} />
              <Button size="lg" className="w-full" type="submit" disabled={!code.trim()} loading={busy}>Continue</Button>
              <div className="text-center text-xs text-mute">The code is on the sign at WNDRR HQ — or ask Brendan or Lucy.</div>
            </motion.form>
          ) : (
            <motion.div key="names" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="space-y-3">
              <div className="flex items-end justify-between">
                <div>
                  <div className="eyebrow">Who are you?</div>
                  {eventName?.isTest && <div className="mt-1 text-xs font-bold text-warn">{eventName.name}</div>}
                </div>
                <button className="text-xs text-mute underline" onClick={() => { setPeople(null); setErr(null); }}>Change code</button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {people.map((p) => (
                  <button
                    key={p.id}
                    disabled={p.taken}
                    onClick={() => { setJoinErr(null); setPick(p); }}
                    className={cx('rounded-2xl border px-2 py-4 text-center font-bold transition active:scale-[0.97]', p.taken ? 'border-line bg-ink-2/40 text-mute/60' : 'border-line bg-ink-2 hover:border-gold/60')}
                  >
                    {p.name}
                    {p.taken && <span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-wider">Signed in</span>}
                  </button>
                ))}
              </div>
              <div className="text-center text-xs text-mute">Your name already taken? Ask Brendan or Lucy to release it.</div>
            </motion.div>
          )}
        </AnimatePresence>

        <Link to="/admin" className="block pt-2 text-center text-xs text-mute/70 underline">Organiser login</Link>
      </div>

      <Confirm open={Boolean(pick)} title={`You’re ${pick?.name}?`} body="This phone becomes yours for the day. Only pick your own name." confirmLabel={`I’m ${pick?.name ?? ''}`} busy={busy} onConfirm={join} onClose={() => setPick(null)}>
        <ErrorNote error={joinErr} />
      </Confirm>
    </div>
  );
}
