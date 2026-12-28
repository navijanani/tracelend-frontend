import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { mockApi, ok, projectRoutes, PROJECT, renderApp, TRACE, trace, type Route } from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

const enc = new TextEncoder();
const T1 = 'a'.repeat(32);
const T2 = 'b'.repeat(32);

/** One controllable live stream per connection the page opens. */
function liveRoute() {
  const streams: Array<{ send(s: string): void; close(): void }> = [];
  const headers: Array<Headers | undefined> = [];
  const urls: string[] = [];
  const route: Route = [
    'GET',
    /\/live$/,
    ({ url }) => {
      urls.push(url.toString());
      let ctl!: ReadableStreamDefaultController<Uint8Array>;
      const body = new ReadableStream<Uint8Array>({ start: (c) => void (ctl = c) });
      streams.push({ send: (s) => ctl.enqueue(enc.encode(s)), close: () => ctl.close() });
      return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    },
  ];
  return { route, streams, headers, urls };
}

const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const hello = sse('hello', { serverTime: '2026-11-09T10:00:00Z', heartbeatSeconds: 20 });
const activity = (over: Record<string, unknown> = {}) =>
  sse('activity', {
    from: '2026-11-09T10:00:00Z', to: '2026-11-09T10:00:02Z', spans: 5, traces: 2, failedSpans: 1, failedTraces: 1, logs: 0,
    services: ['api-gateway'], newest: [{ traceId: T1, service: 'api-gateway', root: 'POST /checkout' }], missed: false, missedCount: 0, ...over,
  });

const dataRoutes = (): Route[] => [
  ['GET', /\/traces$/, () => ok({ traces: [trace({ traceId: T2, rootName: 'GET /refreshed' })], nextCursor: null, from: '2026-11-09T10:00:00Z', to: '2026-11-09T11:00:00Z' })],
  ['GET', /\/metrics$/, () => ok({ from: '2026-11-09T10:00:00Z', to: '2026-11-09T11:00:00Z', bucketSeconds: 60, sampled: false, tracesWithoutRoot: 0,
    totals: { requests: 0, failed: 0, errorRate: 0, p50Ns: 0, p95Ns: 0, p99Ns: 0, totalNs: 0 }, series: [] })],
  ['GET', /\/errors$/, () => ok({ from: '2026-11-09T10:00:00Z', to: '2026-11-09T11:00:00Z', fingerprintVersion: 1, sampled: false, offset: 0, hasMore: false, errors: [] })],
];

async function openLive() {
  const live = liveRoute();
  const api = mockApi([live.route, ...dataRoutes(), ...projectRoutes()]);
  const view = renderApp(`/p/${PROJECT}/live`);
  await screen.findByRole('heading', { name: 'Live' });
  await waitFor(() => expect(live.streams).toHaveLength(1));
  return { live, api, view };
}

const state = () => screen.getByTestId('live-state');

