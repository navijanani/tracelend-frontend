import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { ServiceHealth } from '../../api/schemas';
import { useCurrentProject } from '../../app/ProjectContext';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { ErrorNotice, PageTitle, Spinner } from '../../components/ui';
import { copy } from '../../copy';
import { formatTime } from '../../lib/format';
import { metricValue } from '../anomalies/format';

const t = copy.health;
const HOURS = [6, 24, 168];

const badge: Record<string, string> = {
  healthy: 'bg-accent-wash text-accent',
  degraded: 'bg-warn-wash text-warn',
  unhealthy: 'bg-danger-wash text-danger',
  not_enough_traffic: 'bg-sunken text-soft',
};

/** Health (M11d): one score per service, never without its reasons, with a small history. */
export function HealthPage() {
  const project = useCurrentProject();
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const hours = HOURS.includes(Number(params.get('hours'))) ? Number(params.get('hours')) : 24;
  const q = { hours };
  const health = useQuery({
    queryKey: keys.health(project.id, q),
    queryFn: ({ signal }) => api.health(project.id, q, signal),
    refetchInterval: 60_000,
  });
  const d = health.data;
  return (
    <div className="space-y-8">
      <PageTitle title={t.title} subtitle={t.subtitle} />
      {health.isPending ? <Spinner /> : health.isError ? <ErrorNotice error={health.error} onRetry={() => void health.refetch()} /> : !d || d.at === null || d.services.length === 0 ? (
        <p className="text-soft" data-testid="no-health">{t.none}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <p className="hint" data-testid="health-at">{d.fresh ? t.at(formatTime(d.at), d.windowMinutes) : null}</p>
            <div>
              <label htmlFor="health-hours" className="label">{t.show}</label>
              <select id="health-hours" className="field w-40" value={hours} onChange={(e) => setParams(e.target.value === '24' ? {} : { hours: e.target.value }, { replace: true })}>
                {HOURS.map((h) => <option key={h} value={h}>{t.hours(h)}</option>)}
              </select>
            </div>
          </div>
          {!d.fresh && <p role="note" className="rounded-lg border border-line bg-warn-wash px-4 py-3 text-sm text-warn" data-testid="health-stale">{t.stale(formatTime(d.at))}</p>}
          <ul className="grid gap-4 lg:grid-cols-2">
            {d.services.map((s) => <ServiceCard key={s.service} s={s} projectId={project.id} minRequests={d.minRequests} minutes={d.windowMinutes} hours={hours} />)}
          </ul>
        </>
      )}
      <section aria-labelledby="how-h" className="panel p-5">
        <h2 id="how-h" className="display text-xl">{t.howTitle}</h2>
        <p className="mt-2 text-sm">{t.how[0]}</p>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{t.how.slice(1, -1).map((line) => <li key={line}>{line}</li>)}</ul>
        <p className="mt-2 text-sm">{t.how[t.how.length - 1]}</p>
      </section>
    </div>
  );
}

function reasons(s: ServiceHealth, judged: boolean): { text: string; points: number }[] {
  const p95 = metricValue('p95', s.p95Ms);
  let latency: string;
  if (!judged) latency = t.p95NotJudged;
  else if (s.usualP95Ms === null) latency = t.p95NoUsual(p95);
  else if (s.p95Ms / s.usualP95Ms <= 1.5) latency = t.p95Usual(p95, metricValue('p95', s.usualP95Ms));
  else latency = t.p95Slower(p95, (Math.round((s.p95Ms / s.usualP95Ms) * 10) / 10).toString(), metricValue('p95', s.usualP95Ms));
  return [
    { text: judged ? t.errorRate(metricValue('error_rate', s.errorRate)) : t.errorNotJudged, points: s.points.errorRate },
    { text: latency, points: s.points.latency },
    { text: t.alerts(s.firingAlerts), points: s.points.alerts },
    { text: t.groups(s.newGroups, s.returnedGroups), points: s.points.errorGroups },
  ];
}

