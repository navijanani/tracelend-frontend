import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { Spinner } from '../../components/ui';
import { copy } from '../../copy';
import { formatDuration, formatTime } from '../../lib/format';

/** Example traces for one edge of the map: failing calls first, then the slowest. */
export function EdgeExamples({ projectId, caller, callee, from, to, onClose }: {
  projectId: string;
  caller: string;
  callee: string;
  from: string;
  to: string;
  onClose: () => void;
}) {
  const api = useApi();
  const query = new URLSearchParams([['from', from], ['to', to]]);
  const q = useQuery({
    queryKey: keys.edgeTraces(projectId, caller, callee, query.toString()),
    queryFn: ({ signal }) => api.edgeTraces(projectId, caller, callee, query, signal),
  });
  return (
    <section className="panel mt-4 px-4 py-4" aria-labelledby="edge-examples-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="edge-examples-title" className="text-base font-semibold">{copy.map.examplesTitle(caller, callee)}</h2>
          <p className="text-sm text-soft">{copy.map.examplesIntro}</p>
        </div>
        <button type="button" className="btn btn-quiet" onClick={onClose}>{copy.map.close}</button>
      </div>
      {q.isPending ? (
        <Spinner />
      ) : q.isError ? (
        <div role="alert" className="mt-3 rounded-lg border border-line bg-danger-wash px-4 py-3 text-danger">
          <p>{copy.map.examplesFailed}</p>
          <button type="button" className="btn mt-3" onClick={() => void q.refetch()}>{copy.states.retry}</button>
        </div>
      ) : q.data.traces.length === 0 ? (
        <p className="mt-3 text-sm text-soft">{copy.map.examplesNone}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {q.data.traces.map((t) => (
            <li key={t.traceId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
              <span className={t.label === 'failing' ? 'chip chip-danger' : 'chip chip-neutral'}>
                {t.label === 'failing' ? copy.map.labelFailing : copy.map.labelSlowest}
              </span>
              <Link className="font-medium text-accent hover:underline" to={`/p/${projectId}/traces/${t.traceId}`}>
                {t.rootName ?? t.traceId.slice(0, 8)}
              </Link>
              <span className="num text-soft">{copy.map.callTook(formatDuration(t.callDurationNs))}</span>
              <time className="num text-soft" dateTime={t.startTime}>{formatTime(t.startTime)}</time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
