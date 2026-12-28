import type { Span } from '../src/api/schemas';
import { buildRows, isoToNs, isError, parentIds, traceExtent, type SpanRow } from '../src/features/waterfall/layout';

let counter = 0;
function span(over: Partial<Span> & Pick<Span, 'depth'>): Span {
  counter += 1;
  return {
    spanId: `s${counter}`,
    parentSpanId: null,
    parentStatus: over.depth === 0 ? 'root' : 'linked',
    groupIndex: 0,
    serviceName: 'svc',
    name: `span ${counter}`,
    kind: 'SPAN_KIND_SERVER',
    startOffsetNs: 0,
    durationNs: 1000,
    statusCode: 'STATUS_CODE_UNSET',
    statusMessage: null,
    attributes: {},
    events: [],
    ...over,
  };
}

// root -> a -> a1, a2 ; root -> b
function tree(): Span[] {
  return [
    span({ depth: 0, spanId: 'root', name: 'GET /', startOffsetNs: 0, durationNs: 1000 }),
    span({ depth: 1, spanId: 'a', name: 'auth', startOffsetNs: 100, durationNs: 400 }),
    span({ depth: 2, spanId: 'a1', name: 'token check', startOffsetNs: 150, durationNs: 100, statusCode: 'STATUS_CODE_ERROR' }),
    span({ depth: 2, spanId: 'a2', name: 'db lookup', startOffsetNs: 260, durationNs: 200 }),
    span({ depth: 1, spanId: 'b', name: 'render', startOffsetNs: 600, durationNs: 300, serviceName: 'web' }),
  ];
}

const base = { collapsed: new Set<string>(), query: '', errorsOnly: false, groupCount: 1, totalNs: 1000 };
const spanIds = (rows: ReturnType<typeof buildRows>) => rows.filter((r): r is SpanRow => r.type === 'span').map((r) => r.span.spanId);

describe('bar positions', () => {
  it('places each bar as a percentage of the whole trace', () => {
    const rows = buildRows(tree(), base).filter((r): r is SpanRow => r.type === 'span');
    expect(rows[0]).toMatchObject({ left: 0, width: 100 });
    expect(rows[1]).toMatchObject({ left: 10, width: 40 });
    expect(rows[4]).toMatchObject({ left: 60, width: 30 });
  });

  it('never draws outside the track', () => {
    const rows = buildRows([span({ depth: 0, startOffsetNs: 900, durationNs: 5000 })], base) as SpanRow[];
    expect(rows[0]!.left + 0).toBeLessThanOrEqual(100);
    expect(rows[0]!.width).toBeLessThanOrEqual(100);
  });

  it('measures the trace by the spans it has, falling back to the summary', () => {
    expect(traceExtent(tree(), 5)).toBe(1000);
    expect(traceExtent([], 5)).toBe(5);
    expect(traceExtent([], 0)).toBe(1);
  });
});

describe('collapsing', () => {
  it('knows which spans have children', () => {
    const rows = buildRows(tree(), base) as SpanRow[];
    expect(rows.map((r) => r.hasChildren)).toEqual([true, true, false, false, false]);
    expect(parentIds(tree())).toEqual(['root', 'a']);
  });

  it('hides exactly the subtree of a collapsed span', () => {
    const rows = buildRows(tree(), { ...base, collapsed: new Set(['a']) });
    expect(spanIds(rows)).toEqual(['root', 'a', 'b']);
    expect((rows[1] as SpanRow).collapsed).toBe(true);
  });

  it('hides everything below a collapsed root', () => {
    expect(spanIds(buildRows(tree(), { ...base, collapsed: new Set(['root']) }))).toEqual(['root']);
  });

  it('does not reach into the next root', () => {
    const spans = [
      span({ depth: 0, spanId: 'r1' }),
      span({ depth: 1, spanId: 'c1' }),
      span({ depth: 0, spanId: 'r2', groupIndex: 1, parentStatus: 'missing', parentSpanId: 'gone' }),
      span({ depth: 1, spanId: 'c2', groupIndex: 1 }),
    ];
    const rows = buildRows(spans, { ...base, groupCount: 2, collapsed: new Set(['r1']) });
    expect(spanIds(rows)).toEqual(['r1', 'r2', 'c2']);
  });
});

