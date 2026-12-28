import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { Metrics } from '../../api/schemas';
import { useCurrentProject } from '../../app/ProjectContext';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { NewSinceNote } from '../../components/NewSinceNote';
import { EmptyState, ErrorNotice, PageTitle, Spinner } from '../../components/ui';
import { copy } from '../../copy';
import { formatDuration } from '../../lib/format';
import { RANGES } from '../../lib/filters';
import { Chart, type ChartMarker } from './Chart';
import { parsePerf, perfToSearch, durationLabel, RangeSelect, ServiceSelect, shortTime, useAnchor, windowQuery } from './shared';
import { RetentionNote } from '../../components/RetentionNote';
import { useDeploymentMarkers } from '../deployments/useDeploymentMarkers';
import { useCurrentAnomalies } from '../anomalies/useCurrentAnomalies';
import { UnusualNow } from '../anomalies/UnusualNow';

export const pct = (rate: number) => `${(rate * 100).toFixed(rate > 0 && rate < 0.1 ? 1 : 0)}%`;
const count = (n: number) => Math.round(n).toLocaleString();

export function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="panel px-4 py-3">
      <dt className="text-sm text-soft">{label}</dt>
      <dd className="num mt-1 text-xl font-semibold">{value}</dd>
      {sub && <dd className="text-sm text-soft">{sub}</dd>}
    </div>
  );
}

export function MetricsPage() {
  const project = useCurrentProject();
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const m = useMemo(() => parsePerf(params), [params]);
  const [refreshes, setRefreshes] = useState(0);
  const anchor = useAnchor(`${perfToSearch(m).toString()}#${refreshes}`);
  const query = useMemo(() => windowQuery(m.range, anchor, { service: m.service, endpoint: m.endpoint }), [m, anchor]);
  const metrics = useQuery({
    queryKey: keys.metrics(project.id, query.toString()),
    queryFn: ({ signal }) => api.metrics(project.id, query, signal),
  });
  const facetQuery = useMemo(() => windowQuery(m.range, anchor), [m.range, anchor]);
  const facets = useQuery({
    queryKey: keys.facets(project.id, `metrics:${facetQuery.toString()}`),
    queryFn: ({ signal }) => api.facets(project.id, facetQuery, signal),
    staleTime: 60_000,
  });
  const set = (patch: Partial<typeof m>) => setParams(perfToSearch({ ...m, ...patch }), { replace: true });
  const d = metrics.data;
  const markers = useDeploymentMarkers(project.id, d?.from, d?.to, m.service);
  const unusual = useCurrentAnomalies(project.id);
  const spanMs = RANGES.find((r) => r.id === m.range)?.ms ?? 3_600_000;
  const label = (iso: string) => shortTime(iso, spanMs);
  const endpointsLink = `/p/${project.id}/endpoints${m.range !== '1h' || m.service ? `?${perfToSearch({ range: m.range, service: m.service })}` : ''}`;

  return (
    <div>
      <PageTitle title={copy.metrics.title} subtitle={copy.metrics.subtitle} />
      <NewSinceNote kind="metrics" onRefresh={() => setRefreshes((n) => n + 1)} />
      <UnusualNow projectId={project.id} current={unusual?.current} hours={unusual?.settings.baselineHours ?? 24} service={m.service} />
      <div className="panel mb-5 flex flex-wrap items-center gap-2 p-3">
        <RangeSelect id="metrics-range" value={m.range} onChange={(range) => set({ range })} />
        <ServiceSelect id="metrics-service" value={m.service} services={facets.data?.services ?? []} onChange={(service) => set({ service })} />
        {m.endpoint && (
          <span className="chip chip-accent">
            {copy.metrics.endpointLabel}: {m.endpoint}
            <button type="button" className="ml-2 underline" onClick={() => set({ endpoint: undefined })}>Clear</button>
          </span>
        )}
        <Link className="btn btn-quiet ml-auto" to={endpointsLink}>{copy.metrics.seeEndpoints}</Link>
      </div>

      {metrics.isPending ? (
        <Spinner label={copy.metrics.loading} />
      ) : metrics.isError ? (
        <div>
          <p className="mb-2 font-medium">{copy.metrics.failed}</p>
          <ErrorNotice error={metrics.error} onRetry={() => void metrics.refetch()} />
        </div>
      ) : !d ? null : (
        <>
          {d.sampled && <p role="note" className="mb-3 rounded-lg border border-line bg-warn-wash px-4 py-3 text-sm text-warn">{copy.perf.sampled}</p>}
          {d.tracesWithoutRoot > 0 && <p className="hint mb-3">{copy.perf.noRoot(d.tracesWithoutRoot)}</p>}
          {d.totals.requests === 0 ? (
            <EmptyState title={copy.metrics.emptyTitle}>{copy.metrics.emptyBody}<RetentionNote from={d.from} /></EmptyState>
          ) : (
            <>
              <dl className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
                <Tile label={copy.perf.requests} value={count(d.totals.requests)} />
                <Tile label={copy.perf.failed} value={pct(d.totals.errorRate)} sub={copy.perf.failedCount(d.totals.failed, d.totals.errorRate)} />
                <Tile label={copy.perf.typical} value={formatDuration(d.totals.p50Ns)} />
                <Tile label={copy.perf.slowEnd} value={formatDuration(d.totals.p95Ns)} sub={`${copy.perf.slowest}: ${formatDuration(d.totals.p99Ns)}`} />
              </dl>
              <Charts d={d} label={label} markers={markers} />
              <p className="hint">{copy.metrics.each(d.bucketSeconds)}</p>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Charts({ d, label, markers }: { d: Metrics; label: (iso: string) => string; markers: ChartMarker[] }) {
  const times = d.series.map((p) => p.time);
  const maxRate = Math.max(...d.series.map((p) => p.errorRate));
  return (
    <>
      <Chart
        title={copy.metrics.chartRequests}
        kind="bars"
        times={times}
        series={[{ name: copy.perf.requests, values: d.series.map((p) => p.requests) }]}
        format={count}
        label={label}
        markers={markers}
        summary={`${copy.perf.requestCount(d.totals.requests)}; the busiest point had ${count(Math.max(...d.series.map((p) => p.requests)))}.`}
      />
      <Chart
        title={copy.metrics.chartErrors}
        kind="lines"
        times={times}
        series={[{ name: copy.perf.errorRate, values: d.series.map((p) => p.errorRate), color: 'var(--danger)' }]}
        format={pct}
        label={label}
        markers={markers}
        summary={`${copy.perf.failedCount(d.totals.failed, d.totals.errorRate)}; the worst point was ${pct(maxRate)}.`}
      />
      <Chart
        title={copy.metrics.chartLatency}
        kind="lines"
        times={times}
        series={[
          { name: copy.perf.typical, values: d.series.map((p) => p.p50Ns) },
          { name: copy.perf.slowEnd, values: d.series.map((p) => p.p95Ns), dash: '7 4' },
          { name: copy.perf.slowest, values: d.series.map((p) => p.p99Ns), dash: '2 3' },
        ]}
        format={(n) => durationLabel(n, formatDuration)}
        label={label}
        markers={markers}
        summary={`Typical ${formatDuration(d.totals.p50Ns)}, slow end ${formatDuration(d.totals.p95Ns)}, slowest ${formatDuration(d.totals.p99Ns)}.`}
      />
    </>
  );
}
