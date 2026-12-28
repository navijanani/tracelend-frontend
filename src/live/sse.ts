/**
 * A small parser for text/event-stream bodies read with fetch. It follows the standard's rules for line endings,
 * fields, comments and event dispatch, and adds hard limits so a hostile or broken server cannot grow memory.
 *
 *  - bytes are decoded with ONE streaming TextDecoder, so a character split between two chunks is kept whole;
 *  - a line may end with LF, CRLF or a lone CR (a CR at the end of a chunk waits for the next chunk);
 *  - an event is delivered only when its blank line arrives; an unfinished event at the end is dropped;
 *  - comment lines (": ...") are reported separately and never become events;
 *  - nothing here throws into the caller: limits end the parse through onFatal.
 */
export interface SseMessage {
  event: string;
  data: string;
  id?: string;
}

export type SseFatal = 'line-too-long' | 'event-too-big' | 'buffer-too-big';

export interface SseHandlers {
  onMessage(message: SseMessage): void;
  /** A comment line (such as our ping) arrived. */
  onComment?(): void;
  /** Any bytes arrived (for idle timers). */
  onActivity?(): void;
  /** The stream broke a limit and the parser stopped. */
  onFatal?(reason: SseFatal): void;
  /** A "retry:" value, in milliseconds. */
  onRetry?(ms: number): void;
}

export const SSE_LIMITS = { line: 16 * 1024, event: 64 * 1024, buffer: 1024 * 1024 } as const;

export interface SseParser {
  push(chunk: Uint8Array): void;
  /** The stream ended: anything unfinished is discarded, never half-delivered. */
  end(): void;
}

export function createSseParser(handlers: SseHandlers): SseParser {
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let buffer = '';
  let dead = false;
  let eventName = '';
  let dataLines: string[] = [];
  let dataSize = 0;
  let lastId: string | undefined;

  const fatal = (reason: SseFatal) => {
    if (dead) return;
    dead = true;
    buffer = '';
    dataLines = [];
    handlers.onFatal?.(reason);
  };

  const dispatch = () => {
    if (dataLines.length > 0) {
      const message: SseMessage = { event: eventName || 'message', data: dataLines.join('\n') };
      if (lastId !== undefined) message.id = lastId;
      handlers.onMessage(message);
    }
    eventName = '';
    dataLines = [];
    dataSize = 0;
  };

  const handleLine = (line: string) => {
    if (line === '') {
      dispatch();
      return;
    }
    if (line.startsWith(':')) {
      handlers.onComment?.();
      return;
    }
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    switch (field) {
      case 'event':
        eventName = value;
        break;
      case 'data':
        dataSize += value.length + 1;
        if (dataSize > SSE_LIMITS.event) {
          fatal('event-too-big');
          return;
        }
        dataLines.push(value);
        break;
      case 'id':
        if (!value.includes('\u0000')) lastId = value;
        break;
      case 'retry':
        if (/^\d{1,9}$/.test(value)) handlers.onRetry?.(Number(value));
        break;
      default:
        break; // unknown fields are ignored
    }
  };

  const drain = (final: boolean) => {
    let start = 0;
    for (;;) {
      if (dead) return;
      let i = start;
      while (i < buffer.length && buffer.charCodeAt(i) !== 10 && buffer.charCodeAt(i) !== 13) i++;
      if (i >= buffer.length) break; // no complete line yet
      if (buffer.charCodeAt(i) === 13) {
        if (i === buffer.length - 1 && !final) break; // a CR at the very end: an LF may follow in the next chunk
      }
      if (i - start > SSE_LIMITS.line) {
        fatal('line-too-long');
        return;
      }
      const line = buffer.slice(start, i);
      start = i + 1;
      if (buffer.charCodeAt(i) === 13 && buffer.charCodeAt(start) === 10) start++; // CRLF
      handleLine(line);
    }
    buffer = buffer.slice(start);
    if (buffer.length > SSE_LIMITS.line) {
      fatal('line-too-long');
    } else if (buffer.length + dataSize > SSE_LIMITS.buffer) {
      fatal('buffer-too-big');
    }
  };

  return {
    push(chunk) {
      if (dead) return;
      handlers.onActivity?.();
      buffer += decoder.decode(chunk, { stream: true });
      drain(false);
    },
    end() {
      if (dead) return;
      buffer += decoder.decode();
      drain(true);
      // a dangling line without its terminator, and any event without its blank line, are dropped
      buffer = '';
      eventName = '';
      dataLines = [];
      dataSize = 0;
      dead = true;
    },
  };
}
