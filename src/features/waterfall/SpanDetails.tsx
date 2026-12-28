import { useState } from 'react';
import type { LogEntry, Span } from '../../api/schemas';
import { CopyButton } from '../../components/CopyButton';
import { copy } from '../../copy';
import { formatDuration } from '../../lib/format';
import { LevelChip, LogMessage } from '../logs/LogParts';
import { isoToNs } from './layout';
import { logOffsetNs, offsetLabel } from './LogOffsets';

const LIMIT = 280;

function show(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  try {
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  } catch {
    return '';
  }
}

/** Always text, never HTML. Long values fold up until asked for. */
export function Value({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > LIMIT;
  return (
    <span className="break-words">
      <span className="whitespace-pre-wrap font-mono text-[13px]">{long && !open ? `${text.slice(0, LIMIT)}…` : text}</span>
      {long && (
        <button type="button" className="ml-2 text-xs font-medium text-accent hover:underline" onClick={() => setOpen((o) => !o)}>
          {open ? copy.span.showLess : copy.span.showMore}
        </button>
      )}
    </span>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3 py-1.5 text-sm">
      <dt className="text-soft">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function statusText(code: string | null): string {
  if (code === 'STATUS_CODE_ERROR') return copy.span.statusError;
  if (code === 'STATUS_CODE_OK') return copy.span.statusOk;
  return copy.span.statusUnset;
}

export type SpanLogsState = { status: 'loading' } | { status: 'error'; retry: () => void } | { status: 'ready'; logs: LogEntry[] };

export function SpanDetails({ span, traceStartIso, onClose, logs }: { span: Span; traceStartIso: string; onClose: () => void; logs: SpanLogsState }) {
  const attributes = Object.entries(span.attributes ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const events = span.events ?? [];
  const spanStartNs = isoToNs(traceStartIso) + BigInt(Math.round(span.startOffsetNs));
  return (
    <aside className="panel dialog-in max-h-[calc(100vh-7rem)] overflow-y-auto p-5" aria-label={copy.waterfall.details}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="display break-words text-xl">{span.name}</h2>
          <p className="text-sm text-soft">{span.serviceName}</p>
        </div>
        <button type="button" className="btn btn-quiet h-8 px-2" onClick={onClose} aria-label={copy.waterfall.closeDetails}>
          <svg width="14" height="14" viewBox="0 0 14 14" stroke="currentColor" strokeWidth="1.6" fill="none" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" /></svg>
        </button>
      </div>

      <dl className="mt-4 divide-y divide-line">
        <Row label={copy.span.status}>
          <span className={span.statusCode === 'STATUS_CODE_ERROR' ? 'font-medium text-danger' : ''}>{statusText(span.statusCode)}</span>
          {span.statusMessage && <span className="block text-soft"><Value text={span.statusMessage} /></span>}
        </Row>
        <Row label={copy.span.duration}><span className="num">{formatDuration(span.durationNs)}</span></Row>
        <Row label={copy.span.start}><span className="num">+{formatDuration(span.startOffsetNs)}</span></Row>
        {span.kind && <Row label={copy.span.kind}>{span.kind.replace('SPAN_KIND_', '').toLowerCase()}</Row>}
        <Row label={copy.span.spanId}>
          <span className="font-mono text-[13px]">{span.spanId}</span> <CopyButton value={span.spanId} />
        </Row>
        {span.parentSpanId && (
          <Row label={copy.span.parentId}>
            <span className="font-mono text-[13px]">{span.parentSpanId}</span> <CopyButton value={span.parentSpanId} />
            {span.parentStatus === 'missing' && <span className="chip chip-warn ml-2">{copy.waterfall.parentMissing}</span>}
          </Row>
        )}
      </dl>

      <h3 className="mt-6 text-sm font-semibold">{copy.logsInTrace.section}</h3>
      {logs.status === 'loading' && <p className="hint mt-2">{copy.states.loading}</p>}
      {logs.status === 'error' && (
        <div className="mt-2 text-sm">
          <p className="text-danger">{copy.logsInTrace.failed}</p>
          <button type="button" className="btn mt-2 h-8" onClick={logs.retry}>{copy.states.retry}</button>
        </div>
      )}
      {logs.status === 'ready' && (logs.logs.length === 0 ? (
        <p className="hint mt-2">{copy.logsInTrace.none}</p>
      ) : (
        <ul className="mt-2 space-y-2" aria-label={copy.logsInTrace.section}>
          {logs.logs.map((l) => (
            <li key={l.id} className="rounded border border-line p-3 text-sm">
              <div className="mb-1 flex items-center justify-between gap-3">
                <LevelChip level={l.level} />
                <span className="num text-soft" title={copy.logsInTrace.offset}>{offsetLabel(logOffsetNs(l, traceStartIso, span.startOffsetNs))}</span>
              </div>
              <LogMessage log={l} />
            </li>
          ))}
        </ul>
      ))}

      <h3 className="mt-6 text-sm font-semibold">{copy.span.attributes}</h3>
      {attributes.length === 0 ? (
        <p className="hint mt-2">{copy.span.noAttributes}</p>
      ) : (
        <dl className="mt-2 divide-y divide-line">
          {attributes.map(([k, v]) => (
            <Row key={k} label={k}>
              <Value text={show(v)} /> <CopyButton value={show(v)} />
            </Row>
          ))}
        </dl>
      )}

      <h3 className="mt-6 text-sm font-semibold">{copy.span.events}</h3>
      {events.length === 0 ? (
        <p className="hint mt-2">{copy.span.noEvents}</p>
      ) : (
        <ul className="mt-2 space-y-3">
          {events.map((e, i) => {
            const at = e.timeUnixNano ? BigInt(e.timeUnixNano) - spanStartNs : null;
            return (
              <li key={i} className="rounded border border-line p-3 text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-medium"><Value text={e.name} /></span>
                  {at !== null && <span className="num text-soft">+{formatDuration(Math.max(0, Number(at)))}</span>}
                </div>
                {e.attributes && Object.keys(e.attributes).length > 0 && (
                  <dl className="mt-2">
                    {Object.entries(e.attributes).map(([k, v]) => (
                      <Row key={k} label={k}><Value text={show(v)} /></Row>
                    ))}
                  </dl>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
