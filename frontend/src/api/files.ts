import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, downloadBlob, saveBlob, upload, type UploadOptions } from './client';
import { qk } from './keys';
import type { FileItem, ID } from './types';

/** Contract limits — validate on the client before uploading for instant feedback. */
export const MAX_FILE_SIZE = 25 * 1024 * 1024;
export const MAX_AVATAR_SIZE = 2 * 1024 * 1024;
export const ALLOWED_FILE_EXTENSIONS = [
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'txt',
  'md',
  'csv',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'zip',
  'rar',
  '7z',
  'json',
  'py',
  'js',
  'ts',
  'html',
  'css',
  'java',
  'c',
  'cpp',
  'ipynb',
  'fig',
  'mp4',
  'mp3',
] as const;

export function fileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx === -1 ? '' : filename.slice(idx + 1).toLowerCase();
}

/** Returns the contract error code the server would answer with, or `null` when the file is fine. */
export function validateFile(file: File): 'file_too_large' | 'file_type_not_allowed' | null {
  if (file.size > MAX_FILE_SIZE) return 'file_too_large';
  if (!(ALLOWED_FILE_EXTENSIONS as readonly string[]).includes(fileExtension(file.name)))
    return 'file_type_not_allowed';
  return null;
}

export const filesApi = {
  /** Newest first. */
  list: (projectId: ID) => api.get<FileItem[]>(`/projects/${projectId}/files`),
  upload: (projectId: ID, file: File, opts?: UploadOptions) =>
    upload<FileItem>(`/projects/${projectId}/files`, file, opts),
  download: (id: ID, signal?: AbortSignal) => downloadBlob(`/files/${id}/download`, { signal }),
  remove: (id: ID) => api.delete(`/files/${id}`),
};

/** Download a project file through an authenticated request and hand it to the browser. */
export async function downloadFile(file: Pick<FileItem, 'id' | 'filename'>): Promise<void> {
  const { blob, filename } = await filesApi.download(file.id);
  saveBlob(blob, filename ?? file.filename);
}

export function useProjectFiles(projectId: ID | undefined) {
  return useQuery({
    queryKey: qk.projects.files(projectId ?? ''),
    queryFn: () => filesApi.list(projectId as ID),
    enabled: Boolean(projectId),
  });
}

/**
 * Upload one file with progress:
 *   const up = useUploadFile(projectId);
 *   up.mutate({ file, onProgress: setFraction, signal: controller.signal });
 */
export function useUploadFile(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, ...opts }: { file: File } & UploadOptions) =>
      filesApi.upload(projectId, file, opts),
    onSuccess: (item) => {
      qc.setQueryData<FileItem[]>(qk.projects.files(projectId), (list) =>
        list ? [item, ...list.filter((f) => f.id !== item.id)] : list,
      );
    },
  });
}

export function useDownloadFile() {
  return useMutation({ mutationFn: downloadFile });
}

export function useDeleteFile(projectId: ID) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: filesApi.remove,
    onSuccess: (_void, id) => {
      qc.setQueryData<FileItem[]>(qk.projects.files(projectId), (list) =>
        list?.filter((f) => f.id !== id),
      );
    },
  });
}
