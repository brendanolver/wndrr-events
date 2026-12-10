// Race clock + controls, shared by the dashboard and the race board.
import type { RacePublicState } from '../../../shared/types';
import { post } from '../lib/api';
import { fmtDuration, useNow } from '../lib/clock';
import { cx, fmtTime } from '../lib/format';
import { Button } from '../components/ui';
import { StatusPill, useAct, useAsk } from './common';

export function raceRemaining(race: RacePublicState, now: number): number | null {
  if (race.status === 'PAUSED') return race.pausedRemainingMs ?? null;
  if (race.status !== 'ACTIVE' || !race.phaseEndsAt) return null;
  return Math.max(0, Date.parse(race.phaseEndsAt) - now);
}

export function RaceClock({ race, big }: { race: RacePublicState; big?: boolean }) {
  const now = useNow(500);
  const left = raceRemaining(race, now);
  const label =
    race.status === 'NOT_STARTED' ? 'Not started'
      : race.status === 'ENDED' ? 'Race complete'
        : race.finishBy ? `One clock · finish ${race.status === 'PAUSED' ? '(paused)' : `by ${fmtTime(race.phaseEndsAt)}`}`
          : race.phase === 'TRANSITION' ? `Transition → round ${race.round + 1}`
            : `Round ${race.round} of ${race.rounds}`;
  const warn = left !== null && left < 2 * 60_000 && race.phase === 'CHALLENGE';
  return (
    <div>
      <div className="flex items-center gap-2">
        <StatusPill status={race.status} />
        <span className="text-sm text-mute">{label}</span>
      </div>
      <div className={cx('mt-1 font-black tabular tracking-tight', big ? 'text-6xl' : 'text-4xl', warn ? 'text-bad' : race.status === 'PAUSED' ? 'text-warn' : 'text-fg')}>
        {left === null ? '--:--' : fmtDuration(left)}
      </div>
    </div>
  );
}

export function RaceControls({ race, isTest }: { race: RacePublicState; isTest: boolean }) {
  const { run, busy } = useAct();
  const { ask, node } = useAsk();
  const act = (action: string, body: unknown = {}, ok?: string) => run(action, () => post(`/api/admin/race/${action}`, body), ok);
  return (
    <div className="space-y-3">
      <RaceClock race={race} big />
      <div className="flex flex-wrap gap-2">
        {race.status === 'NOT_STARTED' && (
          <Button onClick={() => ask({ title: 'Start the race?', body: `${race.finishBy ? 'Every team’s first challenge unlocks now and the race clock starts counting down to the finish time.' : 'Round 1 unlocks for every team now and the clock starts.'} NO FILTER questions are dealt if they haven’t been already.`, confirmLabel: 'Start race', onConfirm: () => act('start', {}, 'Race started') })}>Start race</Button>
        )}
        {race.status === 'ACTIVE' && (
          <>
            <Button variant="dark" loading={busy === 'pause'} onClick={() => act('pause', {}, 'Race paused')}>Pause</Button>
            {!race.finishBy && <Button variant="dark" onClick={() => ask({ title: race.phase === 'CHALLENGE' ? 'End this round now?' : 'Skip the transition?', body: race.phase === 'CHALLENGE' ? 'Teams without a submission will time out (their uploads are kept).' : 'The next round unlocks immediately.', confirmLabel: 'Advance', onConfirm: () => act('advance', {}, 'Advanced') })}>Advance phase</Button>}
            {[-1, 1, 5].map((m) => (
              <Button key={m} size="sm" variant="ghost" loading={busy === `extend${m}`} onClick={() => run(`extend${m}`, () => post('/api/admin/race/extend', { minutes: m }), `${m > 0 ? '+' : ''}${m} min`)}>{m > 0 ? `+${m}` : m} min</Button>
            ))}
          </>
        )}
        {race.status === 'PAUSED' && <Button loading={busy === 'resume'} onClick={() => act('resume', {}, 'Race resumed')}>Resume</Button>}
        {(race.status === 'ACTIVE' || race.status === 'PAUSED') && (
          <Button variant="danger" onClick={() => ask({ title: 'End the race for everyone?', body: 'All remaining rounds close. The secret destination unlocks automatically if that setting is on.', danger: true, confirmLabel: 'End race', reason: 'optional', onConfirm: () => act('end', {}, 'Race ended') })}>End race</Button>
        )}
        {isTest && race.status !== 'NOT_STARTED' && (
          <Button variant="outline" size="sm" onClick={() => ask({ title: 'Reset the race (test event)?', body: 'Clears race progress on this TEST event only.', danger: true, confirmLabel: 'Reset', onConfirm: () => act('reset', {}, 'Race reset') })}>Reset (test)</Button>
        )}
      </div>
      {node}
    </div>
  );
}
