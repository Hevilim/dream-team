import { useCallback, useRef, useState } from 'react';
import { isApiError, useUploadFile, validateFile, type ID } from '@/api';

export type UploadStatus = 'queued' | 'uploading' | 'done' | 'error' | 'rejected' | 'cancelled';

export interface UploadItem {
  id: string;
  name: string;
  size: number;
  status: UploadStatus;
  /** 0..1 */
  progress: number;
  /** Contract error code for `error` / `rejected`. */
  code?: string;
}

const PARALLEL = 3;
let seq = 0;

/**
 * Upload queue for the files tab: validates against the contract limits before sending,
 * uploads up to three files at a time, reports per-file progress and supports cancel / retry.
 */
export function useUploads(projectId: ID, onBatchDone: (uploaded: number) => void) {
  const upload = useUploadFile(projectId);
  const [items, setItems] = useState<UploadItem[]>([]);
  const files = useRef(new Map<string, File>());
  const controllers = useRef(new Map<string, AbortController>());
  const waiting = useRef<string[]>([]);
  const active = useRef(0);
  const uploadedInBatch = useRef(0);
  const onBatchDoneRef = useRef(onBatchDone);
  onBatchDoneRef.current = onBatchDone;
  const mutateRef = useRef(upload.mutateAsync);
  mutateRef.current = upload.mutateAsync;

  const patch = useCallback((id: string, change: Partial<UploadItem>) => {
    setItems((list) => list.map((item) => (item.id === id ? { ...item, ...change } : item)));
  }, []);

  const pump = useCallback(() => {
    while (active.current < PARALLEL && waiting.current.length > 0) {
      const id = waiting.current.shift() as string;
      const file = files.current.get(id);
      if (!file) continue;
      const controller = new AbortController();
      controllers.current.set(id, controller);
      active.current++;
      patch(id, { status: 'uploading', progress: 0, code: undefined });
      let shown = 0;
      mutateRef
        .current({
          file,
          signal: controller.signal,
          onProgress: (fraction) => {
            if (fraction - shown < 0.02 && fraction < 1) return;
            shown = fraction;
            patch(id, { progress: fraction });
          },
        })
        .then(() => {
          uploadedInBatch.current++;
          files.current.delete(id);
          patch(id, { status: 'done', progress: 1 });
          // Finished rows leave the queue by themselves; problems stay until dismissed.
          window.setTimeout(() => setItems((list) => list.filter((i) => i.id !== id)), 2500);
        })
        .catch((err: unknown) => {
          const code = isApiError(err) ? err.code : 'unknown';
          if (code === 'aborted') {
            files.current.delete(id);
            setItems((list) => list.filter((i) => i.id !== id));
          } else {
            patch(id, { status: 'error', code });
          }
        })
        .finally(() => {
          controllers.current.delete(id);
          active.current--;
          if (active.current === 0 && waiting.current.length === 0) {
            const uploaded = uploadedInBatch.current;
            uploadedInBatch.current = 0;
            if (uploaded > 0) onBatchDoneRef.current(uploaded);
          }
          pump();
        });
    }
  }, [patch]);

  const add = useCallback(
    (incoming: File[]) => {
      if (incoming.length === 0) return;
      const next: UploadItem[] = incoming.map((file) => {
        const id = `u${++seq}`;
        // The server rejects empty files (422); say so instead of a generic failure.
        const code = file.size === 0 ? 'empty_file' : validateFile(file);
        if (code)
          return { id, name: file.name, size: file.size, status: 'rejected', progress: 0, code };
        files.current.set(id, file);
        waiting.current.push(id);
        return { id, name: file.name, size: file.size, status: 'queued', progress: 0 };
      });
      setItems((list) => [...list, ...next]);
      pump();
    },
    [pump],
  );

  /** Cancel a running / queued upload, or dismiss a finished / failed row. */
  const dismiss = useCallback((id: string) => {
    const controller = controllers.current.get(id);
    if (controller) {
      controller.abort();
      return;
    }
    waiting.current = waiting.current.filter((w) => w !== id);
    files.current.delete(id);
    setItems((list) => list.filter((i) => i.id !== id));
  }, []);

  const retry = useCallback(
    (id: string) => {
      if (!files.current.has(id)) return;
      patch(id, { status: 'queued', progress: 0, code: undefined });
      waiting.current.push(id);
      pump();
    },
    [patch, pump],
  );

  const clearProblems = useCallback(() => {
    setItems((list) =>
      list.filter((i) => {
        const problem = i.status === 'rejected' || i.status === 'error';
        if (problem) files.current.delete(i.id);
        return !problem;
      }),
    );
  }, []);

  return { items, add, dismiss, retry, clearProblems };
}
