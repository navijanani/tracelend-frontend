import type { LogEntry, Span } from '../../api/schemas';
import { copy } from '../../copy';
import { formatTime, formatUtc } from '../../lib/format';
import { LevelChip, LogMessage } from '../logs/LogParts';

/** Every log of the trace in time order, with a way to jump to the span each one belongs to. */
export function TraceLogsTab({ logs, spans, truncated, onShowSpan }: {
  logs: readonly LogEntry[];
  spans: readonly Span[];
  truncated: boolean;
  onShowSpan: (spanId: string) => void;
}) {
  const byId = new Map(spans.map((s) => [s.spanId, s]));
  if (logs.length === 0) return <p className="panel px-5 py-8 text-center text-soft">{copy.logsInTrace.noneInTrace}</p>;
  const unmatched = logs.filter((l) => !(l.spanId && byId.has(l.spanId))).length;
  return (
    <div>
      {truncated && <p role="note" className="mb-3 rounded-lg border border-line bg-warn-wash px-4 py-3 text-sm text-warn">{copy.logsInTrace.truncated(logs.length)}</p>}
      {unmatched > 0 && <p className="hint mb-3">{copy.logsInTrace.unmatchedHint}</p>}
      <ul className="panel divide-y divide-line">
        {logs.map((l) => {
          const span = l.spanId ? byId.get(l.spanId) : undefined;
          return (
            <li key={l.id} className="grid grid-cols-1 gap-x-4 gap-y-1 px-4 py-3 lg:grid-cols-[10rem_6.5rem_minmax(0,1fr)]">
              <time className="num text-sm text-soft" dateTime={l.time} title={formatUtc(l.time)}>{formatTime(l.time)}</time>
              <div><LevelChip level={l.level} /></div>
              <div className="min-w-0">
                <LogMessage log={l} />
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-soft">
                  <span>{l.serviceName}</span>
                  {span ? (
                    <button type="button" className="font-medium text-accent hover:underline" onClick={() => onShowSpan(span.spanId)}>
                      {copy.logsInTrace.showSpan}: {span.name}
                    </button>
                  ) : (
                    <span className="chip chip-neutral">{l.spanId ? copy.logsInTrace.unmatched : copy.logsInTrace.traceLevel}</span>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
