import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { ExampleTrace } from '../../api/schemas';
import { useCurrentProject } from '../../app/ProjectContext';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { EmptyState, ErrorNotice, PageTitle, Spinner } from '../../components/ui';
import { copy } from '../../copy';
import { RANGES } from '../../lib/filters';
import { formatDuration, formatTime } from '../../lib/format';
import { Chart } from './Chart';
import { pct, Tile } from './MetricsPage';
import { parsePerf, perfToSearch, durationLabel, RangeSelect, shortTime, useAnchor, windowQuery } from './shared';
import { useDeploymentMarkers } from '../deployments/useDeploymentMarkers';

const count = (n: number) => Math.round(n).toLocaleString();

export function EndpointDetailPage() {
  const project = useCurrentProject();
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const m = useMemo(() => parsePerf(params), [params]);
  const anchor = useAnchor(perfToSearch(m).toString());
  const ready = Boolean(m.service && m.endpoint);
  const query = useMemo(() => windowQuery(m.range, anchor, { service: m.service, endpoint: m.endpoint }), [m, anchor]);
  const q = useQuery({
    queryKey: keys.endpointDetail(project.id, query.toString()),
    queryFn: ({ signal }) => api.endpointDetail(project.id, query, signal),
    enabled: ready,
  });
  const back = `/p/${project.id}/endpoints${m.range !== '1h' ? `?range=${m.range}` : ''}`;
  const spanMs = RANGES.find((r) => r.id === m.range)?.ms ?? 3_600_000;
  const label = (iso: string) => shortTime(iso, spanMs);
  const d = q.data;
  const markers = useDeploymentMarkers(project.id, d?.from, d?.to, m.service);

  return (
    <div>
      <Link className="text-sm text-accent hover:underline" to={back}>← {copy.endpointDetail.back}</Link>
      <PageTitle title={m.endpoint ?? copy.endpoints.title} subtitle={m.service} />
      {!ready ? (
        <EmptyState title={copy.endpointDetail.missing}>{copy.endpoints.namesNote}</EmptyState>
      ) : (
        <>
          <div className="panel mb-5 flex flex-wrap items-center gap-2 p-3">
            <RangeSelect id="ed-range" value={m.range} onChange={(range) => setParams(perfToSearch({ ...m, range }), { replace: true })} />
          </div>
          {q.isPending ? (
            <Spinner label={copy.endpointDetail.loading} />
          ) : q.isError ? (
            <div>
              <p className="mb-2 font-medium">{copy.endpointDetail.failed}</p>
              <ErrorNotice error={q.error} onRetry={() => void q.refetch()} />
            </div>
          ) : !d ? null : d.totals.requests === 0 ? (
            <EmptyState title={copy.metrics.emptyTitle}>{copy.metrics.emptyBody}</EmptyState>
          ) : (
            <>
              {d.sampled && <p role="note" className="mb-3 rounded-lg border border-line bg-warn-wash px-4 py-3 text-sm text-warn">{copy.perf.sampled}</p>}
              <dl className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
                <Tile label={copy.perf.requests} value={count(d.totals.requests)} />
                <Tile label={copy.perf.failed} value={pct(d.totals.errorRate)} sub={copy.perf.failedCount(d.totals.failed, d.totals.errorRate)} />
                <Tile label={copy.perf.typical} value={formatDuration(d.totals.p50Ns)} />
                <Tile label={copy.perf.slowEnd} value={formatDuration(d.totals.p95Ns)} sub={`${copy.perf.slowest}: ${formatDuration(d.totals.p99Ns)}`} />
              </dl>
              <Chart
                title={copy.metrics.chartRequests}
                kind="bars"
                times={d.series.map((p) => p.time)}
                markers={markers}
                series={[{ name: copy.perf.requests, values: d.series.map((p) => p.requests) }]}
                format={count}
                label={label}
                summary={`${copy.perf.requestCount(d.totals.requests)}.`}
              />
              <Chart
                title={copy.metrics.chartLatency}
                kind="lines"
                times={d.series.map((p) => p.time)}
                markers={markers}
                series={[
                  { name: copy.perf.typical, values: d.series.map((p) => p.p50Ns) },
                  { name: copy.perf.slowEnd, values: d.series.map((p) => p.p95Ns), dash: '7 4' },
                  { name: copy.perf.slowest, values: d.series.map((p) => p.p99Ns), dash: '2 3' },
                ]}
                format={(n) => durationLabel(n, formatDuration)}
                label={label}
                summary={`Typical ${formatDuration(d.totals.p50Ns)}, slow end ${formatDuration(d.totals.p95Ns)}, slowest ${formatDuration(d.totals.p99Ns)}.`}
              />
              <div className="grid gap-5 md:grid-cols-2">
                <Examples title={copy.endpointDetail.slowestTitle} none={copy.endpointDetail.noSlowest} items={d.slowest} projectId={project.id} />
                <Examples title={copy.endpointDetail.failingTitle} none={copy.endpointDetail.noFailing} items={d.failing} projectId={project.id} />
              </div>
              <section className="panel mt-5 px-4 py-4" aria-labelledby="called-title">
                <h2 id="called-title" className="text-base font-semibold">{copy.endpointDetail.calledTitle}</h2>
                {d.calledServices.length === 0 ? (
                  <p className="mt-2 text-sm text-soft">{copy.endpointDetail.calledNone}</p>
                ) : (
                  <ul className="mt-2 divide-y divide-line text-sm">
                    {d.calledServices.map((c) => (
                      <li key={c.service} className="flex justify-between py-2">
                        <span className="font-medium">{c.service}</span>
                        <span className="num text-soft">{copy.endpointDetail.calls(c.calls)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Examples({ title, none, items, projectId }: { title: string; none: string; items: ExampleTrace[]; projectId: string }) {
  const id = `ex-${title.replace(/\W+/g, '-')}`;
  return (
    <section className="panel px-4 py-4" aria-labelledby={id}>
      <h2 id={id} className="text-base font-semibold">{title}</h2>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-soft">{none}</p>
      ) : (
        <ul className="mt-2 divide-y divide-line text-sm">
          {items.map((t) => (
            <li key={t.traceId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <Link className="font-medium text-accent hover:underline" to={`/p/${projectId}/traces/${t.traceId}`}>{copy.perf.openTrace}</Link>
              <span className="num">{copy.endpointDetail.took(formatDuration(t.durationNs))}</span>
              <time className="num text-soft" dateTime={t.startTime}>{formatTime(t.startTime)}</time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
