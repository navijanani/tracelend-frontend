import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { Anomaly, AnomalyList, AnomalyMetric, AnomalySeries } from '../../api/schemas';
import { useCurrentProject } from '../../app/ProjectContext';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { ErrorNotice, PageTitle, Spinner } from '../../components/ui';
import { copy } from '../../copy';
import { ago, formatTime } from '../../lib/format';
import { useDeploymentMarkers } from '../deployments/useDeploymentMarkers';
import { Chart } from '../metrics/Chart';
import { shortTime } from '../metrics/shared';
import { anomalySentence, metricValue } from './format';

const t = copy.anomalies;
const HOURS = [2, 6, 24];

/** Unusual activity (M11c): what is unusual now, one service's periods against its usual, and the last 7 days. */
export function UnusualPage() {
  const project = useCurrentProject();
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const hours = HOURS.includes(Number(params.get('hours'))) ? Number(params.get('hours')) : 6;
  const list = useInfiniteQuery({
    queryKey: keys.anomalies(project.id, { page: true }),
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => api.anomalies(project.id, { limit: 30, offset: pageParam }, signal),
    getNextPageParam: (last) => (last.hasMore ? last.offset + last.anomalies.length : undefined),
    refetchInterval: 60_000,
  });
  const first = list.data?.pages[0];
  const services = first?.services ?? [];
  const service = params.get('service') ?? services[0]?.service ?? '';
  const endpoint = params.get('endpoint') ?? '';
  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v); else next.delete(k);
    }
    setParams(next, { replace: true });
  };
  const look = (a: Anomaly) => set({ service: a.service, endpoint: a.endpoint ?? '' });

  return (
    <div className="space-y-10">
      <PageTitle title={t.title} subtitle={t.subtitle} />
      {list.isPending ? <Spinner /> : list.isError ? <ErrorNotice error={list.error} onRetry={() => void list.refetch()} /> : first && (
        <>
          <section aria-labelledby="now-h">
            <h2 id="now-h" className="display text-2xl">{t.nowTitle}</h2>
            {first.computedTo === null ? <p className="mt-3 text-soft">{t.notChecked}</p> : first.current.length === 0 ? (
              <p className="mt-3 text-soft" data-testid="none-unusual">{t.noneNow}</p>
            ) : (
              <ul className="mt-4 space-y-3">{first.current.map((a) => <AnomalyItem key={a.id} a={a} hours={first.settings.baselineHours} onLook={() => look(a)} />)}</ul>
            )}
          </section>

          <section aria-labelledby="series-h">
            <h2 id="series-h" className="sr-only">{t.panelTitle}</h2>
            {services.length === 0 ? <p className="text-soft" data-testid="no-services">{t.noServices}</p> : (
              <>
                <div className="mb-5 flex flex-wrap items-end gap-4">
                  <div>
                    <label htmlFor="un-service" className="label">{t.service}</label>
                    <select id="un-service" className="field w-56" value={service} onChange={(e) => set({ service: e.target.value, endpoint: '' })}>
                      {!services.some((s) => s.service === service) && <option value={service}>{service}</option>}
                      {services.map((s) => <option key={s.service} value={s.service}>{s.service}{s.unusualNow > 0 ? ` (${t.unusualBadge})` : ''}</option>)}
                    </select>
                  </div>
                  <SeriesPanelFilters projectId={project.id} service={service} endpoint={endpoint} hours={hours} set={set} />
                </div>
                <SeriesPanel projectId={project.id} service={service} endpoint={endpoint || null} hours={hours} settings={first.settings} />
              </>
            )}
          </section>

          <section aria-labelledby="history-h">
            <h2 id="history-h" className="display text-2xl">{t.historyTitle}</h2>
            <History pages={list.data.pages} shownAbove={new Set(first.current.map((a) => a.id))} hours={first.settings.baselineHours} onLook={look} />
            {list.hasNextPage && <button type="button" className="btn mt-4" onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage}>{t.loadMore}</button>}
          </section>

          <p className="hint">{t.how(first.settings)}</p>
        </>
      )}
    </div>
  );
}

