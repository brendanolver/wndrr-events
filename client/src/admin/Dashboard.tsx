// Live control: stage, pause banner, reveal, race clock, destination unlocks, alerts, team readiness.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { RacePublicState } from '../../../shared/types';
import { STAGES, stageIndex, stageLabel } from '../../../shared/constants';
import { post } from '../lib/api';
import { fmtAgo, fmtTime, cx } from '../lib/format';
import { Avatar, Button, Loading, Pill, ErrorNote } from '../components/ui';
import { Page, Panel, Stat, StatusPill, TextField, useAct, useAdmin, useAsk } from './common';
import { RaceControls } from './RaceControls';

export interface Overview {
  event: { id: string; name: string; stage: string; paused: boolean; pausedMessage: string | null; isTest: boolean; startsAt: string; resultsLockedAt: string | null; resultsRevealAt: string | null; teamRevealAt: string | null };
  race: RacePublicState;
  connected: { count: number; total: number };
  teams: {
    id: string; name: string; color: string; selfieUrl: string | null; captain: string | null; online: number; members: number;
    readiness: { revealed: boolean; captain: boolean; selfie: boolean; ready: boolean; override: boolean };
    completed: number; destinationUnlocked: boolean; onOurWay: boolean; arrived: boolean;
  }[];
  outstanding: {
    bonusPending: number; judgingPending: number;
    timedOut: { id: string; team: string; challenge: string; round: number }[];
    duplicates: { id: string; team: string; challenge: string }[];
    lateMain: { id: string; team: string; challenge: string; assignmentId: string | null }[];
  };
  drinks: { enabled: boolean; orders: number; total: number; locked: boolean };
  upcoming: { id: string; title: string; startsAt: string | null; timeLabel: string | null }[];
}

export const OVERVIEW_TOPICS = ['admin', 'race', 'race-admin', 'tracker', 'teams', 'alerts', 'presence', 'drinks', 'arrivals', 'bonus', 'judging', 'state'];

