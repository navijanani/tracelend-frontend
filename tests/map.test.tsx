import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { mockApi, ok, projectRoutes, PROJECT, renderApp, type Route } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const node = (service: string, over: Record<string, unknown> = {}) => ({ service, spanCount: 40, failedSpans: 0, errorRate: 0, p95DurationNs: 90_000_000, ...over });
const edge = (caller: string, callee: string, over: Record<string, unknown> = {}) => ({
  caller, callee, calls: 120, failedCalls: 0, errorRate: 0, p50DurationNs: 20_000_000, p95DurationNs: 80_000_000, totalDurationNs: 3_000_000_000, ...over,
});
const mapBody = (over: Record<string, unknown> = {}) => ({
  from: '2026-11-09T10:00:00Z', to: '2026-11-09T11:00:00Z', service: null, sampled: false, unknownCallerCount: 0,
  nodes: [node('web'), node('api', { failedSpans: 4, errorRate: 0.1 }), node('db')],
  edges: [edge('web', 'api', { failedCalls: 12, errorRate: 0.1, calls: 120 }), edge('api', 'db', { calls: 360 })],
  ...over,
});
const mapRoute = (body: unknown = mapBody(), status = 200): Route => ['GET', /\/service-map$/, () => ok(body, status)];
const examples = (traces: unknown[]): Route => ['GET', /\/service-map\/edges\/[^/]+\/[^/]+\/traces$/, () => ok({ caller: 'web', callee: 'api', traces })];
const open = (search = '') => renderApp(`/p/${PROJECT}/map${search}`);

