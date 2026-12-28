import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { IncidentDetail, IncidentEvent } from '../../api/schemas';
import { useCurrentProject } from '../../app/ProjectContext';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { ConfirmDialog } from '../../components/Dialogs';
import { ErrorNotice, Spinner } from '../../components/ui';
import { copy } from '../../copy';
import { ago, formatTime } from '../../lib/format';
import { anomalySentence } from '../anomalies/format';
import { statusBadge } from './IncidentsPage';

const t = copy.incidents;
const NOTE_MAX = 2000;

/** One incident (M11e): status, the deployment before, its alerts and the timeline, with actions for admins. */
export function IncidentPage() {
  const project = useCurrentProject();
  const api = useApi();
  const qc = useQueryClient();
  const { incidentId = '' } = useParams();
  const isAdmin = project.role !== 'viewer';
  const q = useQuery({
    queryKey: keys.incident(project.id, incidentId),
    queryFn: ({ signal }) => api.incident(project.id, incidentId, signal),
    refetchInterval: 30_000,
  });
  const done = async (d: IncidentDetail) => {
    qc.setQueryData(keys.incident(project.id, incidentId), d);
    await qc.invalidateQueries({ queryKey: ['incidents', project.id] });
  };
  const ack = useMutation({ mutationFn: () => api.acknowledgeIncident(project.id, incidentId), onSuccess: done });
  const [confirming, setConfirming] = useState(false);
  const resolve = useMutation({ mutationFn: () => api.resolveIncident(project.id, incidentId), onSuccess: async (d) => { setConfirming(false); await done(d); } });

  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorNotice error={q.error} onRetry={() => void q.refetch()} />;
  const d = q.data;
  const svc = d.service ? new URLSearchParams({ service: d.service }) : null;
  return (
    <div className="space-y-8">
      <div>
        <Link className="text-sm font-medium text-accent underline-offset-4 hover:underline" to={`/p/${project.id}/incidents`}>← {t.back}</Link>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <span className={`rounded px-2 py-0.5 text-xs font-semibold ${statusBadge[d.status] ?? ''}`} data-testid="incident-status">{t.status[d.status]}</span>
          <span className="num text-soft">{t.number(d.number)}</span>
        </div>
        <h1 className="display mt-1 text-3xl">{d.title}</h1>
        <p className="mt-2 text-sm text-soft">
          {d.service ?? t.wholeProject} · <time dateTime={d.openedAt}>{t.opened(formatTime(d.openedAt))}</time> · {t.counts(d.alerts, d.firing, d.anomalies)}
          {d.reopened > 0 && <> · {t.reopened(d.reopened)}</>}
        </p>
        {d.deployment && <p className="mt-2" data-testid="after-deployment">{t.afterDeployment(d.deployment.minutesBefore, d.deployment.version)}</p>}
        <StatusLine d={d} />
        {isAdmin ? (
          d.status !== 'resolved' && (
            <div className="mt-4 flex flex-wrap gap-2">
              {d.status === 'open' && <button type="button" className="btn" onClick={() => ack.mutate()} disabled={ack.isPending}>{t.acknowledge}</button>}
              <button type="button" className="btn btn-primary" onClick={() => setConfirming(true)}>{t.resolve}</button>
            </div>
          )
        ) : <p className="hint mt-3">{t.onlyAdmins}</p>}
        {(ack.isError || resolve.isError) && <ErrorNotice error={(ack.error ?? resolve.error)!} />}
        <div className="mt-4 flex flex-wrap gap-4 text-sm">
          {svc && <Link className="font-medium text-accent underline-offset-4 hover:underline" to={`/p/${project.id}/traces?${new URLSearchParams({ service: d.service!, status: 'error' }).toString()}`}>{t.links.traces}</Link>}
          <Link className="font-medium text-accent underline-offset-4 hover:underline" to={`/p/${project.id}/metrics${svc ? `?${svc.toString()}` : ''}`}>{t.links.metrics}</Link>
          <Link className="font-medium text-accent underline-offset-4 hover:underline" to={`/p/${project.id}/unusual${svc ? `?${svc.toString()}` : ''}`}>{t.links.unusual}</Link>
          <Link className="font-medium text-accent underline-offset-4 hover:underline" to={`/p/${project.id}/deployments`}>{t.links.deployments}</Link>
          <Link className="font-medium text-accent underline-offset-4 hover:underline" to={`/p/${project.id}/alerts`}>{t.links.alerts}</Link>
        </div>
      </div>

      <section aria-labelledby="inc-alerts">
        <h2 id="inc-alerts" className="display text-xl">{t.alertsTitle}</h2>
        {d.alertList.length === 0 ? <p className="mt-2 text-soft">{t.noAlerts}</p> : (
          <ul className="mt-3 space-y-2">
            {d.alertList.map((a) => (
              <li key={a.id} className="panel flex flex-wrap items-center gap-3 px-4 py-3 text-sm" data-testid="incident-alert">
                <span className={`rounded px-2 py-0.5 text-xs font-semibold ${a.resolvedAt ? 'bg-sunken text-soft' : 'bg-danger-wash text-danger'}`}>{a.resolvedAt ? t.clear : t.firingNow}</span>
                <span className="font-medium">{a.ruleName}</span>
                <span className="text-soft">{formatTime(a.startedAt)}{a.resolvedAt ? ` – ${formatTime(a.resolvedAt)}` : ''}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="inc-timeline">
        <h2 id="inc-timeline" className="display text-xl">{t.timeline}</h2>
        <ol className="mt-3 space-y-3 border-l border-line pl-5">
          {d.events.map((e) => (
            <li key={e.id} className="relative" data-testid="timeline-event">
              <span className="absolute -left-[1.6rem] top-1.5 h-2.5 w-2.5 rounded-full bg-line" aria-hidden="true" />
              <p className="text-sm text-soft"><time dateTime={e.at}>{formatTime(e.at)}</time></p>
              <p className="text-sm">{describe(e)}</p>
              {e.note && <p className="mt-1 whitespace-pre-wrap break-words rounded bg-sunken px-3 py-2 text-sm" data-testid="note">{e.note}</p>}
            </li>
          ))}
        </ol>
      </section>

      {isAdmin && <NoteForm projectId={project.id} incidentId={incidentId} onDone={done} />}

      <ConfirmDialog open={confirming} title={t.resolveTitle} body={t.resolveBody} confirmLabel={t.resolve} busy={resolve.isPending}
        onConfirm={() => resolve.mutate()} onCancel={() => setConfirming(false)} />
    </div>
  );
}

function StatusLine({ d }: { d: IncidentDetail }) {
  const lines: string[] = [];
  if (d.acknowledgedAt && d.acknowledgedBy) lines.push(t.acknowledgedBy(d.acknowledgedBy, ago(d.acknowledgedAt)));
  if (d.status === 'resolved' && d.resolvedAt) lines.push(t.resolvedBy(d.resolvedBy, ago(d.resolvedAt)));
  else if (d.firing > 0) lines.push(t.stillFiring(d.firing));
  else if (d.quietSince) lines.push(t.quiet(formatTime(d.quietSince)));
  if (lines.length === 0) return null;
  return <p className="mt-2 text-sm" data-testid="status-line">{lines.join(' · ')}</p>;
}

const str = (v: unknown) => (typeof v === 'string' ? v : null);
const num = (v: unknown) => (typeof v === 'number' ? v : null);

/** One timeline entry in words, from its stored numbers. */
function describe(e: IncidentEvent): string {
  const d = e.data;
  const ev = t.event;
  switch (e.kind) {
    case 'opened': return ev.opened;
    case 'reopened': return ev.reopened;
    case 'acknowledged': return ev.acknowledged(e.actor ?? '');
    case 'resolved': return d.automatic === true || !e.actor ? ev.resolvedAuto : ev.resolvedBy(e.actor);
    case 'note': return ev.note(e.actor ?? '');
    case 'deployment': return ev.deployment(str(d.service) ?? '', str(d.version) ?? '', str(d.environment), str(d.commit));
    case 'alert_firing': {
      const kind = str(d.ruleKind) ?? '';
      const value = num(d.value);
      const groups = num(d.errorGroups);
      if (groups !== null) return ev.alertFiring(str(d.ruleName) ?? '', ev.errorGroups(kind, groups));
      return ev.alertFiring(str(d.ruleName) ?? '', value === null ? '' : copy.alerts.value(kind, value, num(d.threshold), str(d.unit) ?? ''));
    }
    case 'alert_resolved': return ev.alertResolved(str(d.ruleName) ?? '');
    case 'anomaly': {
      const metric = str(d.metric) === 'error_rate' ? 'error_rate' : 'p95';
      const sentence = anomalySentence({ metric, value: num(d.value) ?? 0, usual: num(d.usual) ?? 0, usualLow: num(d.usualLow) ?? 0, usualHigh: num(d.usualHigh) ?? 0 }, 24);
      return ev.anomaly(copy.anomalies.scope(str(d.service) ?? '', str(d.endpoint)), sentence);
    }
    default: return ev.other(e.kind);
  }
}

function NoteForm({ projectId, incidentId, onDone }: { projectId: string; incidentId: string; onDone: (d: IncidentDetail) => Promise<void> }) {
  const api = useApi();
  const [text, setText] = useState('');
  const length = [...text.trim()].length;
  const save = useMutation({
    mutationFn: () => api.addIncidentNote(projectId, incidentId, text),
    onSuccess: async (d) => { setText(''); await onDone(d); },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (length === 0 || length > NOTE_MAX) return;
    save.mutate();
  };
  return (
    <form onSubmit={submit} className="panel space-y-3 p-5" aria-label={t.noteLabel}>
      <label htmlFor="inc-note" className="label">{t.noteLabel}</label>
      <textarea id="inc-note" className="field min-h-24 w-full" value={text} onChange={(e) => setText(e.target.value)} aria-describedby="inc-note-help" />
      <p id="inc-note-help" className={`hint ${length > NOTE_MAX ? 'text-danger' : ''}`}>{length > NOTE_MAX ? t.noteTooLong(length) : `${t.noteHelp} ${t.noteCount(length)}`}</p>
      {save.isError && <ErrorNotice error={save.error} />}
      <button type="submit" className="btn btn-primary" disabled={length === 0 || length > NOTE_MAX || save.isPending}>{t.noteSave}</button>
    </form>
  );
}
