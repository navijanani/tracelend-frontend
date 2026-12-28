import { useState } from 'react';
import type { LogEntry, LogLevel } from '../../api/schemas';
import { copy } from '../../copy';

const FOLD_CHARS = 280;

/** The level in words (never color alone), with an icon for the serious ones. */
export function LevelChip({ level }: { level: LogLevel }) {
  const tone = level === 'ERROR' || level === 'FATAL' ? 'chip-danger' : level === 'WARN' ? 'chip-warn' : 'chip-neutral';
  return (
    <span className={`chip ${tone} shrink-0`}>
      {(level === 'ERROR' || level === 'FATAL') && (
        <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="7" cy="7" r="5.5" />
          <path d="M7 4v3.5M7 9.6v.1" strokeLinecap="round" />
        </svg>
      )}
      {copy.logs.levelNames[level]}
    </span>
  );
}

export const isErrorLevel = (l: LogEntry): boolean => l.level === 'ERROR' || l.level === 'FATAL';

/**
 * A log message, always shown as plain text (never HTML). Line breaks are kept. Long or multi-line messages
 * fold to their first line until asked for.
 */
export function LogMessage({ log }: { log: LogEntry }) {
  const [open, setOpen] = useState(false);
  const body = log.body;
  if (body === '') return <span className="text-soft">{copy.logs.noMessage}</span>;
  const newline = body.indexOf('\n');
  const firstLine = newline === -1 ? body : body.slice(0, newline);
  const foldable = newline !== -1 || body.length > FOLD_CHARS;
  const shown = open || !foldable ? body : firstLine.length > FOLD_CHARS ? `${firstLine.slice(0, FOLD_CHARS)}…` : `${firstLine}…`;
  return (
    <span className="min-w-0 break-words">
      <span className="whitespace-pre-wrap font-mono text-[13px]">{shown}</span>
      {foldable && (
        <button type="button" className="ml-2 text-xs font-medium text-accent hover:underline" onClick={() => setOpen((o) => !o)}>
          {open ? copy.logs.showLess : copy.logs.showMore}
        </button>
      )}
      {open && log.bodyTruncated && <span className="mt-1 block text-xs text-soft">{copy.logs.truncatedBody}</span>}
    </span>
  );
}

function show(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  try {
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  } catch {
    return '';
  }
}

export function AttributeList({ title, values, empty }: { title: string; values: Record<string, unknown> | null | undefined; empty?: string }) {
  const entries = Object.entries(values ?? {}).sort(([a], [b]) => a.localeCompare(b));
  return (
    <div>
      <h4 className="text-xs font-semibold text-soft">{title}</h4>
      {entries.length === 0 ? (
        empty ? <p className="hint mt-1">{empty}</p> : null
      ) : (
        <dl className="mt-1 grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
          {entries.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="break-words text-soft">{k}</dt>
              <dd className="min-w-0 whitespace-pre-wrap break-words font-mono text-[13px]">{show(v)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
