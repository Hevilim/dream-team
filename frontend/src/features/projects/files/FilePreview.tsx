import * as RD from '@radix-ui/react-dialog';
import { ChevronLeft, ChevronRight, Download, ExternalLink, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { filesApi, isApiError, saveBlob, type FileItem } from '@/api';
import { Button, ErrorState, IconButton, Skeleton } from '@/components/ui';
import { useFocusReturn } from '@/lib/focusReturn';
import { formatBytes } from '@/lib/format';
import { displayName } from '@/lib/user';
import { previewMime, previewMode, type PreviewMode } from './fileKind';

type Loaded =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'ready'; blob: Blob; url: string; text: string | null };

const MAX_TEXT_CHARS = 200_000;

/** Fetches the file through the authenticated API and exposes it as an object URL. */
function useFileBlob(file: FileItem, mode: PreviewMode) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<Loaded>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    let url: string | null = null;
    void (async () => {
      try {
        const { blob: raw } = await filesApi.download(file.id, controller.signal);
        const mime = previewMime(file.filename);
        const blob = mime ? new Blob([raw], { type: mime }) : raw;
        const text = mode === 'text' ? (await blob.text()).slice(0, MAX_TEXT_CHARS) : null;
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setState({ status: 'ready', blob, url, text });
      } catch (error) {
        if (isApiError(error) && error.code === 'aborted') return;
        setState({ status: 'error', error });
      }
    })();
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [file.id, file.filename, mode, attempt]);

  const retry = () => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  };
  return { state, retry };
}

function PreviewBody({ file, mode }: { file: FileItem; mode: PreviewMode }) {
  const { t } = useTranslation();
  const { state, retry } = useFileBlob(file, mode);

  if (state.status === 'loading') {
    return (
      <div role="status" aria-busy="true" className="flex w-full max-w-3xl flex-col gap-3 px-4">
        <span className="sr-only">{t('common:loading')}</span>
        <Skeleton className="h-[50dvh] w-full rounded-xl" />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="bg-surface border-line rounded-xl border">
        <ErrorState error={state.error} onRetry={retry} size="compact" />
      </div>
    );
  }
  if (mode === 'image') {
    return (
      <img
        src={state.url}
        alt={file.filename}
        className="max-h-full max-w-full rounded-md object-contain shadow-lg"
      />
    );
  }
  if (mode === 'text') {
    return (
      <pre className="border-line bg-surface text-ink h-full w-full max-w-4xl overflow-auto rounded-xl border p-4 font-mono text-[13px] leading-5 whitespace-pre-wrap shadow-lg sm:p-5">
        {state.text}
      </pre>
    );
  }
  // PDF: desktop browsers render it inline; phones usually can't, so offer the system viewer.
  return (
    <div className="flex h-full w-full max-w-5xl flex-col gap-3">
      <iframe
        src={state.url}
        title={file.filename}
        className="border-line bg-surface hidden min-h-0 w-full flex-1 rounded-xl border shadow-lg md:block"
      />
      <div className="border-line bg-surface flex flex-col items-center gap-3 rounded-xl border p-6 text-center md:hidden">
        <p className="text-muted text-sm text-pretty">{t('files:preview.pdfMobile')}</p>
        <Button asChild variant="primary" leftIcon={<ExternalLink />}>
          <a href={state.url} target="_blank" rel="noopener noreferrer">
            {t('files:preview.openInViewer')}
          </a>
        </Button>
      </div>
    </div>
  );
}

export interface FilePreviewProps {
  /** Files that can be previewed, in list order. */
  files: FileItem[];
  /** Id of the file shown, or `null` when closed. */
  fileId: string | null;
  onChange: (fileId: string | null) => void;
}

/** Full-screen lightbox for images, PDFs and small text files, with previous / next. */
export function FilePreview({ files, fileId, onChange }: FilePreviewProps) {
  const { t } = useTranslation();
  const index = files.findIndex((f) => f.id === fileId);
  const file = index === -1 ? null : (files[index] ?? null);
  const mode = file ? previewMode(file) : null;
  const prev = index > 0 ? files[index - 1] : undefined;
  const next = index !== -1 && index < files.length - 1 ? files[index + 1] : undefined;
  const [saving, setSaving] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const focusReturn = useFocusReturn(Boolean(file));

  const download = async () => {
    if (!file) return;
    setSaving(true);
    try {
      const { blob, filename } = await filesApi.download(file.id);
      saveBlob(blob, filename ?? file.filename);
    } finally {
      setSaving(false);
    }
  };

  return (
    <RD.Root open={Boolean(file)} onOpenChange={(open) => !open && onChange(null)}>
      <RD.Portal>
        <RD.Overlay className="animate-fade-in bg-overlay fixed inset-0 z-50 backdrop-blur-sm" />
        <RD.Content
          ref={contentRef}
          className="fixed inset-0 z-50 flex flex-col outline-none"
          // Focus the surface, not the first button: Esc and the arrow keys work right away.
          onCloseAutoFocus={focusReturn.onClose}
          onOpenAutoFocus={(e) => {
            focusReturn.onOpen(e);
            e.preventDefault();
            contentRef.current?.focus();
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' && prev) onChange(prev.id);
            if (e.key === 'ArrowRight' && next) onChange(next.id);
          }}
        >
          <div className="border-line bg-surface flex items-center gap-2 border-b px-3 py-2 sm:px-4">
            <div className="min-w-0 flex-1">
              <RD.Title className="text-ink truncate text-sm font-semibold">
                {file?.filename}
              </RD.Title>
              <RD.Description className="text-muted truncate text-xs">
                {file &&
                  t('files:preview.meta', {
                    size: formatBytes(file.size),
                    name: displayName(file.uploader),
                  })}
              </RD.Description>
            </div>
            {files.length > 1 && index !== -1 && (
              <span className="tabular text-muted hidden text-xs sm:block">
                {t('files:preview.position', { current: index + 1, total: files.length })}
              </span>
            )}
            <IconButton
              label={t('common:download')}
              icon={<Download />}
              loading={saving}
              onClick={() => void download()}
            />
            <RD.Close asChild>
              <IconButton label={t('common:close')} icon={<X />} />
            </RD.Close>
          </div>
          <div
            className="relative flex min-h-0 flex-1 items-center justify-center p-3 sm:p-6"
            onClick={(e) => e.target === e.currentTarget && onChange(null)}
          >
            {file && mode && <PreviewBody key={file.id} file={file} mode={mode} />}
            {prev && (
              <IconButton
                label={t('files:preview.previous')}
                icon={<ChevronLeft />}
                variant="secondary"
                size="lg"
                className="absolute top-1/2 left-2 -translate-y-1/2 rounded-full sm:left-4"
                onClick={() => onChange(prev.id)}
              />
            )}
            {next && (
              <IconButton
                label={t('files:preview.next')}
                icon={<ChevronRight />}
                variant="secondary"
                size="lg"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full sm:right-4"
                onClick={() => onChange(next.id)}
              />
            )}
          </div>
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}
