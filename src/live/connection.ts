import { ApiError } from '../api/errors';
import { createSseParser } from './sse';
import { NO_RETRY_REASONS, readEvent, type LiveEvent } from './protocol';

export type ConnectionState =
  | { kind: 'connecting' }
  | { kind: 'live' }
  | { kind: 'reconnecting'; attempt: number; inSeconds: number }
  /** Stopped for good: the person must act (sign in again, ask for access) or the server is full. */
  | { kind: 'ended'; reason: string };

export interface ConnectionOptions {
  open(signal: AbortSignal): Promise<Response>;
  onEvent(event: LiveEvent): void;
  onState(state: ConnectionState): void;
  /** The stream was live, went away and came back (or a new one opened after a gap): data may be missing. */
  onGap(planned: boolean): void;
  random?: () => number;
}

export const BACKOFF_SECONDS = [1, 2, 4, 8, 16, 30] as const;
export const IDLE_MS = 45_000;
export const HEALTHY_MS = 30_000;
export const MAX_BAD_IN_A_ROW = 20;

export interface Connection {
  close(): void;
}

/**
 * One live connection at a time. Every connect() aborts the previous one; closing aborts the reader, stops all
 * timers and is never reported as an error. After a close nothing is delivered, not even a late chunk.
 */
export function connectLive(options: ConnectionOptions): Connection {
  const random = options.random ?? Math.random;
  let generation = 0;
  let closed = false;
  let controller: AbortController | null = null;
  let timers: Array<ReturnType<typeof setTimeout>> = [];
  let attempt = 0;
  let everLive = false;
  let lastBye: string | null = null;

  const clearTimers = () => {
    timers.forEach(clearTimeout);
    timers = [];
  };

  const stop = () => {
    generation++;
    clearTimers();
    controller?.abort();
    controller = null;
  };

  const retryLater = (g: number, seconds: number) => {
    if (closed || g !== generation) return;
    attempt++;
    options.onState({ kind: 'reconnecting', attempt, inSeconds: Math.round(seconds) });
    timers.push(setTimeout(() => connect(), seconds * 1000));
  };

  const backoff = () => {
    const base = BACKOFF_SECONDS[Math.min(attempt, BACKOFF_SECONDS.length - 1)] ?? 30;
    return base * (1 + random() * 0.2);
  };

  const end = (g: number, reason: string) => {
    if (closed || g !== generation) return;
    stop();
    options.onState({ kind: 'ended', reason });
  };

  function connect() {
    if (closed) return;
    stop(); // only one connection at a time
    const g = generation;
    const own = new AbortController();
    controller = own;
    options.onState(attempt === 0 ? { kind: 'connecting' } : { kind: 'reconnecting', attempt, inSeconds: 0 });
    void run(g, own);
  }

  async function run(g: number, own: AbortController) {
    const current = () => !closed && g === generation;
    const alive = () => current() && !own.signal.aborted;
    let bad = 0;
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    let byeReason: string | null = null;
    let retryAfterAbort = false; // set when WE abort because the stream looks broken
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    let healthyTimer: ReturnType<typeof setTimeout> | undefined;
    const breakStream = () => {
      retryAfterAbort = true;
      own.abort();
    };
    const armIdle = () => {
      if (idleTimer !== undefined) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => alive() && breakStream(), IDLE_MS); // two pings missed
    };
    try {
      const response = await options.open(own.signal);
      if (!alive()) {
        response.body?.cancel().catch(() => undefined);
        return;
      }
      const wasLive = everLive;
      everLive = true;
      options.onState({ kind: 'live' });
      if (wasLive) options.onGap(lastBye === 'time_limit');
      lastBye = null;
      healthyTimer = setTimeout(() => {
        if (alive()) attempt = 0; // a healthy half minute earns a fresh start
      }, HEALTHY_MS);
      armIdle();
      const parser = createSseParser({
        onActivity: () => alive() && armIdle(),
        onMessage: (m) => {
          if (!alive()) return;
          const event = readEvent(m.event, m.data);
          if (!event) {
            if (++bad >= MAX_BAD_IN_A_ROW) breakStream();
            return;
          }
          bad = 0;
          if (event.type === 'bye') {
            byeReason = event.reason;
            lastBye = event.reason;
          }
          options.onEvent(event);
        },
        onFatal: breakStream,
      });
      reader = response.body!.getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (!alive()) break;
        if (done) break;
        if (value) parser.push(value);
        if (!alive() || byeReason !== null) break;
      }
      parser.end();
      if (!alive()) {
        if (current() && retryAfterAbort) retryLater(g, backoff());
        return;
      }
      if (byeReason !== null && NO_RETRY_REASONS.has(byeReason)) {
        end(g, byeReason);
        return;
      }
      retryLater(g, backoff());
    } catch (e) {
      if (!current()) return; // closed or replaced: silent
      if (own.signal.aborted) {
        if (retryAfterAbort) retryLater(g, backoff());
        return;
      }
      if (e instanceof ApiError) {
        if (e.kind === 'unauthorized') return end(g, 'token_expired');
        if (e.kind === 'forbidden' || e.kind === 'not-found') return end(g, 'access_removed');
        if (e.kind === 'rate-limited') return retryLater(g, Math.max(1, e.retryAfterSeconds ?? backoff()));
      }
      retryLater(g, backoff());
    } finally {
      if (idleTimer !== undefined) clearTimeout(idleTimer);
      if (healthyTimer !== undefined) clearTimeout(healthyTimer);
      reader?.cancel().catch(() => undefined);
    }
  }

  connect();
  return {
    close() {
      closed = true;
      stop();
    },
  };
}
