import { z } from 'zod';

const iso = z.string();
const status = z.string(); // STATUS_CODE_ERROR, STATUS_CODE_OK, STATUS_CODE_UNSET

export const roleSchema = z.enum(['owner', 'admin', 'viewer']);
export type Role = z.infer<typeof roleSchema>;

export const meSchema = z.object({ id: z.string(), email: z.string().nullable(), displayName: z.string().nullable() });

// retentionDays (M10): the project's effective retention limit; optional so older servers still parse
export const projectSchema = z.object({ id: z.string(), name: z.string(), role: roleSchema, createdAt: iso, retentionDays: z.number().int().positive().optional(), firingAlerts: z.number().int().nonnegative().optional() });
export type Project = z.infer<typeof projectSchema>;
export const projectListSchema = z.object({ projects: z.array(projectSchema) });

export const memberSchema = z.object({
  userId: z.string(),
  email: z.string().nullable(),
  displayName: z.string().nullable(),
  role: roleSchema,
  createdAt: iso,
});
export type Member = z.infer<typeof memberSchema>;
export const memberListSchema = z.object({ members: z.array(memberSchema) });

export const inviteSchema = z.object({ email: z.string(), role: roleSchema, createdAt: iso });
export type Invite = z.infer<typeof inviteSchema>;
export const inviteListSchema = z.object({ invites: z.array(inviteSchema) });
export const addMemberResultSchema = z.object({ status: z.enum(['added', 'invited']) });

export const keyScopeSchema = z.enum(['ingest', 'read']);
export type KeyScope = z.infer<typeof keyScopeSchema>;
export const apiKeySchema = z.object({
  id: z.string(),
  name: z.string(),
  prefix: z.string(),
  scope: keyScopeSchema,
  createdAt: iso,
  lastUsedAt: iso.nullable(),
  revokedAt: iso.nullable(),
});
export type ApiKey = z.infer<typeof apiKeySchema>;
export const apiKeyListSchema = z.object({ keys: z.array(apiKeySchema) });
export const createdKeySchema = z.object({ id: z.string(), prefix: z.string(), scope: keyScopeSchema, key: z.string() });
export type CreatedKey = z.infer<typeof createdKeySchema>;

export const traceSummarySchema = z.object({
  traceId: z.string(),
  startTime: iso,
  durationNs: z.number(),
  spanCount: z.number(),
  serviceCount: z.number(),
  services: z.array(z.string()),
  errorCount: z.number(),
  hasError: z.boolean(),
  rootPresent: z.boolean(),
  rootService: z.string().nullable(),
  rootName: z.string().nullable(),
  rootStatusCode: status.nullable(),
  rootHttpStatus: z.number().nullable(),
  firstSpanService: z.string().nullable(),
  firstSpanName: z.string().nullable(),
  rootCount: z.number(),
  completeness: z.enum(['complete', 'partial']),
});
export type TraceSummary = z.infer<typeof traceSummarySchema>;

export const searchResultSchema = z.object({
  traces: z.array(traceSummarySchema),
  nextCursor: z.string().nullable(),
  from: iso,
  to: iso,
});
export type SearchResult = z.infer<typeof searchResultSchema>;

export const eventSchema = z.object({
  name: z.string(),
  timeUnixNano: z.string().optional(),
  attributes: z.record(z.string(), z.unknown()).optional(),
});
export type SpanEvent = z.infer<typeof eventSchema>;

export const spanSchema = z.object({
  spanId: z.string(),
  parentSpanId: z.string().nullable(),
  parentStatus: z.enum(['root', 'linked', 'missing', 'cycle']),
  groupIndex: z.number(),
  depth: z.number(),
  serviceName: z.string(),
  name: z.string(),
  kind: z.string().nullable(),
  startOffsetNs: z.number(),
  durationNs: z.number(),
  statusCode: status.nullable(),
  statusMessage: z.string().nullable(),
  attributes: z.record(z.string(), z.unknown()).nullable().optional(),
  events: z.array(eventSchema).nullable().optional(),
});
export type Span = z.infer<typeof spanSchema>;

