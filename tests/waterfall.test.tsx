import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { mockApi, ok, projectRoutes, PROJECT, renderApp, span, trace, TRACE, type Route } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const detail = (spans: unknown[], over: Record<string, unknown> = {}) => ({
  ...trace(),
  missingParentIds: [],
  cycleCount: 0,
  groupCount: 1,
  truncated: false,
  spans,
  ...over,
});
const route = (body: unknown, status = 200): Route => ['GET', /\/traces\/[0-9a-f]{32}$/, () => ok(body, status)];
const open = (extra = '') => renderApp(`/p/${PROJECT}/traces/${TRACE}${extra}`);

const basic = [
  span({ spanId: 'root0000000000aa', name: 'POST /checkout' }),
  span({ spanId: 'child000000000bb', parentSpanId: 'root0000000000aa', parentStatus: 'linked', depth: 1, serviceName: 'order-service', name: 'POST /orders', startOffsetNs: 5_000_000, durationNs: 200_000_000 }),
  span({ spanId: 'leaf0000000000cc', parentSpanId: 'child000000000bb', parentStatus: 'linked', depth: 2, serviceName: 'payment-service', name: 'POST /charge', startOffsetNs: 50_000_000, durationNs: 120_000_000, statusCode: 'STATUS_CODE_ERROR', statusMessage: 'card declined by the bank' }),
];

