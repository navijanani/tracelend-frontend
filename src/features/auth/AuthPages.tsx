import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthProvider';
import { Field, Logo } from '../../components/ui';
import { copy } from '../../copy';
import { safeRedirect } from '../../lib/redirect';

function AuthFrame({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center px-4 py-10">
      <div className="w-full max-w-[26rem]">
        <Logo className="mb-10" />
        <h1 className="display text-4xl">{title}</h1>
        <p className="mt-2 text-soft">{subtitle}</p>
        <div className="mt-8">{children}</div>
      </div>
    </main>
  );
}

function useNext(): string {
  const [params] = useSearchParams();
  return safeRedirect(params.get('next'));
}

export function SignInPage() {
  const auth = useAuth();
  const next = useNext();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (auth.status === 'signedIn') return <Navigate to={next} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await auth.signIn(email, password);
    if (result.error) setError(result.error);
    setBusy(false);
  };

  const query = next === '/' ? '' : `?next=${encodeURIComponent(next)}`;
  return (
    <AuthFrame title={copy.signIn.title} subtitle={copy.signIn.subtitle}>
      <form onSubmit={submit} className="space-y-5" noValidate>
        <Field label={copy.fields.email} htmlFor="email">
          <input id="email" type="email" autoComplete="email" required className="field" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label={copy.fields.password} htmlFor="password">
          <input id="password" type="password" autoComplete="current-password" required className="field" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && (
          <p role="alert" className="rounded border border-line bg-danger-wash px-3 py-2 text-sm text-danger">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary h-10 w-full" disabled={busy || !email || !password}>
          {busy ? copy.signIn.submitting : copy.signIn.submit}
        </button>
      </form>
      <div className="mt-6 space-y-2 text-sm text-soft">
        <p>
          {copy.signIn.switchPrompt}{' '}
          <Link className="font-medium text-accent underline-offset-4 hover:underline" to={`/sign-up${query}`}>
            {copy.signIn.switchAction}
          </Link>
        </p>
        <p>
          <Link className="text-soft underline-offset-4 hover:underline" to="/reset">
            {copy.signIn.forgot}
          </Link>
        </p>
      </div>
    </AuthFrame>
  );
}

export function SignUpPage() {
  const auth = useAuth();
  const next = useNext();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (auth.status === 'signedIn') return <Navigate to={next} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await auth.signUp(email, password);
    if (result.error) setError(result.error);
    else if (result.needsConfirmation) setNotice(copy.signUp.checkEmail);
    setBusy(false);
  };

  const query = next === '/' ? '' : `?next=${encodeURIComponent(next)}`;
  return (
    <AuthFrame title={copy.signUp.title} subtitle={copy.signUp.subtitle}>
      {notice ? (
        <p role="status" className="rounded border border-line bg-accent-wash px-4 py-3 text-accent">
          {notice}
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-5" noValidate>
          <Field label={copy.fields.email} htmlFor="email">
            <input id="email" type="email" autoComplete="email" required className="field" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label={copy.fields.password} hint={copy.fields.passwordHint} htmlFor="password">
            <input id="password" type="password" autoComplete="new-password" required className="field" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {error && (
            <p role="alert" className="rounded border border-line bg-danger-wash px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn-primary h-10 w-full" disabled={busy || !email || password.length === 0}>
            {busy ? copy.signUp.submitting : copy.signUp.submit}
          </button>
        </form>
      )}
      <p className="mt-6 text-sm text-soft">
        {copy.signUp.switchPrompt}{' '}
        <Link className="font-medium text-accent underline-offset-4 hover:underline" to={`/sign-in${query}`}>
          {copy.signUp.switchAction}
        </Link>
      </p>
    </AuthFrame>
  );
}

export function ResetPage() {
  const auth = useAuth();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await auth.requestReset(email);
    if (result.error) setError(result.error);
    else setSent(true);
    setBusy(false);
  };

  return (
    <AuthFrame title={copy.reset.title} subtitle={copy.reset.subtitle}>
      {sent ? (
        <p role="status" className="rounded border border-line bg-accent-wash px-4 py-3 text-accent">
          {copy.reset.sent}
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-5" noValidate>
          <Field label={copy.fields.email} htmlFor="email">
            <input id="email" type="email" autoComplete="email" required className="field" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          {error && (
            <p role="alert" className="rounded border border-line bg-danger-wash px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn-primary h-10 w-full" disabled={busy || !email}>
            {copy.reset.submit}
          </button>
        </form>
      )}
      <p className="mt-6 text-sm">
        <Link className="text-soft underline-offset-4 hover:underline" to="/sign-in">
          {copy.reset.back}
        </Link>
      </p>
    </AuthFrame>
  );
}

/** Wraps pages that need a signed-in person. Remembers where they were going. */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  const location = useLocation();
  if (auth.status === 'loading') return null;
  if (auth.status === 'signedOut') {
    const here = location.pathname + location.search;
    const next = here === '/' ? '' : `?next=${encodeURIComponent(here)}`;
    return <Navigate to={`/sign-in${next}`} replace />;
  }
  return <>{children}</>;
}
