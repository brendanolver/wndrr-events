// Media display helpers: images, video with fallback link, upload progress tiles, confetti.
import confetti from 'canvas-confetti';
import { useState } from 'react';
import type { UploadItem } from '../lib/uploads';
import { cx } from '../lib/format';

export function MediaView({ kind, url, downloadUrl, className, controls = true, autoPlay = false, fit = 'cover', label }: {
  kind: string; url: string | null | undefined; downloadUrl?: string | null; className?: string; controls?: boolean; autoPlay?: boolean; fit?: 'cover' | 'contain'; label?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (!url) return <div className={cx('grid place-items-center bg-ink-3 text-mute text-sm', className)}>No media</div>;
  if (failed) {
    return (
      <div className={cx('grid place-items-center gap-2 bg-ink-3 p-4 text-center text-sm text-mute', className)}>
        <div>This {kind === 'VIDEO' ? 'video' : 'image'} can’t play in this browser.</div>
        <a className="font-semibold text-gold underline" href={downloadUrl ?? url} target="_blank" rel="noreferrer">Open / download it</a>
      </div>
    );
  }
  if (kind === 'VIDEO') {
    return (
      <video
        src={url}
        className={cx('bg-black', fit === 'cover' ? 'object-cover' : 'object-contain', className)}
        controls={controls}
        playsInline
        preload="metadata"
        autoPlay={autoPlay}
        onError={() => setFailed(true)}
        aria-label={label}
      />
    );
  }
  return <img src={url} alt={label ?? ''} loading="lazy" className={cx(fit === 'cover' ? 'object-cover' : 'object-contain', className)} onError={() => setFailed(true)} />;
}

export function UploadTile({ item, onRetry, onCancel, onRemove, className }: { item: UploadItem; onRetry?: () => void; onCancel?: () => void; onRemove?: () => void; className?: string }) {
  const pct = Math.round(item.progress * 100);
  const busy = ['preparing', 'uploading', 'waiting', 'finishing'].includes(item.status);
  return (
    <div className={cx('relative overflow-hidden rounded-2xl border border-line bg-ink-3', className)}>
      {item.kind === 'VIDEO' ? (
        <video src={item.previewUrl} className="h-full w-full object-cover" muted playsInline preload="metadata" />
      ) : (
        <img src={item.previewUrl} className="h-full w-full object-cover" alt="" />
      )}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-3">
        {busy && (
          <>
            <div className="mb-1 flex justify-between text-[11px] font-bold uppercase tracking-wider">
              <span>{item.status === 'waiting' ? 'Retrying…' : item.status === 'finishing' ? 'Saving…' : item.status === 'preparing' ? 'Preparing…' : 'Uploading'}</span>
              <span className="tabular">{pct}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/20"><div className="h-full bg-gold transition-all" style={{ width: `${pct}%` }} /></div>
          </>
        )}
        {item.status === 'done' && <div className="text-[11px] font-bold uppercase tracking-wider text-ok">✓ Uploaded{item.duplicate ? ' · looks like a reused file' : ''}</div>}
        {item.status === 'error' && <div className="text-[11px] font-bold text-bad">{item.error ?? 'Upload failed'}</div>}
        {item.status === 'cancelled' && <div className="text-[11px] font-bold text-mute">Cancelled</div>}
        <div className="mt-2 flex gap-2">
          {busy && onCancel && <button className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold" onClick={onCancel}>Cancel</button>}
          {(item.status === 'error' || item.status === 'cancelled') && onRetry && <button className="rounded-full bg-gold px-3 py-1 text-xs font-bold text-ink" onClick={onRetry}>Retry</button>}
          {!busy && onRemove && <button className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold" onClick={onRemove}>Remove</button>}
        </div>
      </div>
    </div>
  );
}

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function celebrate(intensity: 'small' | 'big' = 'small') {
  if (reduced()) return;
  const colors = ['#D4B98B', '#FFFFFF', '#B89C6D', '#F2E6CF'];
  if (intensity === 'small') {
    confetti({ particleCount: 80, spread: 70, origin: { y: 0.7 }, colors, disableForReducedMotion: true });
    return;
  }
  const end = Date.now() + 2600;
  (function frame() {
    confetti({ particleCount: 6, angle: 60, spread: 60, origin: { x: 0, y: 0.7 }, colors, disableForReducedMotion: true });
    confetti({ particleCount: 6, angle: 120, spread: 60, origin: { x: 1, y: 0.7 }, colors, disableForReducedMotion: true });
    if (Date.now() < end) requestAnimationFrame(frame);
  })();
  confetti({ particleCount: 160, spread: 100, startVelocity: 45, origin: { y: 0.6 }, colors, disableForReducedMotion: true });
}
