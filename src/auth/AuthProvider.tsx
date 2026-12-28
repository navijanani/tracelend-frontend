import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createApiClient } from '../api/client';
import { endpoints, type Api } from '../api/endpoints';
import { describeAuthError } from '../copy';

/** The small part of the Supabase auth client this app uses (lets tests supply a fake). */
export interface AuthBackend {
  getSession(): Promise<{ data: { session: Session | null } }>;
  onAuthStateChange(cb: (event: string, session: Session | null) => void): {
    data: { subscription: { unsubscribe(): void } };
  };
  signInWithPassword(c: { email: string; password: string }): Promise<{ error: AuthFailure | null }>;
  signUp(c: { email: string; password: string }): Promise<{ data: { session: Session | null }; error: AuthFailure | null }>;
  resetPasswordForEmail(email: string, o?: { redirectTo?: string }): Promise<{ error: AuthFailure | null }>;
  signOut(): Promise<unknown>;
  refreshSession(): Promise<{ data: { session: Session | null }; error: unknown }>;
}

export interface AuthFailure {
  code?: string;
  status?: number;
  message?: string;
}

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

export interface AuthResult {
  error?: string;
  /** Sign-up only: true when the account exists but the email must be confirmed first. */
  needsConfirmation?: boolean;
}

interface AuthContextValue {
  status: AuthStatus;
  email: string | null;
  api: Api;
  signIn(email: string, password: string): Promise<AuthResult>;
  signUp(email: string, password: string): Promise<AuthResult>;
  requestReset(email: string): Promise<AuthResult>;
  signOut(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  backend,
  apiBaseUrl,
  onSignedOut,
  children,
}: {
  backend: AuthBackend;
  apiBaseUrl: string;
  /** Clears cached data when the person leaves or the session dies. */
  onSignedOut?: () => void;
  children: ReactNode;
}) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [email, setEmail] = useState<string | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const signedOutRef = useRef(onSignedOut);
  signedOutRef.current = onSignedOut;

  useEffect(() => {
    let alive = true;
    const apply = (session: Session | null) => {
      const hadSession = sessionRef.current !== null;
      sessionRef.current = session;
      setEmail(session?.user.email ?? null);
      setStatus(session ? 'signedIn' : 'signedOut');
      if (!session && hadSession) signedOutRef.current?.();
    };
    void backend.getSession().then(({ data }) => {
      if (alive) apply(data.session);
    });
    const { data } = backend.onAuthStateChange((_event, session) => {
      if (alive) apply(session);
    });
    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, [backend]);

  const api = useMemo(
    () =>
      endpoints(
        createApiClient({
          baseUrl: apiBaseUrl,
          getToken: async () => sessionRef.current?.access_token ?? (await backend.getSession()).data.session?.access_token ?? null,
          refreshToken: async () => (await backend.refreshSession()).data.session?.access_token ?? null,
          onSignedOut: () => {
            void backend.signOut();
          },
        }),
      ),
    [apiBaseUrl, backend],
  );

  const signIn = useCallback(
    async (e: string, password: string): Promise<AuthResult> => {
      try {
        const { error } = await backend.signInWithPassword({ email: e.trim(), password });
        return error ? { error: describeAuthError(error.code, error.status) } : {};
      } catch {
        return { error: describeAuthError('network', 0) };
      }
    },
    [backend],
  );

  const signUp = useCallback(
    async (e: string, password: string): Promise<AuthResult> => {
      try {
        const { data, error } = await backend.signUp({ email: e.trim(), password });
        if (error) return { error: describeAuthError(error.code, error.status) };
        return data.session ? {} : { needsConfirmation: true };
      } catch {
        return { error: describeAuthError('network', 0) };
      }
    },
    [backend],
  );

  const requestReset = useCallback(
    async (e: string): Promise<AuthResult> => {
      try {
        const { error } = await backend.resetPasswordForEmail(e.trim(), { redirectTo: `${window.location.origin}/sign-in` });
        // Same answer whether or not the address has an account.
        if (error && (error.status === 429 || error.status === 0)) return { error: describeAuthError(error.code, error.status) };
        return {};
      } catch {
        return { error: describeAuthError('network', 0) };
      }
    },
    [backend],
  );

  const signOut = useCallback(async () => {
    await backend.signOut();
  }, [backend]);

  const value = useMemo<AuthContextValue>(
    () => ({ status, email, api, signIn, signUp, requestReset, signOut }),
    [status, email, api, signIn, signUp, requestReset, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}

export function useApi(): Api {
  return useAuth().api;
}
