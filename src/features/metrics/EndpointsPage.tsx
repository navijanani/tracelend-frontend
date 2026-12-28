import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { EndpointChange, EndpointRow, Endpoints } from '../../api/schemas';
import { useCurrentProject } from '../../app/ProjectContext';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { EmptyState, ErrorNotice, PageTitle, Spinner } from '../../components/ui';
import { copy } from '../../copy';
import { formatDuration } from '../../lib/format';
import { pct } from './MetricsPage';
import { parsePerf, perfToSearch, RangeSelect, ServiceSelect, useAnchor, windowQuery } from './shared';

const SORTS = [
  ['requests', copy.endpoints.sortRequests],
  ['errors', copy.endpoints.sortErrors],
  ['p95', copy.endpoints.sortP95],
  ['total', copy.endpoints.sortTotal],
] as const;
type Sort = (typeof SORTS)[number][0];
const PAGE = 50;

export function changeText(c: EndpointChange): { text: string; arrow: string; tone: 'bad' | 'good' | 'flat' | 'none' }[] {
  if (!c.comparable) return [{ text: copy.endpoints.notEnough, arrow: '', tone: 'none' }];
  const out: { text: string; arrow: string; tone: 'bad' | 'good' | 'flat' | 'none' }[] = [];
  const p = c.p95ChangePercent;
  const before = formatDuration(c.previousP95Ns ?? 0);
  if (p === null || p === undefined || Math.abs(p) < 5) out.push({ text: copy.endpoints.same, arrow: '', tone: 'flat' });
  else if (p > 0) out.push({ text: copy.endpoints.slower(p, before), arrow: copy.endpoints.arrowUp, tone: 'bad' });
  else out.push({ text: copy.endpoints.faster(p, before), arrow: copy.endpoints.arrowDown, tone: 'good' });
  const e = Math.round((c.errorRateChange ?? 0) * 100);
  if (e > 0) out.push({ text: copy.endpoints.moreFailures(e), arrow: copy.endpoints.arrowUp, tone: 'bad' });
  else if (e < 0) out.push({ text: copy.endpoints.fewerFailures(e), arrow: copy.endpoints.arrowDown, tone: 'good' });
  return out;
}

const toneClass = { bad: 'text-danger', good: 'text-accent', flat: 'text-soft', none: 'text-soft' };

