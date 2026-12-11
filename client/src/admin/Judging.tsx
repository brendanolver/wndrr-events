// Judge scoring sheet: each judge scores every main challenge per team, per criterion.
import { useEffect, useState } from 'react';
import { post } from '../lib/api';
import { fmtPoints, fmtTime, cx } from '../lib/format';
import { useMe } from '../lib/auth';
import { Button, ErrorNote, Loading, Pill } from '../components/ui';
import { MediaView } from '../components/media';
import { Page, Panel, Select, StatusPill, useAct, useAdmin } from './common';

interface Item {
  teamId: string; teamName: string; teamColor: string; challengeId: string; challengeTitle: string; challengeCode: string;
  round: number | null; assignmentStatus: string | null; assignmentId: string | null;
  submission: { id: string; submittedAt: string | null; isLate: boolean; duplicateFlag: boolean; fields: Record<string, string> | null; media: { slotKey: string; id: string; kind: string; url: string | null; downloadUrl: string | null }[] } | null;
  status: string; official: number | null; provisional: number; judgeTotals: Record<string, number | null>; byJudge: Record<string, Record<string, number>>; mine: Record<string, number>;
}
interface JData { items: Item[]; criteria: { id: string; key: string; label: string; maxPoints: number }[]; judges: { id: string; name: string }[]; me: string; locked: boolean }

export default function Judging() {
  const q = useAdmin<JData>('/judging', ['judging', 'leaderboard', 'race-admin', 'submissions']);
  const me = useMe();
  const [challenge, setChallenge] = useState('all');
  const [onlyMine, setOnlyMine] = useState(false);
  if (q.isLoading) return <Loading />;
  if (!q.data) return <Page title="Judging"><ErrorNote error={q.error} /></Page>;
  const d = q.data;
  const isJudge = Boolean(me.data?.admin?.isJudge);
  const challenges = [...new Map(d.items.map((i) => [i.challengeId, `${i.challengeCode} · ${i.challengeTitle}`])).entries()];
  const needsMe = (i: Item) => i.submission && d.criteria.some((c) => i.mine[c.key] === undefined);
  const list = d.items.filter((i) => (challenge === 'all' || i.challengeId === challenge) && (!onlyMine || needsMe(i)));
  const mineLeft = d.items.filter(needsMe).length;

  return (
    <Page eyebrow="Judging" title="Score sheet">
      {d.locked && <div className="mb-4 rounded-2xl border border-gold/40 bg-gold/10 px-4 py-3 text-sm text-gold">Results are locked. Unlock them on the Leaderboard to change scores.</div>}
      {!isJudge && <div className="mb-4 rounded-2xl border border-line bg-ink-2 px-4 py-3 text-sm text-mute">You’re signed in as a non-judge admin — read only.</div>}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select className="!w-72" value={challenge} onChange={setChallenge} options={[{ value: 'all', label: 'All main challenges' }, ...challenges.map(([v, l]) => ({ value: v, label: l }))]} />
        {isJudge && (
          <button onClick={() => setOnlyMine(!onlyMine)} className={cx('rounded-full px-4 py-2 text-sm font-bold', onlyMine ? 'bg-gold text-ink' : 'bg-white/5 text-mute')}>
            Still to score ({mineLeft})
          </button>
        )}
        <span className="text-xs text-mute">One judge’s full scores make it official; if {d.judges.map((j) => j.name).join(' & ')} both score it, it’s the average. Scores are hidden from participants.</span>
      </div>
      <div className="space-y-4">
        {list.map((i) => <ScoreRow key={`${i.teamId}:${i.challengeId}`} item={i} d={d} canScore={isJudge && !d.locked} />)}
        {list.length === 0 && <div className="text-sm text-mute">Nothing to show.</div>}
      </div>
    </Page>
  );
}

