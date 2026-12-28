import { createSseParser, SSE_LIMITS, type SseFatal, type SseMessage } from '../src/live/sse';

const enc = new TextEncoder();

function run(chunks: Array<string | Uint8Array>, finish = true) {
  const messages: SseMessage[] = [];
  const state = { comments: 0, activity: 0, fatal: [] as SseFatal[], retry: [] as number[] };
  const parser = createSseParser({
    onMessage: (m) => messages.push(m),
    onComment: () => state.comments++,
    onActivity: () => state.activity++,
    onFatal: (r) => state.fatal.push(r),
    onRetry: (ms) => state.retry.push(ms),
  });
  for (const c of chunks) parser.push(typeof c === 'string' ? enc.encode(c) : c);
  if (finish) parser.end();
  return { messages, ...state, parser };
}

const SAMPLE =
  ': hello\n\n' +
  'event: activity\ndata: {"name":"தமிழ் 😀 ü"}\n\n' +
  'event: hello\r\ndata: one\r\ndata: two\r\n\r\n' +
  'event: bye\rdata: crOnly\r\r' +
  'data: no event name\n\n';

describe('SSE parser', () => {
  const whole = run([SAMPLE]).messages;

  it('reads every kind of line ending and joins several data lines', () => {
    expect(whole).toEqual([
      { event: 'activity', data: '{"name":"தமிழ் 😀 ü"}' },
      { event: 'hello', data: 'one\ntwo' },
      { event: 'bye', data: 'crOnly' },
      { event: 'message', data: 'no event name' },
    ]);
  });

  it('gives the same result when the stream is cut at every single byte position', () => {
    const bytes = enc.encode(SAMPLE);
    for (let i = 0; i <= bytes.length; i++) {
      expect(run([bytes.slice(0, i), bytes.slice(i)]).messages).toEqual(whole);
    }
  });

  it('gives the same result when every byte arrives alone', () => {
    const bytes = enc.encode(SAMPLE);
    expect(run(Array.from(bytes, (b) => Uint8Array.of(b))).messages).toEqual(whole);
  });

  it('keeps multi-byte characters whole when they are split between chunks', () => {
    const bytes = enc.encode('data: தமிழ் 😀 é\n\n');
    for (let i = 1; i < bytes.length - 2; i++) {
      const r = run([bytes.slice(0, i), bytes.slice(i)]);
      expect(r.messages).toEqual([{ event: 'message', data: 'தமிழ் 😀 é' }]);
    }
  });

  it('replaces invalid bytes instead of throwing', () => {
    const r = run([Uint8Array.of(...enc.encode('data: a'), 0xff, 0xfe, ...enc.encode('b\n\n'))]);
    expect(r.messages).toHaveLength(1);
    expect(r.messages[0]!.data).toContain('�');
  });

  it('ignores a byte-order mark at the start', () => {
    expect(run([Uint8Array.of(0xef, 0xbb, 0xbf), enc.encode('data: x\n\n')]).messages).toEqual([{ event: 'message', data: 'x' }]);
  });

  it('waits when a CR ends a chunk, because an LF may follow', () => {
    const r = run(['data: a\r', '\n\r', '\ndata: b\n\n']);
    expect(r.messages).toEqual([{ event: 'message', data: 'a' }, { event: 'message', data: 'b' }]);
  });

  it('delivers every complete event in one chunk, in order, and holds a trailing partial one', () => {
    const r = run(['data: 1\n\ndata: 2\n\ndata: 3\n\ndata: part'], false);
    expect(r.messages.map((m) => m.data)).toEqual(['1', '2', '3']);
    r.parser.push(enc.encode('ial\n\n'));
    expect(r.messages.map((m) => m.data)).toEqual(['1', '2', '3', 'partial']);
  });

  it('never half-delivers an event that is unfinished when the stream ends', () => {
    expect(run(['data: done\n\ndata: unfinished\n']).messages.map((m) => m.data)).toEqual(['done']);
    expect(run(['event: x\ndata: no blank line yet']).messages).toEqual([]);
  });

  it('reports comments but never turns them into events', () => {
    const r = run([': ping\n\n:ping\n:another\n\ndata: x\n\n']);
    expect(r.comments).toBe(3);
    expect(r.messages).toEqual([{ event: 'message', data: 'x' }]);
  });

  it('follows the standard for fields: one optional space, unknown fields ignored, id and retry read', () => {
    const r = run(['event:e\ndata:  two spaces\nunknown: x\nid: 7\nretry: 1500\nretry: soon\n\n']);
    expect(r.messages).toEqual([{ event: 'e', data: ' two spaces', id: '7' }]);
    expect(r.retry).toEqual([1500]);
  });

  it('does not dispatch an event with no data lines', () => {
    expect(run(['event: lonely\n\n\n\ndata: x\n\n']).messages).toEqual([{ event: 'message', data: 'x' }]);
  });

  it('stops with a reason when a line is too long', () => {
    const r = run(['data: ' + 'x'.repeat(SSE_LIMITS.line + 10) + '\n\ndata: after\n\n']);
    expect(r.fatal).toEqual(['line-too-long']);
    expect(r.messages).toEqual([]);
  });

  it('stops when a line never ends', () => {
    const r = run(['data: ' + 'x'.repeat(SSE_LIMITS.line + 10)]);
    expect(r.fatal).toEqual(['line-too-long']);
  });

  it('stops when one event grows past its limit, even in small lines', () => {
    const line = 'data: ' + 'y'.repeat(8000) + '\n';
    const r = run([line.repeat(10)]);
    expect(r.fatal).toEqual(['event-too-big']);
    expect(r.messages).toEqual([]);
  });

  it('delivers nothing after it has stopped', () => {
    const r = run(['data: ' + 'x'.repeat(SSE_LIMITS.line + 10) + '\n\n'], false);
    r.parser.push(enc.encode('data: late\n\n'));
    r.parser.end();
    expect(r.messages).toEqual([]);
    expect(r.fatal).toHaveLength(1);
  });

  it('reports activity for every chunk (for idle timers) and nothing after end', () => {
    const r = run(['a', 'b', ': c\n']);
    expect(r.activity).toBe(3);
    r.parser.push(enc.encode('more'));
    expect(r.activity).toBe(3);
  });
});
