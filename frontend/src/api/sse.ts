import { ApiError, rawRequest, type RequestOptions } from './client';

export interface SseEvent {
  event: string;
  data: string;
}

/**
 * POST (or GET) a request and iterate over its `text/event-stream` response.
 * Uses fetch + ReadableStream, so bearer auth and token refresh work like any other call.
 *
 *   for await (const ev of sseStream('/projects/1/ai/chat', { method: 'POST', body })) { … }
 */
export async function* sseStream(
  path: string,
  options: RequestOptions = {},
): AsyncGenerator<SseEvent, void, void> {
  const res = await rawRequest(path, {
    ...options,
    headers: { ...options.headers, Accept: 'text/event-stream' },
  });
  if (!res.body) throw new ApiError(0, 'network_error', 'Streaming is not supported');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const parseBlock = (block: string): SseEvent | null => {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (!line || line.startsWith(':')) continue;
      const idx = line.indexOf(':');
      const field = idx === -1 ? line : line.slice(0, idx);
      const value = idx === -1 ? '' : line.slice(idx + 1).replace(/^ /, '');
      if (field === 'event') event = value;
      else if (field === 'data') data.push(value);
    }
    return data.length ? { event, data: data.join('\n') } : null;
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n?/g, '\n');
      let sep: number;
      while ((sep = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        const ev = parseBlock(block);
        if (ev) yield ev;
      }
    }
    const tail = parseBlock(buffer.trim());
    if (tail) yield tail;
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw new ApiError(0, 'aborted', 'Request aborted');
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, 'network_error', 'Stream interrupted');
  } finally {
    reader.releaseLock();
  }
}
