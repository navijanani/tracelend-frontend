import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { mockApi, ok, project, projectRoutes, PROJECT, renderApp, type Route } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const MIN = 60_000;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
const ID = '0f0f0f0f-0000-4000-8000-000000000001';

function incident(over: Record<string, unknown> = {}) {
  return {
    id: ID, number: 3, service: 'checkout', title: 'checkout: Pay errors', status: 'open', openedAt: iso(-10 * MIN),
    acknowledgedAt: null, acknowledgedBy: null, resolvedAt: null, resolvedBy: null, quietSince: null, reopened: 0,
    deployment: { id: 'd1', version: 'v1.4.2', at: iso(-14 * MIN), minutesBefore: 4 }, alerts: 2, firing: 1, anomalies: 1,
    ...over,
  };
}

function detail(over: Record<string, unknown> = {}) {
  return {
    ...incident(),
    events: [
      { id: 'e1', at: iso(-14 * MIN), kind: 'deployment', actor: null, alertId: null, data: { service: 'checkout', version: 'v1.4.2', environment: 'production', commit: '9f2c1ab', minutesBefore: 4 }, note: null },
      { id: 'e2', at: iso(-10 * MIN), kind: 'opened', actor: null, alertId: null, data: {}, note: null },
      { id: 'e3', at: iso(-10 * MIN), kind: 'alert_firing', actor: null, alertId: 'a1', data: { ruleName: 'Pay errors', ruleKind: 'error_rate', value: 31.5, threshold: 5, unit: '%', windowMinutes: 5 }, note: null },
      { id: 'e4', at: iso(-8 * MIN), kind: 'anomaly', actor: null, alertId: null, data: { service: 'checkout', endpoint: 'POST /pay', metric: 'p95', value: 1900, usual: 240, usualLow: 180, usualHigh: 310 }, note: null },
      { id: 'e4b', at: iso(-7 * MIN), kind: 'alert_firing', actor: null, alertId: 'a3', data: { ruleName: 'New errors', ruleKind: 'new_error_group', value: 1, unit: 'error groups', errorGroups: 1 }, note: null },
      { id: 'e5', at: iso(-6 * MIN), kind: 'alert_resolved', actor: null, alertId: 'a2', data: { ruleName: 'Pay slow' }, note: null },
      { id: 'e6', at: iso(-5 * MIN), kind: 'acknowledged', actor: 'ana@shop.test', alertId: null, data: {}, note: null },
      { id: 'e7', at: iso(-4 * MIN), kind: 'note', actor: 'ana@shop.test', alertId: null, data: {}, note: 'Rolled back <img src=x onerror=alert(1)>\nwatching' },
    ],
    alertList: [
      { id: 'a1', ruleName: 'Pay errors', kind: 'error_rate', service: 'checkout', endpoint: null, startedAt: iso(-10 * MIN), resolvedAt: null, peakValue: 31.5 },
      { id: 'a2', ruleName: 'Pay slow', kind: 'p95', service: 'checkout', endpoint: null, startedAt: iso(-10 * MIN), resolvedAt: iso(-6 * MIN), peakValue: 900 },
    ],
    ...over,
  };
}

const listBody = (incidents: unknown[], over: Record<string, unknown> = {}) => ({ incidents, offset: 0, hasMore: false, fromAnomalies: false, openCount: 1, ...over });

