import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import type { Retention } from '../../api/schemas';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { ConfirmDialog } from '../../components/Dialogs';
import { ErrorNotice, Spinner } from '../../components/ui';
import { copy, describeError } from '../../copy';
import { ago, formatTime } from '../../lib/format';

const t = copy.settings.retention;

/** Data retention (M10): everyone sees the limit and the last cleanup; owners change it. */
export function RetentionSection({ projectId }: { projectId: string }) {
  const api = useApi();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: keys.retention(projectId), queryFn: ({ signal }) => api.getRetention(projectId, signal) });
  const [choice, setChoice] = useState<number | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const data = q.data;
  useEffect(() => {
    if (data && choice === null) setChoice(data.pending ? data.pending.days : data.days);
  }, [data, choice]);

  const done = async (r: Retention, message: string) => {
    qc.setQueryData(keys.retention(projectId), r);
    setChoice(r.pending ? r.pending.days : r.days);
    setNotice(message);
    await qc.invalidateQueries({ queryKey: keys.projects });   // the "keeps N days" lines elsewhere
  };
  const save = useMutation({
    mutationFn: (days: number) => api.setRetention(projectId, days),
    onSuccess: (r, days) => done(r, days < (data?.days ?? days) && r.pending ? t.pending(r.pending.days, formatTime(r.pending.effectiveAt)) : t.saved),
    onSettled: () => setConfirming(null),
  });
  const cancel = useMutation({
    mutationFn: () => api.cancelRetention(projectId),
    onSuccess: (r) => done(r, t.cancelled),
  });

  if (q.isPending) return <Section><Spinner /></Section>;
  if (q.isError) return <Section><ErrorNotice error={q.error} onRetry={() => void q.refetch()} /></Section>;
  if (!data) return null;

  const selected = choice ?? (data.pending ? data.pending.days : data.days);
  const options = data.choices.includes(data.days) ? data.choices : [...data.choices, data.days].sort((a, b) => a - b);
  const unchanged = selected === data.days && !data.pending;
  const sameAsPending = data.pending !== null && selected === data.pending.days;
  const extending = data.pending !== null && selected >= data.days;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (unchanged || sameAsPending) return;
    if (selected < data.days) setConfirming(selected);
    else save.mutate(selected);
  };

  const effectiveFrom = new Date(Date.now() + data.shortenDelayHours * 3600 * 1000).toISOString();
  const error = save.error ?? cancel.error;

  return (
    <Section>
      <p className="mt-3 font-medium" data-testid="retention-keeps">{t.keeps(data.days)}</p>
      <p className="hint mt-1" data-testid="retention-last-run">
        {data.lastRun === null
          ? t.neverRun
          : data.lastRun.finished
            ? t.lastRun(ago(data.lastRun.at), data.lastRun.tracesRemoved, data.lastRun.logsRemoved)
            : t.lastRunStopped(ago(data.lastRun.at))}
      </p>

      {data.pending && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-warn-wash px-4 py-3 text-sm text-warn" data-testid="retention-pending">
          <p className="flex-1">
            {t.pending(data.pending.days, formatTime(data.pending.effectiveAt))}
            {data.pending.requestedBy && <> {t.pendingBy(data.pending.requestedBy)}</>}
          </p>
          {data.canChange && (
            <button type="button" className="btn h-8" onClick={() => { setNotice(null); cancel.mutate(); }} disabled={cancel.isPending}>
              {cancel.isPending ? t.cancelling : t.cancelPending}
            </button>
          )}
        </div>
      )}

      {data.canChange ? (
        <form onSubmit={submit} className="panel mt-4 flex flex-wrap items-end gap-3 p-4">
          <div>
            <label htmlFor="retention-days" className="label">{t.label}</label>
            <select id="retention-days" className="field w-40" value={selected} onChange={(e) => { setNotice(null); setChoice(Number(e.target.value)); }}>
              {options.map((d) => <option key={d} value={d}>{t.option(d)}</option>)}
            </select>
          </div>
          <button type="submit" className="btn btn-primary h-10" disabled={save.isPending || unchanged || sameAsPending}>
            {save.isPending ? t.saving : t.save}
          </button>
          {extending && data.pending && !sameAsPending && <p className="hint w-full text-xs" data-testid="retention-extend-note">{t.extendNote(data.pending.days)}</p>}
        </form>
      ) : (
        <p className="hint mt-3">{t.onlyOwners}</p>
      )}

      <div aria-live="polite" className="mt-3">
        {notice && <p className="text-sm text-accent">{notice}</p>}
        {error && <p role="alert" className="text-sm text-danger">{describeError(error)}</p>}
      </div>

      {data.changes.length > 0 && (
        <div className="mt-5">
          <h3 className="text-sm font-semibold">{t.recentTitle}</h3>
          <ul className="mt-2 space-y-1 text-sm text-soft">
            {data.changes.map((c, i) => (
              <li key={`${c.changedAt}-${i}`}>
                {t.change[c.action](c.fromDays, c.toDays)}{t.by(c.changedBy)}, <time dateTime={c.changedAt}>{ago(c.changedAt)}</time>
              </li>
            ))}
          </ul>
        </div>
      )}

      <ConfirmDialog
        open={confirming !== null}
        title={confirming !== null ? t.confirmShorterTitle(confirming) : ''}
        body={confirming === null ? '' : data.shortenDelayHours === 0 ? t.confirmShorterBodyNow(confirming) : t.confirmShorterBody(confirming, formatTime(effectiveFrom))}
        confirmLabel={data.shortenDelayHours === 0 ? t.confirmShorterActionNow : t.confirmShorterAction}
        busy={save.isPending}
        onCancel={() => setConfirming(null)}
        onConfirm={() => confirming !== null && save.mutate(confirming)}
      />
    </Section>
  );
}

function Section({ children }: { children: React.ReactNode }) {
  return (
    <section aria-labelledby="retention-h">
      <h2 id="retention-h" className="display text-2xl">{t.title}</h2>
      <p className="mt-1 text-soft">{t.subtitle}</p>
      {children}
    </section>
  );
}
