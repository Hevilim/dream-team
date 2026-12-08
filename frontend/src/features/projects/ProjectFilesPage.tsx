import {
  CircleAlert,
  CircleCheck,
  Download,
  Eye,
  FolderOpen,
  Info,
  MoreHorizontal,
  RotateCw,
  SearchX,
  Trash2,
  Upload,
  UploadCloud,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ALLOWED_FILE_EXTENSIONS,
  fileExtension,
  toastError,
  useDeleteFile,
  useDownloadFile,
  useProjectFiles,
  type FileItem,
} from '@/api';
import {
  Avatar,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingRegion,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ProgressBar,
  SearchInput,
  Select,
  Skeleton,
  toast,
  Tooltip,
  useConfirm,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatBytes, formatDateTime, formatRelative } from '@/lib/format';
import { displayName } from '@/lib/user';
import { useRealtimeEvent } from '@/realtime';
import { useCurrentUser } from '@/stores/auth';
import { useHistoryValue } from '@/components/layout/useHistoryOverlay';
import { FilePreview } from './files/FilePreview';
import { fileKind, KIND_ICON, KIND_TONE, previewMode } from './files/fileKind';
import { useUploads, type UploadItem } from './files/useUploads';
import { useProjectContext } from './ProjectLayout';

type SortKey = 'newest' | 'oldest' | 'name' | 'size';
const SORTS: readonly SortKey[] = ['newest', 'oldest', 'name', 'size'];
const ACCEPT = ALLOWED_FILE_EXTENSIONS.map((ext) => `.${ext}`).join(',');

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files');

function FileTile({ filename, className }: { filename: string; className?: string }) {
  const kind = fileKind(filename);
  const Icon = KIND_ICON[kind];
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-9 shrink-0 items-center justify-center rounded-lg',
        KIND_TONE[kind],
        className,
      )}
    >
      <Icon className="size-[18px]" />
    </span>
  );
}