export const traceDetailSchema = traceSummarySchema.extend({
  missingParentIds: z.array(z.string()),
  cycleCount: z.number(),
  groupCount: z.number(),
  truncated: z.boolean(),
  spans: z.array(spanSchema),
});
export type TraceDetail = z.infer<typeof traceDetailSchema>;

export const facetsSchema = z.object({
  from: iso,
  to: iso,
  sampled: z.boolean(),
  services: z.array(z.object({ name: z.string(), count: z.number() })),
  endpoints: z.array(z.object({ name: z.string(), count: z.number() })),
  logServices: z.array(z.object({ name: z.string(), count: z.number() })).optional().default([]),
  logsSampled: z.boolean().optional().default(false),
});
export type Facets = z.infer<typeof facetsSchema>;

export const logLevelSchema = z.enum(['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL', 'UNSPECIFIED']);
export type LogLevel = z.infer<typeof logLevelSchema>;

export const logSchema = z.object({
  id: z.string(),
  time: iso,
  observedTime: iso.nullable(),
  severityNumber: z.number(),
  severity: z.string(),
  level: logLevelSchema,
  serviceName: z.string(),
  body: z.string(),
  bodyTruncated: z.boolean(),
  attributes: z.record(z.string(), z.unknown()).nullable().optional(),
  resourceAttributes: z.record(z.string(), z.unknown()).nullable().optional(),
  traceId: z.string().nullable(),
  spanId: z.string().nullable(),
});
export type LogEntry = z.infer<typeof logSchema>;

export const logListSchema = z.object({
  logs: z.array(logSchema),
  nextCursor: z.string().nullable(),
  from: iso,
  to: iso,
});
export type LogList = z.infer<typeof logListSchema>;

export const traceLogsSchema = z.object({
  traceId: z.string(),
  truncated: z.boolean(),
  logs: z.array(logSchema),
});
export type TraceLogs = z.infer<typeof traceLogsSchema>;

export const evidenceSchema = z.object({
  kind: z.enum(['span', 'log']),
  spanId: z.string().nullable(),
  logId: z.string().nullable().optional(),
  role: z.string(),
  value: z.string().nullable().optional(),
});
export type Evidence = z.infer<typeof evidenceSchema>;

export const findingSchema = z.object({
  id: z.string(),
  rule: z.string(),
  severity: z.enum(['problem', 'warning', 'note']),
  title: z.string(),
  explanation: z.string(),
  confidence: z.enum(['high', 'medium', 'low']),
  impactNs: z.number().nullable(),
  impactPercent: z.number().nullable(),
  evidence: z.array(evidenceSchema),
});
export type Finding = z.infer<typeof findingSchema>;

export const diagnosticsSchema = z.object({
  traceId: z.string(),
  completeness: z.enum(['complete', 'partial']),
  partial: z.boolean(),
  findings: z.array(findingSchema),
  summary: z.object({
    durationNs: z.number(),
    criticalPath: z.array(z.string()),
    selfTimeByService: z.array(z.object({ service: z.string(), selfNs: z.number() })),
  }),
});
export type Diagnostics = z.infer<typeof diagnosticsSchema>;

export const mapNodeSchema = z.object({
  service: z.string(),
  spanCount: z.number(),
  failedSpans: z.number(),
  errorRate: z.number(),
  p95DurationNs: z.number(),
});
export type MapNode = z.infer<typeof mapNodeSchema>;

export const mapEdgeSchema = z.object({
  caller: z.string(),
  callee: z.string(),
  calls: z.number(),
  failedCalls: z.number(),
  errorRate: z.number(),
  p50DurationNs: z.number(),
  p95DurationNs: z.number(),
  totalDurationNs: z.number(),
});
export type MapEdge = z.infer<typeof mapEdgeSchema>;

export const serviceMapSchema = z.object({
  from: iso,
  to: iso,
  service: z.string().nullable(),
  sampled: z.boolean(),
  unknownCallerCount: z.number(),
  nodes: z.array(mapNodeSchema),
  edges: z.array(mapEdgeSchema),
});
export type ServiceMap = z.infer<typeof serviceMapSchema>;

