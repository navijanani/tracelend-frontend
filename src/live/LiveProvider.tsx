import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useApi } from '../auth/AuthProvider';
import { connectLive, type Connection, type ConnectionState } from './connection';
import type { LiveEvent } from './protocol';

export interface NewestTrace {
  traceId: string;
  service: string;
  root: string;
}

export interface Totals {
  spans: number;
  traces: number;
  failedSpans: number;
  failedTraces: number;
  logs: number;
  /** How many times the server said failed calls arrived (the Errors list may have changed). */
  errorHints: number;
}

export interface Bucket {
  minute: number;
  traces: number;
  failedTraces: number;
}

export type LiveStatus = ConnectionState | { kind: 'idle' } | { kind: 'paused' } | { kind: 'hidden' };

export interface LiveData {
  status: LiveStatus;
  totals: Totals;
  /** What the tiles show: the totals plus a correction left by a catch-up from stored data. */
  offsets: Pick<Totals, 'traces' | 'failedTraces' | 'failedSpans'>;
  /** Counts the page cannot trust: updates were missed since the last catch-up. */
  approximate: boolean;
  missedEpoch: number;
  /** Increases when the stream came back after an unplanned gap. */
  gapEpoch: number;
  /** Increases when it came back after a planned close (no warning, quiet refresh). */
  quietGapEpoch: number;
  newest: NewestTrace[];
  buckets: Bucket[];
  openedAt: number;
}

const EMPTY: Totals = { spans: 0, traces: 0, failedSpans: 0, failedTraces: 0, logs: 0, errorHints: 0 };
const MINUTE = 60_000;
export const CHART_MINUTES = 15;

function fresh(): LiveData {
  return {
    status: { kind: 'idle' },
    totals: EMPTY,
    offsets: { traces: 0, failedTraces: 0, failedSpans: 0 },
    approximate: false,
    missedEpoch: 0,
    gapEpoch: 0,
    quietGapEpoch: 0,
    newest: [],
    buckets: [],
    openedAt: Date.now(),
  };
}

interface Controls {
  data: LiveData;
  paused: boolean;
  setPaused(p: boolean): void;
  retain(): () => void;
  /** Replaces the chart and newest list, and corrects the tiles, from stored data. */
  catchUp(stored: { newest: NewestTrace[]; buckets: Bucket[]; traces: number; failedTraces: number; failedSpans: number; exact: boolean }): void;
}

const LiveContext = createContext<Controls | null>(null);

export function LiveProvider({ projectId, children }: { projectId: string; children: ReactNode }) {
  const api = useApi();
  const [data, setData] = useState<LiveData>(fresh);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
  const [retainers, setRetainers] = useState(0);
  const dataRef = useRef(data);
  dataRef.current = data;

  useEffect(() => {
    const on = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  // a different project starts from nothing
  useEffect(() => {
    setData(fresh());
  }, [projectId]);

  const wanted = retainers > 0 && !paused && visible;

  useEffect(() => {
    if (!wanted) {
      setData((d) => ({ ...d, status: paused ? { kind: 'paused' } : retainers > 0 && !visible ? { kind: 'hidden' } : { kind: 'idle' } }));
      return;
    }
    const onEvent = (e: LiveEvent) => {
      if (e.type === 'activity') {
        const a = e.data;
        const minute = Math.floor(Date.now() / MINUTE) * MINUTE;
        setData((d) => {
          const buckets = d.buckets.filter((b) => b.minute > minute - CHART_MINUTES * MINUTE).map((b) => ({ ...b }));
          const last = buckets.find((b) => b.minute === minute);
          if (last) {
            last.traces += a.traces;
            last.failedTraces += a.failedTraces;
          } else {
            buckets.push({ minute, traces: a.traces, failedTraces: a.failedTraces });
          }
          const seen = new Set<string>();
          const newest: NewestTrace[] = [];
          for (const n of [...a.newest].reverse().concat(d.newest)) {
            if (!seen.has(n.traceId) && newest.length < 20) {
              seen.add(n.traceId);
              newest.push(n);
            }
          }
          return {
            ...d,
            totals: {
              ...d.totals,
              spans: d.totals.spans + a.spans,
              traces: d.totals.traces + a.traces,
              failedSpans: d.totals.failedSpans + a.failedSpans,
              failedTraces: d.totals.failedTraces + a.failedTraces,
              logs: d.totals.logs + a.logs,
            },
            missedEpoch: a.missed ? d.missedEpoch + 1 : d.missedEpoch,
            approximate: d.approximate || a.missed,
            newest,
            buckets,
          };
        });
      } else if (e.type === 'errors') {
        setData((d) => ({ ...d, totals: { ...d.totals, errorHints: d.totals.errorHints + 1 } }));
      }
    };
    const connection: Connection = connectLive({
      open: (signal) => api.openLive(projectId, signal),
      onEvent,
      onState: (status) => setData((d) => ({ ...d, status })),
      onGap: (planned) =>
        setData((d) => ({
          ...d,
          approximate: d.approximate || !planned,
          gapEpoch: planned ? d.gapEpoch : d.gapEpoch + 1,
          quietGapEpoch: planned ? d.quietGapEpoch + 1 : d.quietGapEpoch,
        })),
    });
    return () => connection.close();
  }, [wanted, api, projectId, paused, retainers, visible]);

  const retain = useCallback(() => {
    setRetainers((n) => n + 1);
    return () => setRetainers((n) => Math.max(0, n - 1));
  }, []);

  const catchUp = useCallback<Controls['catchUp']>((stored) => {
    setData((d) => ({
      ...d,
      newest: stored.newest.slice(0, 20),
      buckets: stored.buckets,
      offsets: {
        traces: stored.traces - d.totals.traces,
        failedTraces: stored.failedTraces - d.totals.failedTraces,
        failedSpans: stored.failedSpans - d.totals.failedSpans,
      },
      approximate: !stored.exact,
    }));
  }, []);

  const value = useMemo<Controls>(() => ({ data, paused, setPaused, retain, catchUp }), [data, paused, retain, catchUp]);
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export function useLive(): Controls {
  const v = useContext(LiveContext);
  if (!v) throw new Error('useLive must be used inside LiveProvider');
  return v;
}

/** Keeps the stream open while the calling component is on the screen. */
export function useLiveOpen(): void {
  const { retain } = useLive();
  useEffect(() => retain(), [retain]);
}

export type NewSinceKind = 'traces' | 'errors' | 'metrics';

/** How many things arrived since this page last loaded its data. "atLeast" is true when updates were missed. */
export function useNewSince(kind: NewSinceKind) {
  const { data } = useLive();
  useLiveOpen();
  const pick = (t: Totals) => (kind === 'errors' ? t.failedSpans : t.traces);
  const latest = useRef(data);
  latest.current = data;
  const [base, setBase] = useState(() => ({ n: pick(data.totals), missed: data.missedEpoch, gap: data.gapEpoch + data.quietGapEpoch }));
  const count = Math.max(0, pick(data.totals) - base.n);
  const atLeast = data.missedEpoch !== base.missed || data.gapEpoch + data.quietGapEpoch !== base.gap;
  const reset = useCallback(() => {
    const d = latest.current;
    setBase({ n: pick(d.totals), missed: d.missedEpoch, gap: d.gapEpoch + d.quietGapEpoch });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);
  return { count, atLeast, reset, status: data.status };
}
