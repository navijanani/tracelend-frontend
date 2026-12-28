import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { anomalySentence, metricValue } from '../src/features/anomalies/format';
import { mockApi, ok, projectRoutes, PROJECT, renderApp, type Route } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const MIN = 60_000;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
const SETTINGS = { baselineHours: 24, minHistoryHours: 6, deviations: 4, minRequests: 30, minErrorRatePoints: 2, minP95Percent: 50, minP95Ms: 100 };

function anomaly(over: Record<string, unknown> = {}) {
  return {
    id: 'a1', service: 'checkout', endpoint: 'POST /pay', metric: 'p95', periodStart: iso(-6 * MIN), periodMinutes: 5,
    value: 1900, usual: 240, usualLow: 180, usualHigh: 310, deviations: 12.5, requests: 420, ...over,
  };
}

const list = (o: { current?: unknown[]; anomalies?: unknown[]; services?: unknown[]; hasMore?: boolean; offset?: number; computedTo?: string | null } = {}) => ({
  computedTo: o.computedTo === undefined ? iso(-MIN) : o.computedTo,
  anomalies: o.anomalies ?? o.current ?? [],
  offset: o.offset ?? 0,
  hasMore: o.hasMore ?? false,
  current: o.current ?? [],
  services: o.services ?? [{ service: 'checkout', enoughHistory: true, unusualNow: (o.current ?? []).length }, { service: 'cart', enoughHistory: false, unusualNow: 0 }],
  settings: SETTINGS,
});

function series(over: Record<string, unknown> = {}) {
  const periods = [0, 1, 2, 3].map((i) => ({ start: iso((-25 + i * 5) * MIN), requests: 400, errorRate: i === 3 ? 30 : 0.5, p95Ms: i === 3 ? 1900 : 240, partial: false }));
  return {
    service: 'checkout', endpoint: null, hours: 6, computedTo: iso(-MIN), periodMinutes: 5, periods,
    history: { enough: true, firstSeen: iso(-20 * 60 * MIN), needHours: 6, baselineHours: 24 },
    errorRate: { usual: { median: 0.5, low: 0, high: 1.2, periods: 200 }, latest: { value: 30, unusual: true, deviations: 40 } },
    p95: { usual: { median: 240, low: 180, high: 310, periods: 200 }, latest: { value: 1900, unusual: true, deviations: 12.5 } },
    latest: { start: periods[3]!.start, requests: 400 },
    endpoints: ['POST /pay', 'GET /cart'],
    ...over,
  };
}

const routes = (l: unknown, s: unknown = series(), extra: Route[] = []): Route[] => [
  ...extra,
  ['GET', /\/anomalies$/, () => ok(l)],
  ['GET', /\/anomalies\/series$/, () => ok(s)],
  ['GET', /\/deployments$/, () => ok({ deployments: [], offset: 0, hasMore: false, compareMinutes: 30 })],
  ...projectRoutes(),
];

describe('anomaly wording', () => {
  it('says the value, the usual value and the usual range in plain words', () => {
    expect(anomalySentence({ metric: 'p95', value: 1900, usual: 240, usualLow: 180, usualHigh: 310 }, 24)).toBe('p95 is 1.9 s; usually 240 ms (most 5-minute periods between 180 ms and 310 ms) over the last 24 hours.');
    expect(anomalySentence({ metric: 'error_rate', value: 30, usual: 0.5, usualLow: 0, usualHigh: 1.25 }, 24))
      .toBe('Error rate is 30 %; usually 0.5 % (most 5-minute periods between 0 % and 1.3 %) over the last 24 hours.');
    expect(metricValue('p95', 0.4)).toBe('400 µs');
    expect(metricValue('p95', 0)).toBe('0 ms');
    expect(anomalySentence({ metric: 'error_rate', value: 30, usual: 0, usualLow: 0, usualHigh: 0 }, 24))
      .toBe('Error rate is 30 %; usually 0 % (almost every 5-minute period at 0 %) over the last 24 hours.');
  });
});