describe('incidents list', () => {
  it('shows unresolved incidents with the deployment before, and filters', async () => {
    const { calls } = mockApi([
      ['GET', /\/incidents$/, () => ok(listBody([incident(), incident({ id: 'x2', number: 2, status: 'resolved', title: 'cart: Cart slow', service: 'cart', deployment: null, firing: 0, anomalies: 0, alerts: 1, resolvedAt: iso(-60 * MIN) })]))],
      ...projectRoutes(),
    ]);
    renderApp(`/p/${PROJECT}/incidents`);
    const rows = await screen.findAllByTestId('incident');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText('Open')).toBeInTheDocument();
    expect(within(rows[0]!).getByRole('link', { name: 'checkout: Pay errors' })).toHaveAttribute('href', `/p/${PROJECT}/incidents/${ID}`);
    expect(within(rows[0]!).getByTestId('after-deployment')).toHaveTextContent('Started 4 minutes after deployment v1.4.2');
    expect(rows[0]).toHaveTextContent('2 alerts · 1 firing · 1 unusual period');
    expect(within(rows[1]!).getByText('Resolved')).toBeInTheDocument();
    expect(screen.getByTestId('open-count')).toHaveTextContent('1 open incident.');
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'Open');
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/incidents') && c.search.includes('status=open'))).toBe(true));
    expect(screen.getByRole('link', { name: 'Incidents' })).toHaveAttribute('href', `/p/${PROJECT}/incidents`);
  });

  it('lets admins choose whether unusual activity opens incidents; viewers only see it', async () => {
    const { calls } = mockApi([
      ['GET', '/api/v1/projects', () => ok({ projects: [project('admin')] })],
      ['GET', /\/incidents$/, () => ok(listBody([]))],
      ['PUT', /\/incident-settings$/, () => ok({ fromAnomalies: true })],
      ...projectRoutes('admin'),
    ]);
    renderApp(`/p/${PROJECT}/incidents`);
    expect(await screen.findByTestId('no-incidents')).toHaveTextContent('No incidents. One opens when an alert fires.');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Open incidents from unusual activity too' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ fromAnomalies: true }));
  });

  it('viewers cannot change the setting', async () => {
    mockApi([['GET', '/api/v1/projects', () => ok({ projects: [project('viewer')] })], ['GET', /\/incidents$/, () => ok(listBody([], { fromAnomalies: true, openCount: 0 }))], ...projectRoutes('viewer')]);
    renderApp(`/p/${PROJECT}/incidents`);
    const box = await screen.findByRole('checkbox', { name: 'Open incidents from unusual activity too' });
    expect(box).toBeChecked();
    expect(box).toBeDisabled();
    expect(screen.getByText(/Only admins and owners/)).toBeInTheDocument();
  });
});

