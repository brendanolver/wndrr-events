// Race board: team × round grid with statuses, rotation swaps (locked rounds) and overrides.
import { useState } from 'react';
import type { RacePublicState } from '../../../shared/types';
import { post, put } from '../lib/api';
import { fmtTime, cx } from '../lib/format';
import { Button, ErrorNote, Loading, Pill, Sheet } from '../components/ui';
import { MediaView } from '../components/media';
import { Page, Panel, Select, StatusPill, useAct, useAdmin, useAsk } from './common';
import { RaceControls } from './RaceControls';

interface Assignment {
  id: string; teamId: string; challengeId: string; round: number; status: string; deadlineAt: string | null; isLate: boolean; resolvedReason: string | null; resolvedBy: string | null;
  submission: { id: string; status: string; submittedAt: string | null; isLate: boolean; duplicateFlag: boolean; fields: Record<string, string> | null; media: { slotKey: string; kind: string; url: string | null }[] } | null;
}
interface RaceData {
  race: RacePublicState; rounds: number;
  teams: { id: string; name: string; color: string }[];
  challenges: { id: string; code: string; title: string }[];
  assignments: Assignment[];
}

export default function RaceBoard() {
  const q = useAdmin<RaceData>('/race', ['race', 'race-admin', 'tracker', 'admin', 'submissions']);
  const me = useAdmin<{ event: { isTest: boolean } }>('/me', ['admin']);
  const { run } = useAct();
  const { ask, node } = useAsk();
  const [open, setOpen] = useState<Assignment | null>(null);
  if (q.isLoading) return <Loading />;
  if (!q.data) return <Page title="Race board"><ErrorNote error={q.error} /></Page>;
  const d = q.data;
  const title = (id: string) => d.challenges.find((c) => c.id === id);
  const cell = (teamId: string, round: number) => d.assignments.find((a) => a.teamId === teamId && a.round === round);

  const action = (a: Assignment, act: 'MARK_COMPLETE' | 'MARK_INCOMPLETE' | 'ACCEPT_LATE' | 'REOPEN') => {
    const labels = {
      MARK_COMPLETE: ['Mark complete', 'Counts as done on the tracker even without a submission (e.g. upload failed but you saw it).'],
      MARK_INCOMPLETE: ['Mark incomplete', 'Resolves the timeout: the team scores 0 for this challenge.'],
      ACCEPT_LATE: ['Accept late submission', 'Counts the late submission so it can be judged.'],
      REOPEN: ['Re-open', 'Lets the team submit again (until the round ends if it is still live).'],
    } as const;
    ask({
      title: `${labels[act][0]} — ${d.teams.find((t) => t.id === a.teamId)?.name}, ${title(a.challengeId)?.title}?`,
      body: labels[act][1],
      reason: act === 'MARK_COMPLETE' || act === 'MARK_INCOMPLETE' ? 'required' : 'optional',
      confirmLabel: labels[act][0],
      onConfirm: (reason) => run('act', () => post(`/api/admin/assignments/${a.id}/action`, { action: act, reason: reason || undefined }), 'Updated').then(() => setOpen(null)),
    });
  };

  return (
    <Page eyebrow="Amazing Race" title="Race board">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Panel title="Rotation">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-separate border-spacing-2 text-sm">
              <thead>
                <tr>
                  <th className="w-20 text-left text-xs text-mute">Round</th>
                  {d.teams.map((t) => (
                    <th key={t.id} className="text-left"><span className="inline-flex items-center gap-2 font-black"><span className="h-2.5 w-2.5 rounded-full" style={{ background: t.color }} />{t.name}</span></th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: d.rounds }, (_, i) => i + 1).map((r) => (
                  <tr key={r}>
                    <td className={cx('align-top font-black tabular', d.race.round === r && d.race.status !== 'ENDED' ? 'text-gold' : 'text-mute')}>R{r}</td>
                    {d.teams.map((t) => {
                      const a = cell(t.id, r);
                      if (!a) return <td key={t.id} className="rounded-2xl border border-bad/40 bg-bad/10 p-3 text-bad">Missing!</td>;
                      return (
                        <td key={t.id} className="align-top">
                          <button onClick={() => setOpen(a)} className="w-full rounded-2xl border border-line bg-ink/60 p-3 text-left hover:border-gold/50">
                            <div className="text-[10px] font-bold text-mute">{title(a.challengeId)?.code}</div>
                            <div className="font-bold">{title(a.challengeId)?.title}</div>
                            <div className="mt-2 flex flex-wrap gap-1">
                              <StatusPill status={a.status} />
                              {a.isLate && <Pill tone="warn">Late</Pill>}
                              {a.submission?.duplicateFlag && <Pill tone="warn">Dup?</Pill>}
                            </div>
                            {a.submission?.submittedAt && <div className="mt-1 text-[11px] text-mute">Sent {fmtTime(a.submission.submittedAt)}</div>}
                            {a.resolvedReason && <div className="mt-1 text-[11px] text-mute">“{a.resolvedReason}” — {a.resolvedBy}</div>}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-mute">Tap a cell for the submission and overrides. Challenges can only be swapped in rounds that haven’t unlocked yet.</p>
        </Panel>
        <Panel title="Clock">
          <RaceControls race={d.race} isTest={Boolean(me.data?.event.isTest)} />
        </Panel>
      </div>

      {open && (() => {
        const a = d.assignments.find((x) => x.id === open.id) ?? open;
        const team = d.teams.find((t) => t.id === a.teamId);
        return (
          <Sheet open onClose={() => setOpen(null)} title={`${team?.name} · Round ${a.round}`}>
            <div className="space-y-4">
              <div className="flex items-center gap-2"><StatusPill status={a.status} />{a.deadlineAt && <span className="text-xs text-mute">Deadline {fmtTime(a.deadlineAt)}</span>}</div>
              {a.status === 'LOCKED' ? (
                <div>
                  <div className="eyebrow mb-1">Challenge (swaps with the round that has it)</div>
                  <Select
                    value={a.challengeId}
                    onChange={(v) => run('swap', () => put(`/api/admin/assignments/${a.id}`, { challengeId: v }), 'Rotation updated')}
                    options={d.challenges.map((c) => ({ value: c.id, label: `${c.code} · ${c.title}` }))}
                  />
                </div>
              ) : (
                <div className="font-bold">{title(a.challengeId)?.code} · {title(a.challengeId)?.title}</div>
              )}
              {a.submission ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2"><StatusPill status={a.submission.status} />{a.submission.isLate && <Pill tone="warn">Late</Pill>}{a.submission.duplicateFlag && <Pill tone="warn">Possible reused file</Pill>}</div>
                  <div className="grid grid-cols-2 gap-2">
                    {a.submission.media.map((m) => (
                      <div key={m.slotKey}>
                        <div className="eyebrow mb-1">{m.slotKey}</div>
                        <MediaView kind={m.kind} url={m.url} className="aspect-square w-full rounded-xl" fit="contain" />
                      </div>
                    ))}
                  </div>
                  {a.submission.fields && Object.entries(a.submission.fields).map(([k, v]) => (
                    <div key={k} className="text-sm"><span className="text-mute">{k}: </span>{/^https?:/.test(v) ? <a className="text-gold underline" href={v} target="_blank" rel="noreferrer">{v}</a> : v}</div>
                  ))}
                </div>
              ) : a.status !== 'LOCKED' && <div className="text-sm text-mute">No submission.</div>}
              {a.status !== 'LOCKED' && (
                <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                  {a.status !== 'COMPLETE_OVERRIDE' && a.status !== 'SUBMITTED' && <Button size="sm" variant="dark" onClick={() => action(a, 'MARK_COMPLETE')}>Mark complete</Button>}
                  {a.status !== 'INCOMPLETE' && a.status !== 'SUBMITTED' && <Button size="sm" variant="dark" onClick={() => action(a, 'MARK_INCOMPLETE')}>Mark incomplete</Button>}
                  {a.submission && a.status === 'TIMED_OUT' && <Button size="sm" onClick={() => action(a, 'ACCEPT_LATE')}>Accept late</Button>}
                  {a.status !== 'ACTIVE' && <Button size="sm" variant="ghost" onClick={() => action(a, 'REOPEN')}>Re-open</Button>}
                </div>
              )}
            </div>
          </Sheet>
        );
      })()}
      {node}
    </Page>
  );
}