function ScoreRow({ item: i, d, canScore }: { item: Item; d: JData; canScore: boolean }) {
  const { run, busy } = useAct();
  const [vals, setVals] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) setVals(Object.fromEntries(d.criteria.map((c) => [c.key, i.mine[c.key] === undefined ? '' : String(i.mine[c.key])])));
  }, [i.mine, d.criteria, dirty]);
  const myTotal = d.criteria.reduce((s, c) => s + (Number(vals[c.key]) || 0), 0);
  const invalid = d.criteria.some((c) => vals[c.key] !== '' && (Number(vals[c.key]) < 0 || Number(vals[c.key]) > c.maxPoints || Number.isNaN(Number(vals[c.key]))));
  const save = () => {
    const values = Object.fromEntries(d.criteria.map((c) => [c.key, vals[c.key] === '' ? null : Number(vals[c.key])]));
    run('save', () => post('/api/admin/judging/score', { teamId: i.teamId, challengeId: i.challengeId, values }), `Saved ${i.teamName} · ${i.challengeTitle}`).then((r) => r && setDirty(false));
  };
  return (
    <Panel
      title={<span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: i.teamColor }} />{i.teamName} · <span className="text-mute">{i.challengeCode}</span> {i.challengeTitle}</span>}
      actions={<><StatusPill status={i.status} />{i.official !== null && <Pill tone="gold">Official {fmtPoints(i.official)}</Pill>}</>}
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div>
          {i.submission ? (
            <>
              <div className="mb-2 flex flex-wrap gap-2 text-xs text-mute">
                {i.round && <span>Round {i.round}</span>}
                {i.submission.submittedAt && <span>Sent {fmtTime(i.submission.submittedAt)}</span>}
                {i.submission.isLate && <Pill tone="warn">Late</Pill>}
                {i.submission.duplicateFlag && <Pill tone="warn">Possible reused file</Pill>}
              </div>
              <div className={cx('grid gap-2', i.submission.media.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
                {i.submission.media.map((m) => (
                  <div key={m.id}>
                    <div className="eyebrow mb-1">{/^q\d$/.test(m.slotKey) ? `Question ${m.slotKey.slice(1)}` : m.slotKey}</div>
                    <MediaView kind={m.kind} url={m.url} downloadUrl={m.downloadUrl} className="aspect-video w-full rounded-xl" fit="contain" />
                  </div>
                ))}
              </div>
              {i.submission.fields && Object.entries(i.submission.fields).map(([k, v]) => (
                <div key={k} className="mt-2 text-sm"><span className="text-mute">{k}: </span>{/^https?:\/\//.test(v) ? <a className="break-all text-gold underline" href={v} target="_blank" rel="noreferrer">{v}</a> : v}</div>
              ))}
            </>
          ) : (
            <div className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-mute">
              No submission{i.assignmentStatus ? ` (${i.assignmentStatus.replace(/_/g, ' ').toLowerCase()})` : ''}. Resolve on the race board if needed.
            </div>
          )}
        </div>
        <div>
          <div className="space-y-2">
            {d.criteria.map((c) => (
              <label key={c.key} className="flex items-center gap-3">
                <span className="flex-1 text-sm font-semibold">{c.label} <span className="text-mute">/ {c.maxPoints}</span></span>
                <input
                  type="range" min={0} max={c.maxPoints} step={1} disabled={!canScore}
                  value={Number(vals[c.key]) || 0}
                  onChange={(e) => { setDirty(true); setVals((v) => ({ ...v, [c.key]: e.target.value })); }}
                  className="hidden w-32 accent-[#D4B98B] sm:block"
                />
                <input
                  className="field !w-20 !py-2 text-center tabular" inputMode="decimal" disabled={!canScore}
                  value={vals[c.key] ?? ''} placeholder="—"
                  onChange={(e) => { setDirty(true); setVals((v) => ({ ...v, [c.key]: e.target.value })); }}
                />
              </label>
            ))}
          </div>
          {canScore && (
            <div className="mt-3 flex items-center gap-3">
              <span className="text-sm text-mute">Your total <b className="text-fg tabular">{fmtPoints(myTotal)}</b></span>
              <Button size="sm" className="ml-auto" disabled={invalid || !dirty} loading={busy === 'save'} onClick={save}>Save scores</Button>
            </div>
          )}
          <div className="mt-3 border-t border-line pt-3 text-xs text-mute">
            {d.judges.map((j) => (
              <div key={j.id} className="flex justify-between"><span>{j.name}{j.id === d.me ? ' (you)' : ''}</span><span className="tabular">{i.judgeTotals[j.id] === null || i.judgeTotals[j.id] === undefined ? 'not scored' : fmtPoints(i.judgeTotals[j.id])}</span></div>
            ))}
            <div className="mt-1 flex justify-between font-bold text-fg"><span>Leaderboard figure</span><span className="tabular">{fmtPoints(i.provisional)}{i.official === null ? ' (provisional)' : ''}</span></div>
          </div>
        </div>
      </div>
    </Panel>
  );
}
