import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { mockApi, ok, projectRoutes, PROJECT, renderApp } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const MIN = 60_000;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();

function service(over: Record<string, unknown> = {}) {
  return {
    service: 'checkout', score: 58, label: 'unhealthy', requests: 100, errorRate: 3, p95Ms: 330, usualP95Ms: 110,
    firingAlerts: 1, newGroups: 1, returnedGroups: 0, partial: false,
    points: { errorRate: 12, latency: 15, alerts: 10, errorGroups: 5 },
    history: [{ at: iso(-15 * MIN), score: 96 }, { at: iso(-10 * MIN), score: null }, { at: iso(-5 * MIN), score: 80 }, { at: iso(-MIN), score: 58 }],
    ...over,
  };
}

const body = (services: unknown[], over: Record<string, unknown> = {}) => ({ at: iso(-MIN), fresh: true, windowMinutes: 15, minRequests: 20, hours: 24, services, ...over });

describe('health page', () => {
  it('shows each score with every reason behind it, a small history and links to the evidence', async () => {
    mockApi([['GET', /\/health$/, () => ok(body([service(), service({
      service: 'cart', score: null, label: 'not_enough_traffic', requests: 5, errorRate: 0, p95Ms: 10, usualP95Ms: null, firingAlerts: 0, newGroups: 0,
      points: { errorRate: 0, latency: 0, alerts: 0, errorGroups: 0 }, history: [],
    }), service({ service: 'search', score: 100, label: 'healthy', errorRate: 0, p95Ms: 120, usualP95Ms: 110, firingAlerts: 0, newGroups: 0, returnedGroups: 0,
      points: { errorRate: 0, latency: 0, alerts: 0, errorGroups: 0 } })]))], ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/health`);
    const cards = await screen.findAllByTestId('health-card');
    expect(cards).toHaveLength(3);
    const c = cards[0]!;
    expect(within(c).getByRole('heading', { name: 'checkout' })).toBeInTheDocument();
    expect(within(c).getByTestId('health-score')).toHaveTextContent('58');
    expect(within(c).getByTestId('health-label')).toHaveTextContent('Unhealthy');
    const reasons = within(c).getByTestId('health-reasons');
    expect(reasons).toHaveTextContent('Error rate 3 %−12');
    expect(reasons).toHaveTextContent('p95 330 ms, 3 times its usual 110 ms−15');
    expect(reasons).toHaveTextContent('1 alert firing on this service−10');
    expect(reasons).toHaveTextContent('1 new kind of error in the last hour−5');
    expect(within(c).getByTestId('health-trend')).toHaveAccessibleName('Score over the last 24 hours: from 96 to 58, lowest 58.');
    expect(within(c).getByRole('link', { name: 'Failing traces' })).toHaveAttribute('href', `/p/${PROJECT}/traces?service=checkout&status=error`);
    expect(within(c).getByRole('link', { name: 'Unusual activity' })).toHaveAttribute('href', `/p/${PROJECT}/unusual?service=checkout`);
    expect(within(c).getByRole('link', { name: 'Alerts' })).toHaveAttribute('href', `/p/${PROJECT}/alerts`);
    expect(within(c).getByRole('link', { name: 'Errors' })).toHaveAttribute('href', `/p/${PROJECT}/errors?service=checkout`);

    const cart = cards[1]!;
    expect(within(cart).queryByTestId('health-score')).not.toBeInTheDocument();
    expect(within(cart).getByTestId('health-label')).toHaveTextContent('Not enough traffic');
    expect(within(cart).getByTestId('health-not-enough')).toHaveTextContent('5 requests in the last 15 minutes; a score needs at least 20.');
    expect(within(cart).getByTestId('health-reasons')).toHaveTextContent('Error rate not judged (too few requests)no points off');
    expect(within(cart).getByText('No earlier scores yet.')).toBeInTheDocument();
    expect(within(cart).queryByRole('link', { name: 'Alerts' })).not.toBeInTheDocument();

    const search = cards[2]!;
    expect(within(search).getByTestId('health-label')).toHaveTextContent('Healthy');
    expect(within(search).getByTestId('health-reasons')).toHaveTextContent('p95 120 ms, within 1.5 times its usual 110 msno points off');
    expect(within(search).getByTestId('health-reasons')).toHaveTextContent('No new or returned errors in the last hour');
    expect(screen.getByRole('heading', { name: 'How the score works' })).toBeInTheDocument();
    expect(screen.getByText(/4 points for each percentage point of failed requests, at most 50/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Health' })).toHaveAttribute('href', `/p/${PROJECT}/health`);
  });

  it('says when there are no scores, and when they are old', async () => {
    mockApi([['GET', /\/health$/, () => ok(body([], { at: null, fresh: false }))], ...projectRoutes()]);
    const { unmount } = renderApp(`/p/${PROJECT}/health`);
    expect(await screen.findByTestId('no-health')).toHaveTextContent('No scores yet.');
    unmount();
    vi.unstubAllGlobals();
    mockApi([['GET', /\/health$/, () => ok(body([service({ usualP95Ms: null, points: { errorRate: 12, latency: 0, alerts: 10, errorGroups: 5 }, returnedGroups: 2 })], { fresh: false, at: iso(-60 * MIN) }))], ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/health`);
    expect(await screen.findByTestId('health-stale')).toHaveTextContent(/^Not checked in the last 15 minutes; these scores are from /);
    const reasons = screen.getByTestId('health-reasons');
    expect(reasons).toHaveTextContent('p95 330 ms; no usual yet (needs 6 hours of history)no points off');
    expect(reasons).toHaveTextContent('1 new kind of error and 2 resolved errors came back in the last hour');
  });

  it('asks for a longer history', async () => {
    const { calls } = mockApi([['GET', /\/health$/, () => ok(body([service()]))], ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/health`);
    await screen.findAllByTestId('health-card');
    await userEvent.selectOptions(screen.getByLabelText('History'), 'Last 7 days');
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/health') && c.search.includes('hours=168'))).toBe(true));
  });

  it('shows hostile names as plain text', async () => {
    mockApi([['GET', /\/health$/, () => ok(body([service({ service: '<img src=x onerror=alert(1)>' })]))], ...projectRoutes()]);
    renderApp(`/p/${PROJECT}/health`);
    const card = await screen.findByTestId('health-card');
    expect(card).toHaveTextContent('<img src=x onerror=alert(1)>');
    expect(card.querySelector('img')).toBeNull();
  });
});
