import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { ErrorStatus } from '../../api/schemas';
import { ApiError } from '../../api/errors';
import { useCurrentProject } from '../../app/ProjectContext';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { EmptyState, ErrorNotice, PageTitle, Spinner } from '../../components/ui';
import { copy } from '../../copy';
import { RANGES } from '../../lib/filters';
import { formatDuration, formatTime } from '../../lib/format';
import { Chart } from '../metrics/Chart';
import { shortTime, useAnchor, windowQuery } from '../metrics/shared';
import { errorsToSearch, parseErrors, statusText, timesText, trendText } from './shared';

const count = (n: number) => Math.round(n).toLocaleString();
const fingerprintOk = (v: string | null): v is string => v !== null && /^\d{1,3}\.[0-9a-f]{32}$/.test(v);

export function ErrorDetailPage() {
  const project = useCurrentProject();
  const api = useApi();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const m = useMemo(() => parseErrors(params), [params]);
  const raw = params.get('fingerprint');
  const fingerprint = fingerprintOk(raw) ? raw : null;
  const anchor = useAnchor(errorsToSearch(m).toString() + (fingerprint ?? ''));
  const query = useMemo(() => windowQuery(m.range, anchor, { fingerprint: fingerprint ?? undefined }), [m.range, anchor, fingerprint]);
  const q = useQuery({
    queryKey: keys.errorDetail(project.id, query.toString()),
    queryFn: ({ signal }) => api.errorDetail(project.id, query, signal),
    enabled: fingerprint !== null,
  });
  const change = useMutation({
    mutationFn: (status: ErrorStatus) => api.setErrorStatus(project.id, fingerprint ?? '', status),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['error-detail', project.id] });
      void queryClient.invalidateQueries({ queryKey: ['errors', project.id] });
    },
  });
  const canChange = project.role === 'admin' || project.role === 'owner';
  const back = `/p/${project.id}/errors${errorsToSearch(m).toString() ? `?${errorsToSearch(m)}` : ''}`;
  const spanMs = RANGES.find((r) => r.id === m.range)?.ms ?? 86_400_000;
  const label = (iso: string) => shortTime(iso, spanMs >= 86_400_000 ? 86_400_001 : spanMs); // a day or more: show the date too
  const d = q.data;
  const notFound = q.error instanceof ApiError && q.error.kind === 'not-found';

  return (
    <div>
      <Link className="text-sm text-accent hover:underline" to={back}>← {copy.errorDetail.back}</Link>
      <PageTitle title={d?.title ?? copy.errors.title} subtitle={d?.service} />
      {fingerprint === null ? (
        <EmptyState title={copy.errorDetail.missing}>{copy.errorDetail.missingBody}</EmptyState>
      ) : q.isPending ? (
        <Spinner label={copy.errorDetail.loading} />
      ) : notFound ? (
        <EmptyState title={copy.errorDetail.notFound}>{copy.errorDetail.notFoundBody}</EmptyState>
      ) : q.isError ? (
        <div>
          <p className="mb-2 font-medium">{copy.errorDetail.failed}</p>
          <ErrorNotice error={q.error} onRetry={() => void q.refetch()} />
        </div>
      ) : !d ? null : (
        <>
          {d.sampled && <p role="note" className="mb-3 rounded-lg border border-line bg-warn-wash px-4 py-3 text-sm text-warn">{copy.errors.sampled}</p>}
          <p className="mb-4 text-sm text-soft">
            {timesText(d.occurrences)} · {copy.errors.traces}: {d.traces.toLocaleString()} · {trendText(d.trend, d.occurrences)}
            {d.spanNames.length > 0 && <> · {copy.errorDetail.spanNames}: {d.spanNames.join(', ')}</>}
          </p>
          <section className="panel mb-5 px-4 py-4" aria-labelledby="status-title">
            <h2 id="status-title" className="text-base font-semibold">{copy.errorDetail.statusTitle}</h2>
            <p className="mt-2 text-sm">
              <strong>{statusText[d.statusInfo.status]}</strong>
              {d.statusInfo.cameBack && d.statusInfo.cameBackAt && <> · {copy.errors.cameBack}: {copy.errors.cameBackSince(formatTime(d.statusInfo.cameBackAt))}</>}
              {d.statusInfo.changedAt && <> · <time dateTime={d.statusInfo.changedAt}>{formatTime(d.statusInfo.changedAt)}</time></>}
              {d.statusInfo.changedBy && <> {copy.errorDetail.by(d.statusInfo.changedBy)}</>}
            </p>
            {d.collision ? (
              <p role="note" className="mt-2 text-sm text-soft">{copy.errorDetail.ambiguousBody}</p>
            ) : canChange ? (
              <>
                <div className="mt-3 flex flex-wrap gap-2">
                  {(['open', 'resolved', 'ignored'] as const)
                    .filter((s) => s !== d.statusInfo.storedStatus)
                    .map((s) => (
                      <button key={s} type="button" className="btn" disabled={change.isPending} onClick={() => change.mutate(s)}>
                        {change.isPending && change.variables === s ? copy.errorDetail.saving : s === 'open' ? copy.errorDetail.markOpen : s === 'resolved' ? copy.errorDetail.markResolved : copy.errorDetail.markIgnored}
                      </button>
                    ))}
                </div>
                <p className="hint mt-2">{copy.errorDetail.statusHint}</p>
                {change.isError && (
                  <div className="mt-3">
                    <p className="mb-2 font-medium">{copy.errorDetail.saveFailed}</p>
                    <ErrorNotice error={change.error} />
                  </div>
                )}
              </>
            ) : (
              <p className="hint mt-2">{copy.errorDetail.statusViewer}</p>
            )}
          </section>
          <Chart
            title={copy.errorDetail.chart}
            kind="bars"
            times={d.series.map((p) => p.time)}
            series={[{ name: copy.errors.times, values: d.series.map((p) => p.occurrences) }]}
            format={count}
            label={label}
            summary={`${timesText(d.occurrences)}.`}
          />
          <div className="grid gap-5 md:grid-cols-2">
            <section className="panel px-4 py-4" aria-labelledby="ex-title">
              <h2 id="ex-title" className="text-base font-semibold">{copy.errorDetail.examplesTitle}</h2>
              {d.examples.length === 0 ? (
                <p className="mt-2 text-sm text-soft">{copy.errorDetail.examplesNone}</p>
              ) : (
                <ul className="mt-2 divide-y divide-line text-sm">
                  {d.examples.map((t) => (
                    <li key={`${t.traceId}-${t.spanId}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                      <Link className="font-medium text-accent hover:underline" to={`/p/${project.id}/traces/${t.traceId}?span=${t.spanId}`}>{copy.errorDetail.openTrace}</Link>
                      <time className="num text-soft" dateTime={t.startTime}>{formatTime(t.startTime)}</time>
                      <span className="num text-soft">{formatDuration(t.durationNs)}</span>
                      {t.label === 'most_failures' && <span className="text-soft">{copy.errorDetail.mostFailures} ({copy.errorDetail.inTrace(t.occurrencesInTrace)})</span>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="panel px-4 py-4" aria-labelledby="fr-title">
              <h2 id="fr-title" className="text-base font-semibold">{copy.errorDetail.frames}</h2>
              {d.frames.length === 0 ? (
                <p className="mt-2 text-sm text-soft">{copy.errorDetail.framesNone}</p>
              ) : (
                <>
                  <ol className="mt-2 list-decimal pl-5 text-sm">
                    {d.frames.map((f, i) => <li key={`${f}-${i}`}><code className="break-all font-mono text-[13px]">{f}</code></li>)}
                  </ol>
                  <p className="hint mt-2">{copy.errorDetail.framesNote}</p>
                </>
              )}
            </section>
          </div>
          <section className="panel mt-5 px-4 py-4" aria-labelledby="hi-title">
            <h2 id="hi-title" className="text-base font-semibold">{copy.errorDetail.historyTitle}</h2>
            {d.history.length === 0 ? (
              <p className="mt-2 text-sm text-soft">{copy.errorDetail.historyNone}</p>
            ) : (
              <ul className="mt-2 divide-y divide-line text-sm">
                {d.history.map((h, i) => (
                  <li key={`${h.at}-${i}`} className="flex flex-wrap gap-x-3 py-2">
                    <span>{copy.errorDetail.changed(statusText[h.from], statusText[h.to])}</span>
                    <time className="num text-soft" dateTime={h.at}>{formatTime(h.at)}</time>
                    {h.by && <span className="text-soft">{copy.errorDetail.by(h.by)}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
