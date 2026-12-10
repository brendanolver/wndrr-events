import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useQueryClient } from '@tanstack/react-query';
import { QUESTION_CATEGORY_LABELS, type QuestionCategory } from '@shared/constants';
import { Button, Card, Confirm, Empty, ErrorNote, Loading, Pill, ProgressBar, SectionTitle } from '../components/ui';
import { MediaView } from '../components/media';
import { post } from '../lib/api';
import { cx, fmtTime } from '../lib/format';
import { useNow } from '../lib/clock';
import { useRace, useTracker, type ChallengeCard, type MainItem, type PState, type RaceView, type SubmissionView } from './data';
import { PageHeader, RaceClock } from './bits';
import { SubmissionForm } from './SubmissionForm';

type Tab = 'main' | 'bonus' | 'tracker';

const ASSIGNMENT_PILL: Record<string, { label: string; tone: 'gold' | 'ok' | 'warn' | 'bad' | 'mute' }> = {
  LOCKED: { label: 'Locked', tone: 'mute' },
  ACTIVE: { label: 'Live', tone: 'gold' },
  SUBMITTED: { label: 'Submitted', tone: 'ok' },
  COMPLETE_OVERRIDE: { label: 'Complete', tone: 'ok' },
  TIMED_OUT: { label: 'Time’s up', tone: 'bad' },
  INCOMPLETE: { label: 'Incomplete', tone: 'bad' },
};
const BONUS_PILL: Record<string, { label: string; tone: 'gold' | 'ok' | 'warn' | 'bad' | 'mute' }> = {
  SUBMITTED: { label: 'In review', tone: 'warn' },
  APPROVED: { label: 'Approved', tone: 'ok' },
  REJECTED: { label: 'Rejected', tone: 'bad' },
  RESUBMIT: { label: 'Resubmit', tone: 'warn' },
};

