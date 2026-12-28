import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError } from '../../api/errors';
import type { LogEntry } from '../../api/schemas';
import { useCurrentProject } from '../../app/ProjectContext';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { EmptyState, ErrorNotice, PageTitle } from '../../components/ui';
import { copy, describeError } from '../../copy';
import { RANGES } from '../../lib/filters';
import { formatTime, formatUtc } from '../../lib/format';
import { activeLogFilterCount, logFiltersToParams, parseLogFilters, toLogApiQuery, type LogFilters } from '../../lib/logFilters';
import { readStored, writeStored } from '../../lib/storage';
import { AttributeList, LevelChip, LogMessage } from './LogParts';
import { RetentionNote } from '../../components/RetentionNote';

const WARNING_KEY = 'tracelens.logWarningDismissed';

export function LogsPage() {
  const project = useCurrentProject();
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => parseLogFilters(params), [params]);
  const filterKey = logFiltersToParams(filters).toString();
  const [warningHidden, setWarningHidden] = useState(() => readStored(WARNING_KEY) === '1');

  // One search keeps one fixed window. The window moves only when filters change or the person refreshes.
  const [anchorState, setAnchorState] = useState(() => ({ key: filterKey, at: Date.now() }));
  let anchor = anchorState.at;
  if (anchorState.key !== filterKey) {
    anchor = Date.now();
    setAnchorState({ key: filterKey, at: anchor });
  }

  const search = useInfiniteQuery({
    queryKey: keys.logs(project.id, `${filterKey}@${anchor}`),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => api.searchLogs(project.id, toLogApiQuery(filters, anchor, pageParam), signal),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  const facetQuery = useMemo(() => {
    const q = toLogApiQuery({ range: filters.range }, anchor);
    return new URLSearchParams([['from', q.get('from') ?? ''], ['to', q.get('to') ?? '']]);
  }, [filters.range, anchor]);
  const facets = useQuery({
    queryKey: keys.facets(project.id, `logs:${facetQuery.toString()}`),
    queryFn: ({ signal }) => api.facets(project.id, facetQuery, signal),
    staleTime: 60_000,
  });

  const logs = useMemo(() => search.data?.pages.flatMap((p) => p.logs) ?? [], [search.data]);
  const first = search.data?.pages[0];
  const waiting = search.failureReason instanceof ApiError ? search.failureReason : null;
  const set = (patch: Partial<LogFilters>) => setParams(logFiltersToParams({ ...filters, ...patch }), { replace: true });
  const active = activeLogFilterCount(filters);

  return (
    <div>
      <PageTitle
        title={copy.logs.title}
        subtitle={first ? copy.logs.rangeShown(formatTime(first.from), formatTime(first.to)) : copy.logs.subtitle}
        actions={
          <button type="button" className="btn" onClick={() => setAnchorState({ key: filterKey, at: Date.now() })}>
            {copy.logs.refresh}
          </button>
        }
      />

      {!warningHidden && (
        <div role="note" className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-line bg-warn-wash px-4 py-3 text-sm text-warn">
          <p className="min-w-[16rem] flex-1">
            <strong className="font-medium">{copy.logs.warningTitle}.</strong> {copy.logs.warning}
          </p>
          <button
            type="button"
            className="btn btn-quiet h-8"
            onClick={() => {
              writeStored(WARNING_KEY, '1');
              setWarningHidden(true);
            }}
          >
            {copy.logs.warningDismiss}
          </button>
        </div>
      )}

      <LogFilterBar filters={filters} onChange={set} services={facets.data?.logServices ?? []} active={active} onClear={() => setParams(new URLSearchParams(), { replace: true })} />

      <div aria-live="polite">
        {waiting && search.isFetching && (
          <p className="mb-4 rounded border border-line bg-warn-wash px-4 py-2 text-sm text-warn">{describeError(waiting)}</p>
        )}
      </div>

      {search.isPending && !waiting && <TableSkeleton />}
      {search.isError && <ErrorNotice error={search.error} onRetry={() => void search.refetch()} />}

      {search.data && logs.length === 0 && (
        <EmptyState title={copy.logs.emptyTitle}>{active > 0 ? copy.logs.emptyFiltered : copy.logs.emptyBody}<RetentionNote from={search.data.pages[0]?.from} /></EmptyState>
      )}

      {logs.length > 0 && (
        <div className="panel overflow-hidden">
          <div className="hidden grid-cols-[11rem_6.5rem_11rem_minmax(0,1fr)] gap-4 border-b border-line bg-sunken px-4 py-2 text-xs font-medium text-soft lg:grid">
            <span>{copy.logs.columns.when}</span>
            <span>{copy.logs.columns.level}</span>
            <span>{copy.logs.columns.service}</span>
            <span>{copy.logs.columns.message}</span>
          </div>
          <ul className="divide-y divide-line">
            {logs.map((l) => (
              <LogRow key={l.id} log={l} projectId={project.id} />
            ))}
          </ul>
        </div>
      )}

      {search.hasNextPage && (
        <div className="mt-6 flex justify-center">
          <button type="button" className="btn" disabled={search.isFetchingNextPage} onClick={() => void search.fetchNextPage()}>
            {search.isFetchingNextPage ? copy.logs.loadingMore : copy.logs.loadMore}
          </button>
        </div>
      )}
      {search.isFetchNextPageError && <div className="mt-4"><ErrorNotice error={search.error} onRetry={() => void search.fetchNextPage()} /></div>}
      {facets.data?.logsSampled && <p className="hint mt-4 text-center">{copy.logs.facetsSampled}</p>}
    </div>
  );
}

function LogFilterBar({ filters, onChange, services, active, onClear }: {
  filters: LogFilters;
  onChange: (patch: Partial<LogFilters>) => void;
  services: { name: string }[];
  active: number;
  onClear: () => void;
}) {
  const [text, setText] = useState(filters.q ?? '');
  const [trace, setTrace] = useState(filters.traceId ?? '');
  const list = filters.service && !services.some((s) => s.name === filters.service) ? [{ name: filters.service }, ...services] : services;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const t = trace.trim().toLowerCase();
    onChange({ q: text.trim() === '' ? undefined : text, traceId: /^[0-9a-f]{32}$/.test(t) ? t : undefined });
  };
  return (
    <form className="panel mb-5 flex flex-wrap items-center gap-2 p-3" onSubmit={submit} role="search" aria-label={copy.logs.title}>
      <label className="sr-only" htmlFor="log-range">Time range</label>
      <select id="log-range" className="field-sm" value={filters.range} onChange={(e) => onChange({ range: e.target.value as LogFilters['range'] })}>
        {RANGES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
      </select>

      <label className="sr-only" htmlFor="log-service">Service</label>
      <select id="log-service" className="field-sm max-w-[13rem]" value={filters.service ?? ''} onChange={(e) => onChange({ service: e.target.value || undefined })}>
        <option value="">{copy.logs.allServices}</option>
        {list.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
      </select>

      <label className="sr-only" htmlFor="log-level">Level</label>
      <select id="log-level" className="field-sm" value={filters.level ?? ''} onChange={(e) => onChange({ level: (e.target.value || undefined) as LogFilters['level'] })}>
        <option value="">{copy.logs.levels.any}</option>
        <option value="debug">{copy.logs.levels.debug}</option>
        <option value="info">{copy.logs.levels.info}</option>
        <option value="warn">{copy.logs.levels.warn}</option>
        <option value="error">{copy.logs.levels.error}</option>
      </select>

      <label className="sr-only" htmlFor="log-search">{copy.logs.searchLabel}</label>
      <input id="log-search" type="search" className="field-sm w-64" maxLength={200} placeholder={copy.logs.searchPlaceholder} title={copy.logs.searchHint} value={text} onChange={(e) => setText(e.target.value)} />

      <label className="sr-only" htmlFor="log-trace">{copy.logs.traceLabel}</label>
      <input id="log-trace" type="text" className="field-sm w-72 font-mono" maxLength={32} placeholder={copy.logs.tracePlaceholder} value={trace} onChange={(e) => setTrace(e.target.value)} />

      <button type="submit" className="btn btn-primary h-8">Search</button>
      {active > 0 && (
        <button
          type="button"
          className="btn btn-quiet h-8"
          onClick={() => {
            setText('');
            setTrace('');
            onClear();
          }}
        >
          {copy.logs.clear}
        </button>
      )}
    </form>
  );
}

function LogRow({ log, projectId }: { log: LogEntry; projectId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <div className="grid grid-cols-1 gap-x-4 gap-y-1 px-4 py-3 lg:grid-cols-[11rem_6.5rem_11rem_minmax(0,1fr)] lg:items-start">
        <time className="num text-sm text-soft" dateTime={log.time} title={formatUtc(log.time)}>{formatTime(log.time)}</time>
        <div><LevelChip level={log.level} /></div>
        <span className="truncate text-sm" title={log.serviceName}>{log.serviceName}</span>
        <div className="min-w-0">
          <LogMessage log={log} />
          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
            <button type="button" className="font-medium text-accent hover:underline" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              {open ? `Hide ${copy.logs.attributes.toLowerCase()}` : copy.logs.attributes}
            </button>
            {log.traceId && (
              <Link className="font-medium text-accent hover:underline" to={`/p/${projectId}/traces/${log.traceId}${log.spanId ? `?span=${log.spanId}` : ''}`}>
                {copy.logs.viewTrace}
              </Link>
            )}
          </div>
          {open && (
            <div className="mt-3 space-y-3 rounded border border-line bg-sunken p-3" role="region" aria-label={copy.logs.details}>
              <AttributeList title={copy.logs.attributes} values={log.attributes} empty={copy.logs.noAttributes} />
              <AttributeList title={copy.logs.resource} values={log.resourceAttributes} />
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

function TableSkeleton() {
  return (
    <div className="panel divide-y divide-line" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-4">
          <div className="skeleton h-4 w-36" />
          <div className="skeleton h-4 w-16" />
          <div className="skeleton h-4 flex-1" />
        </div>
      ))}
    </div>
  );
}
