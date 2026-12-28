import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach } from 'vitest';
import { log, mockApi, ok, projectRoutes, PROJECT, renderApp, TRACE, type Route } from './helpers';

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

const page = (logs: unknown[], nextCursor: string | null = null) => ({ logs, nextCursor, from: '2026-11-09T10:00:00Z', to: '2026-11-09T11:00:00Z' });
const logsRoute = (handler: (url: URL) => Response): Route => ['GET', /\/projects\/[^/]+\/logs$/, ({ url }) => handler(url)];
const facets = { from: '2026-11-09T10:00:00Z', to: '2026-11-09T11:00:00Z', sampled: false, services: [], endpoints: [], logServices: [{ name: 'order-service', count: 4 }, { name: 'pay-service', count: 2 }], logsSampled: false };
const withFacets = (): Route => ['GET', /\/facets$/, () => ok(facets)];
const open = (qs = '') => renderApp(`/p/${PROJECT}/logs${qs}`);

describe('logs page', () => {
  it('lists logs with the level in words and links to the trace', async () => {
    mockApi([withFacets(), ...projectRoutes(), logsRoute(() => ok(page([
      log({ id: 'a', body: 'order created' }),
      log({ id: 'b', level: 'ERROR', severityNumber: 17, severity: 'ERROR', body: 'payment declined', serviceName: 'pay-service', traceId: TRACE, spanId: 'aaaaaaaaaaaaaaaa' }),
    ])))]);
    open();
    expect(await screen.findByText('payment declined')).toBeInTheDocument();
    expect(screen.getByText('order created')).toBeInTheDocument();
    expect(screen.getByText('Error')).toBeInTheDocument(); // words, not color alone
    expect(screen.getByText('Info')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View trace' })).toHaveAttribute('href', `/p/${PROJECT}/traces/${TRACE}?span=aaaaaaaaaaaaaaaa`);
  });

  it('is reachable from the project navigation', async () => {
    mockApi([withFacets(), ...projectRoutes(), logsRoute(() => ok(page([])))]);
    open();
    expect(await screen.findByRole('link', { name: 'Logs' })).toHaveAttribute('href', `/p/${PROJECT}/logs`);
  });

  it('shows a skeleton while loading', async () => {
    mockApi([withFacets(), ...projectRoutes(), logsRoute(() => new Promise<Response>(() => undefined) as unknown as Response)]);
    open();
    await screen.findByRole('heading', { name: 'Logs' });
    expect(document.querySelector('.skeleton')).not.toBeNull();
  });

  it('explains an empty project and an empty filter differently', async () => {
    mockApi([withFacets(), ...projectRoutes(), logsRoute(() => ok(page([])))]);
    const first = open();
    expect(await screen.findByRole('heading', { name: 'No logs in this time range' })).toBeInTheDocument();
    expect(screen.getByText(/send OTLP logs to this project/)).toBeInTheDocument();
    first.unmount();
    open('?level=error');
    expect(await screen.findByText(/No logs match these filters/)).toBeInTheDocument();
  });

  it('shows a clear error with a way to try again', async () => {
    let fail = true;
    mockApi([withFacets(), ...projectRoutes(), logsRoute(() => (fail ? ok({ code: 13, message: 'internal error' }, 500) : ok(page([log({ body: 'back again' })]))))]);
    open();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Something went wrong on our side');
    fail = false;
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('back again')).toBeInTheDocument();
  });

  it('keeps the filters in the address and sends them to the API', async () => {
    const api = mockApi([withFacets(), ...projectRoutes(), logsRoute(() => ok(page([log()])))]);
    const view = open();
    await screen.findByText('order created');

    await userEvent.selectOptions(screen.getByLabelText('Level'), 'error');
    await waitFor(() => expect(view.where()).toContain('level=error'));
    await userEvent.selectOptions(screen.getByLabelText('Service'), 'pay-service');
    await waitFor(() => expect(view.where()).toContain('service=pay-service'));
    await userEvent.type(screen.getByLabelText('Search messages'), '100% full');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(view.where()).toContain('q=100%25+full'));

    await waitFor(() => {
      const last = api.calls.filter((c) => /\/logs$/.test(c.path)).at(-1)!;
      const q = new URLSearchParams(last.search);
      expect(q.get('minSeverity')).toBe('error');
      expect(q.get('service')).toBe('pay-service');
      expect(q.get('q')).toBe('100% full');
    });
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(view.where()).toBe(`/p/${PROJECT}/logs`));
  });

  it('opens straight to a filtered view from a shared link and ignores junk in the link', async () => {
    const api = mockApi([withFacets(), ...projectRoutes(), logsRoute(() => ok(page([log()])))]);
    open(`?trace=${TRACE}&level=warn&range=weeks&q=${'a'.repeat(300)}`);
    await screen.findByText('order created');
    const q = new URLSearchParams(api.calls.find((c) => /\/logs$/.test(c.path))!.search);
    expect(q.get('traceId')).toBe(TRACE);
    expect(q.get('minSeverity')).toBe('warn');
    expect(q.has('q')).toBe(false);
  });

  it('pages with "Load more" and keeps the same window', async () => {
    const calls: URLSearchParams[] = [];
    mockApi([withFacets(), ...projectRoutes(), logsRoute((url) => {
      calls.push(url.searchParams);
      return url.searchParams.get('cursor') ? ok(page([log({ id: 'p2', body: 'second page' })])) : ok(page([log({ id: 'p1', body: 'first page' })], 'c1.next'));
    })]);
    open();
    await screen.findByText('first page');
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('second page')).toBeInTheDocument();
    expect(screen.getByText('first page')).toBeInTheDocument();
    expect(calls[1]!.get('cursor')).toBe('c1.next');
    expect(calls[1]!.get('from')).toBe(calls[0]!.get('from'));
    expect(calls[1]!.get('to')).toBe(calls[0]!.get('to'));
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('shows hostile log text as inert text', async () => {
    const evil = '<img src=x onerror="window.__pwned=1"> <script>window.__pwned=2</script> **not bold**';
    mockApi([withFacets(), ...projectRoutes(), logsRoute(() => ok(page([log({ body: evil, attributes: { note: evil } })])))]);
    const { container } = open();
    expect(await screen.findByText(evil)).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
    await userEvent.click(screen.getByRole('button', { name: 'Attributes' }));
    expect(container.querySelector('img')).toBeNull();
  });

  it('folds long and multi-line messages until asked', async () => {
    const long = 'x'.repeat(600);
    mockApi([withFacets(), ...projectRoutes(), logsRoute(() => ok(page([
      log({ id: 'm', body: 'first line\nsecond line\nthird line' }),
      log({ id: 'l', body: long }),
    ])))]);
    open();
    expect(await screen.findByText(/first line…/)).toBeInTheDocument();
    expect(screen.queryByText(/second line/)).not.toBeInTheDocument();
    const buttons = screen.getAllByRole('button', { name: 'Show more' });
    expect(buttons).toHaveLength(2);
    await userEvent.click(buttons[0]!);
    expect(screen.getByText(/second line/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show less' })).toBeInTheDocument();
  });

  it('says so when a message was cut on arrival', async () => {
    mockApi([withFacets(), ...projectRoutes(), logsRoute(() => ok(page([log({ body: 'a\nb', bodyTruncated: true })])))]);
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Show more' }));
    expect(screen.getByText(/cut because it was very long/)).toBeInTheDocument();
  });

  it('shows attributes on request', async () => {
    mockApi([withFacets(), ...projectRoutes(), logsRoute(() => ok(page([log({ attributes: { 'order.id': 'o-77' }, resourceAttributes: { 'service.name': 'order-service' } })])))]);
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Attributes' }));
    const region = screen.getByRole('region', { name: 'Log details' });
    expect(within(region).getByText('o-77')).toBeInTheDocument();
    expect(within(region).getByText('order.id')).toBeInTheDocument();
  });

  it('offers the services that sent logs', async () => {
    mockApi([withFacets(), ...projectRoutes(), logsRoute(() => ok(page([log()])))]);
    open();
    const select = await screen.findByLabelText('Service');
    await waitFor(() => expect(within(select).getByRole('option', { name: 'pay-service' })).toBeInTheDocument());
  });

  it('works the same for a viewer', async () => {
    mockApi([withFacets(), ...projectRoutes('viewer'), logsRoute(() => ok(page([log({ body: 'viewer can read this' })])))]);
    open();
    expect(await screen.findByText('viewer can read this')).toBeInTheDocument();
  });

  it('tells the person when the server asks them to slow down', async () => {
    let calls = 0;
    mockApi([withFacets(), ...projectRoutes(), logsRoute(() => (++calls === 1 ? ok({ code: 8, message: 'rate limit exceeded' }, 429, { 'Retry-After': '1' }) : ok(page([log({ body: 'finally' })]))))]);
    open();
    expect(await screen.findByText(/Trying again in 1 s/)).toBeInTheDocument();
    expect(await screen.findByText('finally', undefined, { timeout: 4000 })).toBeInTheDocument();
  });
});

describe('the secrets warning', () => {
  it('is shown, and stays hidden once dismissed', async () => {
    mockApi([withFacets(), ...projectRoutes(), logsRoute(() => ok(page([log()])))]);
    const first = open();
    const note = await screen.findByRole('note');
    expect(note).toHaveTextContent("Don't log passwords, tokens or API keys");
    expect(note).toHaveTextContent("can't spot a secret typed into a message");
    await userEvent.click(within(note).getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    first.unmount();
    open();
    await screen.findByText('order created');
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('still works when browser storage is blocked', async () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage')!;
    Object.defineProperty(window, 'localStorage', { configurable: true, get: () => { throw new Error('blocked'); } });
    try {
      mockApi([withFacets(), ...projectRoutes(), logsRoute(() => ok(page([log()])))]);
      open();
      const note = await screen.findByRole('note');
      await userEvent.click(within(note).getByRole('button', { name: 'Got it' }));
      expect(screen.queryByRole('note')).not.toBeInTheDocument();
    } finally {
      Object.defineProperty(window, 'localStorage', original);
    }
  });
});
