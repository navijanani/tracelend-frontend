import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { ME, mockApi, ok, projectRoutes, PROJECT, renderApp } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const member = (userId: string, email: string, role: 'owner' | 'admin' | 'viewer') => ({ userId, email, displayName: null, role, createdAt: '2026-11-01T10:00:00Z' });
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OWNER_USER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const key = (over: Record<string, unknown> = {}) => ({ id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', name: 'checkout-prod', prefix: 'AbCd1234', scope: 'ingest', createdAt: '2026-11-01T10:00:00Z', lastUsedAt: null, revokedAt: null, ...over });
const SECRET = 'tl_NewKey12_abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ';

function setup(role: 'owner' | 'admin' | 'viewer', extra: Parameters<typeof mockApi>[0] = [], members = [member(ME, 'me@example.test', role), member(OTHER, 'sam@example.test', 'viewer')]) {
  return mockApi([
    ...extra,
    ...projectRoutes(role),
    ['GET', /\/members$/, () => ok({ members })],
    ['GET', /\/invites$/, () => ok({ invites: [{ email: 'later@example.test', role: 'viewer', createdAt: '2026-11-02T10:00:00Z' }] })],
    ['GET', /\/api-keys$/, () => ok({ keys: [key()] })],
  ]);
}

describe('project settings', () => {
  it('lets a viewer look but not manage, and never asks for keys', async () => {
    const { calls } = setup('viewer');
    renderApp(`/p/${PROJECT}/settings`);
    expect(await screen.findByText('You have view-only access to this project.')).toBeInTheDocument();
    expect(await screen.findByText('sam@example.test')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add person' })).not.toBeInTheDocument();
    expect(screen.getByText('Only admins and owners can manage API keys.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create key' })).not.toBeInTheDocument();
    expect(calls.some((c) => c.path.endsWith('/api-keys'))).toBe(false);
    expect(calls.some((c) => c.path.endsWith('/invites'))).toBe(false);
  });

  it('shows a new key exactly once and then forgets it', async () => {
    let created = false;
    setup('owner', [
      ['POST', /\/api-keys$/, ({ body }) => {
        created = true;
        expect(body).toEqual({ name: 'my new key', scope: 'read' });
        return ok({ id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', prefix: 'NewKey12', scope: 'read', key: SECRET }, 201);
      }],
    ]);
    renderApp(`/p/${PROJECT}/settings`);
    await userEvent.type(await screen.findByLabelText('Key name'), 'my new key');
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'read');
    await userEvent.click(screen.getByRole('button', { name: 'Create key' }));
    const dialog = await screen.findByRole('dialog');
    expect(created).toBe(true);
    expect(within(dialog).getByTestId('new-key')).toHaveTextContent(SECRET);
    expect(within(dialog).getByText(/only time you'll see the whole key/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'I’ve saved it' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.body.textContent).not.toContain(SECRET);
  });

  it('asks before revoking a key', async () => {
    const { calls } = setup('admin', [['DELETE', /\/api-keys\/[0-9a-f-]+$/, () => new Response(null, { status: 204 })]]);
    renderApp(`/p/${PROJECT}/settings`);
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Revoke this key?')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Revoke' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
  });

  it('cancelling the confirmation changes nothing', async () => {
    const { calls } = setup('admin');
    renderApp(`/p/${PROJECT}/settings`);
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('shows a revoked key as revoked, with no revoke button', async () => {
    setup('admin', [['GET', /\/api-keys$/, () => ok({ keys: [key({ revokedAt: '2026-11-05T10:00:00Z' })] })]]);
    renderApp(`/p/${PROJECT}/settings`);
    expect(await screen.findByText('Revoked')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revoke' })).not.toBeInTheDocument();
  });

  it('only owners can hand out the owner role', async () => {
    setup('admin');
    const { unmount } = renderApp(`/p/${PROJECT}/settings`);
    const select = await screen.findByLabelText('Role');
    expect(within(select).queryByRole('option', { name: 'Owner' })).not.toBeInTheDocument();
    unmount();

    setup('owner');
    renderApp(`/p/${PROJECT}/settings`);
    expect(within(await screen.findByLabelText('Role')).getByRole('option', { name: 'Owner' })).toBeInTheDocument();
  });

  it('adds a person who has an account, and saves an invite for one who does not', async () => {
    const answers = [{ status: 'added' }, { status: 'invited' }];
    const { calls } = setup('admin', [['POST', /\/members$/, () => ok(answers.shift(), answers.length ? 201 : 202)]]);
    renderApp(`/p/${PROJECT}/settings`);
    await userEvent.type(await screen.findByLabelText('Email address'), 'sam@example.test');
    await userEvent.click(screen.getByRole('button', { name: 'Add person' }));
    expect(await screen.findByText('Person added')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Email address'), 'new@example.test');
    await userEvent.click(screen.getByRole('button', { name: 'Add person' }));
    expect(await screen.findByText(/Invite saved/)).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([
      { email: 'sam@example.test', role: 'viewer' },
      { email: 'new@example.test', role: 'viewer' },
    ]);
  });

  it('shows the server’s reason when something cannot be done', async () => {
    setup('admin', [['POST', /\/members$/, () => ok({ code: 6, message: 'already a member' }, 409)]]);
    renderApp(`/p/${PROJECT}/settings`);
    await userEvent.type(await screen.findByLabelText('Email address'), 'sam@example.test');
    await userEvent.click(screen.getByRole('button', { name: 'Add person' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Already a member.');
  });

  it('keeps an admin away from owners', async () => {
    setup('admin', [], [member(ME, 'me@example.test', 'admin'), member(OWNER_USER, 'boss@example.test', 'owner'), member(OTHER, 'sam@example.test', 'viewer')]);
    renderApp(`/p/${PROJECT}/settings`);
    await screen.findByText('boss@example.test');
    expect(screen.queryByLabelText('Role for boss@example.test')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Role for sam@example.test')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Remove' })).toHaveLength(1);
  });

  it('lets someone leave, then goes back to their projects', async () => {
    const { calls } = setup('viewer', [['DELETE', new RegExp(`/members/${ME}$`), () => new Response(null, { status: 204 })]]);
    const view = renderApp(`/p/${PROJECT}/settings`);
    await userEvent.click(await screen.findByRole('button', { name: 'Leave project' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Leave project' }));
    await waitFor(() => expect(view.where()).toBe('/projects'));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(true);
  });

  it('cancels a pending invite', async () => {
    const { calls } = setup('admin', [['DELETE', /\/invites\/later%40example\.test$/, () => new Response(null, { status: 204 })]]);
    renderApp(`/p/${PROJECT}/settings`);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel invite' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
  });
});

describe('projects page', () => {
  it('creates a project and confirms in the same words as the button', async () => {
    const { calls } = mockApi([
      ['GET', '/api/v1/projects', () => ok({ projects: [] })],
      ['POST', '/api/v1/projects', () => ok({ id: PROJECT, name: 'Checkout', role: 'owner', createdAt: '2026-11-01T10:00:00Z' }, 201)],
    ]);
    renderApp('/projects');
    expect(await screen.findByRole('heading', { name: 'No projects yet' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Project name'), '  Checkout  ');
    await userEvent.click(screen.getByRole('button', { name: 'Create project' }));
    expect(await screen.findByText('Project created')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Checkout' });
  });

  it('explains the project limit', async () => {
    mockApi([
      ['GET', '/api/v1/projects', () => ok({ projects: [] })],
      ['POST', '/api/v1/projects', () => ok({ code: 6, message: 'project limit reached' }, 409)],
    ]);
    renderApp('/projects');
    await userEvent.type(await screen.findByLabelText('Project name'), 'One more');
    await userEvent.click(screen.getByRole('button', { name: 'Create project' }));
    expect(await screen.findByText('Project limit reached.')).toBeInTheDocument();
  });

  it('opens the last project straight away, and the list when there is a choice', async () => {
    mockApi([...projectRoutes(), ['GET', /\/traces$/, () => ok({ traces: [], nextCursor: null, from: '2026-11-09T10:00:00Z', to: '2026-11-09T11:00:00Z' })]]);
    localStorage.setItem('tracelens.lastProject', PROJECT);
    const first = renderApp('/');
    await waitFor(() => expect(first.where()).toBe(`/p/${PROJECT}/traces`));
    first.unmount();
    localStorage.clear();
    const second = renderApp('/');
    await waitFor(() => expect(second.where()).toBe('/projects'));
  });
});
