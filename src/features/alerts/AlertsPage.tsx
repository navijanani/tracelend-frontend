import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Alert, AlertChannel, AlertKind, AlertRule } from '../../api/schemas';
import { useCurrentProject } from '../../app/ProjectContext';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { ConfirmDialog, ShownOnceDialog } from '../../components/Dialogs';
import { EmptyState, ErrorNotice, PageTitle, Spinner } from '../../components/ui';
import { copy, describeError } from '../../copy';
import { ago, formatTime } from '../../lib/format';

const t = copy.alerts;
const KINDS: AlertKind[] = ['error_rate', 'p95', 'traffic_below', 'unusual', 'new_error_group', 'error_came_back'];
const WINDOWS = [5, 10, 15, 30, 60];
const continuous = (k: AlertKind) => k === 'error_rate' || k === 'p95' || k === 'traffic_below';
/** Rules that can name one endpoint and wait before firing: the continuous ones and "unusual" (M11c). */
const scoped = (k: AlertKind) => continuous(k) || k === 'unusual';

/** Alerts (M11a): what is firing, what fired recently, the rules and where messages go. */
export function AlertsPage() {
  const project = useCurrentProject();
  const api = useApi();
  const isAdmin = project.role !== 'viewer';
  const alerts = useQuery({ queryKey: keys.alerts(project.id), queryFn: ({ signal }) => api.alerts(project.id, signal), refetchInterval: 30_000 });
  const rules = useQuery({ queryKey: keys.alertRules(project.id), queryFn: ({ signal }) => api.alertRules(project.id, signal) });
  const channels = useQuery({ queryKey: keys.alertChannels(project.id), queryFn: ({ signal }) => api.alertChannels(project.id, signal) });

  return (
    <div className="space-y-12">
      <PageTitle title={t.title} subtitle={t.subtitle} />
      <section aria-labelledby="firing-h">
        <h2 id="firing-h" className="display text-2xl">{t.firingTitle}</h2>
        {alerts.isPending ? <Spinner /> : alerts.isError ? <ErrorNotice error={alerts.error} onRetry={() => void alerts.refetch()} /> : alerts.data.firing.length === 0 ? (
          <p className="mt-3 text-soft" data-testid="none-firing">{t.noneFiring}</p>
        ) : (
          <ul className="mt-4 space-y-3">{alerts.data.firing.map((a) => <AlertCard key={a.id} alert={a} projectId={project.id} />)}</ul>
        )}
      </section>

      <section aria-labelledby="rules-h">
        <h2 id="rules-h" className="display text-2xl">{t.rulesTitle}</h2>
        <p className="mt-1 text-soft">{t.rulesSubtitle}</p>
        {rules.isPending || channels.isPending ? <Spinner /> : rules.isError ? <ErrorNotice error={rules.error} onRetry={() => void rules.refetch()} /> : (
          <Rules projectId={project.id} rules={rules.data} channels={channels.data ?? []} isAdmin={isAdmin} />
        )}
      </section>

      <section aria-labelledby="channels-h">
        <h2 id="channels-h" className="display text-2xl">{t.channelsTitle}</h2>
        <p className="mt-1 text-soft">{t.channelsSubtitle}</p>
        {channels.isPending ? <Spinner /> : channels.isError ? <ErrorNotice error={channels.error} onRetry={() => void channels.refetch()} /> : (
          <Channels projectId={project.id} channels={channels.data} isAdmin={isAdmin} />
        )}
      </section>

      <section aria-labelledby="recent-h">
        <h2 id="recent-h" className="display text-2xl">{t.recentTitle}</h2>
        {alerts.data && (alerts.data.recent.length === 0 ? <p className="mt-3 text-soft">{t.noneRecent}</p> : (
          <ul className="mt-4 space-y-3">{alerts.data.recent.map((a) => <AlertCard key={a.id} alert={a} projectId={project.id} />)}</ul>
        ))}
      </section>
    </div>
  );
}

function scopeText(service: string | null, endpoint: string | null) {
  return service ? `${service}${endpoint ? ` ${endpoint}` : ''}` : t.scopeAll;
}