describe('trace waterfall', () => {
  it('shows the trace header and one row per span, with failures in words', async () => {
    mockApi([...projectRoutes(), route(detail(basic, { hasError: true, errorCount: 1 }))]);
    open();
    expect(await screen.findByRole('heading', { name: 'POST /checkout' })).toBeInTheDocument();
    const tree = screen.getByRole('tree');
    expect(within(tree).getAllByRole('treeitem')).toHaveLength(3);
    expect(within(tree).getByText('Failed')).toBeInTheDocument(); // not color alone
    expect(screen.getByText('1 error')).toBeInTheDocument();
    expect(screen.getByText(TRACE)).toBeInTheDocument();
  });

  it('collapses a subtree and brings it back', async () => {
    mockApi([...projectRoutes(), route(detail(basic))]);
    open();
    const tree = await screen.findByRole('tree');
    await userEvent.click(within(tree).getAllByRole('button', { name: 'Hide children' })[0]!);
    expect(within(tree).getAllByRole('treeitem')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(within(tree).getAllByRole('treeitem')).toHaveLength(3);
    await userEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(within(tree).getAllByRole('treeitem')).toHaveLength(1);
  });

  it('opens span details from a click and puts the span in the address', async () => {
    mockApi([...projectRoutes(), route(detail(basic))]);
    const view = open();
    const tree = await screen.findByRole('tree');
    await userEvent.click(within(tree).getByText('POST /charge'));
    const panel = await screen.findByRole('complementary', { name: 'Span details' });
    expect(within(panel).getByText('card declined by the bank')).toBeInTheDocument();
    expect(within(panel).getByText('Failed')).toBeInTheDocument();
    expect(view.where()).toContain('span=leaf0000000000cc');
    await userEvent.click(within(panel).getByRole('button', { name: 'Close details' }));
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    expect(view.where()).not.toContain('span=');
  });

  it('opens straight to a span from a shared link', async () => {
    mockApi([...projectRoutes(), route(detail(basic))]);
    open('?span=child000000000bb');
    const panel = await screen.findByRole('complementary', { name: 'Span details' });
    expect(within(panel).getByRole('heading', { name: 'POST /orders' })).toBeInTheDocument();
  });

  it('works from the keyboard', async () => {
    mockApi([...projectRoutes(), route(detail(basic))]);
    open();
    const tree = await screen.findByRole('tree');
    tree.focus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(tree).toHaveAttribute('aria-activedescendant', expect.stringContaining('child000000000bb'));
    await userEvent.keyboard('{ArrowLeft}'); // collapse the span that has a child
    expect(within(tree).getAllByRole('treeitem')).toHaveLength(2);
    await userEvent.keyboard('{ArrowRight}{Enter}');
    expect(await screen.findByRole('complementary', { name: 'Span details' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('complementary')).not.toBeInTheDocument());
  });

  it('searches by span or service and keeps the context above matches', async () => {
    mockApi([...projectRoutes(), route(detail(basic))]);
    open();
    const tree = await screen.findByRole('tree');
    await userEvent.type(screen.getByLabelText('Find a span or service'), 'payment');
    const items = within(tree).getAllByRole('treeitem');
    expect(items).toHaveLength(3); // the matching span plus the two above it
    await userEvent.clear(screen.getByLabelText('Find a span or service'));
    await userEvent.type(screen.getByLabelText('Find a span or service'), 'nothing like this');
    expect(await screen.findByText('No spans match. Clear the search or the errors-only filter.')).toBeInTheDocument();
  });

  it('shows only failures with "Errors only"', async () => {
    mockApi([...projectRoutes(), route(detail(basic))]);
    open();
    const tree = await screen.findByRole('tree');
    await userEvent.click(screen.getByLabelText('Errors only'));
    expect(within(tree).getAllByRole('treeitem')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Collapse all' })).not.toBeInTheDocument();
  });

  it('explains a missing parent instead of hiding it', async () => {
    const orphan = [
      span({ spanId: 'orphan0000000001', parentSpanId: 'gone000000000001', parentStatus: 'missing', name: 'POST /orders/cancel', serviceName: 'order-service' }),
    ];
    mockApi([...projectRoutes(), route(detail(orphan, { completeness: 'partial', rootPresent: false, missingParentIds: ['gone000000000001'] }))]);
    open();
    expect(await screen.findByText(/This trace is incomplete/)).toBeInTheDocument();
    expect(screen.getByText("1 parent span hasn't arrived yet:")).toBeInTheDocument();
    expect(screen.getByText('gone000000000001')).toBeInTheDocument();
    expect(within(screen.getByRole('tree')).getByText("Parent span didn't arrive")).toBeInTheDocument();
  });

  it('separates several roots and warns about loops', async () => {
    const spans = [
      span({ spanId: 'r1', name: 'first root' }),
      span({ spanId: 'r2', groupIndex: 1, parentSpanId: 'gone', parentStatus: 'missing', name: 'second root' }),
      span({ spanId: 'r3', groupIndex: 2, parentStatus: 'cycle', parentSpanId: 'r4', name: 'looping span' }),
    ];
    mockApi([...projectRoutes(), route(detail(spans, { groupCount: 3, cycleCount: 1, rootCount: 1 }))]);
    open();
    const tree = await screen.findByRole('tree');
    expect(within(tree).getByText('Starts at root 2 of 3')).toBeInTheDocument();
    expect(within(tree).getByText('Starts at root 3 of 3')).toBeInTheDocument();
    expect(screen.getByText(/point at each other/)).toBeInTheDocument();
    expect(within(tree).getByText('Part of a loop')).toBeInTheDocument();
  });

  it('tells the person when a huge trace was cut off', async () => {
    mockApi([...projectRoutes(), route(detail(basic, { truncated: true }))]);
    open();
    expect(await screen.findByText('This trace is very large. Showing the first 3 spans.')).toBeInTheDocument();
  });

  it('shows hostile text as inert text, never as markup', async () => {
    const hostile = '<img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script>';
    const spans = [
      span({
        spanId: 'evil000000000001',
        name: hostile,
        serviceName: '<b>bold-service</b>',
        statusCode: 'STATUS_CODE_ERROR',
        statusMessage: hostile,
        attributes: { 'http.url': hostile, note: { nested: [hostile] } },
        events: [{ name: hostile, timeUnixNano: '1788948900123456789', attributes: { 'exception.message': hostile } }],
      }),
    ];
    mockApi([...projectRoutes(), route(detail(spans, { rootName: hostile }))]);
    const view = open('?span=evil000000000001');
    await screen.findByRole('complementary', { name: 'Span details' });
    expect(view.container.querySelector('img')).toBeNull();
    expect(view.container.querySelector('script')).toBeNull();
    expect(view.container.querySelector('b')).toBeNull();
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
    expect(screen.getAllByText(hostile, { exact: false }).length).toBeGreaterThan(0);
  });

  it('folds very long values until asked', async () => {
    const long = 'x'.repeat(2000);
    mockApi([...projectRoutes(), route(detail([span({ spanId: 'long000000000001', attributes: { 'db.statement': long } })]))]);
    open('?span=long000000000001');
    const panel = await screen.findByRole('complementary', { name: 'Span details' });
    expect(panel.textContent).not.toContain(long);
    await userEvent.click(within(panel).getByRole('button', { name: 'Show more' }));
    expect(panel.textContent).toContain(long);
  });

  it('copies the trace id', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    mockApi([...projectRoutes(), route(detail(basic))]);
    open();
    await userEvent.click(await screen.findByRole('button', { name: new RegExp(`Copy trace ID: ${TRACE.slice(0, 20)}`) }));
    expect(writeText).toHaveBeenCalledWith(TRACE);
    expect(await screen.findByText('Copied')).toBeInTheDocument();
  });

  it('explains a missing trace and offers another try', async () => {
    mockApi([...projectRoutes(), route({ code: 5, message: 'trace not found' }, 404)]);
    open();
    expect(await screen.findByRole('heading', { name: "We can't find this trace" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('refuses a trace address that is not a trace id', async () => {
    const { calls } = mockApi([...projectRoutes()]);
    renderApp(`/p/${PROJECT}/traces/not-hex`);
    expect(await screen.findByRole('heading', { name: "We can’t find that page" })).toBeInTheDocument();
    expect(calls.some((c) => c.path.includes('/traces/'))).toBe(false);
  });

  it('keeps a 10,000-span trace smooth by drawing only what is on screen', async () => {
    const spans = [span({ spanId: 'root', name: 'big root', durationNs: 1_000_000 })];
    for (let i = 1; i < 10_000; i++) spans.push(span({ spanId: String(i).padStart(16, "0"), parentSpanId: 'root', parentStatus: 'linked', depth: 1, name: `step ${i}`, startOffsetNs: i * 50, durationNs: 40 }));
    mockApi([...projectRoutes(), route(detail(spans, { spanCount: 10_000, truncated: false }))]);
    open();
    const tree = await screen.findByRole('tree');
    const drawn = within(tree).getAllByRole('treeitem').length;
    expect(drawn).toBeGreaterThan(5);
    expect(drawn).toBeLessThan(80);
  });
});
