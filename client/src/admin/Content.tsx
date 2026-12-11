// Content: challenges editor, NO FILTER question bank, scoring criteria.
import { useMemo, useState } from 'react';
import { QUESTION_CATEGORIES, QUESTION_CATEGORY_LABELS } from '../../../shared/constants';
import type { SubmissionSlot } from '../../../shared/types';
import { del, post, put } from '../lib/api';
import { cx } from '../lib/format';
import { Button, ErrorNote, Loading, Pill, Sheet } from '../components/ui';
import { MediaView } from '../components/media';
import { Page, Panel, Select, TextField, Toggle, UploadButton, useAct, useAdmin, useAsk } from './common';

type Tab = 'challenges' | 'questions' | 'criteria';

export default function Content() {
  const [tab, setTab] = useState<Tab>('challenges');
  return (
    <Page eyebrow="Content" title={tab === 'challenges' ? 'Challenges' : tab === 'questions' ? 'NO FILTER questions' : 'Scoring criteria'}>
      <div className="mb-4 flex gap-2">
        {(['challenges', 'questions', 'criteria'] as Tab[]).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={cx('rounded-full px-4 py-2 text-sm font-bold capitalize', tab === t ? 'bg-gold text-ink' : 'bg-white/5 text-mute hover:text-fg')}>{t}</button>
        ))}
      </div>
      {tab === 'challenges' && <Challenges />}
      {tab === 'questions' && <Questions />}
      {tab === 'criteria' && <Criteria />}
    </Page>
  );
}

// ───────────────────────── Challenges ─────────────────────────

interface Challenge {
  id: string; kind: 'SELFIE' | 'MAIN' | 'BONUS'; code: string; title: string; tagline: string | null; description: string | null; instructions: string | null;
  requirements: string[] | null; hints: string[] | null; slots: SubmissionSlot[]; points: number; scoring: string; submissionLabel: string | null;
  requiresConsent: boolean; consentText: string | null; referenceMediaId: string | null; referenceUrl: string | null; referenceLabel: string | null;
  externalLink: string | null; externalLinkLabel: string | null; active: boolean; sortOrder: number; submissionCount: number;
}

