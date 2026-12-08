import { Download, Eye, Paperclip, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { isApiError } from '@/api/client';
import { toastError } from '@/api/errors';
import { downloadFile, validateFile } from '@/api/files';
import { useDeleteAttachment, useUploadAttachment } from '@/api/taskExtras';
import type { FileItem, Task } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { IconButton } from '@/components/ui/IconButton';
import { ProgressBar } from '@/components/ui/Progress';
import { cn } from '@/lib/cn';
import { formatBytes, formatRelative, useFormat } from '@/lib/format';
import { displayName } from '@/lib/user';
import { FilePreview } from '../files/FilePreview';
import { fileKind, KIND_ICON, KIND_TONE, previewMode } from '../files/fileKind';

interface UploadRow {
  id: string;
  name: string;
  size: number;
  status: 'uploading' | 'error' | 'rejected';
  progress: number;
  code?: string;
}

let seq = 0;

/** Upload queue of the task drawer (same limits and messages as the Files tab). */
export function useAttachmentUploads(task: Pick<Task, 'id' | 'project_id'>) {
  const { t } = useTranslation();
  const upload = useUploadAttachment(task);
  const [rows, setRows] = useState<UploadRow[]>([]);
  const files = useRef(new Map<string, File>());
  const controllers = useRef(new Map<string, AbortController>());
  const mutateRef = useRef(upload.mutateAsync);
  mutateRef.current = upload.mutateAsync;

  const patch = (id: string, change: Partial<UploadRow>) =>
    setRows((list) => list.map((r) => (r.id === id ? { ...r, ...change } : r)));

  const start = useCallback(
    (id: string) => {
      const file = files.current.get(id);
      if (!file) return;
      const controller = new AbortController();
      controllers.current.set(id, controller);
      patch(id, { status: 'uploading', progress: 0, code: undefined });
      mutateRef
        .current({
          file,
          signal: controller.signal,
          onProgress: (progress) => patch(id, { progress }),
        })
        .then(() => {
          files.current.delete(id);
          setRows((list) => list.filter((r) => r.id !== id));
          toast.success(t('board:attachments.uploaded', { name: file.name }));
        })
        .catch((err: unknown) => {
          const code = isApiError(err) ? err.code : 'unknown';
          if (code === 'aborted') {
            files.current.delete(id);
            setRows((list) => list.filter((r) => r.id !== id));
          } else patch(id, { status: 'error', code });
        })
        .finally(() => controllers.current.delete(id));
    },
    [t],
  );

  const add = useCallback(
    (incoming: File[]) => {
      for (const file of incoming) {
        const id = `a${++seq}`;
        const code = file.size === 0 ? 'empty_file' : validateFile(file);
        if (code) {
          setRows((list) => [
            ...list,
            { id, name: file.name, size: file.size, status: 'rejected', progress: 0, code },
          ]);
          continue;
        }
        files.current.set(id, file);
        setRows((list) => [
          ...list,
          { id, name: file.name, size: file.size, status: 'uploading', progress: 0 },
        ]);
        start(id);
      }
    },
    [start],
  );

  const dismiss = (id: string) => {
    const c = controllers.current.get(id);
    if (c) return c.abort();
    files.current.delete(id);
    setRows((list) => list.filter((r) => r.id !== id));
  };

  return { rows, add, dismiss, retry: start };
}
export type AttachmentUploads = ReturnType<typeof useAttachmentUploads>;

export interface AttachmentsProps {
  task: Pick<Task, 'id' | 'project_id'>;
  attachments: FileItem[];
  uploads: AttachmentUploads;
  canManage: boolean;
  currentUserId?: string;
}

export function Attachments({
  task,
  attachments,
  uploads,
  canManage,
  currentUserId,
}: AttachmentsProps) {
  const { t } = useTranslation();
  useFormat();
  const confirm = useConfirm();
  const remove = useDeleteAttachment(task);
  const inputRef = useRef<HTMLInputElement>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const previewable = attachments.filter((f) => previewMode(f));

  const download = async (file: FileItem) => {
    setDownloading(file.id);
    try {
      await downloadFile(file);
    } catch (err) {
      toastError(err);
    } finally {
      setDownloading(null);
    }
  };

  const del = async (file: FileItem) => {
    const ok = await confirm({
      title: t('board:attachments.delete.title'),
      description: t('board:attachments.delete.text', { name: file.filename }),
      confirmLabel: t('board:attachments.delete.confirm'),
      onConfirm: () => remove.mutateAsync(file.id),
    });
    if (ok) toast.success(t('board:attachments.deleted'));
  };

  const errorFor = (row: UploadRow) =>
    row.code === 'empty_file'
      ? t('files:upload.empty')
      : t(`errors:codes.${row.code ?? 'unknown'}`, { defaultValue: t('errors:codes.unknown') });

  return (
    <section aria-labelledby="task-attachments-heading">
      <div className="mb-2 flex min-h-8 items-center justify-between gap-2">
        <h3 id="task-attachments-heading" className="text-ink text-[13px] font-semibold">
          {t('board:attachments.title')}
          {attachments.length > 0 && (
            <span className="tabular text-muted ml-1.5 font-medium">{attachments.length}</span>
          )}
        </h3>
        <Button
          size="sm"
          variant="ghost"
          leftIcon={<Upload />}
          onClick={() => inputRef.current?.click()}
        >
          {t('board:attachments.upload')}
        </Button>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            uploads.add(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
      </div>

      {attachments.length === 0 && uploads.rows.length === 0 && (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="border-line-strong text-muted hover:bg-subtle hover:text-ink flex min-h-14 w-full items-center gap-2 rounded-lg border border-dashed px-3 text-left text-[13px] transition-colors"
        >
          <Paperclip aria-hidden className="size-4 shrink-0" />
          {t('board:attachments.empty')}
        </button>
      )}

      <ul className="flex flex-col gap-1.5">
        {uploads.rows.map((row) => (
          <li
            key={row.id}
            className={cn(
              'border-line flex items-center gap-3 rounded-lg border px-3 py-2',
              row.status !== 'uploading' && 'border-danger-solid/40 bg-danger-soft/40',
            )}
          >
            <Paperclip aria-hidden className="text-faint size-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-ink truncate text-sm">{row.name}</p>
              {row.status === 'uploading' ? (
                <ProgressBar
                  size="sm"
                  value={row.progress * 100}
                  label={t('board:attachments.uploading', { name: row.name })}
                  className="mt-1.5"
                />
              ) : (
                <p role="alert" className="text-danger-ink text-xs">
                  {errorFor(row)}
                </p>
              )}
            </div>
            {row.status === 'error' && (
              <IconButton
                size="sm"
                icon={<RotateCcw />}
                label={t('board:attachments.retry')}
                onClick={() => uploads.retry(row.id)}
              />
            )}
            <IconButton
              size="sm"
              icon={<X />}
              label={
                row.status === 'uploading' ? t('board:attachments.cancel') : t('common:close')
              }
              onClick={() => uploads.dismiss(row.id)}
            />
          </li>
        ))}
        {attachments.map((file) => {
          const kind = fileKind(file.filename);
          const Icon = KIND_ICON[kind];
          const canPreview = Boolean(previewMode(file));
          const canDelete = canManage || file.uploader.id === currentUserId;
          return (
            <li
              key={file.id}
              className="border-line hover:bg-subtle group flex items-center gap-3 rounded-lg border px-3 py-2"
            >
              <span
                aria-hidden
                className={cn(
                  'flex size-8 shrink-0 items-center justify-center rounded-md [&>svg]:size-4',
                  KIND_TONE[kind],
                )}
              >
                <Icon />
              </span>
              <div className="min-w-0 flex-1">
                {canPreview ? (
                  <button
                    type="button"
                    onClick={() => setPreviewId(file.id)}
                    className="text-ink block max-w-full truncate text-left text-sm font-medium hover:underline"
                  >
                    {file.filename}
                  </button>
                ) : (
                  <p className="text-ink truncate text-sm font-medium">{file.filename}</p>
                )}
                <p className="text-muted truncate text-xs">
                  {t('board:attachments.meta', {
                    size: formatBytes(file.size),
                    name: displayName(file.uploader),
                    time: formatRelative(file.created_at),
                  })}
                </p>
              </div>
              {canPreview && (
                <IconButton
                  size="sm"
                  icon={<Eye />}
                  label={t('board:attachments.preview', { name: file.filename })}
                  onClick={() => setPreviewId(file.id)}
                  className="max-sm:hidden"
                />
              )}
              <IconButton
                size="sm"
                icon={<Download />}
                loading={downloading === file.id}
                label={t('board:attachments.download', { name: file.filename })}
                onClick={() => void download(file)}
              />
              {canDelete && (
                <IconButton
                  size="sm"
                  variant="danger"
                  icon={<Trash2 />}
                  label={t('board:attachments.delete.action', { name: file.filename })}
                  onClick={() => void del(file)}
                />
              )}
            </li>
          );
        })}
      </ul>
      {(attachments.length > 0 || uploads.rows.length > 0) && (
        <p className="text-faint mt-1.5 text-xs max-sm:hidden">{t('board:attachments.dropHint')}</p>
      )}
      <FilePreview files={previewable} fileId={previewId} onChange={setPreviewId} />
    </section>
  );
}
