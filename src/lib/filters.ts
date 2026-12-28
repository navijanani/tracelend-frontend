export const RANGES = [
  { id: '15m', label: 'Last 15 minutes', ms: 15 * 60_000 },
  { id: '1h', label: 'Last hour', ms: 60 * 60_000 },
  { id: '6h', label: 'Last 6 hours', ms: 6 * 60 * 60_000 },
  { id: '24h', label: 'Last 24 hours', ms: 24 * 60 * 60_000 },
  { id: '7d', label: 'Last 7 days', ms: 7 * 24 * 60 * 60_000 },
] as const;

export type RangeId = (typeof RANGES)[number]['id'];

export interface Filters {
  range: RangeId | 'custom';
  from?: string; // custom range only
  to?: string;
  service?: string;
  endpoint?: string;
  status?: 'error' | 'ok';
  rootStatus?: 'error' | 'ok' | 'unset';
  minMs?: number;
  maxMs?: number;
  httpStatus?: number;
  traceId?: string;
  completeness?: 'partial' | 'complete';
  roots?: 'multiple' | 'single';
  sort: 'start' | 'duration';
}

export const DEFAULT_FILTERS: Filters = { range: '1h', sort: 'start' };

const isRange = (v: string | null): v is RangeId => RANGES.some((r) => r.id === v);
const oneOf = <T extends string>(v: string | null, ...allowed: T[]): T | undefined =>
  allowed.find((a) => a === v);
const wholeNumber = (v: string | null, min: number, max: number): number | undefined => {
  if (v === null || !/^\d+$/.test(v)) return undefined;
  const n = Number(v);
  return n >= min && n <= max ? n : undefined;
};
const text = (v: string | null): string | undefined => {
  if (v === null) return undefined;
  const t = v.trim();
  return t.length > 0 && t.length <= 200 ? t : undefined;
};
const isoDate = (v: string | null): string | undefined => {
  if (v === null || Number.isNaN(new Date(v).getTime())) return undefined;
  return v;
};

/** Reads filters from the address bar. Anything invalid is ignored, never trusted. */
export function parseFilters(params: URLSearchParams): Filters {
  const from = isoDate(params.get('from'));
  const to = isoDate(params.get('to'));
  const range = params.get('range');
  const f: Filters = {
    range: isRange(range) ? range : from && to ? 'custom' : DEFAULT_FILTERS.range,
    sort: oneOf(params.get('sort'), 'start', 'duration') ?? 'start',
  };
  if (f.range === 'custom' && from && to) {
    f.from = from;
    f.to = to;
  } else if (f.range === 'custom') {
    f.range = DEFAULT_FILTERS.range;
  }
  const traceId = params.get('trace');
  if (traceId && /^[0-9a-f]{32}$/.test(traceId.trim().toLowerCase())) f.traceId = traceId.trim().toLowerCase();
  const service = text(params.get('service'));
  if (service) f.service = service;
  const endpoint = text(params.get('endpoint'));
  if (endpoint) f.endpoint = endpoint;
  const status = oneOf(params.get('status'), 'error', 'ok');
  if (status) f.status = status;
  const rootStatus = oneOf(params.get('rootStatus'), 'error', 'ok', 'unset');
  if (rootStatus) f.rootStatus = rootStatus;
  const min = wholeNumber(params.get('minMs'), 0, 86_400_000);
  if (min !== undefined) f.minMs = min;
  const max = wholeNumber(params.get('maxMs'), 0, 86_400_000);
  if (max !== undefined && (min === undefined || min <= max)) f.maxMs = max;
  const http = wholeNumber(params.get('http'), 100, 599);
  if (http !== undefined) f.httpStatus = http;
  const completeness = oneOf(params.get('completeness'), 'partial', 'complete');
  if (completeness) f.completeness = completeness;
  const roots = oneOf(params.get('roots'), 'multiple', 'single');
  if (roots) f.roots = roots;
  return f;
}

/** Writes filters to the address bar. Defaults are left out so links stay short. */
export function filtersToParams(f: Filters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.range === 'custom' && f.from && f.to) {
    p.set('from', f.from);
    p.set('to', f.to);
  } else if (f.range !== DEFAULT_FILTERS.range && f.range !== 'custom') {
    p.set('range', f.range);
  }
  if (f.sort !== 'start') p.set('sort', f.sort);
  if (f.service) p.set('service', f.service);
  if (f.endpoint) p.set('endpoint', f.endpoint);
  if (f.status) p.set('status', f.status);
  if (f.rootStatus) p.set('rootStatus', f.rootStatus);
  if (f.minMs !== undefined) p.set('minMs', String(f.minMs));
  if (f.maxMs !== undefined) p.set('maxMs', String(f.maxMs));
  if (f.httpStatus !== undefined) p.set('http', String(f.httpStatus));
  if (f.traceId) p.set('trace', f.traceId);
  if (f.completeness) p.set('completeness', f.completeness);
  if (f.roots) p.set('roots', f.roots);
  return p;
}

/** The query sent to the API. Relative ranges end at {@code anchor}, so one search keeps one fixed window. */
export function toApiQuery(f: Filters, anchor: number, cursor?: string | null): URLSearchParams {
  const p = new URLSearchParams();
  if (f.range === 'custom' && f.from && f.to) {
    p.set('from', new Date(f.from).toISOString());
    p.set('to', new Date(f.to).toISOString());
  } else {
    const range = RANGES.find((r) => r.id === f.range) ?? RANGES[1];
    p.set('from', new Date(anchor - range.ms).toISOString());
    p.set('to', new Date(anchor).toISOString());
  }
  if (f.sort === 'duration') p.set('sort', 'duration');
  if (f.service) p.set('service', f.service);
  if (f.endpoint) p.set('endpoint', f.endpoint);
  if (f.status) p.set('status', f.status);
  if (f.rootStatus) p.set('rootStatus', f.rootStatus);
  if (f.minMs !== undefined) p.set('minDurationMs', String(f.minMs));
  if (f.maxMs !== undefined) p.set('maxDurationMs', String(f.maxMs));
  if (f.httpStatus !== undefined) p.set('httpStatus', String(f.httpStatus));
  if (f.traceId) p.set('traceId', f.traceId);
  if (f.completeness) p.set('partial', String(f.completeness === 'partial'));
  if (f.roots) p.set('multipleRoots', String(f.roots === 'multiple'));
  if (cursor) p.set('cursor', cursor);
  p.set('limit', '50');
  return p;
}

export function activeFilterCount(f: Filters): number {
  return [f.service, f.endpoint, f.status, f.rootStatus, f.minMs, f.maxMs, f.httpStatus, f.traceId, f.completeness, f.roots]
    .filter((v) => v !== undefined).length;
}
