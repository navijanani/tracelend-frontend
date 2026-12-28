import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { fakeBackend, mockApi, ok, project, PROJECT, renderApp } from './helpers';

afterEach(() => vi.unstubAllGlobals());

describe('signing in', () => {
  it('sends a signed-out visitor to sign in and remembers where they were going', async () => {
    mockApi([]);
    const view = renderApp(`/p/${PROJECT}/traces?status=error`, fakeBackend({ signedIn: false }));
    await screen.findByRole('heading', { name: 'Welcome back' });
    expect(view.where()).toBe(`/sign-in?next=${encodeURIComponent(`/p/${PROJECT}/traces?status=error`)}`);
  });

  it('explains a wrong password in plain words', async () => {
    mockApi([]);
    renderApp('/sign-in', fakeBackend({ signedIn: false, signInError: { code: 'invalid_credentials', status: 400 } }));
    await userEvent.type(await screen.findByLabelText('Email'), 'me@example.test');
    await userEvent.type(screen.getByLabelText('Password'), 'nope');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("That email and password don't match. Check them and try again.");
  });

  it('goes to the page they asked for after signing in', async () => {
    mockApi([
      ['GET', '/api/v1/projects', () => ok({ projects: [project()] })],
      ['GET', '/api/v1/me', () => ok({ id: 'x', email: 'me@example.test', displayName: null })],
      ['GET', /\/members$/, () => ok({ members: [] })],
      ['GET', /\/invites$/, () => ok({ invites: [] })],
      ['GET', /\/api-keys$/, () => ok({ keys: [] })],
    ]);
    const view = renderApp(`/sign-in?next=${encodeURIComponent(`/p/${PROJECT}/settings`)}`, fakeBackend({ signedIn: false }));
    await userEvent.type(await screen.findByLabelText('Email'), 'me@example.test');
    await userEvent.type(screen.getByLabelText('Password'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { name: 'Project settings' });
    expect(view.where()).toBe(`/p/${PROJECT}/settings`);
  });

  it.each(['https://evil.example/steal', '//evil.example', 'javascript:alert(1)'])('ignores a hostile next address: %s', async (next) => {
    mockApi([
      ['GET', '/api/v1/projects', () => ok({ projects: [] })],
    ]);
    const view = renderApp(`/sign-in?next=${encodeURIComponent(next)}`, fakeBackend({ signedIn: false }));
    await userEvent.type(await screen.findByLabelText('Email'), 'me@example.test');
    await userEvent.type(screen.getByLabelText('Password'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { name: 'Your projects' });
    expect(view.where()).toBe('/projects');
  });

  it('tells a new person to check their email after signing up', async () => {
    mockApi([]);
    renderApp('/sign-up', fakeBackend({ signedIn: false }));
    await userEvent.type(await screen.findByLabelText('Email'), 'new@example.test');
    await userEvent.type(screen.getByLabelText('Password'), 'long-enough');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Open it to confirm your address');
  });

  it('gives the same answer for any email on password reset', async () => {
    mockApi([]);
    renderApp('/reset', fakeBackend({ signedIn: false }));
    await userEvent.type(await screen.findByLabelText('Email'), 'anyone@example.test');
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByRole('status')).toHaveTextContent("If there's an account for that email");
  });

  it('signs out, clears the page and returns to sign in', async () => {
    mockApi([
      ['GET', '/api/v1/projects', () => ok({ projects: [project()] })],
      [ 'GET', /\/traces$/, () => ok({ traces: [], nextCursor: null, from: '2026-11-09T10:00:00Z', to: '2026-11-09T11:00:00Z' })],
      ['GET', /\/facets$/, () => ok({ from: '', to: '', sampled: false, services: [], endpoints: [] })],
    ]);
    const view = renderApp(`/p/${PROJECT}/traces`);
    await screen.findByRole('heading', { name: 'Traces' });
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(view.where()).toContain('/sign-in'));
    expect(screen.queryByText('me@example.test')).not.toBeInTheDocument();
  });
});
