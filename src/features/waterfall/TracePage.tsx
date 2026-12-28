import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ApiError } from '../../api/errors';
import { useCurrentProject } from '../../app/ProjectContext';
import { NotFound } from '../../app/NotFound';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { CopyButton } from '../../components/CopyButton';
import { EmptyState, ErrorNotice, Spinner } from '../../components/ui';
import { copy } from '../../copy';
import { assignServiceColors, seriesVar } from '../../lib/colors';
import { formatDuration, formatTime, formatUtc, plural } from '../../lib/format';
import { isTraceId } from '../../lib/ids';
import { SpanDetails, type SpanLogsState } from './SpanDetails';
import { groupLogs } from './LogOffsets';
import { FindingsTab, hasProblem, originSpanIds } from './Findings';
import { TraceLogsTab } from './TraceLogs';
import { Waterfall } from './Waterfall';
import { buildRows, parentIds, traceExtent } from './layout';
import { RetentionNote } from '../../components/RetentionNote';

export function TracePage() {
  const { traceId } = useParams();
  if (!isTraceId(traceId)) return <NotFound />;
  return <TraceView traceId={traceId} />;
}

function TraceView({ traceId }: { traceId: string }) {
  const project = useCurrentProject();
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState('');
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [active, setActive] = useState<string | null>(null);

  const trace = useQuery({
    queryKey: keys.trace(project.id, traceId),
    queryFn: ({ signal }) => api.getTrace(project.id, traceId, signal),
    staleTime: 10_000,
  });

  const logsQuery = useQuery({
    queryKey: keys.traceLogs(project.id, traceId),
    queryFn: ({ signal }) => api.traceLogs(project.id, traceId, signal),
    enabled: trace.isSuccess,
    staleTime: 10_000,
  });
  const diagnostics = useQuery({
    queryKey: keys.diagnostics(project.id, traceId),
    queryFn: ({ signal }) => api.diagnostics(project.id, traceId, signal),
    enabled: trace.isSuccess,
    staleTime: 10_000,
  });
  const tabParam = params.get('tab');
  const tab: 'spans' | 'logs' | 'findings' = tabParam === 'logs' ? 'logs' : tabParam === 'findings' ? 'findings' : 'spans';
  const setTab = (next: 'spans' | 'logs' | 'findings') => {
    const n = new URLSearchParams(params);
    if (next === 'spans') n.delete('tab');
    else n.set('tab', next);
    setParams(n, { replace: true });
  };

  const data = trace.data;
  const spans = useMemo(() => data?.spans ?? [], [data]);
  const totalNs = useMemo(() => traceExtent(spans, data?.durationNs ?? 1), [spans, data]);
  const colors = useMemo(() => assignServiceColors(spans.map((s) => s.serviceName)), [spans]);
  const rows = useMemo(
    () => buildRows(spans, { collapsed, query, errorsOnly, groupCount: data?.groupCount ?? 1, totalNs }),
    [spans, collapsed, query, errorsOnly, data?.groupCount, totalNs],
  );

  const grouped = useMemo(() => groupLogs(logsQuery.data?.logs ?? [], spans), [logsQuery.data, spans]);
  const selectedId = params.get('span');
  const selected = spans.find((s) => s.spanId === selectedId) ?? null;
  const select = (spanId: string | null) => {
    const next = new URLSearchParams(params);
    if (spanId) next.set('span', spanId);
    else next.delete('span');
    setParams(next, { replace: true });
  };
  const showSpan = (spanId: string) => {
    const next = new URLSearchParams(params);
    next.delete('tab');
    next.set('span', spanId);
    setParams(next, { replace: true });
  };
  const toggle = (spanId: string) =>
    setCollapsed((c) => {
      const n = new Set(c);
      if (n.has(spanId)) n.delete(spanId);
      else n.add(spanId);
      return n;
    });

  const back = (
    <Link to={`/p/${project.id}/traces`} className="inline-flex items-center gap-1.5 text-sm text-soft hover:text-ink">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M9 2L4 7l5 5" /></svg>
      {copy.waterfall.back}
    </Link>
  );

  if (trace.isPending) return <div>{back}<Spinner /></div>;
  if (trace.isError) {
    const missing = trace.error instanceof ApiError && trace.error.kind === 'not-found';
    return (
      <div>
        {back}
        {missing ? (
          <EmptyState title="We can't find this trace" action={<button type="button" className="btn" onClick={() => void trace.refetch()}>{copy.states.retry}</button>}>
            It may not have arrived yet, may be older than the retention period, or may belong to another project.
            <RetentionNote />
          </EmptyState>
        ) : (
          <div className="mt-6"><ErrorNotice error={trace.error} onRetry={() => void trace.refetch()} /></div>
        )}
      </div>
    );
  }
  if (!data) return null;

  const filtering = query.trim() !== '' || errorsOnly;
  const rootLabel = data.rootPresent ? data.rootName : data.firstSpanName;
  const allParents = parentIds(spans);
  const logCount = logsQuery.data?.logs.length ?? 0;
  const findingCount = diagnostics.data?.findings.filter((f) => f.rule !== 'incomplete').length ?? 0;
  const origins = originSpanIds(diagnostics.data);
  const problem = hasProblem(diagnostics.data);
  const selectedLogs: SpanLogsState = logsQuery.isError
    ? { status: 'error', retry: () => void logsQuery.refetch() }
    : logsQuery.data
      ? { status: 'ready', logs: selected ? (grouped.bySpan.get(selected.spanId) ?? []) : [] }
      : { status: 'loading' };

  return (
    <div>
      {back}
      <header className="mb-5 mt-3">
        <h1 className="display break-words text-3xl">{rootLabel ?? 'Trace'}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-soft">
          <span className="font-mono text-[13px]">{data.traceId}</span>
          <CopyButton value={data.traceId} label={copy.waterfall.copyId} />
        </p>
        <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-3 text-sm">
          <Stat label="Started"><time dateTime={data.startTime} title={formatUtc(data.startTime)}>{formatTime(data.startTime)}</time></Stat>
          <Stat label="Duration">{formatDuration(data.durationNs)}</Stat>
          <Stat label="Spans">{data.spanCount.toLocaleString()}</Stat>
          <Stat label="Services">{plural(data.serviceCount, 'service')}</Stat>
          {logsQuery.data && <Stat label="Logs">{logCount.toLocaleString()}</Stat>}
          <Stat label="Result">{data.hasError ? <span className="font-medium text-danger">{copy.explorer.errors(data.errorCount)}</span> : 'No errors'}</Stat>
          <Stat label="Completeness">{data.completeness === 'partial' ? <span className="chip chip-warn">{copy.explorer.partial}</span> : 'Complete'}</Stat>
        </dl>
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Services in this trace">
          {[...colors.entries()].map(([name, slot]) => (
            <li key={name} className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: seriesVar(slot) }} aria-hidden="true" />
              {name}
            </li>
          ))}
        </ul>
      </header>

      {(data.completeness === 'partial' || data.missingParentIds.length > 0) && (
        <Note tone="warn">
          <p>{copy.waterfall.partialNote}</p>
          {data.missingParentIds.length > 0 && (
            <>
              <p className="mt-2 font-medium">{copy.waterfall.parentMissingList(data.missingParentIds.length)}</p>
              <ul className="mt-1 space-y-0.5 font-mono text-[13px]">
                {data.missingParentIds.slice(0, 10).map((id) => <li key={id}>{id}</li>)}
                {data.missingParentIds.length > 10 && <li className="font-sans">and {data.missingParentIds.length - 10} more</li>}
              </ul>
            </>
          )}
        </Note>
      )}
      {data.cycleCount > 0 && <Note tone="warn"><p>{copy.waterfall.cycle}</p></Note>}
      {data.truncated && <Note tone="warn"><p>{copy.waterfall.truncated(spans.length)}</p></Note>}

      <div role="tablist" aria-label="View" className="mb-4 flex gap-1 border-b border-line">
        {(['spans', 'findings', 'logs'] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls="trace-view"
            className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium ${tab === id ? 'border-accent text-ink' : 'border-transparent text-soft hover:text-ink'}`}
            onClick={() => setTab(id)}
          >
            {id === 'spans' ? copy.logsInTrace.tabSpans : id === 'logs' ? copy.logsInTrace.tabLogs(logCount) : copy.findings.tab(findingCount)}
            {id === 'findings' && problem && (
              <>
                <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" className="text-danger" aria-hidden="true"><circle cx="7" cy="7" r="5.5" /><path d="M7 4v3.5M7 9.6v.1" strokeLinecap="round" /></svg>
                <span className="sr-only">{copy.findings.hasProblem}</span>
              </>
            )}
          </button>
        ))}
      </div>

      <div id="trace-view" role="tabpanel" aria-labelledby={`tab-${tab}`}>
      {tab === 'findings' ? (
        diagnostics.isError ? (
          <div role="alert" className="rounded-lg border border-line bg-danger-wash px-4 py-3 text-danger">
            <p>{copy.findings.failed}</p>
            <button type="button" className="btn mt-3" onClick={() => void diagnostics.refetch()}>{copy.states.retry}</button>
          </div>
        ) : diagnostics.isPending ? (
          <Spinner />
        ) : (
          <FindingsTab diagnostics={diagnostics.data} spans={spans} onShowSpan={showSpan} />
        )
      ) : tab === 'logs' ? (
        logsQuery.isError ? (
          <div role="alert" className="rounded-lg border border-line bg-danger-wash px-4 py-3 text-danger">
            <p>{copy.logsInTrace.failed}</p>
            <button type="button" className="btn mt-3" onClick={() => void logsQuery.refetch()}>{copy.states.retry}</button>
          </div>
        ) : logsQuery.isPending ? (
          <Spinner />
        ) : (
          <TraceLogsTab logs={logsQuery.data?.logs ?? []} spans={spans} truncated={logsQuery.data?.truncated ?? false} onShowSpan={showSpan} />
        )
      ) : (
      <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <label className="sr-only" htmlFor="span-search">{copy.waterfall.search}</label>
        <input id="span-search" type="search" className="field-sm w-72" placeholder={copy.waterfall.search} value={query} onChange={(e) => setQuery(e.target.value)} />
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={errorsOnly} onChange={(e) => setErrorsOnly(e.target.checked)} />
          {copy.waterfall.errorsOnly}
        </label>
        {allParents.length > 0 && !filtering && (
          <div className="ml-auto flex gap-1">
            <button type="button" className="btn btn-quiet h-8" onClick={() => setCollapsed(new Set())}>{copy.waterfall.expandAll}</button>
            <button type="button" className="btn btn-quiet h-8" onClick={() => setCollapsed(new Set(allParents))}>{copy.waterfall.collapseAll}</button>
          </div>
        )}
      </div>

      <div className={`grid gap-4 ${selected ? 'xl:grid-cols-[minmax(0,1fr)_26rem]' : ''}`}>
        <div className="min-w-0">
          {rows.length === 0 ? (
            <EmptyState title={copy.waterfall.noMatches}>{' '}</EmptyState>
          ) : (
            <Waterfall
              rows={rows}
              totalNs={totalNs}
              colors={colors}
              active={active}
              selectedSpanId={selected?.spanId ?? null}
              onActivate={setActive}
              onSelect={(id) => select(id)}
              onToggle={toggle}
              onClose={() => select(null)}
              logInfo={grouped.info}
              originIds={origins}
            />
          )}
        </div>
        {selected && (
          <div className="xl:sticky xl:top-20 xl:self-start">
            <SpanDetails span={selected} traceStartIso={data.startTime} onClose={() => select(null)} logs={selectedLogs} />
          </div>
        )}
      </div>
      </>
      )}
      </div>
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-soft">{label}</dt>
      <dd className="num mt-0.5 font-medium">{children}</dd>
    </div>
  );
}

function Note({ tone, children }: { tone: 'warn'; children: React.ReactNode }) {
  return <div role="note" className={`mb-4 rounded-lg border border-line px-4 py-3 text-sm ${tone === 'warn' ? 'bg-warn-wash text-warn' : ''}`}>{children}</div>;
}