describe('service map page', () => {
  it('is reachable from the navigation', async () => {
    mockApi([mapRoute(), ['GET', /\/traces$/, () => ok({ traces: [], nextCursor: null, from: '2026-11-09T10:00:00Z', to: '2026-11-09T11:00:00Z' })], ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/traces`);
    await userEvent.click(await screen.findByRole('link', { name: 'Map' }));
    expect(await screen.findByRole('heading', { name: 'Service map' })).toBeInTheDocument();
  });

  it('draws every service and call as text, not only as colour', async () => {
    mockApi([mapRoute(), ...projectRoutes()]);
    open();
    const graph = await screen.findByRole('group', { name: 'Services and the calls between them' });
    expect(within(graph).getByRole('button', { name: /^web: show its traces/ })).toBeInTheDocument();
    expect(within(graph).getByRole('button', { name: /^api: show its traces.*10% failed/ })).toBeInTheDocument();
    expect(within(graph).getByRole('button', { name: /web calls api: show example traces\. 120 calls, 10% failed/ })).toBeInTheDocument();
    expect(within(graph).getByText('360 calls')).toBeInTheDocument();
    expect(within(graph).getAllByText(/spans ·/).length).toBe(3);
  });

  it('keeps the time range and service in the address', async () => {
    mockApi([mapRoute(), ...projectRoutes()]);
    const view = open('?range=6h&service=api');
    await screen.findByRole('group', { name: 'Services and the calls between them' });
    expect(screen.getByLabelText('Time range')).toHaveValue('6h');
    await userEvent.selectOptions(screen.getByLabelText('Time range'), '24h');
    await waitFor(() => expect(view.where()).toContain('range=24h'));
    expect(view.where()).toContain('service=api');
  });

  it('sends the window and service to the server', async () => {
    const api = mockApi([mapRoute(), ...projectRoutes()]);
    open('?service=api');
    await screen.findByRole('group', { name: 'Services and the calls between them' });
    const call = api.calls.find((c) => c.path.endsWith('/service-map'))!;
    const q = new URLSearchParams(call.search);
    expect(q.get('service')).toBe('api');
    const span = new Date(q.get('to')!).getTime() - new Date(q.get('from')!).getTime();
    expect(span).toBe(3_600_000);
  });

  it('opens the trace explorer for a service when its node is chosen', async () => {
    mockApi([mapRoute(), ['GET', /\/traces$/, () => ok({ traces: [], nextCursor: null, from: '2026-11-09T10:00:00Z', to: '2026-11-09T11:00:00Z' })], ...projectRoutes()]);
    const view = open('?range=6h');
    await userEvent.click(await screen.findByRole('button', { name: /^db: show its traces/ }));
    await waitFor(() => expect(view.where()).toContain(`/p/${PROJECT}/traces`));
    expect(view.where()).toContain('service=db');
    expect(view.where()).toContain('range=6h');
  });

  it('works from the keyboard', async () => {
    mockApi([mapRoute(), examples([]), ...projectRoutes()]);
    open();
    const e = await screen.findByRole('button', { name: /web calls api/ });
    e.focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { name: 'web to api' })).toBeInTheDocument();
  });

  it('lists example traces for a call, failing first, with links', async () => {
    mockApi([mapRoute(), examples([
      { traceId: 'a'.repeat(32), label: 'failing', startTime: '2026-11-09T10:15:00Z', callDurationNs: 90_000_000, failed: true, traceDurationNs: 120_000_000, rootName: 'POST /checkout' },
      { traceId: 'b'.repeat(32), label: 'slowest', startTime: '2026-11-09T10:16:00Z', callDurationNs: 70_000_000, failed: false, traceDurationNs: 100_000_000, rootName: null },
    ]), ...projectRoutes()]);
    open();
    await userEvent.click(await screen.findByRole('button', { name: /web calls api/ }));
    const section = await screen.findByRole('region', { name: 'web to api' });
    const items = await within(section).findAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]!).getByText('Failing')).toBeInTheDocument();
    expect(within(items[0]!).getByRole('link', { name: 'POST /checkout' })).toHaveAttribute('href', `/p/${PROJECT}/traces/${'a'.repeat(32)}`);
    expect(within(items[1]!).getByText('Slowest')).toBeInTheDocument();
    await userEvent.click(within(section).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('region', { name: 'web to api' })).not.toBeInTheDocument();
  });

  it('shows a table of the same calls that can be sorted', async () => {
    mockApi([mapRoute(), examples([]), ...projectRoutes()]);
    const view = open('?view=table');
    const table = await screen.findByRole('table', { name: 'Calls between services' });
    const names = () => within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0]!.textContent);
    expect(names()).toEqual(['api', 'web']); // most calls first: api to db (360)
    await userEvent.click(within(table).getByRole('button', { name: /Caller/ }));
    expect(names()).toEqual(['api', 'web']); // alphabetical
    await userEvent.click(within(table).getByRole('button', { name: /Caller/ }));
    expect(names()).toEqual(['web', 'api']);
    expect(within(table).getByRole('columnheader', { name: /Caller/ })).toHaveAttribute('aria-sort', 'descending');
    await userEvent.click(within(table).getAllByRole('button', { name: /web calls api/ })[0]!);
    expect(await screen.findByRole('heading', { name: 'web to api' })).toBeInTheDocument();
    expect(view.where()).toContain('view=table');
  });

  it('switches between the map and the table', async () => {
    mockApi([mapRoute(), ...projectRoutes()]);
    const view = open();
    await screen.findByRole('group', { name: 'Services and the calls between them' });
    await userEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(view.where()).toContain('view=table');
    await userEvent.click(screen.getByRole('button', { name: 'Map' }));
    expect(await screen.findByRole('group', { name: 'Services and the calls between them' })).toBeInTheDocument();
  });

  it('draws services that call each other as two lines and says so', async () => {
    mockApi([mapRoute(mapBody({ nodes: [node('a'), node('b')], edges: [edge('a', 'b'), edge('b', 'a')] })), ...projectRoutes()]);
    open();
    const graph = await screen.findByRole('group', { name: 'Services and the calls between them' });
    expect(within(graph).getAllByRole('button', { name: /calls .*: show example traces/ })).toHaveLength(2);
    expect(screen.getByText(/call each other, so those calls are drawn as two lines/)).toBeInTheDocument();
  });

  it('explains an empty period', async () => {
    mockApi([mapRoute(mapBody({ nodes: [], edges: [] })), ...projectRoutes()]);
    open();
    expect(await screen.findByText('No calls between services yet')).toBeInTheDocument();
  });

  it('lists services that have no calls between them', async () => {
    mockApi([mapRoute(mapBody({ nodes: [node('solo')], edges: [] })), ...projectRoutes()]);
    open();
    expect(await screen.findByText('No calls between services yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'solo' })).toBeInTheDocument();
  });

  it('says when numbers are partial or callers are unknown', async () => {
    mockApi([mapRoute(mapBody({ sampled: true, unknownCallerCount: 7 })), ...projectRoutes()]);
    open();
    expect(await screen.findByText(/The map is based on the newest part of it/)).toBeInTheDocument();
    expect(screen.getByText('7 spans name a caller we have not stored, so they are not on the map.')).toBeInTheDocument();
  });

  it('says it is busy when the server is, and offers nothing to hammer', async () => {
    mockApi([['GET', /\/service-map$/, () => ok({ code: 14, message: 'busy' }, 503, { 'Retry-After': '1' })], ...projectRoutes()]);
    open();
    expect(await screen.findByText("We couldn't load the map.", undefined, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/busy/i);
  }, 15000);

  it('shows a plain error with a retry for other failures', async () => {
    let n = 0;
    mockApi([['GET', /\/service-map$/, () => (++n === 1 ? ok({ code: 13, message: 'x' }, 500) : ok(mapBody()))], ...projectRoutes()]);
    open();
    expect(await screen.findByText("We couldn't load the map.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('group', { name: 'Services and the calls between them' })).toBeInTheDocument();
  });
});
