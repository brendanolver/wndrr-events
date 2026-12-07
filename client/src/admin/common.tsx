// Admin-only helpers: data hooks, actions with toasts, confirm/reason dialogs, small form controls.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { api } from '../lib/api';
import { recordServerTime } from '../lib/clock';
import { cx } from '../lib/format';
import { startUpload, useUpload } from '../lib/uploads';
import { Button, Sheet } from '../components/ui';

// ───────────── Data ─────────────

/** GET /api/admin<path>, refreshed by socket 'sync' for any of `topics`. */
export function useAdmin<T>(path: string, topics: string[], opts: { enabled?: boolean; refetchInterval?: number } = {}) {
  return useQuery<T>({
    queryKey: ['admin', path],
    queryFn: async () => {
      const d = await api<T>('/api/admin' + path);
      const st = (d as { race?: { serverTime?: string } })?.race?.serverTime;
      if (st) recordServerTime(st);
      return d;
    },
    meta: { topics },
    enabled: opts.enabled,
    refetchInterval: opts.refetchInterval,
  });
}

// ───────────── Toasts ─────────────

interface Toast { id: number; msg: string; tone: 'ok' | 'bad' }
let toasts: Toast[] = [];
let tv = 0;
const tl = new Set<() => void>();
export function toast(msg: string, tone: 'ok' | 'bad' = 'ok') {
  const id = Date.now() + Math.random();
  toasts = [...toasts, { id, msg, tone }];
  tv++;
  tl.forEach((l) => l());
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    tv++;
    tl.forEach((l) => l());
  }, tone === 'bad' ? 7000 : 3500);
}
export function AdminToasts() {
  useSyncExternalStore((cb) => { tl.add(cb); return () => tl.delete(cb); }, () => tv);
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[80] flex max-w-sm flex-col gap-2 no-print">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div key={t.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className={cx('rounded-2xl border px-4 py-3 text-sm font-semibold shadow-2xl backdrop-blur', t.tone === 'ok' ? 'border-ok/40 bg-ink-2/95 text-ok' : 'border-bad/40 bg-ink-2/95 text-bad')}>
            {t.msg}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/** Runs an admin mutation, toasts the result and refreshes admin data. */
export function useAct() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(async <T,>(key: string, fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
    setBusy(key);
    try {
      const r = await fn();
      if (ok) toast(ok);
      await qc.invalidateQueries({ queryKey: ['admin'] });
      return r;
    } catch (e) {
      const err = e as Error & { details?: unknown };
      const details = Array.isArray(err.details) ? ` — ${(err.details as { message?: string }[]).map((d) => d.message ?? String(d)).slice(0, 3).join('; ')}` : '';
      toast((err.message ?? 'Failed') + details, 'bad');
      return undefined;
    } finally {
      setBusy(null);
    }
  }, [qc]);
  return { run, busy };
}

// ───────────── Confirm / reason dialog ─────────────

export interface AskOptions {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  /** Ask for a reason. 'required' blocks confirm until filled. */
  reason?: 'required' | 'optional';
  reasonLabel?: string;
  /** User must type this exact text to enable confirm. */
  typeToConfirm?: string;
  onConfirm: (reason: string) => Promise<unknown> | unknown;
}

export function useAsk() {
  const [opt, setOpt] = useState<AskOptions | null>(null);
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const ask = useCallback((o: AskOptions) => { setReason(''); setTyped(''); setOpt(o); }, []);
  const close = () => !busy && setOpt(null);
  const blocked = !opt || (opt.reason === 'required' && !reason.trim()) || (opt.typeToConfirm !== undefined && typed.trim() !== opt.typeToConfirm);
  const node = (
    <Sheet open={Boolean(opt)} onClose={close} title={opt?.title}>
      {opt?.body && <div className="mb-4 text-sm text-mute">{opt.body}</div>}
      {opt?.reason && (
        <label className="mb-4 block">
          <div className="eyebrow mb-1">{opt.reasonLabel ?? (opt.reason === 'required' ? 'Reason (required — recorded in the audit log)' : 'Reason (optional)')}</div>
          <textarea className="field" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </label>
      )}
      {opt?.typeToConfirm !== undefined && (
        <label className="mb-4 block">
          <div className="eyebrow mb-1">Type <span className="text-fg">{opt.typeToConfirm}</span> to confirm</div>
          <input className="field" value={typed} onChange={(e) => setTyped(e.target.value)} />
        </label>
      )}
      <div className="flex gap-3">
        <Button variant="ghost" className="flex-1" onClick={close}>Cancel</Button>
        <Button
          variant={opt?.danger ? 'danger' : 'gold'}
          className="flex-1"
          disabled={blocked}
          loading={busy}
          onClick={async () => {
            if (!opt) return;
            setBusy(true);
            try { await opt.onConfirm(reason.trim()); setOpt(null); } finally { setBusy(false); }
          }}
        >
          {opt?.confirmLabel ?? 'Confirm'}
        </Button>
      </div>
    </Sheet>
  );
  return { ask, node };
}

// ───────────── Layout bits ─────────────