describe('unusual activity page', () => {
  it('lists what is unusual now and explains the service against its usual, with charts and links', async () => {
    mockApi(routes(list({ current: [anomaly(), anomaly({ id: 'a2', metric: 'error_rate', endpoint: null, value: 30, usual: 0.5, usualLow: 0, usualHigh: 1.2 })] })));
    renderApp(`/p/${PROJECT}/unusual`);
    const now = (await screen.findByRole('heading', { name: 'Unusual now' })).closest('section') as HTMLElement;
    const items = await within(now).findAllByTestId('anomaly');
    expect(items).toHaveLength(2);
    expect(within(items[0]!).getByRole('heading', { name: 'checkout POST /pay' })).toBeInTheDocument();
    expect(within(items[0]!).getByTestId('anomaly-sentence')).toHaveTextContent('p95 is 1.9 s; usually 240 ms');
    expect(within(items[0]!).getByText(/420 requests/)).toBeInTheDocument();
    const panel = await screen.findByTestId('series-panel');
    expect(within(panel).getByTestId('verdict-p95')).toHaveTextContent('Unusualp95 is 1.9 s; usually 240 ms (most 5-minute periods between 180 ms and 310 ms) over the last 24 hours.');
    expect(within(panel).getByTestId('verdict-error_rate')).toHaveTextContent('Error rate is 30 %; usually 0.5 %');
    expect(within(panel).getAllByRole('figure').length).toBe(2);
    expect(within(panel).getByRole('link', { name: 'Failing traces' })).toHaveAttribute('href', `/p/${PROJECT}/traces?service=checkout&status=error`);
    expect(within(panel).getByRole('link', { name: 'Metrics' })).toHaveAttribute('href', `/p/${PROJECT}/metrics?service=checkout`);
    expect(screen.getByText(/How it works: “usual” is the middle value of the last 24 hours/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Unusual' })).toHaveAttribute('href', `/p/${PROJECT}/unusual`);
    // what is unusual now is not listed again under the last 7 days
    const history = screen.getByRole('heading', { name: 'Unusual in the last 7 days' }).closest('section') as HTMLElement;
    expect(within(history).queryAllByTestId('anomaly')).toHaveLength(0);
    expect(within(history).getByText('Nothing else unusual in the last 7 days.')).toBeInTheDocument();
  });

  it('says when there is not enough history yet, and when nothing is unusual', async () => {
    mockApi(routes(list(), series({ service: 'cart', history: { enough: false, firstSeen: iso(-2 * 60 * MIN), needHours: 6, baselineHours: 24 }, errorRate: { usual: null, latest: null }, p95: { usual: null, latest: null } })));
    renderApp(`/p/${PROJECT}/unusual?service=cart`);
    expect(await screen.findByTestId('none-unusual')).toHaveTextContent('Nothing is unusual right now.');
    expect(await screen.findByTestId('not-enough')).toHaveTextContent('Not enough history yet. TraceLens needs 6 hours of requests for cart before it can say what is usual.');
    expect(screen.getByTestId('not-enough')).toHaveTextContent(/First seen 2 hours ago/);
    expect(screen.queryByTestId('verdict-p95')).not.toBeInTheDocument();
    expect(screen.getByText('Nothing unusual in the last 7 days.')).toBeInTheDocument();
  });

  it('says so when nothing has been checked or no service sent requests', async () => {
    mockApi(routes(list({ computedTo: null, services: [] })));
    renderApp(`/p/${PROJECT}/unusual`);
    expect(await screen.findByText(/Not checked yet/)).toBeInTheDocument();
    expect(screen.getByTestId('no-services')).toHaveTextContent('No requests in the last 24 hours');
  });

  it('switches service, endpoint and period, and loads older ones', async () => {
    const { calls } = mockApi(routes(list({ anomalies: [anomaly()], hasMore: true }), series(), [
      ['GET', /\/anomalies$/, ({ url }) => ok(list({ anomalies: [anomaly({ id: `h${url.searchParams.get('offset') ?? 0}` })], hasMore: !url.searchParams.get('offset'), offset: Number(url.searchParams.get('offset') ?? 0) }))],
    ]));
    renderApp(`/p/${PROJECT}/unusual`);
    await screen.findByTestId('series-panel');
    await userEvent.selectOptions(screen.getByLabelText('Endpoint'), 'GET /cart');
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/anomalies/series') && c.search.includes('endpoint=GET+%2Fcart'))).toBe(true));
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'Last 24 hours');
    await waitFor(() => expect(calls.some((c) => c.search.includes('hours=24'))).toBe(true));
    await userEvent.selectOptions(screen.getByLabelText('Service'), 'cart');
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/anomalies/series') && c.search.includes('service=cart'))).toBe(true));
    const history = screen.getByRole('heading', { name: 'Unusual in the last 7 days' }).closest('section') as HTMLElement;
    expect(within(history).getAllByTestId('anomaly')).toHaveLength(1);
    await userEvent.click(within(history).getByRole('button', { name: 'Show older' }));
    await waitFor(() => expect(within(history).getAllByTestId('anomaly')).toHaveLength(2));
    // "Look at this" points the panel at that service and endpoint
    await userEvent.click(within(history).getAllByRole('button', { name: 'Look at this' })[0]!);
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/anomalies/series') && c.search.includes('service=checkout') && c.search.includes('endpoint=POST+%2Fpay'))).toBe(true));
  });

  it('shows hostile names as plain text', async () => {
    mockApi(routes(list({ current: [anomaly({ service: '<img src=x onerror=alert(1)>', endpoint: '<script>x</script>' })] })));
    renderApp(`/p/${PROJECT}/unusual`);
    const items = await screen.findAllByTestId('anomaly');
    expect(items[0]).toHaveTextContent('<img src=x onerror=alert(1)> <script>x</script>');
    expect(items[0]!.querySelector('img, script')).toBeNull();
  });
});

describe('unusual now, on other pages', () => {
  const MS = 1_000_000;
  const metrics: Route = ['GET', /\/metrics$/, () => ok({ from: '2026-11-09T10:00:00Z', to: '2026-11-09T10:05:00Z', bucketSeconds: 60, sampled: false, tracesWithoutRoot: 0,
    totals: { requests: 50, failed: 5, errorRate: 0.1, p50Ns: 40 * MS, p95Ns: 200 * MS, p99Ns: 300 * MS, totalNs: 1 },
    series: [0, 1].map((i) => ({ time: `2026-11-09T10:0${i}:00Z`, requests: 10, failed: 1, errorRate: 0.1, p50Ns: 40 * MS, p95Ns: 200 * MS, p99Ns: 300 * MS })) })];

  it('Metrics names what is unusual, with a link to the panel', async () => {
    mockApi(routes(list({ current: [anomaly()] }), series(), [metrics]));
    renderApp(`/p/${PROJECT}/metrics`);
    const note = await screen.findByTestId('unusual-now');
    expect(note).toHaveTextContent('1 thing is unusual right now:');
    expect(note).toHaveTextContent('checkout POST /pay: p95 is 1.9 s; usually 240 ms');
    expect(within(note).getByRole('link', { name: 'checkout POST /pay' })).toHaveAttribute('href', `/p/${PROJECT}/unusual?service=checkout&endpoint=POST+%2Fpay`);
  });

  it('the map marks unusual services, and nothing shows when it cannot be loaded', async () => {
    const node = (service: string) => ({ service, spanCount: 40, failedSpans: 0, errorRate: 0, p95DurationNs: 90 * MS });
    const map: Route = ['GET', /\/service-map$/, () => ok({ from: '2026-11-09T10:00:00Z', to: '2026-11-09T11:00:00Z', service: null, sampled: false, unknownCallerCount: 0,
      nodes: [node('web'), node('checkout')], edges: [{ caller: 'web', callee: 'checkout', calls: 10, failedCalls: 0, errorRate: 0, p50DurationNs: 1, p95DurationNs: 2, totalDurationNs: 3 }] })];
    mockApi(routes(list({ current: [anomaly()] }), series(), [map]));
    const { unmount } = renderApp(`/p/${PROJECT}/map`);
    expect(await screen.findByTestId('unusual-now')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /^checkout: show its traces.*unusual now$/ })).toBeInTheDocument();
    expect(screen.getAllByTestId('node-unusual')).toHaveLength(1);
    unmount();
    vi.unstubAllGlobals();
    mockApi([map, ['GET', /\/anomalies$/, () => ok({ code: 13, message: 'internal error' }, 500)], ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/map`);
    expect(await screen.findAllByRole('button', { name: /show its traces/ })).toHaveLength(2);
    expect(screen.queryByTestId('unusual-now')).not.toBeInTheDocument();
    expect(screen.queryByTestId('node-unusual')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('the unusual alert rule', () => {
  it('asks only for scope and waits, not a threshold', async () => {
    const { calls } = mockApi([
      ['GET', '/api/v1/projects', () => ok({ projects: [{ id: PROJECT, name: 'Shop', role: 'admin', createdAt: '2026-11-01T00:00:00Z', firingAlerts: 0 }] })],
      ['GET', /\/alerts$/, () => ok({ firing: [], recent: [] })],
      ['GET', /\/alert-rules$/, () => ok({ rules: [] })],
      ['GET', /\/alert-channels$/, () => ok({ channels: [] })],
      ['POST', /\/alert-rules$/, () => ok({}, 201)],
      ...projectRoutes('admin'),
    ]);
    renderApp(`/p/${PROJECT}/alerts`);
    await userEvent.click(await screen.findByRole('button', { name: 'New rule' }));
    const form = screen.getByRole('form', { name: 'New rule' });
    await userEvent.selectOptions(within(form).getByLabelText('Fire when'), 'Unusual for this service');
    expect(within(form).getByText(/No threshold to choose/)).toBeInTheDocument();
    expect(within(form).queryByLabelText(/Threshold/)).not.toBeInTheDocument();
    expect(within(form).queryByLabelText('Over the last')).not.toBeInTheDocument();
    expect(within(form).queryByLabelText('Only with at least')).not.toBeInTheDocument();
    await userEvent.type(within(form).getByLabelText('Name'), 'Checkout unusual');
    await userEvent.type(within(form).getByLabelText('Service'), 'checkout');
    await userEvent.selectOptions(within(form).getByLabelText('Fire after it lasts'), '5');
    await userEvent.click(within(form).getByRole('button', { name: 'Save rule' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: 'Checkout unusual', kind: 'unusual', enabled: true, channelIds: [], resolveAfterMinutes: 5, service: 'checkout', fireAfterMinutes: 5, endpoint: null,
    }));
  });
});
