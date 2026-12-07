// Resumable upload manager. Lives outside React so uploads keep going when the user switches
// tabs or pages. Each file is sent in 4 MB chunks with per-chunk retries and resume.
import { useSyncExternalStore } from 'react';
import { api } from './api';

export type UploadStatus = 'preparing' | 'uploading' | 'waiting' | 'finishing' | 'done' | 'error' | 'cancelled';

export interface UploadItem {
  localId: string;
  name: string;
  kind: 'IMAGE' | 'VIDEO';
  size: number;
  previewUrl: string;
  status: UploadStatus;
  progress: number; // 0..1
  error?: string;
  mediaId?: string;
  url?: string | null;
  duplicate?: boolean;
  purpose: string;
}

const items = new Map<string, UploadItem>();
const files = new Map<string, File | Blob>();
const controllers = new Map<string, AbortController>();
const listeners = new Set<() => void>();
let version = 0;

function emit() {
  version++;
  listeners.forEach((l) => l());
}
function patch(id: string, p: Partial<UploadItem>) {
  const cur = items.get(id);
  if (!cur) return;
  items.set(id, { ...cur, ...p });
  emit();
}

export function useUploads(): Map<string, UploadItem> {
  useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => version);
  return items;
}
export function useUpload(localId: string | undefined | null): UploadItem | undefined {
  useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => version);
  return localId ? items.get(localId) : undefined;
}
export function getUpload(localId: string) {
  return items.get(localId);
}
export function activeUploadCount(): number {
  return [...items.values()].filter((i) => ['preparing', 'uploading', 'waiting', 'finishing'].includes(i.status)).length;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Downscale large JPEG/PNG photos before upload — big savings on mobile data. HEIC is sent as-is. */
async function compressImage(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1.5 * 1024 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    const max = 2560;
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.86));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

function putChunk(url: string, chunk: Blob, signal: AbortSignal, onProgress: (loaded: number) => void): Promise<{ status: number; body: { receivedBytes?: number; error?: string } }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.timeout = 120_000;
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      let body = {};
      try { body = JSON.parse(xhr.responseText); } catch { /* ignore */ }
      resolve({ status: xhr.status, body });
    };
    xhr.onerror = () => reject(new Error('network'));
    xhr.ontimeout = () => reject(new Error('timeout'));
    signal.addEventListener('abort', () => { xhr.abort(); reject(new DOMException('aborted', 'AbortError')); });
    xhr.send(chunk);
  });
}

async function waitOnline() {
  while (!navigator.onLine) await sleep(1500);
}

