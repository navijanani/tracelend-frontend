import { QueryClient, useQuery } from '@tanstack/react-query';
import { ApiError } from '../api/errors';
import { useApi } from '../auth/AuthProvider';

const RETRYABLE = new Set(['network', 'unavailable', 'rate-limited']);

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        refetchOnWindowFocus: false,
        // Wait out a busy server a couple of times, but never loop forever and never retry a "no".
        retry: (count, error) => count < 3 && error instanceof ApiError && RETRYABLE.has(error.kind),
        retryDelay: (count, error) =>
          error instanceof ApiError && error.retryAfterSeconds !== undefined
            ? error.retryAfterSeconds * 1000
            : Math.min(1000 * 2 ** count, 8000),
      },
      mutations: { retry: false },
    },
  });
}

export const keys = {
  me: ['me'] as const,
  projects: ['projects'] as const,
  traces: (projectId: string, query: string) => ['traces', projectId, query] as const,
  trace: (projectId: string, traceId: string) => ['trace', projectId, traceId] as const,
  facets: (projectId: string, query: string) => ['facets', projectId, query] as const,
  logs: (projectId: string, query: string) => ['logs', projectId, query] as const,
  traceLogs: (projectId: string, traceId: string) => ['trace-logs', projectId, traceId] as const,
  diagnostics: (projectId: string, traceId: string) => ['diagnostics', projectId, traceId] as const,
  serviceMap: (projectId: string, query: string) => ['service-map', projectId, query] as const,
  edgeTraces: (projectId: string, caller: string, callee: string, query: string) => ['edge-traces', projectId, caller, callee, query] as const,
  metrics: (projectId: string, query: string) => ['metrics', projectId, query] as const,
  endpoints: (projectId: string, query: string) => ['endpoints', projectId, query] as const,
  endpointDetail: (projectId: string, query: string) => ['endpoint-detail', projectId, query] as const,
  slowQueries: (projectId: string, query: string) => ['slow-queries', projectId, query] as const,
  errors: (projectId: string, query: string) => ['errors', projectId, query] as const,
  errorDetail: (projectId: string, query: string) => ['error-detail', projectId, query] as const,
  members: (projectId: string) => ['members', projectId] as const,
  invites: (projectId: string) => ['invites', projectId] as const,
  keys: (projectId: string) => ['api-keys', projectId] as const,
  retention: (projectId: string) => ['retention', projectId] as const,
  alerts: (projectId: string) => ['alerts', projectId] as const,
  deployments: (projectId: string, q: object) => ['deployments', projectId, q] as const,
  anomalies: (projectId: string, q: object) => ['anomalies', projectId, q] as const,
  health: (projectId: string, q: object) => ['health', projectId, q] as const,
  incidents: (projectId: string, q: object) => ['incidents', projectId, q] as const,
  incident: (projectId: string, id: string) => ['incident', projectId, id] as const,
  anomalySeries: (projectId: string, q: object) => ['anomaly-series', projectId, q] as const,
  alertRules: (projectId: string) => ['alert-rules', projectId] as const,
  alertChannels: (projectId: string) => ['alert-channels', projectId] as const,
};

export function useProjects(options: { refetchInterval?: number } = {}) {
  const api = useApi();
  return useQuery({ queryKey: keys.projects, queryFn: ({ signal }) => api.listProjects(signal), ...options });
}

export function useProject(projectId: string | undefined) {
  const projects = useProjects();
  return { ...projects, project: projects.data?.find((p) => p.id === projectId) };
}

export function useMe() {
  const api = useApi();
  return useQuery({ queryKey: keys.me, queryFn: ({ signal }) => api.me(signal), staleTime: 5 * 60_000 });
}