export const edgeTracesSchema = z.object({
  caller: z.string(),
  callee: z.string(),
  traces: z.array(
    z.object({
      traceId: z.string(),
      label: z.enum(['failing', 'slowest']),
      startTime: iso,
      callDurationNs: z.number(),
      failed: z.boolean(),
      traceDurationNs: z.number().nullable(),
      rootName: z.string().nullable(),
    }),
  ),
});
export type EdgeTraces = z.infer<typeof edgeTracesSchema>;

const statsFields = {
  requests: z.number(),
  failed: z.number(),
  errorRate: z.number(),
  p50Ns: z.number(),
  p95Ns: z.number(),
  p99Ns: z.number(),
};

export const metricsPointSchema = z.object({ time: iso, ...statsFields });
export type MetricsPoint = z.infer<typeof metricsPointSchema>;

export const metricsSchema = z.object({
  from: iso,
  to: iso,
  bucketSeconds: z.number(),
  sampled: z.boolean(),
  tracesWithoutRoot: z.number(),
  totals: z.object({ ...statsFields, totalNs: z.number() }),
  series: z.array(metricsPointSchema),
});
export type Metrics = z.infer<typeof metricsSchema>;

export const endpointChangeSchema = z.object({
  comparable: z.boolean(),
  previousRequests: z.number(),
  p95ChangePercent: z.number().nullable().optional(),
  previousP95Ns: z.number().optional(),
  errorRateChange: z.number().optional(),
});
export type EndpointChange = z.infer<typeof endpointChangeSchema>;

export const endpointRowSchema = z.object({
  service: z.string(),
  endpoint: z.string(),
  ...statsFields,
  totalNs: z.number(),
  slowestTraceId: z.string().nullable(),
  change: endpointChangeSchema,
});
export type EndpointRow = z.infer<typeof endpointRowSchema>;

export const endpointsSchema = z.object({
  from: iso,
  to: iso,
  sampled: z.boolean(),
  offset: z.number(),
  hasMore: z.boolean(),
  endpoints: z.array(endpointRowSchema),
});
export type Endpoints = z.infer<typeof endpointsSchema>;

export const exampleTraceSchema = z.object({ traceId: z.string(), startTime: iso, durationNs: z.number(), failed: z.boolean() });
export type ExampleTrace = z.infer<typeof exampleTraceSchema>;

export const endpointDetailSchema = metricsSchema.extend({
  service: z.string(),
  endpoint: z.string(),
  slowest: z.array(exampleTraceSchema),
  failing: z.array(exampleTraceSchema),
  calledServices: z.array(z.object({ service: z.string(), calls: z.number() })),
});
export type EndpointDetail = z.infer<typeof endpointDetailSchema>;

export const slowStatementSchema = z.object({
  statement: z.string().nullable(),
  hidden: z.boolean(),
  system: z.string(),
  calls: z.number(),
  failed: z.number(),
  p50Ns: z.number(),
  p95Ns: z.number(),
  totalNs: z.number(),
  slowestTraceId: z.string(),
  slowestSpanId: z.string(),
  slowestNs: z.number(),
  services: z.array(z.string()),
});
export type SlowStatement = z.infer<typeof slowStatementSchema>;

export const slowQueriesSchema = z.object({
  from: iso,
  to: iso,
  sampled: z.boolean(),
  statements: z.array(slowStatementSchema),
});
export type SlowQueries = z.infer<typeof slowQueriesSchema>;

export const errorStatusSchema = z.enum(['open', 'resolved', 'ignored']);
export type ErrorStatus = z.infer<typeof errorStatusSchema>;

const errorExampleRefSchema = z.object({ traceId: z.string(), spanId: z.string() });

export const errorTrendSchema = z.object({
  previousOccurrences: z.number(),
  isNew: z.boolean(),
  changePercent: z.number().nullable(),
});

