import { useState } from 'react';
import { RANGES, type RangeId } from '../../lib/filters';
import { copy } from '../../copy';

export interface PerfParams {
  range: RangeId;
  service?: string;
  endpoint?: string;
}

export function parsePerf(p: URLSearchParams): PerfParams {
  const range = RANGES.find((r) => r.id === p.get('range'))?.id ?? '1h';
  const clean = (v: string | null) => {
    const t = v?.trim();
    return t && t.length <= 1024 ? t : undefined;
  };
  return { range, service: clean(p.get('service')), endpoint: clean(p.get('endpoint')) };
}

export function perfToSearch(m: PerfParams, extra: Record<string, string | undefined> = {}): URLSearchParams {
  const p = new URLSearchParams();
  if (m.range !== '1h') p.set('range', m.range);
  if (m.service) p.set('service', m.service);
  if (m.endpoint) p.set('endpoint', m.endpoint);
  for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
  return p;
}

export function windowQuery(range: RangeId, anchor: number, extra: Record<string, string | undefined> = {}): URLSearchParams {
  const r = RANGES.find((x) => x.id === range) ?? RANGES[1];
  const q = new URLSearchParams();
  q.set('from', new Date(anchor - r.ms).toISOString());
  q.set('to', new Date(anchor).toISOString());
  for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
  return q;
}

/** A moment that is fixed while the page is steady and moves on when the filters change. */
export function useAnchor(key: string): number {
  const [state, setState] = useState(() => ({ key, at: Date.now() }));
  if (state.key !== key) {
    const at = Date.now();
    setState({ key, at });
    return at;
  }
  return state.at;
}

export function shortTime(iso: string, spanMs: number): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return spanMs > 24 * 3_600_000
    ? d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function RangeSelect({ id, value, onChange }: { id: string; value: RangeId; onChange: (r: RangeId) => void }) {
  return (
    <>
      <label className="sr-only" htmlFor={id}>{copy.perf.rangeLabel}</label>
      <select id={id} className="field-sm" value={value} onChange={(e) => onChange(e.target.value as RangeId)}>
        {RANGES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
      </select>
    </>
  );
}

export function ServiceSelect({ id, value, services, onChange }: { id: string; value?: string; services: { name: string }[]; onChange: (s?: string) => void }) {
  const options = value && !services.some((s) => s.name === value) ? [{ name: value }, ...services] : services;
  return (
    <>
      <label className="sr-only" htmlFor={id}>{copy.perf.serviceLabel}</label>
      <select id={id} className="field-sm max-w-[14rem]" value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">{copy.perf.allServices}</option>
        {options.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
      </select>
    </>
  );
}

/** Axis and readout text for durations: a bare 0 instead of "0 ns". */
export function durationLabel(ns: number, format: (n: number) => string): string {
  return ns === 0 ? '0' : format(ns);
}