describe('several roots', () => {
  it('puts a separator before each root once there is more than one', () => {
    const spans = [
      span({ depth: 0, spanId: 'r1' }),
      span({ depth: 0, spanId: 'r2', groupIndex: 1, parentStatus: 'missing' }),
      span({ depth: 1, spanId: 'c2', groupIndex: 1 }),
    ];
    const rows = buildRows(spans, { ...base, groupCount: 2 });
    expect(rows.map((r) => r.type)).toEqual(['group', 'span', 'group', 'span', 'span']);
    expect(rows[2]).toMatchObject({ type: 'group', groupIndex: 1 });
  });

  it('shows no separator for a single root', () => {
    expect(buildRows(tree(), base).some((r) => r.type === 'group')).toBe(false);
  });

  it('keeps missing-parent and loop spans visible', () => {
    const spans = [span({ depth: 0, spanId: 'x', parentStatus: 'missing', parentSpanId: 'gone' }), span({ depth: 0, spanId: 'y', groupIndex: 1, parentStatus: 'cycle' })];
    const rows = buildRows(spans, { ...base, groupCount: 2 }) as SpanRow[];
    const statuses = rows.filter((r) => r.type === 'span').map((r) => r.span.parentStatus);
    expect(statuses).toEqual(['missing', 'cycle']);
  });
});

describe('searching and errors only', () => {
  it('keeps matches together with the spans above them', () => {
    const rows = buildRows(tree(), { ...base, query: 'db lookup' }) as SpanRow[];
    expect(spanIds(rows)).toEqual(['root', 'a', 'a2']);
    expect(rows.map((r) => r.dim)).toEqual([true, true, false]);
  });

  it('matches service names too, ignoring case', () => {
    expect(spanIds(buildRows(tree(), { ...base, query: 'WEB' }))).toEqual(['root', 'b']);
  });

  it('shows only failed spans and their ancestors', () => {
    const rows = buildRows(tree(), { ...base, errorsOnly: true });
    expect(spanIds(rows)).toEqual(['root', 'a', 'a1']);
  });

  it('combines both and ignores collapsed state while filtering', () => {
    const rows = buildRows(tree(), { ...base, query: 'token', errorsOnly: true, collapsed: new Set(['root']) });
    expect(spanIds(rows)).toEqual(['root', 'a', 'a1']);
  });

  it('returns nothing when nothing matches', () => {
    expect(buildRows(tree(), { ...base, query: 'zzz' })).toEqual([]);
  });

  it('recognises failed spans', () => {
    expect(isError(tree()[2]!)).toBe(true);
    expect(isError(tree()[0]!)).toBe(false);
  });
});

describe('time parsing', () => {
  it('keeps nanosecond precision', () => {
    expect(isoToNs('2026-11-09T15:42:11.123456789Z')).toBe(BigInt(Date.parse('2026-11-09T15:42:11Z')) * BigInt(1_000_000) + BigInt(123456789));
    expect(isoToNs('2026-11-09T15:42:11Z') % BigInt(1_000_000_000)).toBe(BigInt(0));
    expect(isoToNs('2026-11-09T15:42:11.5Z') % BigInt(1_000_000_000)).toBe(BigInt(500_000_000));
    expect(isoToNs('garbage')).toBe(BigInt(0));
  });
});

describe('a very large trace', () => {
  it('lays out 10,000 spans quickly', () => {
    const spans: Span[] = [span({ depth: 0, spanId: 'root', durationNs: 1_000_000 })];
    for (let i = 1; i < 10_000; i++) spans.push(span({ depth: 1 + (i % 7), spanId: `n${i}`, startOffsetNs: i * 50, durationNs: 40 }));
    const t0 = performance.now();
    const rows = buildRows(spans, { ...base, totalNs: 1_000_000 });
    const withSearch = buildRows(spans, { ...base, totalNs: 1_000_000, query: 'span 9' });
    const elapsed = performance.now() - t0;
    expect(rows).toHaveLength(10_000);
    expect(withSearch.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(200);
  });
});