describe('one incident', () => {
  const routes = (role: 'viewer' | 'admin', d: unknown, extra: Route[] = []): Route[] => [
    ['GET', '/api/v1/projects', () => ok({ projects: [project(role)] })],
    ...extra,
    ['GET', /\/incidents\/[^/]+$/, () => ok(d)],
    ['GET', /\/incidents$/, () => ok(listBody([]))],
    ...projectRoutes(role),
  ];

  it('tells the timeline in order and in words, with notes as plain text', async () => {
    mockApi(routes('viewer', detail()));
    renderApp(`/p/${PROJECT}/incidents/${ID}`);
    expect(await screen.findByRole('heading', { name: 'checkout: Pay errors', level: 1 })).toBeInTheDocument();
    expect(screen.getByTestId('incident-status')).toHaveTextContent('Open');
    expect(screen.getByTestId('after-deployment')).toHaveTextContent('Started 4 minutes after deployment v1.4.2');
    expect(screen.getByTestId('status-line')).toHaveTextContent('1 alert is still firing.');
    const events = screen.getAllByTestId('timeline-event').map((e) => e.textContent ?? '');
    expect(events[0]).toContain('Deployment: checkout v1.4.2 to production, commit 9f2c1ab');
    expect(events[1]).toContain('Incident opened');
    expect(events[2]).toContain('Alert “Pay errors” fired');
    expect(events[3]).toContain('Unusual for checkout POST /pay: p95 is 1.9 s; usually 240 ms');
    expect(events[4]).toContain('Alert “New errors” fired: 1 new kind of error');
    expect(events[5]).toContain('Alert “Pay slow” resolved');
    expect(events[6]).toContain('Acknowledged by ana@shop.test');
    expect(events[7]).toContain('Note from ana@shop.test');
    const note = screen.getByTestId('note');
    expect(note.textContent).toBe('Rolled back <img src=x onerror=alert(1)>\nwatching');
    expect(note.querySelector('img')).toBeNull();
    expect(screen.getAllByTestId('incident-alert')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Acknowledge' })).not.toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Add a note' })).not.toBeInTheDocument();
    expect(screen.getByText(/Only admins and owners/)).toBeInTheDocument();
  });

  it('says when it resolved by itself or by whom', async () => {
    mockApi(routes('viewer', detail({ status: 'resolved', firing: 0, resolvedAt: iso(-2 * MIN), resolvedBy: null, events: [
      { id: 'r', at: iso(-2 * MIN), kind: 'resolved', actor: null, alertId: null, data: { automatic: true }, note: null },
    ] })));
    renderApp(`/p/${PROJECT}/incidents/${ID}`);
    expect(await screen.findByTestId('status-line')).toHaveTextContent('Resolved by itself 2 min ago, after 30 quiet minutes');
    expect(screen.getByTestId('timeline-event')).toHaveTextContent('Resolved by itself after 30 quiet minutes');
  });

  it('lets admins acknowledge, resolve after confirming, and add notes', async () => {
    const acked = detail({ status: 'acknowledged', acknowledgedAt: iso(0), acknowledgedBy: 'me@shop.test' });
    const { calls } = mockApi(routes('admin', detail(), [
      ['POST', /\/acknowledge$/, () => ok(acked)],
      ['POST', /\/resolve$/, () => ok(detail({ status: 'resolved', resolvedAt: iso(0), resolvedBy: 'me@shop.test', firing: 0 }))],
      ['POST', /\/notes$/, () => ok(acked, 201)],
    ]));
    renderApp(`/p/${PROJECT}/incidents/${ID}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Acknowledge' }));
    await waitFor(() => expect(screen.getByTestId('incident-status')).toHaveTextContent('Acknowledged'));
    expect(screen.queryByRole('button', { name: 'Acknowledge' })).not.toBeInTheDocument();

    const form = screen.getByRole('form', { name: 'Add a note' });
    const save = within(form).getByRole('button', { name: 'Add note' });
    expect(save).toBeDisabled();
    await userEvent.type(within(form).getByLabelText('Add a note'), 'Rolled back');
    expect(within(form).getByText(/11 \/ 2,000/)).toBeInTheDocument();
    await userEvent.click(save);
    await waitFor(() => expect(calls.find((c) => c.path.endsWith('/notes'))?.body).toEqual({ text: 'Rolled back' }));

    await userEvent.click(screen.getByRole('button', { name: 'Resolve' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('It will reopen by itself if one of its alerts fires again within 2 hours.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Resolve' }));
    await waitFor(() => expect(screen.getByTestId('incident-status')).toHaveTextContent('Resolved'));
    expect(screen.queryByRole('button', { name: 'Resolve' })).not.toBeInTheDocument();
  });

  it('will not send a note over 2,000 characters', async () => {
    mockApi(routes('admin', detail()));
    renderApp(`/p/${PROJECT}/incidents/${ID}`);
    const form = await screen.findByRole('form', { name: 'Add a note' });
    const box = within(form).getByLabelText('Add a note');
    await userEvent.click(box);
    await userEvent.paste('x'.repeat(2001));
    expect(within(form).getByText('2,001 / 2,000 characters: too long.')).toBeInTheDocument();
    expect(within(form).getByRole('button', { name: 'Add note' })).toBeDisabled();
  });
});

describe('alerts link to their incident', () => {
  it('shows "Part of incident #3" on an alert', async () => {
    mockApi([
      ['GET', /\/alerts$/, () => ok({ firing: [{
        id: 'a1', ruleId: 'r1', ruleName: 'Pay errors', kind: 'error_rate', service: 'checkout', endpoint: null, threshold: 5, unit: '%',
        startedAt: iso(-4 * MIN), resolvedAt: null, firstValue: 12, peakValue: 31.5, lastValue: 12.5, muted: false,
        incidentId: ID, incidentNumber: 3, events: [],
      }], recent: [] })],
      ['GET', /\/alert-rules$/, () => ok({ rules: [] })],
      ['GET', /\/alert-channels$/, () => ok({ channels: [] })],
      ...projectRoutes(),
    ]);
    renderApp(`/p/${PROJECT}/alerts`);
    expect(await screen.findByRole('link', { name: 'Part of incident #3' })).toHaveAttribute('href', `/p/${PROJECT}/incidents/${ID}`);
  });
});
