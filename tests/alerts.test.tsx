import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { mockApi, ok, project, projectRoutes, PROJECT, renderApp, type Route } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const MIN = 60_000;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
const RULE_ID = '11111111-1111-4111-8111-111111111111';
const CH_ID = '22222222-2222-4222-8222-222222222222';

function rule(over: Record<string, unknown> = {}) {
  return {
    id: RULE_ID, name: 'Checkout errors', kind: 'error_rate', service: 'checkout', endpoint: null, threshold: 5,
    windowMinutes: 5, fireAfterMinutes: 2, resolveAfterMinutes: 5, minRequests: 20, enabled: true, mutedUntil: null,
    channelIds: [CH_ID], state: 'ok', noData: false, cantCheck: false, lastValue: 1.2, lastRequests: 300, lastChecked: iso(-MIN),
    ...over,
  };
}

function alert(over: Record<string, unknown> = {}) {
  return {
    id: 'a1', ruleId: RULE_ID, ruleName: 'Checkout errors', kind: 'error_rate', service: 'checkout', endpoint: null,
    threshold: 5, unit: '%', startedAt: iso(-4 * MIN), resolvedAt: null, firstValue: 12, peakValue: 31.5, lastValue: 12.5,
    muted: false, events: [{ at: iso(-4 * MIN), kind: 'firing', value: 12, requests: 200, service: null, fingerprint: null }],
    ...over,
  };
}

const channel = (over: Record<string, unknown> = {}) => ({
  id: CH_ID, name: 'Team Slack', kind: 'slack', hint: 'hooks.slack.com …x9Zq', createdAt: iso(-60 * MIN),
  lastSuccessAt: iso(-10 * MIN), lastFailureAt: null, failingSince: null, failing: false, ...over,
});

function routes(role: 'owner' | 'admin' | 'viewer', o: { alerts?: unknown; rules?: unknown[]; channels?: unknown[]; firing?: number; extra?: Route[] } = {}): Route[] {
  return [
    ...(o.extra ?? []),
    ['GET', '/api/v1/projects', () => ok({ projects: [{ ...project(role), firingAlerts: o.firing ?? 0 }] })],
    ['GET', /\/alerts$/, () => ok(o.alerts ?? { firing: [], recent: [] })],
    ['GET', /\/alert-rules$/, () => ok({ rules: o.rules ?? [] })],
    ['GET', /\/alert-channels$/, () => ok({ channels: o.channels ?? [] })],
    ...projectRoutes(role),
  ];
}

const section = (name: string) => screen.getByRole('heading', { name }).closest('section') as HTMLElement;

