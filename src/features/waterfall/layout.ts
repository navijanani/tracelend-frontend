import type { Span } from '../../api/schemas';

export interface SpanRow {
  type: 'span';
  key: string;
  span: Span;
  /** Position in the original depth-first list. */
  index: number;
  hasChildren: boolean;
  collapsed: boolean;
  /** Shown only for context (an ancestor of a match while searching). */
  dim: boolean;
  /** Bar position and size, in percent of the whole trace. */
  left: number;
  width: number;
}

export interface GroupRow {
  type: 'group';
  key: string;
  groupIndex: number;
}

export type Row = SpanRow | GroupRow;

export const isError = (s: Span): boolean => s.statusCode === 'STATUS_CODE_ERROR';

/** How long the whole trace is, as far as the loaded spans show. */
export function traceExtent(spans: readonly Span[], fallbackNs: number): number {
  let end = 0;
  for (const s of spans) end = Math.max(end, s.startOffsetNs + s.durationNs);
  return end > 0 ? end : Math.max(fallbackNs, 1);
}

export interface RowOptions {
  collapsed: ReadonlySet<string>;
  query: string;
  errorsOnly: boolean;
  groupCount: number;
  totalNs: number;
}

function hasChild(spans: readonly Span[], i: number): boolean {
  const s = spans[i]!;
  const next = spans[i + 1];
  return next !== undefined && next.groupIndex === s.groupIndex && next.depth > s.depth;
}

/**
 * Turns the API's flat depth-first list into the rows on screen:
 * collapsed subtrees are skipped, a search keeps matches plus their ancestors, and a separator row
 * is placed before each additional root.
 */
export function buildRows(spans: readonly Span[], o: RowOptions): Row[] {
  const q = o.query.trim().toLowerCase();
  const filtering = q.length > 0 || o.errorsOnly;
  const visible = new Map<number, boolean>(); // index -> is a direct match (false = context only)

  if (filtering) {
    spans.forEach((s, i) => {
      const matches =
        (q === '' || s.name.toLowerCase().includes(q) || s.serviceName.toLowerCase().includes(q)) &&
        (!o.errorsOnly || isError(s));
      if (!matches) return;
      visible.set(i, true);
      let need = s.depth;
      for (let j = i - 1; j >= 0 && need > 0; j--) {
        const a = spans[j]!;
        if (a.groupIndex !== s.groupIndex) break;
        if (a.depth < need) {
          if (!visible.has(j)) visible.set(j, false);
          need = a.depth;
        }
      }
    });
  }

  const rows: Row[] = [];
  let lastGroup = -1;
  let hideBelow: { depth: number; group: number } | null = null;
  for (let i = 0; i < spans.length; i++) {
    const s = spans[i]!;
    if (filtering) {
      if (!visible.has(i)) continue;
    } else if (hideBelow) {
      if (s.groupIndex === hideBelow.group && s.depth > hideBelow.depth) continue;
      hideBelow = null;
    }
    if (o.groupCount > 1 && s.groupIndex !== lastGroup) {
      rows.push({ type: 'group', key: `group-${s.groupIndex}`, groupIndex: s.groupIndex });
      lastGroup = s.groupIndex;
    }
    const children = hasChild(spans, i);
    const collapsed = !filtering && children && o.collapsed.has(s.spanId);
    if (collapsed) hideBelow = { depth: s.depth, group: s.groupIndex };
    rows.push({
      type: 'span',
      key: `${s.groupIndex}:${s.spanId}`,
      span: s,
      index: i,
      hasChildren: children,
      collapsed,
      dim: filtering && visible.get(i) === false,
      left: Math.min(100, (s.startOffsetNs / o.totalNs) * 100),
      width: Math.min(100, (s.durationNs / o.totalNs) * 100),
    });
  }
  return rows;
}

/** Span ids that have children (for "collapse all"). */
export function parentIds(spans: readonly Span[]): string[] {
  const ids: string[] = [];
  for (let i = 0; i < spans.length; i++) if (hasChild(spans, i)) ids.push(spans[i]!.spanId);
  return ids;
}

/** ISO timestamp with up to nanosecond precision to nanoseconds since the epoch. */
export function isoToNs(iso: string): bigint {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(iso);
  if (!m) return BigInt(0);
  const ms = Date.parse(`${m[1]}${m[3]}`);
  const frac = (m[2] ?? '').padEnd(9, '0');
  return BigInt(ms) * BigInt(1_000_000) + BigInt(frac);
}