function AnomalyItem({ a, hours, onLook }: { a: Anomaly; hours: number; onLook?: () => void }) {
  return (
    <li className="panel p-4" data-testid="anomaly">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded bg-warn-wash px-2 py-0.5 text-xs font-semibold text-warn">{t.unusualBadge}</span>
        <h3 className="font-semibold">{t.scope(a.service, a.endpoint)}</h3>
        <span className="text-sm text-soft">· {t.metric[a.metric]}</span>
      </div>
      <p className="mt-2 text-sm" data-testid="anomaly-sentence">{anomalySentence(a, hours)}</p>
      <p className="mt-1 text-sm text-soft"><time dateTime={a.periodStart}>{t.period(formatTime(a.periodStart))}</time> · {t.requests(a.requests)}</p>
      {onLook && <button type="button" className="btn mt-3 h-8" onClick={onLook}>{t.look}</button>}
    </li>
  );
}

function History({ pages, shownAbove, hours, onLook }: { pages: AnomalyList[]; shownAbove: Set<string>; hours: number; onLook: (a: Anomaly) => void }) {
  // what is unusual now is already listed above
  const rows = pages.flatMap((p) => p.anomalies).filter((a) => !shownAbove.has(a.id));
  if (rows.length === 0) return <p className="mt-3 text-soft">{shownAbove.size > 0 ? t.noneElse : t.noneHistory}</p>;
  return <ul className="mt-4 space-y-3">{rows.map((a) => <AnomalyItem key={a.id} a={a} hours={hours} onLook={() => onLook(a)} />)}</ul>;
}

function useSeries(projectId: string, service: string, endpoint: string | null, hours: number) {
  const api = useApi();
  const q = { service, endpoint: endpoint ?? undefined, hours };
  return useQuery({
    queryKey: keys.anomalySeries(projectId, q),
    queryFn: ({ signal }) => api.anomalySeries(projectId, q, signal),
    enabled: service !== '',
    refetchInterval: 60_000,
  });
}