export function RacePage({ st }: { st: PState }) {
  const race = useRace();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) ?? 'main';
  const openId = params.get('c');
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true });

  if (race.isLoading) return <Loading />;
  if (!race.data) return <div className="p-5"><ErrorNote error={race.error} /></div>;
  const r = race.data;

  if (!st.team) {
    return (
      <div>
        <PageHeader eyebrow="The Amazing Race" title="Race" />
        <div className="px-5"><Empty title="Teams haven’t been revealed yet" body="The race opens after the team reveal, captain pick and team selfie." icon="🏁" /></div>
      </div>
    );
  }

  // Challenge detail view (?c=<challengeId>)
  if (openId) {
    const main = r.main.find((m) => m.challenge?.id === openId);
    const bonus = r.bonus.find((b) => b.challenge.id === openId);
    if (main?.challenge || bonus) {
      return (
        <ChallengeDetail
          st={st}
          race={r}
          challenge={(main?.challenge ?? bonus!.challenge) as ChallengeCard}
          main={main}
          bonusSubs={bonus?.submissions}
          onBack={() => setParams({ tab: main ? 'main' : 'bonus' }, { replace: true })}
          onOpen={(id) => { setParams({ tab: 'main', c: id }); window.scrollTo({ top: 0 }); }}
          onOpenBonus={(id) => { setParams({ tab: 'bonus', c: id }); window.scrollTo({ top: 0 }); }}
          onBonus={() => { setParams({ tab: 'bonus' }); window.scrollTo({ top: 0 }); }}
        />
      );
    }
  }

  const mainDone = r.main.filter((m) => m.status === 'SUBMITTED' || m.status === 'COMPLETE_OVERRIDE').length;
  const bonusDone = r.bonus.filter((b) => b.submissions.some((s) => s.status === 'SUBMITTED' || s.status === 'APPROVED')).length;

  return (
    <div>
      <PageHeader eyebrow={`Team ${st.team.name}`} title="The Race" />
      <div className="sticky top-0 z-30 space-y-3 bg-ink/90 px-5 pb-3 pt-1 backdrop-blur-xl safe-top">
        <RaceClock race={r.race} warningMinutes={st.event.race.warningMinutes} ownPace={ownPace(r)} />
        <div className="grid grid-cols-3 rounded-full bg-ink-2 p-1 text-xs font-bold uppercase tracking-[0.14em]">
          {(['main', 'bonus', 'tracker'] as Tab[]).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={cx('relative rounded-full py-2.5 uppercase', tab === t ? 'text-ink' : 'text-mute')}>
              {tab === t && <motion.span layoutId="race-tab" className="absolute inset-0 rounded-full bg-gold" transition={{ type: 'spring', damping: 30, stiffness: 380 }} />}
              <span className="relative">{t}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="px-5 pt-2">
        {r.race.status === 'NOT_STARTED' && tab !== 'tracker' && <Briefing st={st} />}

        {tab === 'main' && r.race.status !== 'NOT_STARTED' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs font-black uppercase tracking-[0.16em]">
              <span className="text-mute">Main challenges</span>
              <span className="text-gold">{mainDone} of {r.main.length} submitted</span>
            </div>
            <StartNextEarly r={r} isCaptain={st.me.isCaptain} />
            {r.main.map((m) => <MainCard key={m.assignmentId} m={m} oneClock={r.race.finishBy} onOpen={() => m.challenge && setParams({ tab: 'main', c: m.challenge.id })} />)}
          </div>
        )}

        {tab === 'bonus' && r.race.status !== 'NOT_STARTED' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs font-black uppercase tracking-[0.16em]">
              <span className="text-mute">Bonus — any order, any time</span>
              <span className="text-gold">{bonusDone} of {r.bonus.length} submitted</span>
            </div>
            {!r.bonusOpen && <div className="rounded-2xl bg-white/5 px-4 py-3 text-sm text-mute">Bonus submissions are closed.</div>}
            {r.bonus.map((b) => {
              const latest = b.submissions[0];
              const pill = latest ? BONUS_PILL[latest.status] : null;
              return (
                <Card key={b.challenge.id} onClick={() => setParams({ tab: 'bonus', c: b.challenge.id })}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-black uppercase tracking-[0.16em] text-mute">{b.challenge.code}</div>
                      <div className="mt-1 text-lg font-bold leading-tight">{b.challenge.title}</div>
                      {b.challenge.tagline && <div className="mt-1 text-sm text-mute">{b.challenge.tagline}</div>}
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="display text-2xl text-gold">{b.challenge.scoring === 'STREET_SMART' ? `≤${b.challenge.points}` : `+${b.challenge.points}`}</div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-mute">pts</div>
                    </div>
                  </div>
                  {pill && <div className="mt-3"><Pill tone={pill.tone}>{pill.label}</Pill></div>}
                  {latest?.reviewNote && <div className="mt-2 text-sm text-warn">“{latest.reviewNote}”</div>}
                </Card>
              );
            })}
            <FinishedDrinks st={st} r={r} />
          </div>
        )}

        {tab === 'tracker' && <Tracker myTeamId={st.team.id} />}
      </div>
    </div>
  );
}

/** NO FILTER: put each dealt question above its video slot (slot q1 = question slot 1, and so on). */
function questionNotes(challenge: ChallengeCard, race: RaceView): Record<string, string> | undefined {
  if (!challenge.slots.some((x) => /^q\d$/.test(x.key)) || !race.questions.length) return undefined;
  return Object.fromEntries(race.questions.map((q) => [`q${q.slot}`, q.text])); // swaps keep the slot number
}

/** Race clock for other screens (Home): follows the team's own clock when it is ahead. */
export function LiveRaceClock({ st }: { st: PState }) {
  const race = useRace();
  return <RaceClock race={race.data?.race ?? st.race} warningMinutes={st.event.race.warningMinutes} ownPace={race.data && st.team ? ownPace(race.data) : null} />;
}

