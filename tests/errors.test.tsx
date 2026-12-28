import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { mockApi, ok, projectRoutes, PROJECT, renderApp, type Route } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const FP1 = '1.' + 'a'.repeat(32);
const FP2 = '1.' + 'b'.repeat(32);
const TRACE1 = 'c'.repeat(32);
const group = (over: Record<string, unknown> = {}) => ({
  fingerprint: FP1, version: 1, title: 'TimeoutError: payment took longer than ? ms', service: 'payment-service', spanNames: ['POST /pay'],
  occurrences: 12, traces: 9, firstSeen: '2026-11-09T09:00:00Z', lastSeen: '2026-11-09T10:55:00Z', status: 'open', cameBack: false, cameBackAt: null,
  collision: false, example: { traceId: TRACE1, spanId: 'd'.repeat(16) }, trend: { previousOccurrences: 6, isNew: false, changePercent: 100 }, ...over,
});
const list = (errors: unknown[], over: Record<string, unknown> = {}) => ({
  from: '2026-11-08T11:00:00Z', to: '2026-11-09T11:00:00Z', fingerprintVersion: 1, sampled: false, offset: 0, hasMore: false, errors, ...over,
});
const listRoute = (body: unknown | ((u: URL) => unknown)): Route => ['GET', /\/errors$/, ({ url }) => ok(typeof body === 'function' ? (body as (u: URL) => unknown)(url) : body)];
const detail = (over: Record<string, unknown> = {}) => ({
  ...group(), frames: ['com.shop.Pay.charge', 'com.shop.Http.send'], from: '2026-11-08T11:00:00Z', to: '2026-11-09T11:00:00Z', fingerprintVersion: 1, sampled: false,
  bucketSeconds: 3600, series: [0, 1, 2].map((i) => ({ time: `2026-11-09T0${i}:00:00Z`, occurrences: i * 4 })),
  examples: [
    { traceId: TRACE1, spanId: 'd'.repeat(16), startTime: '2026-11-09T10:55:00Z', durationNs: 5_000_000_000, occurrencesInTrace: 1, label: 'newest' },
    { traceId: 'e'.repeat(32), spanId: 'f'.repeat(16), startTime: '2026-11-09T08:00:00Z', durationNs: 4_000_000_000, occurrencesInTrace: 3, label: 'most_failures' },
  ],
  statusInfo: { status: 'open', storedStatus: 'open', cameBack: false, cameBackAt: null, changedAt: null, changedBy: null },
  history: [], ...over,
});
const detailRoute = (body: unknown, status = 200): Route => ['GET', /\/errors\/detail$/, () => ok(body, status)];
const D = `/p/${PROJECT}/errors/detail?fingerprint=${FP1}`;

