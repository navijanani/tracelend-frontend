import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { MapEdge, MapNode, ServiceMap } from '../../api/schemas';
import { useCurrentProject } from '../../app/ProjectContext';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { EmptyState, ErrorNotice, PageTitle, Spinner } from '../../components/ui';
import { copy } from '../../copy';
import { RANGES, type RangeId } from '../../lib/filters';
import { formatDuration, formatTime } from '../../lib/format';
import { layoutMap, NODE_H, NODE_W } from '../../lib/mapLayout';
import { EdgeExamples } from './EdgeExamples';
import { useCurrentAnomalies } from '../anomalies/useCurrentAnomalies';
import { UnusualNow } from '../anomalies/UnusualNow';

interface MapParams {
  range: RangeId;
  service?: string;
  view: 'graph' | 'table';
}

export function parseMapParams(p: URLSearchParams): MapParams {
  const range = RANGES.find((r) => r.id === p.get('range'))?.id ?? '1h';
  const raw = p.get('service')?.trim();
  const service = raw && raw.length <= 200 ? raw : undefined;
  return { range, service, view: p.get('view') === 'table' ? 'table' : 'graph' };
}

export function mapParamsToSearch(m: MapParams): URLSearchParams {
  const p = new URLSearchParams();
  if (m.range !== '1h') p.set('range', m.range);
  if (m.service) p.set('service', m.service);
  if (m.view === 'table') p.set('view', 'table');
  return p;
}

export function toMapQuery(m: MapParams, anchor: number): URLSearchParams {
  const range = RANGES.find((r) => r.id === m.range) ?? RANGES[1];
  const q = new URLSearchParams();
  q.set('from', new Date(anchor - range.ms).toISOString());
  q.set('to', new Date(anchor).toISOString());
  if (m.service) q.set('service', m.service);
  return q;
}

type SortKey = 'caller' | 'callee' | 'calls' | 'errorRate' | 'p50' | 'p95' | 'total';

