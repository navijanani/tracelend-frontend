import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { log, mockApi, ok, projectRoutes, PROJECT, renderApp, span, trace, TRACE, type Route } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const ROOT = 'root0000000000aa';
const CHILD = 'child000000000bb';
const spans = [
  span({ spanId: ROOT, name: 'POST /checkout' }),
  span({ spanId: CHILD, parentSpanId: ROOT, parentStatus: 'linked', depth: 1, serviceName: 'order-service', name: 'POST /orders', startOffsetNs: 5_000_000, durationNs: 200_000_000 }),
];
const detail = { ...trace(), missingParentIds: [], cycleCount: 0, groupCount: 1, truncated: false, spans };
const detailRoute: Route = ['GET', /\/traces\/[0-9a-f]{32}$/, () => ok(detail)];
// trace start is 10:15:00.123456789Z; the child span starts 5 ms later
const logsOf = (logs: unknown[], truncated = false): Route => ['GET', /\/traces\/[0-9a-f]{32}\/logs$/, () => ok({ traceId: TRACE, truncated, logs })];
const open = (extra = '') => renderApp(`/p/${PROJECT}/traces/${TRACE}${extra}`);

const sampleLogs = [
  log({ id: '1', time: '2026-11-09T10:15:00.133456789Z', spanId: CHILD, traceId: TRACE, body: 'reserving stock' }), // 10 ms after trace start = +5 ms into the child
  log({ id: '2', time: '2026-11-09T10:15:00.173456789Z', spanId: CHILD, traceId: TRACE, level: 'ERROR', severityNumber: 17, severity: 'ERROR', body: 'stock service refused' }),
  log({ id: '3', time: '2026-11-09T10:15:00.123956789Z', spanId: ROOT, traceId: TRACE, body: 'checkout started' }),
  log({ id: '4', time: '2026-11-09T10:15:00.300000000Z', spanId: 'ffffffffffffffff', traceId: TRACE, body: 'from a span we never got' }),
  log({ id: '5', time: '2026-11-09T10:15:00.310000000Z', spanId: null, traceId: TRACE, body: 'trace level note' }),
];