/** The team's live challenge, when it started early and runs ahead of the shared round clock. */
function ownPace(r: RaceView) {
  if (r.race.finishBy) return null;
  const live = r.main.find((m) => m.status === 'ACTIVE' && m.deadlineAt);
  if (!live || !live.deadlineAt) return null;
  const ahead = live.round > r.race.round || (live.round === r.race.round && r.race.phase !== 'CHALLENGE');
  return ahead ? { round: live.round, deadlineAt: live.deadlineAt } : null;
}

/** Finished early? The next challenge can start now instead of waiting for the round clock. */
export function nextEarly(r: RaceView, now: number) {
  if (r.race.status !== 'ACTIVE') return null;
  const started = r.main.filter((m) => m.status !== 'LOCKED');
  const current = started[started.length - 1];
  const next = r.main.find((m) => m.status === 'LOCKED');
  if (!current || !next || next.round !== current.round + 1) return null;
  const ownTimeUp = current.status === 'ACTIVE' && current.deadlineAt !== null && Date.parse(current.deadlineAt) <= now;
  if (current.status === 'ACTIVE' && !ownTimeUp) return null;
  return next;
}

/** Captain starts the next challenge early; resolves to the new challenge's id. */
function useStartNext() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const go = async (): Promise<string | null> => {
    setBusy(true);
    setErr(null);
    try {
      const res = await post<{ challengeId: string }>('/api/p/race/next');
      await qc.invalidateQueries({ queryKey: ['p'] });
      return res.challengeId;
    } catch (e) {
      setErr(e);
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { go, busy, err };
}

function StartNextEarly({ r, isCaptain }: { r: RaceView; isCaptain: boolean }) {
  const now = useNow(1000);
  const [ask, setAsk] = useState(false);
  const start = useStartNext();
  const next = nextEarly(r, now);
  if (!next) return null;
  return (
    <Card className="border-gold/50 bg-gold/10">
      <div className="eyebrow !text-gold">Finished early?</div>
      <div className="display mt-1 text-2xl leading-none">Round {next.round} is ready</div>
      <p className="mt-2 text-sm text-mute">{r.race.finishBy ? 'Start your next challenge now — the race clock keeps counting down.' : `No need to wait for the clock. Start your next challenge now and you get the full ${r.race.challengeMinutes} minutes for it.`}</p>
      {isCaptain
        ? <Button className="mt-3 w-full" onClick={() => setAsk(true)}>Start round {next.round} now</Button>
        : <div className="mt-3 text-sm font-semibold text-gold">Your captain can start it now.</div>}
      <Confirm open={ask} title={`Start round ${next.round} now?`} body="Your next challenge unlocks straight away and its timer starts. This can’t be undone." confirmLabel="Start it" busy={start.busy} onConfirm={async () => { if (await start.go()) setAsk(false); }} onClose={() => setAsk(false)}>
        <ErrorNote error={start.err} />
      </Confirm>
    </Card>
  );
}

/** Drinks for a finished team: the first tap reveals the secret destination (the app then plays the reveal, which has the drink order on it). */
function useFinishDrinks(st: PState) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [revealing, setRevealing] = useState(false);
  const [revealErr, setRevealErr] = useState<unknown>(null);
  const drinks = async () => {
    if (st.team?.destinationUnlocked) return navigate('/drinks');
    setRevealing(true);
    setRevealErr(null);
    try {
      await post('/api/p/race/finish');
      await qc.invalidateQueries({ queryKey: ['p'] });
    } catch (e) {
      setRevealErr(e);
    } finally {
      setRevealing(false);
    }
  };
  return { drinks, revealing, revealErr };
}

const MAIN_FINISHED = ['SUBMITTED', 'COMPLETE_OVERRIDE', 'TIMED_OUT', 'INCOMPLETE'];

