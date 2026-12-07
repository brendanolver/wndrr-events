// ADMIN-ONLY live leaderboard: ranking, tiebreakers, issues, joint decisions, lock/unlock, reveal.
import { useState } from 'react';
import { del, post } from '../lib/api';
import { fmtDateTime, fmtPoints, cx } from '../lib/format';
import { Avatar, Button, ErrorNote, Loading, Pill } from '../components/ui';
import { Page, Panel, StatusPill, TextField, useAct, useAdmin, useAsk } from './common';

interface Ranked {
  teamId: string; teamName: string; rank: number; total: number; mainSubtotal: number; bonusSubtotal: number; behindLeader: number; provisional: boolean;
  tiedWith: string[]; pointsTiedWith: string[]; decidedBy: string | null; criterionTotals: Record<string, number>;
  main: Record<string, { status: string; official: number | null; provisional: number }>; bonus: Record<string, number>;
}
interface LB {
  ranked: Ranked[]; issues: { type: string; message: string }[]; max: { perMain: number; main: number; bonus: number; total: number };
  criteria: { key: string; label: string }[]; judges: { id: string; name: string }[];
  mainChallenges: { id: string; code: string; title: string }[]; bonusChallenges: { id: string; code: string; title: string; points: number }[];
  teams: { id: string; name: string; color: string; selfieUrl: string | null }[];
  tieDecisions: { id: string; teamIds: string[]; orderedTeamIds: string[]; reason: string; decidedBy: string; createdAt: string }[];
  tiebreakers: string[]; locked: boolean; lockedAt: string | null; revealed: boolean; pendingBonusCount: number;
}

const tbLabel = (k: string, criteria: LB['criteria']) =>
  k === 'total' ? 'Total' : k === 'main' ? 'Main subtotal' : k === 'bonus' ? 'Bonus subtotal' : k === 'joint-decision' ? 'Joint decision' : k.startsWith('criterion:') ? criteria.find((c) => c.key === k.slice(10))?.label ?? k : k;

