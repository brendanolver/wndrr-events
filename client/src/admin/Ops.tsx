// Readiness checklist, printable run sheet, test events & simulation, audit log + exports.
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { EventSettings, SecretDestination } from '../../../shared/types';
import { del, post, put } from '../lib/api';
import { connectRealtime } from '../lib/realtime';
import { fmtDateTime, fmtTime, cx } from '../lib/format';
import { Button, Empty, ErrorNote, Loading, Pill } from '../components/ui';
import { Page, Panel, Select, TextField, toast, useAct, useAdmin, useAsk } from './common';

// ───────────────────────── Readiness ─────────────────────────

interface ReadyItem { key: string; label: string; manual: { done: boolean; note?: string; by?: string; at?: string }; auto: { ok: boolean; detail: string } | null }
export function Readiness() {
  const q = useAdmin<{ items: ReadyItem[] }>('/readiness', ['admin', 'settings', 'readiness']);
  const { run } = useAct();
  const [notes, setNotes] = useState<Record<string, string>>({});
  if (q.isLoading) return <Loading />;
  if (!q.data) return <Page title="Readiness"><ErrorNote error={q.error} /></Page>;
  const done = q.data.items.filter((i) => i.manual.done).length;
  return (
    <Page eyebrow="Before Friday" title={`Readiness ${done}/${q.data.items.length}`}>
      <Panel>
        <ul className="divide-y divide-line">
          {q.data.items.map((i) => (
            <li key={i.key} className="flex flex-wrap items-start gap-3 py-3">
              <button
                onClick={() => run('r', () => put(`/api/admin/readiness/${i.key}`, { done: !i.manual.done, note: notes[i.key] ?? i.manual.note }))}
                className={cx('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg border text-sm font-black', i.manual.done ? 'border-ok bg-ok text-ink' : 'border-line')}
                aria-label={i.manual.done ? 'Mark not done' : 'Mark done'}
              >{i.manual.done ? '✓' : ''}</button>
              <div className="min-w-[220px] flex-1">
                <div className={cx('font-semibold', i.manual.done && 'text-mute line-through')}>{i.label}</div>
                {i.auto && <div className={cx('text-xs', i.auto.ok ? 'text-ok' : 'text-warn')}>{i.auto.ok ? '✓' : '•'} {i.auto.detail}</div>}
                {i.manual.by && <div className="text-[11px] text-mute">{i.manual.done ? 'Done' : 'Updated'} by {i.manual.by}{i.manual.at && `, ${fmtDateTime(i.manual.at)}`}</div>}
              </div>
              <input
                className="field !w-64 !py-1.5 text-sm" placeholder="Note"
                value={notes[i.key] ?? i.manual.note ?? ''}
                onChange={(e) => setNotes({ ...notes, [i.key]: e.target.value })}
                onBlur={() => notes[i.key] !== undefined && notes[i.key] !== (i.manual.note ?? '') && run('n', () => put(`/api/admin/readiness/${i.key}`, { done: i.manual.done, note: notes[i.key] }), 'Note saved')}
              />
            </li>
          ))}
        </ul>
      </Panel>
    </Page>
  );
}

// ───────────────────────── Run sheet ─────────────────────────

interface RunSheet {
  event: { name: string; startsAt: string; timezone: string };
  settings: EventSettings; secret: SecretDestination;
  itinerary: { id: string; startsAt: string | null; timeLabel: string | null; title: string; locationName: string | null; address: string | null; description: string | null; isSecret: boolean; provisional: boolean; visibility: string }[];
  teams: { id: string; name: string; color: string; captain: string | null; members: string[] }[];
  rotation: { round: number; teams: { team: string; challenge: string }[] }[];
  challenges: { code: string; kind: string; title: string; instructions: string | null; requirements: string[] | null; points: number; scoring: string }[];
  questions: { number: number; text: string; category: string; eligible: boolean }[];
  dealt: { team: string; questions: string[] }[];
  criteria: { label: string; maxPoints: number }[];
  stages: { key: string; label: string }[];
}