/** Bottom of the bonus list: done for the day → drinks. */
function FinishedDrinks({ st, r }: { st: PState; r: RaceView }) {
  const { drinks, revealing, revealErr } = useFinishDrinks(st);
  if (!st.drinks.enabled || r.race.status === 'NOT_STARTED') return null;
  const mainsDone = r.main.length > 0 && r.main.every((m) => MAIN_FINISHED.includes(m.status));
  return (
    <Card className="mt-2 border-gold/50 bg-gold/10">
      <div className="eyebrow !text-gold">All done?</div>
      <div className="display mt-1 text-2xl leading-none">Finished — time for drinks</div>
      {mainsDone ? (
        <>
          <Button size="lg" className="mt-3 w-full" loading={revealing} onClick={drinks}>Finished now — drinks menu</Button>
          <div className="mt-2 text-xs text-mute">{st.team?.destinationUnlocked ? '' : 'Tapping this reveals your secret destination. '}Everyone orders their own drink on their own phone.</div>
          <ErrorNote error={revealErr} />
        </>
      ) : (
        <div className="mt-2 text-sm text-mute">Finish all {r.main.length} main challenges first, then this unlocks your secret destination and drinks.</div>
      )}
    </Card>
  );
}

const BONUS_DONE = ['SUBMITTED', 'APPROVED'];

/** Bottom of every bonus challenge: on to the next bonus, or finish up and order drinks. */
function BonusNext({ st, r, challengeId, onOpen, onOpenMain }: { st: PState; r: RaceView; challengeId: string; onOpen: (challengeId: string) => void; onOpenMain: (challengeId: string) => void }) {
  const { drinks, revealing, revealErr } = useFinishDrinks(st);
  if (r.race.status === 'NOT_STARTED') return null;
  const i = r.bonus.findIndex((b) => b.challenge.id === challengeId);
  // The next bonus after this one (wrapping round), preferring ones the team hasn't submitted yet.
  const after = [...r.bonus.slice(i + 1), ...r.bonus.slice(0, Math.max(i, 0))];
  const next = after.find((b) => !b.submissions.some((x) => BONUS_DONE.includes(x.status))) ?? after[0];
  const mainsDone = r.main.length > 0 && r.main.every((m) => MAIN_FINISHED.includes(m.status));
  const liveMain = r.main.find((m) => m.status === 'ACTIVE' && m.challenge);
  return (
    <Card className="border-gold/50 bg-gold/10">
      <div className="eyebrow !text-gold">Where to next?</div>
      <div className="mt-3 space-y-3">
        {r.bonusOpen && next && (
          <Button size="lg" variant="outline" className="w-full" onClick={() => onOpen(next.challenge.id)}>Next bonus: {next.challenge.title} →</Button>
        )}
        {st.drinks.enabled && mainsDone && (
          <Button size="lg" className="w-full" loading={revealing} onClick={drinks}>Finish up — order drinks →</Button>
        )}
        {!mainsDone && liveMain?.challenge && (
          <Button size="lg" className="w-full" onClick={() => liveMain.challenge && onOpenMain(liveMain.challenge.id)}>Back to main challenge: {liveMain.challenge.title} →</Button>
        )}
      </div>
      {st.drinks.enabled && mainsDone && !st.team?.destinationUnlocked && <div className="mt-2 text-xs text-mute">Finishing up reveals your secret destination. Everyone then orders their own drink on their own phone.</div>}
      {st.drinks.enabled && !mainsDone && <div className="mt-2 text-xs text-mute">Finish up &amp; order drinks unlocks once all {r.main.length} main challenges are done.</div>}
      <ErrorNote error={revealErr} />
    </Card>
  );
}