export function Page({ title, eyebrow, actions, children }: { title: string; eyebrow?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          {eyebrow && <div className="eyebrow mb-1">{eyebrow}</div>}
          <h1 className="display text-3xl lg:text-4xl">{title}</h1>
        </div>
        {actions && <div className="flex flex-wrap gap-2 no-print">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

export function Panel({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-3xl border border-line bg-ink-2/70 p-4 lg:p-5', className)}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-sm font-black uppercase tracking-[0.14em]">{title}</h2>}
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Label({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mb-1 flex items-baseline justify-between gap-2">
      <span className="eyebrow">{children}</span>
      {hint && <span className="text-[11px] text-mute">{hint}</span>}
    </div>
  );
}

export function TextField({ label, value, onChange, multiline, rows = 3, placeholder, type = 'text', hint, className }: {
  label?: string; value: string | number | null | undefined; onChange: (v: string) => void; multiline?: boolean; rows?: number; placeholder?: string; type?: string; hint?: ReactNode; className?: string;
}) {
  return (
    <label className={cx('block', className)}>
      {label && <Label hint={hint}>{label}</Label>}
      {multiline ? (
        <textarea className="field" rows={rows} value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input className="field" type={type} value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean }) {
  return (
    <label className={cx('inline-flex cursor-pointer select-none items-center gap-2 text-sm', disabled && 'cursor-not-allowed opacity-50')}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx('relative h-6 w-11 shrink-0 rounded-full transition', checked ? 'bg-gold' : 'bg-white/15')}
      >
        <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all', checked ? 'left-[22px]' : 'left-0.5')} />
      </button>
      {label && <span>{label}</span>}
    </label>
  );
}

export function Select({ value, onChange, options, className, disabled }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; className?: string; disabled?: boolean }) {
  return (
    <select className={cx('field !py-2', className)} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: 'ok' | 'warn' | 'bad' | 'gold' }) {
  const c = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad', gold: 'text-gold' }[tone ?? 'gold'];
  return (
    <div className="rounded-2xl border border-line bg-ink-2/80 px-4 py-3">
      <div className="eyebrow">{label}</div>
      <div className={cx('mt-1 text-2xl font-black tabular', tone ? c : '')}>{value}</div>
    </div>
  );
}

const STATUS_TONES: Record<string, 'default' | 'gold' | 'ok' | 'warn' | 'bad' | 'mute'> = {
  LOCKED: 'mute', ACTIVE: 'gold', SUBMITTED: 'ok', TIMED_OUT: 'bad', COMPLETE_OVERRIDE: 'ok', INCOMPLETE: 'bad',
  APPROVED: 'ok', REJECTED: 'bad', RESUBMIT: 'warn', SUPERSEDED: 'mute', DRAFT: 'mute',
  RECEIVED: 'gold', SENT: 'warn', READY: 'ok', COLLECTED: 'mute',
  NOT_STARTED: 'mute', PAUSED: 'warn', ENDED: 'mute',
  NOT_SUBMITTED: 'bad', PENDING: 'warn', PARTIAL: 'warn', JUDGED: 'ok', RESOLVED_ZERO: 'mute', UNRESOLVED_TIMEOUT: 'bad',
};
export function StatusPill({ status, className }: { status: string; className?: string }) {
  const tone = STATUS_TONES[status] ?? 'default';
  const t = { default: 'bg-white/10 text-fg', gold: 'bg-gold/15 text-gold', ok: 'bg-ok/15 text-ok', warn: 'bg-warn/15 text-warn', bad: 'bg-bad/15 text-bad', mute: 'bg-white/5 text-mute' }[tone];
  return <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em]', t, className)}>{status.replace(/_/g, ' ')}</span>;
}

// ───────────── Upload button (waits for the upload, then hands back the mediaId) ─────────────

export function UploadButton({ purpose, onUploaded, label = 'Upload', accept = 'image/*', variant = 'dark' }: {
  purpose: 'BRANDING' | 'REFERENCE'; onUploaded: (mediaId: string) => void | Promise<void>; label?: string; accept?: string; variant?: 'dark' | 'gold' | 'ghost';
}) {
  const [localId, setLocalId] = useState<string | null>(null);
  const up = useUpload(localId);
  const input = useRef<HTMLInputElement>(null);
  const handed = useRef<string | null>(null);
  useEffect(() => {
    if (up?.status === 'done' && up.mediaId && handed.current !== up.mediaId) {
      handed.current = up.mediaId;
      void onUploaded(up.mediaId);
      setLocalId(null);
    }
    if (up?.status === 'error') toast(up.error ?? 'Upload failed', 'bad');
  }, [up, onUploaded]);
  const busy = up && ['preparing', 'uploading', 'waiting', 'finishing'].includes(up.status);
  return (
    <>
      <input ref={input} type="file" accept={accept} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) setLocalId(startUpload(f, purpose)); e.target.value = ''; }} />
      <Button size="sm" variant={variant} loading={Boolean(busy)} onClick={() => input.current?.click()}>
        {busy ? `${Math.round((up?.progress ?? 0) * 100)}%` : label}
      </Button>
    </>
  );
}

export async function copyText(text: string, what = 'Copied') {
  try {
    await navigator.clipboard.writeText(text);
    toast(what);
  } catch {
    // Fallback for non-secure contexts.
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast(what);
  }
}

/** Little helper to keep an editable copy of server data in sync until the user edits it. */
export function useDraft<T>(source: T | undefined): [T | undefined, (patch: Partial<T> | ((d: T) => T)) => void, boolean, () => void] {
  const [draft, setDraft] = useState<T | undefined>(source);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) setDraft(source);
  }, [source, dirty]);
  const update = (p: Partial<T> | ((d: T) => T)) => {
    setDirty(true);
    setDraft((d) => (typeof p === 'function' ? (p as (d: T) => T)(d as T) : ({ ...(d as T), ...p })));
  };
  const reset = () => { setDirty(false); setDraft(source); };
  return [draft, update, dirty, reset];
}
