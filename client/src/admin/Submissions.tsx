// Submissions & bonus approval queue (approve / reject / resubmit / reverse) + presentation picks.
import { useEffect, useState } from 'react';
import type { SubmissionSlot } from '../../../shared/types';
import { post, put } from '../lib/api';
import { fmtDateTime, fmtTime, cx } from '../lib/format';
import { Button, Empty, ErrorNote, Loading, Pill } from '../components/ui';
import { MediaView } from '../components/media';
import { Page, Panel, Select, StatusPill, TextField, Toggle, useAct, useAdmin, useAsk } from './common';

interface Sub {
  id: string; status: string; isLate: boolean; duplicateFlag: boolean; submittedAt: string | null; fields: Record<string, string> | null; consentConfirmed: boolean;
  includeInPresentation: boolean; highlight: boolean; reviewNote: string | null; reviewedBy: string | null; reviewedAt: string | null; proposedPoints: number | null; awardedPoints: number | null;
  team: { id: string; name: string; color: string };
  challenge: { id: string; code: string; title: string; kind: string; points: number; scoring: string; slots: SubmissionSlot[]; referenceUrl: string | null };
  submittedBy: string | null;
  assignment: { id: string; status: string; round: number } | null;
  media: { slotKey: string; id: string; kind: string; url: string | null; downloadUrl: string | null; duplicate: boolean; hidden: boolean }[];
}

type Kind = 'BONUS' | 'MAIN' | 'SELFIE';

export default function Submissions() {
  const [kind, setKind] = useState<Kind>('BONUS');
  const [status, setStatus] = useState(kind === 'BONUS' ? 'SUBMITTED' : 'all');
  const [team, setTeam] = useState('all');
  const q = useAdmin<{ submissions: Sub[] }>(`/submissions?kind=${kind}`, ['submissions', 'bonus', 'race-admin', 'leaderboard', 'admin']);
  useEffect(() => setStatus(kind === 'BONUS' ? 'SUBMITTED' : 'all'), [kind]);
  const subs = (q.data?.submissions ?? []).filter((s) => s.status !== 'SUPERSEDED' || status === 'SUPERSEDED');
  const teams = [...new Map(subs.map((s) => [s.team.id, s.team.name])).entries()];
  const list = subs.filter((s) => (status === 'all' || s.status === status) && (team === 'all' || s.team.id === team));
  const pending = subs.filter((s) => s.status === 'SUBMITTED').length;

  return (
    <Page eyebrow="Review" title="Submissions">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(['BONUS', 'MAIN', 'SELFIE'] as Kind[]).map((k) => (
          <button key={k} onClick={() => setKind(k)} className={cx('rounded-full px-4 py-2 text-sm font-bold', kind === k ? 'bg-gold text-ink' : 'bg-white/5 text-mute hover:text-fg')}>
            {k === 'BONUS' ? 'Bonus queue' : k === 'MAIN' ? 'Main challenges' : 'Team selfies'}
          </button>
        ))}
        <div className="ml-auto flex gap-2">
          <Select className="!w-40" value={status} onChange={setStatus} options={[{ value: 'all', label: 'All statuses' }, { value: 'SUBMITTED', label: `Pending (${pending})` }, { value: 'APPROVED', label: 'Approved' }, { value: 'REJECTED', label: 'Rejected' }, { value: 'RESUBMIT', label: 'Resubmit requested' }, { value: 'SUPERSEDED', label: 'Superseded' }]} />
          <Select className="!w-36" value={team} onChange={setTeam} options={[{ value: 'all', label: 'All teams' }, ...teams.map(([id, name]) => ({ value: id, label: name }))]} />
        </div>
      </div>
      {q.isLoading ? <Loading /> : q.error ? <ErrorNote error={q.error} /> : list.length === 0 ? (
        <Empty title={kind === 'BONUS' && status === 'SUBMITTED' ? 'Bonus queue is clear' : 'Nothing here'} body="New submissions appear instantly." />
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {list.map((s) => <SubCard key={s.id} s={s} />)}
        </div>
      )}
    </Page>
  );
}