function UploadRow({
  item,
  onDismiss,
  onRetry,
}: {
  item: UploadItem;
  onDismiss: () => void;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const problem = item.status === 'rejected' || item.status === 'error';
  const running = item.status === 'uploading' || item.status === 'queued';
  const ext = fileExtension(item.name);

  let detail: string;
  if (item.status === 'rejected' && item.code === 'empty_file') detail = t('files:upload.empty');
  else if (item.status === 'rejected' && item.code === 'file_too_large')
    detail = t('files:upload.tooLarge', { size: formatBytes(item.size) });
  else if (item.status === 'rejected')
    detail = ext ? t('files:upload.typeNotAllowed', { ext }) : t('files:upload.noExtension');
  else if (item.status === 'error' && item.code === 'file_too_large')
    detail = t('files:upload.tooLarge', { size: formatBytes(item.size) });
  else if (item.status === 'error' && item.code === 'file_type_not_allowed')
    detail = ext ? t('files:upload.typeNotAllowed', { ext }) : t('files:upload.noExtension');
  else if (item.status === 'error' && item.code === 'network_error')
    detail = t('files:upload.networkError');
  else if (item.status === 'error') detail = t('files:upload.failed');
  else if (item.status === 'done') detail = t('files:upload.done');
  else if (item.status === 'queued') detail = t('files:upload.queued');
  else
    detail = t('files:upload.progress', {
      percent: Math.round(item.progress * 100),
      size: formatBytes(item.size),
    });

  return (
    <li className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
      <FileTile filename={item.name} />
      <div className="min-w-0 flex-1">
        <p className="text-ink truncate text-sm font-medium">{item.name}</p>
        <p
          className={cn(
            'tabular mt-0.5 flex items-center gap-1 text-xs',
            problem
              ? 'text-danger-ink'
              : item.status === 'done'
                ? 'text-success-ink'
                : 'text-muted',
          )}
          role={problem ? 'alert' : undefined}
        >
          {problem && <CircleAlert aria-hidden className="size-3.5 shrink-0" />}
          {item.status === 'done' && <CircleCheck aria-hidden className="size-3.5 shrink-0" />}
          <span className="min-w-0">{detail}</span>
        </p>
        {running && (
          <ProgressBar
            size="sm"
            className="mt-1.5"
            value={item.progress * 100}
            label={t('files:upload.progressLabel', { name: item.name })}
          />
        )}
      </div>
      {item.status === 'error' &&
        item.code !== 'file_too_large' &&
        item.code !== 'file_type_not_allowed' && (
          <IconButton label={t('common:retry')} icon={<RotateCw />} size="sm" onClick={onRetry} />
        )}
      {item.status !== 'done' && (
        <IconButton
          label={running ? t('files:upload.cancel') : t('files:upload.dismiss')}
          icon={<X />}
          size="sm"
          onClick={onDismiss}
        />
      )}
    </li>
  );
}

function AllowedTypes() {
  const { t } = useTranslation();
  return (
    <Popover>
      <PopoverTrigger className="link inline-flex items-center gap-1 rounded-sm text-[13px]">
        <Info aria-hidden className="size-3.5" />
        {t('files:drop.allowedLink')}
      </PopoverTrigger>
      <PopoverContent align="center" className="p-4">
        <p className="text-ink text-sm font-semibold">{t('files:drop.allowedTitle')}</p>
        <p className="text-muted mt-1 text-[13px]">{t('files:drop.allowedText')}</p>
        <p className="text-ink mt-3 font-mono text-xs leading-5">
          {ALLOWED_FILE_EXTENSIONS.join(' · ')}
        </p>
      </PopoverContent>
    </Popover>
  );
}

export default function ProjectFilesPage() {
  const { t } = useTranslation();
  const { project, canManage } = useProjectContext();
  const me = useCurrentUser();
  const query = useProjectFiles(project.id);
  const remove = useDeleteFile(project.id);
  const download = useDownloadFile();
  const confirm = useConfirm();

  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortKey>('newest');
  // A history entry: the phone's Back button closes the full-screen preview.
  const [previewId, setPreviewId] = useHistoryValue('filePreview');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const uploads = useUploads(project.id, (count) =>
    toast.success(t('files:upload.uploaded', { count })),
  );

  // The list itself is patched by the realtime layer; tell the user what just happened.
  useRealtimeEvent('file.created', ({ project_id, file }) => {
    if (project_id !== project.id || file.uploader.id === me?.id) return;
    toast.info(t('files:live.uploaded', { name: displayName(file.uploader), file: file.filename }));
  });
  useRealtimeEvent('file.deleted', ({ project_id, file_id }) => {
    if (project_id === project.id && file_id === previewId) setPreviewId(null);
  });

  const files = query.data;
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = (files ?? []).filter(
      (f) =>
        !term ||
        f.filename.toLowerCase().includes(term) ||
        displayName(f.uploader).toLowerCase().includes(term),
    );
    const byDate = (a: FileItem, b: FileItem) => b.created_at.localeCompare(a.created_at);
    switch (sort) {
      case 'oldest':
        return list.sort((a, b) => -byDate(a, b));
      case 'name':
        return list.sort((a, b) =>
          a.filename.localeCompare(b.filename, undefined, { numeric: true, sensitivity: 'base' }),
        );
      case 'size':
        return list.sort((a, b) => b.size - a.size || byDate(a, b));
      default:
        return list.sort(byDate);
    }
  }, [files, search, sort]);
  const previewable = useMemo(() => visible.filter((f) => previewMode(f)), [visible]);
  const totalBytes = useMemo(() => (files ?? []).reduce((sum, f) => sum + f.size, 0), [files]);

  const pick = () => inputRef.current?.click();
  const canDelete = (file: FileItem) => canManage || file.uploader.id === me?.id;

  const onDownload = (file: FileItem) => {
    setDownloadingId(file.id);
    download.mutate(file, {
      onError: toastError,
      onSettled: () => setDownloadingId((id) => (id === file.id ? null : id)),
    });
  };

  const onDelete = async (file: FileItem) => {
    const ok = await confirm({
      title: t('files:delete.title'),
      description: t('files:delete.text', { name: file.filename }),
      onConfirm: () => remove.mutateAsync(file.id),
    });
    if (ok) toast.success(t('files:delete.done'));
  };

  const dropHandlers = {
    onDragEnter: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current++;
      setDragging(true);
    },
    onDragOver: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    },
    onDragLeave: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    },
    onDrop: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      uploads.add(Array.from(e.dataTransfer.files));
    },
  };

  const problems = uploads.items.filter((i) => i.status === 'rejected' || i.status === 'error');
  const isEmpty = files !== undefined && files.length === 0;

  return (
    <section aria-label={t('nav:project.files')} className="relative" {...dropHandlers}>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          uploads.add(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />

      {/* Drop zone: large when the project has no files yet, a slim strip otherwise. */}
      {!query.isPending && !query.isError && (
        <div
          className={cn(
            'rounded-xl border border-dashed transition-colors duration-150',
            dragging ? 'border-brand bg-brand-soft' : 'border-line-strong bg-surface',
            isEmpty
              ? 'flex flex-col items-center px-6 py-12 text-center sm:py-16'
              : 'flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center',
          )}
        >
          {isEmpty ? (
            <>
              <span
                aria-hidden
                className="border-line bg-subtle text-muted mb-4 flex size-12 items-center justify-center rounded-xl border"
              >
                <UploadCloud className="size-6" />
              </span>
              <h2 className="text-ink text-base font-semibold">
                {dragging ? t('files:drop.active') : t('files:empty.title')}
              </h2>
              <p className="text-muted mt-1 max-w-md text-sm text-pretty">
                {t('files:empty.text')}
              </p>
              <Button variant="primary" className="mt-5" leftIcon={<Upload />} onClick={pick}>
                {t('files:drop.choose')}
              </Button>
              <p className="text-muted mt-4 text-[13px]">{t('files:drop.limit')}</p>
              <div className="mt-1">
                <AllowedTypes />
              </div>
            </>
          ) : (
            <>
              <span
                aria-hidden
                className={cn(
                  'hidden size-9 shrink-0 items-center justify-center rounded-lg sm:flex',
                  dragging ? 'bg-brand text-on-brand' : 'bg-subtle text-muted',
                )}
              >
                <UploadCloud className="size-[18px]" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-ink text-sm font-medium">
                  {dragging ? t('files:drop.active') : t('files:drop.title')}
                </p>
                <p className="text-muted mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]">
                  <span>{t('files:drop.limit')}</span>
                  <AllowedTypes />
                </p>
              </div>
              <Button variant="primary" leftIcon={<Upload />} onClick={pick}>
                {t('files:drop.choose')}
              </Button>
            </>
          )}
        </div>
      )}

      {uploads.items.length > 0 && (
        <div className="border-line bg-surface mt-3 rounded-xl border">
          <div className="border-line flex items-center justify-between gap-3 border-b px-3 py-2 sm:px-4">
            <h2 className="text-ink text-[13px] font-semibold">{t('files:upload.title')}</h2>
            {problems.length > 0 && (
              <Button variant="ghost" size="sm" onClick={uploads.clearProblems}>
                {t('files:upload.clearProblems')}
              </Button>
            )}
          </div>
          <ul aria-label={t('files:upload.title')} className="divide-line divide-y">
            {uploads.items.map((item) => (
              <UploadRow
                key={item.id}
                item={item}
                onDismiss={() => uploads.dismiss(item.id)}
                onRetry={() => uploads.retry(item.id)}
              />
            ))}
          </ul>
        </div>
      )}

      {query.isPending ? (
        <LoadingRegion>
          <Skeleton className="h-[74px] w-full rounded-xl" />
          <div className="border-line bg-surface mt-4 rounded-xl border px-4">
            {Array.from({ length: 5 }, (_, i) => (
              <div
                key={i}
                className="border-line flex items-center gap-3 border-b py-3 last:border-0"
              >
                <Skeleton className="size-9 rounded-lg" />
                <div className="flex flex-1 flex-col gap-1.5">
                  <Skeleton className="h-3.5 w-2/5" />
                  <Skeleton className="h-3 w-1/4" />
                </div>
              </div>
            ))}
          </div>
        </LoadingRegion>
      ) : query.isError ? (
        <div className="border-line bg-surface rounded-xl border">
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        </div>
      ) : isEmpty ? null : (
        <>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder={t('files:searchPlaceholder')}
              aria-label={t('files:searchPlaceholder')}
              className="sm:w-72"
            />
            <Select<SortKey>
              value={sort}
              onValueChange={setSort}
              aria-label={t('files:sort.label')}
              className="sm:w-48"
              options={SORTS.map((value) => ({ value, label: t(`files:sort.${value}`) }))}
            />
            <p className="tabular text-muted text-[13px] sm:ml-auto">
              {t('files:summary', {
                files: t('common:counts.files', { count: files?.length ?? 0 }),
                size: formatBytes(totalBytes),
              })}
            </p>
          </div>

          {visible.length === 0 ? (
            <div className="border-line bg-surface mt-3 rounded-xl border">
              <EmptyState
                size="compact"
                icon={<SearchX />}
                title={t('files:noResults.title')}
                description={t('files:noResults.text', { query: search.trim() })}
                action={<Button onClick={() => setSearch('')}>{t('files:noResults.clear')}</Button>}
              />
            </div>
          ) : (
            <div className="border-line bg-surface mt-3 overflow-hidden rounded-xl border">
              <div
                aria-hidden
                className="border-line text-muted hidden h-9 items-center gap-4 border-b px-4 text-xs font-medium md:grid md:grid-cols-[minmax(0,1fr)_5.5rem_minmax(0,12rem)_8.5rem_7rem]"
              >
                <span>{t('files:columns.name')}</span>
                <span className="text-right">{t('files:columns.size')}</span>
                <span>{t('files:columns.uploader')}</span>
                <span>{t('files:columns.uploaded')}</span>
                <span />
              </div>
              <ul aria-label={t('nav:project.files')} className="divide-line divide-y">
                {visible.map((file) => {
                  const mode = previewMode(file);
                  const mine = file.uploader.id === me?.id;
                  const uploader = mine ? t('common:you') : displayName(file.uploader);
                  return (
                    <li
                      key={file.id}
                      className="hover:bg-subtle/60 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-3 py-2.5 transition-colors duration-150 sm:px-4 md:grid-cols-[minmax(0,1fr)_5.5rem_minmax(0,12rem)_8.5rem_7rem]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <FileTile filename={file.filename} />
                        <div className="min-w-0">
                          {mode ? (
                            <button
                              type="button"
                              onClick={() => setPreviewId(file.id)}
                              className="text-ink hover:underline underline-offset-2 block max-w-full truncate rounded-sm text-left text-sm font-medium"
                            >
                              {file.filename}
                            </button>
                          ) : (
                            <p className="text-ink truncate text-sm font-medium">{file.filename}</p>
                          )}
                          <p className="tabular text-muted mt-0.5 truncate text-xs md:hidden">
                            {t('files:rowMeta', {
                              size: formatBytes(file.size),
                              name: uploader,
                              when: formatRelative(file.created_at),
                            })}
                          </p>
                        </div>
                      </div>
                      <span className="tabular text-muted hidden text-right text-[13px] md:block">
                        {formatBytes(file.size)}
                      </span>
                      <span className="hidden min-w-0 items-center gap-2 md:flex">
                        <Avatar user={file.uploader} size="sm" />
                        <span className="text-ink truncate text-[13px]">{uploader}</span>
                      </span>
                      <span
                        className="text-muted hidden truncate text-[13px] md:block"
                        title={formatDateTime(file.created_at)}
                      >
                        {formatRelative(file.created_at)}
                      </span>

                      {/* Desktop actions */}
                      <div className="hidden items-center justify-end gap-0.5 md:flex">
                        {mode && (
                          <IconButton
                            label={t('files:actions.preview')}
                            icon={<Eye />}
                            size="sm"
                            onClick={() => setPreviewId(file.id)}
                          />
                        )}
                        <IconButton
                          label={t('common:download')}
                          icon={<Download />}
                          size="sm"
                          loading={downloadingId === file.id}
                          onClick={() => onDownload(file)}
                        />
                        {canDelete(file) ? (
                          <IconButton
                            label={t('common:delete')}
                            icon={<Trash2 />}
                            size="sm"
                            variant="danger"
                            onClick={() => void onDelete(file)}
                          />
                        ) : (
                          <Tooltip content={t('files:actions.deleteHint')}>
                            <span
                              tabIndex={0}
                              aria-label={t('files:actions.deleteHint')}
                              className="text-faint flex size-8 items-center justify-center rounded-md opacity-40"
                            >
                              <Trash2 aria-hidden className="size-4" />
                            </span>
                          </Tooltip>
                        )}
                      </div>

                      {/* Phone actions */}
                      <div className="flex items-center md:hidden">
                        <IconButton
                          label={t('common:download')}
                          icon={<Download />}
                          loading={downloadingId === file.id}
                          onClick={() => onDownload(file)}
                          noTooltip
                        />
                        {(mode || canDelete(file)) && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <IconButton
                                label={t('files:actions.more', { name: file.filename })}
                                icon={<MoreHorizontal />}
                                noTooltip
                              />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent>
                              {mode && (
                                <DropdownMenuItem
                                  icon={<Eye />}
                                  onSelect={() => setPreviewId(file.id)}
                                >
                                  {t('files:actions.preview')}
                                </DropdownMenuItem>
                              )}
                              {mode && canDelete(file) && <DropdownMenuSeparator />}
                              {canDelete(file) && (
                                <DropdownMenuItem
                                  tone="danger"
                                  icon={<Trash2 />}
                                  onSelect={() => void onDelete(file)}
                                >
                                  {t('common:delete')}
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </>
      )}

      {/* Whole-tab drop target feedback when the list is long and the strip is off screen. */}
      {dragging && !isEmpty && (
        <div
          aria-hidden
          className="border-brand bg-brand-soft/70 pointer-events-none absolute inset-0 z-10 flex items-start justify-center rounded-xl border-2 border-dashed pt-24"
        >
          <span className="bg-brand text-on-brand flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium shadow-lg">
            <FolderOpen className="size-4" />
            {t('files:drop.active')}
          </span>
        </div>
      )}

      <FilePreview files={previewable} fileId={previewId} onChange={setPreviewId} />
    </section>
  );
}
