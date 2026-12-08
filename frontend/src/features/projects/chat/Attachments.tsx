import { Download, ImageOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { filesApi, toastError, useDownloadFile, type FileItem } from '@/api';
import { Spinner } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatBytes } from '@/lib/format';
import { fileKind, KIND_ICON, KIND_TONE, previewMime, previewMode } from '../files/fileKind';

/* Object URLs of downloaded image attachments, shared by every row (session lifetime). */
const thumbs = new Map<string, Promise<string>>();

function loadThumb(file: FileItem): Promise<string> {
  let hit = thumbs.get(file.id);
  if (!hit) {
    hit = filesApi.download(file.id).then(({ blob }) => {
      const mime = previewMime(file.filename);
      return URL.createObjectURL(mime ? new Blob([blob], { type: mime }) : blob);
    });
    hit.catch(() => thumbs.delete(file.id));
    thumbs.set(file.id, hit);
  }
  return hit;
}

export const isImage = (file: Pick<FileItem, 'filename' | 'size'>) =>
  previewMode(file) === 'image';

function Thumb({
  file,
  single,
  onOpen,
}: {
  file: FileItem;
  single: boolean;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const [state, setState] = useState<{ url?: string; failed?: boolean }>({});
  useEffect(() => {
    let alive = true;
    loadThumb(file).then(
      (url) => alive && setState({ url }),
      () => alive && setState({ failed: true }),
    );
    return () => {
      alive = false;
    };
  }, [file]);

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t('chat:attachments.open', { name: file.filename })}
      className={cn(
        'bg-subtle border-line relative block overflow-hidden rounded-lg border',
        single ? 'h-48 w-60 max-w-full sm:h-56 sm:w-72' : 'aspect-square w-full',
      )}
    >
      {state.url ? (
        <img
          src={state.url}
          alt={file.filename}
          loading="lazy"
          decoding="async"
          className="size-full object-cover"
        />
      ) : state.failed ? (
        <span className="text-faint flex size-full items-center justify-center">
          <ImageOff aria-hidden className="size-5" />
        </span>
      ) : (
        <span className="bg-hover block size-full animate-pulse" />
      )}
    </button>
  );
}

/** A file attachment: opens in the lightbox when it can be previewed, otherwise downloads. */
export function FileCard({
  file,
  own,
  onOpen,
}: {
  file: FileItem;
  own: boolean;
  onOpen?: () => void;
}) {
  const { t } = useTranslation();
  const download = useDownloadFile();
  const kind = fileKind(file.filename);
  const Icon = KIND_ICON[kind];
  return (
    <button
      type="button"
      onClick={() => (onOpen ? onOpen() : download.mutate(file, { onError: toastError }))}
      className={cn(
        'flex w-64 max-w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors',
        own
          ? 'border-on-brand/20 bg-on-brand/10 hover:bg-on-brand/15'
          : 'border-line bg-surface hover:bg-hover',
      )}
      aria-label={t(onOpen ? 'chat:attachments.open' : 'chat:attachments.download', {
        name: file.filename,
      })}
    >
      <span
        aria-hidden
        className={cn('flex size-9 shrink-0 items-center justify-center rounded-md', KIND_TONE[kind])}
      >
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate text-[13px] font-medium', own ? 'text-on-brand' : 'text-ink')}>
          {file.filename}
        </span>
        <span className={cn('tabular block text-xs', own ? 'text-on-brand/75' : 'text-muted')}>
          {formatBytes(file.size)}
        </span>
      </span>
      <span aria-hidden className={cn('shrink-0', own ? 'text-on-brand/80' : 'text-faint')}>
        {download.isPending ? <Spinner /> : <Download className="size-4" />}
      </span>
    </button>
  );
}

/** Images as a thumbnail grid (opens the files lightbox), other files as download cards. */
export function Attachments({
  files,
  own,
  onOpen,
}: {
  files: FileItem[];
  own: boolean;
  onOpen: (files: FileItem[], fileId: string) => void;
}) {
  const images = files.filter(isImage);
  const others = files.filter((f) => !isImage(f));
  const previewable = files.filter((f) => previewMode(f) !== null);
  return (
    <div className={cn('flex flex-col gap-1.5', own ? 'items-end' : 'items-start')}>
      {images.length > 0 && (
        <div
          className={cn(
            'grid gap-1',
            images.length === 1 ? 'grid-cols-1' : 'w-60 grid-cols-2 sm:w-72',
          )}
        >
          {images.map((file) => (
            <Thumb
              key={file.id}
              file={file}
              single={images.length === 1}
              onOpen={() => onOpen(previewable, file.id)}
            />
          ))}
        </div>
      )}
      {others.map((file) => (
        <FileCard
          key={file.id}
          file={file}
          own={own}
          onOpen={previewMode(file) ? () => onOpen(previewable, file.id) : undefined}
        />
      ))}
    </div>
  );
}
