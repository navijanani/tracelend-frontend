import type { ReactNode } from 'react';
import { ApiError } from '../api/errors';
import { copy, describeError } from '../copy';

export function Logo({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-serif text-lg font-medium tracking-tight ${className}`}>
      <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true">
        <circle cx="14" cy="14" r="8" fill="none" stroke="var(--accent)" strokeWidth="3" />
        <path d="M20 20l7 7" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" />
      </svg>
      {copy.appName}
    </span>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-3 py-10 text-soft">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent" aria-hidden="true" />
      <span>{label ?? copy.states.loading}</span>
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h2 className="display text-2xl">{title}</h2>
      <p className="mt-2 text-soft">{children}</p>
      {action && <div className="mt-6 flex justify-center">{action}</div>}
    </div>
  );
}

export function ErrorNotice({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const waiting = error instanceof ApiError && (error.kind === 'rate-limited' || error.kind === 'unavailable');
  return (
    <div role="alert" className="rounded-lg border border-line bg-danger-wash px-4 py-3 text-danger">
      <p>{describeError(error)}</p>
      {onRetry && !waiting && (
        <button type="button" className="btn mt-3" onClick={onRetry}>
          {copy.states.retry}
        </button>
      )}
    </div>
  );
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: string; children: ReactNode; htmlFor: string }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="label">
        {label}
      </label>
      {children}
      {hint && <p className="hint mt-1.5">{hint}</p>}
    </div>
  );
}

export function PageTitle({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="display text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-soft">{subtitle}</p>}
      </div>
      {actions}
    </div>
  );
}
