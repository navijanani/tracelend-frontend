import { Link } from 'react-router-dom';
import type { Anomaly } from '../../api/schemas';
import { copy } from '../../copy';
import { anomalySentence } from './format';

const t = copy.anomalies;

export function unusualLink(projectId: string, service: string, endpoint: string | null): string {
  const q = new URLSearchParams({ service });
  if (endpoint) q.set('endpoint', endpoint);
  return `/p/${projectId}/unusual?${q.toString()}`;
}

/** A short notice of what is unusual right now, for pages that show it as an extra. Nothing when nothing is. */
export function UnusualNow({ projectId, current, hours, service }: { projectId: string; current: Anomaly[] | undefined; hours: number; service?: string | null }) {
  const shown = (current ?? []).filter((a) => !service || a.service === service);
  if (shown.length === 0) return null;
  return (
    <div role="note" className="mb-5 rounded-lg border border-line bg-warn-wash px-4 py-3 text-sm" data-testid="unusual-now">
      <p className="font-medium text-warn">{t.banner(shown.length)}</p>
      <ul className="mt-1 space-y-1">
        {shown.slice(0, 5).map((a) => (
          <li key={a.id}>
            <Link className="font-medium text-accent underline-offset-4 hover:underline" to={unusualLink(projectId, a.service, a.endpoint)}>
              {t.scope(a.service, a.endpoint)}
            </Link>
            {': '}{anomalySentence(a, hours)}
          </li>
        ))}
      </ul>
      {shown.length > 5 && <Link className="mt-1 inline-block font-medium text-accent underline-offset-4 hover:underline" to={`/p/${projectId}/unusual`}>{t.seeAll}</Link>}
    </div>
  );
}
