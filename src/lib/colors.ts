/**
 * Service colors. Eight validated categorical slots (defined in styles.css as --series-1..8, with their own
 * dark-mode steps). A service always gets the same slot from its name, so colors do not change between traces.
 * When two services in one trace would share a slot, the later one moves to the next free slot.
 * Names are always printed next to the color, so identity never depends on color alone.
 */
export const SERIES_COUNT = 8;

export function hashName(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function assignServiceColors(services: readonly string[]): Map<string, number> {
  const unique = [...new Set(services)].sort((a, b) => hashName(a) - hashName(b) || a.localeCompare(b));
  const taken = new Set<number>();
  const result = new Map<string, number>();
  for (const name of unique) {
    let slot = hashName(name) % SERIES_COUNT;
    if (taken.size < SERIES_COUNT) {
      while (taken.has(slot)) slot = (slot + 1) % SERIES_COUNT;
      taken.add(slot);
    }
    result.set(name, slot);
  }
  return result;
}

export const seriesVar = (slot: number): string => `var(--series-${(slot % SERIES_COUNT) + 1})`;
