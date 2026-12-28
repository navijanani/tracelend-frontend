import type { ZodType } from 'zod';
import { ApiError, kindForStatus, parseRetryAfter } from './errors';

export interface ApiClientOptions {
  baseUrl: string;
  /** The current access token, or null when signed out. */
  getToken: () => Promise<string | null>;
  /** Gets a fresh access token (called once after a 401). Returns null when the session is gone. */
  refreshToken: () => Promise<string | null>;
  /** Called when the session cannot be recovered. */
  onSignedOut: () => void;
  fetchImpl?: typeof fetch;
}

export interface RequestOptions<T> {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  query?: URLSearchParams;
  body?: unknown;
  schema?: ZodType<T>;
  signal?: AbortSignal;
}

export interface ApiClient {
  request<T = void>(path: string, options?: RequestOptions<T>): Promise<T>;
  /** Opens a streaming response (the live stream). The sign-in token travels in the header, never in the address. */
  open(path: string, options?: { signal?: AbortSignal }): Promise<Response>;
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const doFetch = options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const base = options.baseUrl.replace(/\/+$/, '');

  async function send(path: string, o: RequestOptions<unknown>, token: string | null): Promise<Response> {
    const url = `${base}${path}${o.query && [...o.query.keys()].length > 0 ? `?${o.query.toString()}` : ''}`;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (o.body !== undefined) headers['Content-Type'] = 'application/json';
    try {
      return await doFetch(url, {
        method: o.method ?? 'GET',
        headers,
        body: o.body === undefined ? undefined : JSON.stringify(o.body),
        signal: o.signal,
      });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') throw e;
      throw new ApiError('network', 0, 'could not reach the server');
    }
  }

  async function request<T>(path: string, o: RequestOptions<T> = {}): Promise<T> {
    let response = await send(path, o, await options.getToken());
    if (response.status === 401) {
      const fresh = await options.refreshToken();
      if (fresh) {
        response = await send(path, o, fresh);
      }
      if (response.status === 401 || !fresh) {
        options.onSignedOut();
        throw new ApiError('unauthorized', 401, 'please sign in again');
      }
    }
    if (!response.ok) {
      let message = 'request failed';
      try {
        const text = await response.text();
        const parsed: unknown = JSON.parse(text);
        if (parsed && typeof parsed === 'object' && 'message' in parsed && typeof parsed.message === 'string') {
          message = parsed.message.slice(0, 300);
        }
      } catch {
        // keep the generic message
      }
      throw new ApiError(
        kindForStatus(response.status),
        response.status,
        message,
        parseRetryAfter(response.headers.get('Retry-After')),
      );
    }
    if (response.status === 204 || !o.schema) {
      return undefined as T;
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      throw new ApiError('unexpected', response.status, 'the server sent something we could not read');
    }
    const parsed = o.schema.safeParse(json);
    if (!parsed.success) {
      throw new ApiError('unexpected', response.status, 'the server sent a response in a shape we did not expect');
    }
    return parsed.data;
  }

  async function open(path: string, o: { signal?: AbortSignal } = {}): Promise<Response> {
    const stream = async (token: string | null) => {
      const url = `${base}${path}`;
      const headers: Record<string, string> = { Accept: 'text/event-stream' };
      if (token) headers.Authorization = `Bearer ${token}`;
      try {
        return await doFetch(url, { method: 'GET', headers, signal: o.signal });
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') throw e;
        throw new ApiError('network', 0, 'could not reach the server');
      }
    };
    let response = await stream(await options.getToken());
    if (response.status === 401) {
      const fresh = await options.refreshToken();
      if (fresh) response = await stream(fresh);
      if (response.status === 401 || !fresh) {
        options.onSignedOut();
        throw new ApiError('unauthorized', 401, 'please sign in again');
      }
    }
    if (!response.ok) {
      let message = 'request failed';
      try {
        const parsed: unknown = JSON.parse(await response.text());
        if (parsed && typeof parsed === 'object' && 'message' in parsed && typeof parsed.message === 'string') {
          message = parsed.message.slice(0, 300);
        }
      } catch {
        // keep the generic message
      }
      throw new ApiError(kindForStatus(response.status), response.status, message, parseRetryAfter(response.headers.get('Retry-After')));
    }
    if (!response.body) {
      throw new ApiError('unexpected', response.status, 'this browser cannot read a live stream');
    }
    return response;
  }

  return { request, open };
}
