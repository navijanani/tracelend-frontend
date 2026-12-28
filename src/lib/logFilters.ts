import { RANGES, type RangeId } from './filters';

export type LogLevelFilter = 'debug' | 'info' | 'warn' | 'error';

export interface LogFilters {
  range: RangeId;
  service?: string;
  level?: LogLevelFilter;
  q?: string;
  traceId?: string;
}

export const DEFAULT_LOG_FILTERS: LogFilters = { range: '1h' };

const isRange = (v: string | null): v is RangeId => RANGES.some((r) => r.id === v);
const LEVELS: LogLevelFilter[] = ['debug', 'info', 'warn', 'error'];
const MAX_SEARCH = 200;

/** Reads filters from the address bar. Anything invalid is ignored, never trusted. */
export function parseLogFilters(params: URLSearchParams): LogFilters {
  const range = params.get('range');
  const f: LogFilters = { range: isRange(range) ? range : DEFAULT_LOG_FILTERS.range };
  const service = params.get('service')?.trim();
  if (service && service.length <= 255) f.service = service;
  const level = params.get('level');
  const found = LEVELS.find((l) => l === level);
  if (found) f.level = found;
  const q = params.get('q');
  // Spaces inside the text matter, so it is only checked for length and emptiness, not trimmed.
  if (q !== null && q.trim().length > 0 && q.length <= MAX_SEARCH) f.q = q;
  const trace = params.get('trace')?.trim().toLowerCase();
  if (trace && /^[0-9a-f]{32}$/.test(trace)) f.traceId = trace;
  return f;
}

export function logFiltersToParams(f: LogFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.range !== DEFAULT_LOG_FILTERS.range) p.set('range', f.range);
  if (f.service) p.set('service', f.service);
  if (f.level) p.set('level', f.level);
  if (f.q) p.set('q', f.q);
  if (f.traceId) p.set('trace', f.traceId);
  return p;
}

/** The query sent to the API. The window ends at {@code anchor}, so one search keeps one fixed window. */
export function toLogApiQuery(f: LogFilters, anchor: number, cursor?: string | null): URLSearchParams {
  const p = new URLSearchParams();
  const range = RANGES.find((r) => r.id === f.range) ?? RANGES[1];
  p.set('from', new Date(anchor - range.ms).toISOString());
  p.set('to', new Date(anchor).toISOString());
  if (f.service) p.set('service', f.service);
  if (f.level) p.set('minSeverity', f.level);
  if (f.q) p.set('q', f.q);
  if (f.traceId) p.set('traceId', f.traceId);
  if (cursor) p.set('cursor', cursor);
  p.set('limit', '100');
  return p;
}

export const activeLogFilterCount = (f: LogFilters): number =>
  [f.service, f.level, f.q, f.traceId].filter((v) => v !== undefined).length;