export function EndpointsPage() {
  const project = useCurrentProject();
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const m = useMemo(() => parsePerf(params), [params]);
  const sort: Sort = SORTS.find(([id]) => id === params.get('sort'))?.[0] ?? 'requests';
  const filterKey = perfToSearch(m, { sort }).toString();
  const anchor = useAnchor(filterKey);
  const [pages, setPages] = useState(1);
  useEffect(() => setPages(1), [filterKey]);
  const facetQuery = useMemo(() => windowQuery(m.range, anchor), [m.range, anchor]);
  const facets = useQuery({
    queryKey: keys.facets(project.id, `endpoints:${facetQuery.toString()}`),
    queryFn: ({ signal }) => api.facets(project.id, facetQuery, signal),
    staleTime: 60_000,
  });
  const query = useMemo(
    () => windowQuery(m.range, anchor, { service: m.service, sort, limit: String(PAGE * pages) }),
    [m.range, m.service, anchor, sort, pages],
  );
  const q = useQuery({
    queryKey: keys.endpoints(project.id, query.toString()),
    queryFn: ({ signal }) => api.endpoints(project.id, query, signal),
    placeholderData: (prev) => prev,
  });
  const set = (patch: Partial<typeof m> & { sort?: Sort }) =>
    setParams(perfToSearch({ ...m, ...patch }, { sort: (patch.sort ?? sort) === 'requests' ? undefined : (patch.sort ?? sort) }), { replace: true });
  const d = q.data;

  return (
    <div>
      <PageTitle title={copy.endpoints.title} subtitle={copy.endpoints.subtitle} />
      <div className="panel mb-5 flex flex-wrap items-center gap-2 p-3">
        <RangeSelect id="ep-range" value={m.range} onChange={(range) => set({ range })} />
        <ServiceSelect id="ep-service" value={m.service} services={facets.data?.services ?? []} onChange={(service) => set({ service })} />
        <label className="sr-only" htmlFor="ep-sort">{copy.endpoints.sortLabel}</label>
        <select id="ep-sort" className="field-sm" value={sort} onChange={(e) => set({ sort: e.target.value as Sort })}>
          {SORTS.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
        </select>
      </div>
      {q.isPending ? (
        <Spinner label={copy.endpoints.loading} />
      ) : q.isError && !d ? (
        <div>
          <p className="mb-2 font-medium">{copy.endpoints.failed}</p>
          <ErrorNotice error={q.error} onRetry={() => void q.refetch()} />
        </div>
      ) : !d ? null : (
        <Body d={d} projectId={project.id} range={m.range} onMore={() => setPages((n) => n + 1)} loadingMore={q.isFetching} />
      )}
    </div>
  );
}

function Body({ d, projectId, range, onMore, loadingMore }: { d: Endpoints; projectId: string; range: string; onMore: () => void; loadingMore: boolean }) {
  if (d.endpoints.length === 0) return <EmptyState title={copy.endpoints.emptyTitle}>{copy.endpoints.emptyBody}</EmptyState>;
  return (
    <>
      {d.sampled && <p role="note" className="mb-3 rounded-lg border border-line bg-warn-wash px-4 py-3 text-sm text-warn">{copy.perf.sampled}</p>}
      <div className="panel overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">{copy.endpoints.tableLabel}</caption>
          <thead>
            <tr className="text-left text-soft">
              <th scope="col" className="px-3 py-2 font-medium">{copy.endpoints.endpoint}</th>
              <th scope="col" className="px-3 py-2 font-medium">{copy.perf.requests}</th>
              <th scope="col" className="px-3 py-2 font-medium">{copy.perf.errorRate}</th>
              <th scope="col" className="px-3 py-2 font-medium">{copy.perf.typical}</th>
              <th scope="col" className="px-3 py-2 font-medium">{copy.perf.slowEnd}</th>
              <th scope="col" className="px-3 py-2 font-medium">{copy.perf.totalTime}</th>
              <th scope="col" className="px-3 py-2 font-medium">{copy.endpoints.change}</th>
            </tr>
          </thead>
          <tbody>
            {d.endpoints.map((r) => <Row key={`${r.service}\u0000${r.endpoint}`} r={r} projectId={projectId} range={range} />)}
          </tbody>
        </table>
      </div>
      <p className="hint mt-3">{copy.endpoints.namesNote}</p>
      {d.hasMore && (
        <div className="mt-3 text-center">
          <button type="button" className="btn" disabled={loadingMore} onClick={onMore}>{copy.perf.showMore}</button>
        </div>
      )}
    </>
  );
}

function Row({ r, projectId, range }: { r: EndpointRow; projectId: string; range: string }) {
  const search = new URLSearchParams([['service', r.service], ['endpoint', r.endpoint]]);
  if (range !== '1h') search.set('range', range);
  return (
    <tr className="border-t border-line align-top">
      <th scope="row" className="px-3 py-2 text-left font-normal">
        <Link className="font-medium text-accent hover:underline" to={`/p/${projectId}/endpoints/detail?${search}`}>{r.endpoint}</Link>
        <div className="text-soft">{r.service}</div>
      </th>
      <td className="num px-3 py-2">{r.requests.toLocaleString()}</td>
      <td className="num px-3 py-2">{r.failed === 0 ? copy.map.errorRate(0) : `${pct(r.errorRate)} (${r.failed.toLocaleString()})`}</td>
      <td className="num px-3 py-2">{formatDuration(r.p50Ns)}</td>
      <td className="num px-3 py-2">{formatDuration(r.p95Ns)}</td>
      <td className="num px-3 py-2">{formatDuration(r.totalNs)}</td>
      <td className="px-3 py-2">
        {changeText(r.change).map((c) => (
          <div key={c.text} className={toneClass[c.tone]} title={c.tone === 'none' ? copy.endpoints.notEnoughHint : undefined}>
            {c.arrow && <span aria-hidden="true">{c.arrow} </span>}{c.text}
          </div>
        ))}
      </td>
    </tr>
  );
}
