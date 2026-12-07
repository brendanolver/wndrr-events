// Shared UI primitives (used by participant, admin and presentation views).
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cx } from '../lib/format';
import { useConnection, onSocket } from '../lib/realtime';

type Variant = 'gold' | 'light' | 'ghost' | 'outline' | 'danger' | 'dark';

export function Button({ variant = 'gold', size = 'md', className, loading, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; loading?: boolean }) {
  const v: Record<Variant, string> = {
    gold: 'bg-gold text-ink hover:bg-[#e0c89d]',
    light: 'bg-white text-ink hover:bg-white/90',
    ghost: 'bg-white/5 text-fg hover:bg-white/10',
    outline: 'border border-white/20 text-fg hover:border-white/40',
    danger: 'bg-bad/90 text-white hover:bg-bad',
    dark: 'bg-ink-2 text-fg border border-line hover:border-white/30',
  };
  const s = { sm: 'h-9 px-3 text-sm rounded-full', md: 'h-12 px-5 text-[15px] rounded-full', lg: 'h-14 px-6 text-base rounded-full' }[size];
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={cx('inline-flex items-center justify-center gap-2 font-semibold tracking-tight transition active:scale-[0.98] disabled:opacity-40 disabled:active:scale-100 select-none', v[variant], s, className)}
    >
      {loading && <Spinner small />}
      {children}
    </button>
  );
}

export function Spinner({ small }: { small?: boolean }) {
  return <span className={cx('inline-block animate-spin rounded-full border-2 border-current border-t-transparent', small ? 'h-4 w-4' : 'h-6 w-6')} aria-label="Loading" />;
}

export function Card({ className, children, onClick }: { className?: string; children: ReactNode; onClick?: () => void }) {
  return (
    <div onClick={onClick} className={cx('rounded-3xl border border-line bg-ink-2/80 p-5', onClick && 'cursor-pointer active:scale-[0.99] transition', className)}>
      {children}
    </div>
  );
}

export function Pill({ children, tone = 'default', className }: { children: ReactNode; tone?: 'default' | 'gold' | 'ok' | 'warn' | 'bad' | 'mute'; className?: string }) {
  const t = {
    default: 'bg-white/10 text-fg',
    gold: 'bg-gold/15 text-gold',
    ok: 'bg-ok/15 text-ok',
    warn: 'bg-warn/15 text-warn',
    bad: 'bg-bad/15 text-bad',
    mute: 'bg-white/5 text-mute',
  }[tone];
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.12em]', t, className)}>{children}</span>;
}

export function SectionTitle({ eyebrow, title, action }: { eyebrow?: string; title?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <div>
        {eyebrow && <div className="eyebrow mb-1">{eyebrow}</div>}
        {title && <h2 className="display text-2xl">{title}</h2>}
      </div>
      {action}
    </div>
  );
}