function ServiceCard({ s, projectId, minRequests, minutes, hours }: { s: ServiceHealth; projectId: string; minRequests: number; minutes: number; hours: number }) {
  const judged = s.score !== null;
  const svc = new URLSearchParams({ service: s.service });
  const failing = new URLSearchParams({ service: s.service, status: 'error' });
  return (
    <li className="panel p-5" data-testid="health-card">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">{s.service}</h2>
        <span className={`rounded px-2 py-0.5 text-xs font-semibold ${badge[s.label] ?? ''}`} data-testid="health-label">{t.label[s.label]}</span>
        {judged && <p className="ml-auto text-right"><span className="num display text-3xl" data-testid="health-score">{s.score}</span> <span className="text-sm text-soft">{t.outOf}</span></p>}
      </div>
      {!judged && <p className="mt-2 text-sm text-soft" data-testid="health-not-enough">{t.notEnough(s.requests, minRequests, minutes)}</p>}
      <h3 className="sr-only">{t.why}</h3>
      <ul className="mt-3 space-y-1 text-sm" data-testid="health-reasons">
        {reasons(s, judged).map((r) => (
          <li key={r.text} className="flex justify-between gap-3">
            <span>{r.text}</span>
            <span className={`num shrink-0 ${r.points > 0 ? 'font-semibold text-danger' : 'text-soft'}`}>{t.points(r.points)}</span>
          </li>
        ))}
      </ul>
      {s.partial && <p className="hint mt-2">{t.partial}</p>}
      <Sparkline history={s.history} hours={hours} />
      <div className="mt-3 flex flex-wrap gap-4 text-sm">
        <Link className="font-medium text-accent underline-offset-4 hover:underline" to={`/p/${projectId}/traces?${failing.toString()}`}>{t.openTraces}</Link>
        <Link className="font-medium text-accent underline-offset-4 hover:underline" to={`/p/${projectId}/metrics?${svc.toString()}`}>{t.openMetrics}</Link>
        <Link className="font-medium text-accent underline-offset-4 hover:underline" to={`/p/${projectId}/unusual?${svc.toString()}`}>{t.openUnusual}</Link>
        {s.firingAlerts > 0 && <Link className="font-medium text-accent underline-offset-4 hover:underline" to={`/p/${projectId}/alerts`}>{t.openAlerts}</Link>}
        {s.newGroups + s.returnedGroups > 0 && <Link className="font-medium text-accent underline-offset-4 hover:underline" to={`/p/${projectId}/errors?${svc.toString()}`}>{t.openErrors}</Link>}
      </div>
    </li>
  );
}

const W = 240;
const H = 40;

/** A small line of the score over time; gaps where there was no score. Read out as one sentence. */
function Sparkline({ history, hours }: { history: { at: string; score: number | null }[]; hours: number }) {
  const scores = history.map((h) => h.score).filter((v): v is number => v !== null);
  if (history.length < 2 || scores.length === 0) return <p className="hint mt-3">{t.trendNone}</p>;
  const start = new Date(history[0]!.at).getTime();
  const span = Math.max(1, new Date(history[history.length - 1]!.at).getTime() - start);
  const x = (iso: string) => ((new Date(iso).getTime() - start) / span) * (W - 4) + 2;
  const y = (v: number) => H - 2 - (v / 100) * (H - 4);
  const segments: string[] = [];
  let current: string[] = [];
  for (const h of history) {
    if (h.score === null) {
      if (current.length) segments.push(current.join(' '));
      current = [];
    } else {
      current.push(`${x(h.at).toFixed(1)},${y(h.score).toFixed(1)}`);
    }
  }
  if (current.length) segments.push(current.join(' '));
  const label = t.trendSummary(hours, String(scores[0]), String(scores[scores.length - 1]), String(Math.min(...scores)));
  return (
    <figure className="mt-3">
      <figcaption className="text-xs text-soft">{t.trend(hours)}</figcaption>
      <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} className="mt-1 h-10 w-60" data-testid="health-trend">
        <line x1={0} x2={W} y1={y(90)} y2={y(90)} stroke="var(--line)" strokeDasharray="3 3" />
        <line x1={0} x2={W} y1={y(70)} y2={y(70)} stroke="var(--line)" strokeDasharray="3 3" />
        {segments.map((pts) => (pts.includes(' ') ? (
          <polyline key={pts} points={pts} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" />
        ) : (
          <circle key={pts} cx={pts.split(',')[0]} cy={pts.split(',')[1]} r={2} fill="var(--accent)" />
        )))}
      </svg>
    </figure>
  );
}
