import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { mockApi, ok, projectRoutes, PROJECT, renderApp, type Route } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const MIN = 60_000;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
const win = (over: Record<string, unknown> = {}) => ({ requests: 1200, errorRate: 0.4, p95Ms: 240, partial: false, ...over });

function deployment(over: Record<string, unknown> = {}) {
  return {
    id: 'd1', service: 'checkout', version: 'v1.4.2', environment: 'production', commit: '9f2c1ab',
    url: 'https://github.com/acme/shop/releases/v1.4.2', reported: true, detected: true, deployedAt: iso(-60 * MIN),
    impact: { before: win(), after: win({ requests: 1150, errorRate: 3.1, p95Ms: 1900 }), afterMinutes: 30 },
    ...over,
  };
}

const list = (rows: unknown[], over: Record<string, unknown> = {}) => ({ deployments: rows, offset: 0, hasMore: false, compareMinutes: 30, ...over });

describe('deployments page', () => {
  it('lists releases with what changed around them, in words', async () => {
    mockApi([['GET', /\/deployments$/, () => ok(list([deployment(), deployment({ id: 'd2', version: 'v1.4.3', environment: null, commit: null, url: null, reported: false, deployedAt: iso(-10 * MIN),
      impact: { before: win({ errorRate: 1, partial: true }), after: win({ requests: 300, errorRate: 1, p95Ms: 250 }), afterMinutes: 10 } }),
      deployment({ id: 'd3', version: 'v0.1', impact: { before: win({ requests: 0, errorRate: null, p95Ms: null }), after: win({ requests: 0, errorRate: null, p95Ms: null }), afterMinutes: 30 } }),
      deployment({ id: 'd4', version: 'v9', deployedAt: iso(0), impact: { before: win(), after: null, afterMinutes: 0 } })]))], ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/deployments`);
    const rows = await screen.findAllByTestId('deployment');
    expect(rows).toHaveLength(4);
    const first = rows[0]!;
    expect(within(first).getByRole('heading', { name: 'checkout v1.4.2' })).toBeInTheDocument();
    expect(within(first).getByText('production')).toBeInTheDocument();
    expect(within(first).getByText(/Reported · Noticed in telemetry/)).toBeInTheDocument();
    expect(within(first).getByText('commit 9f2c1ab')).toBeInTheDocument();
    const link = within(first).getByRole('link', { name: 'Release notes' });
    expect(link).toHaveAttribute('href', 'https://github.com/acme/shop/releases/v1.4.2');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    const impact = within(first).getByTestId('impact');
    expect(impact).toHaveTextContent('Error rate went from 0.4 % to 3.1 %');
    expect(impact).toHaveTextContent('p95 went from 240 ms to 1.9 s');
    expect(impact).toHaveTextContent('Requests: 1,200 before, 1,150 after');
    expect(within(rows[1]!).getByTestId('impact')).toHaveTextContent('Error rate stayed at 1 %');
    expect(within(rows[1]!).getByTestId('impact')).toHaveTextContent('Based on the newest requests only.');
    expect(within(rows[1]!).getByTestId('impact')).toHaveTextContent('after: the first 10 minutes so far');
    expect(within(rows[1]!).getByText('Noticed in telemetry')).toBeInTheDocument();
    expect(within(rows[2]!).getByTestId('impact')).toHaveTextContent('No requests to compare.');
    expect(within(rows[3]!).getByTestId('impact')).toHaveTextContent('Too soon to compare.');
    expect(screen.getByText('30 minutes before and after')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Deployments' })).toHaveAttribute('href', `/p/${PROJECT}/deployments`);
  });

  it('explains how to get deployments when there are none', async () => {
    mockApi([['GET', /\/deployments$/, () => ok(list([]))], ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/deployments`);
    expect(await screen.findByText('No deployments in this period.')).toBeInTheDocument();
    expect(screen.getByText(/POST \/v1\/deployments/)).toBeInTheDocument();
  });

  it('filters by service and period, and shows older ones on request', async () => {
    const { calls } = mockApi([['GET', /\/deployments$/, ({ url }) => {
      const u = url;
      if (u.searchParams.get('impact') === 'false') return ok(list([deployment(), deployment({ id: 'x', service: 'cart' })]));
      return ok(list([deployment({ id: `p${u.searchParams.get('offset') ?? 0}` })], { hasMore: !u.searchParams.get('offset'), offset: Number(u.searchParams.get('offset') ?? 0) }));
    }], ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/deployments`);
    await screen.findAllByTestId('deployment');
    await userEvent.selectOptions(screen.getByLabelText('Service'), 'cart');
    await waitFor(() => expect(calls.some((c) => c.search.includes('service=cart') && !c.search.includes('impact=false'))).toBe(true));
    await userEvent.selectOptions(screen.getByLabelText('Period'), 'Last 24 hours');
    await waitFor(() => expect(screen.getAllByTestId('deployment')).toHaveLength(1));
    await userEvent.click(screen.getByRole('button', { name: 'Show older' }));
    await waitFor(() => expect(screen.getAllByTestId('deployment')).toHaveLength(2));
    expect(calls.some((c) => c.search.includes('offset=1'))).toBe(true);
  });

  it('shows hostile text as plain text', async () => {
    mockApi([['GET', /\/deployments$/, () => ok(list([deployment({ service: '<img src=x onerror=alert(1)>', version: '<script>x</script>', environment: '<b>e</b>' })]))], ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/deployments`);
    const row = await screen.findByTestId('deployment');
    expect(row).toHaveTextContent('<img src=x onerror=alert(1)>');
    expect(row.querySelector('img, script, b')).toBeNull();
  });
});

describe('deployment markers on charts', () => {
  const MS = 1_000_000;
  const point = (i: number) => ({ time: `2026-11-09T10:0${i}:00Z`, requests: 10, failed: 1, errorRate: 0.1, p50Ns: 40 * MS, p95Ns: 200 * MS, p99Ns: 300 * MS });
  const metrics: Route = ['GET', /\/metrics$/, () => ok({ from: '2026-11-09T10:00:00Z', to: '2026-11-09T10:05:00Z', bucketSeconds: 60, sampled: false, tracesWithoutRoot: 0,
    totals: { requests: 50, failed: 5, errorRate: 0.1, p50Ns: 40 * MS, p95Ns: 200 * MS, p99Ns: 300 * MS, totalNs: 1 }, series: [0, 1, 2, 3, 4].map(point) })];

  it('mark each deployment on the Metrics charts and name them in words', async () => {
    const { calls } = mockApi([metrics, ['GET', /\/deployments$/, () => ok(list([deployment({ deployedAt: '2026-11-09T10:02:30Z', impact: undefined })]))],
      ['GET', /\/traces\/facets$/, () => ok({ services: ['checkout'], from: 'a', to: 'b' })], ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/metrics`);
    await waitFor(() => expect(screen.getAllByTestId('chart-marker').length).toBeGreaterThan(0));
    expect(screen.getAllByTestId('chart-markers')[0]).toHaveTextContent(/^Deployments: checkout v1\.4\.2 \(.+\)$/);
    const call = calls.find((c) => c.path.endsWith('/deployments'))!;
    expect(call.search).toContain('impact=false');
    expect(call.search).toContain('from=2026-11-09T10%3A00%3A00Z');
  });

  it('leave charts alone when there are none or they cannot be loaded', async () => {
    mockApi([metrics, ['GET', /\/deployments$/, () => ok({ code: 13, message: 'internal error' }, 500)], ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/metrics`);
    expect(await screen.findByText(/Requests/, { selector: 'figcaption' })).toBeInTheDocument();
    expect(screen.queryByTestId('chart-marker')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
