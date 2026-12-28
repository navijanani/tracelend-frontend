import { useCurrentProject } from '../app/ProjectContext';
import { copy } from '../copy';

/**
 * One quiet line (M10) for empty states: shown when the chosen range starts before what the project keeps, so an
 * empty page is not mistaken for "nothing happened". With no range (a trace that was not found) it says the trace may
 * be older than the project keeps.
 */
export function RetentionNote({ from, now = Date.now() }: { from?: string; now?: number }) {
  const project = useCurrentProject();
  const days = project.retentionDays;
  if (!days) return null;
  if (from === undefined) return <p className="hint mt-2 text-sm">{copy.retentionNote.traceMissing(days)}</p>;
  const start = new Date(from).getTime();
  if (Number.isNaN(start) || start >= now - days * 86_400_000) return null;
  return <p className="hint mt-2 text-sm">{copy.retentionNote.keeps(days)}</p>;
}
