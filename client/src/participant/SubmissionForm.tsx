// Captain-only submission form. Draft state lives outside React (per challenge) so switching
// tabs mid-upload never loses work; uploads themselves run in the module-level upload manager.
import { useRef, useState, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { SubmissionSlot } from '@shared/types';
import { Button, ErrorNote } from '../components/ui';
import { UploadTile, celebrate } from '../components/media';
import { cancelUpload, removeUpload, retryUpload, startUpload, useUploads } from '../lib/uploads';
import { post, uuid } from '../lib/api';
import { cx } from '../lib/format';
import type { ChallengeCard } from './data';

interface Draft {
  idempotencyKey: string;
  submissionId?: string;
  uploads: Record<string, string>; // slotKey → upload localId
  fields: Record<string, string>;
  consent: boolean;
}
const drafts = new Map<string, Draft>();
const draftListeners = new Set<() => void>();
let draftVersion = 0;
function getDraft(challengeId: string): Draft {
  let d = drafts.get(challengeId);
  if (!d) {
    d = { idempotencyKey: uuid(), uploads: {}, fields: {}, consent: false };
    drafts.set(challengeId, d);
  }
  return d;
}
function setDraft(challengeId: string, p: Partial<Draft>) {
  drafts.set(challengeId, { ...getDraft(challengeId), ...p });
  draftVersion++;
  draftListeners.forEach((l) => l());
}
function clearDraft(challengeId: string) {
  const d = drafts.get(challengeId);
  if (d) Object.values(d.uploads).forEach((id) => removeUpload(id));
  drafts.delete(challengeId);
  draftVersion++;
  draftListeners.forEach((l) => l());
}
function useDraft(challengeId: string): Draft {
  useSyncExternalStore((cb) => { draftListeners.add(cb); return () => draftListeners.delete(cb); }, () => draftVersion);
  return getDraft(challengeId);
}

// Mirrors server/submissions.ts INSTAGRAM_RE.
const INSTAGRAM_RE = /^https?:\/\/(www\.|m\.)?instagram\.com\/(?:[A-Za-z0-9_.]+\/)?(p|reel|reels|tv)\/[A-Za-z0-9_-]+\/?(\?.*)?$/i;

const acceptFor = (k: SubmissionSlot['kind']) =>
  k === 'image' ? 'image/*,.heic,.heif' : k === 'video' ? 'video/*,.mov,.mp4' : 'image/*,video/*,.heic,.heif,.mov,.mp4';

export function SubmissionForm({ challenge, purpose = 'SUBMISSION', submitLabel, onDone, resubmitting, slotNotes }: {
  challenge: ChallengeCard; purpose?: 'SUBMISSION' | 'SELFIE'; submitLabel?: string; onDone?: () => void; resubmitting?: boolean;
  /** Extra line under a slot's label, by slot key (NO FILTER: the question being answered). */
  slotNotes?: Record<string, string>;
}) {
  const qc = useQueryClient();
  const draft = useDraft(challenge.id);
  const uploads = useUploads();
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const starting = useRef<Promise<string> | null>(null);

  const ensureStarted = (): Promise<string> => {
    const d = getDraft(challenge.id);
    if (d.submissionId) return Promise.resolve(d.submissionId);
    if (!starting.current) {
      starting.current = post<{ id: string }>('/api/p/submissions/start', { challengeId: challenge.id, idempotencyKey: d.idempotencyKey })
        .then((r) => { setDraft(challenge.id, { submissionId: r.id }); return r.id; })
        .finally(() => { starting.current = null; });
    }
    return starting.current;
  };

  const pick = (slot: SubmissionSlot, file: File | undefined) => {
    if (!file) return;
    setErr(null);
    const prev = getDraft(challenge.id).uploads[slot.key];
    if (prev) removeUpload(prev);
    const localId = startUpload(file, purpose);
    setDraft(challenge.id, { uploads: { ...getDraft(challenge.id).uploads, [slot.key]: localId } });
    // Record the start time as soon as work begins (fairness on the clock).
    ensureStarted().catch((e) => setErr(e));
  };

  const slotState = (slot: SubmissionSlot) => {
    if (slot.kind === 'url' || slot.kind === 'text') {
      const v = (draft.fields[slot.key] ?? '').trim();
      if (!v) return slot.required ? 'missing' : 'ok';
      if (slot.validate === 'instagram' && !INSTAGRAM_RE.test(v)) return 'invalid';
      return 'ok';
    }
    const id = draft.uploads[slot.key];
    const u = id ? uploads.get(id) : undefined;
    if (!u) return slot.required ? 'missing' : 'ok';
    if (u.status === 'done') return 'ok';
    if (u.status === 'error' || u.status === 'cancelled') return 'error';
    return 'uploading';
  };
  const states = challenge.slots.map(slotState);
  const anyUploading = states.includes('uploading');
  const hasSomething = challenge.slots.some((slot) => (slot.kind === 'url' || slot.kind === 'text' ? Boolean((draft.fields[slot.key] ?? '').trim()) : Boolean(draft.uploads[slot.key])));
  const ready = states.every((s) => s === 'ok') && hasSomething && (!challenge.requiresConsent || draft.consent);

  const submit = async () => {
    setErr(null);
    setBusy(true);
    try {
      const id = await ensureStarted();
      const media: Record<string, string> = {};
      for (const slot of challenge.slots) {
        const lid = draft.uploads[slot.key];
        const mid = lid ? uploads.get(lid)?.mediaId : undefined;
        if (mid && (slot.kind === 'image' || slot.kind === 'video' || slot.kind === 'media')) media[slot.key] = mid;
      }
      const fields: Record<string, string> = {};
      for (const slot of challenge.slots) if (slot.kind === 'url' || slot.kind === 'text') fields[slot.key] = (draft.fields[slot.key] ?? '').trim();
      await post(`/api/p/submissions/${id}/finalize`, { fields, media, consent: draft.consent });
      clearDraft(challenge.id);
      celebrate('small');
      if ('vibrate' in navigator) navigator.vibrate?.([40, 40, 80]);
      qc.invalidateQueries({ queryKey: ['p'] });
      onDone?.();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {resubmitting && <div className="rounded-2xl bg-white/5 px-4 py-3 text-sm text-mute">Submitting again replaces your previous entry for this challenge.</div>}
      {challenge.slots.map((slot) => {
        const lid = draft.uploads[slot.key];
        const item = lid ? uploads.get(lid) : undefined;
        const st = slotState(slot);
        return (
          <div key={slot.key} className="rounded-3xl border border-line bg-ink-2 p-4">
            <div className="mb-2 flex items-center justify-between gap-3">
              <div className="font-bold">{slot.label}{slot.required ? '' : <span className="ml-1 text-xs font-normal text-mute">(optional)</span>}</div>
              {st === 'ok' && (item || draft.fields[slot.key]) && <span className="text-xs font-bold text-ok">✓ Ready</span>}
            </div>
            {slotNotes?.[slot.key] && <div className="mb-2 font-semibold leading-snug text-gold">{slotNotes[slot.key]}</div>}
            {slot.help && <div className="mb-3 text-xs text-mute">{slot.help}</div>}
            {slot.kind === 'url' || slot.kind === 'text' ? (
              <>
                {slot.multiline ? (
                  <textarea className="field min-h-24" value={draft.fields[slot.key] ?? ''} onChange={(e) => setDraft(challenge.id, { fields: { ...draft.fields, [slot.key]: e.target.value } })} />
                ) : (
                  <input
                    className="field"
                    inputMode={slot.kind === 'url' ? 'url' : 'text'}
                    autoCapitalize={slot.kind === 'url' ? 'off' : 'words'}
                    autoCorrect="off"
                    placeholder={slot.validate === 'instagram' ? 'https://www.instagram.com/reel/…' : ''}
                    value={draft.fields[slot.key] ?? ''}
                    onChange={(e) => setDraft(challenge.id, { fields: { ...draft.fields, [slot.key]: e.target.value } })}
                    onBlur={() => { if (!getDraft(challenge.id).submissionId && (draft.fields[slot.key] ?? '').trim()) ensureStarted().catch(() => {}); }}
                  />
                )}
                {st === 'invalid' && <div className="mt-2 text-xs text-bad">That doesn’t look like an Instagram post or reel link.</div>}
              </>
            ) : item ? (
              <UploadTile
                item={item}
                className="aspect-[4/5] w-full"
                onCancel={() => cancelUpload(item.localId)}
                onRetry={() => retryUpload(item.localId)}
                onRemove={() => { removeUpload(item.localId); const u = { ...draft.uploads }; delete u[slot.key]; setDraft(challenge.id, { uploads: u }); }}
              />
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <FileButton label={slot.kind === 'video' ? 'Record' : 'Camera'} accept={acceptFor(slot.kind)} capture onFile={(f) => pick(slot, f)} primary />
                <FileButton label="Library" accept={acceptFor(slot.kind)} onFile={(f) => pick(slot, f)} />
              </div>
            )}
          </div>
        );
      })}

      {challenge.requiresConsent && (
        <label className="flex items-start gap-3 rounded-3xl border border-line bg-ink-2 p-4 text-sm">
          <input type="checkbox" className="mt-0.5 h-5 w-5 accent-[#D4B98B]" checked={draft.consent} onChange={(e) => setDraft(challenge.id, { consent: e.target.checked })} />
          <span>{challenge.consentText ?? 'Everyone filmed agreed to appear in this video for the internal WNDRR presentation.'}</span>
        </label>
      )}

      <ErrorNote error={err} />
      <Button size="lg" className="w-full" disabled={!ready || anyUploading} loading={busy} onClick={submit}>
        {anyUploading ? 'Uploading…' : submitLabel ?? (challenge.submissionLabel ? `Submit ${challenge.submissionLabel.toLowerCase()}` : 'Submit')}
      </Button>
      {anyUploading && <div className="text-center text-xs text-mute">Keep this tab open. Uploads keep going if you switch tabs in the app.</div>}
    </div>
  );
}

function FileButton({ label, accept, capture, onFile, primary }: { label: string; accept: string; capture?: boolean; onFile: (f: File | undefined) => void; primary?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" onClick={() => ref.current?.click()} className={cx('h-14 rounded-2xl text-sm font-bold active:scale-[0.98]', primary ? 'bg-gold text-ink' : 'bg-white/10')}>
        {label}
      </button>
      <input
        ref={ref}
        type="file"
        accept={accept}
        {...(capture ? { capture: 'environment' as const } : {})}
        className="hidden"
        onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }}
      />
    </>
  );
}