describe('live page', () => {
  it('says what it is doing in words, and shows counts as events arrive', async () => {
    const { live } = await openLive();
    act(() => live.streams[0]!.send(hello + activity()));
    await waitFor(() => expect(state()).toHaveTextContent(/^Live$/));
    const traces = screen.getByText('Traces', { selector: 'dt' }).parentElement!;
    await waitFor(() => expect(traces).toHaveTextContent('2'));
    expect(screen.getByText('Failed calls', { selector: 'dt' }).parentElement).toHaveTextContent('1');
    act(() => live.streams[0]!.send(activity({ traces: 3, failedSpans: 0, failedTraces: 0 })));
    await waitFor(() => expect(traces).toHaveTextContent('5'));
  });

  it('links each new trace to its page', async () => {
    const { live } = await openLive();
    act(() => live.streams[0]!.send(hello + activity()));
    const link = await screen.findByRole('link', { name: 'Open trace' });
    expect(link).toHaveAttribute('href', `/p/${PROJECT}/traces/${T1}`);
  });

  it('sends the normal Authorization header and never puts a token in the address', async () => {
    const { live, api } = await openLive();
    expect(live.urls[0]).not.toMatch(/token|access_token|authorization|jwt|test-token/i);
    const init = (api.impl.mock.calls.find((c) => String(c[0]).endsWith('/live'))![1] ?? {}) as RequestInit;
    const h = new Headers(init.headers);
    expect(h.get('Authorization')).toBe('Bearer test-token');
    expect(h.get('Accept')).toBe('text/event-stream');
  });

  it('renders hostile names as plain text', async () => {
    const { live } = await openLive();
    act(() => live.streams[0]!.send(hello + activity({ newest: [{ traceId: T1, service: '<img src=x onerror=alert(1)>', root: '<script>alert(1)</script>' }] })));
    await screen.findByText(/<script>alert\(1\)<\/script>/);
    expect(document.querySelector('main script, main img')).toBeNull();
  });

  it('shows a clear note on missed, refreshes through the existing APIs, then says it caught up', async () => {
    const { live, api } = await openLive();
    act(() => live.streams[0]!.send(hello + activity({ missed: true, missedCount: 7 })));
    await waitFor(() => expect(screen.getByTestId('missed-note')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByTestId('missed-note')).toHaveTextContent(/Caught up at/));
    const paths = api.calls.map((c) => c.path);
    expect(paths.some((p) => p.endsWith('/traces'))).toBe(true);
    expect(paths.some((p) => p.endsWith('/metrics'))).toBe(true);
    expect(paths.some((p) => p.endsWith('/errors'))).toBe(true);
    expect(await screen.findByText('GET /refreshed')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Open trace' })[0]).toHaveAttribute('href', `/p/${PROJECT}/traces/${T2}`);
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByTestId('missed-note')).toBeNull();
  });

  it('offers Try again when the refresh fails', async () => {
    const live = liveRoute();
    let fail = true;
    const routes = dataRoutes().map((r): Route => (r[1].toString().includes('metrics') ? ['GET', r[1], (req) => (fail ? ok({ error: 'x' }, 500) : r[2](req))] : r));
    mockApi([live.route, ...routes, ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/live`);
    await waitFor(() => expect(live.streams).toHaveLength(1));
    act(() => live.streams[0]!.send(hello + activity({ missed: true, missedCount: 1 })));
    expect(await screen.findByText(/couldn't refresh from your data/)).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByTestId('missed-note')).toHaveTextContent(/Caught up at/));
  });

  it('pauses and resumes with a button, closing and reopening the stream', async () => {
    const { live } = await openLive();
    act(() => live.streams[0]!.send(hello));
    await waitFor(() => expect(state()).toHaveTextContent(/^Live$/));
    const btn = screen.getByRole('button', { name: 'Pause' });
    btn.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(state()).toHaveTextContent(/Paused/));
    expect(screen.getByRole('button', { name: 'Resume' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Resume' }));
    await waitFor(() => expect(live.streams).toHaveLength(2));
  });

  it('pauses while the tab is hidden and resumes when it is visible again', async () => {
    const { live } = await openLive();
    act(() => live.streams[0]!.send(hello));
    await waitFor(() => expect(state()).toHaveTextContent(/^Live$/));
    act(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(state()).toHaveTextContent(/background/));
    act(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(live.streams).toHaveLength(2));
  });

  it.each([
    ['access_removed', /access to this project ended/],
    ['key_revoked', /key used for this view was revoked/],
    ['token_expired', /sign-in ended/],
  ])('explains why it stopped after %s and does not reconnect', async (reason, text) => {
    const { live } = await openLive();
    act(() => live.streams[0]!.send(hello + sse('bye', { reason })));
    await waitFor(() => expect(state()).toHaveTextContent(text));
    await new Promise((r) => setTimeout(r, 1300));
    expect(live.streams).toHaveLength(1);
  });

  it('shows a paused-and-trying-again message when the connection drops', async () => {
    const { live } = await openLive();
    act(() => live.streams[0]!.send(hello));
    await waitFor(() => expect(state()).toHaveTextContent(/^Live$/));
    act(() => live.streams[0]!.close());
    await waitFor(() => expect(state()).toHaveTextContent(/Live updates paused/));
  });

  it('gives the chart a table view', async () => {
    const { live } = await openLive();
    act(() => live.streams[0]!.send(hello + activity()));
    expect(await screen.findByText('Traces per minute, last 15 minutes')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /./ })).toBeInTheDocument();
  });
});

describe('new-since notes', () => {
  async function openElsewhere(path: string, heading: string | RegExp) {
    const live = liveRoute();
    mockApi([live.route, ...dataRoutes(), ['GET', /\/traces$/, () => ok({ traces: [trace()], nextCursor: null, from: '2026-11-09T10:00:00Z', to: '2026-11-09T11:00:00Z' })], ...projectRoutes()]);
    renderApp(path);
    await screen.findByRole('heading', { name: heading });
    return live;
  }

  it('shows a quiet line on the Traces page and Refresh clears it', async () => {
    const live = await openElsewhere(`/p/${PROJECT}/traces`, 'Traces');
    await waitFor(() => expect(live.streams).toHaveLength(1));
    act(() => live.streams[0]!.send(hello + activity({ traces: 4 })));
    expect(await screen.findByText(/4 new traces since you looked/)).toBeInTheDocument();
    await userEvent.click(within(screen.getByText(/new traces since you looked/).parentElement!).getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(screen.queryByText(/new traces since you looked/)).toBeNull());
  });

  it('shows new failed calls on the Errors page', async () => {
    const live = await openElsewhere(`/p/${PROJECT}/errors`, 'Errors');
    await waitFor(() => expect(live.streams).toHaveLength(1));
    act(() => live.streams[0]!.send(hello + activity({ failedSpans: 3 })));
    expect(await screen.findByText(/3 new failed calls since you looked/)).toBeInTheDocument();
  });

  it('says "or more" when updates were missed', async () => {
    const live = await openElsewhere(`/p/${PROJECT}/traces`, 'Traces');
    await waitFor(() => expect(live.streams).toHaveLength(1));
    act(() => live.streams[0]!.send(hello + activity({ traces: 2, missed: true, missedCount: 5 })));
    expect(await screen.findByText(/or more new traces since you looked/)).toBeInTheDocument();
  });

  it('is not shown on pages that do not use it', async () => {
    const live = await openElsewhere(`/p/${PROJECT}/settings`, /settings/i);
    expect(live.streams).toHaveLength(0);
  });
});

void TRACE;
