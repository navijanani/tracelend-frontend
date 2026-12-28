import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useCurrentProject } from '../../app/ProjectContext';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { EmptyState, ErrorNotice, PageTitle, Spinner } from '../../components/ui';
import { copy } from '../../copy';
import { formatDuration } from '../../lib/format';
import { parsePerf, perfToSearch, RangeSelect, ServiceSelect, useAnchor, windowQuery } from './shared';

const SORTS = [
  ['total', copy.slow.sortTotal],
  ['p95', copy.slow.sortP95],
  ['calls', copy.slow.sortCalls],
] as const;
type Sort = (typeof SORTS)[number][0];

export function SlowQueriesPage() {
  const project = useCurrentProject();
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const m = useMemo(() => parsePerf(params), [params]);
  const sort: Sort = SORTS.find(([id]) => id === params.get('sort'))?.[0] ?? 'total';
  const anchor = useAnchor(perfToSearch(m, { sort }).toString());
  const facetQuery = useMemo(() => windowQuery(m.range, anchor), [m.range, anchor]);
  const facets = useQuery({
    queryKey: keys.facets(project.id, `slow:${facetQuery.toString()}`),
    queryFn: ({ signal }) => api.facets(project.id, facetQuery, signal),
    staleTime: 60_000,
  });
  const query = useMemo(() => windowQuery(m.range, anchor, { service: m.service, sort }), [m.range, m.service, anchor, sort]);
  const q = useQuery({
    queryKey: keys.slowQueries(project.id, query.toString()),
    queryFn: ({ signal }) => api.slowQueries(project.id, query, signal),
  });
  const set = (patch: Partial<typeof m> & { sort?: Sort }) => {
    const s = patch.sort ?? sort;
    setParams(perfToSearch({ ...m, ...patch }, { sort: s === 'total' ? undefined : s }), { replace: true });
  };
  const d = q.data;

  return (
    <div>
      <PageTitle title={copy.slow.title} subtitle={copy.slow.subtitle} />
      <p role="note" className="mb-4 rounded-lg border border-line bg-accent-wash px-4 py-3 text-sm">{copy.slow.note}</p>
      <div className="panel mb-5 flex flex-wrap items-center gap-2 p-3">
        <RangeSelect id="sq-range" value={m.range} onChange={(range) => set({ range })} />
        <ServiceSelect id="sq-service" value={m.service} services={facets.data?.services ?? []} onChange={(service) => set({ service })} />
        <label className="sr-only" htmlFor="sq-sort">{copy.slow.sortLabel}</label>
        <select id="sq-sort" className="field-sm" value={sort} onChange={(e) => set({ sort: e.target.value as Sort })}>
          {SORTS.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
        </select>
      </div>
      {q.isPending ? (
        <Spinner label={copy.slow.loading} />
      ) : q.isError ? (
        <div>
          <p className="mb-2 font-medium">{copy.slow.failed}</p>
          <ErrorNotice error={q.error} onRetry={() => void q.refetch()} />
        </div>
      ) : !d ? null : d.statements.length === 0 ? (
        <EmptyState title={copy.slow.emptyTitle}>{copy.slow.emptyBody}</EmptyState>
      ) : (
        <>
          {d.sampled && <p role="note" className="mb-3 rounded-lg border border-line bg-warn-wash px-4 py-3 text-sm text-warn">{copy.perf.sampled}</p>}
          <div className="panel overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{copy.slow.tableLabel}</caption>
              <thead>
                <tr className="text-left text-soft">
                  <th scope="col" className="px-3 py-2 font-medium">{copy.slow.statement}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{copy.slow.calls}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{copy.perf.typical}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{copy.perf.slowEnd}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{copy.perf.totalTime}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{copy.slow.slowestCall}</th>
                </tr>
              </thead>
              <tbody>
                {d.statements.map((s, i) => (
                  <tr key={`${s.system}-${i}-${s.statement ?? 'hidden'}`} className="border-t border-line align-top">
                    <th scope="row" className="px-3 py-2 text-left font-normal">
                      {s.hidden || s.statement === null ? (
                        <>
                          <span className="font-medium">{copy.slow.hidden}</span>
                          <div className="text-soft">{copy.slow.hiddenHint}</div>
                        </>
                      ) : (
                        <code className="block max-w-[44rem] whitespace-pre-wrap break-words font-mono text-[13px]">{s.statement}</code>
                      )}
                      <div className="mt-1 text-soft">{s.system || '–'} · {s.services.join(', ')}</div>
                    </th>
                    <td className="num px-3 py-2">{s.calls.toLocaleString()}{s.failed > 0 && <div className="text-danger">{copy.perf.failedCount(s.failed, s.failed / s.calls)}</div>}</td>
                    <td className="num px-3 py-2">{formatDuration(s.p50Ns)}</td>
                    <td className="num px-3 py-2">{formatDuration(s.p95Ns)}</td>
                    <td className="num px-3 py-2">{formatDuration(s.totalNs)}</td>
                    <td className="px-3 py-2">
                      <span className="num">{formatDuration(s.slowestNs)}</span>
                      <div>
                        <Link className="text-accent hover:underline" to={`/p/${project.id}/traces/${s.slowestTraceId}?span=${s.slowestSpanId}`}>{copy.slow.seeTrace}</Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