export default function Dashboard() {
  const q = useAdmin<Overview>('/overview', OVERVIEW_TOPICS, { refetchInterval: 30_000 });
  const people = useAdmin<{ participants: { id: string; teamId: string | null; active: boolean; name: string }[] }>('/teams', ['teams']);
  const { run, busy } = useAct();
  const { ask, node } = useAsk();
  const [pauseMsg, setPauseMsg] = useState('');

  if (q.isLoading) return <Loading />;
  if (!q.data) return <Page title="Live control"><ErrorNote error={q.error} /></Page>;
  const o = q.data;
  const cur = stageIndex(o.event.stage);
  const unassigned = (people.data?.participants ?? []).filter((p) => p.active && !p.teamId);
  const alerts: { tone: 'bad' | 'warn'; text: string; to: string }[] = [
    ...o.outstanding.timedOut.map((t) => ({ tone: 'bad' as const, text: `${t.team} timed out on ${t.challenge} (round ${t.round})`, to: '/admin/race' })),
    ...o.outstanding.lateMain.map((t) => ({ tone: 'warn' as const, text: `${t.team} submitted ${t.challenge} late`, to: '/admin/race' })),
    ...o.outstanding.duplicates.map((t) => ({ tone: 'warn' as const, text: `${t.team}: possible reused file on ${t.challenge}`, to: '/admin/submissions' })),
    ...(o.outstanding.bonusPending ? [{ tone: 'warn' as const, text: `${o.outstanding.bonusPending} bonus submission(s) waiting for review`, to: '/admin/submissions' }] : []),
    ...(o.outstanding.judgingPending ? [{ tone: 'warn' as const, text: `${o.outstanding.judgingPending} main submission(s) not fully judged`, to: '/admin/judging' }] : []),
    ...(unassigned.length ? [{ tone: 'bad' as const, text: `${unassigned.length} participant(s) without a team: ${unassigned.map((p) => p.name).join(', ')}`, to: '/admin/people' }] : []),
  ];

  const setStage = (key: string) =>
    ask({
      title: `Move to “${stageLabel(key)}”?`,
      body: stageIndex(key) < cur ? 'This moves the event BACKWARDS. Participants’ screens change immediately.' : 'Participants’ screens change immediately.',
      danger: stageIndex(key) < cur,
      reason: 'optional',
      confirmLabel: 'Change stage',
      onConfirm: (reason) => run('stage', () => post('/api/admin/stage', { stage: key, reason: reason || undefined }), `Stage: ${stageLabel(key)}`),
    });

  return (
    <Page
      eyebrow={o.event.name}
      title="Live control"
      actions={<Link to="/present" target="_blank"><Button variant="dark" size="sm">Open presentation screen ↗</Button></Link>}
    >
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Stage" value={<span className="text-lg">{stageLabel(o.event.stage)}</span>} />
        <Stat label="Phones connected" value={`${o.connected.count}/${o.connected.total}`} tone={o.connected.count >= o.connected.total ? 'ok' : 'warn'} />
        <Stat label="Bonus queue" value={o.outstanding.bonusPending} tone={o.outstanding.bonusPending ? 'warn' : 'ok'} />
        <Stat label="Drinks ordered" value={o.drinks.enabled ? `${o.drinks.orders}/${o.drinks.total}` : 'Off'} tone="gold" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Race" className="lg:col-span-2">
          <RaceControls race={o.race} isTest={o.event.isTest} />
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            {o.teams.map((t) => (
              <div key={t.id} className="rounded-2xl border border-line bg-ink/60 p-3">
                <div className="flex items-center gap-2">
                  <Avatar url={t.selfieUrl} color={t.color} name={t.name} size={36} />
                  <div className="min-w-0">
                    <div className="truncate font-black">{t.name}</div>
                    <div className="text-xs text-mute">{t.online}/{t.members} online · capt. {t.captain ?? '—'}</div>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-1">
                  {Array.from({ length: o.race.rounds }, (_, i) => (
                    <div key={i} className="h-2 flex-1 rounded-full" style={{ background: i < t.completed ? t.color : 'rgba(255,255,255,.1)' }} />
                  ))}
                  <span className="ml-2 text-xs font-bold tabular">{t.completed}/{o.race.rounds}</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-1">
                  <Pill tone={t.readiness.captain ? 'ok' : 'mute'}>Captain</Pill>
                  <Pill tone={t.readiness.selfie ? 'ok' : 'mute'}>Selfie</Pill>
                  <Pill tone={t.readiness.ready ? 'ok' : 'warn'}>{t.readiness.override ? 'Ready (override)' : t.readiness.ready ? 'Ready' : 'Not ready'}</Pill>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {t.destinationUnlocked ? (
                    <>
                      <Pill tone="gold">Destination unlocked</Pill>
                      {t.arrived ? <Pill tone="ok">Arrived</Pill> : t.onOurWay ? <Pill tone="warn">On the way</Pill> : null}
                      <button className="text-xs text-mute underline" onClick={() => ask({ title: `Re-lock the destination for ${t.name}?`, body: 'Their phones go back to the locked state.', danger: true, onConfirm: () => run('relock', () => post('/api/admin/destination/relock', { teamId: t.id }), 'Re-locked') })}>Re-lock</button>
                    </>
                  ) : (
                    <Button size="sm" variant="dark" onClick={() => ask({ title: `Unlock the secret destination for ${t.name}?`, body: 'Their phones reveal Belasco immediately (with directions and drinks pre-ordering).', confirmLabel: 'Unlock', onConfirm: () => run('unlock', () => post('/api/admin/destination/unlock', { teamIds: [t.id] }), `Unlocked for ${t.name}`) })}>Unlock destination</Button>
                  )}
                </div>
              </div>
            ))}
          </div>
          {o.teams.some((t) => !t.destinationUnlocked) && (
            <div className="mt-3">
              <Button size="sm" variant="outline" onClick={() => ask({ title: 'Unlock the secret destination for ALL teams?', confirmLabel: 'Unlock all', onConfirm: () => run('unlockall', () => post('/api/admin/destination/unlock', { teamIds: 'all' }), 'Unlocked for everyone') })}>Unlock destination for all teams</Button>
            </div>
          )}
        </Panel>

        <div className="space-y-4">
          <Panel title={`Alerts${alerts.length ? ` (${alerts.length})` : ''}`}>
            {alerts.length === 0 ? (
              <div className="text-sm text-mute">Nothing needs attention.</div>
            ) : (
              <ul className="space-y-2">
                {alerts.map((a, i) => (
                  <li key={i}>
                    <Link to={a.to} className={cx('block rounded-xl border px-3 py-2 text-sm', a.tone === 'bad' ? 'border-bad/40 bg-bad/10 text-bad' : 'border-warn/30 bg-warn/10 text-warn')}>{a.text}</Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Team reveal">
            <p className="mb-3 text-sm text-mute">
              {o.event.teamRevealAt ? `Revealed ${fmtAgo(o.event.teamRevealAt)}. Replaying only re-runs the animation on screens.` : 'Teams are hidden from everyone until you press this.'}
            </p>
            <Button
              className="w-full"
              variant={o.event.teamRevealAt ? 'dark' : 'gold'}
              onClick={() => ask({
                title: o.event.teamRevealAt ? 'Replay the team reveal?' : 'Reveal the teams now?',
                body: o.event.teamRevealAt ? 'Runs the reveal animation again on the presentation screen. Allocations do not change.' : 'Every phone and the presentation screen show the team reveal. Allocations are final and won’t change.',
                confirmLabel: o.event.teamRevealAt ? 'Replay' : 'Reveal teams',
                onConfirm: () => run('reveal', () => post('/api/admin/reveal-teams'), 'Reveal triggered'),
              })}
            >
              {o.event.teamRevealAt ? 'Replay reveal' : 'Reveal teams'}
            </Button>
          </Panel>

          <Panel title="Pause banner">
            {o.event.paused ? (
              <>
                <div className="mb-3 rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">Showing on every phone: “{o.event.pausedMessage || 'Paused'}”</div>
                <Button className="w-full" loading={busy === 'unpause'} onClick={() => run('unpause', () => post('/api/admin/pause', { paused: false }), 'Banner removed')}>Remove banner</Button>
              </>
            ) : (
              <>
                <TextField label="Message" value={pauseMsg} onChange={setPauseMsg} placeholder="Hold tight — back in 5 minutes" />
                <Button className="mt-3 w-full" variant="dark" loading={busy === 'pause'} onClick={() => run('pause', () => post('/api/admin/pause', { paused: true, message: pauseMsg || undefined }), 'Banner showing')}>Show pause banner</Button>
              </>
            )}
          </Panel>

          {o.upcoming.length > 0 && (
            <Panel title="Up next">
              <ul className="space-y-2 text-sm">
                {o.upcoming.map((u) => (
                  <li key={u.id} className="flex gap-3"><span className="w-16 shrink-0 font-bold tabular text-gold">{u.timeLabel ?? fmtTime(u.startsAt)}</span><span>{u.title}</span></li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>

      <Panel title="Event stage" className="mt-4">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {STAGES.map((s, i) => (
            <button
              key={s.key}
              onClick={() => i !== cur && setStage(s.key)}
              className={cx(
                'rounded-2xl border px-3 py-3 text-left transition',
                i === cur ? 'border-gold bg-gold/15' : i < cur ? 'border-line bg-ink/40 text-mute hover:border-white/30' : 'border-line bg-ink-2 hover:border-gold/60',
              )}
            >
              <div className="text-[10px] font-bold tabular text-mute">{String(i + 1).padStart(2, '0')}</div>
              <div className="font-bold">{s.label}</div>
              {i === cur && <div className="mt-1"><StatusPill status="ACTIVE" /></div>}
            </button>
          ))}
        </div>
        {cur < STAGES.length - 1 && (
          <Button className="mt-3" onClick={() => setStage(STAGES[cur + 1].key)}>Next: {STAGES[cur + 1].label} →</Button>
        )}
        <p className="mt-2 text-xs text-mute">Results can only be revealed once they are locked (Leaderboard).</p>
      </Panel>
      {node}
    </Page>
  );
}
