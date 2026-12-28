import { RANGES, type RangeId } from '../../lib/filters';
import { copy } from '../../copy';
import type { ErrorGroup, ErrorStatus } from '../../api/schemas';

export const STATUS_FILTERS = ['open', 'resolved', 'ignored', 'all'] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];
export const SORTS = ['occurrences', 'last', 'new'] as const;
export type Sort = (typeof SORTS)[number];

export interface ErrorParams {
  range: RangeId;
  service?: string;
  status: StatusFilter;
  sort: Sort;
}

export function parseErrors(p: URLSearchParams): ErrorParams {
  const svc = p.get('service')?.trim();
  return {
    range: RANGES.find((r) => r.id === p.get('range'))?.id ?? '24h',
    service: svc && svc.length <= 1024 ? svc : undefined,
    status: STATUS_FILTERS.find((s) => s === p.get('status')) ?? 'open',
    sort: SORTS.find((s) => s === p.get('sort')) ?? 'occurrences',
  };
}

export function errorsToSearch(m: ErrorParams, extra: Record<string, string | undefined> = {}): URLSearchParams {
  const p = new URLSearchParams();
  if (m.range !== '24h') p.set('range', m.range);
  if (m.service) p.set('service', m.service);
  if (m.status !== 'open') p.set('status', m.status);
  if (m.sort !== 'occurrences') p.set('sort', m.sort);
  for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
  return p;
}

export const statusText: Record<ErrorStatus, string> = {
  open: copy.errors.statusOpen,
  resolved: copy.errors.statusResolved,
  ignored: copy.errors.statusIgnored,
};

export function trendText(t: ErrorGroup['trend'], occurrences: number): string {
  if (t.isNew) return copy.errors.trendNew;
  if (occurrences === t.previousOccurrences) return copy.errors.trendSame(t.previousOccurrences);
  return occurrences > t.previousOccurrences
    ? copy.errors.trendUp(t.changePercent, t.previousOccurrences)
    : copy.errors.trendDown(t.changePercent ?? 0, t.previousOccurrences);
}

export const timesText = (n: number) => (n === 1 ? copy.errors.times1 : copy.errors.timesN(n));
