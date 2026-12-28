import { useId, useState, type KeyboardEvent } from 'react';
import { copy } from '../../copy';

export interface ChartSeries {
  name: string;
  values: number[];
  /** Colour is never the only cue: each line also has its own dash pattern. */
  dash?: string;
  color?: string;
}

interface Props {
  title: string;
  times: string[];
  series: ChartSeries[];
  kind: 'bars' | 'lines';
  format: (n: number) => string;
  /** Short text for a time on the axis, readout and table. */
  label: (iso: string) => string;
  /** Written summary read by screen readers instead of the drawing. */
  summary: string;
  /** Fix the top of the scale, for example 1 for a rate. */
  yMax?: number;
  /** Moments to mark with a vertical line (M11b: deployments); also listed in words under the chart. */
  markers?: ChartMarker[];
}

export interface ChartMarker {
  at: string;
  label: string;
}

const W = 960;
const H = 260;
const PAD = { l: 56, r: 12, t: 12, b: 26 };

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  const f = v / pow;
  const step = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
  return step * pow;
}

/**
 * A small hand-drawn chart. It has a written summary, a readout you can move with the arrow keys,
 * and a table view with the same numbers.
 */
export function Chart({ title, times, series, kind, format, label, summary, yMax, markers = [] }: Props) {
  const uid = useId();
  const [table, setTable] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const n = times.length;
  const all = series.flatMap((s) => s.values);
  const top = yMax ?? niceMax(Math.max(0, ...all));
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => PAD.t + ih - (Math.min(v, top) / top) * ih;
  const slot = n === 0 ? 0 : iw / n;
  const barX = (i: number) => PAD.l + i * slot;
  const barW = Math.max(1, slot * 0.8);
  const ticks = kind === 'bars' && top < 4 ? [0, top] : [0, top / 2, top];
  const empty = n === 0 || all.every((v) => v === 0);
  // a marker's place on the time axis, between the first and last bucket (buckets are evenly spaced)
  const t0 = n > 0 ? Date.parse(times[0] ?? '') : NaN;
  const t1 = n > 1 ? Date.parse(times[n - 1] ?? '') : NaN;
  const step = n > 1 ? (t1 - t0) / (n - 1) : NaN;
  const shown = markers
    .map((m) => ({ ...m, ms: Date.parse(m.at) }))
    .filter((m) => Number.isFinite(m.ms) && Number.isFinite(step) && m.ms >= t0 && m.ms <= t1 + step);
  const markerX = (ms: number) => {
    const pos = (ms - t0) / step;
    return kind === 'bars' ? PAD.l + pos * slot : PAD.l + (Math.min(pos, n - 1) / (n - 1)) * iw;
  };

  const move = (e: KeyboardEvent) => {
    if (n === 0) return;
    if (e.key === 'ArrowRight') setActive((a) => Math.min(n - 1, (a ?? -1) + 1));
    else if (e.key === 'ArrowLeft') setActive((a) => Math.max(0, (a ?? n) - 1));
    else if (e.key === 'Home') setActive(0);
    else if (e.key === 'End') setActive(n - 1);
    else if (e.key === 'Escape') setActive(null);
    else return;
    e.preventDefault();
  };

  const pointAt = (clientX: number, el: SVGSVGElement) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || n === 0) return;
    const px = ((clientX - r.left) / r.width) * W;
    const i = kind === 'bars' ? Math.floor((px - PAD.l) / slot) : Math.round(((px - PAD.l) / iw) * (n - 1));
    setActive(Math.max(0, Math.min(n - 1, i)));
  };

  return (
    <figure className="panel mb-5 px-4 py-4" aria-labelledby={`${uid}-t`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <figcaption id={`${uid}-t`} className="text-base font-semibold">{title}</figcaption>
        <button type="button" className="btn btn-quiet" aria-pressed={table} onClick={() => setTable((t) => !t)}>
          {table ? copy.chart.showChart : copy.chart.showTable}
        </button>
      </div>
      {series.length > 1 && !table && (
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-soft" aria-label="Legend">
          {series.map((s, i) => (
            <li key={s.name} className="flex items-center gap-2">
              <svg width="28" height="8" aria-hidden="true"><line x1="0" y1="4" x2="28" y2="4" stroke={s.color ?? `var(--series-${i + 1})`} strokeWidth="2.5" strokeDasharray={s.dash} /></svg>
              {s.name}
            </li>
          ))}
        </ul>
      )}
      {table ? (
        <div className="mt-3 max-h-72 overflow-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr className="text-left text-soft">
                <th scope="col" className="py-1 pr-3 font-medium">{copy.perf.time}</th>
                {series.map((s) => <th key={s.name} scope="col" className="py-1 pr-3 font-medium">{s.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {times.map((t, i) => (
                <tr key={t} className="border-t border-line">
                  <th scope="row" className="num py-1 pr-3 text-left font-normal">{label(t)}</th>
                  {series.map((s) => <td key={s.name} className="num py-1 pr-3">{format(s.values[i] ?? 0)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : empty ? (
        <p className="mt-3 text-sm text-soft">{copy.chart.empty}</p>
      ) : (
        <div
          className="mt-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          tabIndex={0}
          role="group"
          aria-label={`${title}. ${summary} ${copy.chart.hint}`}
          onKeyDown={move}
          onBlur={() => setActive(null)}
        >
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="block h-auto w-full"
            role="img"
            aria-label={summary}
            onMouseMove={(e) => pointAt(e.clientX, e.currentTarget)}
            onMouseLeave={() => setActive(null)}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--line)" />
                <text x={PAD.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--ink-faint)">{format(t)}</text>
              </g>
            ))}
            {n > 0 && (
              <>
                <text x={PAD.l} y={H - 8} fontSize="11" fill="var(--ink-faint)">{label(times[0] ?? '')}</text>
                <text x={W - PAD.r} y={H - 8} fontSize="11" textAnchor="end" fill="var(--ink-faint)">{label(times[n - 1] ?? '')}</text>
              </>
            )}
            {kind === 'bars'
              ? series.map((s, si) => s.values.map((v, i) => (
                v > 0 ? <rect key={`${si}-${i}`} x={barX(i)} y={y(v)} width={barW} height={PAD.t + ih - y(v)} fill={s.color ?? `var(--series-${si + 1})`} opacity={active === null || active === i ? 1 : 0.55} /> : null
              )))
              : series.map((s, si) => (
                <polyline
                  key={s.name}
                  fill="none"
                  stroke={s.color ?? `var(--series-${si + 1})`}
                  strokeWidth="2.25"
                  strokeLinejoin="round"
                  strokeDasharray={s.dash}
                  points={s.values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}
                />
              ))}
            {shown.map((m, i) => (
              <g key={`${m.at}-${i}`} data-testid="chart-marker">
                <line x1={markerX(m.ms)} x2={markerX(m.ms)} y1={PAD.t} y2={PAD.t + ih} stroke="var(--ink-soft)" strokeWidth="1.5" strokeDasharray="6 4" />
                <text x={Math.min(markerX(m.ms) + 4, W - PAD.r - 4)} y={PAD.t + 10} fontSize="11" fill="var(--ink-soft)" textAnchor={markerX(m.ms) > W - 140 ? 'end' : 'start'}>{m.label}</text>
              </g>
            ))}
            {active !== null && n > 0 && (
              <line x1={kind === 'bars' ? barX(active) + barW / 2 : x(active)} x2={kind === 'bars' ? barX(active) + barW / 2 : x(active)} y1={PAD.t} y2={PAD.t + ih} stroke="var(--ink-faint)" strokeDasharray="2 3" />
            )}
          </svg>
          <p className="num mt-1 min-h-[1.25rem] text-sm" aria-live="polite" data-testid="chart-readout">
            {active === null || n === 0
              ? ''
              : `${label(times[active] ?? '')}: ${series.map((s) => `${series.length > 1 ? `${s.name} ` : ''}${format(s.values[active] ?? 0)}`).join(', ')}`}
          </p>
        </div>
      )}
      {shown.length > 0 && (
        <p className="mt-2 text-sm text-soft" data-testid="chart-markers">
          {copy.chart.markers(shown.map((m) => `${m.label} (${label(m.at)})`).join(', '))}
        </p>
      )}
    </figure>
  );
}