function AlertCard({ alert: a, projectId }: { alert: Alert; projectId: string }) {
  const groups = a.events.filter((e) => e.kind === 'error_group' && e.fingerprint);
  const firing = a.resolvedAt === null;
  const traces = new URLSearchParams({ status: 'error' });
  if (a.service) traces.set('service', a.service);
  const metrics = new URLSearchParams();
  if (a.service) metrics.set('service', a.service);
  return (
    <li className="panel p-4" data-testid="alert-card">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded px-2 py-0.5 text-xs font-semibold ${firing ? 'bg-danger-wash text-danger' : 'bg-sunken text-soft'}`}>{firing ? t.firingBadge : t.resolvedBadge}</span>
        {a.muted && <span className="rounded bg-sunken px-2 py-0.5 text-xs text-soft">{t.mutedBadge}</span>}
        <h3 className="font-semibold">{a.ruleName}</h3>
        <span className="text-sm text-soft">· {scopeText(a.service, a.endpoint)}</span>
      </div>
      <p className="mt-2 text-sm">
        {a.kind === 'new_error_group' ? t.newGroups(groups.length) : a.kind === 'error_came_back' ? t.returned(groups.length) : t.value(a.kind, a.lastValue, a.threshold, a.unit)}
      </p>
      {continuous(a.kind) && a.peakValue !== null && a.peakValue !== a.lastValue && <p className="text-sm text-soft">{t.peak(t.value(a.kind, a.peakValue, a.threshold, a.unit))}</p>}
      <p className="mt-1 text-sm text-soft">
        {firing ? t.started(ago(a.startedAt)) : t.lasted(formatTime(a.startedAt), formatTime(a.resolvedAt ?? a.startedAt))}
      </p>
      <div className="mt-3 flex flex-wrap gap-3 text-sm">
        {groups.slice(0, 5).map((g) => (
          <Link key={g.fingerprint} className="font-medium text-accent underline-offset-4 hover:underline" to={`/p/${projectId}/errors/detail?fingerprint=${encodeURIComponent(g.fingerprint ?? '')}`}>
            {t.openGroup}{g.service ? ` (${g.service})` : ''}
          </Link>
        ))}
        {continuous(a.kind) && <Link className="font-medium text-accent underline-offset-4 hover:underline" to={`/p/${projectId}/traces?${traces.toString()}`}>{t.openTraces}</Link>}
        {continuous(a.kind) && <Link className="font-medium text-accent underline-offset-4 hover:underline" to={`/p/${projectId}/metrics${metrics.size ? `?${metrics.toString()}` : ''}`}>{t.openMetrics}</Link>}
        {a.incidentId && a.incidentNumber != null && <Link className="font-medium text-accent underline-offset-4 hover:underline" to={`/p/${projectId}/incidents/${a.incidentId}`}>{t.partOf(a.incidentNumber)}</Link>}
        {a.kind === 'unusual' && <Link className="font-medium text-accent underline-offset-4 hover:underline" to={`/p/${projectId}/unusual${a.service ? `?${new URLSearchParams({ service: a.service, ...(a.endpoint ? { endpoint: a.endpoint } : {}) }).toString()}` : ''}`}>{t.openUnusual}</Link>}
      </div>
      {a.events.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-soft">{t.events}</summary>
          <ol className="mt-2 space-y-1">
            {a.events.map((e, i) => (
              <li key={`${e.at}-${i}`}><time dateTime={e.at}>{formatTime(e.at)}</time> · {t.event[e.kind] ?? e.kind}{e.value !== null && continuous(a.kind) ? ` · ${t.value(a.kind, e.value, a.threshold, a.unit)}` : ''}{e.service ? ` · ${e.service}` : ''}</li>
            ))}
          </ol>
        </details>
      )}
    </li>
  );
}

function stateText(r: AlertRule): string {
  if (!r.enabled) return t.state.disabled;
  if (r.cantCheck) return t.state.cantCheck;
  if (r.state === 'firing') return t.state.firing;
  if (r.state === 'pending') return t.state.pending;
  if (r.noData) return t.state.noData;
  return t.state.ok;
}

function Rules({ projectId, rules, channels, isAdmin }: { projectId: string; rules: AlertRule[]; channels: AlertChannel[]; isAdmin: boolean }) {
  const api = useApi();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<AlertRule | 'new' | null>(null);
  const [deleting, setDeleting] = useState<AlertRule | null>(null);
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: keys.alertRules(projectId) }), qc.invalidateQueries({ queryKey: keys.alerts(projectId) })]);
  const mute = useMutation({
    mutationFn: ({ id, minutes }: { id: string; minutes: 60 | 1440 | null | 'off' }) => (minutes === 'off' ? api.unmuteAlertRule(projectId, id) : api.muteAlertRule(projectId, id, minutes)),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: (id: string) => api.deleteAlertRule(projectId, id), onSuccess: async () => { setDeleting(null); await refresh(); } });

  return (
    <div className="mt-4">
      {!isAdmin && <p className="hint mb-3">{t.onlyAdmins}</p>}
      {rules.length === 0 ? <p className="text-soft">{t.noRules}</p> : (
        <ul className="space-y-2">
          {rules.map((r) => (
            <li key={r.id} className="panel flex flex-wrap items-center gap-3 p-4" data-testid="rule">
              <div className="min-w-[16rem] flex-1">
                <p className="font-semibold">{r.name}</p>
                <p className="text-sm text-soft">{t.describe(r)}</p>
                {r.mutedUntil && <p className="text-xs text-soft">{r.mutedUntil === 'forever' ? t.mutedForever : t.mutedUntil(formatTime(r.mutedUntil))}</p>}
              </div>
              <span className={`rounded px-2 py-0.5 text-xs font-semibold ${r.state === 'firing' ? 'bg-danger-wash text-danger' : 'bg-sunken text-soft'}`} data-testid="rule-state">{stateText(r)}</span>
              {isAdmin && (
                <div className="flex flex-wrap gap-2">
                  {r.mutedUntil ? (
                    <button type="button" className="btn h-8" onClick={() => mute.mutate({ id: r.id, minutes: 'off' })}>{t.unmute}</button>
                  ) : (
                    <>
                      <button type="button" className="btn h-8" onClick={() => mute.mutate({ id: r.id, minutes: 60 })}>{t.mute1h}</button>
                      <button type="button" className="btn h-8" onClick={() => mute.mutate({ id: r.id, minutes: 1440 })}>{t.mute1d}</button>
                      <button type="button" className="btn h-8" onClick={() => mute.mutate({ id: r.id, minutes: null })}>{t.muteForever}</button>
                    </>
                  )}
                  <button type="button" className="btn h-8" onClick={() => setEditing(r)}>{t.editRule}</button>
                  <button type="button" className="btn btn-danger h-8" onClick={() => setDeleting(r)}>{t.deleteRule}</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {mute.error && <p role="alert" className="mt-2 text-sm text-danger">{describeError(mute.error)}</p>}
      {isAdmin && editing === null && <button type="button" className="btn btn-primary mt-4" onClick={() => setEditing('new')}>{t.newRule}</button>}
      {isAdmin && editing !== null && (
        <RuleForm projectId={projectId} rule={editing === 'new' ? null : editing} channels={channels} onDone={async () => { setEditing(null); await refresh(); }} onCancel={() => setEditing(null)} />
      )}
      <ConfirmDialog
        open={deleting !== null}
        title={deleting ? t.deleteRuleTitle(deleting.name) : ''}
        body={t.deleteRuleBody}
        confirmLabel={t.deleteRule}
        busy={remove.isPending}
        onCancel={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
    </div>
  );
}

function RuleForm({ projectId, rule, channels, onDone, onCancel }: { projectId: string; rule: AlertRule | null; channels: AlertChannel[]; onDone: () => void; onCancel: () => void }) {
  const api = useApi();
  const f = t.form;
  const [name, setName] = useState(rule?.name ?? '');
  const [kind, setKind] = useState<AlertKind>(rule?.kind ?? 'error_rate');
  const [threshold, setThreshold] = useState(rule?.threshold?.toString() ?? '5');
  const [service, setService] = useState(rule?.service ?? '');
  const [endpoint, setEndpoint] = useState(rule?.endpoint ?? '');
  const [windowMinutes, setWindow] = useState(rule?.windowMinutes ?? 5);
  const [fireAfter, setFireAfter] = useState(rule?.fireAfterMinutes ?? 2);
  const [resolveAfter, setResolveAfter] = useState(rule?.resolveAfterMinutes ?? 5);
  const [minRequests, setMinRequests] = useState(rule?.minRequests && rule.minRequests > 0 ? rule.minRequests : 20);
  const [enabled, setEnabled] = useState(rule?.enabled ?? true);
  const [chosen, setChosen] = useState<string[]>(rule?.channelIds ?? channels.map((c) => c.id));
  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        name, kind, enabled, channelIds: chosen, resolveAfterMinutes: resolveAfter,
        service: service.trim() || null,
      };
      if (continuous(kind)) {
        Object.assign(body, { threshold: Number(threshold), windowMinutes, fireAfterMinutes: fireAfter, endpoint: endpoint.trim() || null });
        if (kind !== 'traffic_below') body.minRequests = minRequests;
      } else if (kind === 'unusual') {
        Object.assign(body, { fireAfterMinutes: fireAfter, endpoint: endpoint.trim() || null });
      }
      return rule ? api.updateAlertRule(projectId, rule.id, body) : api.createAlertRule(projectId, body);
    },
    onSuccess: onDone,
  });
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };
  const minutes = (id: string, value: number, set: (n: number) => void, options: number[]) => (
    <select id={id} className="field w-36" value={value} onChange={(e) => set(Number(e.target.value))}>
      {options.map((m) => <option key={m} value={m}>{f.minutes(m)}</option>)}
    </select>
  );
  return (
    <form onSubmit={submit} className="panel mt-4 grid gap-4 p-4 sm:grid-cols-2" aria-label={rule ? t.editRule : t.newRule}>
      <div className="sm:col-span-2">
        <label htmlFor="rule-name" className="label">{f.name}</label>
        <input id="rule-name" className="field" value={name} maxLength={120} placeholder={f.namePlaceholder} onChange={(e) => setName(e.target.value)} required />
      </div>
      <div>
        <label htmlFor="rule-kind" className="label">{f.kind}</label>
        <select id="rule-kind" className="field" value={kind} onChange={(e) => setKind(e.target.value as AlertKind)}>
          {KINDS.map((k) => <option key={k} value={k}>{t.kinds[k]}</option>)}
        </select>
        <p className="hint mt-1 text-xs">{t.kindHelp[kind]}</p>
      </div>
      {continuous(kind) && (
        <div>
          <label htmlFor="rule-threshold" className="label">{f.threshold} ({f.unit[kind]})</label>
          <input id="rule-threshold" className="field w-40" type="number" step="any" min="0" value={threshold} onChange={(e) => setThreshold(e.target.value)} required />
        </div>
      )}
      <div>
        <label htmlFor="rule-service" className="label">{f.service}</label>
        <input id="rule-service" className="field" value={service} maxLength={255} onChange={(e) => setService(e.target.value)} />
        <p className="hint mt-1 text-xs">{f.serviceHint}</p>
      </div>
      {scoped(kind) && (
        <div>
          <label htmlFor="rule-endpoint" className="label">{f.endpoint}</label>
          <input id="rule-endpoint" className="field" value={endpoint} maxLength={1024} disabled={!service.trim()} onChange={(e) => setEndpoint(e.target.value)} />
          <p className="hint mt-1 text-xs">{f.endpointHint}</p>
        </div>
      )}
      {continuous(kind) && <div><label htmlFor="rule-window" className="label">{f.window}</label>{minutes('rule-window', windowMinutes, setWindow, WINDOWS)}</div>}
      {scoped(kind) && <div><label htmlFor="rule-fire" className="label">{f.fireAfter}</label>{minutes('rule-fire', fireAfter, setFireAfter, [1, 2, 3, 5, 10, 15])}</div>}
      <div><label htmlFor="rule-resolve" className="label">{f.resolveAfter}</label>{minutes('rule-resolve', resolveAfter, setResolveAfter, [1, 2, 5, 10, 15, 30, 60])}</div>
      {continuous(kind) && kind !== 'traffic_below' && (
        <div>
          <label htmlFor="rule-min" className="label">{f.minRequests}</label>
          <div className="flex items-center gap-2"><input id="rule-min" className="field w-28" type="number" min="1" max="100000" value={minRequests} onChange={(e) => setMinRequests(Number(e.target.value))} /><span className="text-sm text-soft">{f.minRequestsUnit}</span></div>
        </div>
      )}
      <fieldset className="sm:col-span-2">
        <legend className="label">{f.channels}</legend>
        {channels.length === 0 ? <p className="hint text-sm">{f.noChannels}</p> : (
          <div className="flex flex-wrap gap-4">
            {channels.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={chosen.includes(c.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, c.id] : chosen.filter((x) => x !== c.id))} />
                {c.name} <span className="text-soft">({c.kind === 'slack' ? t.slack : t.webhook})</span>
              </label>
            ))}
          </div>
        )}
      </fieldset>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />{f.enabled}</label>
      <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
        <button type="submit" className="btn btn-primary" disabled={save.isPending}>{save.isPending ? f.saving : f.save}</button>
        <button type="button" className="btn" onClick={onCancel}>{f.cancel}</button>
        {save.error && <p role="alert" className="text-sm text-danger">{describeError(save.error)}</p>}
      </div>
    </form>
  );
}

function channelStatus(c: AlertChannel): string {
  if (c.failing && c.failingSince) return t.failing(formatTime(c.failingSince));
  if (c.lastFailureAt && (!c.lastSuccessAt || c.lastFailureAt > c.lastSuccessAt)) return t.lastFailed(ago(c.lastFailureAt));
  if (c.lastSuccessAt) return t.lastOk(ago(c.lastSuccessAt));
  return t.neverUsed;
}

function Channels({ projectId, channels, isAdmin }: { projectId: string; channels: AlertChannel[]; isAdmin: boolean }) {
  const api = useApi();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'slack' | 'webhook'>('slack');
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<AlertChannel | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: keys.alertChannels(projectId) }), qc.invalidateQueries({ queryKey: keys.alertRules(projectId) })]);
  const add = useMutation({
    mutationFn: () => api.createAlertChannel(projectId, { name, kind, url }),
    onSuccess: async (c) => { setName(''); setUrl(''); setSecret(c.signingSecret ?? null); await refresh(); },
  });
  const test = useMutation({ mutationFn: (id: string) => api.testAlertChannel(projectId, id), onSuccess: () => setNotice(t.testQueued) });
  const remove = useMutation({ mutationFn: (id: string) => api.deleteAlertChannel(projectId, id), onSuccess: async () => { setDeleting(null); await refresh(); } });

  return (
    <div className="mt-4">
      {channels.length === 0 ? <EmptyState title={t.noChannels}>{t.channelsSubtitle}</EmptyState> : (
        <ul className="space-y-2">
          {channels.map((c) => (
            <li key={c.id} className="panel flex flex-wrap items-center gap-3 p-4" data-testid="channel">
              <div className="min-w-[14rem] flex-1">
                <p className="font-semibold">{c.name} <span className="text-sm font-normal text-soft">· {c.kind === 'slack' ? t.slack : t.webhook}</span></p>
                <p className="font-mono text-xs text-soft">{c.hint}</p>
                <p className={`text-sm ${c.failing ? 'text-danger' : 'text-soft'}`}>{channelStatus(c)}</p>
              </div>
              {isAdmin && (
                <div className="flex gap-2">
                  <button type="button" className="btn h-8" onClick={() => { setNotice(null); test.mutate(c.id); }}>{t.sendTest}</button>
                  <button type="button" className="btn btn-danger h-8" onClick={() => setDeleting(c)}>{t.deleteChannel}</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <div aria-live="polite" className="mt-2 text-sm">{notice && <p className="text-accent">{notice}</p>}</div>
      {isAdmin && (
        <form onSubmit={(e) => { e.preventDefault(); add.mutate(); }} className="panel mt-4 grid gap-4 p-4 sm:grid-cols-[1fr_10rem]" aria-label={t.newChannel}>
          <div>
            <label htmlFor="channel-name" className="label">{t.channelName}</label>
            <input id="channel-name" className="field" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div>
            <label htmlFor="channel-kind" className="label">{t.channelKind}</label>
            <select id="channel-kind" className="field" value={kind} onChange={(e) => setKind(e.target.value as 'slack' | 'webhook')}>
              <option value="slack">{t.slack}</option>
              <option value="webhook">{t.webhook}</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="channel-url" className="label">{t.channelUrl}</label>
            <input id="channel-url" className="field font-mono" type="url" autoComplete="off" spellCheck={false} value={url} onChange={(e) => setUrl(e.target.value)} required />
            <p className="hint mt-1 text-xs">{kind === 'slack' ? t.slackHint : t.webhookHint}</p>
          </div>
          <div className="flex items-center gap-3 sm:col-span-2">
            <button type="submit" className="btn btn-primary" disabled={add.isPending}>{add.isPending ? t.adding : t.addChannel}</button>
            {add.error && <p role="alert" className="text-sm text-danger">{describeError(add.error)}</p>}
          </div>
        </form>
      )}
      {test.error && <p role="alert" className="mt-2 text-sm text-danger">{describeError(test.error)}</p>}
      <ShownOnceDialog secret={secret} title={t.secretTitle} body={t.secretBody} onDone={() => setSecret(null)} />
      <ConfirmDialog
        open={deleting !== null}
        title={deleting ? t.deleteChannelTitle(deleting.name) : ''}
        body={t.deleteChannelBody}
        confirmLabel={t.deleteChannel}
        busy={remove.isPending}
        onCancel={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
    </div>
  );
}