describe('logs inside the waterfall', () => {
  it('marks spans that have logs, and says so in words', async () => {
    mockApi([logsOf(sampleLogs), ...projectRoutes(), detailRoute]);
    open();
    const tree = await screen.findByRole('tree');
    await waitFor(() => expect(within(tree).getByText('1 error log')).toBeInTheDocument()); // child: error logs get a danger marker
    expect(within(tree).getByText('1 log')).toBeInTheDocument(); // root
  });

  it('shows no markers when nothing was logged', async () => {
    mockApi([logsOf([]), ...projectRoutes(), detailRoute]);
    open();
    const tree = await screen.findByRole('tree');
    await screen.findByRole('tab', { name: 'Logs (0)' });
    expect(within(tree).queryByText(/logs?$/)).not.toBeInTheDocument();
  });

  it('lists a span\'s own logs in its details, with the time since the span started', async () => {
    mockApi([logsOf(sampleLogs), ...projectRoutes(), detailRoute]);
    open(`?span=${CHILD}`);
    const panel = await screen.findByRole('complementary', { name: 'Span details' });
    const list = await within(panel).findByRole('list', { name: 'Logs' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]!).getByText('reserving stock')).toBeInTheDocument();
    expect(within(items[0]!).getByText('+5 ms')).toBeInTheDocument();
    expect(within(items[1]!).getByText('stock service refused')).toBeInTheDocument();
    expect(within(items[1]!).getByText('Error')).toBeInTheDocument();
    expect(within(list).queryByText('checkout started')).not.toBeInTheDocument(); // another span's log
    expect(within(list).queryByText('from a span we never got')).not.toBeInTheDocument();
  });

  it('says plainly when a span has no logs', async () => {
    mockApi([logsOf([log({ id: '9', spanId: ROOT, traceId: TRACE })]), ...projectRoutes(), detailRoute]);
    open(`?span=${CHILD}`);
    const panel = await screen.findByRole('complementary', { name: 'Span details' });
    expect(await within(panel).findByText('No logs were recorded for this span.')).toBeInTheDocument();
  });

  it('shows the log count in the header and on the tab', async () => {
    mockApi([logsOf(sampleLogs), ...projectRoutes(), detailRoute]);
    open();
    expect(await screen.findByRole('tab', { name: 'Logs (5)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Spans' })).toHaveAttribute('aria-selected', 'true');
    const stat = screen.getByText('Logs', { selector: 'dt' }).parentElement!;
    expect(within(stat).getByText('5')).toBeInTheDocument();
  });

  it('has a Logs tab with every log in order, including ones not matched to a span', async () => {
    mockApi([logsOf(sampleLogs), ...projectRoutes(), detailRoute]);
    const view = open();
    await userEvent.click(await screen.findByRole('tab', { name: 'Logs (5)' }));
    expect(view.where()).toContain('tab=logs');
    expect(screen.queryByRole('tree')).not.toBeInTheDocument();
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getAllByRole('listitem')).toHaveLength(5);
    expect(within(panel).getByText('from a span we never got')).toBeInTheDocument();
    expect(within(panel).getByText('Not matched to a span')).toBeInTheDocument();
    expect(within(panel).getByText('Logged without a span')).toBeInTheDocument();
    expect(within(panel).getByText(/may not have arrived yet/)).toBeInTheDocument();
  });

  it('jumps from a log to its span', async () => {
    mockApi([logsOf(sampleLogs), ...projectRoutes(), detailRoute]);
    const view = open('?tab=logs');
    await userEvent.click((await screen.findAllByRole('button', { name: /Show span: POST \/orders/ }))[0]!);
    await waitFor(() => expect(view.where()).toContain(`span=${CHILD}`));
    expect(view.where()).not.toContain('tab=logs');
    expect(await screen.findByRole('tree')).toBeInTheDocument();
    expect(await screen.findByRole('complementary', { name: 'Span details' })).toBeInTheDocument();
  });

  it('says so when the trace has no logs at all', async () => {
    mockApi([logsOf([]), ...projectRoutes(), detailRoute]);
    open('?tab=logs');
    expect(await screen.findByText('No logs arrived for this trace.')).toBeInTheDocument();
  });

  it('warns when a trace has more logs than are shown', async () => {
    mockApi([logsOf(sampleLogs, true), ...projectRoutes(), detailRoute]);
    open('?tab=logs');
    expect(await screen.findByText(/This trace has a lot of logs. Showing the first 5/)).toBeInTheDocument();
  });

  it('keeps the spans usable when logs fail to load, and lets the person retry', async () => {
    let fail = true;
    mockApi([
      ['GET', /\/traces\/[0-9a-f]{32}\/logs$/, () => (fail ? ok({ code: 13, message: 'internal error' }, 500) : ok({ traceId: TRACE, truncated: false, logs: sampleLogs }))],
      ...projectRoutes(),
      detailRoute,
    ]);
    open(`?span=${CHILD}`);
    expect(await screen.findByRole('tree')).toBeInTheDocument();
    const panel = await screen.findByRole('complementary', { name: 'Span details' });
    expect(await within(panel).findByText("We couldn't load the logs for this trace.")).toBeInTheDocument();
    fail = false;
    await userEvent.click(within(panel).getByRole('button', { name: 'Try again' }));
    expect(await within(panel).findByText('reserving stock')).toBeInTheDocument();
  });

  it('shows hostile log text as inert text', async () => {
    const evil = '<img src=x onerror="window.__pwned=1">';
    mockApi([logsOf([log({ id: 'e', spanId: CHILD, traceId: TRACE, body: evil })]), ...projectRoutes(), detailRoute]);
    const { container } = open(`?span=${CHILD}`);
    expect(await screen.findByText(evil)).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  it('lets a viewer read the logs too', async () => {
    mockApi([logsOf(sampleLogs), ...projectRoutes('viewer'), detailRoute]);
    open('?tab=logs');
    expect(await screen.findByText('stock service refused')).toBeInTheDocument();
  });
});
