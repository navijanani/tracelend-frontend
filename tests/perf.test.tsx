import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { mockApi, ok, projectRoutes, PROJECT, renderApp, type Route } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const MS = 1_000_000;
const stats = (over: Record<string, unknown> = {}) => ({ requests: 100, failed: 10, errorRate: 0.1, p50Ns: 40 * MS, p95Ns: 200 * MS, p99Ns: 300 * MS, ...over });
const point = (i: number, over: Record<string, unknown> = {}) => ({ time: `2026-11-09T10:${String(i).padStart(2, '0')}:00Z`, ...stats({ requests: 10 * (i + 1), failed: i }), ...over });
const metricsBody = (over: Record<string, unknown> = {}) => ({
  from: '2026-11-09T10:00:00Z', to: '2026-11-09T11:00:00Z', bucketSeconds: 60, sampled: false, tracesWithoutRoot: 0,
  totals: { ...stats(), totalNs: 5_000 * MS }, series: [point(0), point(1), point(2)], ...over,
});
const metricsRoute = (body: unknown = metricsBody(), status = 200): Route => ['GET', /\/metrics$/, () => ok(body, status)];
const row = (over: Record<string, unknown> = {}) => ({
  service: 'web', endpoint: 'GET /orders', ...stats(), totalNs: 4_000 * MS, slowestTraceId: 'a'.repeat(32),
  change: { comparable: false, previousRequests: 3 }, ...over,
});
const endpointsBody = (rows: unknown[], over: Record<string, unknown> = {}) => ({
  from: '2026-11-09T10:00:00Z', to: '2026-11-09T11:00:00Z', sampled: false, offset: 0, hasMore: false, endpoints: rows, ...over,
});
const endpointsRoute = (body: unknown): Route => ['GET', /\/endpoints$/, () => ok(body)];

