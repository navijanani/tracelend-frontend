import { useEffect, useState } from 'react';
import { copy } from '../copy';

export function CopyButton({ value, label = copy.span.copy, className = '' }: { value: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1500);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      className={`rounded px-1.5 py-0.5 text-xs font-medium text-soft transition-colors hover:bg-sunken hover:text-ink ${className}`}
      onClick={() => {
        void navigator.clipboard
          ?.writeText(value)
          .then(() => setDone(true))
          .catch(() => undefined);
      }}
      aria-label={`${label}: ${value.length > 40 ? `${value.slice(0, 40)}…` : value}`}
    >
      {done ? copy.waterfall.copied : label}
    </button>
  );
}
