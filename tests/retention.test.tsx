import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { ME, mockApi, ok, project, projectRoutes, PROJECT, renderApp, TRACE, type Route } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const HOUR = 3600_000;
const iso = (msFromNow: number) => new Date(Date.now() + msFromNow).toISOString();

function retention(over: Record<string, unknown> = {}) {
  return {
    days: 7,
    defaultDays: 7,
    minDays: 1,
    maxDays: 30,
    choices: [1, 3, 7, 14, 30],
    shortenDelayHours: 24,
    pending: null,
    canChange: true,
    changes: [],
    lastRun: { at: iso(-12 * 60_000), finished: true, tracesRemoved: 1204, logsRemoved: 3880, daysDropped: 0 },
    ...over,
  };
}

const withDays = (role: 'owner' | 'admin' | 'viewer', days = 7): Route =>
  ['GET', '/api/v1/projects', () => ok({ projects: [{ ...project(role), retentionDays: days }] })];

function settingsRoutes(role: 'owner' | 'admin' | 'viewer', extra: Route[] = []): Route[] {
  return [
    ...extra,
    withDays(role),
    ...projectRoutes(role),
    ['GET', /\/members$/, () => ok({ members: [{ userId: ME, email: 'me@example.test', displayName: null, role, createdAt: '2026-11-01T10:00:00Z' }] })],
    ['GET', /\/invites$/, () => ok({ invites: [] })],
    ['GET', /\/api-keys$/, () => ok({ keys: [] })],
  ];
}

const section = async () => {
  const heading = await screen.findByRole('heading', { name: 'Data retention' });
  return heading.closest('section') as HTMLElement;
};