function SeriesPanelFilters({ projectId, service, endpoint, hours, set }: { projectId: string; service: string; endpoint: string; hours: number; set: (p: Record<string, string>) => void }) {
  // the endpoints come with the service's series (whole service), which the panel also reads: one request
  const whole = useSeries(projectId, service, null, hours);
  const endpoints = whole.data?.endpoints ?? [];
  return (
    <>
      <div>
        <label htmlFor="un-endpoint" className="label">{t.endpoint}</label>
        <select id="un-endpoint" className="field w-64" value={endpoint} onChange={(e) => set({ endpoint: e.target.value })}>
          <option value="">{t.wholeService}</option>
          {endpoint && !endpoints.includes(endpoint) && <option value={endpoint}>{endpoint}</option>}
          {endpoints.map((e) => <option key={e} value={e}>{e}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="un-hours" className="label">{t.show}</label>
        <select id="un-hours" className="field w-40" value={hours} onChange={(e) => set({ hours: e.target.value === '6' ? '' : e.target.value })}>
          {HOURS.map((h) => <option key={h} value={h}>{t.hours(h)}</option>)}
        </select>
      </div>
    </>
  );
}

function SeriesPanel({ projectId, service, endpoint, hours, settings }: { projectId: string; service: string; endpoint: string | null; hours: number; settings: AnomalyList['settings'] }) {
  const s = useSeries(projectId, service, endpoint, hours);
  // a stable window (the periods shown), so the markers' query does not change on every render
  const markers = useDeploymentMarkers(projectId, s.data?.periods[0]?.start, s.data?.computedTo ?? undefined, service);
  if (s.isPending) return <Spinner />;
  if (s.isError) return <ErrorNotice error={s.error} onRetry={() => void s.refetch()} />;
  const d = s.data;
  const scope = t.scope(d.service, d.endpoint);
  const traces = new URLSearchParams({ service: d.service, status: 'error' });
  const metrics = new URLSearchParams({ service: d.service });
  if (d.endpoint) metrics.set('endpoint', d.endpoint);
  return (
    <div className="panel space-y-5 p-5" data-testid="series-panel">
      <h3 className="display text-xl">{scope}</h3>
      {!d.history.enough ? (
        <p data-testid="not-enough">
          {t.notEnough(scope, d.history.needHours)}{' '}
          {d.history.firstSeen && <span className="text-soft">{t.firstSeen(ago(d.history.firstSeen))}</span>}
        </p>
      ) : (
        <ul className="space-y-2">
          <Verdict metric="error_rate" m={d.errorRate} d={d} settings={settings} />
          <Verdict metric="p95" m={d.p95} d={d} settings={settings} />
        </ul>
      )}
      {d.periods.length === 0 ? <p className="text-soft">{t.noPeriods}</p> : (
        <>
          <SeriesChart metric="p95" d={d} hours={hours} markers={markers} />
          <SeriesChart metric="error_rate" d={d} hours={hours} markers={markers} />
          {d.periods.some((p) => p.partial) && <p className="hint">{t.partial}</p>}
        </>
      )}
      <div className="flex flex-wrap gap-4 text-sm">
        <Link className="font-medium text-accent underline-offset-4 hover:underline" to={`/p/${projectId}/traces?${traces.toString()}`}>{t.openTraces}</Link>
        <Link className="font-medium text-accent underline-offset-4 hover:underline" to={`/p/${projectId}/metrics?${metrics.toString()}`}>{t.openMetrics}</Link>
      </div>
    </div>
  );
}

function Verdict({ metric, m, d, settings }: { metric: 'error_rate' | 'p95'; m: AnomalyMetric; d: AnomalySeries; settings: AnomalyList['settings'] }) {
  if (!m.usual) return null;
  const latest = m.latest;
  const requests = d.latest?.requests ?? 0;
  let text: string;
  if (!latest || requests === 0) {
    text = `${t.usualOnly(t.metric[metric] ?? metric, metricValue(metric, m.usual.median), metricValue(metric, m.usual.low), metricValue(metric, m.usual.high), d.history.baselineHours)} ${t.noLatest}`;
  } else {
    text = anomalySentence({ metric, value: latest.value, usual: m.usual.median, usualLow: m.usual.low, usualHigh: m.usual.high }, d.history.baselineHours);
    if (!latest.unusual && requests < settings.minRequests) text += ` ${t.tooFew(requests, settings.minRequests)}`;
  }
  const unusual = latest?.unusual ?? false;
  return (
    <li className="flex flex-wrap items-baseline gap-2" data-testid={`verdict-${metric}`}>
      <span className={`rounded px-2 py-0.5 text-xs font-semibold ${unusual ? 'bg-warn-wash text-warn' : 'bg-sunken text-soft'}`}>{unusual ? t.unusualBadge : t.usualBadge}</span>
      <span className="text-sm">{text}</span>
    </li>
  );
}

function SeriesChart({ metric, d, hours, markers }: { metric: 'error_rate' | 'p95'; d: AnomalySeries; hours: number; markers: { at: string; label: string }[] }) {
  const values = d.periods.map((p) => (metric === 'p95' ? p.p95Ms : p.errorRate));
  const usual = (metric === 'p95' ? d.p95 : d.errorRate).usual;
  const name = metric === 'p95' ? t.chartP95 : t.chartErrors;
  const series = [{ name: t.seriesValue, values }];
  if (usual) series.push({ name: t.seriesUsual, values: values.map(() => usual.median), dash: '6 4' } as typeof series[number]);
  return (
    <Chart
      title={name}
      times={d.periods.map((p) => p.start)}
      series={series}
      kind="lines"
      format={(v) => metricValue(metric, v)}
      label={(iso) => shortTime(iso, hours * 3_600_000)}
      summary={t.chartSummary(t.metric[metric] ?? metric, values.length, usual ? metricValue(metric, usual.median) : '–')}
      yMax={metric === 'error_rate' ? Math.max(1, ...values, usual?.median ?? 0) : undefined}
      markers={markers}
    />
  );
}
