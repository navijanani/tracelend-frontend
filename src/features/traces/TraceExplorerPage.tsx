import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '../../api/errors';
import type { TraceSummary } from '../../api/schemas';
import { useCurrentProject } from '../../app/ProjectContext';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { NewSinceNote } from '../../components/NewSinceNote';
import { EmptyState, ErrorNotice, PageTitle } from '../../components/ui';
import { copy, describeError } from '../../copy';
import { assignServiceColors, seriesVar } from '../../lib/colors';
import { filtersToParams, parseFilters, RANGES, toApiQuery, activeFilterCount } from '../../lib/filters';
import { formatDuration, formatTime, formatUtc } from '../../lib/format';
import { FilterBar } from './FilterBar';
import { RetentionNote } from '../../components/RetentionNote';

export function TraceExplorerPage() {
  const project = useCurrentProject();
  const api = useApi();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => parseFilters(params), [params]);
  const filterKey = filtersToParams(filters).toString();

  // One search keeps one fixed window. The window moves only when filters change or the person refreshes.
  const [anchorState, setAnchorState] = useState(() => ({ key: filterKey, at: Date.now() }));
  let anchor = anchorState.at;
  if (anchorState.key !== filterKey) {
    anchor = Date.now();
    setAnchorState({ key: filterKey, at: anchor });
  }

  const search = useInfiniteQuery({
    queryKey: keys.traces(project.id, `${filterKey}@${anchor}`),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => api.searchTraces(project.id, toApiQuery(filters, anchor, pageParam), signal),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  const range = RANGES.find((r) => r.id === filters.range) ?? RANGES[1];
  const facetQuery = useMemo(() => {
    const q = toApiQuery({ range: filters.range, from: filters.from, to: filters.to, sort: 'start' }, anchor);
    q.delete('limit');
    return q;
  }, [filters.range, filters.from, filters.to, anchor]);
  const facets = useQuery({
    queryKey: keys.facets(project.id, `${facetQuery.toString()}@${range.id}`),
    queryFn: ({ signal }) => api.facets(project.id, facetQuery, signal),
    staleTime: 60_000,
  });

  const traces = useMemo(() => search.data?.pages.flatMap((p) => p.traces) ?? [], [search.data]);
  const maxDuration = useMemo(() => Math.max(1, ...traces.map((t) => t.durationNs)), [traces]);
  const colors = useMemo(() => assignServiceColors(traces.flatMap((t) => t.services)), [traces]);
  const first = search.data?.pages[0];
  const waiting = search.failureReason instanceof ApiError ? search.failureReason : null;

  return (
    <div>
      <PageTitle
        title={copy.explorer.title}
        subtitle={first ? copy.explorer.rangeShown(formatTime(first.from), formatTime(first.to)) : undefined}
        actions={
          <button type="button" className="btn" onClick={() => setAnchorState({ key: filterKey, at: Date.now() })}>
            {copy.explorer.refresh}
          </button>
        }
      />
      <NewSinceNote kind="traces" onRefresh={() => setAnchorState({ key: filterKey, at: Date.now() })} />
      <FilterBar
        filters={filters}
        onChange={(next) => setParams(filtersToParams(next), { replace: true })}
        facets={facets.data}
        onFindTrace={(id) => navigate(`/p/${project.id}/traces/${id}`)}
      />

      <div aria-live="polite">
        {waiting && search.isFetching && (
          <p className="mb-4 rounded border border-line bg-warn-wash px-4 py-2 text-sm text-warn">{describeError(waiting)}</p>
        )}
      </div>

      {search.isPending && !waiting && <TableSkeleton />}
      {search.isError && <ErrorNotice error={search.error} onRetry={() => void search.refetch()} />}

      {search.data && traces.length === 0 && (
        <EmptyState
          title={copy.explorer.emptyTitle}
          action={
            activeFilterCount(filters) === 0 && (
              <Link className="btn btn-primary" to={`/p/${project.id}/settings`}>
                {copy.explorer.goToKeys}
              </Link>
            )
          }
        >
          {activeFilterCount(filters) > 0 ? copy.explorer.emptyFiltered : copy.explorer.emptyBody}
          <RetentionNote from={search.data.pages[0]?.from} />
        </EmptyState>
      )}

      {traces.length > 0 && (
        <div className="panel overflow-hidden">
          <div className="hidden grid-cols-[11rem_minmax(0,1fr)_20rem_13rem_5rem] gap-4 border-b border-line bg-sunken px-4 py-2 text-xs font-medium text-soft lg:grid">
            <span>{copy.explorer.columns.when}</span>
            <span>{copy.explorer.columns.endpoint}</span>
            <span>{copy.explorer.columns.services}</span>
            <span>{copy.explorer.columns.duration}</span>
            <span className="text-right">{copy.explorer.columns.spans}</span>
          </div>
          <ul className="divide-y divide-line">
            {traces.map((t) => (
              <TraceRow key={t.traceId} trace={t} projectId={project.id} maxDuration={maxDuration} colors={colors} />
            ))}
          </ul>
        </div>
      )}

      {search.hasNextPage && (
        <div className="mt-6 flex justify-center">
          <button type="button" className="btn" disabled={search.isFetchingNextPage} onClick={() => void search.fetchNextPage()}>
            {search.isFetchingNextPage ? copy.explorer.loadingMore : copy.explorer.loadMore}
          </button>
        </div>
      )}
      {search.isFetchNextPageError && <div className="mt-4"><ErrorNotice error={search.error} onRetry={() => void search.fetchNextPage()} /></div>}
    </div>
  );
}

function TraceRow({ trace, projectId, maxDuration, colors }: { trace: TraceSummary; projectId: string; maxDuration: number; colors: Map<string, number> }) {
  const endpoint = trace.rootPresent ? trace.rootName : trace.firstSpanName;
  const shown = trace.services.slice(0, 3);
  return (
    <li>
      <Link
        to={`/p/${projectId}/traces/${trace.traceId}`}
        className="grid grid-cols-1 gap-x-4 gap-y-2 px-4 py-3 transition-colors hover:bg-sunken lg:grid-cols-[11rem_minmax(0,1fr)_20rem_13rem_5rem] lg:items-center"
      >
        <time className="num text-sm text-soft" dateTime={trace.startTime} title={formatUtc(trace.startTime)}>
          {formatTime(trace.startTime)}
        </time>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate font-medium">{endpoint ?? 'Unnamed span'}</span>
            {trace.rootHttpStatus !== null && (
              <span className={`chip num ${trace.rootHttpStatus >= 500 ? 'chip-danger' : trace.rootHttpStatus >= 400 ? 'chip-warn' : 'chip-neutral'}`}>{trace.rootHttpStatus}</span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {trace.hasError && <span className="chip chip-danger">{copy.explorer.errors(trace.errorCount)}</span>}
            {!trace.rootPresent && <span className="chip chip-warn" title={copy.explorer.noRootHint}>{copy.explorer.noRoot}</span>}
            {trace.completeness === 'partial' && <span className="chip chip-warn" title={copy.explorer.partialHint}>{copy.explorer.partial}</span>}
            {trace.rootCount > 1 && <span className="chip chip-neutral">{copy.explorer.multipleRoots}</span>}
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          {shown.map((s) => (
            <span key={s} className="inline-flex min-w-0 items-center gap-1.5">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: seriesVar(colors.get(s) ?? 0) }} aria-hidden="true" />
              <span className="truncate">{s}</span>
            </span>
          ))}
          {trace.services.length > shown.length && <span className="text-soft">+{trace.services.length - shown.length}</span>}
        </div>

        <div className="flex items-center gap-3">
          <span className="num w-[4.75rem] shrink-0 text-sm font-medium">{formatDuration(trace.durationNs)}</span>
          <span className="h-1.5 flex-1 rounded-full bg-sunken" aria-hidden="true">
            <span className="block h-full rounded-full bar-fill" style={{ width: `${Math.max(2, (trace.durationNs / maxDuration) * 100)}%` }} />
          </span>
        </div>

        <span className="num text-sm text-soft lg:text-right">
          {trace.spanCount.toLocaleString()}<span className="lg:sr-only"> spans</span>
        </span>
      </Link>
    </li>
  );
}

function TableSkeleton() {
  return (
    <div className="panel divide-y divide-line" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-4">
          <div className="skeleton h-4 w-36" />
          <div className="skeleton h-4 flex-1" />
          <div className="skeleton hidden h-4 w-32 lg:block" />
        </div>
      ))}
    </div>
  );
}