/** Under a finished main challenge: jump straight to the next one (starting it first if the captain can). */
function NextChallenge({ st, r, main, isCaptain, onOpen, onBonus }: { st: PState; r: RaceView; main: MainItem; isCaptain: boolean; onOpen: (challengeId: string) => void; onBonus: () => void }) {
  const now = useNow(1000);
  const { drinks, revealing, revealErr } = useFinishDrinks(st);
  const [ask, setAsk] = useState(false);
  const start = useStartNext();
  const finished = main.status === 'SUBMITTED' || main.status === 'COMPLETE_OVERRIDE' || main.status === 'TIMED_OUT' || main.status === 'INCOMPLETE';
  if (!finished || r.race.status === 'NOT_STARTED') return null;
  const next = r.main.find((m) => m.round === main.round + 1);
  if (!next) {
    return (
      <Card className="border-gold/50 bg-gold/10">
        <div className="eyebrow !text-gold">That’s the last main challenge</div>
        <div className="display mt-1 text-2xl leading-none">Main challenges done</div>
        <p className="mt-2 text-sm text-mute">Where to next?</p>
        <div className="mt-3 space-y-3">
          {r.bonusOpen && <Button size="lg" variant={st.drinks.enabled ? 'outline' : undefined} className="w-full" onClick={onBonus}>Bonus challenges →</Button>}
          {st.drinks.enabled && <Button size="lg" className="w-full" loading={revealing} onClick={drinks}>Drinks menu →</Button>}
        </div>
        {st.drinks.enabled && <div className="mt-2 text-xs text-mute">{st.team?.destinationUnlocked ? '' : 'Tapping Drinks menu reveals your secret destination. '}Everyone orders their own drink on their own phone.</div>}
        <ErrorNote error={revealErr} />
      </Card>
    );
  }
  if (next.status !== 'LOCKED' && next.challenge) {
    const id = next.challenge.id;
    return <Button size="lg" className="w-full" onClick={() => onOpen(id)}>Next challenge: {next.challenge.title} →</Button>;
  }
  const canStart = nextEarly(r, now)?.round === next.round;
  if (!canStart) {
    return <div className="rounded-2xl bg-white/5 px-4 py-4 text-sm text-mute">Round {next.round} unlocks when the round ends{r.race.status === 'PAUSED' ? ' — the race is paused right now' : ''}.</div>;
  }
  if (!isCaptain) {
    return <div className="rounded-2xl border border-gold/40 bg-gold/10 px-4 py-4 text-sm font-semibold text-gold">Round {next.round} is ready — your captain can start it now.</div>;
  }
  return (
    <>
      <Button size="lg" className="w-full" onClick={() => setAsk(true)}>Start next challenge (round {next.round}) →</Button>
      <Confirm open={ask} title={`Start round ${next.round} now?`} body={r.race.finishBy ? 'Your next challenge unlocks straight away. This can’t be undone.' : `Your next challenge unlocks straight away and you get the full ${r.race.challengeMinutes} minutes for it. This can’t be undone.`} confirmLabel="Start it" busy={start.busy}
        onConfirm={async () => { const id = await start.go(); if (id) { setAsk(false); onOpen(id); } }} onClose={() => setAsk(false)}>
        <ErrorNote error={start.err} />
      </Confirm>
    </>
  );
}