export function RunSheetPage() {
  const q = useAdmin<RunSheet>('/runsheet', ['admin', 'settings', 'itinerary', 'teams', 'challenges', 'questions']);
  if (q.isLoading) return <Loading />;
  if (!q.data) return <Page title="Run sheet"><ErrorNote error={q.error} /></Page>;
  const d = q.data;
  const s = d.settings;
  const H = ({ children }: { children: string }) => <h2 className="mb-2 mt-6 border-b border-line pb-1 text-sm font-black uppercase tracking-[0.14em] print:border-black">{children}</h2>;
  return (
    <div className="runsheet mx-auto max-w-4xl px-4 py-6 print:max-w-none print:p-0 print:text-black">
      <style>{`@media print { .runsheet, .runsheet * { color:#000 !important; background:transparent !important; border-color:#999 !important } .runsheet a { text-decoration:none } .page-break { break-before: page } }`}</style>
      <div className="mb-4 flex items-center justify-between no-print">
        <div className="eyebrow">Printable — admin only (contains secret destination)</div>
        <Button size="sm" onClick={() => window.print()}>Print</Button>
      </div>
      <h1 className="display text-4xl">{d.event.name} — Run sheet</h1>
      <div className="mt-1 text-sm text-mute">{fmtDateTime(d.event.startsAt, d.event.timezone)} · {s.meetingLocation.name}, {s.meetingLocation.address.replace(/\n/g, ', ')}</div>

      <H>Run of day</H>
      <table className="w-full text-sm">
        <tbody>
          {d.itinerary.map((i) => (
            <tr key={i.id} className="border-b border-line/50 align-top">
              <td className="w-24 py-1.5 pr-2 font-bold tabular">{i.timeLabel ?? fmtTime(i.startsAt, d.event.timezone)}</td>
              <td className="py-1.5">
                <b>{i.title}</b>{i.isSecret && ' (secret)'}{i.provisional && ' (provisional)'}{i.visibility === 'HIDDEN' && ' (hidden)'}
                {i.locationName && <div className="text-mute">{i.locationName}{i.address ? ` — ${i.address.replace(/\n/g, ', ')}` : ''}</div>}
                {i.description && <div className="text-mute">{i.description}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <H>Teams</H>
      <div className="grid grid-cols-3 gap-4 text-sm">
        {d.teams.map((t) => (
          <div key={t.id}>
            <div className="font-black">{t.name}</div>
            <div className="text-mute">Captain: {t.captain ?? '—'}</div>
            <ul>{t.members.map((m) => <li key={m}>{m}</li>)}</ul>
          </div>
        ))}
      </div>

      <H>{`Race rotation (${s.race.challengeMinutes} min + ${s.race.transitionMinutes} min transition)`}</H>
      <table className="w-full text-sm">
        <thead><tr className="text-left text-mute"><th className="py-1">Round</th>{d.teams.map((t) => <th key={t.id}>{t.name}</th>)}</tr></thead>
        <tbody>{d.rotation.map((r) => <tr key={r.round} className="border-t border-line/50"><td className="py-1 font-bold">R{r.round}</td>{r.teams.map((t) => <td key={t.team}>{t.challenge}</td>)}</tr>)}</tbody>
      </table>

      <H>Secret destination</H>
      <div className="text-sm">
        <b>{d.secret.name} {d.secret.subtitle}</b> {!d.secret.verified && <span className="font-bold">(UNVERIFIED)</span>}
        <div>{d.secret.address.replace(/\n/g, ', ')}</div>
        <div>{d.secret.drinksInfo} · Lunch {d.secret.lunchTime}</div>
      </div>

      <H>Judging</H>
      <div className="text-sm">{d.criteria.map((c) => `${c.label} ${c.maxPoints}`).join(' · ')} — one judge’s full scores are official (average if both judges score). Tiebreakers: {s.scoring.tiebreakers.join(' → ')} → joint decision.</div>

      <div className="page-break" />
      <H>Challenges</H>
      <div className="space-y-3 text-sm">
        {d.challenges.map((c) => (
          <div key={c.code}>
            <b>{c.code} · {c.title}</b> <span className="text-mute">({c.kind.toLowerCase()}, {c.scoring === 'JUDGED' ? 'judged' : c.scoring === 'NONE' ? 'unscored' : `${c.points} pts`})</span>
            {c.instructions && <div className="whitespace-pre-wrap text-mute">{c.instructions}</div>}
            {c.requirements && c.requirements.length > 0 && <ul className="list-disc pl-5">{c.requirements.map((r) => <li key={r}>{r}</li>)}</ul>}
          </div>
        ))}
      </div>

      {d.dealt.some((x) => x.questions.length) && (
        <>
          <H>NO FILTER — dealt questions</H>
          <div className="grid grid-cols-3 gap-4 text-sm">
            {d.dealt.map((x) => <div key={x.team}><b>{x.team}</b><ol className="list-decimal pl-5">{x.questions.map((q) => <li key={q}>{q}</li>)}</ol></div>)}
          </div>
        </>
      )}

      <H>Stages</H>
      <ol className="list-decimal pl-5 text-sm">{d.stages.map((x) => <li key={x.key}>{x.label}</li>)}</ol>
    </div>
  );
}

// ───────────────────────── Testing ─────────────────────────

interface EventsList { events: { id: string; name: string; slug: string; isTest: boolean; isPrimary: boolean; stage: string }[] }
export function Testing() {
  const me = useAdmin<{ event: { id: string; name: string; isTest: boolean; isPrimary: boolean } }>('/me', ['admin']);
  const events = useAdmin<EventsList>('/events', ['admin']);
  const { run, busy } = useAct();
  const { ask, node } = useAsk();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [out, setOut] = useState<Record<string, number> | null>(null);
  if (me.isLoading) return <Loading />;
  const ev = me.data?.event;
  const switchTo = async (id: string) => {
    await post('/api/admin/events/select', { eventId: id });
    connectRealtime(qc);
    await qc.invalidateQueries();
    toast('Switched event');
  };
  const sims = [
    ['captains', 'Pick captains'], ['selfies', 'Team selfies'], ['main', 'Main submissions'], ['bonus', 'Bonus submissions'],
    ['approvals', 'Approve bonuses'], ['scores', 'Judge scores'], ['drinks', 'Drinks orders'], ['all', 'Everything'],
  ] as const;
  return (
    <Page eyebrow="Rehearsal" title="Test events">
      <p className="mb-4 max-w-3xl text-sm text-mute">
        A test event is a full copy of the live setup (challenges, questions, menu, names) with its own invite links, race, scores and media. Simulations and resets only ever touch test events — the live event is protected on the server.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Events">
          <ul className="divide-y divide-line">
            {(events.data?.events ?? []).map((e) => (
              <li key={e.id} className="flex items-center gap-2 py-2">
                <span className="font-semibold">{e.name}</span>
                {e.isPrimary && <Pill tone="gold">Live</Pill>}
                {e.isTest && <Pill tone="warn">Test</Pill>}
                <span className="text-xs text-mute">{e.stage.replace(/_/g, ' ').toLowerCase()}</span>
                {e.id === ev?.id ? <Pill tone="ok" className="ml-auto">Selected</Pill> : <Button size="sm" variant="ghost" className="ml-auto" onClick={() => switchTo(e.id)}>Switch</Button>}
              </li>
            ))}
          </ul>
          <Button className="mt-3" variant="dark" loading={busy === 'create'} onClick={() => run('create', async () => {
            const r = await post<{ event: { id: string; name: string } }>('/api/admin/testing/create');
            await switchTo(r.event.id);
            return r;
          }, 'Test event created')}>+ New test event (copy of live)</Button>
        </Panel>

        <Panel title={ev?.isTest ? `Simulate — ${ev.name}` : 'Simulate'}>
          {!ev?.isTest ? (
            <Empty title="You’re on the live event" body="Switch to a test event to run simulations, reset or delete." />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                {sims.map(([k, l]) => (
                  <Button key={k} size="sm" variant={k === 'all' ? 'gold' : 'dark'} loading={busy === k} onClick={() => run(k, () => post<Record<string, number>>('/api/admin/testing/simulate', { what: k }), `Simulated: ${l}`).then((r) => r && setOut(r))}>{l}</Button>
                ))}
              </div>
              {out && <pre className="mt-3 rounded-xl bg-ink p-3 text-xs text-mute">{JSON.stringify(out, null, 2)}</pre>}
              <p className="mt-2 text-xs text-mute">Simulated media are placeholder graphics. Start the race first for main/bonus submissions. Team invite links for this test event are on Teams & invites.</p>
              <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-3">
                <Button size="sm" variant="outline" onClick={() => ask({ title: `Reset “${ev.name}”?`, body: 'Wipes race progress, submissions, scores, orders and media on this TEST event, keeping its setup.', danger: true, typeToConfirm: ev.name, confirmLabel: 'Reset test event', onConfirm: () => run('reset', () => post('/api/admin/testing/reset', { confirm: ev.name }), 'Test event reset') })}>Reset this test event…</Button>
                <Button size="sm" variant="outline" onClick={() => ask({ title: `Delete “${ev.name}”?`, body: 'Removes the test event entirely. You’ll be switched back to the live event.', danger: true, typeToConfirm: ev.name, confirmLabel: 'Delete', onConfirm: () => run('delete', async () => {
                  await del('/api/admin/testing/event', { confirm: ev.name });
                  connectRealtime(qc);
                  await qc.invalidateQueries();
                  nav('/admin');
                }, 'Test event deleted') })}>Delete this test event…</Button>
              </div>
            </>
          )}
        </Panel>
      </div>
      {node}
    </Page>
  );
}

// ───────────────────────── Audit ─────────────────────────

interface Log { id: string; createdAt: string; actorType: string | null; actorName: string | null; action: string; entity: string | null; entityId: string | null; data: unknown }
export function Audit() {
  const [limit, setLimit] = useState('200');
  const q = useAdmin<{ logs: Log[] }>(`/audit?limit=${limit}`, ['admin', 'audit', 'leaderboard', 'bonus', 'race-admin', 'teams']);
  const [actor, setActor] = useState('all');
  const [text, setText] = useState('');
  const logs = (q.data?.logs ?? []).filter((l) => (actor === 'all' || (l.actorName ?? 'System') === actor) && (!text || `${l.action} ${JSON.stringify(l.data ?? '')}`.toLowerCase().includes(text.toLowerCase())));
  const actors = [...new Set((q.data?.logs ?? []).map((l) => l.actorName ?? 'System'))];
  return (
    <Page
      eyebrow="Records"
      title="Audit log"
      actions={<>
        <a href="/api/admin/export/scores.csv"><Button size="sm" variant="dark">Scores CSV</Button></a>
        <a href="/api/admin/export/teams.csv"><Button size="sm" variant="dark">Teams CSV</Button></a>
        <a href="/api/admin/drinks/export.csv"><Button size="sm" variant="dark">Drinks CSV</Button></a>
      </>}
    >
      <div className="mb-3 flex flex-wrap gap-2">
        <TextField value={text} onChange={setText} placeholder="Search actions…" className="min-w-[220px] flex-1" />
        <Select className="!w-44" value={actor} onChange={setActor} options={[{ value: 'all', label: 'Everyone' }, ...actors.map((a) => ({ value: a, label: a }))]} />
        <Select className="!w-32" value={limit} onChange={setLimit} options={[{ value: '200', label: 'Last 200' }, { value: '1000', label: 'Last 1000' }]} />
      </div>
      {q.isLoading ? <Loading /> : q.error ? <ErrorNote error={q.error} /> : (
        <Panel>
          <ul className="divide-y divide-line text-sm">
            {logs.map((l) => (
              <li key={l.id} className="flex flex-wrap gap-x-3 py-2">
                <span className="w-36 shrink-0 tabular text-mute">{fmtDateTime(l.createdAt)}</span>
                <span className="w-28 shrink-0 font-semibold">{l.actorName ?? 'System'}</span>
                <span className="font-mono text-gold">{l.action}</span>
                {l.data != null && <span className="min-w-0 flex-1 truncate text-xs text-mute" title={JSON.stringify(l.data)}>{JSON.stringify(l.data)}</span>}
              </li>
            ))}
            {logs.length === 0 && <li className="py-3 text-mute">No entries.</li>}
          </ul>
        </Panel>
      )}
    </Page>
  );
}
