import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { Deployment, ImpactWindow } from '../../api/schemas';
import { useCurrentProject } from '../../app/ProjectContext';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { EmptyState, ErrorNotice, PageTitle, Spinner } from '../../components/ui';
import { copy } from '../../copy';
import { formatDuration, formatTime } from '../../lib/format';
import { RANGES, rangeLabel } from './ranges';

const t = copy.deployments;

/** Deployments (M11b): each release with what changed around it, in words. */
export function DeploymentsPage() {
  const project = useCurrentProject();
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const service = params.get('service') ?? '';
  const range = RANGES.find((r) => r.id === params.get('range')) ?? RANGES[1]!;
  const facets = useQuery({ queryKey: ['deployment-services', project.id], queryFn: ({ signal }) => api.deployments(project.id, { impact: false, limit: 200, from: new Date(Date.now() - 31 * 86_400_000).toISOString() }, signal) });
  const services = [...new Set((facets.data?.deployments ?? []).map((d) => d.service))].sort();
  const q = useInfiniteQuery({
    queryKey: keys.deployments(project.id, { list: true, service, range: range.id }),
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => api.deployments(project.id, { from: new Date(Date.now() - range.ms).toISOString(), service: service || undefined, limit: 20, offset: pageParam }, signal),
    getNextPageParam: (last) => (last.hasMore ? last.offset + last.deployments.length : undefined),
  });
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    setParams(next, { replace: true });
  };
  const rows = q.data?.pages.flatMap((p) => p.deployments) ?? [];
  const minutes = q.data?.pages[0]?.compareMinutes ?? 30;

  return (
    <div>
      <PageTitle title={t.title} subtitle={t.subtitle} />
      <div className="mb-6 flex flex-wrap items-end gap-4">
        <div>
          <label htmlFor="dep-service" className="label">{t.service}</label>
          <select id="dep-service" className="field w-56" value={service} onChange={(e) => set('service', e.target.value)}>
            <option value="">{t.allServices}</option>
            {services.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="dep-range" className="label">{t.period}</label>
          <select id="dep-range" className="field w-40" value={range.id} onChange={(e) => set('range', e.target.value)}>
            {RANGES.map((r) => <option key={r.id} value={r.id}>{rangeLabel(r.id)}</option>)}
          </select>
        </div>
      </div>
      {q.isPending ? <Spinner /> : q.isError ? <ErrorNotice error={q.error} onRetry={() => void q.refetch()} /> : rows.length === 0 ? (
        <EmptyState title={t.empty}>{t.emptyHelp}</EmptyState>
      ) : (
        <>
          <p className="hint mb-3">{t.beforeAfter(minutes)}</p>
          <ul className="space-y-3">{rows.map((d) => <Row key={d.id} d={d} minutes={minutes} />)}</ul>
          {q.hasNextPage && (
            <button type="button" className="btn mt-4" onClick={() => void q.fetchNextPage()} disabled={q.isFetchingNextPage}>{t.loadMore}</button>
          )}
        </>
      )}
    </div>
  );
}

const pct = (v: number) => `${v.toLocaleString(undefined, { maximumFractionDigits: 1 })} %`;
const ms = (v: number) => formatDuration(Math.round(v * 1_000_000));

function changes(before: ImpactWindow, after: ImpactWindow | null): string[] {
  if (!after) return [t.noAfterYet];
  if (before.requests === 0 && after.requests === 0) return [t.noTraffic];
  const out: string[] = [];
  if (before.errorRate !== null && after.errorRate !== null) {
    out.push(pct(before.errorRate) === pct(after.errorRate) ? t.errorRateSame(pct(after.errorRate)) : t.errorRate(pct(before.errorRate), pct(after.errorRate)));
  }
  if (before.p95Ms !== null && after.p95Ms !== null) out.push(t.p95(ms(before.p95Ms), ms(after.p95Ms)));
  out.push(t.traffic(before.requests, after.requests));
  if (before.partial || after.partial) out.push(t.partial);
  return out;
}

function Row({ d, minutes }: { d: Deployment; minutes: number }) {
  return (
    <li className="panel p-4" data-testid="deployment">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="font-semibold">{d.service} <span className="font-mono">{d.version}</span></h2>
        {d.environment && <span className="rounded bg-sunken px-2 py-0.5 text-xs text-soft">{d.environment}</span>}
        <time className="text-sm text-soft" dateTime={d.deployedAt}>{formatTime(d.deployedAt)}</time>
      </div>
      <p className="mt-1 text-sm text-soft">
        {[d.reported ? t.reported : null, d.detected ? t.detected : null].filter(Boolean).join(' · ')}
        {d.commit && <> · <span className="font-mono">{t.commit(d.commit)}</span></>}
        {d.url && <> · <a className="font-medium text-accent underline-offset-4 hover:underline" href={d.url} target="_blank" rel="noopener noreferrer nofollow">{t.openRelease}</a></>}
      </p>
      {d.impact && (
        <ul className="mt-2 space-y-0.5 text-sm" data-testid="impact">
          {changes(d.impact.before, d.impact.after).map((line) => <li key={line}>{line}</li>)}
          {d.impact.after && d.impact.afterMinutes < minutes && <li className="text-soft">{t.soFar(d.impact.afterMinutes)}</li>}
        </ul>
      )}
    </li>
  );
}
