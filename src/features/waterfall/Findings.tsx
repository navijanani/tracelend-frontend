import type { Diagnostics, Evidence, Finding, Span } from '../../api/schemas';
import { copy } from '../../copy';
import { formatDuration } from '../../lib/format';

const SEVERITY_CLASS: Record<Finding['severity'], string> = {
  problem: 'chip chip-danger',
  warning: 'chip chip-warn',
  note: 'chip chip-neutral',
};

/** Spans a "problem" finding says the failure started in (shown as a quiet marker in the waterfall). */
export function originSpanIds(d: Diagnostics | undefined): Set<string> {
  const ids = new Set<string>();
  for (const f of d?.findings ?? []) {
    if (f.rule !== 'failure_origin' || f.severity !== 'problem') continue;
    const first = f.evidence.find((e) => e.kind === 'span' && e.role === 'origin');
    if (first?.spanId) ids.add(first.spanId);
  }
  return ids;
}

export function hasProblem(d: Diagnostics | undefined): boolean {
  return (d?.findings ?? []).some((f) => f.severity === 'problem');
}

export function FindingsTab({ diagnostics, spans, onShowSpan }: {
  diagnostics: Diagnostics;
  spans: readonly Span[];
  onShowSpan: (spanId: string) => void;
}) {
  const byId = new Map(spans.map((s) => [s.spanId, s]));
  const findings = diagnostics.findings;
  return (
    <div>
      <p className="hint mb-3">{copy.findings.intro}</p>
      {diagnostics.partial && (
        <p role="note" className="mb-4 rounded-lg border border-line bg-warn-wash px-4 py-3 text-sm text-warn">
          {copy.findings.partialNote}
        </p>
      )}
      {findings.length === 0 ? (
        <div className="panel px-5 py-8 text-center">
          <p className="font-medium">{copy.findings.nothing}</p>
          <p className="mt-1 text-sm text-soft">{copy.findings.nothingHint}</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {findings.map((f) => (
            <li key={f.id}>
              <FindingCard finding={f} byId={byId} onShowSpan={onShowSpan} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FindingCard({ finding: f, byId, onShowSpan }: {
  finding: Finding;
  byId: Map<string, Span>;
  onShowSpan: (spanId: string) => void;
}) {
  return (
    <article className="panel px-4 py-4" aria-labelledby={`finding-${cssId(f.id)}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={SEVERITY_CLASS[f.severity]}>{copy.findings.severity[f.severity]}</span>
        <span className="text-xs text-soft">{copy.findings.confidenceLabel(copy.findings.confidence[f.confidence])}</span>
      </div>
      <h3 id={`finding-${cssId(f.id)}`} className="mt-2 break-words text-base font-semibold">{f.title}</h3>
      <p className="mt-1 break-words text-sm">{f.explanation}</p>
      {f.impactNs !== null && f.impactNs > 0 && (
        <p className="num mt-1 text-sm text-soft">{copy.findings.impact(formatDuration(f.impactNs), f.impactPercent)}</p>
      )}
      {f.evidence.length > 0 && (
        <div className="mt-3">
          <h4 className="text-xs font-medium uppercase tracking-wide text-soft">{copy.findings.evidence}</h4>
          <ul className="mt-1 space-y-1 text-sm">
            {f.evidence.map((e, i) => (
              <EvidenceLine key={`${e.kind}-${e.logId ?? e.spanId}-${i}`} evidence={e} span={e.spanId ? byId.get(e.spanId) : undefined} onShowSpan={onShowSpan} />
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

function EvidenceLine({ evidence: e, span, onShowSpan }: {
  evidence: Evidence;
  span: Span | undefined;
  onShowSpan: (spanId: string) => void;
}) {
  const action = e.kind === 'log' ? copy.findings.showLog : copy.findings.showSpan;
  return (
    <li className="flex flex-wrap items-baseline gap-x-2">
      <span className="text-soft">{e.role}</span>
      {e.value && <span className={e.kind === 'log' ? 'break-all font-mono text-[13px]' : 'text-soft'}>{e.kind === 'log' ? `“${e.value}”` : e.value}</span>}
      {span && e.spanId ? (
        <button type="button" className="font-medium text-accent hover:underline" onClick={() => onShowSpan(e.spanId!)}>
          {action}: {span.serviceName} · {span.name}
        </button>
      ) : (
        <span className="text-soft">{e.kind === 'log' ? copy.logsInTrace.unmatched : ''}</span>
      )}
    </li>
  );
}

const cssId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, '-');
