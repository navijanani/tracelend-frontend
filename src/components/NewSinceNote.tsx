import { useEffect, useState } from 'react';
import { copy } from '../copy';
import { useNewSince, type NewSinceKind } from '../live/LiveProvider';

/** Slows a value down so a screen reader is not interrupted by every update. */
function useThrottled<T>(value: T, ms: number): T {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setShown(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return shown;
}

/**
 * A quiet line that says new data arrived while the person was looking at an older view. It never moves rows by
 * itself: the person decides when to refresh. Renders nothing when there is nothing to say.
 */
export function NewSinceNote({ kind, onRefresh }: { kind: NewSinceKind; onRefresh: () => void }) {
  const { count, atLeast, reset } = useNewSince(kind);
  const announced = useThrottled(count === 0 && !atLeast ? '' : `${count}:${atLeast}`, 10_000);
  const text =
    count === 0 && !atLeast
      ? null
      : count === 0
        ? copy.newSince.missedOnly
        : kind === 'errors'
          ? copy.newSince.errors(count, atLeast)
          : copy.newSince.traces(count, atLeast);
  return (
    <>
      <div role="status" aria-live="polite" className="sr-only">
        {announced !== '' && text}
      </div>
      {text && (
        <p className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-accent-wash px-4 py-2 text-sm" data-testid="new-since">
          <span aria-hidden="true">{text}</span>
          <button
            type="button"
            className="btn btn-quiet"
            onClick={() => {
              reset();
              onRefresh();
            }}
          >
            {copy.newSince.refresh}
          </button>
        </p>
      )}
    </>
  );
}