describe('alerts page', () => {
  it('shows what is firing in words, with links to the evidence', async () => {
    mockApi(routes('viewer', { firing: 2, alerts: { firing: [alert(), alert({ id: 'a2', ruleName: 'New errors', kind: 'new_error_group', service: null, threshold: null, unit: 'error groups', lastValue: 1, peakValue: 1,
      events: [{ at: iso(-MIN), kind: 'firing', value: 1, requests: 1, service: null, fingerprint: null }, { at: iso(-MIN), kind: 'error_group', value: null, requests: null, service: 'cart', fingerprint: '1.abc' }] })], recent: [] } }));
    renderApp(`/p/${PROJECT}/alerts`);
    const firing = await waitFor(() => section('Firing now'));
    const cards = await within(firing).findAllByTestId('alert-card');
    expect(cards).toHaveLength(2);
    expect(within(cards[0]!).getByText('Error rate 12.5 % (alert above 5 %)')).toBeInTheDocument();
    expect(within(cards[0]!).getByText('At its worst: Error rate 31.5 % (alert above 5 %)')).toBeInTheDocument();
    expect(within(cards[0]!).getByText('Started 4 min ago')).toBeInTheDocument();
    expect(within(cards[0]!).getByRole('link', { name: 'Failing traces' })).toHaveAttribute('href', `/p/${PROJECT}/traces?status=error&service=checkout`);
    expect(within(cards[0]!).getByRole('link', { name: 'Metrics' })).toHaveAttribute('href', `/p/${PROJECT}/metrics?service=checkout`);
    expect(within(cards[1]!).getByText('1 new kind of error')).toBeInTheDocument();
    expect(within(cards[1]!).getByRole('link', { name: 'Open error (cart)' })).toHaveAttribute('href', `/p/${PROJECT}/errors/detail?fingerprint=1.abc`);
    // the menu counts firing alerts, also for screen readers
    expect(screen.getByRole('link', { name: 'Alerts, 2 firing' })).toHaveAttribute('href', `/p/${PROJECT}/alerts`);
    expect(screen.getByTestId('firing-count')).toHaveTextContent('2');
  });

  it('says plainly when nothing is firing and shows recent alerts', async () => {
    mockApi(routes('viewer', { alerts: { firing: [], recent: [alert({ resolvedAt: iso(-MIN), muted: true })] } }));
    renderApp(`/p/${PROJECT}/alerts`);
    expect(await screen.findByTestId('none-firing')).toHaveTextContent('Nothing is firing.');
    const recent = section('Resolved in the last 7 days');
    expect(within(recent).getByText('Resolved')).toBeInTheDocument();
    expect(within(recent).getByText('Muted')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Alerts' })).toBeInTheDocument();
    expect(screen.queryByTestId('firing-count')).not.toBeInTheDocument();
  });

  it.each([
    [{ state: 'firing' }, 'Firing'],
    [{ state: 'pending' }, 'Waiting to fire'],
    [{ noData: true }, 'No data'],
    [{ cantCheck: true }, 'Can’t check'],
    [{ enabled: false }, 'Turned off'],
    [{}, 'OK'],
  ])('describes a rule in words (%o)', async (over, text) => {
    mockApi(routes('viewer', { rules: [rule(over)] }));
    renderApp(`/p/${PROJECT}/alerts`);
    const r = await screen.findByTestId('rule');
    expect(within(r).getByTestId('rule-state')).toHaveTextContent(text);
    expect(within(r).getByText('Error rate above 5 % for checkout over 5 minutes')).toBeInTheDocument();
  });

  it('lets viewers look but not change anything', async () => {
    mockApi(routes('viewer', { rules: [rule()], channels: [channel()] }));
    renderApp(`/p/${PROJECT}/alerts`);
    expect(await screen.findByText('Only admins and owners can change rules and channels.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New rule' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit rule' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send test' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Address')).not.toBeInTheDocument();
  });

  it('creates a rule from plain choices and sends exactly what was chosen', async () => {
    const { calls } = mockApi(routes('admin', { channels: [channel()], extra: [['POST', /\/alert-rules$/, () => ok(rule(), 201)]] }));
    renderApp(`/p/${PROJECT}/alerts`);
    await userEvent.click(await screen.findByRole('button', { name: 'New rule' }));
    const form = screen.getByRole('form', { name: 'New rule' });
    await userEvent.type(within(form).getByLabelText('Name'), 'Slow checkout');
    await userEvent.selectOptions(within(form).getByLabelText('Fire when'), 'p95 latency above');
    expect(within(form).getByText('95 % of requests were faster than this.')).toBeInTheDocument();
    const threshold = within(form).getByLabelText('Threshold (ms)');
    await userEvent.clear(threshold);
    await userEvent.type(threshold, '800');
    await userEvent.type(within(form).getByLabelText('Service'), 'checkout');
    await userEvent.type(within(form).getByLabelText('Endpoint'), 'POST /pay');
    await userEvent.selectOptions(within(form).getByLabelText('Over the last'), '15');
    await userEvent.click(within(form).getByRole('button', { name: 'Save rule' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: 'Slow checkout', kind: 'p95', enabled: true, channelIds: [CH_ID], resolveAfterMinutes: 5, service: 'checkout',
      threshold: 800, windowMinutes: 15, fireAfterMinutes: 2, endpoint: 'POST /pay', minRequests: 20,
    }));
  });

  it('hides numbers that do not apply to error rules, and shows a refusal in words', async () => {
    const { calls } = mockApi(routes('admin', { extra: [['POST', /\/alert-rules$/, () => ok({ code: 3, message: 'name: required, at most 120 characters' }, 400)]] }));
    renderApp(`/p/${PROJECT}/alerts`);
    await userEvent.click(await screen.findByRole('button', { name: 'New rule' }));
    const form = screen.getByRole('form', { name: 'New rule' });
    await userEvent.selectOptions(within(form).getByLabelText('Fire when'), 'New kind of error');
    expect(within(form).queryByLabelText(/Threshold/)).not.toBeInTheDocument();
    expect(within(form).queryByLabelText('Over the last')).not.toBeInTheDocument();
    expect(within(form).getByText('No channels yet: alerts show here only. Add a channel below.')).toBeInTheDocument();
    await userEvent.type(within(form).getByLabelText('Name'), 'x');
    await userEvent.click(within(form).getByRole('button', { name: 'Save rule' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent(/at most 120 characters/i);
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'x', kind: 'new_error_group', enabled: true, channelIds: [], resolveAfterMinutes: 5, service: null });
  });

  it('mutes, unmutes and deletes a rule after asking', async () => {
    const { calls } = mockApi(routes('owner', { rules: [rule(), rule({ id: 'r2', name: 'Muted one', mutedUntil: 'forever' })], extra: [
      ['POST', /\/mute$/, () => ok(rule({ mutedUntil: iso(60 * MIN) }))],
      ['DELETE', /\/mute$/, () => ok(rule())],
      ['DELETE', /\/alert-rules\/[^/]+$/, () => new Response(null, { status: 204 })],
    ] }));
    renderApp(`/p/${PROJECT}/alerts`);
    const [first, second] = await screen.findAllByTestId('rule');
    await userEvent.click(within(first!).getByRole('button', { name: 'Mute 1 day' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.path.endsWith('/mute'))?.body).toEqual({ minutes: 1440 }));
    expect(within(second!).getByText('Muted until unmuted')).toBeInTheDocument();
    await userEvent.click(within(second!).getByRole('button', { name: 'Unmute' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path.endsWith('/r2/mute'))).toBe(true));
    await userEvent.click(within(first!).getByRole('button', { name: 'Delete rule' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Delete “Checkout errors”?')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete rule' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path.endsWith(`/alert-rules/${RULE_ID}`))).toBe(true));
  });

  it('adds a webhook, shows its signing secret once, and sends a test', async () => {
    const { calls } = mockApi(routes('admin', { channels: [channel()], extra: [
      ['POST', /\/alert-channels$/, () => ok({ ...channel({ id: 'c2', name: 'Pager', kind: 'webhook', hint: 'hooks.example.com …abcd' }), signingSecret: 'whsec_abcdefghijklmnopqrstuvwxyz0123456789' }, 201)],
      ['POST', /\/test$/, () => ok({ queued: true }, 202)],
    ] }));
    renderApp(`/p/${PROJECT}/alerts`);
    const form = await screen.findByRole('form', { name: 'Add channel' });
    await userEvent.type(within(form).getByLabelText('Name'), 'Pager');
    await userEvent.selectOptions(within(form).getByLabelText('Type'), 'Webhook');
    expect(within(form).getByText(/Each message is signed/)).toBeInTheDocument();
    await userEvent.type(within(form).getByLabelText('Address'), 'https://hooks.example.com/in/abcd');
    await userEvent.click(within(form).getByRole('button', { name: 'Add channel' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.path.endsWith('/alert-channels'))?.body).toEqual({ name: 'Pager', kind: 'webhook', url: 'https://hooks.example.com/in/abcd' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('shown-once')).toHaveTextContent('whsec_abcdefghijklmnopqrstuvwxyz0123456789');
    await userEvent.click(within(dialog).getByRole('button', { name: /saved|done/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByText(/whsec_/)).not.toBeInTheDocument();

    const ch = screen.getAllByTestId('channel')[0]!;
    await userEvent.click(within(ch).getByRole('button', { name: 'Send test' }));
    expect(await screen.findByText('Test message on its way.')).toBeInTheDocument();
  });

  it.each([
    [{ failing: true, failingSince: iso(-26 * 60 * MIN), lastFailureAt: iso(-MIN), lastSuccessAt: null }, /^Failing since .+\. Check the address or send a test\.$/],
    [{ lastFailureAt: iso(-2 * MIN), lastSuccessAt: iso(-60 * MIN) }, 'Last delivery failed 2 min ago; it is tried again'],
    [{}, 'Last delivered 10 min ago'],
    [{ lastSuccessAt: null }, 'Nothing sent yet'],
  ])('says how a channel is doing (%o)', async (over, text) => {
    mockApi(routes('viewer', { channels: [channel(over)] }));
    renderApp(`/p/${PROJECT}/alerts`);
    const ch = await screen.findByTestId('channel');
    expect(within(ch).getByText(text)).toBeInTheDocument();
  });

  it('shows hostile names as plain text', async () => {
    mockApi(routes('viewer', { rules: [rule({ name: '<img src=x onerror=alert(1)>', service: '<script>x</script>' })],
      alerts: { firing: [alert({ ruleName: '<b>bold</b>', service: '<svg onload=alert(1)>' })], recent: [] } }));
    renderApp(`/p/${PROJECT}/alerts`);
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(screen.getByText('<b>bold</b>')).toBeInTheDocument();
    expect(document.querySelector('main img, main script, main svg[onload], main b')).toBeNull();
  });
});