function SubCard({ s }: { s: Sub }) {
  const { run } = useAct();
  const { ask, node } = useAsk();
  const isStreet = s.challenge.scoring === 'STREET_SMART';
  const [street, setStreet] = useState(s.fields?.street_name_verified ?? s.fields?.street_name ?? '');
  const [preview, setPreview] = useState<{ cleanedName: string; matched: string[]; points: number } | null>(null);
  useEffect(() => {
    if (!isStreet) return;
    const t = setTimeout(() => {
      post<{ cleanedName: string; matched: string[]; points: number }>('/api/admin/bonus/street-smart-preview', { name: street }).then(setPreview).catch(() => setPreview(null));
    }, 250);
    return () => clearTimeout(t);
  }, [street, isStreet]);

  const review = (action: 'APPROVE' | 'REJECT' | 'RESUBMIT' | 'REVERSE') => {
    const copy = {
      APPROVE: ['Approve', isStreet ? `Awards ${preview?.points ?? 0} pts for “${preview?.cleanedName ?? street}”. If this team already has an approved Street Smart, the best one counts.` : `Awards ${s.challenge.points} pts to ${s.team.name}.`],
      REJECT: ['Reject', 'The team sees your reason. They can try again while the race is on.'],
      RESUBMIT: ['Ask to resubmit', 'The team sees your note and can send a new attempt.'],
      REVERSE: ['Reverse approval', 'Removes the points again. The submission goes back to pending.'],
    } as const;
    ask({
      title: `${copy[action][0]} — ${s.team.name} · ${s.challenge.title}?`,
      body: copy[action][1],
      reason: action === 'APPROVE' ? undefined : 'required',
      reasonLabel: action === 'APPROVE' ? undefined : 'Reason (shown to the team for reject/resubmit)',
      danger: action === 'REVERSE' || action === 'REJECT',
      confirmLabel: copy[action][0],
      onConfirm: (reason) => run('rev', () => post(`/api/admin/bonus/${s.id}/review`, { action, reason: reason || undefined, streetName: isStreet ? street : undefined }), `${copy[action][0]}d`),
    });
  };

  const compare = s.challenge.referenceUrl && s.challenge.kind === 'BONUS';
  return (
    <Panel
      title={<span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: s.team.color }} />{s.team.name} · <span className="text-mute">{s.challenge.code}</span> {s.challenge.title}</span>}
      actions={<StatusPill status={s.status} />}
    >
      <div className="mb-3 flex flex-wrap gap-2 text-xs text-mute">
        <span>{s.submittedAt ? fmtDateTime(s.submittedAt) : 'not sent'}</span>
        {s.submittedBy && <span>by {s.submittedBy}</span>}
        {s.assignment && <span>Round {s.assignment.round} · {s.assignment.status.replace(/_/g, ' ').toLowerCase()}</span>}
        {s.isLate && <Pill tone="warn">Late</Pill>}
        {s.duplicateFlag && <Pill tone="warn">Possible reused file</Pill>}
        {s.challenge.slots.some((x) => x.kind !== 'text') && s.consentConfirmed && <Pill tone="mute">Consent ✓</Pill>}
      </div>
      <div className={cx('grid gap-2', compare || s.media.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
        {compare && (
          <div>
            <div className="eyebrow mb-1">Reference</div>
            <MediaView kind="IMAGE" url={s.challenge.referenceUrl} className="aspect-[4/5] w-full rounded-xl" fit="contain" />
          </div>
        )}
        {s.media.map((m) => (
          <div key={m.id}>
            <div className="eyebrow mb-1">{s.challenge.slots.find((x) => x.key === m.slotKey)?.label ?? m.slotKey}{m.duplicate && <span className="text-warn"> · duplicate</span>}{m.hidden && <span className="text-bad"> · hidden</span>}</div>
            <MediaView kind={m.kind} url={m.url} downloadUrl={m.downloadUrl} className="aspect-[4/5] w-full rounded-xl" fit="contain" />
            {m.downloadUrl && <a href={m.downloadUrl} className="mt-1 inline-block text-[11px] text-mute underline">Download</a>}
          </div>
        ))}
      </div>
      {s.fields && Object.keys(s.fields).length > 0 && (
        <div className="mt-3 space-y-1 rounded-2xl bg-ink/60 p-3 text-sm">
          {Object.entries(s.fields).map(([k, v]) => (
            <div key={k}><span className="text-mute">{s.challenge.slots.find((x) => x.key === k)?.label ?? k}: </span>{/^https?:\/\//.test(v) ? <a className="break-all text-gold underline" href={v} target="_blank" rel="noreferrer">{v}</a> : <span className="whitespace-pre-wrap">{v}</span>}</div>
          ))}
        </div>
      )}
      {s.reviewNote && <div className="mt-2 text-xs text-mute">Note: “{s.reviewNote}” — {s.reviewedBy} {s.reviewedAt && fmtTime(s.reviewedAt)}</div>}

      {s.challenge.kind === 'BONUS' && (
        <div className="mt-3 border-t border-line pt-3">
          {isStreet && (
            <div className="mb-3">
              <TextField label="Verified street name (as it appears on the sign)" value={street} onChange={setStreet} />
              {preview && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-mute">Counts “{preview.cleanedName}” →</span>
                  {['W', 'N', 'D', 'R', 'R'].map((l, i) => {
                    const hit = preview.matched.filter((x) => x === l).length > (l === 'R' && i === 4 ? 1 : 0);
                    return <span key={i} className={cx('grid h-7 w-7 place-items-center rounded-lg text-sm font-black', hit ? 'bg-gold text-ink' : 'bg-white/10 text-mute')}>{l}</span>;
                  })}
                  <span className="font-black text-gold">{preview.points} pts</span>
                </div>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {s.status === 'SUBMITTED' || s.status === 'RESUBMIT' || s.status === 'REJECTED' ? (
              <>
                <Button size="sm" onClick={() => review('APPROVE')}>Approve{!isStreet ? ` (+${s.challenge.points})` : preview ? ` (+${preview.points})` : ''}</Button>
                {s.status !== 'REJECTED' && <Button size="sm" variant="dark" onClick={() => review('REJECT')}>Reject</Button>}
                {s.status === 'SUBMITTED' && <Button size="sm" variant="dark" onClick={() => review('RESUBMIT')}>Ask to resubmit</Button>}
              </>
            ) : s.status === 'APPROVED' ? (
              <>
                <Pill tone="ok">+{s.awardedPoints ?? 0} pts</Pill>
                {isStreet && preview && preview.points !== s.awardedPoints && <Button size="sm" variant="dark" onClick={() => review('APPROVE')}>Re-score as {preview.points} pts</Button>}
                <Button size="sm" variant="outline" onClick={() => review('REVERSE')}>Reverse…</Button>
              </>
            ) : null}
          </div>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-4 border-t border-line pt-3">
        <Toggle checked={s.includeInPresentation} onChange={(v) => run('pres', () => put(`/api/admin/submissions/${s.id}`, { includeInPresentation: v }))} label="In lunch presentation" />
        {s.challenge.kind === 'BONUS' && <Toggle checked={s.highlight} onChange={(v) => run('hl', () => put(`/api/admin/submissions/${s.id}`, { highlight: v }))} label="Highlight" />}
      </div>
      {node}
    </Panel>
  );
}
