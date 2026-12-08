import { API_URL } from '@/lib/env';
import { useAuthStore } from '@/stores/auth';
import type { ApiErrorBody, AuthResponse, ErrorCode } from './types';

/* ------------------------------------------------------------------ */
/* ApiError                                                            */
/* ------------------------------------------------------------------ */

/**
 * Every failed request rejects with an `ApiError` — including network failures
 * (`status: 0, code: 'network_error'`) and non-JSON error bodies.
 * Translate it with `errorText(err)` from `@/api/errors`.
 */
export class ApiError extends Error {
  readonly status: number;
  /** Stable machine code from the contract; translated under `errors:codes.<code>`. */
  readonly code: ErrorCode | (string & {});
  /** Field → field code, for 422 validation errors. */
  readonly fields: Record<string, string>;

  constructor(status: number, code: string, message: string, fields: Record<string, string> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }

  get isValidation(): boolean {
    return this.status === 422 || Object.keys(this.fields).length > 0;
  }
  get isNotFound(): boolean {
    return this.status === 404;
  }
  get isForbidden(): boolean {
    return this.status === 403;
  }
  get isNetwork(): boolean {
    return this.status === 0;
  }
}

export function isApiError(err: unknown): err is ApiError {
  return err instanceof ApiError;
}

const STATUS_FALLBACK_CODES: Record<number, ErrorCode> = {
  401: 'not_authenticated',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  413: 'file_too_large',
  415: 'file_type_not_allowed',
  422: 'validation_error',
  429: 'rate_limited',
  503: 'internal_error',
};

/** Build an ApiError from any HTTP error payload (JSON contract shape or not). */
export function toApiError(status: number, payload: unknown): ApiError {
  const body = (payload as Partial<ApiErrorBody> | null)?.error;
  if (body && typeof body.code === 'string') {
    return new ApiError(status, body.code, body.message ?? body.code, body.fields ?? {});
  }
  const code = STATUS_FALLBACK_CODES[status] ?? (status >= 500 ? 'internal_error' : 'unknown');
  return new ApiError(status, code, `HTTP ${status}`);
}

async function parseError(res: Response): Promise<ApiError> {
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    /* not JSON */
  }
  return toApiError(res.status, payload);
}

/* ------------------------------------------------------------------ */
/* URL helpers                                                         */
/* ------------------------------------------------------------------ */

export type QueryValue = string | number | boolean | null | undefined | readonly string[];
export type Query = Record<string, QueryValue>;

/** Longest `q` the API accepts (contract: `Query(max_length=100)` on every search endpoint). */
export const MAX_SEARCH_QUERY_LENGTH = 100;