export default function Leaderboard() {
  const q = useAdmin<LB>('/leaderboard', ['leaderboard', 'judging', 'bonus', 'race-admin', 'admin']);
  const { run } = useAct();
  const { ask, node } = useAsk();
  const [showBonus, setShowBonus] = useState(false);
  if (q.isLoading) return <Loading />;
  if (!q.data) return <Page title="Leaderboard"><ErrorNote error={q.error} /></Page>;
  const d = q.data;
  const team = (id: string) => d.teams.find((t) => t.id === id);
  const tieGroups = (() => {
    const seen = new Set<string>();
    const out: string[][] = [];
    for (const r of d.ranked) {
      if (!r.tiedWith.length) continue;
      const ids = [r.teamId, ...r.tiedWith].sort();
      if (seen.has(ids.join('|'))) continue;
      seen.add(ids.join('|'));
      out.push(ids);
    }
    return out;
  })();

  return (
    <Page
      eyebrow="Admin only — never on the projector"
      title="Leaderboard"
      actions={<a href="/api/admin/export/scores.csv"><Button size="sm" variant="dark">Export scores CSV</Button></a>}
    >
      <div className="mb-4 rounded-2xl border border-bad/30 bg-bad/5 px-4 py-2 text-xs text-bad">Participants never see scores. Keep this screen off the presentation display until the official reveal.</div>

      <Panel
        title={d.locked ? `Locked ${d.lockedAt ? fmtDateTime(d.lockedAt) : ''}` : 'Live standings (provisional)'}
        actions={<button className="text-xs text-mute underline" onClick={() => setShowBonus(!showBonus)}>{showBonus ? 'Hide' : 'Show'} bonus breakdown</button>}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wider text-mute">
              <tr>
                <th className="py-2 pr-2">#</th>
                <th className="pr-2">Team</th>
                {d.mainChallenges.map((c) => <th key={c.id} className="pr-2 text-right" title={c.title}>{c.code}</th>)}
                <th className="pr-2 text-right">Main</th>
                {showBonus && d.bonusChallenges.map((c) => <th key={c.id} className="pr-2 text-right" title={c.title}>{c.code}</th>)}
                <th className="pr-2 text-right">Bonus</th>
                <th className="pr-2 text-right">Total</th>
                <th className="text-right">Behind</th>
              </tr>
            </thead>
            <tbody>
              {d.ranked.map((r) => {
                const t = team(r.teamId);
                return (
                  <tr key={r.teamId} className="border-t border-line">
                    <td className="py-3 pr-2 text-2xl font-black tabular text-gold">{r.rank}</td>
                    <td className="pr-2">
                      <div className="flex items-center gap-2">
                        <Avatar url={t?.selfieUrl} color={t?.color ?? '#888'} name={r.teamName} size={32} />
                        <div>
                          <div className="font-black">{r.teamName}</div>
                          <div className="flex flex-wrap gap-1">
                            {r.provisional && <Pill tone="warn">Provisional</Pill>}
                            {r.tiedWith.length > 0 && <Pill tone="bad">Tied</Pill>}
                            {r.decidedBy && <Pill tone="mute">Split by {tbLabel(r.decidedBy, d.criteria)}</Pill>}
                          </div>
                        </div>
                      </div>
                    </td>
                    {d.mainChallenges.map((c) => {
                      const m = r.main[c.id];
                      return (
                        <td key={c.id} className="pr-2 text-right tabular" title={m?.status}>
                          <span className={cx(m?.official === null && 'text-warn')}>{fmtPoints(m?.provisional)}</span>
                          {m && m.status !== 'JUDGED' && <div><StatusPill status={m.status} className="!text-[8px]" /></div>}
                        </td>
                      );
                    })}
                    <td className="pr-2 text-right font-bold tabular">{fmtPoints(r.mainSubtotal)}</td>
                    {showBonus && d.bonusChallenges.map((c) => <td key={c.id} className="pr-2 text-right tabular text-mute">{r.bonus[c.id] ?? 0}</td>)}
                    <td className="pr-2 text-right font-bold tabular">{fmtPoints(r.bonusSubtotal)}</td>
                    <td className="pr-2 text-right text-xl font-black tabular">{fmtPoints(r.total)}</td>
                    <td className="text-right tabular text-mute">{r.behindLeader > 0 ? `−${fmtPoints(r.behindLeader)}` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-3 text-xs text-mute">
          Max: {d.max.perMain} per main challenge ({d.max.main} main) + {d.max.bonus} bonus = {d.max.total}. Tiebreakers in order: {d.tiebreakers.map((k) => tbLabel(k, d.criteria)).join(' → ')} → joint decision.
        </div>
      </Panel>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title={`Before locking${d.issues.length ? ` (${d.issues.length})` : ''}`}>
          {d.issues.length === 0 ? <div className="text-sm text-ok">✓ Everything is resolved. Ready to lock.</div> : (
            <ul className="space-y-1.5 text-sm">
              {d.issues.map((x, i) => <li key={i} className="flex gap-2"><Pill tone={x.type === 'TIE' ? 'bad' : 'warn'}>{x.type}</Pill><span>{x.message}</span></li>)}
            </ul>
          )}
        </Panel>

        <Panel title="Lock & reveal">
          {!d.locked ? (
            <>
              <p className="mb-3 text-sm text-mute">Locking freezes the official results (snapshot) and loads the reveal slides. Scores and bonus reviews can’t change while locked.</p>
              <Button
                className="w-full" disabled={d.issues.length > 0}
                onClick={() => ask({ title: 'Lock the final results?', body: <>Final order: {d.ranked.map((r) => `${r.rank}. ${r.teamName} (${fmtPoints(r.total)})`).join(' · ')}</>, confirmLabel: 'Lock results', onConfirm: () => run('lock', () => post('/api/admin/results/lock'), 'Results locked') })}
              >Lock results</Button>
            </>
          ) : d.revealed ? (
            <div className="text-sm text-ok">Results have been revealed to everyone. 🏆</div>
          ) : (
            <div className="space-y-3">
              <Button
                className="w-full" size="lg"
                onClick={() => ask({ title: 'Reveal the winner to EVERYONE?', body: 'Every phone shows the results and the stage moves to “Results revealed”. This can’t be undone.', typeToConfirm: 'REVEAL', confirmLabel: 'Reveal results', onConfirm: () => run('reveal', () => post('/api/admin/results/reveal'), 'Results revealed') })}
              >Reveal results to everyone</Button>
              <Button className="w-full" variant="outline" onClick={() => ask({ title: 'Unlock results?', body: 'Removes the snapshot so scores can change again.', reason: 'required', danger: true, confirmLabel: 'Unlock', onConfirm: (reason) => run('unlock', () => post('/api/admin/results/unlock', { reason }), 'Results unlocked') })}>Unlock (with reason)…</Button>
              <p className="text-xs text-mute">Tip: run the reveal slides on the presentation screen first, then press reveal so phones light up at the same moment.</p>
            </div>
          )}
        </Panel>
      </div>

      {(tieGroups.length > 0 || d.tieDecisions.length > 0) && (
        <Panel title="Joint decisions (unbreakable ties)" className="mt-4">
          {tieGroups.map((ids) => <TieForm key={ids.join('|')} ids={ids} teams={d.teams} disabled={d.locked} />)}
          {d.tieDecisions.length > 0 && (
            <ul className="mt-3 space-y-2 text-sm">
              {d.tieDecisions.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-ink/60 px-3 py-2">
                  <span className="font-bold">{t.orderedTeamIds.map((id) => team(id)?.name).join(' > ')}</span>
                  <span className="text-mute">“{t.reason}” — {t.decidedBy}, {fmtDateTime(t.createdAt)}</span>
                  {!d.locked && <button className="ml-auto text-xs text-mute underline" onClick={() => ask({ title: 'Delete this decision?', danger: true, onConfirm: () => run('deltie', () => del(`/api/admin/tie-decision/${t.id}`), 'Decision removed') })}>Delete</button>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
      {node}
    </Page>
  );
}

function TieForm({ ids, teams, disabled }: { ids: string[]; teams: LB['teams']; disabled: boolean }) {
  const { run, busy } = useAct();
  const [order, setOrder] = useState(ids);
  const [reason, setReason] = useState('');
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    const n = [...order];
    [n[i], n[j]] = [n[j], n[i]];
    setOrder(n);
  };
  return (
    <div className="rounded-2xl border border-bad/30 bg-bad/5 p-3">
      <div className="mb-2 text-sm font-bold text-bad">Still tied after every tiebreaker — Brendan & Lucy decide the order:</div>
      <ol className="mb-3 space-y-1">
        {order.map((id, i) => (
          <li key={id} className="flex items-center gap-2">
            <span className="w-5 font-black tabular">{i + 1}.</span>
            <span className="flex-1 font-semibold">{teams.find((t) => t.id === id)?.name}</span>
            <button className="rounded-lg bg-white/10 px-2" onClick={() => move(i, -1)} aria-label="Move up">↑</button>
            <button className="rounded-lg bg-white/10 px-2" onClick={() => move(i, 1)} aria-label="Move down">↓</button>
          </li>
        ))}
      </ol>
      <TextField label="Reason (recorded)" value={reason} onChange={setReason} />
      <Button className="mt-2" size="sm" disabled={disabled || !reason.trim()} loading={busy === 'tie'} onClick={() => run('tie', () => post('/api/admin/tie-decision', { teamIds: ids, orderedTeamIds: order, reason }), 'Decision recorded')}>Record decision</Button>
    </div>
  );
}