export const errorGroupSchema = z.object({
  fingerprint: z.string(),
  version: z.number(),
  title: z.string(),
  service: z.string(),
  spanNames: z.array(z.string()),
  occurrences: z.number(),
  traces: z.number(),
  firstSeen: iso,
  lastSeen: iso,
  status: errorStatusSchema,
  cameBack: z.boolean(),
  cameBackAt: iso.nullable(),
  collision: z.boolean(),
  example: errorExampleRefSchema,
  trend: errorTrendSchema,
});
export type ErrorGroup = z.infer<typeof errorGroupSchema>;

export const errorListSchema = z.object({
  from: iso,
  to: iso,
  fingerprintVersion: z.number(),
  sampled: z.boolean(),
  offset: z.number(),
  hasMore: z.boolean(),
  errors: z.array(errorGroupSchema),
});
export type ErrorList = z.infer<typeof errorListSchema>;

export const errorDetailSchema = errorGroupSchema.extend({
  frames: z.array(z.string()),
  from: iso,
  to: iso,
  fingerprintVersion: z.number(),
  sampled: z.boolean(),
  bucketSeconds: z.number(),
  series: z.array(z.object({ time: iso, occurrences: z.number() })),
  examples: z.array(
    z.object({
      traceId: z.string(),
      spanId: z.string(),
      startTime: iso,
      durationNs: z.number(),
      occurrencesInTrace: z.number(),
      label: z.enum(['newest', 'most_failures']),
    }),
  ),
  statusInfo: z.object({
    status: errorStatusSchema,
    storedStatus: errorStatusSchema,
    cameBack: z.boolean(),
    cameBackAt: iso.nullable(),
    changedAt: iso.nullable(),
    changedBy: z.string().nullable(),
  }),
  history: z.array(z.object({ from: errorStatusSchema, to: errorStatusSchema, at: iso, by: z.string().nullable() })),
});
export type ErrorDetail = z.infer<typeof errorDetailSchema>;

export const errorStatusChangeSchema = z.object({ fingerprint: z.string(), status: errorStatusSchema, changed: z.boolean() });

// ---- retention (M10) ----
export const retentionActionSchema = z.enum(['requested', 'applied', 'cancelled', 'lengthened']);
export const retentionSchema = z.object({
  days: z.number().int(),
  defaultDays: z.number().int(),
  minDays: z.number().int(),
  maxDays: z.number().int(),
  choices: z.array(z.number().int()),
  shortenDelayHours: z.number().int().nonnegative(),
  pending: z.object({ days: z.number().int(), effectiveAt: iso, requestedBy: z.string().nullable() }).nullable(),
  canChange: z.boolean(),
  changes: z.array(z.object({
    fromDays: z.number().int(),
    toDays: z.number().int(),
    action: retentionActionSchema,
    effectiveAt: iso.nullable(),
    changedBy: z.string().nullable(),
    changedAt: iso,
  })),
  lastRun: z.object({ at: iso, finished: z.boolean(), tracesRemoved: z.number(), logsRemoved: z.number(), daysDropped: z.number() }).nullable(),
});
export type Retention = z.infer<typeof retentionSchema>;

