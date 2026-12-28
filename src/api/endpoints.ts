import type { ApiClient } from './client';
import {
  addMemberResultSchema,
  apiKeyListSchema,
  createdKeySchema,
  diagnosticsSchema,
  edgeTracesSchema,
  facetsSchema,
  inviteListSchema,
  logListSchema,
  meSchema,
  memberListSchema,
  projectListSchema,
  projectSchema,
  retentionSchema,
  alertRuleSchema,
  alertRuleListSchema,
  alertChannelSchema,
  alertChannelListSchema,
  alertListSchema,
  deploymentListSchema,
  anomalyListSchema,
  anomalySeriesSchema,
  healthSchema,
  incidentListSchema,
  incidentDetailSchema,
  searchResultSchema,
  serviceMapSchema,
  metricsSchema,
  endpointsSchema,
  endpointDetailSchema,
  slowQueriesSchema,
  errorListSchema,
  errorDetailSchema,
  errorStatusChangeSchema,
  type ErrorStatus,
  traceDetailSchema,
  traceLogsSchema,
  type KeyScope,
  type Role,
} from './schemas';

const p = (projectId: string) => `/api/v1/projects/${encodeURIComponent(projectId)}`;

/** Every call the app makes to TraceLens, in one place. */
export function endpoints(client: ApiClient) {
  return {
    me: (signal?: AbortSignal) => client.request('/api/v1/me', { schema: meSchema, signal }),
    listProjects: (signal?: AbortSignal) =>
      client.request('/api/v1/projects', { schema: projectListSchema, signal }).then((r) => r.projects),
    createProject: (name: string) =>
      client.request('/api/v1/projects', { method: 'POST', body: { name }, schema: projectSchema }),

    searchTraces: (projectId: string, query: URLSearchParams, signal?: AbortSignal) =>
      client.request(`${p(projectId)}/traces`, { query, schema: searchResultSchema, signal }),
    getTrace: (projectId: string, traceId: string, signal?: AbortSignal) =>
      client.request(`${p(projectId)}/traces/${encodeURIComponent(traceId)}`, { schema: traceDetailSchema, signal }),
    facets: (projectId: string, query: URLSearchParams, signal?: AbortSignal) =>
      client.request(`${p(projectId)}/facets`, { query, schema: facetsSchema, signal }),

    searchLogs: (projectId: string, query: URLSearchParams, signal?: AbortSignal) =>
      client.request(`${p(projectId)}/logs`, { query, schema: logListSchema, signal }),
    traceLogs: (projectId: string, traceId: string, signal?: AbortSignal) =>
      client.request(`${p(projectId)}/traces/${encodeURIComponent(traceId)}/logs`, { schema: traceLogsSchema, signal }),

    diagnostics: (projectId: string, traceId: string, signal?: AbortSignal) =>
      client.request(`${p(projectId)}/traces/${encodeURIComponent(traceId)}/diagnostics`, { schema: diagnosticsSchema, signal }),

    serviceMap: (projectId: string, query: URLSearchParams, signal?: AbortSignal) =>
      client.request(`${p(projectId)}/service-map`, { query, schema: serviceMapSchema, signal }),
    edgeTraces: (projectId: string, caller: string, callee: string, query: URLSearchParams, signal?: AbortSignal) =>
      client.request(
        `${p(projectId)}/service-map/edges/${encodeURIComponent(caller)}/${encodeURIComponent(callee)}/traces`,
        { query, schema: edgeTracesSchema, signal },
      ),

    metrics: (projectId: string, query: URLSearchParams, signal?: AbortSignal) =>
      client.request(`${p(projectId)}/metrics`, { query, schema: metricsSchema, signal }),
    endpoints: (projectId: string, query: URLSearchParams, signal?: AbortSignal) =>
      client.request(`${p(projectId)}/endpoints`, { query, schema: endpointsSchema, signal }),
    endpointDetail: (projectId: string, query: URLSearchParams, signal?: AbortSignal) =>
      client.request(`${p(projectId)}/endpoints/detail`, { query, schema: endpointDetailSchema, signal }),
    slowQueries: (projectId: string, query: URLSearchParams, signal?: AbortSignal) =>
      client.request(`${p(projectId)}/slow-queries`, { query, schema: slowQueriesSchema, signal }),

    openLive: (projectId: string, signal?: AbortSignal) => client.open(`${p(projectId)}/live`, { signal }),
    errors: (projectId: string, query: URLSearchParams, signal?: AbortSignal) =>
      client.request(`${p(projectId)}/errors`, { query, schema: errorListSchema, signal }),
    errorDetail: (projectId: string, query: URLSearchParams, signal?: AbortSignal) =>
      client.request(`${p(projectId)}/errors/detail`, { query, schema: errorDetailSchema, signal }),
    setErrorStatus: (projectId: string, fingerprint: string, status: ErrorStatus) =>
      client.request(`${p(projectId)}/errors/status`, { method: 'PUT', body: { fingerprint, status }, schema: errorStatusChangeSchema }),

    listMembers: (projectId: string) =>
      client.request(`${p(projectId)}/members`, { schema: memberListSchema }).then((r) => r.members),
    addMember: (projectId: string, email: string, role: Role) =>
      client.request(`${p(projectId)}/members`, {
        method: 'POST',
        body: { email, role },
        schema: addMemberResultSchema,
      }),
    changeRole: (projectId: string, userId: string, role: Role) =>
      client.request(`${p(projectId)}/members/${encodeURIComponent(userId)}`, { method: 'PATCH', body: { role } }),
    removeMember: (projectId: string, userId: string) =>
      client.request(`${p(projectId)}/members/${encodeURIComponent(userId)}`, { method: 'DELETE' }),
    listInvites: (projectId: string) =>
      client.request(`${p(projectId)}/invites`, { schema: inviteListSchema }).then((r) => r.invites),
    cancelInvite: (projectId: string, email: string) =>
      client.request(`${p(projectId)}/invites/${encodeURIComponent(email)}`, { method: 'DELETE' }),

    listKeys: (projectId: string) =>
      client.request(`${p(projectId)}/api-keys`, { schema: apiKeyListSchema }).then((r) => r.keys),
    createKey: (projectId: string, name: string, scope: KeyScope) =>
      client.request(`${p(projectId)}/api-keys`, { method: 'POST', body: { name, scope }, schema: createdKeySchema }),
    revokeKey: (projectId: string, keyId: string) =>
      client.request(`${p(projectId)}/api-keys/${encodeURIComponent(keyId)}`, { method: 'DELETE' }),

    alerts: (projectId: string, signal?: AbortSignal) =>
      client.request(`${p(projectId)}/alerts`, { schema: alertListSchema, signal }),
    alertRules: (projectId: string, signal?: AbortSignal) =>
      client.request(`${p(projectId)}/alert-rules`, { schema: alertRuleListSchema, signal }).then((r) => r.rules),
    createAlertRule: (projectId: string, rule: Record<string, unknown>) =>
      client.request(`${p(projectId)}/alert-rules`, { method: 'POST', body: rule, schema: alertRuleSchema }),
    updateAlertRule: (projectId: string, ruleId: string, rule: Record<string, unknown>) =>
      client.request(`${p(projectId)}/alert-rules/${encodeURIComponent(ruleId)}`, { method: 'PUT', body: rule, schema: alertRuleSchema }),
    deleteAlertRule: (projectId: string, ruleId: string) =>
      client.request(`${p(projectId)}/alert-rules/${encodeURIComponent(ruleId)}`, { method: 'DELETE' }),
    muteAlertRule: (projectId: string, ruleId: string, minutes: 60 | 1440 | null) =>
      client.request(`${p(projectId)}/alert-rules/${encodeURIComponent(ruleId)}/mute`, { method: 'POST', body: { minutes }, schema: alertRuleSchema }),
    unmuteAlertRule: (projectId: string, ruleId: string) =>
      client.request(`${p(projectId)}/alert-rules/${encodeURIComponent(ruleId)}/mute`, { method: 'DELETE', schema: alertRuleSchema }),
    alertChannels: (projectId: string, signal?: AbortSignal) =>
      client.request(`${p(projectId)}/alert-channels`, { schema: alertChannelListSchema, signal }).then((r) => r.channels),
    createAlertChannel: (projectId: string, channel: { name: string; kind: 'slack' | 'webhook'; url: string }) =>
      client.request(`${p(projectId)}/alert-channels`, { method: 'POST', body: channel, schema: alertChannelSchema }),
    deleteAlertChannel: (projectId: string, channelId: string) =>
      client.request(`${p(projectId)}/alert-channels/${encodeURIComponent(channelId)}`, { method: 'DELETE' }),
    testAlertChannel: (projectId: string, channelId: string) =>
      client.request(`${p(projectId)}/alert-channels/${encodeURIComponent(channelId)}/test`, { method: 'POST' }),

    deployments: (projectId: string, q: { from?: string; to?: string; service?: string; impact?: boolean; limit?: number; offset?: number }, signal?: AbortSignal) => {
      const params = new URLSearchParams();
      if (q.from) params.set('from', q.from);
      if (q.to) params.set('to', q.to);
      if (q.service) params.set('service', q.service);
      if (q.impact === false) params.set('impact', 'false');
      if (q.limit) params.set('limit', String(q.limit));
      if (q.offset) params.set('offset', String(q.offset));
      const qs = params.toString();
      return client.request(`${p(projectId)}/deployments${qs ? `?${qs}` : ''}`, { schema: deploymentListSchema, signal });
    },

    anomalies: (projectId: string, q: { from?: string; to?: string; service?: string; limit?: number; offset?: number }, signal?: AbortSignal) => {
      const params = new URLSearchParams();
      if (q.from) params.set('from', q.from);
      if (q.to) params.set('to', q.to);
      if (q.service) params.set('service', q.service);
      if (q.limit) params.set('limit', String(q.limit));
      if (q.offset) params.set('offset', String(q.offset));
      const qs = params.toString();
      return client.request(`${p(projectId)}/anomalies${qs ? `?${qs}` : ''}`, { schema: anomalyListSchema, signal });
    },
    anomalySeries: (projectId: string, q: { service: string; endpoint?: string; hours?: number }, signal?: AbortSignal) => {
      const params = new URLSearchParams({ service: q.service });
      if (q.endpoint) params.set('endpoint', q.endpoint);
      if (q.hours) params.set('hours', String(q.hours));
      return client.request(`${p(projectId)}/anomalies/series?${params.toString()}`, { schema: anomalySeriesSchema, signal });
    },

    health: (projectId: string, q: { service?: string; hours?: number }, signal?: AbortSignal) => {
      const params = new URLSearchParams();
      if (q.service) params.set('service', q.service);
      if (q.hours) params.set('hours', String(q.hours));
      const qs = params.toString();
      return client.request(`${p(projectId)}/health${qs ? `?${qs}` : ''}`, { schema: healthSchema, signal });
    },

    incidents: (projectId: string, q: { status?: 'all' | 'open' | 'resolved'; limit?: number; offset?: number }, signal?: AbortSignal) => {
      const params = new URLSearchParams();
      if (q.status && q.status !== 'all') params.set('status', q.status);
      if (q.limit) params.set('limit', String(q.limit));
      if (q.offset) params.set('offset', String(q.offset));
      const qs = params.toString();
      return client.request(`${p(projectId)}/incidents${qs ? `?${qs}` : ''}`, { schema: incidentListSchema, signal });
    },
    incident: (projectId: string, incidentId: string, signal?: AbortSignal) =>
      client.request(`${p(projectId)}/incidents/${encodeURIComponent(incidentId)}`, { schema: incidentDetailSchema, signal }),
    acknowledgeIncident: (projectId: string, incidentId: string) =>
      client.request(`${p(projectId)}/incidents/${encodeURIComponent(incidentId)}/acknowledge`, { method: 'POST', schema: incidentDetailSchema }),
    resolveIncident: (projectId: string, incidentId: string) =>
      client.request(`${p(projectId)}/incidents/${encodeURIComponent(incidentId)}/resolve`, { method: 'POST', schema: incidentDetailSchema }),
    addIncidentNote: (projectId: string, incidentId: string, text: string) =>
      client.request(`${p(projectId)}/incidents/${encodeURIComponent(incidentId)}/notes`, { method: 'POST', body: { text }, schema: incidentDetailSchema }),
    setIncidentSettings: (projectId: string, fromAnomalies: boolean) =>
      client.request(`${p(projectId)}/incident-settings`, { method: 'PUT', body: { fromAnomalies } }),

    getRetention: (projectId: string, signal?: AbortSignal) =>
      client.request(`${p(projectId)}/retention`, { schema: retentionSchema, signal }),
    setRetention: (projectId: string, days: number) =>
      client.request(`${p(projectId)}/retention`, { method: 'PUT', body: { days }, schema: retentionSchema }),
    cancelRetention: (projectId: string) =>
      client.request(`${p(projectId)}/retention/pending`, { method: 'DELETE', schema: retentionSchema }),
  };
}

export type Api = ReturnType<typeof endpoints>;
