import type { Session } from '@supabase/supabase-js';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { App } from '../src/app/App';
import { createQueryClient } from '../src/app/queries';
import { AuthProvider, type AuthBackend, type AuthFailure } from '../src/auth/AuthProvider';

export const PROJECT = '11111111-1111-4111-8111-111111111111';
export const OTHER_PROJECT = '22222222-2222-4222-8222-222222222222';
export const TRACE = '0123456789abcdef0123456789abcdef';
export const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

export function session(email = 'me@example.test'): Session {
  return { access_token: 'test-token', refresh_token: 'r', expires_in: 3600, token_type: 'bearer', user: { id: ME, email } } as unknown as Session;
}

export interface FakeBackend extends AuthBackend {
  signOut: ReturnType<typeof vi.fn>;
  signInWithPassword: ReturnType<typeof vi.fn>;
  signUp: ReturnType<typeof vi.fn>;
}

export function fakeBackend(opts: { signedIn?: boolean; signInError?: AuthFailure } = {}): FakeBackend {
  let current: Session | null = opts.signedIn === false ? null : session();
  const listeners = new Set<(event: string, s: Session | null) => void>();
  const emit = (s: Session | null) => {
    current = s;
    listeners.forEach((l) => l(s ? 'SIGNED_IN' : 'SIGNED_OUT', s));
  };
  return {
    getSession: async () => ({ data: { session: current } }),
    onAuthStateChange: (cb) => {
      listeners.add(cb);
      return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } };
    },
    signInWithPassword: vi.fn(async () => {
      if (opts.signInError) return { error: opts.signInError };
      emit(session());
      return { error: null };
    }),
    signUp: vi.fn(async () => ({ data: { session: null }, error: null })),
    resetPasswordForEmail: vi.fn(async () => ({ error: null })),
    signOut: vi.fn(async () => {
      emit(null);
    }),
    refreshSession: vi.fn(async () => ({ data: { session: current }, error: null })),
  } as FakeBackend;
}

export type Handler = (req: { url: URL; method: string; body: unknown }) => Response | Promise<Response>;
export type Route = [method: string, pattern: string | RegExp, handler: Handler];

export const ok = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

/** Replaces fetch with a small route table. Unknown requests fail the test loudly. */
export function mockApi(routes: Route[]) {
  const calls: Array<{ method: string; path: string; search: string; body: unknown }> = [];
  const impl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, path: url.pathname, search: url.search, body });
    for (const [m, pattern, handler] of routes) {
      const hit = typeof pattern === 'string' ? url.pathname === pattern : pattern.test(url.pathname);
      if (m === method && hit) return handler({ url, method, body });
    }
    throw new Error(`No mock for ${method} ${url.pathname}`);
  });
  vi.stubGlobal('fetch', impl);
  return { calls, impl };
}

export const project = (role: 'owner' | 'admin' | 'viewer' = 'owner', id = PROJECT, name = 'Demo shop') => ({
  id,
  name,
  role,
  createdAt: '2026-11-01T10:00:00Z',
});

export function log(over: Record<string, unknown> = {}) {
  return {
    id: 'l0000000-0000-4000-8000-000000000001',
    time: '2026-11-09T10:15:00.250000000Z',
    observedTime: null,
    severityNumber: 9,
    severity: 'INFO',
    level: 'INFO',
    serviceName: 'order-service',
    body: 'order created',
    bodyTruncated: false,
    attributes: {},
    resourceAttributes: {},
    traceId: null,
    spanId: null,
    ...over,
  };
}

export const projectRoutes = (role: 'owner' | 'admin' | 'viewer' = 'owner'): Route[] => [
  ['GET', '/api/v1/projects', () => ok({ projects: [project(role), project('owner', OTHER_PROJECT, 'Billing')] })],
  ['GET', '/api/v1/me', () => ok({ id: ME, email: 'me@example.test', displayName: 'Me' })],
  ['GET', /\/traces\/[0-9a-f]{32}\/logs$/, () => ok({ traceId: TRACE, truncated: false, logs: [] })],
  ['GET', /\/traces\/[0-9a-f]{32}\/diagnostics$/, () => ok({ traceId: TRACE, completeness: 'complete', partial: false, findings: [], summary: { durationNs: 0, criticalPath: [], selfTimeByService: [] } })],
  ['GET', /\/facets$/, () => ok({ from: '2026-11-09T10:00:00Z', to: '2026-11-09T11:00:00Z', sampled: false, services: [{ name: 'api-gateway', count: 9 }, { name: 'order-service', count: 5 }], endpoints: [{ name: 'POST /checkout', count: 7 }] })],
];

export function trace(over: Record<string, unknown> = {}) {
  return {
    traceId: TRACE,
    startTime: '2026-11-09T10:15:00.123456789Z',
    durationNs: 239_000_000,
    spanCount: 7,
    serviceCount: 3,
    services: ['api-gateway', 'order-service', 'payment-service'],
    errorCount: 0,
    hasError: false,
    rootPresent: true,
    rootService: 'api-gateway',
    rootName: 'POST /checkout',
    rootStatusCode: 'STATUS_CODE_UNSET',
    rootHttpStatus: 201,
    firstSpanService: 'api-gateway',
    firstSpanName: 'POST /checkout',
    rootCount: 1,
    completeness: 'complete',
    ...over,
  };
}

export function span(over: Record<string, unknown> = {}) {
  return {
    spanId: 'aaaaaaaaaaaaaaaa',
    parentSpanId: null,
    parentStatus: 'root',
    groupIndex: 0,
    depth: 0,
    serviceName: 'api-gateway',
    name: 'POST /checkout',
    kind: 'SPAN_KIND_SERVER',
    startOffsetNs: 0,
    durationNs: 239_000_000,
    statusCode: 'STATUS_CODE_UNSET',
    statusMessage: null,
    attributes: {},
    events: [],
    ...over,
  };
}

function Where() {
  const l = useLocation();
  return <div data-testid="where">{l.pathname + l.search}</div>;
}

/** Renders the whole app at an address, signed in by default. */
export function renderApp(path: string, backend: AuthBackend = fakeBackend(), client?: QueryClient) {
  const queryClient = client ?? createQueryClient();
  queryClient.setDefaultOptions({ queries: { ...queryClient.getDefaultOptions().queries, staleTime: 0 } });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider backend={backend} apiBaseUrl="https://api.test" onSignedOut={() => queryClient.clear()}>
        <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <App />
          <Where />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
  return { ...view, backend, where: () => view.getByTestId('where').textContent };
}
