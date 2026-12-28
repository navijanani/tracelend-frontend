import { vi } from 'vitest';
import { ApiError } from '../src/api/errors';
import { BACKOFF_SECONDS, connectLive, HEALTHY_MS, IDLE_MS, MAX_BAD_IN_A_ROW, type ConnectionState } from '../src/live/connection';
import type { LiveEvent } from '../src/live/protocol';

const enc = new TextEncoder();
const HELLO = 'event: hello\ndata: {"serverTime":"2026-01-01T00:00:00Z","heartbeatSeconds":20}\n\n';
const bye = (reason: string) => `event: bye\ndata: {"reason":"${reason}"}\n\n`;

/** A response whose body the test feeds by hand. */
function stream() {
  let ctl!: ReadableStreamDefaultController<Uint8Array>;
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start: (c) => void (ctl = c),
    cancel: () => void (cancelled = true),
  });
  return {
    response: new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
    send: (s: string) => ctl.enqueue(enc.encode(s)),
    finish: () => ctl.close(),
    cancelled: () => cancelled,
    bind: (signal: AbortSignal) =>
      signal.addEventListener('abort', () => { try { ctl.error(new DOMException('aborted', 'AbortError')); } catch { /* closed */ } }),
  };
}

function setup(opens: Array<(signal: AbortSignal) => Promise<Response>>) {
  const states: ConnectionState[] = [];
  const events: LiveEvent[] = [];
  const gaps: boolean[] = [];
  const signals: AbortSignal[] = [];
  let n = 0;
  const conn = connectLive({
    open: (signal) => {
      signals.push(signal);
      const next = opens[Math.min(n++, opens.length - 1)]!;
      return next(signal);
    },
    onEvent: (e) => events.push(e),
    onState: (s) => states.push(s),
    onGap: (p) => gaps.push(p),
    random: () => 0,
  });
  return { conn, states, events, gaps, signals, opened: () => n, last: () => states[states.length - 1] };
}