function Challenges() {
  const q = useAdmin<{ challenges: Challenge[] }>('/challenges', ['challenges']);
  const { run } = useAct();
  const [edit, setEdit] = useState<Challenge | null>(null);
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorNote error={q.error} />;
  const groups: { kind: Challenge['kind']; label: string }[] = [{ kind: 'SELFIE', label: 'Team selfie' }, { kind: 'MAIN', label: 'Main challenges' }, { kind: 'BONUS', label: 'Bonus challenges' }];
  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <Panel
          key={g.kind}
          title={g.label}
          actions={g.kind === 'BONUS' && <Button size="sm" variant="dark" onClick={() => run('new', () => post<{ challenge: Challenge }>('/api/admin/challenges', { title: 'New bonus challenge' }), 'Bonus challenge added')}>+ Add bonus</Button>}
        >
          <div className="grid gap-2 md:grid-cols-2">
            {q.data.challenges.filter((c) => c.kind === g.kind).map((c) => (
              <button key={c.id} onClick={() => setEdit(c)} className={cx('rounded-2xl border border-line bg-ink/60 p-3 text-left hover:border-gold/50', !c.active && 'opacity-50')}>
                <div className="flex items-center gap-2 text-[11px] font-bold text-mute">
                  {c.code}
                  <span>· {c.scoring === 'JUDGED' ? 'Judged' : c.scoring === 'NONE' ? 'Unscored' : `${c.points} pts`}</span>
                  {!c.active && <Pill tone="mute">Inactive</Pill>}
                  {c.referenceMediaId === null && c.code === 'B01' && <Pill tone="warn">Needs reference image</Pill>}
                  {c.submissionCount > 0 && <span className="ml-auto">{c.submissionCount} submissions</span>}
                </div>
                <div className="mt-1 font-black">{c.title}</div>
                {c.tagline && <div className="text-sm text-mute">{c.tagline}</div>}
              </button>
            ))}
          </div>
        </Panel>
      ))}
      {edit && <ChallengeSheet challenge={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ChallengeSheet({ challenge, onClose }: { challenge: Challenge; onClose: () => void }) {
  const { run, busy } = useAct();
  const { ask, node } = useAsk();
  const [c, setC] = useState({
    ...challenge,
    requirementsText: (challenge.requirements ?? []).join('\n'),
    hintsText: (challenge.hints ?? []).join('\n'),
    slotsText: JSON.stringify(challenge.slots, null, 2),
  });
  const [refUrl, setRefUrl] = useState(challenge.referenceUrl);
  const set = (p: Partial<typeof c>) => setC((x) => ({ ...x, ...p }));
  const slotsCheck = useMemo(() => validateSlots(c.slotsText), [c.slotsText]);
  const save = () => {
    if (!slotsCheck.ok) return;
    const body = {
      title: c.title, tagline: c.tagline || null, description: c.description || null, instructions: c.instructions || null,
      requirements: lines(c.requirementsText), hints: lines(c.hintsText), slots: slotsCheck.slots,
      points: Number(c.points) || 0, scoring: c.scoring, submissionLabel: c.submissionLabel || null,
      requiresConsent: c.requiresConsent, consentText: c.consentText || null, referenceLabel: c.referenceLabel || null,
      externalLink: c.externalLink || null, externalLinkLabel: c.externalLinkLabel || null, active: c.active, sortOrder: Number(c.sortOrder) || 0,
    };
    run('save', () => put(`/api/admin/challenges/${c.id}`, body), 'Challenge saved').then((r) => r && onClose());
  };
  return (
    <Sheet open onClose={onClose} title={`${c.code} · ${challenge.title}`}>
      <div className="space-y-3">
        <TextField label="Title" value={c.title} onChange={(v) => set({ title: v })} />
        <TextField label="Tagline" value={c.tagline} onChange={(v) => set({ tagline: v })} />
        <TextField label="Short description" value={c.description} onChange={(v) => set({ description: v })} multiline rows={2} />
        <TextField label="Instructions" value={c.instructions} onChange={(v) => set({ instructions: v })} multiline rows={5} />
        <TextField label="Requirements" hint="one per line" value={c.requirementsText} onChange={(v) => set({ requirementsText: v })} multiline rows={4} />
        <TextField label="Hints" hint="one per line — only verified info" value={c.hintsText} onChange={(v) => set({ hintsText: v })} multiline rows={3} />
        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="eyebrow mb-1">Scoring</div>
            <Select value={c.scoring} onChange={(v) => set({ scoring: v })} options={[{ value: 'JUDGED', label: 'Judged (criteria)' }, { value: 'FIXED', label: 'Fixed points' }, { value: 'STREET_SMART', label: 'Street Smart letters' }, { value: 'NONE', label: 'Unscored' }]} />
          </div>
          <TextField label="Points (max)" type="number" value={c.points} onChange={(v) => set({ points: Number(v) })} />
        </div>
        <TextField label="Submission label" value={c.submissionLabel} onChange={(v) => set({ submissionLabel: v })} />
        <label className="block">
          <div className="mb-1 flex justify-between"><span className="eyebrow">Submission slots (JSON)</span><span className={cx('text-[11px]', slotsCheck.ok ? 'text-ok' : 'text-bad')}>{slotsCheck.ok ? `${slotsCheck.slots.length} slot(s) OK` : slotsCheck.error}</span></div>
          <textarea className="field font-mono text-xs" rows={8} value={c.slotsText} onChange={(e) => set({ slotsText: e.target.value })} spellCheck={false} />
          <div className="mt-1 text-[11px] text-mute">Each slot: {'{ key, label, kind: image|video|media|url|text, required, help?, validate?: "instagram", multiline? }'}. Campaign slides pair keys “original” + “recreation”.</div>
        </label>
        <Toggle checked={c.requiresConsent} onChange={(v) => set({ requiresConsent: v })} label="Requires consent confirmation" />
        {c.requiresConsent && <TextField label="Consent text" value={c.consentText} onChange={(v) => set({ consentText: v })} multiline rows={2} />}
        <div className="rounded-2xl border border-line bg-ink p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="eyebrow">Reference image (shown to teams + used for side-by-side slides)</span>
            <UploadButton purpose="REFERENCE" label={refUrl ? 'Replace' : 'Upload'} onUploaded={async (mediaId) => {
              await run('ref', () => put(`/api/admin/challenges/${c.id}`, { referenceMediaId: mediaId }), 'Reference image saved');
              setRefUrl(null);
            }} />
          </div>
          {refUrl ? <MediaView kind="IMAGE" url={refUrl} className="max-h-56 w-full rounded-xl" fit="contain" /> : <div className="text-sm text-mute">{challenge.referenceMediaId ? 'Saved (reopen to preview).' : 'None.'}</div>}
          {challenge.referenceMediaId && (
            <button className="mt-2 text-xs text-mute underline" onClick={() => run('unref', () => put(`/api/admin/challenges/${c.id}`, { referenceMediaId: null }), 'Reference removed').then(() => setRefUrl(null))}>Remove reference</button>
          )}
          <TextField className="mt-2" label="Reference label" value={c.referenceLabel} onChange={(v) => set({ referenceLabel: v })} placeholder="THE ORIGINAL" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <TextField label="External link" value={c.externalLink} onChange={(v) => set({ externalLink: v })} placeholder="https://…" />
          <TextField label="Link label" value={c.externalLinkLabel} onChange={(v) => set({ externalLinkLabel: v })} />
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Toggle checked={c.active} onChange={(v) => set({ active: v })} label="Active" />
          <TextField label="Sort" type="number" value={c.sortOrder} onChange={(v) => set({ sortOrder: Number(v) })} className="w-24" />
        </div>
        {challenge.submissionCount > 0 && <div className="rounded-xl bg-warn/10 px-3 py-2 text-xs text-warn">This challenge already has {challenge.submissionCount} submission(s). Changing slots won’t alter them.</div>}
        <Button className="w-full" loading={busy === 'save'} disabled={!slotsCheck.ok} onClick={save}>Save challenge</Button>
        {challenge.kind === 'BONUS' && challenge.submissionCount === 0 && (
          <Button className="w-full" variant="outline" onClick={() => ask({ title: `Delete ${challenge.code}?`, danger: true, confirmLabel: 'Delete', onConfirm: () => run('del', () => del(`/api/admin/challenges/${c.id}`), 'Deleted').then(() => onClose()) })}>Delete bonus challenge…</Button>
        )}
      </div>
      {node}
    </Sheet>
  );
}

const lines = (t: string) => t.split('\n').map((x) => x.trim()).filter(Boolean);

function validateSlots(text: string): { ok: true; slots: SubmissionSlot[] } | { ok: false; error: string } {
  let v: unknown;
  try { v = JSON.parse(text); } catch { return { ok: false, error: 'Not valid JSON' }; }
  if (!Array.isArray(v) || v.length < 1 || v.length > 6) return { ok: false, error: 'Need 1–6 slots' };
  const keys = new Set<string>();
  for (const s of v as Record<string, unknown>[]) {
    if (typeof s.key !== 'string' || !/^[a-z0-9_]+$/.test(s.key)) return { ok: false, error: 'Each key: lowercase letters, digits, _' };
    if (keys.has(s.key)) return { ok: false, error: `Duplicate key ${s.key}` };
    keys.add(s.key);
    if (typeof s.label !== 'string' || !s.label) return { ok: false, error: `${s.key}: label required` };
    if (!['image', 'video', 'media', 'url', 'text'].includes(String(s.kind))) return { ok: false, error: `${s.key}: bad kind` };
    if (typeof s.required !== 'boolean') return { ok: false, error: `${s.key}: required must be true/false` };
    if (s.validate !== undefined && s.validate !== 'instagram') return { ok: false, error: `${s.key}: validate can only be "instagram"` };
  }
  return { ok: true, slots: v as SubmissionSlot[] };
}

// ───────────────────────── Questions ─────────────────────────

interface Question { id: string; number: number; text: string; category: string; active: boolean; flagged: boolean; flagReason: string | null; approved: boolean; replaceable: boolean; assignedTo: string | null }
interface QData {
  questions: Question[];
  assignments: { teamId: string; teamName: string; items: { id: string; slot: number; status: string; text: string; category: string; replacedReason: string | null; replacedBy: string | null }[] }[];
  status: { allocated: boolean; validation: { ok: boolean; needed: number; eligible: number; byCategory: Record<string, { needed: number; eligible: number }>; messages: string[] } };
}

function Questions() {
  const q = useAdmin<QData>('/questions', ['questions']);
  const { run } = useAct();
  const { ask, node } = useAsk();
  const [filter, setFilter] = useState<'all' | 'flagged' | 'eligible' | 'inactive'>('all');
  const [edit, setEdit] = useState<Question | null>(null);
  const [adding, setAdding] = useState(false);
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorNote error={q.error} />;
  const { questions, assignments, status } = q.data;
  const eligible = (x: Question) => x.active && (!x.flagged || x.approved);
  const list = questions.filter((x) => filter === 'all' || (filter === 'flagged' ? x.flagged : filter === 'eligible' ? eligible(x) : !x.active));
  const teamName = (id: string | null) => assignments.find((a) => a.teamId === id)?.teamName;
  const patch = (x: Question, p: Partial<Question>) => run('q', () => put(`/api/admin/questions/${x.id}`, p));

  return (
    <div className="space-y-4">
      <Panel
        title="Pool status"
        actions={
          status.allocated ? (
            <Button size="sm" variant="outline" onClick={() => ask({ title: 'Re-deal all questions?', body: 'Every team gets a fresh set. Only possible before the race starts. Teams who already saw theirs will see new ones.', danger: true, confirmLabel: 'Re-deal', onConfirm: () => run('deal', () => post('/api/admin/questions/allocate', { force: true }), 'Questions re-dealt') })}>Re-deal</Button>
          ) : (
            <Button size="sm" disabled={!status.validation.ok} onClick={() => ask({ title: 'Deal questions now?', body: 'Each team gets its own unique set (they stay hidden until NO FILTER unlocks for them). Starting the race does this automatically.', onConfirm: () => run('deal', () => post('/api/admin/questions/allocate', { force: false }), 'Questions dealt') })}>Deal questions</Button>
          )
        }
      >
        <div className="flex flex-wrap gap-3 text-sm">
          <Pill tone={status.validation.ok ? 'ok' : 'bad'}>{status.validation.ok ? 'Ready' : 'Not enough eligible'}</Pill>
          <span>{status.validation.eligible} eligible{status.allocated ? ' spare' : ` / ${status.validation.needed} needed`}</span>
          {!status.allocated && Object.entries(status.validation.byCategory).map(([k, v]) => (
            <span key={k} className={v.eligible < v.needed ? 'text-bad' : 'text-mute'}>{QUESTION_CATEGORY_LABELS[k as keyof typeof QUESTION_CATEGORY_LABELS] ?? k}: {v.eligible}/{v.needed}</span>
          ))}
        </div>
        {status.validation.messages.map((m) => <div key={m} className="mt-2 text-sm text-bad">{m}</div>)}
        <p className="mt-2 text-xs text-mute">Eligible = active and (not flagged, or flagged but approved). Flagged questions start inactive — review each one before switching it on.</p>
      </Panel>

      {status.allocated && (
        <Panel title="Dealt to teams">
          <div className="grid gap-3 lg:grid-cols-3">
            {assignments.map((a) => (
              <div key={a.teamId} className="rounded-2xl border border-line bg-ink/60 p-3">
                <div className="mb-2 font-black">{a.teamName}</div>
                <ol className="space-y-2 text-sm">
                  {a.items.map((it) => (
                    <li key={it.id} className={cx('flex gap-2', it.status === 'REPLACED' && 'text-mute line-through')}>
                      <span className="tabular text-mute">{it.slot}.</span>
                      <span className="flex-1">{it.text}{it.status === 'REPLACED' && it.replacedReason && <span className="block text-[11px] no-underline">replaced: {it.replacedReason} ({it.replacedBy})</span>}</span>
                      {it.status === 'ACTIVE' && (
                        <button className="text-[11px] text-gold underline" onClick={() => ask({ title: 'Replace this question?', body: it.text, reason: 'optional', confirmLabel: 'Replace', onConfirm: (reason) => run('rep', () => post('/api/admin/questions/replace', { assignmentId: it.id, reason: reason || undefined }), 'Replaced') })}>Replace</button>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </Panel>
      )}

      <Panel
        title={`Question bank (${questions.length})`}
        actions={
          <>
            <Select value={filter} onChange={(v) => setFilter(v as typeof filter)} options={[{ value: 'all', label: 'All' }, { value: 'flagged', label: 'Flagged' }, { value: 'eligible', label: 'Eligible' }, { value: 'inactive', label: 'Inactive' }]} className="!w-36" />
            <Button size="sm" variant="dark" onClick={() => setAdding(true)}>+ Add</Button>
          </>
        }
      >
        <div className="divide-y divide-line">
          {list.map((x) => (
            <div key={x.id} className={cx('flex flex-wrap items-start gap-3 py-2', !eligible(x) && 'opacity-60')}>
              <span className="w-7 shrink-0 pt-0.5 text-right text-xs font-bold tabular text-mute">{x.number}</span>
              <button className="min-w-[220px] flex-1 text-left text-sm hover:text-gold" onClick={() => setEdit(x)}>
                {x.text}
                <span className="mt-1 flex flex-wrap gap-1">
                  <Pill tone="mute">{QUESTION_CATEGORY_LABELS[x.category as keyof typeof QUESTION_CATEGORY_LABELS] ?? x.category}</Pill>
                  {x.flagged && <Pill tone={x.approved ? 'ok' : 'warn'}>{x.approved ? 'Flagged · approved' : `Flagged${x.flagReason ? `: ${x.flagReason}` : ''}`}</Pill>}
                  {x.assignedTo && <Pill tone="gold">Dealt to {teamName(x.assignedTo)}</Pill>}
                </span>
              </button>
              <div className="flex flex-wrap items-center gap-3">
                <Toggle checked={x.active} onChange={(v) => patch(x, { active: v })} label="Active" />
                {x.flagged && <Toggle checked={x.approved} onChange={(v) => patch(x, { approved: v })} label="Approved" />}
              </div>
            </div>
          ))}
        </div>
      </Panel>
      {(edit || adding) && <QuestionSheet q={edit} onClose={() => { setEdit(null); setAdding(false); }} />}
      {node}
    </div>
  );
}

function QuestionSheet({ q, onClose }: { q: Question | null; onClose: () => void }) {
  const { run, busy } = useAct();
  const [d, setD] = useState({ text: q?.text ?? '', category: q?.category ?? 'PERSONALITY', active: q?.active ?? true, flagged: q?.flagged ?? false, flagReason: q?.flagReason ?? '', approved: q?.approved ?? false, replaceable: q?.replaceable ?? true });
  const set = (p: Partial<typeof d>) => setD((x) => ({ ...x, ...p }));
  const body = { ...d, flagReason: d.flagReason || null };
  return (
    <Sheet open onClose={onClose} title={q ? `Question ${q.number}` : 'New question'}>
      <div className="space-y-3">
        <TextField label="Question" value={d.text} onChange={(v) => set({ text: v })} multiline rows={3} />
        <div><div className="eyebrow mb-1">Category</div><Select value={d.category} onChange={(v) => set({ category: v })} options={QUESTION_CATEGORIES.map((c) => ({ value: c, label: QUESTION_CATEGORY_LABELS[c] }))} /></div>
        <Toggle checked={d.active} onChange={(v) => set({ active: v })} label="Active" />
        <Toggle checked={d.flagged} onChange={(v) => set({ flagged: v })} label="Flagged as sensitive" />
        {d.flagged && <TextField label="Flag reason" value={d.flagReason} onChange={(v) => set({ flagReason: v })} />}
        {d.flagged && <Toggle checked={d.approved} onChange={(v) => set({ approved: v })} label="Approved for use despite flag" />}
        <Toggle checked={d.replaceable} onChange={(v) => set({ replaceable: v })} label="Can be used as a replacement" />
        <Button className="w-full" loading={busy === 'save'} disabled={d.text.trim().length < 5} onClick={() => run('save', () => (q ? put(`/api/admin/questions/${q.id}`, body) : post('/api/admin/questions', body)), 'Saved').then((r) => r && onClose())}>Save</Button>
      </div>
    </Sheet>
  );
}

// ───────────────────────── Criteria ─────────────────────────

interface Criterion { id?: string; key: string; label: string; maxPoints: number }

function Criteria() {
  const q = useAdmin<{ criteria: Criterion[] }>('/criteria', ['leaderboard', 'judging']);
  const { run, busy } = useAct();
  const [rows, setRows] = useState<Criterion[] | null>(null);
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorNote error={q.error} />;
  const list = rows ?? q.data.criteria;
  const total = list.reduce((s, c) => s + (Number(c.maxPoints) || 0), 0);
  const set = (i: number, p: Partial<Criterion>) => setRows(list.map((c, j) => (i === j ? { ...c, ...p } : c)));
  return (
    <Panel title={`Judging criteria — ${total} points per main challenge`}>
      <div className="space-y-2">
        {list.map((c, i) => (
          <div key={c.id ?? i} className="flex flex-wrap items-end gap-2">
            <TextField label="Label" value={c.label} onChange={(v) => set(i, { label: v })} className="min-w-[200px] flex-1" />
            <TextField label="Key" value={c.key} onChange={(v) => set(i, { key: v.toLowerCase().replace(/[^a-z0-9_]/g, '') })} className="w-36" hint="used by tiebreakers" />
            <TextField label="Max" type="number" value={c.maxPoints} onChange={(v) => set(i, { maxPoints: Number(v) })} className="w-24" />
            <Button size="sm" variant="ghost" onClick={() => setRows(list.filter((_, j) => j !== i))}>Remove</Button>
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <Button size="sm" variant="dark" onClick={() => setRows([...list, { key: '', label: '', maxPoints: 10 }])}>+ Criterion</Button>
        <Button size="sm" loading={busy === 'save'} disabled={!rows} onClick={() => run('save', () => put('/api/admin/criteria', list), 'Criteria saved').then((r) => r !== undefined && setRows(null))}>Save</Button>
        {rows && <Button size="sm" variant="ghost" onClick={() => setRows(null)}>Discard</Button>}
      </div>
      <p className="mt-2 text-xs text-mute">A challenge is official once one judge scores every criterion; if both judges do, it’s the average of their totals. Criteria with scores can’t be removed.</p>
    </Panel>
  );
}