export function Sheet({ open, onClose, children, title }: { open: boolean; onClose: () => void; children: ReactNode; title?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            className="relative max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-[28px] border border-line bg-ink-2 p-5 safe-bottom sm:rounded-[28px]"
            initial={{ y: 60, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 60, opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
          >
            <div className="mb-4 flex items-start justify-between gap-4">
              <div className="text-lg font-bold">{title}</div>
              <button onClick={onClose} className="-mr-1 -mt-1 grid h-9 w-9 place-items-center rounded-full bg-white/10 text-lg" aria-label="Close">×</button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Confirm({ open, title, body, confirmLabel = 'Confirm', danger, onConfirm, onClose, busy, children }: {
  open: boolean; title: string; body?: ReactNode; confirmLabel?: string; danger?: boolean; onConfirm: () => void; onClose: () => void; busy?: boolean; children?: ReactNode;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {body && <div className="mb-5 text-mute">{body}</div>}
      {children}
      <div className="mt-5 flex gap-3">
        <Button variant="ghost" className="flex-1" onClick={onClose}>Cancel</Button>
        <Button variant={danger ? 'danger' : 'gold'} className="flex-1" onClick={onConfirm} loading={busy}>{confirmLabel}</Button>
      </div>
    </Sheet>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return <div className="rounded-2xl border border-bad/30 bg-bad/10 px-4 py-3 text-sm text-bad">{(error as Error).message ?? String(error)}</div>;
}

export function Empty({ title, body, icon }: { title: string; body?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="rounded-3xl border border-dashed border-line px-6 py-10 text-center">
      {icon && <div className="mb-3 text-3xl">{icon}</div>}
      <div className="font-semibold">{title}</div>
      {body && <div className="mt-1 text-sm text-mute">{body}</div>}
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-mute">
      <Spinner /> <span>{label}</span>
    </div>
  );
}

/** Banner shown whenever the realtime connection drops. */
export function ConnectionBanner() {
  const state = useConnection();
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (state === 'online') {
      setShow(false);
      return;
    }
    const t = setTimeout(() => setShow(true), 2500); // ignore brief blips
    return () => clearTimeout(t);
  }, [state]);
  return (
    <AnimatePresence>
      {show && (
        <motion.div initial={{ y: -40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -40, opacity: 0 }} className="fixed inset-x-0 top-0 z-[60] safe-top">
          <div className="mx-auto mt-2 w-fit rounded-full bg-warn px-4 py-2 text-xs font-bold text-ink shadow-lg">
            {state === 'offline' ? 'Offline — nothing will send until you reconnect' : 'Reconnecting… live updates paused'}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

interface Toast { id: string; title: string; body?: string | null }
/** Live announcement toasts (pushed over the socket). */
export function AnnouncementToasts({ onOpen }: { onOpen?: () => void }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  useEffect(() => onSocket('announcement', (p) => {
    const t = p as Toast;
    setToasts((x) => [...x.filter((y) => y.id !== t.id), t]);
    if ('vibrate' in navigator) navigator.vibrate?.(120);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== t.id)), 9000);
  }), []);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[70] flex flex-col items-center gap-2 px-4 pt-3 safe-top">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.button
            key={t.id}
            layout
            initial={{ y: -30, opacity: 0, scale: 0.96 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: -30, opacity: 0 }}
            onClick={() => { setToasts((x) => x.filter((y) => y.id !== t.id)); onOpen?.(); }}
            className="pointer-events-auto w-full max-w-md rounded-2xl border border-gold/40 bg-ink-2/95 p-4 text-left shadow-2xl backdrop-blur"
          >
            <div className="eyebrow !text-gold">Announcement</div>
            <div className="mt-1 font-bold">{t.title}</div>
            {t.body && <div className="mt-1 text-sm text-mute">{t.body}</div>}
          </motion.button>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function TeamDot({ color, className }: { color: string; className?: string }) {
  return <span className={cx('inline-block h-2.5 w-2.5 rounded-full', className)} style={{ background: color }} />;
}

export function Avatar({ url, color, name, size = 48 }: { url?: string | null; color: string; name: string; size?: number }) {
  return url ? (
    <img src={url} alt={name} className="shrink-0 rounded-2xl object-cover" style={{ width: size, height: size, boxShadow: `0 0 0 2px ${color}` }} />
  ) : (
    <div className="grid shrink-0 place-items-center rounded-2xl font-black" style={{ width: size, height: size, background: `${color}22`, color, boxShadow: `0 0 0 2px ${color}55`, fontSize: size * 0.32 }}>
      {name.slice(0, 2)}
    </div>
  );
}

export function ProgressBar({ value, color = '#D4B98B', className }: { value: number; color?: string; className?: string }) {
  return (
    <div className={cx('h-2 w-full overflow-hidden rounded-full bg-white/10', className)}>
      <motion.div className="h-full rounded-full" style={{ background: color }} initial={{ width: 0 }} animate={{ width: `${Math.max(0, Math.min(100, value * 100))}%` }} transition={{ type: 'spring', damping: 24, stiffness: 120 }} />
    </div>
  );
}
