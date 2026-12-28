import { copy } from '../../copy';

export const RANGES = [
  { id: '24h', ms: 86_400_000 },
  { id: '7d', ms: 7 * 86_400_000 },
  { id: '31d', ms: 31 * 86_400_000 },
] as const;

export function rangeLabel(id: string): string {
  return copy.deployments.ranges[id as '24h' | '7d' | '31d'] ?? id;
}