describe('errors list', () => {
  it('is reachable from the menu and shows each group in plain words', async () => {
    mockApi([listRoute(list([group(), group({ fingerprint: FP2, title: 'Error with no message', trend: { previousOccurrences: 0, isNew: true, changePercent: null }, occurrences: 1 })])), ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/logs`.replace('logs', 'metrics'));
    await userEvent.click(await screen.findByRole('link', { name: 'Errors' }));
    expect(await screen.findByRole('heading', { name: 'Errors' })).toBeInTheDocument();
    expect(screen.getByText('TimeoutError: payment took longer than ? ms')).toBeInTheDocument();
    expect(screen.getByText('12 times')).toBeInTheDocument();
    expect(screen.getByText('1 time')).toBeInTheDocument();
    expect(screen.getByText('↑ 100% (was 6)')).toBeInTheDocument();
    expect(screen.getByText('New')).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent(/without their values/);
  });

  it('marks came-back and ambiguous groups', async () => {
    mockApi([listRoute(list([group({ cameBack: true, cameBackAt: '2026-11-09T10:00:00Z' }), group({ fingerprint: FP2, collision: true, title: 'Other' })])), ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/errors`);
    expect(await screen.findByText('Came back')).toBeInTheDocument();
    expect(screen.getByText('Ambiguous')).toBeInTheDocument();
  });

  it('keeps filters in the address and sends them to the server', async () => {
    const api = mockApi([listRoute(list([group()])), ...projectRoutes()]);
    const view = renderApp(`/p/${PROJECT}/errors?range=6h&service=payment-service&status=resolved&sort=new`);
    await screen.findByText(/TimeoutError/);
    const call = api.calls.find((c) => c.path.endsWith('/errors'))!;
    const q = new URLSearchParams(call.search);
    expect([q.get('service'), q.get('status'), q.get('sort')]).toEqual(['payment-service', 'resolved', 'new']);
    expect(new Date(q.get('to')!).getTime() - new Date(q.get('from')!).getTime()).toBe(6 * 3_600_000);
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'all');
    await waitFor(() => expect(view.where()).toContain('status=all'));
    expect(view.where()).toContain('sort=new');
  });

  it('ignores junk in the address', async () => {
    const api = mockApi([listRoute(list([])), ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/errors?status=<script>&sort=drop&range=forever`);
    await screen.findByText('No errors in this period');
    const q = new URLSearchParams(api.calls.find((c) => c.path.endsWith('/errors'))!.search);
    expect([q.get('status'), q.get('sort')]).toEqual(['open', 'occurrences']);
  });

  it('pages with Show more', async () => {
    const api = mockApi([
      listRoute((u: URL) => (u.searchParams.get('offset') === '0' ? list([group()], { hasMore: true }) : list([group({ fingerprint: FP2, title: 'Second problem' })], { offset: 50 }))),
      ...projectRoutes(),
    ]);
    renderApp(`/p/${PROJECT}/errors`);
    await userEvent.click(await screen.findByRole('button', { name: 'Show more' }));
    expect(await screen.findByText('Second problem')).toBeInTheDocument();
    expect(api.calls.filter((c) => c.path.endsWith('/errors')).map((c) => new URLSearchParams(c.search).get('offset'))).toEqual(['0', '50']);
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
  });

  it('says so when the data is partial, empty, or failing', async () => {
    mockApi([listRoute(list([group()], { sampled: true })), ...projectRoutes()]);
    const first = renderApp(`/p/${PROJECT}/errors`);
    expect(await screen.findByText(/based on the newest part/)).toBeInTheDocument();
    first.unmount();
    mockApi([['GET', /\/errors$/, () => ok({ message: 'busy' }, 500)], ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/errors`);
    expect(await screen.findByText("We couldn't load the errors.")).toBeInTheDocument();
  });

  it('shows hostile text as plain text', async () => {
    mockApi([listRoute(list([group({ title: '<img src=x onerror=alert(1)>' })])), ...projectRoutes()]);
    const { container } = renderApp(`/p/${PROJECT}/errors`);
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });
});

describe('error detail', () => {
  it('shows counts, a chart with a table, frames and example traces', async () => {
    mockApi([detailRoute(detail()), ...projectRoutes('viewer')]);
    renderApp(D);
    expect(await screen.findByRole('heading', { name: 'TimeoutError: payment took longer than ? ms' })).toBeInTheDocument();
    expect(screen.getByText('com.shop.Pay.charge')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show as table' }));
    expect(within(await screen.findByRole('table', { name: 'Times it happened' })).getAllByRole('row').length).toBe(4);
    const links = screen.getAllByRole('link', { name: 'Open trace' });
    expect(links[0]).toHaveAttribute('href', `/p/${PROJECT}/traces/${TRACE1}?span=${'d'.repeat(16)}`);
    expect(screen.getByText(/Most failures in one trace/)).toHaveTextContent('failed 3 times in this trace');
  });

  it('lets a viewer read but not change the status', async () => {
    mockApi([detailRoute(detail()), ...projectRoutes('viewer')]);
    renderApp(D);
    await screen.findByText('Only admins and owners can change the status.');
    expect(screen.queryByRole('button', { name: 'Mark resolved' })).not.toBeInTheDocument();
  });

  it('lets an admin mark it resolved and refreshes', async () => {
    let status = 'open';
    const api = mockApi([
      ['GET', /\/errors\/detail$/, () => ok(detail({ statusInfo: { ...detail().statusInfo, status, storedStatus: status } }))],
      ['PUT', /\/errors\/status$/, ({ body }) => { status = (body as { status: string }).status; return ok({ fingerprint: FP1, status, changed: true }); }],
      ...projectRoutes('admin'),
    ]);
    renderApp(D);
    await userEvent.click(await screen.findByRole('button', { name: 'Mark resolved' }));
    expect(api.calls.find((c) => c.method === 'PUT')!.body).toEqual({ fingerprint: FP1, status: 'resolved' });
    expect(await screen.findByRole('button', { name: 'Mark open' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark resolved' })).not.toBeInTheDocument();
  });

  it('explains a failed change', async () => {
    mockApi([detailRoute(detail()), ['PUT', /\/errors\/status$/, () => ok({ message: 'ambiguous group' }, 409)], ...projectRoutes('owner')]);
    renderApp(D);
    await userEvent.click(await screen.findByRole('button', { name: 'Ignore' }));
    expect(await screen.findByText("We couldn't change the status.")).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Ambiguous group.');
  });

  it('shows came back, history and who changed it', async () => {
    mockApi([detailRoute(detail({
      statusInfo: { status: 'open', storedStatus: 'resolved', cameBack: true, cameBackAt: '2026-11-09T10:00:00Z', changedAt: '2026-11-09T09:00:00Z', changedBy: 'boss@example.test' },
      history: [{ from: 'open', to: 'resolved', at: '2026-11-09T09:00:00Z', by: 'boss@example.test' }],
    })), ...projectRoutes('admin')]);
    renderApp(D);
    expect(await screen.findByText(/Came back:/)).toBeInTheDocument();
    expect(screen.getAllByText(/boss@example.test/).length).toBeGreaterThan(0);
    expect(screen.getByText('Open → Resolved')).toBeInTheDocument();
  });

  it('shows no emails when the server sends none', async () => {
    mockApi([detailRoute(detail({ history: [{ from: 'open', to: 'resolved', at: '2026-11-09T09:00:00Z', by: null }] })), ...projectRoutes('viewer')]);
    renderApp(D);
    await screen.findByText('Open → Resolved');
    expect(screen.getByRole('main').textContent).not.toMatch(/@/);
  });

  it('handles an unknown, missing or malformed error', async () => {
    mockApi([detailRoute({ message: 'not found' }, 404), ...projectRoutes()]);
    const a = renderApp(D);
    expect(await screen.findByText('This error did not happen in this period')).toBeInTheDocument();
    a.unmount();
    const api = mockApi([...projectRoutes()]);
    renderApp(`/p/${PROJECT}/errors/detail?fingerprint=nope`);
    expect(await screen.findByText('No error chosen')).toBeInTheDocument();
    expect(api.calls.some((c) => c.path.endsWith('/errors/detail'))).toBe(false);
  });

  it('is reachable from a list row and keeps the back link filters', async () => {
    mockApi([listRoute(list([group()])), detailRoute(detail()), ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/errors?status=all`);
    await userEvent.click(await screen.findByRole('link', { name: 'TimeoutError: payment took longer than ? ms' }));
    const back = await screen.findByRole('link', { name: /All errors/ });
    expect(back).toHaveAttribute('href', `/p/${PROJECT}/errors?status=all`);
  });
});
