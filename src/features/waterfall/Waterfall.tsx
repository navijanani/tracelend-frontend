import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useRef } from 'react';
import { copy } from '../../copy';
import { seriesVar } from '../../lib/colors';
import { formatDuration } from '../../lib/format';
import { isError, type Row, type SpanRow } from './layout';
import type { SpanLogInfo } from './LogOffsets';

export const ROW_HEIGHT = 34;
const INDENT = 14;

interface Props {
  rows: Row[];
  totalNs: number;
  colors: Map<string, number>;
  active: string | null; // keyboard position (row key)
  selectedSpanId: string | null;
  onActivate: (key: string) => void;
  onSelect: (spanId: string) => void;
  onToggle: (spanId: string) => void;
  onClose: () => void;
  logInfo?: Map<string, SpanLogInfo>;
  originIds?: Set<string>;
}

export function Waterfall({ rows, totalNs, colors, active, selectedSpanId, onActivate, onSelect, onToggle, onClose, logInfo, originIds }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 14,
    initialRect: { width: 1200, height: 640 },
  });

  const activeIndex = active ? rows.findIndex((r) => r.key === active) : -1;
  useEffect(() => {
    if (activeIndex >= 0) virtual.scrollToIndex(activeIndex, { align: 'auto' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex]);

  const spanRows = rows.filter((r): r is SpanRow => r.type === 'span');
  const move = (delta: number) => {
    if (spanRows.length === 0) return;
    const at = spanRows.findIndex((r) => r.key === active);
    const next = at < 0 ? (delta > 0 ? 0 : spanRows.length - 1) : Math.min(spanRows.length - 1, Math.max(0, at + delta));
    onActivate(spanRows[next]!.key);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const current = spanRows.find((r) => r.key === active);
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); move(1); break;
      case 'ArrowUp': e.preventDefault(); move(-1); break;
      case 'Home': e.preventDefault(); if (spanRows[0]) onActivate(spanRows[0].key); break;
      case 'End': e.preventDefault(); if (spanRows.length) onActivate(spanRows[spanRows.length - 1]!.key); break;
      case 'ArrowRight':
        if (current?.hasChildren && current.collapsed) { e.preventDefault(); onToggle(current.span.spanId); }
        break;
      case 'ArrowLeft':
        if (current?.hasChildren && !current.collapsed) { e.preventDefault(); onToggle(current.span.spanId); }
        break;
      case 'Enter':
      case ' ':
        if (current) { e.preventDefault(); onSelect(current.span.spanId); }
        break;
      case 'Escape': onClose(); break;
    }
  };

  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <div className="panel overflow-hidden">
      <div className="grid grid-cols-[11rem_minmax(0,1fr)] border-b border-line bg-sunken text-xs text-soft md:grid-cols-[22rem_minmax(0,1fr)]">
        <div className="px-3 py-2 font-medium">Span</div>
        <div className="relative h-8" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} className="num absolute top-2 -translate-x-1/2 whitespace-nowrap first:translate-x-1 last:-translate-x-full" style={{ left: `${t * 100}%` }}>
              {formatDuration(totalNs * t)}
            </span>
          ))}
        </div>
      </div>

      <div
        ref={scroller}
        role="tree"
        aria-label="Spans in this trace"
        tabIndex={0}
        aria-activedescendant={active ? `row-${active}` : undefined}
        onKeyDown={onKeyDown}
        className="max-h-[68vh] min-h-[8rem] overflow-y-auto overflow-x-hidden outline-offset-[-2px]"
      >
        <div style={{ height: virtual.getTotalSize(), position: 'relative' }}>
          {virtual.getVirtualItems().map((item) => {
            const row = rows[item.index];
            if (!row) return null;
            const style = { position: 'absolute' as const, top: 0, left: 0, right: 0, height: ROW_HEIGHT, transform: `translateY(${item.start}px)` };
            if (row.type === 'group') {
              return (
                <div key={row.key} role="presentation" style={style} className="flex items-center gap-3 px-3 text-xs font-medium text-soft">
                  <span>{copy.waterfall.rootOf(row.groupIndex + 1, groupTotal(rows))}</span>
                  <span className="h-px flex-1 bg-line" />
                </div>
              );
            }
            return (
              <SpanLine
                key={row.key}
                row={row}
                style={style}
                color={seriesVar(colors.get(row.span.serviceName) ?? 0)}
                active={row.key === active}
                selected={row.span.spanId === selectedSpanId}
                onActivate={onActivate}
                onSelect={onSelect}
                onToggle={onToggle}
                logs={logInfo?.get(row.span.spanId)}
                origin={originIds?.has(row.span.spanId) ?? false}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

function groupTotal(rows: Row[]): number {
  let n = 0;
  for (const r of rows) if (r.type === 'group') n++;
  return Math.max(n, 1);
}

function SpanLine({ row, style, color, active, selected, onActivate, onSelect, onToggle, logs, origin }: {
  row: SpanRow;
  style: React.CSSProperties;
  color: string;
  active: boolean;
  selected: boolean;
  onActivate: (key: string) => void;
  onSelect: (spanId: string) => void;
  onToggle: (spanId: string) => void;
  logs?: SpanLogInfo;
  origin?: boolean;
}) {
  const s = row.span;
  const failed = isError(s);
  const end = row.left + row.width;
  // Put the duration where it never covers the bar or the span name.
  const labelPlace: 'right' | 'left' | 'inside' = end <= 72 ? 'right' : row.left >= 22 ? 'left' : 'inside';
  return (
    <div
      id={`row-${row.key}`}
      role="treeitem"
      aria-level={s.depth + 1}
      aria-selected={selected}
      aria-expanded={row.hasChildren ? !row.collapsed : undefined}
      style={style}
      onClick={() => { onActivate(row.key); onSelect(s.spanId); }}
      className={`grid cursor-pointer grid-cols-[11rem_minmax(0,1fr)] items-center border-b hairline text-sm md:grid-cols-[22rem_minmax(0,1fr)] ${selected ? 'bg-accent-wash' : 'hover:bg-sunken'} ${active ? 'outline outline-2 -outline-offset-2 outline-accent' : ''} ${row.dim ? 'opacity-55' : ''}`}
    >
      <div className="flex min-w-0 items-center gap-1.5 px-3" style={{ paddingLeft: 12 + s.depth * INDENT }}>
        {row.hasChildren ? (
          <button
            type="button"
            tabIndex={-1}
            className="grid h-5 w-5 shrink-0 place-items-center rounded text-soft hover:bg-line"
            aria-label={row.collapsed ? copy.waterfall.showChildren : copy.waterfall.hideChildren}
            onClick={(e) => { e.stopPropagation(); onToggle(s.spanId); }}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true" style={{ transform: row.collapsed ? 'none' : 'rotate(90deg)' }}><path d="M3 1l5 4-5 4z" /></svg>
          </button>
        ) : (
          <span className="w-5 shrink-0" />
        )}
        <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: color }} aria-hidden="true" />
        <span className="truncate font-medium" title={s.name}>{s.name}</span>
        {failed && (
          <span className="shrink-0 text-danger" title={copy.span.statusError}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="7" cy="7" r="5.5" /><path d="M7 4v3.5M7 9.6v.1" strokeLinecap="round" /></svg>
            <span className="sr-only">{copy.span.statusError}</span>
          </span>
        )}
        {origin && (
          <span className="shrink-0 text-danger" title={copy.findings.originMarker}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M3 12.5V2M3 2.5h7.2l-1.7 2.8 1.7 2.7H3" strokeLinejoin="round" strokeLinecap="round" /></svg>
            <span className="sr-only">{copy.findings.originMarker}</span>
          </span>
        )}
        {logs && (
          <span className={`inline-flex shrink-0 items-center gap-1 ${logs.errors > 0 ? 'text-danger' : 'text-soft'}`} title={logs.errors > 0 ? copy.logsInTrace.hasErrorLogs(logs.errors) : copy.logsInTrace.hasLogs(logs.count)}>
            <svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M2.5 3.5h9M2.5 7h9M2.5 10.5h5.5" strokeLinecap="round" /></svg>
            <span className="num text-[11px]" aria-hidden="true">{logs.count}</span>
            <span className="sr-only">{logs.errors > 0 ? copy.logsInTrace.hasErrorLogs(logs.errors) : copy.logsInTrace.hasLogs(logs.count)}</span>
          </span>
        )}
        {(s.parentStatus === 'missing' || s.parentStatus === 'cycle') && (
          <span className="shrink-0 text-warn" title={s.parentStatus === 'missing' ? copy.waterfall.parentMissing : copy.waterfall.cycle}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <path d="M7 1.5l5.8 10.3H1.2z" strokeLinejoin="round" />
              <path d="M7 5.6v2.8M7 10.2v.1" strokeLinecap="round" />
            </svg>
            <span className="sr-only">{s.parentStatus === 'missing' ? copy.waterfall.parentMissing : copy.waterfall.cycleHint}</span>
          </span>
        )}
        <span className="ml-auto hidden shrink-0 pl-2 text-xs text-soft md:inline">{s.serviceName}</span>
      </div>
      <div className="relative h-full" aria-hidden="true">
        {[0.25, 0.5, 0.75].map((t) => (
          <span key={t} className="absolute top-0 h-full w-px gridline" style={{ left: `${t * 100}%` }} />
        ))}
        <span
          className={`absolute top-1/2 h-3.5 -translate-y-1/2 rounded-[3px] ${failed ? 'ring-2 ring-danger' : ''} ${s.parentStatus === 'missing' ? 'border border-dashed border-ink' : ''}`}
          style={{ left: `${row.left}%`, width: `max(${row.width}%, 3px)`, background: color }}
        />
        <span
          className={`num absolute top-1/2 -translate-y-1/2 whitespace-nowrap text-xs ${labelPlace === 'inside' ? 'rounded bg-surface px-1.5 py-px text-ink shadow-sm' : 'text-soft'}`}
          style={
            labelPlace === 'right'
              ? { left: `calc(${end}% + 6px)` }
              : labelPlace === 'left'
                ? { right: `calc(${100 - row.left}% + 6px)` }
                : { right: 8 }
          }
        >
          {formatDuration(s.durationNs)}
        </span>
      </div>
    </div>
  );
}
