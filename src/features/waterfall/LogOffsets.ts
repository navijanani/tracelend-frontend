import type { LogEntry, Span } from '../../api/schemas';
import { formatDuration } from '../../lib/format';
import { isErrorLevel } from '../logs/LogParts';
import { isoToNs } from './layout';

export interface SpanLogInfo {
  count: number;
  errors: number;
}

/** Groups a trace's logs by span, and separates the ones whose span is not in the trace. */
export function groupLogs(logs: readonly LogEntry[], spans: readonly Span[]) {
  const known = new Set(spans.map((s) => s.spanId));
  const bySpan = new Map<string, LogEntry[]>();
  const unmatched: LogEntry[] = [];
  for (const l of logs) {
    if (l.spanId && known.has(l.spanId)) {
      const list = bySpan.get(l.spanId);
      if (list) list.push(l);
      else bySpan.set(l.spanId, [l]);
    } else {
      unmatched.push(l);
    }
  }
  const info = new Map<string, SpanLogInfo>();
  for (const [id, list] of bySpan) info.set(id, { count: list.length, errors: list.filter(isErrorLevel).length });
  return { bySpan, unmatched, info };
}

/** "+12 ms" after the span started, "−3 ms" if the log is stamped slightly before it. */
export function offsetLabel(offsetNs: number): string {
  return `${offsetNs < 0 ? '−' : '+'}${formatDuration(Math.abs(offsetNs))}`;
}

export function logOffsetNs(log: LogEntry, traceStartIso: string, spanStartOffsetNs: number): number {
  return Number(isoToNs(log.time) - isoToNs(traceStartIso)) - spanStartOffsetNs;
}
