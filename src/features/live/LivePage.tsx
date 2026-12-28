import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCurrentProject } from '../../app/ProjectContext';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { PageTitle } from '../../components/ui';
import { copy } from '../../copy';
import { formatTime } from '../../lib/format';
import { CHART_MINUTES, useLive, useLiveOpen, type Bucket } from '../../live/LiveProvider';
import { Chart } from '../metrics/Chart';
import { useDeploymentMarkers } from '../deployments/useDeploymentMarkers';

const MINUTE = 60_000;
type Catch = { state: 'idle' } | { state: 'refreshing'; loud: boolean } | { state: 'done'; at: number; loud: boolean } | { state: 'failed' };

function fmt(n: number, approximate: boolean) {
  const t = Math.max(0, Math.round(n)).toLocaleString();
  return approximate ? copy.live.atLeast(t) : t;
}

function statusText(s: ReturnType<typeof useLive>['data']['status']): string {
  switch (s.kind) {
    case 'live':
      return copy.live.stateLive;
    case 'reconnecting':
      return copy.live.stateReconnecting(s.inSeconds);
    case 'paused':
      return copy.live.statePaused;
    case 'hidden':
      return copy.live.stateHidden;
    case 'ended':
      return copy.live.ended[s.reason] ?? copy.live.ended.default ?? '';
    default:
      return copy.live.stateConnecting;
  }
}

