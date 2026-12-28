import { useState } from 'react';
import type { Facets } from '../../api/schemas';
import { copy } from '../../copy';
import { activeFilterCount, DEFAULT_FILTERS, RANGES, type Filters } from '../../lib/filters';

const toLocalInput = (iso: string | undefined): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const MAX_WINDOW_MS = 7 * 24 * 60 * 60_000;

export function FilterBar({
  filters,
  onChange,
  facets,
  onFindTrace,
}: {
  filters: Filters;
  onChange: (next: Filters) => void;
  facets: Facets | undefined;
  onFindTrace: (id: string) => void;
}) {
  const [more, setMore] = useState(false);
  const [lookup, setLookup] = useState('');
  const [from, setFrom] = useState(toLocalInput(filters.from));
  const [to, setTo] = useState(toLocalInput(filters.to));
  const [rangeError, setRangeError] = useState<string | null>(null);
  const active = activeFilterCount(filters);
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });

  const optional = <K extends keyof Filters>(key: K, value: string, parse: (v: string) => Filters[K]) =>
    set({ [key]: value === '' ? undefined : parse(value) } as Partial<Filters>);

  const number = (value: string) => (/^\d+$/.test(value) ? Number(value) : undefined);

  const applyCustom = () => {
    const f = new Date(from).getTime();
    const t = new Date(to).getTime();
    if (Number.isNaN(f) || Number.isNaN(t) || f >= t || t - f > MAX_WINDOW_MS) {
      setRangeError('Pick a start before the end, no more than 7 days apart.');
      return;
    }
    setRangeError(null);
    set({ range: 'custom', from: new Date(f).toISOString(), to: new Date(t).toISOString() });
  };

  const services = facets?.services ?? [];
  const endpoints = facets?.endpoints ?? [];
  // Keep a currently selected value visible even if the sampled list does not contain it.
  const withSelected = (list: { name: string }[], selected: string | undefined) =>
    selected && !list.some((x) => x.name === selected) ? [{ name: selected }, ...list] : list;

  return (
    <div className="panel mb-5 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="range">Time range</label>
        <select id="range" className="field-sm" value={filters.range} onChange={(e) => {
          const v = e.target.value;
          if (v === 'custom') {
            setFrom(toLocalInput(filters.from ?? new Date(Date.now() - 3_600_000).toISOString()));
            setTo(toLocalInput(filters.to ?? new Date().toISOString()));
            set({ range: 'custom', from: filters.from ?? new Date(Date.now() - 3_600_000).toISOString(), to: filters.to ?? new Date().toISOString() });
          } else {
            onChange({ ...filters, range: v as Filters['range'], from: undefined, to: undefined });
          }
        }}>
          {RANGES.map((r) => (
            <option key={r.id} value={r.id}>{r.label}</option>
          ))}
          <option value="custom">{copy.explorer.customRange}</option>
        </select>

        <label className="sr-only" htmlFor="service">Service</label>
        <select id="service" className="field-sm max-w-[13rem]" value={filters.service ?? ''} onChange={(e) => optional('service', e.target.value, (v) => v)}>
          <option value="">{copy.explorer.allServices}</option>
          {withSelected(services, filters.service).map((s) => (
            <option key={s.name} value={s.name}>{s.name}</option>
          ))}
        </select>

        <label className="sr-only" htmlFor="endpoint">Endpoint</label>
        <select id="endpoint" className="field-sm max-w-[15rem]" value={filters.endpoint ?? ''} onChange={(e) => optional('endpoint', e.target.value, (v) => v)}>
          <option value="">{copy.explorer.allEndpoints}</option>
          {withSelected(endpoints, filters.endpoint).map((s) => (
            <option key={s.name} value={s.name}>{s.name}</option>
          ))}
        </select>

        <label className="sr-only" htmlFor="status">Result</label>
        <select id="status" className="field-sm" value={filters.status ?? ''} onChange={(e) => optional('status', e.target.value, (v) => v as Filters['status'])}>
          <option value="">{copy.explorer.status.any}</option>
          <option value="error">{copy.explorer.status.error}</option>
          <option value="ok">{copy.explorer.status.ok}</option>
        </select>

        <label className="sr-only" htmlFor="sort">Sort</label>
        <select id="sort" className="field-sm" value={filters.sort} onChange={(e) => set({ sort: e.target.value as Filters['sort'] })}>
          <option value="start">{copy.explorer.sort.start}</option>
          <option value="duration">{copy.explorer.sort.duration}</option>
        </select>

        <button type="button" className="btn btn-quiet h-9" aria-expanded={more} onClick={() => setMore((m) => !m)}>
          {copy.explorer.filters}{active > 0 ? ` (${active})` : ''}
        </button>
        {active > 0 && (
          <button type="button" className="btn btn-quiet h-9" onClick={() => onChange({ ...DEFAULT_FILTERS, range: filters.range, from: filters.from, to: filters.to, sort: filters.sort })}>
            {copy.explorer.clear}
          </button>
        )}

        <form
          className="ml-auto"
          onSubmit={(e) => {
            e.preventDefault();
            const id = lookup.trim().toLowerCase();
            if (/^[0-9a-f]{32}$/.test(id)) onFindTrace(id);
          }}
        >
          <label className="sr-only" htmlFor="trace-lookup">Trace ID</label>
          <input id="trace-lookup" className="field-sm w-64 font-mono text-[13px]" placeholder={copy.explorer.searchPlaceholder} value={lookup} onChange={(e) => setLookup(e.target.value)} spellCheck={false} autoComplete="off" />
        </form>
      </div>

      {filters.range === 'custom' && (
        <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-line pt-3">
          <div>
            <label className="mb-1 block text-xs text-soft" htmlFor="from">{copy.explorer.from}</label>
            <input id="from" type="datetime-local" className="field-sm" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-soft" htmlFor="to">{copy.explorer.to}</label>
            <input id="to" type="datetime-local" className="field-sm" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <button type="button" className="btn h-9" onClick={applyCustom}>{copy.explorer.applyRange}</button>
          {rangeError && <p role="alert" className="text-sm text-danger">{rangeError}</p>}
        </div>
      )}

      {more && (
        <div className="mt-3 grid gap-3 border-t border-line pt-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs text-soft" htmlFor="min-ms">{copy.explorer.minDuration}</label>
            <input id="min-ms" inputMode="numeric" className="field-sm w-full" value={filters.minMs ?? ''} onChange={(e) => optional('minMs', e.target.value, number)} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-soft" htmlFor="max-ms">{copy.explorer.maxDuration}</label>
            <input id="max-ms" inputMode="numeric" className="field-sm w-full" value={filters.maxMs ?? ''} onChange={(e) => optional('maxMs', e.target.value, number)} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-soft" htmlFor="http">{copy.explorer.httpStatus}</label>
            <input id="http" inputMode="numeric" placeholder="e.g. 500" className="field-sm w-full" value={filters.httpStatus ?? ''} onChange={(e) => optional('httpStatus', e.target.value, number)} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-soft" htmlFor="root-status">Root status</label>
            <select id="root-status" className="field-sm w-full" value={filters.rootStatus ?? ''} onChange={(e) => optional('rootStatus', e.target.value, (v) => v as Filters['rootStatus'])}>
              <option value="">{copy.explorer.rootStatus.any}</option>
              <option value="error">{copy.explorer.rootStatus.error}</option>
              <option value="ok">{copy.explorer.rootStatus.ok}</option>
              <option value="unset">{copy.explorer.rootStatus.unset}</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-soft" htmlFor="completeness">Completeness</label>
            <select id="completeness" className="field-sm w-full" value={filters.completeness ?? ''} onChange={(e) => optional('completeness', e.target.value, (v) => v as Filters['completeness'])}>
              <option value="">{copy.explorer.completeness.any}</option>
              <option value="partial">{copy.explorer.completeness.partial}</option>
              <option value="complete">{copy.explorer.completeness.complete}</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-soft" htmlFor="roots">Roots</label>
            <select id="roots" className="field-sm w-full" value={filters.roots ?? ''} onChange={(e) => optional('roots', e.target.value, (v) => v as Filters['roots'])}>
              <option value="">{copy.explorer.roots.any}</option>
              <option value="multiple">{copy.explorer.roots.multiple}</option>
              <option value="single">{copy.explorer.roots.single}</option>
            </select>
          </div>
        </div>
      )}
      {facets?.sampled && <p className="hint mt-3 text-xs">{copy.explorer.facetsSampled}</p>}
    </div>
  );
}