/** '12:30' → '12:30pm' */
export function finishLabel(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}${h >= 12 ? 'pm' : 'am'}`;
}

function Briefing({ st }: { st: PState }) {
  const e = st.event;
  return (
    <Card className="mb-4 border-gold/30">
      <div className="eyebrow !text-gold">Race briefing</div>
      <div className="display mt-2 text-3xl">Ready, set…</div>
      <ul className="mt-4 space-y-2 text-sm">
        <li>• {e.race.rounds} main challenges, one at a time, in your team’s order.</li>
        {e.race.finishBy ? (
          <>
            <li>• One race clock for all {e.race.rounds} challenges — everything is due by {finishLabel(e.race.finishBy)}.</li>
            <li>• Go at your own pace: submit a challenge and the next one unlocks straight away.</li>
          </>
        ) : (
          <>
            <li>• {e.race.challengeMinutes} minutes per challenge{e.race.transitionMinutes > 0 ? `, then ${e.race.transitionMinutes} minutes to move` : ', back to back — the next one starts as soon as the round ends'}.</li>
            <li>• Next challenge unlocks automatically when the round ends — or finish early and your captain can start it straight away.</li>
          </>
        )}
        <li>• Bonus challenges are open the whole race, in any order.</li>
        <li>• Only your captain can submit. Everyone else: create, film, perform.</li>
        {st.drinks.enabled && <li>• Finished? The secret bar is revealed and everyone orders their own first drink on their own phone.</li>}
        <li>• Points stay secret until lunch.</li>
      </ul>
      {e.race.scheduledStartLabel && <div className="mt-4 text-sm font-semibold text-gold">Starts {e.race.scheduledStartLabel}</div>}
    </Card>
  );
}

function MainCard({ m, onOpen, oneClock }: { m: MainItem; onOpen: () => void; oneClock?: boolean }) {
  const pill = ASSIGNMENT_PILL[m.status] ?? { label: m.status, tone: 'mute' as const };
  if (!m.challenge) {
    return (
      <div className="flex items-center gap-4 rounded-3xl border border-dashed border-line px-5 py-5 text-mute">
        <div className="grid h-11 w-11 place-items-center rounded-2xl bg-white/5 text-lg">🔒</div>
        <div>
          <div className="text-[11px] font-black uppercase tracking-[0.16em]">Round {m.round}</div>
          <div className="font-semibold">{oneClock ? 'Locked — unlocks when you submit the one before' : 'Locked — unlocks when the round starts'}</div>
        </div>
      </div>
    );
  }
  return (
    <Card onClick={onOpen} className={cx(m.status === 'ACTIVE' && 'border-gold/50 shadow-[0_0_40px_-12px_rgba(212,185,139,0.45)]')}>
      <div className="flex items-start justify-between gap-3">
        <div className="text-[11px] font-black uppercase tracking-[0.16em] text-mute">Round {m.round}</div>
        <Pill tone={pill.tone}>{pill.label}</Pill>
      </div>
      <div className="display mt-2 text-2xl leading-none">{m.challenge.title}</div>
      {m.challenge.tagline && <div className="mt-2 text-sm text-mute">{m.challenge.tagline}</div>}
      {m.submission && <div className="mt-3 text-xs text-ok">Submitted {fmtTime(m.submission.submittedAt)}{m.submission.isLate ? ' (late)' : ''}</div>}
    </Card>
  );
}

function ChallengeDetail({ st, race, challenge, main, bonusSubs, onBack, onOpen, onOpenBonus, onBonus }: {
  st: PState; race: RaceView; challenge: ChallengeCard; main?: MainItem; bonusSubs?: SubmissionView[]; onBack: () => void; onOpen: (challengeId: string) => void; onOpenBonus: (challengeId: string) => void; onBonus: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const isCaptain = st.me.isCaptain;
  const latest = main?.submission ?? bonusSubs?.[0] ?? null;
  const open = main ? main.status === 'ACTIVE' || (main.status === 'SUBMITTED' && race.race.status !== 'ENDED' && main.deadlineAt !== null && Date.parse(main.deadlineAt) > Date.now()) : race.bonusOpen;
  const bonusLocked = !main && latest?.status === 'APPROVED' && challenge.scoring !== 'STREET_SMART';
  const canSubmit = isCaptain && open && !bonusLocked;
  const showForm = canSubmit && (!latest || editing || latest.status === 'REJECTED' || latest.status === 'RESUBMIT' || (!main && challenge.scoring === 'STREET_SMART' && editing));
  const isNoFilter = challenge.code === 'M04' || challenge.title.toUpperCase().includes('NO FILTER');

  return (
    <div className="pb-6">
      <div className="sticky top-0 z-30 flex items-center gap-3 bg-ink/90 px-5 py-3 backdrop-blur-xl safe-top">
        <button onClick={onBack} className="grid h-10 w-10 place-items-center rounded-full bg-white/10" aria-label="Back">←</button>
        <div className="min-w-0 flex-1"><RaceClock race={race.race} compact warningMinutes={st.event.race.warningMinutes} ownPace={ownPace(race)} /></div>
      </div>
      <div className="space-y-5 px-5 pt-3">
        <div>
          <div className="eyebrow">{main ? `Round ${main.round} · Main challenge` : `${challenge.code} · Bonus · ${challenge.scoring === 'STREET_SMART' ? `up to ${challenge.points}` : `+${challenge.points}`} pts`}</div>
          <h1 className="display mt-2 text-4xl leading-[0.95]">{challenge.title}</h1>
          {challenge.tagline && <div className="serif-accent mt-2 text-xl text-gold">{challenge.tagline}</div>}
        </div>
        {challenge.description && <p className="whitespace-pre-line text-[15px] leading-relaxed text-fg/90">{challenge.description}</p>}
        {challenge.referenceUrl && (
          <div>
            <div className="eyebrow mb-2">{challenge.referenceLabel ?? 'Reference'}</div>
            <MediaView kind="IMAGE" url={challenge.referenceUrl} className="w-full rounded-3xl" fit="contain" />
          </div>
        )}
        {challenge.instructions && (
          <Card>
            <div className="eyebrow mb-2">How it works</div>
            <div className="whitespace-pre-line text-sm leading-relaxed">{challenge.instructions}</div>
          </Card>
        )}
        {challenge.requirements.length > 0 && (
          <Card>
            <div className="eyebrow mb-2">Must include</div>
            <ul className="space-y-2 text-sm">{challenge.requirements.map((x) => <li key={x} className="flex gap-2"><span className="text-gold">✓</span>{x}</li>)}</ul>
          </Card>
        )}
        {challenge.hints.length > 0 && (
          <Card>
            <div className="eyebrow mb-2">Tips</div>
            <ul className="space-y-2 text-sm text-mute">{challenge.hints.map((x) => <li key={x}>• {x}</li>)}</ul>
          </Card>
        )}
        {challenge.externalLink && (
          <a href={challenge.externalLink} target="_blank" rel="noreferrer" className="block rounded-2xl border border-line bg-ink-2 px-4 py-3 text-sm font-semibold text-gold underline">{challenge.externalLinkLabel ?? challenge.externalLink}</a>
        )}

        {isNoFilter && <NoFilterQuestions race={race} isCaptain={isCaptain} />}

        <section>
          <SectionTitle eyebrow="Submission" />
          {latest && !showForm && <SubmittedView sub={latest} challenge={challenge} />}
          {latest && !showForm && canSubmit && (main || challenge.scoring === 'STREET_SMART' || latest.status === 'SUBMITTED') && (
            <Button variant="outline" className="mt-3 w-full" onClick={() => setEditing(true)}>{!main && challenge.scoring === 'STREET_SMART' && latest.status === 'APPROVED' ? 'Try a better street' : 'Replace submission'}</Button>
          )}
          {showForm && <SubmissionForm challenge={challenge} resubmitting={Boolean(latest)} onDone={() => setEditing(false)} slotNotes={questionNotes(challenge, race)} />}
          {!isCaptain && open && !latest && (
            <div className="rounded-2xl bg-white/5 px-4 py-4 text-sm text-mute">Only your captain can submit. Get the content on their phone — AirDrop works great.</div>
          )}
          {!open && !latest && (
            <div className="rounded-2xl bg-white/5 px-4 py-4 text-sm text-mute">{main?.status === 'TIMED_OUT' ? 'Time ran out before a submission came in. Talk to Brendan or Lucy if something went wrong.' : 'Submissions are closed for this challenge.'}</div>
          )}
        </section>

        {main && !showForm && <NextChallenge st={st} r={race} main={main} isCaptain={isCaptain} onOpen={onOpen} onBonus={onBonus} />}
        {!main && <BonusNext st={st} r={race} challengeId={challenge.id} onOpen={onOpenBonus} onOpenMain={onOpen} />}
      </div>
    </div>
  );
}

function SubmittedView({ sub, challenge }: { sub: SubmissionView; challenge: ChallengeCard }) {
  const pill = BONUS_PILL[sub.status];
  return (
    <Card className="border-ok/30">
      <div className="flex items-center justify-between">
        <div className="font-bold text-ok">✓ Submitted {fmtTime(sub.submittedAt)}{sub.isLate ? ' (late)' : ''}</div>
        {challenge.kind === 'BONUS' && pill && <Pill tone={pill.tone}>{pill.label}</Pill>}
      </div>
      {sub.reviewNote && <div className="mt-2 text-sm text-warn">Note from the judges: “{sub.reviewNote}”</div>}
      {sub.media.length > 0 && (
        <div className={cx('mt-3 grid gap-2', sub.media.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
          {sub.media.map((m) => <MediaView key={m.slotKey} kind={m.kind} url={m.url} className="aspect-square w-full rounded-2xl" />)}
        </div>
      )}
      {sub.fields && Object.entries(sub.fields).map(([k, v]) => (
        <div key={k} className="mt-2 break-all text-sm"><span className="text-mute">{challenge.slots.find((s) => s.key === k)?.label ?? k}: </span>{v.startsWith('http') ? <a href={v} target="_blank" rel="noreferrer" className="text-gold underline">{v}</a> : v}</div>
      ))}
    </Card>
  );
}

function NoFilterQuestions({ race, isCaptain }: { race: RaceView; isCaptain: boolean }) {
  const qc = useQueryClient();
  const [target, setTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  if (!race.questions.length) return null;
  const left = race.questionReplacementsLeft ?? 0;
  const replace = async () => {
    if (!target) return;
    setBusy(true);
    setErr(null);
    try {
      await post(`/api/p/questions/${target}/replace`, { reason: 'Team requested swap' });
      qc.invalidateQueries({ queryKey: ['p', 'race'] });
      setTarget(null);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section>
      <SectionTitle eyebrow="Your questions" action={isCaptain ? <span className="text-xs text-mute">{left} swap{left === 1 ? '' : 's'} left</span> : undefined} />
      <div className="space-y-2">
        {race.questions.map((q, i) => (
          <Card key={q.assignmentId} className="!p-4">
            <div className="flex items-start gap-3">
              <div className="display w-7 shrink-0 text-xl text-gold">{i + 1}</div>
              <div className="flex-1">
                <div className="text-[10px] font-black uppercase tracking-[0.16em] text-mute">{QUESTION_CATEGORY_LABELS[q.category as QuestionCategory] ?? q.category}</div>
                <div className="mt-1 font-semibold leading-snug">{q.text}</div>
              </div>
              {isCaptain && left > 0 && <button className="shrink-0 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold" onClick={() => setTarget(q.assignmentId)}>Swap</button>}
            </div>
          </Card>
        ))}
      </div>
      <Confirm open={Boolean(target)} title="Swap this question?" body="You’ll get a different question from the same category. This can’t be undone." confirmLabel="Swap question" busy={busy} onConfirm={replace} onClose={() => setTarget(null)}>
        <ErrorNote error={err} />
      </Confirm>
    </section>
  );
}

function Tracker({ myTeamId }: { myTeamId: string }) {
  const t = useTracker();
  if (t.isLoading) return <Loading />;
  const teams = t.data?.teams ?? [];
  return (
    <div className="space-y-3">
      <div className="text-xs font-black uppercase tracking-[0.16em] text-mute">Main challenges completed · no points shown</div>
      {teams.map((tm) => (
        <Card key={tm.teamId} className={cx(tm.teamId === myTeamId && 'border-gold/40')}>
          <div className="flex items-center gap-4">
            {tm.selfieUrl ? <img src={tm.selfieUrl} alt="" className="h-14 w-14 rounded-2xl object-cover" style={{ boxShadow: `0 0 0 2px ${tm.color}` }} /> : <div className="h-14 w-14 rounded-2xl" style={{ background: `${tm.color}33` }} />}
            <div className="flex-1">
              <div className="flex items-baseline justify-between">
                <div className="display text-xl">{tm.name}{tm.teamId === myTeamId && <span className="ml-2 text-xs font-bold text-gold">YOU</span>}</div>
                <div className="tabular text-sm font-bold">{tm.completed}/{tm.total}</div>
              </div>
              <ProgressBar value={tm.total ? tm.completed / tm.total : 0} color={tm.color} className="mt-2" />
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}
