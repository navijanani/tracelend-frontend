import { expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';

export const API = 'http://localhost:8080';
export const hex = (bytes: number) => randomBytes(bytes).toString('hex');
export const uniqueEmail = (tag: string) => `${tag}-${Date.now()}-${hex(3)}@e2e.test`;
export const PASSWORD = 'e2e-password-123';

export async function signUp(page: Page, email: string, password = PASSWORD) {
  await page.goto('/sign-up');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Your projects' })).toBeVisible();
}

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

export async function createProject(page: Page, name: string): Promise<string> {
  await page.goto('/projects');
  await page.getByLabel('Project name').fill(name);
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByText('Project created')).toBeVisible();
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}\/traces/);
  return /\/p\/([0-9a-f-]{36})\//.exec(page.url())![1]!;
}

/** Creates an ingest key through the Settings page, as a person would, and returns it. */
export async function createIngestKey(page: Page, projectId: string, name = 'e2e key'): Promise<string> {
  await page.goto(`/p/${projectId}/settings`);
  await page.getByLabel('Key name').fill(name);
  await page.getByRole('button', { name: 'Create key' }).click();
  const secret = (await page.getByTestId('new-key').textContent()) ?? '';
  expect(secret).toMatch(/^tl_/);
  await page.getByRole('button', { name: 'I’ve saved it' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  return secret;
}

export interface SpanSpec {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  service: string;
  name: string;
  startMsAgo: number;
  durationMs: number;
  error?: string;
  /** Extra attributes, for example db.system and db.statement. */
  attributes?: Record<string, string>;
  /** OTLP span kind; 2 (server) when left out. */
  kind?: number;
  /** An OpenTelemetry exception event on the span. */
  exception?: { type: string; message: string; stacktrace?: string };
}

/** Sends spans over OTLP/HTTP (JSON), the way a real app would. */
export async function sendSpans(request: APIRequestContext, ingestKey: string, spans: SpanSpec[]) {
  const now = Date.now();
  const byService = new Map<string, SpanSpec[]>();
  for (const s of spans) byService.set(s.service, [...(byService.get(s.service) ?? []), s]);
  const body = {
    resourceSpans: [...byService.entries()].map(([service, list]) => ({
      resource: { attributes: [{ key: 'service.name', value: { stringValue: service } }] },
      scopeSpans: [
        {
          spans: list.map((s) => {
            const start = BigInt(now - s.startMsAgo) * BigInt(1_000_000);
            return {
              traceId: s.traceId,
              spanId: s.spanId,
              ...(s.parentSpanId ? { parentSpanId: s.parentSpanId } : {}),
              name: s.name,
              kind: s.kind ?? 2,
              startTimeUnixNano: start.toString(),
              endTimeUnixNano: (start + BigInt(s.durationMs) * BigInt(1_000_000)).toString(),
              attributes: [
                { key: 'http.route', value: { stringValue: s.name } },
                ...Object.entries(s.attributes ?? {}).map(([key, value]) => ({ key, value: { stringValue: value } })),
              ],
              ...(s.exception
                ? {
                    events: [
                      {
                        name: 'exception',
                        timeUnixNano: start.toString(),
                        attributes: [
                          { key: 'exception.type', value: { stringValue: s.exception.type } },
                          { key: 'exception.message', value: { stringValue: s.exception.message } },
                          ...(s.exception.stacktrace ? [{ key: 'exception.stacktrace', value: { stringValue: s.exception.stacktrace } }] : []),
                        ],
                      },
                    ],
                  }
                : {}),
              status: s.error ? { code: 2, message: s.error } : { code: 1 },
            };
          }),
        },
      ],
    })),
  };
  const response = await request.post(`${API}/v1/traces`, {
    headers: { Authorization: `Bearer ${ingestKey}`, 'Content-Type': 'application/json' },
    data: body,
  });
  expect(response.status(), await response.text()).toBe(200);
}

export async function newPerson(browser: Browser, tag: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = uniqueEmail(tag);
  await signUp(page, email);
  return { context, page, email };
}

export interface LogSpec {
  service: string;
  body: string;
  level?: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';
  traceId?: string;
  spanId?: string;
  msAgo: number;
}

const SEVERITY = { DEBUG: 5, INFO: 9, WARN: 13, ERROR: 17 } as const;

/** Sends logs over OTLP/HTTP (JSON), the way a real app would. */
export async function sendLogs(request: APIRequestContext, ingestKey: string, logs: LogSpec[]) {
  const now = Date.now();
  const byService = new Map<string, LogSpec[]>();
  for (const l of logs) byService.set(l.service, [...(byService.get(l.service) ?? []), l]);
  const body = {
    resourceLogs: [...byService.entries()].map(([service, list]) => ({
      resource: { attributes: [{ key: 'service.name', value: { stringValue: service } }] },
      scopeLogs: [
        {
          logRecords: list.map((l) => ({
            timeUnixNano: (BigInt(now - l.msAgo) * BigInt(1_000_000)).toString(),
            severityNumber: SEVERITY[l.level ?? 'INFO'],
            severityText: l.level ?? 'INFO',
            body: { stringValue: l.body },
            ...(l.traceId ? { traceId: l.traceId } : {}),
            ...(l.spanId ? { spanId: l.spanId } : {}),
            attributes: [{ key: 'order.id', value: { stringValue: 'o-1234' } }],
          })),
        },
      ],
    })),
  };
  const response = await request.post(`${API}/v1/logs`, {
    headers: { Authorization: `Bearer ${ingestKey}`, 'Content-Type': 'application/json' },
    data: body,
  });
  expect(response.status(), await response.text()).toBe(200);
}

/** Creates a read key through the Settings page and returns it (M9). */
export async function createReadKey(page: Page, projectId: string, name = 'e2e read key'): Promise<string> {
  await page.goto(`/p/${projectId}/settings`);
  await page.getByLabel('Key name').fill(name);
  await page.getByLabel('Type').selectOption({ label: 'Read — fetch traces' });
  await page.getByRole('button', { name: 'Create key' }).click();
  const secret = (await page.getByTestId('new-key').textContent()) ?? '';
  expect(secret).toMatch(/^tl_/);
  await page.getByRole('button', { name: 'I’ve saved it' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  return secret;
}
