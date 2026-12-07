import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { GALLERY_CATEGORIES, stageAtLeast } from '@shared/constants';
import { Button, Empty, Loading, Sheet } from '../components/ui';
import { MediaView, UploadTile } from '../components/media';
import { post } from '../lib/api';
import { cx, fmtTime } from '../lib/format';
import { cancelUpload, removeUpload, retryUpload, startUpload, useUploads } from '../lib/uploads';
import { useGallery, type GalleryItem, type PState } from './data';
import { PageHeader } from './bits';

// Gallery uploads waiting to be labelled once their upload finishes (survives page changes).
const pendingMeta = new Map<string, { category: string; caption: string; posted: boolean }>();

/** Mounted in the shell: attaches category/caption to finished gallery uploads. */
export function GalleryUploadFinisher() {
  const uploads = useUploads();
  const qc = useQueryClient();
  useEffect(() => {
    for (const [localId, meta] of pendingMeta) {
      const u = uploads.get(localId);
      if (!u || meta.posted || u.status !== 'done' || !u.mediaId) continue;
      meta.posted = true;
      post('/api/p/gallery', { mediaId: u.mediaId, category: meta.category, caption: meta.caption || undefined })
        .then(() => qc.invalidateQueries({ queryKey: ['p', 'gallery'] }))
        .catch(() => { meta.posted = false; });
    }
  });
  return null;
}

export function GalleryPage({ st }: { st: PState }) {
  const q = useGallery();
  const uploads = useUploads();
  const [filter, setFilter] = useState<string>('ALL');
  const [open, setOpen] = useState<GalleryItem | null>(null);
  const [adding, setAdding] = useState(false);
  const [category, setCategory] = useState(stageAtLeast(st.event.stage, 'YACHT_CRUISE') ? 'YACHT' : stageAtLeast(st.event.stage, 'LUNCH_PRESENTATION') ? 'LUNCH' : 'MEMORIES');
  const [caption, setCaption] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const items = q.data?.items ?? [];
  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const i of items) m[i.category] = (m[i.category] ?? 0) + 1;
    return m;
  }, [items]);
  const shown = filter === 'ALL' ? items : items.filter((i) => i.category === filter);
  const mineInFlight = [...pendingMeta.keys()].map((id) => uploads.get(id)).filter((u) => u && u.status !== 'done');

  const onFiles = (files: FileList | null) => {
    if (!files) return;
    for (const f of Array.from(files).slice(0, 20)) {
      const id = startUpload(f, 'GALLERY');
      pendingMeta.set(id, { category, caption, posted: false });
    }
    setAdding(false);
    setCaption('');
  };

  if (q.isLoading) return <Loading />;
  if (q.data && !q.data.enabled) return <div><PageHeader title="Gallery" /><div className="px-5"><Empty title="The gallery is switched off" /></div></div>;

  return (
    <div>
      <PageHeader eyebrow="XMAS ’26" title="Gallery" right={<Button size="sm" onClick={() => setAdding(true)}>+ Add</Button>} />
      <div className="no-scrollbar -mx-0 flex gap-2 overflow-x-auto px-5 pb-4">
        {[{ key: 'ALL', label: 'All' }, ...GALLERY_CATEGORIES].filter((c) => c.key === 'ALL' || counts[c.key]).map((c) => (
          <button key={c.key} onClick={() => setFilter(c.key)} className={cx('shrink-0 rounded-full px-4 py-2 text-xs font-bold', filter === c.key ? 'bg-gold text-ink' : 'bg-white/10 text-fg')}>
            {c.label}{c.key !== 'ALL' && <span className="ml-1 opacity-60">{counts[c.key]}</span>}
          </button>
        ))}
      </div>

      {mineInFlight.length > 0 && (
        <div className="mb-4 grid grid-cols-3 gap-1 px-5">
          {mineInFlight.map((u) => u && (
            <UploadTile key={u.localId} item={u} className="aspect-square" onCancel={() => cancelUpload(u.localId)} onRetry={() => retryUpload(u.localId)} onRemove={() => { removeUpload(u.localId); pendingMeta.delete(u.localId); }} />
          ))}
        </div>
      )}

      <div className="px-5">
        {!shown.length ? (
          <Empty icon="📸" title="No photos yet" body="Add your shots from the day — they’re private to the WNDRR crew." />
        ) : (
          <div className="grid grid-cols-3 gap-1">
            {shown.map((i) => (
              <button key={i.id} onClick={() => setOpen(i)} className="relative aspect-square overflow-hidden rounded-lg bg-ink-3">
                <MediaView kind={i.kind} url={i.url} controls={false} className="h-full w-full" />
                {i.kind === 'VIDEO' && <span className="absolute right-1.5 top-1.5 rounded bg-black/60 px-1.5 text-[10px] font-bold">▶</span>}
              </button>
            ))}
          </div>
        )}
      </div>

      <Sheet open={Boolean(open)} onClose={() => setOpen(null)} title={open?.caption ?? GALLERY_CATEGORIES.find((c) => c.key === open?.category)?.label}>
        {open && (
          <div className="space-y-3">
            <MediaView kind={open.kind} url={open.url} downloadUrl={open.downloadUrl} fit="contain" className="max-h-[65dvh] w-full rounded-2xl" autoPlay />
            <div className="flex items-center justify-between text-sm text-mute">
              <span>{open.teamName ? `Team ${open.teamName} · ` : ''}{fmtTime(open.createdAt)}</span>
              {open.downloadUrl && <a href={open.downloadUrl} className="font-semibold text-gold underline">Save</a>}
            </div>
          </div>
        )}
      </Sheet>

      <Sheet open={adding} onClose={() => setAdding(false)} title="Add to the gallery">
        <div className="space-y-4">
          <div>
            <div className="eyebrow mb-2">Category</div>
            <div className="flex flex-wrap gap-2">
              {GALLERY_CATEGORIES.filter((c) => ['MEMORIES', 'LUNCH', 'YACHT'].includes(c.key)).map((c) => (
                <button key={c.key} onClick={() => setCategory(c.key)} className={cx('rounded-full px-4 py-2 text-sm font-semibold', category === c.key ? 'bg-gold text-ink' : 'bg-white/10')}>{c.label}</button>
              ))}
            </div>
          </div>
          <input className="field" placeholder="Caption (optional)" maxLength={300} value={caption} onChange={(e) => setCaption(e.target.value)} />
          <Button size="lg" className="w-full" onClick={() => fileRef.current?.click()}>Choose photos or videos</Button>
          <input ref={fileRef} type="file" multiple accept="image/*,video/*,.heic,.heif,.mov" className="hidden" onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
          <div className="text-xs text-mute">Only the WNDRR crew can see the gallery. Don’t post other people’s footage publicly without asking.</div>
        </div>
      </Sheet>
    </div>
  );
}