export function LivePage() {
  const project = useCurrentProject();
  const api = useApi();
  const queryClient = useQueryClient();
  const { data, paused, setPaused, catchUp } = useLive();
  useLiveOpen();
  const [catchState, setCatch] = useState<Catch>({ state: 'idle' });
  const [dismissed, setDismissed] = useState(false);
  const lastEpochs = useRef({ missed: data.missedEpoch, gap: data.gapEpoch, quiet: data.quietGapEpoch });

  const refreshFromData = useCallback(
    async (loud: boolean) => {
      setCatch({ state: 'refreshing', loud });
      setDismissed(false);
      const now = Date.now();
      const iso = (t: number) => new Date(t).toISOString();
      const metricsFrom = Math.max(Math.min(data.openedAt, now - CHART_MINUTES * MINUTE), now - 3 * 3_600_000);
      try {
        const [traces, metrics, errors] = await Promise.all([
          api.searchTraces(project.id, new URLSearchParams({ from: iso(now - CHART_MINUTES * MINUTE), to: iso(now), limit: '20' })),
          api.metrics(project.id, new URLSearchParams({ from: iso(metricsFrom), to: iso(now) })),
          api.errors(project.id, new URLSearchParams({ from: iso(data.openedAt), to: iso(now), limit: '200' })),
        ]);
        const bucketSeconds = metrics.bucketSeconds * 1000;
        const sinceOpen = Math.floor(data.openedAt / bucketSeconds) * bucketSeconds;
        let tracesCount = 0;
        let failedTraces = 0;
        const buckets: Bucket[] = [];
        for (const p of metrics.series) {
          const t = new Date(p.time).getTime();
          if (t >= sinceOpen) {
            tracesCount += p.requests;
            failedTraces += p.failed;
          }
          if (t >= now - CHART_MINUTES * MINUTE) buckets.push({ minute: Math.floor(t / MINUTE) * MINUTE, traces: p.requests, failedTraces: p.failed });
        }
        const failedCalls = errors.errors.reduce((n, g) => n + g.occurrences, 0);
        catchUp({
          newest: traces.traces.map((t) => ({
            traceId: t.traceId,
            service: t.rootService ?? t.firstSpanService ?? '(unnamed)',
            root: t.rootName ?? t.firstSpanName ?? '(unnamed)',
          })),
          buckets,
          traces: tracesCount,
          failedTraces,
          failedSpans: failedCalls,
          exact: !metrics.sampled && !errors.hasMore && !errors.sampled && data.openedAt >= now - 3 * 3_600_000,
        });
        void queryClient.invalidateQueries({ queryKey: ['errors', project.id] });
        setCatch({ state: 'done', at: Date.now(), loud });
      } catch {
        setCatch({ state: 'failed' });
      }
    },
    [api, project.id, data.openedAt, catchUp, queryClient],
  );

  // updates missed, or the stream came back after a gap: refresh from stored data through the existing APIs
  useEffect(() => {
    const last = lastEpochs.current;
    const loud = data.missedEpoch !== last.missed || data.gapEpoch !== last.gap;
    const quiet = data.quietGapEpoch !== last.quiet;
    lastEpochs.current = { missed: data.missedEpoch, gap: data.gapEpoch, quiet: data.quietGapEpoch };
    if (loud || quiet) void refreshFromData(loud);
  }, [data.missedEpoch, data.gapEpoch, data.quietGapEpoch, refreshFromData]);

  const errorsQuery = useQuery({
    queryKey: [...keys.errors(project.id, 'live-panel'), data.totals.errorHints, catchState.state === 'done' ? catchState.at : 0],
    queryFn: ({ signal }) => {
      const now = Date.now();
      return api.errors(
        project.id,
        new URLSearchParams({ from: new Date(now - CHART_MINUTES * MINUTE).toISOString(), to: new Date(now).toISOString(), sort: 'new', limit: '5' }),
        signal,
      );
    },
    staleTime: 0,
  });

  const minutes = useMemo(() => {
    const start = Math.floor(Date.now() / MINUTE) * MINUTE - (CHART_MINUTES - 1) * MINUTE;
    return Array.from({ length: CHART_MINUTES }, (_, i) => start + i * MINUTE);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.buckets, data.totals.traces]);
  const byMinute = new Map(data.buckets.map((b) => [b.minute, b]));
  const times = minutes.map((m) => new Date(m).toISOString());
  const markers = useDeploymentMarkers(project.id, times[0], times.length ? new Date(Date.parse(times[times.length - 1]!) + 60_000).toISOString() : undefined, null, 60_000);
  const traceValues = minutes.map((m) => byMinute.get(m)?.traces ?? 0);
  const failedValues = minutes.map((m) => byMinute.get(m)?.failedTraces ?? 0);
  const total = traceValues.reduce((a, b) => a + b, 0);

  const tiles = {
    traces: data.totals.traces + data.offsets.traces,
    failedTraces: data.totals.failedTraces + data.offsets.failedTraces,
    failedCalls: data.totals.failedSpans + data.offsets.failedSpans,
  };
  const approx = data.approximate || catchState.state === 'refreshing';

  // announce at most every 10 seconds, and only when something changed
  const [announce, setAnnounce] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setAnnounce(copy.live.announce(tiles.traces, tiles.failedCalls)), 10_000);
    return () => clearTimeout(id);
  }, [tiles.traces, tiles.failedCalls]);

  const showNote = catchState.state === 'refreshing' || catchState.state === 'failed' || (catchState.state === 'done' && catchState.loud && !dismissed);

  return (
    <div>
      <PageTitle
        title={copy.live.title}
        subtitle={copy.live.subtitle}
        actions={
          <button type="button" className="btn" onClick={() => setPaused(!paused)} aria-pressed={paused}>
            {paused ? copy.live.resume : copy.live.pause}
          </button>
        }
      />
      <p className="mb-4 text-sm" data-testid="live-state">
        <span className={`mr-2 inline-block h-2 w-2 rounded-full ${data.status.kind === 'live' ? 'bg-accent' : 'bg-soft'}`} aria-hidden="true" />
        {statusText(data.status)}
      </p>

      {showNote && (
        <div role="status" className="mb-4 rounded-lg border border-line bg-warn-wash px-4 py-3 text-sm text-warn" data-testid="missed-note">
          {catchState.state === 'refreshing' && (
            <p>
              <strong>{copy.live.missedTitle}</strong> {copy.live.missedBody}
            </p>
          )}
          {catchState.state === 'done' && <p>{copy.live.caughtUp(formatTime(new Date(catchState.at).toISOString()))}</p>}
          {catchState.state === 'failed' && (
            <p>
              <strong>{copy.live.missedTitle}</strong> {copy.live.catchUpFailed}{' '}
              <button type="button" className="btn btn-quiet" onClick={() => void refreshFromData(true)}>
                {copy.live.tryAgain}
              </button>
            </p>
          )}
          {catchState.state === 'done' && (
            <button type="button" className="btn btn-quiet mt-2" onClick={() => setDismissed(true)}>
              {copy.live.dismiss}
            </button>
          )}
        </div>
      )}
      <div className="sr-only" role="status" aria-live="polite">
        {catchState.state === 'refreshing' && catchState.loud ? copy.live.announceMissed : catchState.state === 'done' && catchState.loud ? copy.live.announceCaughtUp : announce}
      </div>

      <section aria-labelledby="since-title" className="mb-5">
        <h2 id="since-title" className="mb-2 text-base font-semibold">{copy.live.sinceOpened}</h2>
        <dl className="grid gap-3 sm:grid-cols-3">
          {[
            [copy.live.traces, tiles.traces],
            [copy.live.failedTraces, tiles.failedTraces],
            [copy.live.failedCalls, tiles.failedCalls],
          ].map(([label, n]) => (
            <div key={String(label)} className="panel px-4 py-3">
              <dt className="text-sm text-soft">{label}</dt>
              <dd className="num mt-1 text-2xl font-semibold">{fmt(Number(n), approx)}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Chart
        title={copy.live.chartTitle}
        kind="bars"
        times={times}
        markers={markers}
        series={[
          { name: copy.live.seriesTraces, values: traceValues },
          { name: copy.live.seriesFailed, values: failedValues, dash: '6 4' },
        ]}
        format={(n) => Math.round(n).toLocaleString()}
        label={(iso) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
        summary={`${total.toLocaleString()} traces in the last ${CHART_MINUTES} minutes.`}
      />

      <div className="grid gap-5 md:grid-cols-2">
        <section className="panel px-4 py-4" aria-labelledby="newest-title">
          <h2 id="newest-title" className="text-base font-semibold">{copy.live.newestTitle}</h2>
          {data.newest.length === 0 ? (
            <p className="mt-2 text-sm text-soft">{copy.live.newestNone}</p>
          ) : (
            <ul className="mt-2 divide-y divide-line text-sm">
              {data.newest.map((n) => (
                <li key={n.traceId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <Link className="font-medium text-accent hover:underline" to={`/p/${project.id}/traces/${n.traceId}`}>
                    {copy.live.openTrace}
                  </Link>
                  <span className="break-words">{n.root}</span>
                  <span className="text-soft break-words">{n.service}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="panel px-4 py-4" aria-labelledby="errs-title">
          <h2 id="errs-title" className="text-base font-semibold">{copy.live.errorsTitle}</h2>
          {errorsQuery.isError ? (
            <p className="mt-2 text-sm">{copy.live.errorsFailed}</p>
          ) : !errorsQuery.data || errorsQuery.data.errors.length === 0 ? (
            <p className="mt-2 text-sm text-soft">{copy.live.errorsNone}</p>
          ) : (
            <ul className="mt-2 divide-y divide-line text-sm">
              {errorsQuery.data.errors.map((g) => (
                <li key={g.fingerprint} className="py-2">
                  <Link className="whitespace-pre-wrap break-words font-medium text-accent hover:underline" to={`/p/${project.id}/errors/detail?fingerprint=${g.fingerprint}`}>
                    {g.title}
                  </Link>
                  <div className="text-soft">{g.service} · {g.occurrences.toLocaleString()}×</div>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-sm">
            <Link className="text-accent hover:underline" to={`/p/${project.id}/errors`}>{copy.live.seeAllErrors}</Link>
          </p>
        </section>
      </div>
    </div>
  );
}