describe('navigation', () => {
  it('reaches the three new pages from the project menu', async () => {
    mockApi([metricsRoute(), endpointsRoute(endpointsBody([])), ['GET', /\/slow-queries$/, () => ok({ from: 'a', to: 'b', sampled: false, statements: [] })], ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/metrics`);
    expect(await screen.findByRole('heading', { name: 'Metrics' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Endpoints' }));
    expect(await screen.findByRole('heading', { name: 'Endpoints' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Slow queries' }));
    expect(await screen.findByRole('heading', { name: 'Slow queries' })).toBeInTheDocument();
  });
});

describe('metrics page', () => {
  it('shows totals in words and three charts with written summaries', async () => {
    mockApi([metricsRoute(), ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/metrics`);
    expect(await screen.findByText('Requests over time')).toBeInTheDocument();
    expect(screen.getByText('10 failed (10%)')).toBeInTheDocument();
    expect(screen.getAllByRole('img').length).toBe(3);
    expect(screen.getByRole('img', { name: /Typical 40 ms, slow end 200 ms, slowest 300 ms/ })).toBeInTheDocument();
  });

  it('offers every chart as a table with the same numbers', async () => {
    mockApi([metricsRoute(), ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/metrics`);
    await screen.findByText('Requests over time');
    await userEvent.click(screen.getAllByRole('button', { name: 'Show as table' })[0]!);
    const table = await screen.findByRole('table', { name: 'Requests over time' });
    expect(within(table).getAllByRole('row').length).toBe(4);
    expect(within(table).getByText('30')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show as chart' }));
    expect(screen.queryByRole('table', { name: 'Requests over time' })).not.toBeInTheDocument();
  });

  it('reads out a point when the arrow keys are used', async () => {
    mockApi([metricsRoute(), ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/metrics`);
    await screen.findByText('Requests over time');
    const group = screen.getAllByRole('group', { name: /Requests over time/ })[0]!;
    group.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getAllByTestId('chart-readout')[0]).toHaveTextContent(/: 10$/);
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    expect(screen.getAllByTestId('chart-readout')[0]).toHaveTextContent(/: 30$/);
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getAllByTestId('chart-readout')[0]).toHaveTextContent(/: 20$/);
  });

  it('gives each latency line its own dash pattern, not just a colour', async () => {
    mockApi([metricsRoute(), ...projectRoutes()]);
    const { container } = renderApp(`/p/${PROJECT}/metrics`);
    await screen.findByText('How long requests took');
    const lines = [...container.querySelectorAll('figure')].find((f) => f.textContent?.includes('How long requests took'))!.querySelectorAll('polyline');
    const dashes = [...lines].map((l) => l.getAttribute('stroke-dasharray'));
    expect(new Set(dashes).size).toBe(3);
  });

  it('keeps range and service in the address and sends them to the server', async () => {
    const api = mockApi([metricsRoute(), ...projectRoutes()]);
    const view = renderApp(`/p/${PROJECT}/metrics?range=6h&service=web`);
    await screen.findByText('Requests over time');
    const call = api.calls.find((c) => c.path.endsWith('/metrics'))!;
    const q = new URLSearchParams(call.search);
    expect(q.get('service')).toBe('web');
    expect(new Date(q.get('to')!).getTime() - new Date(q.get('from')!).getTime()).toBe(6 * 3_600_000);
    await userEvent.selectOptions(screen.getByLabelText('Time range'), '24h');
    await waitFor(() => expect(view.where()).toContain('range=24h'));
    expect(view.where()).toContain('service=web');
  });

  it('says so when there is nothing, when data is partial, and when traces are missing a first request', async () => {
    mockApi([metricsRoute(metricsBody({ totals: { ...stats({ requests: 0, failed: 0, errorRate: 0 }), totalNs: 0 }, series: [], tracesWithoutRoot: 2, sampled: true })), ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/metrics`);
    expect(await screen.findByText('No requests in this period')).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent(/partial/);
    expect(screen.getByText(/2 traces have no stored first request/)).toBeInTheDocument();
  });

  it('shows a plain error with a retry that works', async () => {
    let calls = 0;
    mockApi([['GET', /\/metrics$/, () => (++calls === 1 ? ok({ code: 13, message: 'x' }, 500) : ok(metricsBody()))], ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/metrics`);
    expect(await screen.findByText("We couldn't load the metrics.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Requests over time')).toBeInTheDocument();
  });
});

describe('endpoints page', () => {
  it('lists endpoints with failures and times as text', async () => {
    mockApi([endpointsRoute(endpointsBody([row()])), ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/endpoints`);
    const table = await screen.findByRole('table', { name: 'Endpoints' });
    expect(within(table).getByRole('link', { name: 'GET /orders' })).toHaveAttribute('href', expect.stringContaining('/endpoints/detail?service=web&endpoint=GET+%2Forders'));
    expect(within(table).getByText('10% (10)')).toBeInTheDocument();
    expect(within(table).getByText('200 ms')).toBeInTheDocument();
  });

  it('explains change in words with an arrow, and says when it cannot compare', async () => {
    mockApi([endpointsRoute(endpointsBody([
      row({ endpoint: 'GET /slower', change: { comparable: true, previousRequests: 50, p95ChangePercent: 40, previousP95Ns: 100 * MS, errorRateChange: 0.1 } }),
      row({ endpoint: 'GET /faster', change: { comparable: true, previousRequests: 50, p95ChangePercent: -25, previousP95Ns: 100 * MS, errorRateChange: 0 } }),
      row({ endpoint: 'GET /same', change: { comparable: true, previousRequests: 50, p95ChangePercent: 2, previousP95Ns: 100 * MS, errorRateChange: 0 } }),
      row({ endpoint: 'GET /thin' }),
    ])), ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/endpoints`);
    expect(await screen.findByText('Slower by 40% (was 100 ms)')).toBeInTheDocument();
    expect(screen.getByText('10 points more failures')).toBeInTheDocument();
    expect(screen.getByText('Faster by 25% (was 100 ms)')).toBeInTheDocument();
    expect(screen.getByText('About the same')).toBeInTheDocument();
    expect(screen.getByText('Not enough requests to compare')).toBeInTheDocument();
  });

  it('keeps the sort in the address and asks the server for it', async () => {
    const api = mockApi([endpointsRoute(endpointsBody([row()])), ...projectRoutes()]);
    const view = renderApp(`/p/${PROJECT}/endpoints`);
    await screen.findByRole('table', { name: 'Endpoints' });
    await userEvent.selectOptions(screen.getByLabelText('Sort by'), 'p95');
    await waitFor(() => expect(view.where()).toContain('sort=p95'));
    await waitFor(() => expect(api.calls.some((c) => c.search.includes('sort=p95'))).toBe(true));
  });

  it('shows more by asking for a longer list', async () => {
    const api = mockApi([['GET', /\/endpoints$/, ({ url }) => ok(endpointsBody([row()], { hasMore: url.searchParams.get('limit') === '50' }))], ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/endpoints`);
    await userEvent.click(await screen.findByRole('button', { name: 'Show more' }));
    await waitFor(() => expect(api.calls.some((c) => c.search.includes('limit=100'))).toBe(true));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument());
  });

  it('treats hostile names as plain text', async () => {
    const evil = '<img src=x onerror=alert(1)>';
    mockApi([endpointsRoute(endpointsBody([row({ endpoint: evil, service: '<b>svc</b>' })])), ...projectRoutes()]);
    const { container } = renderApp(`/p/${PROJECT}/endpoints`);
    expect(await screen.findByText(evil)).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
  });

  it('has an empty state', async () => {
    mockApi([endpointsRoute(endpointsBody([])), ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/endpoints`);
    expect(await screen.findByText('No endpoints in this period')).toBeInTheDocument();
  });
});

describe('endpoint detail page', () => {
  const trace = (id: string, failed: boolean) => ({ traceId: id.repeat(32), startTime: '2026-11-09T10:05:00Z', durationNs: 900 * MS, failed });
  const detail = () => ({ ...metricsBody(), service: 'web', endpoint: 'GET /orders', slowest: [trace('a', false)], failing: [], calledServices: [{ service: 'inventory', calls: 12 }] });

  it('shows the charts, example traces, and who it calls', async () => {
    const api = mockApi([['GET', /\/endpoints\/detail$/, () => ok(detail())], ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/endpoints/detail?service=web&endpoint=GET%20%2Forders`);
    expect(await screen.findByRole('heading', { name: 'GET /orders' })).toBeInTheDocument();
    const q = new URLSearchParams(api.calls.find((c) => c.path.endsWith('/endpoints/detail'))!.search);
    expect(q.get('service')).toBe('web');
    expect(q.get('endpoint')).toBe('GET /orders');
    expect(await screen.findByText('How long requests took')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open trace' })).toHaveAttribute('href', `/p/${PROJECT}/traces/${'a'.repeat(32)}`);
    expect(screen.getByText('Nothing failed in this period.')).toBeInTheDocument();
    expect(screen.getByText('inventory')).toBeInTheDocument();
    expect(screen.getByText('12 calls')).toBeInTheDocument();
  });

  it('asks for an endpoint when none is chosen, without calling the server', async () => {
    const api = mockApi([...projectRoutes()]);
    renderApp(`/p/${PROJECT}/endpoints/detail`);
    expect(await screen.findByText('Choose an endpoint from the list first.')).toBeInTheDocument();
    expect(api.calls.some((c) => c.path.endsWith('/endpoints/detail'))).toBe(false);
  });
});

describe('slow queries page', () => {
  const stmt = (over: Record<string, unknown> = {}) => ({
    statement: 'SELECT * FROM users WHERE id = ?', hidden: false, system: 'postgresql', calls: 8, failed: 0, p50Ns: 30 * MS, p95Ns: 90 * MS, totalNs: 400 * MS,
    slowestTraceId: 'b'.repeat(32), slowestSpanId: '00000000000000c1', slowestNs: 120 * MS, services: ['api'], ...over,
  });
  const route = (statements: unknown[], sampled = false): Route => ['GET', /\/slow-queries$/, () => ok({ from: 'a', to: 'b', sampled, statements })];

  it('always says that values are removed, and shows the statement shape', async () => {
    mockApi([route([stmt()]), ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/slow-queries`);
    expect(await screen.findByText('SELECT * FROM users WHERE id = ?')).toBeInTheDocument();
    expect(screen.getByText(/shown without their values/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See its trace' })).toHaveAttribute('href', `/p/${PROJECT}/traces/${'b'.repeat(32)}?span=00000000000000c1`);
  });

  it('shows a hidden statement as hidden but keeps its timings', async () => {
    mockApi([route([stmt({ statement: null, hidden: true, totalNs: 8 * MS })]), ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/slow-queries`);
    expect(await screen.findByText('Statement hidden')).toBeInTheDocument();
    expect(screen.getByText('8 ms')).toBeInTheDocument();
  });

  it('keeps the sort in the address and has an empty state', async () => {
    const api = mockApi([route([]), ...projectRoutes()]);
    const view = renderApp(`/p/${PROJECT}/slow-queries`);
    expect(await screen.findByText('No database calls in this period')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Sort by'), 'calls');
    await waitFor(() => expect(view.where()).toContain('sort=calls'));
    await waitFor(() => expect(api.calls.some((c) => c.search.includes('sort=calls'))).toBe(true));
  });

  it('treats a hostile statement as plain text', async () => {
    const evil = 'SELECT <script>alert(1)</script>';
    mockApi([route([stmt({ statement: evil })]), ...projectRoutes()]);
    const { container } = renderApp(`/p/${PROJECT}/slow-queries`);
    expect(await screen.findByText(evil)).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
  });
});
