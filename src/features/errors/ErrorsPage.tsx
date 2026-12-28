import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { ErrorList } from '../../api/schemas';
import { useCurrentProject } from '../../app/ProjectContext';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { NewSinceNote } from '../../components/NewSinceNote';
import { EmptyState, ErrorNotice, PageTitle, Spinner } from '../../components/ui';
import { copy } from '../../copy';
import { ago, formatTime } from '../../lib/format';
import { RangeSelect, ServiceSelect, useAnchor, windowQuery } from '../metrics/shared';
import { errorsToSearch, parseErrors, SORTS, STATUS_FILTERS, statusText, timesText, trendText, type Sort, type StatusFilter } from './shared';
import { RetentionNote } from '../../components/RetentionNote';

const sortText: Record<Sort, string> = { occurrences: copy.errors.sortOccurrences, last: copy.errors.sortLast, new: copy.errors.sortNew };
const filterText: Record<StatusFilter, string> = { open: copy.errors.statusOpen, resolved: copy.errors.statusResolved, ignored: copy.errors.statusIgnored, all: copy.errors.statusAll };
const PAGE = 50;

export function ErrorsPage() {
  const project = useCurrentProject();
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const m = useMemo(() => parseErrors(params), [params]);
  const [refreshes, setRefreshes] = useState(0);
  const anchor = useAnchor(`${errorsToSearch(m).toString()}#${refreshes}`);
  const facetQuery = useMemo(() => windowQuery(m.range, anchor), [m.range, anchor]);
  const facets = useQuery({
    queryKey: keys.facets(project.id, `errors:${facetQuery.toString()}`),
    queryFn: ({ signal }) => api.facets(project.id, facetQuery, signal),
    staleTime: 60_000,
  });
  const base = useMemo(() => windowQuery(m.range, anchor, { service: m.service, status: m.status, sort: m.sort, limit: String(PAGE) }), [m, anchor]);
  const q = useInfiniteQuery({
    queryKey: keys.errors(project.id, base.toString()),
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams(base);
      query.set('offset', String(pageParam));
      return api.errors(project.id, query, signal);
    },
    getNextPageParam: (last: ErrorList) => (last.hasMore ? last.offset + PAGE : undefined),
  });
  const set = (patch: Partial<typeof m>) => setParams(errorsToSearch({ ...m, ...patch }), { replace: true });
  const rows = q.data?.pages.flatMap((p) => p.errors) ?? [];
  const sampled = q.data?.pages.some((p) => p.sampled) ?? false;

  return (
    <div>
      <PageTitle title={copy.errors.title} subtitle={copy.errors.subtitle} />
      <p role="note" className="mb-4 rounded-lg border border-line bg-accent-wash px-4 py-3 text-sm">{copy.errors.note}</p>
      <NewSinceNote kind="errors" onRefresh={() => setRefreshes((n) => n + 1)} />
      <div className="panel mb-5 flex flex-wrap items-center gap-2 p-3">
        <RangeSelect id="er-range" value={m.range} onChange={(range) => set({ range })} />
        <ServiceSelect id="er-service" value={m.service} services={facets.data?.services ?? []} onChange={(service) => set({ service })} />
        <label className="sr-only" htmlFor="er-status">{copy.errors.statusLabel}</label>
        <select id="er-status" className="field-sm" value={m.status} onChange={(e) => set({ status: e.target.value as StatusFilter })}>
          {STATUS_FILTERS.map((s) => <option key={s} value={s}>{filterText[s]}</option>)}
        </select>
        <label className="sr-only" htmlFor="er-sort">{copy.errors.sortLabel}</label>
        <select id="er-sort" className="field-sm" value={m.sort} onChange={(e) => set({ sort: e.target.value as Sort })}>
          {SORTS.map((s) => <option key={s} value={s}>{sortText[s]}</option>)}
        </select>
      </div>
      {q.isPending ? (
        <Spinner label={copy.errors.loading} />
      ) : q.isError && rows.length === 0 ? (
        <div>
          <p className="mb-2 font-medium">{copy.errors.failed}</p>
          <ErrorNotice error={q.error} onRetry={() => void q.refetch()} />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState title={copy.errors.emptyTitle}>{copy.errors.emptyBody}<RetentionNote from={q.data?.pages[0]?.from} /></EmptyState>
      ) : (
        <>
          {sampled && <p role="note" className="mb-3 rounded-lg border border-line bg-warn-wash px-4 py-3 text-sm text-warn">{copy.errors.sampled}</p>}
          <div className="panel overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{copy.errors.tableLabel}</caption>
              <thead>
                <tr className="text-left text-soft">
                  <th scope="col" className="px-3 py-2 font-medium">{copy.errors.problem}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{copy.errors.times}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{copy.errors.trend}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{copy.errors.lastSeen}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((g, i) => {
                  const to = `/p/${project.id}/errors/detail?${errorsToSearch(m, { fingerprint: g.fingerprint })}`;
                  return (
                    <tr key={`${g.fingerprint}-${i}`} className="border-t border-line align-top">
                      <th scope="row" className="px-3 py-2 text-left font-normal">
                        <Link className="block max-w-[44rem] whitespace-pre-wrap break-words font-medium text-accent hover:underline" to={to}>{g.title}</Link>
                        <div className="mt-1 text-soft">{g.service}{g.spanNames.length > 0 && ` · ${g.spanNames.join(', ')}`}</div>
                        <div className="mt-1 flex flex-wrap gap-2">
                          {g.cameBack && (
                            <span className="rounded border border-line bg-warn-wash px-2 py-0.5 text-xs text-warn" title={g.cameBackAt ? copy.errors.cameBackSince(formatTime(g.cameBackAt)) : undefined}>{copy.errors.cameBack}</span>
                          )}
                          {g.status !== 'open' && <span className="rounded border border-line px-2 py-0.5 text-xs text-soft">{statusText[g.status]}</span>}
                          {g.collision && <span className="rounded border border-line px-2 py-0.5 text-xs text-soft" title={copy.errors.ambiguousHint}>{copy.errors.ambiguous}</span>}
                        </div>
                      </th>
                      <td className="num px-3 py-2">{timesText(g.occurrences)}<div className="text-soft">{copy.errors.traces}: {g.traces.toLocaleString()}</div></td>
                      <td className="px-3 py-2">{trendText(g.trend, g.occurrences)}</td>
                      <td className="px-3 py-2"><time dateTime={g.lastSeen} title={formatTime(g.lastSeen)}>{ago(g.lastSeen)}</time></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {q.hasNextPage && (
            <div className="mt-4 flex justify-center">
              <button type="button" className="btn" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{copy.errors.showMore}</button>
            </div>
          )}
          {q.isError && <div className="mt-3"><ErrorNotice error={q.error} onRetry={() => void q.fetchNextPage()} /></div>}
        </>
      )}
    </div>
  );
}