const flush = async () => {
  for (let i = 0; i < 10; i++) await vi.advanceTimersByTimeAsync(0);
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('live connection', () => {
  it('goes live and delivers events', async () => {
    const s = stream();
    const t = setup([async () => s.response]);
    await flush();
    s.send(HELLO);
    await flush();
    expect(t.last()).toEqual({ kind: 'live' });
    expect(t.events).toEqual([{ type: 'hello' }]);
    t.conn.close();
  });

  it('backs off 1, 2, 4, 8, 16, 30 and stays at 30', async () => {
    const t = setup([async () => { throw new ApiError('network', 0, 'down'); }]);
    const waits: number[] = [];
    for (let i = 0; i < 8; i++) {
      await flush();
      const s = t.last();
      if (s?.kind === 'reconnecting' && s.inSeconds > 0) {
        waits.push(s.inSeconds);
        await vi.advanceTimersByTimeAsync(s.inSeconds * 1000);
      }
    }
    expect(waits.slice(0, 7)).toEqual([...BACKOFF_SECONDS, 30]);
    t.conn.close();
  });

  it('resets the backoff after a healthy half minute', async () => {
    const first = stream();
    const t = setup([async () => first.response, async () => { throw new ApiError('network', 0, 'down'); }]);
    await flush();
    first.send(HELLO);
    await flush();
    await vi.advanceTimersByTimeAsync(HEALTHY_MS + 10);
    first.finish();
    await flush();
    const s = t.last();
    expect(s).toMatchObject({ kind: 'reconnecting', inSeconds: 1 });
    t.conn.close();
  });

  it.each(['access_removed', 'key_revoked', 'token_expired'])('does not retry after bye %s', async (reason) => {
    const s = stream();
    const t = setup([async () => s.response]);
    await flush();
    s.send(HELLO + bye(reason));
    await flush();
    expect(t.last()).toEqual({ kind: 'ended', reason });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(t.opened()).toBe(1);
    t.conn.close();
  });

  it.each([
    ['unauthorized', 'token_expired'],
    ['forbidden', 'access_removed'],
    ['not-found', 'access_removed'],
  ] as const)('does not retry after HTTP %s', async (kind, reason) => {
    const t = setup([async () => { throw new ApiError(kind, 0, 'no'); }]);
    await flush();
    expect(t.last()).toEqual({ kind: 'ended', reason });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(t.opened()).toBe(1);
    t.conn.close();
  });

  it('waits for Retry-After on 429', async () => {
    const t = setup([async () => { throw new ApiError('rate-limited', 429, 'full', 12); }, async () => stream().response]);
    await flush();
    expect(t.last()).toMatchObject({ kind: 'reconnecting', inSeconds: 12 });
    await vi.advanceTimersByTimeAsync(11_000);
    expect(t.opened()).toBe(1);
    await vi.advanceTimersByTimeAsync(1_100);
    expect(t.opened()).toBe(2);
    t.conn.close();
  });

  it('reconnects after 45 seconds of silence, and a ping keeps it alive', async () => {
    const s = stream();
    const t = setup([async (sig) => { s.bind(sig); return s.response; }, async () => stream().response]);
    await flush();
    s.send(HELLO);
    await flush();
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1000);
    s.send(':ping\n');
    await flush();
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1000);
    expect(t.opened()).toBe(1);
    await vi.advanceTimersByTimeAsync(2000);
    await flush();
    await vi.advanceTimersByTimeAsync(2000);
    await flush();
    expect(t.opened()).toBe(2);
    expect(t.gaps).toEqual([false]);
    t.conn.close();
  });

  it('close() aborts, delivers nothing more and is not an error', async () => {
    const s = stream();
    const t = setup([async () => s.response]);
    await flush();
    s.send('event: hello\ndata: {"serverTime":"x","heartbeatSeconds":20}\n\nevent: act');
    await flush();
    const before = t.events.length;
    const states = t.states.length;
    t.conn.close();
    expect(t.signals[0]!.aborted).toBe(true);
    try { s.send('ivity\ndata: {}\n\n'); } catch { /* stream already cancelled */ }
    await vi.advanceTimersByTimeAsync(200_000);
    expect(t.events.length).toBe(before);
    expect(t.states.length).toBe(states);
    expect(t.opened()).toBe(1);
  });

  it('skips malformed and unknown events and keeps going', async () => {
    const s = stream();
    const t = setup([async () => s.response]);
    await flush();
    s.send('event: activity\ndata: not json\n\nevent: weird\ndata: {}\n\n' + HELLO);
    await flush();
    expect(t.events).toEqual([{ type: 'hello' }]);
    expect(t.last()).toEqual({ kind: 'live' });
    t.conn.close();
  });

  it(`reconnects after ${MAX_BAD_IN_A_ROW} bad events in a row`, async () => {
    const s = stream();
    const t = setup([async () => s.response, async () => stream().response]);
    await flush();
    s.send('event: activity\ndata: nope\n\n'.repeat(MAX_BAD_IN_A_ROW));
    await flush();
    await vi.advanceTimersByTimeAsync(1_500);
    await flush();
    expect(t.opened()).toBe(2);
    t.conn.close();
  });

  it('a good event resets the bad count', async () => {
    const s = stream();
    const t = setup([async () => s.response]);
    await flush();
    s.send('event: activity\ndata: nope\n\n'.repeat(MAX_BAD_IN_A_ROW - 1) + HELLO + 'event: activity\ndata: nope\n\n'.repeat(MAX_BAD_IN_A_ROW - 1));
    await flush();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.opened()).toBe(1);
    t.conn.close();
  });

  it('tells a planned time_limit gap from an unplanned one', async () => {
    const a = stream();
    const b = stream();
    const c = stream();
    const t = setup([async () => a.response, async () => b.response, async () => c.response]);
    await flush();
    a.send(HELLO + bye('time_limit'));
    await flush();
    await vi.advanceTimersByTimeAsync(1_500);
    await flush();
    b.send(HELLO);
    await flush();
    expect(t.gaps).toEqual([true]);
    b.finish();
    await flush();
    await vi.advanceTimersByTimeAsync(2_500);
    await flush();
    c.send(HELLO);
    await flush();
    expect(t.gaps).toEqual([true, false]);
    t.conn.close();
  });

  it('keeps one connection at a time', async () => {
    const a = stream();
    const t = setup([async () => a.response, async () => stream().response]);
    await flush();
    a.send(HELLO);
    await flush();
    a.finish();
    await flush();
    await vi.advanceTimersByTimeAsync(1_500);
    await flush();
    expect(t.signals[0]!.aborted).toBe(true);
    expect(t.opened()).toBe(2);
    t.conn.close();
  });
});