// ---- alerts (M11a) ----
export const alertKindSchema = z.enum(['error_rate', 'p95', 'traffic_below', 'new_error_group', 'error_came_back', 'unusual']);
export type AlertKind = z.infer<typeof alertKindSchema>;
export const alertRuleSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: alertKindSchema,
  service: z.string().nullable(),
  endpoint: z.string().nullable(),
  threshold: z.number().nullable(),
  windowMinutes: z.number().int(),
  fireAfterMinutes: z.number().int(),
  resolveAfterMinutes: z.number().int(),
  minRequests: z.number().int(),
  enabled: z.boolean(),
  mutedUntil: z.string().nullable(),
  channelIds: z.array(z.string()),
  state: z.enum(['ok', 'pending', 'firing']).optional(),
  noData: z.boolean().optional(),
  cantCheck: z.boolean().optional(),
  lastValue: z.number().nullable().optional(),
  lastRequests: z.number().nullable().optional(),
  lastChecked: iso.nullable().optional(),
});
export type AlertRule = z.infer<typeof alertRuleSchema>;
export const alertRuleListSchema = z.object({ rules: z.array(alertRuleSchema) });
export const alertChannelSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(['slack', 'webhook']),
  hint: z.string(),
  createdAt: iso,
  lastSuccessAt: iso.nullable().optional(),
  lastFailureAt: iso.nullable().optional(),
  failingSince: iso.nullable().optional(),
  failing: z.boolean().optional(),
  signingSecret: z.string().nullable().optional(),
});
export type AlertChannel = z.infer<typeof alertChannelSchema>;
export const alertChannelListSchema = z.object({ channels: z.array(alertChannelSchema) });
export const alertEventSchema = z.object({
  at: iso,
  kind: z.enum(['pending', 'firing', 'resolved', 'error_group', 'cant_check', 'checked']),
  value: z.number().nullable(),
  requests: z.number().nullable(),
  service: z.string().nullable(),
  fingerprint: z.string().nullable(),
});
export const alertSchema = z.object({
  id: z.string(),
  ruleId: z.string(),
  ruleName: z.string(),
  kind: alertKindSchema,
  service: z.string().nullable(),
  endpoint: z.string().nullable(),
  threshold: z.number().nullable(),
  unit: z.string(),
  startedAt: iso,
  resolvedAt: iso.nullable(),
  firstValue: z.number().nullable(),
  peakValue: z.number().nullable(),
  lastValue: z.number().nullable(),
  muted: z.boolean(),
  incidentId: z.string().nullable().optional(),
  incidentNumber: z.number().nullable().optional(),
  events: z.array(alertEventSchema),
});
export type Alert = z.infer<typeof alertSchema>;
export const alertListSchema = z.object({ firing: z.array(alertSchema), recent: z.array(alertSchema) });
export type AlertList = z.infer<typeof alertListSchema>;

// ---- deployments (M11b) ----
const impactWindowSchema = z.object({ requests: z.number(), errorRate: z.number().nullable(), p95Ms: z.number().nullable(), partial: z.boolean() });
export const deploymentSchema = z.object({
  id: z.string(),
  service: z.string(),
  version: z.string(),
  environment: z.string().nullable(),
  commit: z.string().nullable(),
  url: z.string().nullable(),
  reported: z.boolean(),
  detected: z.boolean(),
  deployedAt: iso,
  impact: z.object({ before: impactWindowSchema, after: impactWindowSchema.nullable(), afterMinutes: z.number() }).optional(),
});
export type Deployment = z.infer<typeof deploymentSchema>;
export type ImpactWindow = z.infer<typeof impactWindowSchema>;
export const deploymentListSchema = z.object({ deployments: z.array(deploymentSchema), offset: z.number(), hasMore: z.boolean(), compareMinutes: z.number() });

// ---- anomalies (M11c) ----
export const anomalySchema = z.object({
  id: z.string(),
  service: z.string(),
  endpoint: z.string().nullable(),
  metric: z.enum(['error_rate', 'p95']),
  periodStart: iso,
  periodMinutes: z.number(),
  value: z.number(),
  usual: z.number(),
  usualLow: z.number(),
  usualHigh: z.number(),
  deviations: z.number(),
  requests: z.number(),
});
export type Anomaly = z.infer<typeof anomalySchema>;
export const anomalyListSchema = z.object({
  computedTo: iso.nullable(),
  anomalies: z.array(anomalySchema),
  offset: z.number(),
  hasMore: z.boolean(),
  current: z.array(anomalySchema),
  services: z.array(z.object({ service: z.string(), enoughHistory: z.boolean(), unusualNow: z.number() })),
  settings: z.object({
    baselineHours: z.number(),
    minHistoryHours: z.number(),
    deviations: z.number(),
    minRequests: z.number(),
    minErrorRatePoints: z.number(),
    minP95Percent: z.number(),
    minP95Ms: z.number(),
  }),
});
export type AnomalyList = z.infer<typeof anomalyListSchema>;
const usualSchema = z.object({ median: z.number(), low: z.number(), high: z.number(), periods: z.number() });
const anomalyMetricSchema = z.object({
  usual: usualSchema.nullable(),
  latest: z.object({ value: z.number(), unusual: z.boolean(), deviations: z.number() }).nullable(),
});
export type AnomalyMetric = z.infer<typeof anomalyMetricSchema>;
export const anomalySeriesSchema = z.object({
  service: z.string(),
  endpoint: z.string().nullable(),
  hours: z.number(),
  computedTo: iso.nullable(),
  periodMinutes: z.number(),
  periods: z.array(z.object({ start: iso, requests: z.number(), errorRate: z.number(), p95Ms: z.number(), partial: z.boolean() })),
  history: z.object({ enough: z.boolean(), firstSeen: iso.nullable(), needHours: z.number(), baselineHours: z.number() }),
  errorRate: anomalyMetricSchema,
  p95: anomalyMetricSchema,
  latest: z.object({ start: iso, requests: z.number() }).nullable(),
  endpoints: z.array(z.string()),
});
export type AnomalySeries = z.infer<typeof anomalySeriesSchema>;

