import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { mockApi, ok, projectRoutes, PROJECT, renderApp, trace, TRACE, type Route } from './helpers';

afterEach(() => vi.unstubAllGlobals());
const page = (traces: unknown[], nextCursor: string | null = null) => ({ traces, nextCursor, from: '2026-11-09T10:00:00Z', to: '2026-11-09T11:00:00Z' });
const tracesRoute = (handler: () => Response): Route => ['GET', /\/traces$/, handler];

describe('trace explorer', () => {
  it('lists traces with plain-language badges instead of silent gaps', async () => {
    mockApi([
      ...projectRoutes(),
      tracesRoute(() => ok(page([
        trace(),
        trace({ traceId: 'b'.repeat(32), rootPresent: false, rootName: null, firstSpanName: 'GET /orders/{id}', rootHttpStatus: null, completeness: 'partial', hasError: true, errorCount: 2 }),
        trace({ traceId: 'c'.repeat(32), rootCount: 2 }),
      ]))),
    ]);
    renderApp(`/p/${PROJECT}/traces`);
    expect(await screen.findByText('GET /orders/{id}')).toBeInTheDocument();
    expect(screen.getAllByText('POST /checkout').length).toBeGreaterThan(0);
    expect(screen.getByText('No root received')).toBeInTheDocument();
    expect(screen.getByText('Incomplete')).toBeInTheDocument();
    expect(screen.getByText('2 errors')).toBeInTheDocument();
    expect(screen.getByText('Several roots')).toBeInTheDocument();
    expect(screen.getAllByText('239 ms').length).toBeGreaterThan(0);
  });

  it('shows a calm skeleton while loading', async () => {
    mockApi([...projectRoutes(), tracesRoute(() => new Promise<Response>(() => undefined) as unknown as Response)]);
    renderApp(`/p/${PROJECT}/traces`);
    await screen.findByRole('heading', { name: 'Traces' });
    expect(document.querySelector('.skeleton')).not.toBeNull();
  });

  it('invites the person to create a key when nothing has arrived yet', async () => {
    mockApi([...projectRoutes(), tracesRoute(() => ok(page([])))]);
    renderApp(`/p/${PROJECT}/traces`);
    expect(await screen.findByRole('heading', { name: 'No traces in this time range' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create an ingest key' })).toHaveAttribute('href', `/p/${PROJECT}/settings`);
  });

  it('suggests removing a filter when filters hide everything', async () => {
    mockApi([...projectRoutes(), tracesRoute(() => ok(page([])))]);
    renderApp(`/p/${PROJECT}/traces?status=error`);
    expect(await screen.findByText(/No traces match these filters/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Create an ingest key' })).not.toBeInTheDocument();
  });

  it('shows a clear error with a way to try again', async () => {
    let fail = true;
    mockApi([...projectRoutes(), tracesRoute(() => (fail ? ok({ code: 13, message: 'internal error' }, 500) : ok(page([trace()]))))]);
    renderApp(`/p/${PROJECT}/traces`);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Something went wrong on our side');
    fail = false;
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findAllByText('239 ms')).not.toHaveLength(0);
  });

  it('waits and retries when the server says slow down', async () => {
    let n = 0;
    const { calls } = mockApi([
      ...projectRoutes(),
      tracesRoute(() => (++n === 1 ? ok({ code: 8, message: 'slow' }, 429, { 'Retry-After': '1' }) : ok(page([trace()])))),
    ]);
    renderApp(`/p/${PROJECT}/traces`);
    expect(await screen.findByText("You're moving fast. Trying again in 1 s…")).toBeInTheDocument();
    expect((await screen.findAllByText('239 ms', {}, { timeout: 4000 })).length).toBeGreaterThan(0);
    expect(calls.filter((c) => c.path.endsWith('/traces'))).toHaveLength(2);
  });

  it('pages with the cursor and keeps the same window', async () => {
    const seen: URLSearchParams[] = [];
    mockApi([
      ...projectRoutes(),
      ['GET', /\/traces$/, ({ url }) => {
        seen.push(url.searchParams);
        return url.searchParams.get('cursor') ? ok(page([trace({ traceId: 'd'.repeat(32), rootName: 'GET /second-page' })])) : ok(page([trace()], 'CURSOR-1'));
      }],
    ]);
    renderApp(`/p/${PROJECT}/traces`);
    const more = await screen.findByRole('button', { name: 'Load more' });
    await userEvent.click(more);
    expect(await screen.findByText('GET /second-page')).toBeInTheDocument();
    expect(screen.getAllByText('239 ms').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    expect(seen).toHaveLength(2);
    expect(seen[1]!.get('cursor')).toBe('CURSOR-1');
    expect(seen[1]!.get('from')).toBe(seen[0]!.get('from'));
    expect(seen[1]!.get('to')).toBe(seen[0]!.get('to'));
  });

  it('puts filters in the address and sends them to the API', async () => {
    const seen: URLSearchParams[] = [];
    const view = (() => {
      mockApi([...projectRoutes(), ['GET', /\/traces$/, ({ url }) => { seen.push(url.searchParams); return ok(page([trace()])); }]]);
      return renderApp(`/p/${PROJECT}/traces`);
    })();
    await screen.findAllByText('239 ms');
    await userEvent.selectOptions(await screen.findByLabelText('Service'), 'order-service');
    await userEvent.selectOptions(screen.getByLabelText('Result'), 'error');
    await waitFor(() => expect(view.where()).toContain('service=order-service'));
    expect(view.where()).toContain('status=error');
    await waitFor(() => expect(seen.at(-1)?.get('service')).toBe('order-service'));
    expect(seen.at(-1)?.get('status')).toBe('error');
  });

  it('refuses a custom range longer than seven days before calling the API', async () => {
    mockApi([...projectRoutes(), tracesRoute(() => ok(page([trace()])))]);
    renderApp(`/p/${PROJECT}/traces`);
    await screen.findAllByText('239 ms');
    await userEvent.selectOptions(screen.getByLabelText('Time range'), 'custom');
    const from = screen.getByLabelText('From');
    await userEvent.clear(from);
    await userEvent.type(from, '2026-10-01T10:00');
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('no more than 7 days apart');
  });

  it('opens a trace when its ID is pasted', async () => {
    mockApi([...projectRoutes(), tracesRoute(() => ok(page([trace()]))), ['GET', /\/traces\/[0-9a-f]{32}$/, () => new Response('{}', { status: 404 })]]);
    const view = renderApp(`/p/${PROJECT}/traces`);
    await screen.findAllByText('239 ms');
    await userEvent.type(screen.getByLabelText('Trace ID'), `${TRACE.toUpperCase()}{enter}`);
    await waitFor(() => expect(view.where()).toBe(`/p/${PROJECT}/traces/${TRACE}`));
  });

  it('ignores a pasted ID that is not a trace ID', async () => {
    mockApi([...projectRoutes(), tracesRoute(() => ok(page([trace()])))]);
    const view = renderApp(`/p/${PROJECT}/traces`);
    await screen.findAllByText('239 ms');
    await userEvent.type(screen.getByLabelText('Trace ID'), 'hello{enter}');
    expect(view.where()).toBe(`/p/${PROJECT}/traces`);
  });

  it('shows the project switcher and moves between projects', async () => {
    mockApi([...projectRoutes(), tracesRoute(() => ok(page([trace()])))]);
    const view = renderApp(`/p/${PROJECT}/traces`);
    const switcher = await screen.findByLabelText('Switch project');
    await userEvent.selectOptions(switcher, 'Billing');
    await waitFor(() => expect(view.where()).toContain('22222222-2222-4222-8222-222222222222/traces'));
  });

  it('says not found for a project that is not in the list, or an address that is not an ID', async () => {
    mockApi([...projectRoutes()]);
    renderApp('/p/99999999-9999-4999-8999-999999999999/traces');
    expect(await screen.findByRole('heading', { name: "We can’t find that page" })).toBeInTheDocument();
  });

  it('says not found for a malformed project id without calling the API for traces', async () => {
    const { calls } = mockApi([...projectRoutes()]);
    renderApp('/p/not-a-uuid/traces');
    expect(await screen.findByRole('heading', { name: "We can’t find that page" })).toBeInTheDocument();
    expect(calls.some((c) => c.path.includes('/traces'))).toBe(false);
  });
});