describe('data retention settings', () => {
  it('shows the limit and the last cleanup in words', async () => {
    mockApi(settingsRoutes('owner', [['GET', /\/retention$/, () => ok(retention())]]));
    renderApp(`/p/${PROJECT}/settings`);
    const s = await section();
    expect(await within(s).findByText('TraceLens keeps this project’s traces and logs for 7 days.')).toBeInTheDocument();
    expect(within(s).getByText('Last cleanup: 12 min ago. 1,204 traces and 3,880 logs removed.')).toBeInTheDocument();
  });

  it.each([
    [null, 'No cleanup has run yet.'],
    [{ at: iso(-2 * HOUR), finished: false, tracesRemoved: 5, logsRemoved: 0, daysDropped: 0 }, 'Last cleanup: 2 hours ago. It stopped at its time limit and continues at the next run.'],
  ])('describes a cleanup that %s', async (lastRun, text) => {
    mockApi(settingsRoutes('viewer', [['GET', /\/retention$/, () => ok(retention({ lastRun, canChange: false }))]]));
    renderApp(`/p/${PROJECT}/settings`);
    const s = await section();
    expect(await within(s).findByText(text)).toBeInTheDocument();
  });

  it.each(['admin', 'viewer'] as const)('lets an %s see the value but not change it', async (role) => {
    mockApi(settingsRoutes(role, [['GET', /\/retention$/, () => ok(retention({ canChange: false }))]]));
    renderApp(`/p/${PROJECT}/settings`);
    const s = await section();
    expect(await within(s).findByText('Only owners can change this.')).toBeInTheDocument();
    expect(within(s).queryByLabelText('Keep data for')).not.toBeInTheDocument();
    expect(within(s).queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('asks before a shorter limit, says when deleting starts, then shows the waiting change with Cancel', async () => {
    let state = retention();
    const { calls } = mockApi(settingsRoutes('owner', [
      ['GET', /\/retention$/, () => ok(state)],
      ['PUT', /\/retention$/, ({ body }) => {
        const days = (body as { days: number }).days;
        state = retention({ pending: { days, effectiveAt: iso(24 * HOUR), requestedBy: 'me@example.test' },
          changes: [{ fromDays: 7, toDays: days, action: 'requested', effectiveAt: iso(24 * HOUR), changedBy: 'me@example.test', changedAt: iso(0) }] });
        return ok(state);
      }],
      ['DELETE', /\/retention\/pending$/, () => {
        state = retention({ changes: [
          { fromDays: 7, toDays: 3, action: 'cancelled', effectiveAt: null, changedBy: 'me@example.test', changedAt: iso(0) },
          ...state.changes,
        ] });
        return ok(state);
      }],
    ]));
    renderApp(`/p/${PROJECT}/settings`);
    const s = await section();
    const select = await within(s).findByLabelText('Keep data for');
    expect(within(s).getByRole('button', { name: 'Save' })).toBeDisabled();   // nothing changed yet
    await userEvent.selectOptions(select, '3');
    await userEvent.click(within(s).getByRole('button', { name: 'Save' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Keep data for 3 days?')).toBeInTheDocument();
    expect(within(dialog).getByText(/Traces and logs older than 3 days will be deleted from .+\. You can cancel until then\. Deleted data can’t be brought back\./)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);   // nothing sent before confirming
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete older data later' }));

    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ days: 3 }));
    const pending = await within(s).findByTestId('retention-pending');
    expect(pending).toHaveTextContent(/Changing to 3 days on .+\. Requested by me@example\.test\./);
    expect(within(s).getByText(/Asked to change from 7 days to 3 days by me@example\.test/)).toBeInTheDocument();

    await userEvent.click(within(pending).getByRole('button', { name: 'Cancel change' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path.endsWith('/retention/pending'))).toBe(true));
    expect(await within(s).findByText('The change was cancelled. Nothing will be deleted because of it.')).toBeInTheDocument();
    expect(within(s).queryByTestId('retention-pending')).not.toBeInTheDocument();
    expect(within(s).getByText(/Cancelled the change to 3 days by me@example\.test/)).toBeInTheDocument();
  });

  it('closing the confirmation sends nothing', async () => {
    const { calls } = mockApi(settingsRoutes('owner', [['GET', /\/retention$/, () => ok(retention())]]));
    renderApp(`/p/${PROJECT}/settings`);
    const s = await section();
    await userEvent.selectOptions(await within(s).findByLabelText('Keep data for'), '1');
    await userEvent.click(within(s).getByRole('button', { name: 'Save' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('says that a longer limit cancels a waiting shorter one, and saves it without asking', async () => {
    const waiting = retention({ pending: { days: 3, effectiveAt: iso(20 * HOUR), requestedBy: null } });
    const { calls } = mockApi(settingsRoutes('owner', [
      ['GET', /\/retention$/, () => ok(waiting)],
      ['PUT', /\/retention$/, () => ok(retention({ days: 14 }))],
    ]));
    renderApp(`/p/${PROJECT}/settings`);
    const s = await section();
    const select = await within(s).findByLabelText('Keep data for');
    expect(select).toHaveValue('3');                                          // starts on the waiting value
    expect(within(s).getByRole('button', { name: 'Save' })).toBeDisabled();   // the value already waiting
    await userEvent.selectOptions(select, '14');
    expect(within(s).getByTestId('retention-extend-note')).toHaveTextContent('This cancels the change to 3 days. Nothing will be deleted because of it.');
    await userEvent.click(within(s).getByRole('button', { name: 'Save' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ days: 14 }));
    expect(await within(s).findByText('TraceLens keeps this project’s traces and logs for 14 days.')).toBeInTheDocument();
    expect(within(s).getByText('Saved.')).toBeInTheDocument();
  });

  it('says deleting happens at the next cleanup when the server applies a shorter limit at once', async () => {
    mockApi(settingsRoutes('owner', [['GET', /\/retention$/, () => ok(retention({ shortenDelayHours: 0 }))]]));
    renderApp(`/p/${PROJECT}/settings`);
    const s = await section();
    await userEvent.selectOptions(await within(s).findByLabelText('Keep data for'), '1');
    await userEvent.click(within(s).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Traces and logs older than 1 day will be deleted at the next cleanup, within about an hour. Deleted data can’t be brought back.')).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete older data' })).toBeInTheDocument();
  });

  it('explains a refusal in words and offers to try loading again', { timeout: 15000 }, async () => {
    let fail = true;
    mockApi(settingsRoutes('owner', [
      ['GET', /\/retention$/, () => (fail ? ok({ code: 13, message: 'internal error' }, 500) : ok(retention()))],
      ['PUT', /\/retention$/, () => ok({ code: 3, message: 'days must be a whole number from 1 to 30' }, 400)],
    ]));
    renderApp(`/p/${PROJECT}/settings`);
    const s = await section();
    const retry = await within(s).findByRole('button', { name: 'Try again' }, { timeout: 8000 });
    fail = false;
    await userEvent.click(retry);
    await userEvent.selectOptions(await within(s).findByLabelText('Keep data for'), '14');
    await userEvent.click(within(s).getByRole('button', { name: 'Save' }));
    expect(await within(s).findByRole('alert')).toHaveTextContent('Days must be a whole number from 1 to 30.');
  });

  it('can be used with the keyboard alone', async () => {
    const { calls } = mockApi(settingsRoutes('owner', [
      ['GET', /\/retention$/, () => ok(retention())],
      ['PUT', /\/retention$/, () => ok(retention({ days: 30 }))],
    ]));
    renderApp(`/p/${PROJECT}/settings`);
    const s = await section();
    const select = await within(s).findByLabelText('Keep data for');
    select.focus();
    await userEvent.keyboard('{End}');
    await userEvent.selectOptions(select, '30');
    await userEvent.tab();
    expect(within(s).getByRole('button', { name: 'Save' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ days: 30 }));
  });

  it('shows hostile names in the history as plain text', async () => {
    mockApi(settingsRoutes('owner', [['GET', /\/retention$/, () => ok(retention({ changes: [
      { fromDays: 7, toDays: 14, action: 'lengthened', effectiveAt: null, changedBy: '<img src=x onerror=alert(1)>', changedAt: iso(-HOUR) },
    ] }))]]));
    renderApp(`/p/${PROJECT}/settings`);
    const s = await section();
    expect(await within(s).findByText(/Lengthened from 7 days to 14 days by <img src=x onerror=alert\(1\)>/)).toBeInTheDocument();
    expect(s.querySelector('img')).toBeNull();
  });
});

describe('"keeps N days" lines', () => {
  const emptySearch = (from: string) => ok({ traces: [], nextCursor: null, from, to: iso(0) });

  it('appear on an empty Traces page when the range starts before what the project keeps', async () => {
    mockApi([withDays('owner', 3), ['GET', /\/traces$/, () => emptySearch(iso(-5 * 24 * HOUR))], ...projectRoutes('owner')]);
    renderApp(`/p/${PROJECT}/traces`);
    expect(await screen.findByText('This project keeps 3 days of data.')).toBeInTheDocument();
  });

  it('stay away when the range is inside what the project keeps', async () => {
    mockApi([withDays('owner', 3), ['GET', /\/traces$/, () => emptySearch(iso(-HOUR))], ...projectRoutes('owner')]);
    renderApp(`/p/${PROJECT}/traces`);
    expect(await screen.findByRole('heading', { name: /No traces/i })).toBeInTheDocument();
    expect(screen.queryByText(/This project keeps/)).not.toBeInTheDocument();
  });

  it('appear on a trace that cannot be found', async () => {
    mockApi([withDays('owner', 1), ['GET', new RegExp(`/traces/${TRACE}$`), () => ok({ code: 5, message: 'not found' }, 404)], ...projectRoutes('owner')]);
    renderApp(`/p/${PROJECT}/traces/${TRACE}`);
    expect(await screen.findByText('It may be older than this project keeps (1 day).')).toBeInTheDocument();
  });
});