// ---- health score (M11d) ----
export const healthLabelSchema = z.enum(['healthy', 'degraded', 'unhealthy', 'not_enough_traffic']);
export type HealthLabel = z.infer<typeof healthLabelSchema>;
export const serviceHealthSchema = z.object({
  service: z.string(),
  score: z.number().nullable(),
  label: healthLabelSchema,
  requests: z.number(),
  errorRate: z.number(),
  p95Ms: z.number(),
  usualP95Ms: z.number().nullable(),
  firingAlerts: z.number(),
  newGroups: z.number(),
  returnedGroups: z.number(),
  partial: z.boolean(),
  points: z.object({ errorRate: z.number(), latency: z.number(), alerts: z.number(), errorGroups: z.number() }),
  history: z.array(z.object({ at: iso, score: z.number().nullable() })),
});
export type ServiceHealth = z.infer<typeof serviceHealthSchema>;
export const healthSchema = z.object({
  at: iso.nullable(),
  fresh: z.boolean(),
  windowMinutes: z.number(),
  minRequests: z.number(),
  hours: z.number(),
  services: z.array(serviceHealthSchema),
});
export type Health = z.infer<typeof healthSchema>;

// ---- incidents (M11e) ----
export const incidentStatusSchema = z.enum(['open', 'acknowledged', 'resolved']);
export type IncidentStatus = z.infer<typeof incidentStatusSchema>;
export const incidentSchema = z.object({
  id: z.string(),
  number: z.number(),
  service: z.string().nullable(),
  title: z.string(),
  status: incidentStatusSchema,
  openedAt: iso,
  acknowledgedAt: iso.nullable(),
  acknowledgedBy: z.string().nullable(),
  resolvedAt: iso.nullable(),
  resolvedBy: z.string().nullable(),
  quietSince: iso.nullable(),
  reopened: z.number(),
  deployment: z.object({ id: z.string().nullable(), version: z.string(), at: iso, minutesBefore: z.number() }).nullable(),
  alerts: z.number(),
  firing: z.number(),
  anomalies: z.number(),
});
export type Incident = z.infer<typeof incidentSchema>;
export const incidentListSchema = z.object({
  incidents: z.array(incidentSchema),
  offset: z.number(),
  hasMore: z.boolean(),
  fromAnomalies: z.boolean(),
  openCount: z.number(),
});
export type IncidentList = z.infer<typeof incidentListSchema>;
export const incidentEventSchema = z.object({
  id: z.string(),
  at: iso,
  kind: z.string(),
  actor: z.string().nullable(),
  alertId: z.string().nullable(),
  data: z.record(z.string(), z.unknown()),
  note: z.string().nullable(),
});
export type IncidentEvent = z.infer<typeof incidentEventSchema>;
export const incidentDetailSchema = incidentSchema.extend({
  events: z.array(incidentEventSchema),
  alertList: z.array(z.object({
    id: z.string(), ruleName: z.string(), kind: z.string(), service: z.string().nullable(), endpoint: z.string().nullable(),
    startedAt: iso, resolvedAt: iso.nullable(), peakValue: z.number().nullable(),
  })),
});
export type IncidentDetail = z.infer<typeof incidentDetailSchema>;
