import { z } from 'zod';
import { createApiClient } from '../src/api/client';
import { ApiError } from '../src/api/errors';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

function setup(responses: Array<Response | Error | DOMException>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const next = responses.shift();
    if (!next) throw new Error('unexpected extra request');
    if (next instanceof Error || next instanceof DOMException) throw next;
    return next;
  }) as unknown as typeof fetch;
  let token = 'token-1';
  const onSignedOut = vi.fn();
  const refreshToken = vi.fn(async () => {
    token = 'token-2';
    return token;
  });
  const client = createApiClient({ baseUrl: 'https://api.test/', getToken: async () => token, refreshToken, onSignedOut, fetchImpl });
  return { client, calls, onSignedOut, refreshToken };
}

const schema = z.object({ ok: z.boolean() });

describe('API client', () => {
  it('sends the signed-in person’s token and parses the answer', async () => {
    const { client, calls } = setup([json(200, { ok: true })]);
    const result = await client.request('/api/v1/me', { schema, query: new URLSearchParams({ a: '1' }) });
    expect(result).toEqual({ ok: true });
    expect(calls[0]!.url).toBe('https://api.test/api/v1/me?a=1');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer token-1');
  });

  it('refreshes the session once after a 401 and retries once', async () => {
    const { client, calls, refreshToken, onSignedOut } = setup([json(401, { code: 16, message: 'x' }), json(200, { ok: true })]);
    await expect(client.request('/api/v1/me', { schema })).resolves.toEqual({ ok: true });
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect((calls[1]!.init.headers as Record<string, string>).Authorization).toBe('Bearer token-2');
    expect(onSignedOut).not.toHaveBeenCalled();
  });

  it('signs out when the second attempt is also refused', async () => {
    const { client, calls, onSignedOut } = setup([json(401, {}), json(401, {})]);
    await expect(client.request('/api/v1/me', { schema })).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(calls).toHaveLength(2);
    expect(onSignedOut).toHaveBeenCalledTimes(1);
  });

  it('signs out when there is no session left to refresh', async () => {
    const calls: string[] = [];
    const onSignedOut = vi.fn();
    const client = createApiClient({
      baseUrl: 'https://api.test',
      getToken: async () => 'old',
      refreshToken: async () => null,
      onSignedOut,
      fetchImpl: (async (u: RequestInfo | URL) => {
        calls.push(String(u));
        return json(401, {});
      }) as typeof fetch,
    });
    await expect(client.request('/x')).rejects.toBeInstanceOf(ApiError);
    expect(calls).toHaveLength(1);
    expect(onSignedOut).toHaveBeenCalled();
  });

  it.each([
    [403, 'forbidden'],
    [404, 'not-found'],
    [409, 'conflict'],
    [400, 'bad-request'],
    [500, 'unexpected'],
  ])('turns a %d into a %s error without refreshing', async (status, kind) => {
    const { client, refreshToken } = setup([json(status, { code: 1, message: 'a fixed message' })]);
    await expect(client.request('/x')).rejects.toMatchObject({ kind, status, message: 'a fixed message' });
    expect(refreshToken).not.toHaveBeenCalled();
  });

  it('reads Retry-After on 429 and 503, bounded', async () => {
    const a = setup([json(429, { message: 'slow down' }, { 'Retry-After': '3' })]);
    await expect(a.client.request('/x')).rejects.toMatchObject({ kind: 'rate-limited', retryAfterSeconds: 3 });
    const b = setup([json(503, { message: 'busy' }, { 'Retry-After': '5' })]);
    await expect(b.client.request('/x')).rejects.toMatchObject({ kind: 'unavailable', retryAfterSeconds: 5 });
    const c = setup([json(429, {}, { 'Retry-After': '99999' })]);
    await expect(c.client.request('/x')).rejects.toMatchObject({ retryAfterSeconds: 120 });
    const d = setup([json(429, {}, { 'Retry-After': 'tomorrow' })]);
    await expect(d.client.request('/x')).rejects.toMatchObject({ retryAfterSeconds: undefined });
  });

  it('reports an unreachable server as a network error', async () => {
    const { client } = setup([new TypeError('Failed to fetch')]);
    await expect(client.request('/x')).rejects.toMatchObject({ kind: 'network' });
  });

  it('lets a cancelled request stay cancelled', async () => {
    const { client } = setup([new DOMException('aborted', 'AbortError')]);
    await expect(client.request('/x')).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('fails loudly in one place when the response has an unexpected shape', async () => {
    const { client } = setup([json(200, { ok: 'yes' })]);
    await expect(client.request('/x', { schema })).rejects.toMatchObject({ kind: 'unexpected', message: expect.stringContaining('shape') });
  });

  it('fails clearly when the body is not JSON', async () => {
    const { client } = setup([new Response('<html>oops</html>', { status: 200 })]);
    await expect(client.request('/x', { schema })).rejects.toMatchObject({ kind: 'unexpected' });
  });

  it('handles 204 with no body', async () => {
    const { client } = setup([new Response(null, { status: 204 })]);
    await expect(client.request('/x', { method: 'DELETE' })).resolves.toBeUndefined();
  });

  it('sends JSON bodies with the right header and never puts the token in the URL', async () => {
    const { client, calls } = setup([json(200, { ok: true })]);
    await client.request('/x', { method: 'POST', body: { name: 'a' }, schema });
    expect((calls[0]!.init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(calls[0]!.init.body).toBe('{"name":"a"}');
    expect(calls[0]!.url).not.toContain('token-1');
  });

  it('does not copy server error text longer than 300 characters', async () => {
    const { client } = setup([json(400, { message: 'x'.repeat(1000) })]);
    await expect(client.request('/x')).rejects.toMatchObject({ message: 'x'.repeat(300) });
  });
});
