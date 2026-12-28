import type { Anomaly } from '../../api/schemas';
import { copy } from '../../copy';
import { formatDuration } from '../../lib/format';

const t = copy.anomalies;

/** A measured value as people say it: "2.5 %" for error rates, "240 ms" or "1.9 s" for p95. */
export function metricValue(metric: string, v: number): string {
  if (metric === 'error_rate') {
    const r = Math.round(v * 10) / 10;
    return `${Number.isInteger(r) ? r : r.toFixed(1)} %`;
  }
  return v === 0 ? '0 ms' : formatDuration(v * 1_000_000);
}

/** "p95 is 1.9 s; usually 240 ms (most 5-minute periods between 180 ms and 310 ms) over the last 24 hours." */
export function anomalySentence(a: Pick<Anomaly, 'metric' | 'value' | 'usual' | 'usualLow' | 'usualHigh'>, hours: number): string {
  return t.sentence(t.metric[a.metric] ?? a.metric, metricValue(a.metric, a.value), metricValue(a.metric, a.usual),
    metricValue(a.metric, a.usualLow), metricValue(a.metric, a.usualHigh), hours);
}
