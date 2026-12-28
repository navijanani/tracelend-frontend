import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { Incident } from '../../api/schemas';
import { useCurrentProject } from '../../app/ProjectContext';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { ErrorNotice, PageTitle, Spinner } from '../../components/ui';
import { copy } from '../../copy';
import { ago } from '../../lib/format';

const t = copy.incidents;
const FILTERS = ['all', 'open', 'resolved'] as const;
type Filter = (typeof FILTERS)[number];

export const statusBadge: Record<string, string> = {
  open: 'bg-danger-wash text-danger',
  acknowledged: 'bg-warn-wash text-warn',
  resolved: 'bg-sunken text-soft',
};

/** Incidents (M11e): unresolved first, then the most recent. */
export function IncidentsPage() {
  const project = useCurrentProject();
  const api = useApi();
  const qc = useQueryClient();
  const isAdmin = project.role !== 'viewer';
  const [params, setParams] = useSearchParams();
  const raw = params.get('status');
  const status: Filter = FILTERS.includes(raw as Filter) ? (raw as Filter) : 'all';
  const list = useInfiniteQuery({
    queryKey: keys.incidents(project.id, { status }),
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => api.incidents(project.id, { status, limit: 30, offset: pageParam }, signal),
    getNextPageParam: (last) => (last.hasMore ? last.offset + last.incidents.length : undefined),
    refetchInterval: 30_000,
  });
  const toggle = useMutation({
    mutationFn: (on: boolean) => api.setIncidentSettings(project.id, on),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['incidents', project.id] }),
  });
  const first = list.data?.pages[0];
  const rows = list.data?.pages.flatMap((p) => p.incidents) ?? [];
  return (
    <div className="space-y-6">
      <PageTitle title={t.title} subtitle={t.subtitle} />
      {list.isPending ? <Spinner /> : list.isError ? <ErrorNotice error={list.error} onRetry={() => void list.refetch()} /> : first && (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <label htmlFor="inc-status" className="label">{t.filter}</label>
              <select id="inc-status" className="field w-40" value={status} onChange={(e) => setParams(e.target.value === 'all' ? {} : { status: e.target.value }, { replace: true })}>
                {FILTERS.map((f) => <option key={f} value={f}>{t.filters[f]}</option>)}
              </select>
            </div>
            <p className="text-sm text-soft" data-testid="open-count">{t.openCount(first.openCount)}</p>
          </div>
          {rows.length === 0 ? <p className="text-soft" data-testid="no-incidents">{status === 'open' ? t.noneOpen : t.none}</p> : (
            <ul className="space-y-3">{rows.map((i) => <IncidentRow key={i.id} i={i} projectId={project.id} />)}</ul>
          )}
          {list.hasNextPage && <button type="button" className="btn" onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage}>{t.loadMore}</button>}
          <section className="panel p-4" aria-labelledby="inc-settings">
            <h2 id="inc-settings" className="sr-only">{t.fromAnomalies}</h2>
            <label className="flex items-center gap-3 text-sm font-medium">
              <input type="checkbox" checked={first.fromAnomalies} disabled={!isAdmin || toggle.isPending} onChange={(e) => toggle.mutate(e.target.checked)} />
              {t.fromAnomalies}
            </label>
            <p className="hint mt-1">{t.fromAnomaliesHelp}</p>
            {!isAdmin && <p className="hint mt-1">{t.onlyAdmins}</p>}
            {toggle.isError && <ErrorNotice error={toggle.error} />}
          </section>
        </>
      )}
    </div>
  );
}

function IncidentRow({ i, projectId }: { i: Incident; projectId: string }) {
  return (
    <li className="panel p-4" data-testid="incident">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded px-2 py-0.5 text-xs font-semibold ${statusBadge[i.status] ?? ''}`}>{t.status[i.status]}</span>
        <span className="num text-sm text-soft">{t.number(i.number)}</span>
        <h2 className="font-semibold">
          <Link className="text-accent underline-offset-4 hover:underline" to={`/p/${projectId}/incidents/${i.id}`}>{i.title}</Link>
        </h2>
      </div>
      <p className="mt-1 text-sm text-soft">
        {i.service ?? t.wholeProject} · <time dateTime={i.openedAt}>{t.opened(ago(i.openedAt))}</time> · {t.counts(i.alerts, i.firing, i.anomalies)}
        {i.reopened > 0 && <> · {t.reopened(i.reopened)}</>}
      </p>
      {i.deployment && <p className="mt-1 text-sm" data-testid="after-deployment">{t.afterDeployment(i.deployment.minutesBefore, i.deployment.version)}</p>}
    </li>
  );
}