async function run(localId: string) {
  const item = items.get(localId);
  const original = files.get(localId);
  if (!item || !original) return;
  const ctrl = new AbortController();
  controllers.set(localId, ctrl);
  try {
    patch(localId, { status: 'preparing', error: undefined });
    let blob: Blob = original;
    if (item.kind === 'IMAGE' && original instanceof File) blob = await compressImage(original);
    files.set(localId, blob);
    const type = blob.type || (original as File).type || '';
    let mediaId = item.mediaId;
    let chunkSize = 4 * 1024 * 1024;
    let offset = 0;
    if (!mediaId) {
      const created = await api<{ id: string; chunkSize: number }>('/api/uploads', {
        method: 'POST',
        body: { purpose: item.purpose, mime: type, size: blob.size, name: item.name },
      });
      mediaId = created.id;
      chunkSize = created.chunkSize;
      patch(localId, { mediaId, size: blob.size });
    } else {
      const st = await api<{ receivedBytes: number; status: string }>(`/api/uploads/${mediaId}`);
      offset = st.receivedBytes;
    }
    patch(localId, { status: 'uploading' });
    let attempt = 0;
    while (offset < blob.size) {
      if (ctrl.signal.aborted) throw new DOMException('aborted', 'AbortError');
      const chunk = blob.slice(offset, Math.min(offset + chunkSize, blob.size));
      try {
        await waitOnline();
        const r = await putChunk(`/api/uploads/${mediaId}/chunk?offset=${offset}`, chunk, ctrl.signal, (loaded) => patch(localId, { progress: Math.min(0.99, (offset + loaded) / blob.size), status: 'uploading' }));
        if (r.status === 409 && typeof r.body.receivedBytes === 'number') {
          offset = r.body.receivedBytes; // server already has more (or less) — resume from there
          continue;
        }
        if (r.status >= 400 && r.status < 500) throw Object.assign(new Error(r.body.error ?? `Upload rejected (${r.status})`), { fatal: true });
        if (r.status !== 200) throw new Error(`server ${r.status}`);
        offset = r.body.receivedBytes ?? offset + chunk.size;
        attempt = 0;
        patch(localId, { progress: Math.min(0.99, offset / blob.size) });
      } catch (e) {
        if ((e as Error).name === 'AbortError' || (e as { fatal?: boolean }).fatal) throw e;
        attempt++;
        if (attempt > 8) throw new Error('Upload keeps failing — check your signal and tap retry.');
        patch(localId, { status: 'waiting', error: 'Connection dropped — retrying…' });
        await sleep(Math.min(30_000, 1000 * 2 ** (attempt - 1)));
        try {
          const st = await api<{ receivedBytes: number }>(`/api/uploads/${mediaId}`);
          offset = st.receivedBytes;
        } catch { /* keep offset */ }
      }
    }
    patch(localId, { status: 'finishing', progress: 0.995, error: undefined });
    let done: { id: string; url: string | null; duplicateOfId: string | null } | null = null;
    for (let i = 0; i < 6 && !done; i++) {
      try {
        done = await api('/api/uploads/' + mediaId + '/complete', { method: 'POST', body: {} });
      } catch (e) {
        const status = (e as { status?: number }).status ?? 0;
        if (status >= 400 && status < 500 && status !== 409) throw e;
        await sleep(1500 * (i + 1));
      }
    }
    if (!done) throw new Error('Could not confirm the upload — tap retry.');
    patch(localId, { status: 'done', progress: 1, url: done.url, duplicate: Boolean(done.duplicateOfId), error: undefined });
  } catch (e) {
    if ((e as Error).name === 'AbortError') {
      patch(localId, { status: 'cancelled' });
      if (items.get(localId)?.mediaId) api(`/api/uploads/${items.get(localId)!.mediaId}`, { method: 'DELETE' }).catch(() => {});
    } else {
      patch(localId, { status: 'error', error: (e as Error).message || 'Upload failed' });
    }
  } finally {
    controllers.delete(localId);
  }
}

export function startUpload(file: File, purpose: string): string {
  const localId = `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const kind = file.type.startsWith('video/') || /\.(mov|mp4|m4v|webm|3gp)$/i.test(file.name) ? 'VIDEO' : 'IMAGE';
  items.set(localId, { localId, name: file.name || (kind === 'VIDEO' ? 'video.mov' : 'photo.jpg'), kind, size: file.size, previewUrl: URL.createObjectURL(file), status: 'preparing', progress: 0, purpose });
  files.set(localId, file);
  emit();
  void run(localId);
  return localId;
}

export function retryUpload(localId: string) {
  const it = items.get(localId);
  if (!it || controllers.has(localId)) return;
  if (it.status === 'cancelled') patch(localId, { mediaId: undefined });
  void run(localId);
}

export function cancelUpload(localId: string) {
  controllers.get(localId)?.abort();
}

export function removeUpload(localId: string) {
  cancelUpload(localId);
  const it = items.get(localId);
  if (it) URL.revokeObjectURL(it.previewUrl);
  items.delete(localId);
  files.delete(localId);
  emit();
}

// Warn before closing the tab mid-upload.
window.addEventListener('beforeunload', (e) => {
  if (activeUploadCount() > 0) {
    e.preventDefault();
    e.returnValue = '';
  }
});