/** Absolute API URL. Skips empty values; arrays become comma-separated lists. */
export function apiUrl(path: string, query?: object): string {
  const url = API_URL + (path.startsWith('/') ? path : `/${path}`);
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query as Query)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length) params.set(key, value.join(','));
    } else if (key === 'q') {
      // Every search parameter of the API is capped; a longer one answers 422 instead of results.
      params.set(key, String(value).slice(0, MAX_SEARCH_QUERY_LENGTH));
    } else {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

/* ------------------------------------------------------------------ */
/* Session expiry + token refresh (single flight, cross-tab safe)      */
/* ------------------------------------------------------------------ */

type SessionExpiredListener = () => void;
const sessionExpiredListeners = new Set<SessionExpiredListener>();

/** Called when the refresh token is rejected and the user has been logged out locally. */
export function onSessionExpired(listener: SessionExpiredListener): () => void {
  sessionExpiredListeners.add(listener);
  return () => sessionExpiredListeners.delete(listener);
}

function expireSession() {
  if (!useAuthStore.getState().accessToken) return;
  useAuthStore.getState().clear();
  sessionExpiredListeners.forEach((l) => l());
}

let refreshInFlight: Promise<string> | null = null;

async function doRefresh(staleAccessToken: string | null): Promise<string> {
  // Another tab may already have rotated the token: the refresh token is single-use
  // and re-presenting a rotated one revokes the whole session, so re-read storage first.
  useAuthStore.getState().syncFromStorage();
  const { accessToken, refreshToken } = useAuthStore.getState();
  if (!refreshToken) {
    expireSession();
    throw new ApiError(401, 'not_authenticated', 'Not authenticated');
  }
  if (accessToken && staleAccessToken && accessToken !== staleAccessToken) return accessToken;

  let res: Response;
  try {
    res = await fetch(apiUrl('/auth/refresh'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
  } catch {
    // Offline: keep the session, the caller surfaces a network error.
    throw new ApiError(0, 'network_error', 'Network error');
  }
  if (!res.ok) {
    const err = await parseError(res);
    if (res.status === 401 || res.status === 403 || res.status === 422) expireSession();
    throw err;
  }
  const auth = (await res.json()) as AuthResponse;
  useAuthStore.getState().setSession(auth);
  return auth.access_token;
}

/**
 * Exchange the refresh token for a new pair. Concurrent callers share one request;
 * with the Web Locks API the exchange is also serialised across browser tabs.
 * Resolves with the new access token; rejects (and logs out) when the refresh token is invalid.
 */
export function refreshSession(staleAccessToken?: string | null): Promise<string> {
  if (!refreshInFlight) {
    const stale = staleAccessToken ?? useAuthStore.getState().accessToken;
    const run = () => doRefresh(stale);
    const locked: Promise<string> =
      typeof navigator !== 'undefined' && navigator.locks
        ? (navigator.locks.request('dt.auth.refresh', run) as Promise<string>)
        : run();
    refreshInFlight = locked.finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

const REFRESHABLE_CODES = new Set(['token_expired', 'not_authenticated']);

/** How long to wait for the server to start answering. AI endpoints think for a while. */
const RESPONSE_TIMEOUT_MS = 15_000;
const AI_RESPONSE_TIMEOUT_MS = 120_000;

/* ------------------------------------------------------------------ */
/* request()                                                           */
/* ------------------------------------------------------------------ */

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /** Query string parameters (undefined / null / '' are skipped). */
  query?: object;
  /** JSON body, or a `FormData` for multipart uploads. */
  body?: unknown;
  /** Send the bearer token and refresh on 401. Default `true`. */
  auth?: boolean;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

/**
 * Low-level fetch: adds base URL + bearer token, refreshes once on an expired token
 * and retries, and throws `ApiError` for every failure. Returns the raw `Response`.
 */
export async function rawRequest(path: string, options: RequestOptions = {}): Promise<Response> {
  const { method = 'GET', query, body, auth = true, signal, headers = {} } = options;
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;

  // A server that accepts the connection but never answers (restart, dead Wi-Fi) must end in
  // an error with Retry, not in a skeleton that shimmers forever. The limit covers the wait
  // for the response headers only, so slow downloads are not cut off.
  let timedOut = false;
  const send = async (token: string | null) => {
    const h: Record<string, string> = { Accept: 'application/json', ...headers };
    if (body !== undefined && !isForm) h['Content-Type'] = 'application/json';
    if (auth && token) h.Authorization = `Bearer ${token}`;
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted) abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(
      () => {
        timedOut = true;
        abort();
      },
      path.includes('/ai/') ? AI_RESPONSE_TIMEOUT_MS : RESPONSE_TIMEOUT_MS,
    );
    try {
      return await fetch(apiUrl(path, query), {
        method,
        headers: h,
        body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  const attempt = async (token: string | null): Promise<Response> => {
    try {
      return await send(token);
    } catch (e) {
      if ((e as Error)?.name === 'AbortError' && !timedOut)
        throw new ApiError(0, 'aborted', 'Request aborted');
      throw new ApiError(0, 'network_error', 'Network error');
    }
  };

  const token = auth ? useAuthStore.getState().accessToken : null;
  let res = await attempt(token);

  if (res.status === 401 && auth && useAuthStore.getState().refreshToken) {
    const err = await parseError(res);
    if (!REFRESHABLE_CODES.has(err.code)) throw err;
    const fresh = await refreshSession(token);
    res = await attempt(fresh);
    if (res.status === 401) {
      // Fresh token rejected as well: the session is gone (revoked / user disabled).
      const again = await parseError(res);
      expireSession();
      throw again;
    }
  }

  if (!res.ok) throw await parseError(res);
  return res;
}

/** JSON request. Resolves with the parsed body, or `undefined` for 204 responses. */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const res = await rawRequest(path, options);
  if (res.status === 204 || res.headers.get('content-length') === '0') return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Shorthand verbs: `api.get<Project[]>('/projects', { query: { status: 'active' } })`. */
export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    request<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    request<T>(path, { ...options, method: 'POST', body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    request<T>(path, { ...options, method: 'PATCH', body }),
  delete: <T = void>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    request<T>(path, { ...options, method: 'DELETE' }),
};

/* ------------------------------------------------------------------ */
/* Upload with progress (XHR) and blob download                        */
/* ------------------------------------------------------------------ */

export interface UploadOptions {
  /** 0..1 */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
  /** Form field name, `file` by default. */
  field?: string;
}

function xhrUpload<T>(path: string, form: FormData, token: string | null, opts: UploadOptions) {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', apiUrl(path));
    xhr.responseType = 'text';
    xhr.setRequestHeader('Accept', 'application/json');
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) opts.onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      let payload: unknown = null;
      try {
        payload = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        /* not JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(payload as T);
      else reject(toApiError(xhr.status, payload));
    };
    xhr.onerror = () => reject(new ApiError(0, 'network_error', 'Network error'));
    xhr.onabort = () => reject(new ApiError(0, 'aborted', 'Upload aborted'));
    opts.signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}

/** Multipart upload with progress reporting; refreshes the token once if needed. */
export async function upload<T>(path: string, file: File, opts: UploadOptions = {}): Promise<T> {
  const makeForm = () => {
    const form = new FormData();
    form.append(opts.field ?? 'file', file, file.name);
    return form;
  };
  const token = useAuthStore.getState().accessToken;
  try {
    return await xhrUpload<T>(path, makeForm(), token, opts);
  } catch (e) {
    if (isApiError(e) && e.status === 401 && REFRESHABLE_CODES.has(e.code)) {
      const fresh = await refreshSession(token);
      return xhrUpload<T>(path, makeForm(), fresh, opts);
    }
    throw e;
  }
}

function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i.exec(header);
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''));
    } catch {
      /* fall through */
    }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header);
  return plain?.[1]?.trim() ?? null;
}

/** Authenticated download → Blob (+ filename from Content-Disposition when exposed by CORS). */
export async function downloadBlob(
  path: string,
  options: Pick<RequestOptions, 'query' | 'signal'> = {},
): Promise<{ blob: Blob; filename: string | null }> {
  const res = await rawRequest(path, { ...options, headers: { Accept: '*/*' } });
  const blob = await res.blob();
  return { blob, filename: filenameFromDisposition(res.headers.get('Content-Disposition')) };
}

/** Trigger the browser's "save file" for a Blob. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
