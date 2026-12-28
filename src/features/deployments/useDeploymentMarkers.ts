import { useQuery } from '@tanstack/react-query';
import type { ChartMarker } from '../metrics/Chart';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { copy } from '../../copy';

/** Deployments in a time range as chart markers (M11b). Quiet: if they cannot be loaded, charts simply have none. */
export function useDeploymentMarkers(projectId: string, from: string | undefined, to: string | undefined, service?: string | null, refetchMs?: number): ChartMarker[] {
  const api = useApi();
  const q = { from, to, service: service ?? undefined, impact: false, limit: 200 };
  const r = useQuery({
    queryKey: keys.deployments(projectId, q),
    queryFn: ({ signal }) => api.deployments(projectId, q, signal),
    enabled: Boolean(from && to),
    retry: false,
    refetchInterval: refetchMs,
    staleTime: 30_000,
  });
  return (r.data?.deployments ?? []).map((d) => ({ at: d.deployedAt, label: copy.deployments.marker(d.service, d.version) }));
}