export function MapPage() {
  const project = useCurrentProject();
  const api = useApi();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const m = useMemo(() => parseMapParams(params), [params]);
  const filterKey = mapParamsToSearch({ ...m, view: 'graph' }).toString();
  const [anchorState, setAnchorState] = useState(() => ({ key: filterKey, at: Date.now() }));
  let anchor = anchorState.at;
  if (anchorState.key !== filterKey) {
    anchor = Date.now();
    setAnchorState({ key: filterKey, at: anchor });
  }
  const [selected, setSelected] = useState<{ caller: string; callee: string } | null>(null);
  const anomalies = useCurrentAnomalies(project.id);
  const unusual = new Set((anomalies?.current ?? []).map((a) => a.service));

  const query = useMemo(() => toMapQuery(m, anchor), [m, anchor]);
  const map = useQuery({
    queryKey: keys.serviceMap(project.id, query.toString()),
    queryFn: ({ signal }) => api.serviceMap(project.id, query, signal),
  });

  const facetQuery = useMemo(() => {
    const q = toMapQuery({ range: m.range, view: 'graph' }, anchor);
    return q;
  }, [m.range, anchor]);
  const facets = useQuery({
    queryKey: keys.facets(project.id, `map:${facetQuery.toString()}`),
    queryFn: ({ signal }) => api.facets(project.id, facetQuery, signal),
    staleTime: 60_000,
  });

  const set = (patch: Partial<MapParams>) => {
    setSelected(null);
    setParams(mapParamsToSearch({ ...m, ...patch }), { replace: true });
  };
  const services = facets.data?.services ?? [];
  const options = m.service && !services.some((s) => s.name === m.service) ? [{ name: m.service }, ...services] : services;

  const goToTraces = (service: string) => {
    const p = new URLSearchParams();
    p.set('service', service);
    if (m.range !== '1h') p.set('range', m.range);
    navigate(`/p/${project.id}/traces?${p.toString()}`);
  };

  const data = map.data;
  return (
    <div>
      <PageTitle title={copy.map.title} subtitle={copy.map.subtitle} />
      <UnusualNow projectId={project.id} current={anomalies?.current} hours={anomalies?.settings.baselineHours ?? 24} service={m.service} />
      <div className="panel mb-5 flex flex-wrap items-center gap-2 p-3">
        <label className="sr-only" htmlFor="map-range">{copy.map.rangeLabel}</label>
        <select id="map-range" className="field-sm" value={m.range} onChange={(e) => set({ range: e.target.value as RangeId })}>
          {RANGES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
        </select>
        <label className="sr-only" htmlFor="map-service">{copy.map.serviceLabel}</label>
        <select id="map-service" className="field-sm max-w-[14rem]" value={m.service ?? ''} onChange={(e) => set({ service: e.target.value || undefined })}>
          <option value="">{copy.map.allServices}</option>
          {options.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
        </select>
        <div role="group" aria-label="View" className="ml-auto inline-flex overflow-hidden rounded-md border border-line">
          {(['graph', 'table'] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={m.view === v}
              className={`px-3 py-1.5 text-sm font-medium ${m.view === v ? 'bg-accent-wash text-ink' : 'text-soft hover:text-ink'}`}
              onClick={() => set({ view: v })}
            >
              {v === 'graph' ? copy.map.viewGraph : copy.map.viewTable}
            </button>
          ))}
        </div>
      </div>

      {map.isPending ? (
        <Spinner label={copy.map.loading} />
      ) : map.isError ? (
        <div>
          <p className="mb-2 font-medium">{copy.map.failed}</p>
          <ErrorNotice error={map.error} onRetry={() => void map.refetch()} />
        </div>
      ) : !data ? null : (
        <>
          {data.sampled && <p role="note" className="mb-3 rounded-lg border border-line bg-warn-wash px-4 py-3 text-sm text-warn">{copy.map.sampled}</p>}
          {data.unknownCallerCount > 0 && <p className="hint mb-3">{copy.map.unknownCallers(data.unknownCallerCount)}</p>}
          {data.edges.length === 0 && data.nodes.length === 0 ? (
            <EmptyState title={copy.map.emptyTitle}>{copy.map.emptyBody}</EmptyState>
          ) : data.edges.length === 0 ? (
            <>
              <EmptyState title={copy.map.emptyTitle}>{copy.map.emptyBody}</EmptyState>
              <p className="hint text-center">{copy.map.onlyServices}</p>
              <ServiceChips nodes={data.nodes} unusual={unusual} onPick={goToTraces} />
            </>
          ) : m.view === 'table' ? (
            <EdgeTable edges={data.edges} onPick={(e) => setSelected({ caller: e.caller, callee: e.callee })} selected={selected} />
          ) : (
            <Graph data={data} unusual={unusual} onNode={goToTraces} onEdge={(e) => setSelected({ caller: e.caller, callee: e.callee })} selected={selected} />
          )}
          {selected && (
            <EdgeExamples projectId={project.id} caller={selected.caller} callee={selected.callee} from={data.from} to={data.to} onClose={() => setSelected(null)} />
          )}
          <p className="hint mt-4">{copy.map.period(formatTime(data.from), formatTime(data.to))}</p>
        </>
      )}
    </div>
  );
}

function ServiceChips({ nodes, unusual, onPick }: { nodes: MapNode[]; unusual: Set<string>; onPick: (s: string) => void }) {
  return (
    <ul className="mt-4 flex flex-wrap justify-center gap-2">
      {nodes.map((n) => (
        <li key={n.service}>
          <button type="button" className="btn" onClick={() => onPick(n.service)}>
            {n.service}
            {unusual.has(n.service) && <span className="ml-2 rounded bg-warn-wash px-1.5 py-0.5 text-xs font-semibold text-warn" data-testid="node-unusual">{copy.anomalies.nodeBadge}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Graph({ data, unusual, onNode, onEdge, selected }: {
  data: ServiceMap;
  unusual: Set<string>;
  onNode: (service: string) => void;
  onEdge: (edge: MapEdge) => void;
  selected: { caller: string; callee: string } | null;
}) {
  const layout = useMemo(() => layoutMap(data.nodes.map((n) => n.service), data.edges), [data]);
  const stats = new Map(data.nodes.map((n) => [n.service, n]));
  const edgeBy = new Map(data.edges.map((e) => [`${e.caller}\u0000${e.callee}`, e]));
  const maxCalls = Math.max(1, ...data.edges.map((e) => e.calls));
  return (
    <div>
      {layout.hasCycle && <p className="hint mb-2">{copy.map.cycleNote}</p>}
      <div className="panel overflow-auto p-2">
        <svg width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} role="group" aria-label={copy.map.graphLabel} className="mx-auto block max-w-none">
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0 1l9 4-9 4z" fill="currentColor" />
            </marker>
          </defs>
          {layout.edges.map((pe) => {
            const e = edgeBy.get(`${pe.caller}\u0000${pe.callee}`);
            if (!e) return null;
            const failing = e.failedCalls > 0;
            const isSelected = selected?.caller === e.caller && selected?.callee === e.callee;
            const width = 1.5 + 3 * (Math.log(e.calls + 1) / Math.log(maxCalls + 1));
            const label = `${copy.map.calls(e.calls)}${failing ? `, ${copy.map.errorRate(e.errorRate)}` : ''}`;
            return (
              <g
                key={`${e.caller}->${e.callee}`}
                role="button"
                tabIndex={0}
                aria-label={`${copy.map.edgeButton(e.caller, e.callee)}. ${label}. ${copy.map.p50}: ${formatDuration(e.p50DurationNs)}`}
                className="cursor-pointer outline-none focus-visible:[&_.edge-line]:stroke-[var(--accent)]"
                style={{ color: failing ? 'var(--danger)' : 'var(--ink-soft)' }}
                onClick={() => onEdge(e)}
                onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onEdge(e); } }}
              >
                <path d={pe.path} fill="none" stroke="transparent" strokeWidth={16} />
                <path
                  className="edge-line"
                  d={pe.path}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={isSelected ? width + 1.5 : width}
                  strokeDasharray={failing ? '6 3' : undefined}
                  markerEnd="url(#arrow)"
                />
                <text x={pe.labelX} y={pe.labelY} textAnchor="middle" fontSize={11} fill="var(--ink)" stroke="var(--surface)" strokeWidth={3} paintOrder="stroke">
                  {label}
                </text>
              </g>
            );
          })}
          {layout.nodes.map((n) => {
            const s = stats.get(n.service);
            const failing = !!s && s.failedSpans > 0;
            const odd = unusual.has(n.service);
            return (
              <g
                key={n.service}
                role="button"
                tabIndex={0}
                aria-label={`${copy.map.nodeButton(n.service)}. ${s ? `${copy.map.errorRate(s.errorRate)}. ${copy.map.p95}: ${formatDuration(s.p95DurationNs)}` : ''}${odd ? `. ${copy.anomalies.nodeLabel}` : ''}`}
                className="cursor-pointer outline-none focus-visible:[&_rect]:stroke-[var(--accent)] focus-visible:[&_rect]:stroke-[3]"
                transform={`translate(${n.x} ${n.y})`}
                onClick={() => onNode(n.service)}
                onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onNode(n.service); } }}
              >
                <rect width={NODE_W} height={NODE_H} rx={8} fill="var(--surface)" stroke={failing ? 'var(--danger)' : odd ? 'var(--warn)' : 'var(--line)'} strokeWidth={failing || odd ? 2 : 1.5} strokeDasharray={odd ? '6 3' : undefined} />
                {odd && (
                  <text x={NODE_W - (failing ? 28 : 10)} y={18} textAnchor="end" fontSize={11} fontWeight={600} fill="var(--warn)" data-testid="node-unusual" aria-hidden="true">
                    {copy.anomalies.nodeBadge}
                  </text>
                )}
                <text x={12} y={24} fontSize={14} fontWeight={600} fill="var(--ink)">{truncate(n.service, 22)}</text>
                <text x={12} y={44} fontSize={11.5} fill="var(--ink-soft)">
                  {s ? `${s.spanCount.toLocaleString()} spans · ${copy.map.errorRate(s.errorRate)}` : ''}
                </text>
                {failing && (
                  <g transform={`translate(${NODE_W - 22} 8)`} fill="none" stroke="var(--danger)" strokeWidth={1.8} aria-hidden="true">
                    <circle cx={7} cy={7} r={5.5} />
                    <path d="M7 4v3.5M7 9.6v.1" strokeLinecap="round" />
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function EdgeTable({ edges, onPick, selected }: {
  edges: MapEdge[];
  onPick: (e: MapEdge) => void;
  selected: { caller: string; callee: string } | null;
}) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'calls', desc: true });
  const value = (e: MapEdge, k: SortKey): string | number =>
    ({ caller: e.caller, callee: e.callee, calls: e.calls, errorRate: e.errorRate, p50: e.p50DurationNs, p95: e.p95DurationNs, total: e.totalDurationNs })[k];
  const rows = [...edges].sort((a, b) => {
    const x = value(a, sort.key);
    const y = value(b, sort.key);
    const c = typeof x === 'string' ? x.localeCompare(String(y)) : Number(x) - Number(y);
    return (sort.desc ? -c : c) || a.caller.localeCompare(b.caller) || a.callee.localeCompare(b.callee);
  });
  const header = (key: SortKey, label: string, numeric = false) => (
    <th scope="col" aria-sort={sort.key === key ? (sort.desc ? 'descending' : 'ascending') : 'none'} className={`px-3 py-2 font-medium ${numeric ? 'text-right' : 'text-left'}`}>
      <button type="button" className="inline-flex items-center gap-1 hover:text-ink" onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : key !== 'caller' && key !== 'callee' }))}>
        {label}
        <span aria-hidden="true">{sort.key === key ? (sort.desc ? '↓' : '↑') : ''}</span>
      </button>
    </th>
  );
  return (
    <div className="panel overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{copy.map.tableLabel}</caption>
        <thead className="bg-sunken text-xs text-soft">
          <tr>
            {header('caller', copy.map.caller)}
            {header('callee', copy.map.callee)}
            {header('calls', copy.map.callsHeader, true)}
            {header('errorRate', copy.map.failedLabel, true)}
            {header('p50', copy.map.p50, true)}
            {header('p95', copy.map.p95, true)}
            {header('total', copy.map.total, true)}
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => {
            const isSelected = selected?.caller === e.caller && selected?.callee === e.callee;
            return (
              <tr key={`${e.caller}->${e.callee}`} className={`border-t border-line ${isSelected ? 'bg-accent-wash' : ''}`}>
                <td className="px-3 py-2 font-medium">{e.caller}</td>
                <td className="px-3 py-2 font-medium">{e.callee}</td>
                <td className="num px-3 py-2 text-right">{e.calls.toLocaleString()}</td>
                <td className={`num px-3 py-2 text-right ${e.failedCalls > 0 ? 'text-danger' : ''}`}>{copy.map.errorRate(e.errorRate)}</td>
                <td className="num px-3 py-2 text-right">{formatDuration(e.p50DurationNs)}</td>
                <td className="num px-3 py-2 text-right">{formatDuration(e.p95DurationNs)}</td>
                <td className="num px-3 py-2 text-right">{formatDuration(e.totalDurationNs)}</td>
                <td className="px-3 py-2 text-right">
                  <button type="button" className="font-medium text-accent hover:underline" aria-label={copy.map.edgeButton(e.caller, e.callee)} onClick={() => onPick(e)}>
                    {copy.map.showExamples}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

