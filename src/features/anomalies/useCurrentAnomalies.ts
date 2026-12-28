import { useQuery } from '@tanstack/react-query';
import { keys } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';

/**
 * What is unusual right now (M11c), refreshed every minute. Quiet: if it cannot be loaded, pages that show it
 * as an extra (map, metrics) simply show nothing.
 */
export function useCurrentAnomalies(projectId: string) {
  const api = useApi();
  const q = { limit: 1 };
  const r = useQuery({
    queryKey: keys.anomalies(projectId, q),
    queryFn: ({ signal }) => api.anomalies(projectId, q, signal),
    retry: false,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  return r.data;
}
