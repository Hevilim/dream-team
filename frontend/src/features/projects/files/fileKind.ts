import {
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType,
  FileVideo,
  PenTool,
  Presentation,
  type LucideIcon,
} from 'lucide-react';
import { fileExtension, type FileItem } from '@/api';

export type FileKind =
  | 'image'
  | 'pdf'
  | 'document'
  | 'sheet'
  | 'slides'
  | 'text'
  | 'code'
  | 'archive'
  | 'video'
  | 'audio'
  | 'design'
  | 'other';

const KIND_BY_EXT: Record<string, FileKind> = {
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  svg: 'image',
  pdf: 'pdf',
  doc: 'document',
  docx: 'document',
  xls: 'sheet',
  xlsx: 'sheet',
  csv: 'sheet',
  ppt: 'slides',
  pptx: 'slides',
  txt: 'text',
  md: 'text',
  json: 'code',
  py: 'code',
  js: 'code',
  ts: 'code',
  html: 'code',
  css: 'code',
  java: 'code',
  c: 'code',
  cpp: 'code',
  ipynb: 'code',
  zip: 'archive',
  rar: 'archive',
  '7z': 'archive',
  mp4: 'video',
  mp3: 'audio',
  fig: 'design',
};

export const KIND_ICON: Record<FileKind, LucideIcon> = {
  image: FileImage,
  pdf: FileType,
  document: FileText,
  sheet: FileSpreadsheet,
  slides: Presentation,
  text: FileText,
  code: FileCode,
  archive: FileArchive,
  video: FileVideo,
  audio: FileAudio,
  design: PenTool,
  other: File,
};

/** Tile colours (design tokens only). */
export const KIND_TONE: Record<FileKind, string> = {
  image: 'bg-info-soft text-info-ink',
  pdf: 'bg-danger-soft text-danger-ink',
  document: 'bg-info-soft text-info-ink',
  sheet: 'bg-success-soft text-success-ink',
  slides: 'bg-warning-soft text-warning-ink',
  text: 'bg-neutral-soft text-neutral-ink',
  code: 'bg-neutral-soft text-neutral-ink',
  archive: 'bg-neutral-soft text-neutral-ink',
  video: 'bg-warning-soft text-warning-ink',
  audio: 'bg-warning-soft text-warning-ink',
  design: 'bg-accent-soft text-accent-ink',
  other: 'bg-neutral-soft text-neutral-ink',
};

export function fileKind(filename: string): FileKind {
  return KIND_BY_EXT[fileExtension(filename)] ?? 'other';
}

export type PreviewMode = 'image' | 'pdf' | 'text';

const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};
const TEXT_EXT = new Set([
  'txt',
  'md',
  'csv',
  'json',
  'py',
  'js',
  'ts',
  'html',
  'css',
  'java',
  'c',
  'cpp',
]);
/** Text previews are read into memory as a string — keep them small. */
const MAX_TEXT_PREVIEW = 1024 * 1024;

/** How a file can be shown in the lightbox, or `null` when it can only be downloaded. */
export function previewMode(file: Pick<FileItem, 'filename' | 'size'>): PreviewMode | null {
  const ext = fileExtension(file.filename);
  if (ext in IMAGE_MIME) return 'image';
  if (ext === 'pdf') return 'pdf';
  if (TEXT_EXT.has(ext) && file.size <= MAX_TEXT_PREVIEW) return 'text';
  return null;
}

/** MIME type to give the preview blob (the stored one may be generic). */
export function previewMime(filename: string): string | null {
  const ext = fileExtension(filename);
  if (ext === 'pdf') return 'application/pdf';
  return IMAGE_MIME[ext] ?? null;
}
