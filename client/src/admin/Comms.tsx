// Announcements (compose/list/delete) and gallery moderation.
import { useState } from 'react';
import { GALLERY_CATEGORIES } from '../../../shared/constants';
import { del, post, put } from '../lib/api';
import { fmtAgo, cx } from '../lib/format';
import { Button, Empty, ErrorNote, Loading, Pill, Sheet } from '../components/ui';
import { MediaView } from '../components/media';
import { Page, Panel, Select, TextField, Toggle, useAct, useAdmin, useAsk } from './common';
import type { TeamsData } from './People';

interface Ann { id: string; title: string; body: string | null; audience: string; teamId: string | null; participantId: string | null; showOnHome: boolean; createdBy: string | null; createdAt: string; _count: { reads: number } }

export function Announcements() {
  const q = useAdmin<{ announcements: Ann[] }>('/announcements', ['announcements']);
  const people = useAdmin<TeamsData>('/teams', ['teams']);
  const { run, busy } = useAct();
  const { ask, node } = useAsk();
  const [f, setF] = useState({ title: '', body: '', audience: 'ALL', teamId: '', participantId: '', showOnHome: true });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const teams = people.data?.teams ?? [];
  const parts = (people.data?.participants ?? []).filter((p) => p.active);
  const target = (a: Ann) => a.audience === 'ALL' ? 'Everyone' : a.audience === 'TEAM' ? teams.find((t) => t.id === a.teamId)?.name ?? 'Team' : parts.find((p) => p.id === a.participantId)?.name ?? 'One person';
  const send = () => {
    const who = f.audience === 'ALL' ? 'everyone' : f.audience === 'TEAM' ? teams.find((t) => t.id === f.teamId)?.name : parts.find((p) => p.id === f.participantId)?.name;
    ask({
      title: `Send to ${who}?`,
      body: <><b className="text-fg">{f.title}</b>{f.body && <><br />{f.body}</>}<br /><br />Pops up on their phones immediately.</>,
      confirmLabel: 'Send',
      onConfirm: () => run('send', () => post('/api/admin/announcements', {
        title: f.title.trim(), body: f.body.trim() || undefined, audience: f.audience,
        teamId: f.audience === 'TEAM' ? f.teamId : undefined, participantId: f.audience === 'PARTICIPANT' ? f.participantId : undefined, showOnHome: f.showOnHome,
      }), 'Announcement sent').then((r) => r && set({ title: '', body: '' })),
    });
  };
  const valid = f.title.trim() && (f.audience !== 'TEAM' || f.teamId) && (f.audience !== 'PARTICIPANT' || f.participantId);
  return (
    <Page eyebrow="Comms" title="Announcements">
      <div className="grid gap-4 lg:grid-cols-[400px_minmax(0,1fr)]">
        <Panel title="New announcement">
          <div className="space-y-3">
            <TextField label="Title" value={f.title} onChange={(v) => set({ title: v })} placeholder="Meet at the lobby in 5" />
            <TextField label="Message (optional)" value={f.body} onChange={(v) => set({ body: v })} multiline rows={3} />
            <div><div className="eyebrow mb-1">Send to</div><Select value={f.audience} onChange={(v) => set({ audience: v })} options={[{ value: 'ALL', label: 'Everyone' }, { value: 'TEAM', label: 'One team' }, { value: 'PARTICIPANT', label: 'One person' }]} /></div>
            {f.audience === 'TEAM' && <Select value={f.teamId} onChange={(v) => set({ teamId: v })} options={[{ value: '', label: 'Pick a team…' }, ...teams.map((t) => ({ value: t.id, label: t.name }))]} />}
            {f.audience === 'PARTICIPANT' && <Select value={f.participantId} onChange={(v) => set({ participantId: v })} options={[{ value: '', label: 'Pick a person…' }, ...parts.map((p) => ({ value: p.id, label: p.name }))]} />}
            <Toggle checked={f.showOnHome} onChange={(v) => set({ showOnHome: v })} label="Also pin on their home screen" />
            <Button className="w-full" disabled={!valid} loading={busy === 'send'} onClick={send}>Send</Button>
          </div>
        </Panel>
        <Panel title="Sent">
          {q.isLoading ? <Loading /> : q.error ? <ErrorNote error={q.error} /> : !q.data?.announcements.length ? <Empty title="No announcements yet" /> : (
            <ul className="divide-y divide-line">
              {q.data.announcements.map((a) => (
                <li key={a.id} className="flex gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-bold">{a.title}</div>
                    {a.body && <div className="whitespace-pre-wrap text-sm text-mute">{a.body}</div>}
                    <div className="mt-1 flex flex-wrap gap-1 text-[11px] text-mute">
                      <Pill tone="mute">{target(a)}</Pill>
                      {a.showOnHome && <Pill tone="mute">Pinned</Pill>}
                      <span>{fmtAgo(a.createdAt)} · {a.createdBy} · read by {a._count.reads}</span>
                    </div>
                  </div>
                  <button className="self-start text-xs text-mute underline" onClick={() => ask({ title: 'Delete this announcement?', body: 'It disappears from phones (it can’t un-send the pop-up already shown).', danger: true, onConfirm: () => run('del', () => del(`/api/admin/announcements/${a.id}`), 'Deleted') })}>Delete</button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      {node}
    </Page>
  );
}

interface GItem { id: string; kind: string; url: string | null; downloadUrl: string | null; duplicate: boolean; hidden: boolean; purpose: string; category: string | null; caption: string | null; createdAt: string; size: number; team: string | null; uploader: string | null; challenge: string | null }

export function GalleryAdmin() {
  const q = useAdmin<{ items: GItem[] }>('/gallery', ['gallery', 'submissions']);
  const { run } = useAct();
  const { ask, node } = useAsk();
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState<GItem | null>(null);
  const items = (q.data?.items ?? []).filter((i) => filter === 'all' || (filter === 'hidden' ? i.hidden : i.purpose === filter));
  return (
    <Page eyebrow="Comms" title="Gallery moderation" actions={<Select className="!w-44" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'Everything' }, { value: 'GALLERY', label: 'Gallery uploads' }, { value: 'SUBMISSION', label: 'Challenge media' }, { value: 'SELFIE', label: 'Selfies' }, { value: 'hidden', label: 'Hidden' }]} />}>
      <p className="mb-4 text-sm text-mute">Hidden media disappears from the gallery and presentation but stays on file. Delete permanently only if it must go (e.g. someone asks). Never publish participant or interviewee footage outside the app.</p>
      {q.isLoading ? <Loading /> : q.error ? <ErrorNote error={q.error} /> : items.length === 0 ? <Empty title="Nothing here yet" /> : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {items.map((i) => (
            <button key={i.id} onClick={() => setOpen(i)} className={cx('relative overflow-hidden rounded-2xl border border-line text-left', i.hidden && 'opacity-40')}>
              <MediaView kind={i.kind} url={i.url} className="aspect-square w-full" controls={false} />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-2 text-[11px]">
                <div className="truncate font-bold">{i.team ?? i.uploader ?? '—'}</div>
                <div className="truncate text-mute">{i.challenge ?? i.category ?? i.purpose.toLowerCase()}</div>
              </div>
              {(i.hidden || i.duplicate) && <div className="absolute left-2 top-2 flex gap-1">{i.hidden && <Pill tone="bad">Hidden</Pill>}{i.duplicate && <Pill tone="warn">Dup</Pill>}</div>}
            </button>
          ))}
        </div>
      )}
      {open && <GallerySheet item={q.data?.items.find((x) => x.id === open.id) ?? open} onClose={() => setOpen(null)}
        onHide={(v) => run('hide', () => put(`/api/admin/media/${open.id}`, { hidden: v }), v ? 'Hidden' : 'Visible again')}
        onSave={(caption, galleryCategory) => run('cap', () => put(`/api/admin/media/${open.id}`, { caption: caption || null, galleryCategory: galleryCategory || null }), 'Saved')}
        onDelete={() => ask({ title: 'Delete permanently?', body: 'The file is removed from storage. If it belongs to a challenge submission, that slot becomes empty. This can’t be undone.', danger: true, reason: 'required', confirmLabel: 'Delete forever', onConfirm: (reason) => run('del', () => del(`/api/admin/media/${open.id}`, { reason }), 'Deleted').then(() => setOpen(null)) })}
      />}
      {node}
    </Page>
  );
}

function GallerySheet({ item, onClose, onHide, onSave, onDelete }: { item: GItem; onClose: () => void; onHide: (v: boolean) => void; onSave: (caption: string, cat: string) => void; onDelete: () => void }) {
  const [caption, setCaption] = useState(item.caption ?? '');
  const [cat, setCat] = useState(item.category ?? '');
  return (
    <Sheet open onClose={onClose} title={item.team ?? item.uploader ?? 'Media'}>
      <MediaView kind={item.kind} url={item.url} downloadUrl={item.downloadUrl} className="max-h-[50dvh] w-full rounded-2xl" fit="contain" />
      <div className="mt-2 text-xs text-mute">{item.purpose.toLowerCase()} · {item.challenge ?? '—'} · {(item.size / 1024 / 1024).toFixed(1)} MB · {fmtAgo(item.createdAt)} {item.uploader && `· by ${item.uploader}`}</div>
      <div className="mt-3 space-y-3">
        <Toggle checked={!item.hidden} onChange={(v) => onHide(!v)} label="Visible" />
        {item.purpose === 'GALLERY' && (
          <>
            <TextField label="Caption" value={caption} onChange={setCaption} />
            <div><div className="eyebrow mb-1">Category</div><Select value={cat} onChange={setCat} options={[{ value: '', label: '—' }, ...GALLERY_CATEGORIES.map((c) => ({ value: c.key, label: c.label }))]} /></div>
            <Button size="sm" onClick={() => onSave(caption, cat)}>Save</Button>
          </>
        )}
        <div className="flex gap-2 border-t border-line pt-3">
          {item.downloadUrl && <a href={item.downloadUrl}><Button size="sm" variant="ghost">Download</Button></a>}
          <Button size="sm" variant="outline" onClick={onDelete}>Delete permanently…</Button>
        </div>
      </div>
    </Sheet>
  );
}
