import { createHmac } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { createIngestKey, createProject, createReadKey, API, hex, newPerson, PASSWORD, sendLogs, sendSpans, signIn, signUp, uniqueEmail, type SpanSpec } from './helpers';

test('a new person signs up, connects an app and sees a real trace', async ({ page, request }) => {
  const email = uniqueEmail('journey');
  await page.goto('/');
  await expect(page).toHaveURL(/sign-in/);
  await page.getByRole('link', { name: 'Create an account' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'No projects yet' })).toBeVisible();

  const projectId = await createProject(page, 'Journey shop');
  await expect(page.getByRole('heading', { name: 'No traces in this time range' })).toBeVisible();

  const key = await createIngestKey(page, projectId);
  const traceId = hex(16);
  const root = hex(8);
  const child = hex(8);
  await sendSpans(request, key, [
    { traceId, spanId: root, service: 'api-gateway', name: 'POST /checkout', startMsAgo: 5000, durationMs: 120 },
    { traceId, spanId: child, parentSpanId: root, service: 'payment-service', name: 'POST /charge', startMsAgo: 4950, durationMs: 80, error: 'card declined by the bank' },
  ]);

  await page.goto(`/p/${projectId}/traces`);
  const row = page.getByRole('link', { name: /POST \/checkout/ });
  await expect(row).toBeVisible();
  await expect(row).toContainText('1 error');
  await expect(row).toContainText('api-gateway');
  await row.click();

  await expect(page.getByRole('heading', { name: 'POST /checkout' })).toBeVisible();
  const tree = page.getByRole('tree');
  await expect(tree.getByRole('treeitem')).toHaveCount(2);
  await tree.getByText('POST /charge').click();
  const details = page.getByRole('complementary', { name: 'Span details' });
  await expect(details).toContainText('card declined by the bank');
  await expect(details).toContainText('Failed');

  // a shareable link opens the same span
  await page.reload();
  await expect(page.getByRole('complementary', { name: 'Span details' })).toContainText('card declined by the bank');
});

test('a trace whose parent has not arrived says so, then completes when it does', async ({ page, request }) => {
  await signUp(page, uniqueEmail('orphan'));
  const projectId = await createProject(page, 'Orphans');
  const key = await createIngestKey(page, projectId);
  const traceId = hex(16);
  const parent = hex(8);
  await sendSpans(request, key, [{ traceId, spanId: hex(8), parentSpanId: parent, service: 'order-service', name: 'POST /orders/cancel', startMsAgo: 3000, durationMs: 40 }]);

  await page.goto(`/p/${projectId}/traces/${traceId}`);
  await expect(page.getByText(/This trace is incomplete/)).toBeVisible();
  await expect(page.getByText("1 parent span hasn't arrived yet:")).toBeVisible();
  await expect(page.getByText(parent)).toBeVisible();
  await expect(page.getByRole('tree').getByText("Parent span didn't arrive")).toBeVisible();

  await sendSpans(request, key, [{ traceId, spanId: parent, service: 'api-gateway', name: 'POST /orders/cancel', startMsAgo: 3010, durationMs: 60 }]);
  await page.reload();
  await expect(page.getByText(/This trace is incomplete/)).toHaveCount(0);
  await expect(page.getByRole('tree').getByRole('treeitem')).toHaveCount(2);
  await expect(page.getByText('Complete', { exact: true })).toBeVisible();
});

test('the explorer filters, sorts and pages through many traces', async ({ page }) => {
  await signIn(page, 'demo@tracelens.test', 'tracelens-demo');
  await expect(page).toHaveURL(/\/traces/);
  const rows = page.locator('ul.divide-y > li');
  await expect(rows.first()).toBeVisible();

  await page.getByLabel('Time range').selectOption('24h');
  await expect(rows).toHaveCount(50);
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
  expect(await rows.count()).toBeGreaterThan(50);

  await page.getByLabel('Result').selectOption('error');
  await expect(page).toHaveURL(/status=error/);
  await expect.poll(async () => rows.count()).toBeLessThan(40);
  for (const text of await rows.allTextContents()) expect(text).toMatch(/error/);

  await page.getByLabel('Service').selectOption('catalog-service');
  await expect(page).toHaveURL(/service=catalog-service/);
  await page.getByLabel('Result').selectOption('');
  await page.getByLabel('Sort').selectOption('duration');
  await expect(page).toHaveURL(/sort=duration/);
  await expect(rows.first()).toContainText('catalog-service');

  // the address is the whole state: reload keeps every filter
  await page.reload();
  await expect(page.getByLabel('Service')).toHaveValue('catalog-service');
  await expect(page.getByLabel('Sort')).toHaveValue('duration');
});

test('another person cannot see a project they are not part of', async ({ browser }) => {
  const owner = await newPerson(browser, 'owner');
  const projectId = await createProject(owner.page, 'Private shop');
  const outsider = await newPerson(browser, 'outsider');
  await outsider.page.goto(`/p/${projectId}/traces`);
  await expect(outsider.page.getByRole('heading', { name: 'We can’t find that page' })).toBeVisible();
  await outsider.page.goto('/projects');
  await expect(outsider.page.getByText('Private shop')).toHaveCount(0);
  await owner.context.close();
  await outsider.context.close();
});

test('a viewer can look but not manage keys', async ({ browser, request }) => {
  const owner = await newPerson(browser, 'boss');
  const viewer = await newPerson(browser, 'viewer');
  const projectId = await createProject(owner.page, 'Shared shop');
  const key = await createIngestKey(owner.page, projectId);
  await sendSpans(request, key, [{ traceId: hex(16), spanId: hex(8), service: 'shop', name: 'GET /home', startMsAgo: 2000, durationMs: 30 }]);

  await owner.page.goto(`/p/${projectId}/settings`);
  await owner.page.getByLabel('Email address').fill(viewer.email);
  await owner.page.getByRole('button', { name: 'Add person' }).click();
  await expect(owner.page.getByText('Person added')).toBeVisible();

  await viewer.page.goto(`/p/${projectId}/traces`);
  await expect(viewer.page.getByRole('link', { name: /GET \/home/ })).toBeVisible();
  await viewer.page.getByRole('link', { name: 'Settings' }).click();
  await expect(viewer.page.getByText('You have view-only access to this project.')).toBeVisible();
  await expect(viewer.page.getByRole('button', { name: 'Create key' })).toHaveCount(0);
  await expect(viewer.page.getByText('Only admins and owners can manage API keys.')).toBeVisible();
  await owner.context.close();
  await viewer.context.close();
});

test('a person invited before they sign up gets access when they do', async ({ browser }) => {
  const owner = await newPerson(browser, 'inviter');
  const projectId = await createProject(owner.page, 'Invite shop');
  const email = uniqueEmail('latecomer');
  await owner.page.goto(`/p/${projectId}/settings`);
  await owner.page.getByLabel('Email address').fill(email);
  await owner.page.getByRole('button', { name: 'Add person' }).click();
  await expect(owner.page.getByText(/Invite saved/)).toBeVisible();
  await expect(owner.page.getByText(email)).toBeVisible();

  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/sign-up');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  // the only project they belong to opens straight away
  await expect(page).toHaveURL(new RegExp(`/p/${projectId}/traces`));
  await expect(page.getByLabel('Switch project')).toHaveValue(projectId);
  await owner.context.close();
  await context.close();
});

test('signing in fails kindly, recovers from an expired session, and signing out ends access', async ({ page }) => {
  await signIn(page, 'demo@tracelens.test', 'wrong-password');
  await expect(page.getByRole('alert')).toContainText("That email and password don't match");

  await page.getByLabel('Password').fill('tracelens-demo');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/traces/);

  // The API rejects the next call as if the token had expired. The app refreshes the session and carries on.
  let rejected = 0;
  await page.route('**/api/v1/projects', async (route) => {
    if (rejected++ === 0) await route.fulfill({ status: 401, contentType: 'application/json', body: '{"code":16,"message":"a valid credential is required"}' });
    else await route.continue();
  });
  await page.goto('/projects');
  await expect(page.getByRole('heading', { name: 'Your projects' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Demo shop/ })).toBeVisible();
  expect(rejected).toBeGreaterThan(1);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/sign-in/);
  await page.goto('/projects');
  await expect(page).toHaveURL(/sign-in/);
  await page.goBack();
  await expect(page.getByRole('link', { name: /Demo shop/ })).toHaveCount(0);
});

test('logs show up beside their span and on the Logs page, and stay private to the project', async ({ browser, request }) => {
  const owner = await newPerson(browser, 'logger');
  const page = owner.page;
  const projectId = await createProject(page, 'Logging shop');
  const key = await createIngestKey(page, projectId);
  const traceId = hex(16);
  const root = hex(8);
  const child = hex(8);
  await sendSpans(request, key, [
    { traceId, spanId: root, service: 'api-gateway', name: 'POST /checkout', startMsAgo: 8000, durationMs: 300 },
    { traceId, spanId: child, parentSpanId: root, service: 'payment-service', name: 'POST /charge', startMsAgo: 7900, durationMs: 150, error: 'card declined by the bank' },
  ]);
  await sendLogs(request, key, [
    { service: 'payment-service', body: 'charging card ending 4242', traceId, spanId: child, msAgo: 7850 },
    { service: 'payment-service', body: 'bank said no: card declined', level: 'ERROR', traceId, spanId: child, msAgo: 7800 },
    { service: 'api-gateway', body: 'checkout started', traceId, spanId: root, msAgo: 7990 },
    { service: 'api-gateway', body: 'nightly cleanup finished', level: 'DEBUG', msAgo: 6000 },
  ]);

  // in the waterfall: the span is marked, its details list its own logs, and a Logs tab lists them all
  await page.goto(`/p/${projectId}/traces/${traceId}`);
  const tree = page.getByRole('tree');
  await expect(tree.getByText('1 error log')).toBeVisible();
  await tree.getByText('POST /charge').click();
  const details = page.getByRole('complementary', { name: 'Span details' });
  await expect(details.getByText('bank said no: card declined')).toBeVisible();
  await expect(details.getByText('charging card ending 4242')).toBeVisible();
  await expect(details.getByText('checkout started')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Logs (3)' }).click();
  await expect(page.getByRole('tabpanel').getByRole('listitem')).toHaveCount(3);
  await page.getByRole('button', { name: /Show span: POST \/charge/ }).first().click();
  await expect(page.getByRole('tree')).toBeVisible();

  // on the Logs page: everything, then a level filter and a text search, all kept in the address
  await page.goto(`/p/${projectId}/logs`);
  await page.getByRole('button', { name: 'Got it' }).click();
  const rows = page.locator('ul.divide-y > li');
  await expect(rows).toHaveCount(4);
  await page.getByLabel('Level').selectOption('error');
  await expect(page).toHaveURL(/level=error/);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('bank said no: card declined');
  await page.getByLabel('Level').selectOption('');
  await page.getByLabel('Search messages').fill('CLEANUP');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('nightly cleanup finished');
  await page.reload();
  await expect(page.getByLabel('Search messages')).toHaveValue('CLEANUP');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await rows.filter({ hasText: 'bank said no' }).getByRole('link', { name: 'View trace' }).click();
  await expect(page).toHaveURL(new RegExp(`/traces/${traceId}\\?span=${child}`));

  // a person from another project sees none of it
  const outsider = await newPerson(browser, 'nosy');
  await outsider.page.goto(`/p/${projectId}/logs`);
  await expect(outsider.page.getByRole('heading', { name: 'We can’t find that page' })).toBeVisible();
  const otherProject = await createProject(outsider.page, 'Other shop');
  await outsider.page.goto(`/p/${otherProject}/logs`);
  await expect(outsider.page.getByRole('heading', { name: 'No logs in this time range' })).toBeVisible();
  await expect(outsider.page.getByText('bank said no')).toHaveCount(0);
  await owner.context.close();
  await outsider.context.close();
});

test('findings point at where a failure started, and the map shows who calls whom', async ({ browser, request }) => {
  const owner = await newPerson(browser, 'diagnoser');
  const page = owner.page;
  const projectId = await createProject(page, 'Diagnosing shop');
  const key = await createIngestKey(page, projectId);
  const traceId = hex(16);
  const gateway = hex(8);
  const orders = hex(8);
  const payment = hex(8);
  await sendSpans(request, key, [
    { traceId, spanId: gateway, service: 'api-gateway', name: 'POST /checkout', startMsAgo: 9000, durationMs: 400, error: 'upstream failed' },
    { traceId, spanId: orders, parentSpanId: gateway, service: 'order-service', name: 'POST /orders', startMsAgo: 8950, durationMs: 340, error: 'payment failed' },
    { traceId, spanId: payment, parentSpanId: orders, service: 'payment-service', name: 'POST /charge', startMsAgo: 8900, durationMs: 250, error: 'card declined by the bank' },
  ]);
  await sendLogs(request, key, [
    { service: 'payment-service', body: 'bank said no: card declined', level: 'ERROR', traceId, spanId: payment, msAgo: 8800 },
  ]);

  // the trace page: a Findings tab with a problem mark, a card for the origin, and a marker in the waterfall
  await page.goto(`/p/${projectId}/traces/${traceId}`);
  const tab = page.getByRole('tab', { name: /^Findings/ });
  await expect(tab).toContainText('This trace has a problem finding');
  await expect(page.getByRole('tree').getByText('Failure most likely started here')).toHaveCount(1);
  await tab.click();
  await expect(page).toHaveURL(/tab=findings/);
  const card = page.getByRole('article').filter({ hasText: 'most likely started in payment-service' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('card declined by the bank');
  await expect(card).toContainText('bank said no: card declined');
  await expect(card.getByText('How sure we are: Confident')).toBeVisible();
  await card.getByRole('button', { name: /Show span: payment-service/ }).first().click();
  await expect(page).toHaveURL(new RegExp(`span=${payment}`));
  await expect(page.getByRole('complementary', { name: 'Span details' })).toBeVisible();

  // the map: both calls, example traces for one of them, the table view, and a service leads to its traces
  await page.getByRole('link', { name: 'Map' }).click();
  const graph = page.getByRole('group', { name: 'Services and the calls between them' });
  await expect(graph.getByRole('button', { name: /api-gateway calls order-service/ })).toBeVisible();
  const edge = graph.getByRole('button', { name: /order-service calls payment-service/ });
  await expect(edge).toContainText('1 call');
  await edge.focus();
  await page.keyboard.press('Enter');
  const examples = page.getByRole('region', { name: 'order-service to payment-service' });
  await expect(examples.getByText('Failing')).toBeVisible();
  await expect(examples.getByRole('link', { name: 'POST /checkout' })).toHaveAttribute('href', new RegExp(traceId));
  await page.getByRole('button', { name: 'Table' }).click();
  await expect(page).toHaveURL(/view=table/);
  await expect(page.getByRole('table', { name: 'Calls between services' }).getByRole('row')).toHaveCount(3);
  await page.getByRole('button', { name: 'Map' }).click();
  await graph.getByRole('button', { name: /^payment-service: show its traces/ }).click();
  await expect(page).toHaveURL(/\/traces\?service=payment-service/);

  // a person from another project sees none of it
  const outsider = await newPerson(browser, 'nosy-map');
  await outsider.page.goto(`/p/${projectId}/map`);
  await expect(outsider.page.getByRole('heading', { name: 'We can’t find that page' })).toBeVisible();
  const otherProject = await createProject(outsider.page, 'Quiet shop');
  await outsider.page.goto(`/p/${otherProject}/map`);
  await expect(outsider.page.getByText('No calls between services yet')).toBeVisible();
  await expect(outsider.page.getByText('payment-service')).toHaveCount(0);
  await owner.context.close();
  await outsider.context.close();
});

test('metrics, endpoints and slow queries show the traffic, link to traces, and stay private', async ({ browser, request }) => {
  const owner = await newPerson(browser, 'measurer');
  const page = owner.page;
  const projectId = await createProject(page, 'Measured shop');
  const key = await createIngestKey(page, projectId);
  const spans: SpanSpec[] = [];
  let slowTrace = '';
  for (let i = 0; i < 6; i++) {
    const traceId = hex(16);
    const root = hex(8);
    const failing = i % 2 === 0;
    if (i === 0) slowTrace = traceId;
    spans.push({ traceId, spanId: root, service: 'web', name: 'POST /checkout', startMsAgo: 60_000 - i * 1000, durationMs: 800 + i * 10, ...(failing ? { error: 'card declined' } : {}) });
    spans.push({
      traceId, spanId: hex(8), parentSpanId: root, service: 'web', name: 'query', kind: 3, startMsAgo: 60_000 - i * 1000, durationMs: 300 + i,
      attributes: { 'db.system': 'postgresql', 'db.statement': `SELECT * FROM orders WHERE email = 'secret-person-${i}@example.test' AND id = ${7000 + i}` },
    });
    spans.push({ traceId: hex(16), spanId: hex(8), service: 'web', name: 'GET /health', startMsAgo: 59_000 - i * 1000, durationMs: 5 });
  }
  await sendSpans(request, key, spans);

  await page.goto(`/p/${projectId}/metrics`);
  await expect(page.getByRole('heading', { name: 'Metrics' })).toBeVisible();
  await expect(page.getByText('Requests over time')).toBeVisible();
  await expect(page.getByText('3 failed (25%)')).toBeVisible();   // 3 of the 12 requests
  await page.getByRole('button', { name: 'Show as table' }).first().click();
  await expect(page.getByRole('table', { name: 'Requests over time' })).toBeVisible();

  await page.getByRole('link', { name: 'Endpoints' }).click();
  const table = page.getByRole('table', { name: 'Endpoints' });
  await expect(table.getByRole('link', { name: 'POST /checkout' })).toBeVisible();
  await expect(table.getByRole('link', { name: 'GET /health' })).toBeVisible();
  await page.getByLabel('Sort by').selectOption('p95');
  await expect(page).toHaveURL(/sort=p95/);
  await expect(table.getByRole('row').nth(1)).toContainText('POST /checkout');
  await table.getByRole('link', { name: 'POST /checkout' }).click();
  await expect(page.getByRole('heading', { name: 'POST /checkout' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Failed requests' })).toBeVisible();
  await page.getByRole('link', { name: 'Open trace' }).first().click();
  await expect(page).toHaveURL(/\/traces\/[0-9a-f]{32}/);

  await page.goto(`/p/${projectId}/slow-queries`);
  await expect(page.getByText('SELECT * FROM orders WHERE email = ? AND id = ?')).toBeVisible();
  await expect(page.getByText('secret-person')).toHaveCount(0);
  await expect(page.getByText('7000')).toHaveCount(0);
  await page.getByRole('link', { name: 'See its trace' }).first().click();
  await expect(page).toHaveURL(/\/traces\/[0-9a-f]{32}\?span=/);
  expect(slowTrace).toHaveLength(32);

  const outsider = await newPerson(browser, 'nosy-metrics');
  await outsider.page.goto(`/p/${projectId}/metrics`);
  await expect(outsider.page.getByRole('heading', { name: 'We can’t find that page' })).toBeVisible();
  const otherProject = await createProject(outsider.page, 'Quiet metrics shop');
  await outsider.page.goto(`/p/${otherProject}/endpoints`);
  await expect(outsider.page.getByText('No endpoints in this period')).toBeVisible();
  await outsider.page.goto(`/p/${otherProject}/slow-queries`);
  await expect(outsider.page.getByText('No database calls in this period')).toBeVisible();
  await expect(outsider.page.getByText('orders')).toHaveCount(0);
  await owner.context.close();
  await outsider.context.close();
});

test('errors are grouped by what went wrong, can be resolved, and come back when they happen again', async ({ browser, request }) => {
  const owner = await newPerson(browser, 'fixer');
  const viewer = await newPerson(browser, 'looker');
  const page = owner.page;
  const projectId = await createProject(page, 'Broken shop');
  const key = await createIngestKey(page, projectId);
  const stack = 'TimeoutError: slow\n    at com.shop.Pay.charge (Pay.java:41)\n    at com.shop.Http.send (Http.java:9)';
  const spans: SpanSpec[] = [];
  const timeouts = [3021, 3150, 4999];
  timeouts.forEach((ms, i) => {
    const traceId = hex(16);
    const root = hex(8);
    spans.push({ traceId, spanId: root, service: 'web', name: 'POST /checkout', startMsAgo: 30_000 - i * 1000, durationMs: 90 });
    spans.push({
      traceId, spanId: hex(8), parentSpanId: root, service: 'payment-service', name: 'POST /charge', startMsAgo: 29_900 - i * 1000, durationMs: ms,
      error: `took ${ms} ms`, exception: { type: 'TimeoutError', message: `payment took ${ms} ms for card 4111111111111111`, stacktrace: stack },
    });
  });
  spans.push({
    traceId: hex(16), spanId: hex(8), service: 'inventory-service', name: 'GET /stock', startMsAgo: 20_000, durationMs: 12,
    error: 'out of stock', exception: { type: 'StockError', message: 'item 4242 is out of stock' },
  });
  await sendSpans(request, key, spans);

  await page.goto(`/p/${projectId}/errors`);
  const table = page.getByRole('table', { name: 'Error groups' });
  await expect(table.getByRole('row')).toHaveCount(3); // header + two groups, not four
  const timeout = table.getByRole('row', { name: /TimeoutError/ });
  await expect(timeout).toContainText('3 times');
  await expect(timeout).toContainText('payment-service');
  await expect(table.getByRole('row', { name: /StockError/ })).toContainText('1 time');
  await expect(page.getByText('4111111111111111')).toHaveCount(0);
  await expect(page.getByText('3021')).toHaveCount(0);

  await timeout.getByRole('link').click();
  await expect(page.getByRole('heading', { name: /TimeoutError/ })).toBeVisible();
  await expect(page.getByText('com.shop.Pay.charge')).toBeVisible();
  await page.getByRole('link', { name: 'Open trace' }).first().click();
  await expect(page).toHaveURL(/\/traces\/[0-9a-f]{32}\?span=/);
  await page.goBack();

  await page.getByRole('button', { name: 'Mark resolved' }).click();
  await expect(page.getByRole('button', { name: 'Mark open' })).toBeVisible();
  await expect(page.getByText('Open → Resolved')).toBeVisible();
  await page.getByRole('link', { name: /All errors/ }).click();
  await expect(page.getByRole('table', { name: 'Error groups' }).getByRole('row', { name: /TimeoutError/ })).toHaveCount(0); // resolved groups leave the open list

  // it fails again
  const again = hex(16);
  await sendSpans(request, key, [
    { traceId: again, spanId: hex(8), service: 'payment-service', name: 'POST /charge', startMsAgo: 0, durationMs: 50, error: 'took 3500 ms', exception: { type: 'TimeoutError', message: 'payment took 3500 ms for card 4111111111111111', stacktrace: stack } },
  ]);
  await page.reload();
  const back = page.getByRole('table', { name: 'Error groups' }).getByRole('row', { name: /TimeoutError/ });
  await expect(back).toContainText('Came back');

  // a person who can only look cannot change it and sees no emails
  await page.goto(`/p/${projectId}/settings`);
  await page.getByLabel('Email address').fill(viewer.email);
  await page.getByRole('button', { name: 'Add person' }).click();
  await expect(page.getByText('Person added')).toBeVisible();
  await viewer.page.goto(`/p/${projectId}/errors`);
  await viewer.page.getByRole('table', { name: 'Error groups' }).getByRole('row', { name: /TimeoutError/ }).getByRole('link').click();
  await expect(viewer.page.getByText('Only admins and owners can change the status.')).toBeVisible();
  await expect(viewer.page.getByRole('button', { name: 'Mark resolved' })).toHaveCount(0);
  await expect(viewer.page.getByRole('main')).not.toContainText(owner.email);

  // someone outside the project sees nothing
  const outsider = await newPerson(browser, 'nosy-errors');
  await outsider.page.goto(`/p/${projectId}/errors`);
  await expect(outsider.page.getByRole('heading', { name: 'We can’t find that page' })).toBeVisible();
  const quiet = await createProject(outsider.page, 'Quiet errors shop');
  await outsider.page.goto(`/p/${quiet}/errors?status=all`);
  await expect(outsider.page.getByText('No errors in this period')).toBeVisible();
  await expect(outsider.page.getByText('TimeoutError')).toHaveCount(0);
  await owner.context.close();
  await viewer.context.close();
  await outsider.context.close();
});

test('the live page updates by itself and stops for people who lose access', async ({ browser, request }) => {
  const owner = await newPerson(browser, 'live-owner');
  const viewer = await newPerson(browser, 'live-viewer');
  const outsider = await newPerson(browser, 'live-outsider');
  const projectId = await createProject(owner.page, 'Live shop');
  const key = await createIngestKey(owner.page, projectId);
  const readKey = await createReadKey(owner.page, projectId);
  await owner.page.getByLabel('Email address').fill(viewer.email);
  await owner.page.getByRole('button', { name: 'Add person' }).click();
  await expect(owner.page.getByText('Person added')).toBeVisible();
  const otherProject = await createProject(outsider.page, 'Someone else');

  await owner.page.goto(`/p/${projectId}/traces`);
  await owner.page.getByRole('link', { name: 'Live' }).click();
  await expect(owner.page.getByRole('heading', { name: 'Live' })).toBeVisible();
  await expect(owner.page.getByTestId('live-state')).toHaveText('Live');
  await viewer.page.goto(`/p/${projectId}/live`);
  await expect(viewer.page.getByTestId('live-state')).toHaveText('Live');
  await outsider.page.goto(`/p/${projectId}/live`);
  await expect(outsider.page.getByRole('heading', { name: 'We can’t find that page' })).toBeVisible();
  await outsider.page.goto(`/p/${otherProject}/live`);
  await expect(outsider.page.getByTestId('live-state')).toHaveText('Live');

  const ok = hex(16);
  const bad = hex(16);
  await sendSpans(request, key, [
    { traceId: ok, spanId: hex(8), service: 'shop-api', name: 'GET /basket', startMsAgo: 500, durationMs: 20 },
    { traceId: bad, spanId: hex(8), service: 'payment-service', name: 'POST /charge', startMsAgo: 400, durationMs: 30, error: 'declined', exception: { type: 'CardDeclined', message: 'card 4111111111111111 declined' } },
  ]);

  // no reload: the numbers and links arrive by themselves
  const tile = (label: string) => owner.page.locator('dt', { hasText: new RegExp(`^${label}$`) }).locator('..');
  await expect(tile('Traces')).toContainText('2', { timeout: 15_000 });
  await expect(tile('Failed calls')).toContainText('1');
  await expect(owner.page.getByRole('link', { name: 'Open trace' })).toHaveCount(2);
  await expect(owner.page.locator(`a[href="/p/${projectId}/traces/${bad}"]`)).toBeVisible();
  await expect(owner.page.getByRole('link', { name: /CardDeclined/ })).toHaveAttribute('href', /\/errors\/detail\?fingerprint=/);
  await expect(owner.page.getByRole('main')).not.toContainText('4111111111111111');
  await expect(viewer.page.locator(`a[href="/p/${projectId}/traces/${ok}"]`)).toBeVisible();

  // the other project's live page saw nothing
  await expect(outsider.page.getByText('Nothing has arrived since you opened this page.')).toBeVisible();
  await expect(outsider.page.locator('dt', { hasText: /^Traces$/ }).locator('..')).toContainText('0');

  // a read key can open the stream; revoking it ends the stream within the check interval
  const keyStream = request.get(`${API}/api/v1/live`, { headers: { Authorization: `Bearer ${readKey}`, Accept: 'text/event-stream' }, timeout: 45_000 });
  await owner.page.waitForTimeout(500);
  await owner.page.goto(`/p/${projectId}/settings`);
  await owner.page.locator('li', { hasText: 'e2e read key' }).getByRole('button', { name: 'Revoke' }).click();
  await owner.page.getByRole('dialog').getByRole('button', { name: 'Revoke' }).click();
  const ended = await keyStream;
  expect(ended.status()).toBe(200);
  expect(await ended.text()).toContain('"reason":"key_revoked"');

  // removing a person stops their live updates, with a reason in words
  await owner.page.locator('li', { hasText: viewer.email }).getByRole('button', { name: 'Remove' }).click();
  await owner.page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(viewer.page.getByTestId('live-state')).toHaveText(/access to this project ended/, { timeout: 20_000 });
  await sendSpans(request, key, [{ traceId: hex(16), spanId: hex(8), service: 'shop-api', name: 'GET /after', startMsAgo: 100, durationMs: 5 }]);
  await viewer.page.waitForTimeout(3_000);
  await expect(viewer.page.getByRole('link', { name: 'Open trace' })).toHaveCount(2);

  await owner.context.close();
  await viewer.context.close();
  await outsider.context.close();
});

test('an owner sets how long data is kept; older data is refused and removed, a viewer cannot change it', async ({ browser, request }) => {
  const DAY = 24 * 3600 * 1000;
  const owner = await newPerson(browser, 'ret-owner');
  const viewer = await newPerson(browser, 'ret-viewer');
  const projectId = await createProject(owner.page, 'Retention shop');
  const key = await createIngestKey(owner.page, projectId);
  await owner.page.getByLabel('Email address').fill(viewer.email);
  await owner.page.getByRole('button', { name: 'Add person' }).click();
  await expect(owner.page.getByText('Person added')).toBeVisible();

  const oldTrace = hex(16);
  const freshTrace = hex(16);
  const nulTrace = hex(16);
  await sendSpans(request, key, [
    { traceId: oldTrace, spanId: hex(8), service: 'shop-api', name: 'GET /old-basket', startMsAgo: 2 * DAY, durationMs: 20 },
    { traceId: freshTrace, spanId: hex(8), service: 'shop-api', name: 'GET /fresh-basket', startMsAgo: 60_000, durationMs: 20 },
    { traceId: nulTrace, spanId: hex(8), service: 'shop-api', name: 'GET /nul\u0000basket', startMsAgo: 30_000, durationMs: 5 },
  ]);

  // the viewer sees the limit but cannot change it
  await viewer.page.goto(`/p/${projectId}/settings`);
  const viewerSection = viewer.page.locator('section', { has: viewer.page.getByRole('heading', { name: 'Data retention' }) });
  await expect(viewerSection.getByText('TraceLens keeps this project’s traces and logs for 7 days.')).toBeVisible();
  await expect(viewerSection.getByText('Only owners can change this.')).toBeVisible();
  await expect(viewerSection.getByLabel('Keep data for')).toHaveCount(0);

  // the owner shortens it (this test server applies a shorter limit at once) after a clear confirmation
  await owner.page.goto(`/p/${projectId}/settings`);
  const section = owner.page.locator('section', { has: owner.page.getByRole('heading', { name: 'Data retention' }) });
  await expect(section.getByText('TraceLens keeps this project’s traces and logs for 7 days.')).toBeVisible();
  await section.getByLabel('Keep data for').selectOption('1');
  await section.getByRole('button', { name: 'Save' }).click();
  const dialog = owner.page.getByRole('dialog');
  await expect(dialog).toContainText('Deleted data can’t be brought back.');
  await dialog.getByRole('button', { name: 'Delete older data', exact: true }).click();
  await expect(section.getByText('TraceLens keeps this project’s traces and logs for 1 day.')).toBeVisible();
  await expect(section.getByText(/Changed from 7 days to 1 day by/)).toBeVisible();

  // data older than the project keeps is refused on arrival, with the reason
  const late = await request.post(`${API}/v1/traces`, {
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    data: { resourceSpans: [{ resource: { attributes: [{ key: 'service.name', value: { stringValue: 'shop-api' } }] }, scopeSpans: [{ spans: [{
      traceId: hex(16), spanId: hex(8), name: 'GET /too-old', kind: 2,
      startTimeUnixNano: (BigInt(Date.now() - 3 * DAY) * 1_000_000n).toString(),
      endTimeUnixNano: (BigInt(Date.now() - 3 * DAY + 5) * 1_000_000n).toString(),
    }] }] }] },
  });
  expect(late.status()).toBe(200);
  expect(await late.text()).toContain('older than this project keeps (1)');

  // the cleanup removes the expired trace whole; the newer ones stay
  const run = await request.post(`${API}/admin/retention/run`, { headers: { 'X-Admin-Token': 'dev-only-admin-token-do-not-use' } });
  expect(run.status(), await run.text()).toBe(200);
  await owner.page.goto(`/p/${projectId}/traces`);
  await expect(owner.page.getByRole('link', { name: /GET \/fresh-basket/ })).toBeVisible();
  await expect(owner.page.getByRole('link', { name: /GET \/nulbasket/ })).toBeVisible();   // KI-2: stored without the NUL
  await owner.page.goto(`/p/${projectId}/traces/${oldTrace}`);
  await expect(owner.page.getByText('It may be older than this project keeps (1 day).')).toBeVisible();
  await owner.page.goto(`/p/${projectId}/settings`);
  await expect(section.getByTestId('retention-last-run')).toContainText(/Last cleanup: (just now|1 min ago)\. 1 trace and 0 logs removed\./);

  await owner.context.close();
  await viewer.context.close();
});

test('an alert rule fires on a new kind of error and a signed message reaches the webhook', async ({ browser, request }) => {
  const got: { headers: IncomingMessage['headers']; body: string }[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => { body += c.toString('utf8'); });
    req.on('end', () => { got.push({ headers: req.headers, body }); res.statusCode = 200; res.end(); });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const adminToken = { 'X-Admin-Token': 'dev-only-admin-token-do-not-use' };
  const tick = async () => {
    const r = await request.post(`${API}/admin/alerts/evaluate`, { headers: adminToken });
    expect([200, 409]).toContain(r.status());   // 409: the scheduled round was running at that moment
    await request.post(`${API}/admin/alerts/deliver`, { headers: adminToken });
  };

  const owner = await newPerson(browser, 'alert-owner');
  const projectId = await createProject(owner.page, 'Alerting shop');
  const key = await createIngestKey(owner.page, projectId);
  await sendSpans(request, key, [{ traceId: hex(16), spanId: hex(8), service: 'shop-api', name: 'GET /old', startMsAgo: 60_000, durationMs: 5, error: 'old', exception: { type: 'OldError', message: 'an error from before' } }]);

  await owner.page.goto(`/p/${projectId}/traces`);
  await owner.page.getByRole('link', { name: 'Alerts' }).click();
  await expect(owner.page.getByRole('heading', { name: 'Alerts', level: 1 })).toBeVisible();
  await expect(owner.page.getByTestId('none-firing')).toHaveText('Nothing is firing.');

  const channelForm = owner.page.getByRole('form', { name: 'Add channel' });
  await channelForm.getByLabel('Name').fill('Local hook');
  await channelForm.getByLabel('Type').selectOption('webhook');
  await channelForm.getByLabel('Address').fill(`http://127.0.0.1:${port}/hook`);
  await channelForm.getByRole('button', { name: 'Add channel' }).click();
  const secret = (await owner.page.getByTestId('shown-once').textContent()) ?? '';
  expect(secret).toMatch(/^whsec_/);
  await owner.page.getByRole('dialog').getByRole('button', { name: /done|saved/i }).click();
  await expect(owner.page.getByTestId('channel')).toContainText('Nothing sent yet');

  await owner.page.getByRole('button', { name: 'New rule' }).click();
  const ruleForm = owner.page.getByRole('form', { name: 'New rule' });
  await ruleForm.getByLabel('Name').fill('New errors');
  await ruleForm.getByLabel('Fire when').selectOption('new_error_group');
  await ruleForm.getByRole('button', { name: 'Save rule' }).click();
  await expect(owner.page.getByTestId('rule')).toContainText('A new kind of error in the whole project');
  await tick();   // learns the errors that already exist: nothing fires

  await sendSpans(request, key, [{ traceId: hex(16), spanId: hex(8), service: 'payment-service', name: 'POST /charge', startMsAgo: 1_000, durationMs: 5, error: 'declined', exception: { type: 'CardDeclined', message: 'card 4111111111111111 declined for jane@private.test' } }]);
  // received times are read 15 seconds behind, so keep checking for a short while
  await expect.poll(async () => { await tick(); return got.length; }, { timeout: 60_000, intervals: [3_000] }).toBeGreaterThan(0);

  const msg = got[0]!;
  const ts = String(msg.headers['x-tracelens-timestamp']);
  const expected = 'sha256=' + createHmac('sha256', secret).update(`${ts}.${msg.body}`).digest('hex');
  expect(msg.headers['x-tracelens-signature']).toBe(expected);
  const payload = JSON.parse(msg.body) as { type: string; errorGroups: number; link: string };
  expect(payload.type).toBe('alert.firing');
  expect(payload.errorGroups).toBe(1);
  expect(payload.link).toBe(`http://localhost:5173/p/${projectId}/alerts`);
  expect(msg.body).not.toContain('4111111111111111');
  expect(msg.body).not.toContain('private.test');
  expect(msg.body).not.toContain('CardDeclined');

  await owner.page.reload();
  await expect(owner.page.getByRole('link', { name: 'Alerts, 1 firing' })).toBeVisible();
  const card = owner.page.getByTestId('alert-card').first();
  await expect(card).toContainText('1 new kind of error');
  await card.getByRole('link', { name: /Open error/ }).click();
  await expect(owner.page).toHaveURL(/\/errors\/detail\?fingerprint=/);
  await expect(owner.page.getByRole('main')).toContainText('CardDeclined');

  server.close();
  await owner.context.close();
});

test('a deploy script reports a release, a new service.version is noticed, and both show with markers', async ({ browser, request }) => {
  const owner = await newPerson(browser, 'deploy-owner');
  const projectId = await createProject(owner.page, 'Deploying shop');
  const key = await createIngestKey(owner.page, projectId);
  const auth = { Authorization: `Bearer ${key}` };

  await sendSpans(request, key, [{ traceId: hex(16), spanId: hex(8), service: 'checkout', name: 'POST /pay', startMsAgo: 120_000, durationMs: 40 }]);
  const reported = await request.post(`${API}/v1/deployments`, { headers: auth, data: {
    service: 'checkout', version: 'v1.4.2', environment: 'production', commit: '9f2c1ab', url: 'https://example.com/releases/v1.4.2',
    time: new Date(Date.now() - 60_000).toISOString(),
  } });
  expect(reported.status(), await reported.text()).toBe(201);
  expect((await request.post(`${API}/v1/deployments`, { headers: auth, data: { service: 'checkout', version: 'v1.4.2' } })).status()).toBe(200);
  await sendSpans(request, key, [{ traceId: hex(16), spanId: hex(8), service: 'checkout', name: 'POST /pay', startMsAgo: 30_000, durationMs: 900, error: 'slow' }]);

  // a version noticed in telemetry, with no report
  const now = Date.now();
  const detected = await request.post(`${API}/v1/traces`, { headers: { ...auth, 'Content-Type': 'application/json' }, data: { resourceSpans: [{
    resource: { attributes: [{ key: 'service.name', value: { stringValue: 'cart' } }, { key: 'service.version', value: { stringValue: '2.0.0' } }] },
    scopeSpans: [{ spans: [{ traceId: hex(16), spanId: hex(8), name: 'GET /cart', kind: 2,
      startTimeUnixNano: (BigInt(now - 20_000) * 1_000_000n).toString(), endTimeUnixNano: (BigInt(now - 19_990) * 1_000_000n).toString() }] }],
  }] } });
  expect(detected.status()).toBe(200);

  await owner.page.goto(`/p/${projectId}/traces`);
  await owner.page.getByRole('link', { name: 'Deployments' }).click();
  await expect(owner.page.getByRole('heading', { name: 'Deployments', level: 1 })).toBeVisible();
  const rows = owner.page.getByTestId('deployment');
  await expect(rows).toHaveCount(2);
  const checkout = rows.filter({ hasText: 'v1.4.2' });
  await expect(checkout).toContainText('production');
  await expect(checkout).toContainText('commit 9f2c1ab');
  await expect(checkout.getByRole('link', { name: 'Release notes' })).toHaveAttribute('href', 'https://example.com/releases/v1.4.2');
  await expect(checkout.getByTestId('impact')).toContainText('Error rate went from 0 % to 100 %');
  await expect(rows.filter({ hasText: '2.0.0' })).toContainText('Noticed in telemetry');

  await owner.page.goto(`/p/${projectId}/metrics`);
  await expect(owner.page.getByTestId('chart-marker').first()).toBeVisible();
  await expect(owner.page.getByTestId('chart-markers').first()).toContainText('checkout v1.4.2');
  await expect(owner.page.getByTestId('chart-markers').first()).toContainText('cart 2.0.0');
  await owner.context.close();
});

test('a service that was calm for hours and is now slow and failing shows as unusual, with its usual numbers', async ({ browser, request }) => {
  test.setTimeout(240_000);
  const owner = await newPerson(browser, 'unusual-owner');
  const projectId = await createProject(owner.page, 'Unusual shop');
  const key = await createIngestKey(owner.page, projectId);
  const FIVE = 5 * 60_000;
  const now = Date.now();
  const newest = Math.floor((now - 60_000) / FIVE) * FIVE - FIVE;   // the newest complete 5-minute period
  const at = (periodStart: number, offsetMs: number) => now - (periodStart + offsetMs);
  const calm: SpanSpec[] = [];
  for (let i = 2; i <= 97; i++) {   // 8 hours before it: 6 requests every 5 minutes, p95 100 to 120 ms
    const start = newest - i * FIVE;
    for (let j = 0; j < 6; j++) calm.push({ traceId: hex(16), spanId: hex(8), service: 'payments', name: 'POST /charge', startMsAgo: at(start, 30_000 + j * 1000), durationMs: 100 + (i % 5) * 5 });
  }
  for (let k = 0; k < calm.length; k += 200) await sendSpans(request, key, calm.slice(k, k + 200));
  const bad: SpanSpec[] = [];
  for (let j = 0; j < 40; j++) bad.push({ traceId: hex(16), spanId: hex(8), service: 'payments', name: 'POST /charge', startMsAgo: at(newest, 20_000 + j * 1000), durationMs: 1500, ...(j < 16 ? { error: 'declined' } : {}) });
  await sendSpans(request, key, bad);
  await sendSpans(request, key, [{ traceId: hex(16), spanId: hex(8), service: 'fresh', name: 'GET /', startMsAgo: 2 * 3_600_000, durationMs: 10 }]);

  await owner.page.goto(`/p/${projectId}/traces`);
  await owner.page.getByRole('link', { name: 'Unusual', exact: true }).click();
  await expect(owner.page.getByRole('heading', { name: 'Unusual activity', level: 1 })).toBeVisible();
  // listed under "Unusual now" while it is the newest period, then under "Unusual in the last 7 days"
  const history = owner.page.locator('main');
  // checked every 10 s here (first look about 45 s after start-up)
  await expect(async () => {
    await owner.page.reload();
    await expect(history.getByTestId('anomaly').first()).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 150_000, intervals: [5000] });
  const p95 = history.getByTestId('anomaly').filter({ hasText: 'payments POST /charge' }).filter({ hasText: 'p95 is 1.5 s' });
  await expect(p95.getByTestId('anomaly-sentence')).toHaveText('p95 is 1.5 s; usually 110 ms (most 5-minute periods between 100 ms and 120 ms) over the last 24 hours.');
  await expect(history.getByTestId('anomaly').filter({ hasText: 'Error rate is 40 %; usually 0 %' }).first()).toBeVisible();

  await owner.page.getByLabel('Service', { exact: true }).selectOption('payments');
  await expect(owner.page.getByTestId('series-panel').getByRole('figure').first()).toBeVisible();
  await owner.page.getByLabel('Service', { exact: true }).selectOption('fresh');
  await expect(owner.page.getByTestId('not-enough')).toContainText('Not enough history yet. TraceLens needs 6 hours of requests for fresh');
  await owner.context.close();
});

test('a service failing one request in ten gets a low health score with its reasons', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const owner = await newPerson(browser, 'health-owner');
  const projectId = await createProject(owner.page, 'Health shop');
  const key = await createIngestKey(owner.page, projectId);
  const spans: SpanSpec[] = [];
  for (let j = 0; j < 30; j++) spans.push({ traceId: hex(16), spanId: hex(8), service: 'orders', name: 'POST /order', startMsAgo: 9 * 60_000 - j * 4000, durationMs: 80, ...(j < 3 ? { error: 'out of stock' } : {}) });
  await sendSpans(request, key, spans);

  await owner.page.goto(`/p/${projectId}/traces`);
  await owner.page.getByRole('link', { name: 'Health', exact: true }).click();
  await expect(owner.page.getByRole('heading', { name: 'Health', level: 1 })).toBeVisible();
  const card = owner.page.getByTestId('health-card').filter({ hasText: 'orders' });
  await expect(async () => {
    await owner.page.reload();
    await expect(card).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 120_000, intervals: [5000] });
  await expect(card.getByTestId('health-label')).toHaveText('Unhealthy');
  await expect(card.getByTestId('health-score')).toHaveText('55');
  await expect(card.getByTestId('health-reasons')).toContainText('Error rate 10 %−40');
  await expect(card.getByTestId('health-reasons')).toContainText('p95 80 ms; no usual yet');
  await expect(card.getByTestId('health-reasons')).toContainText('1 new kind of error in the last hour−5');
  await owner.context.close();
});

test('a new kind of error opens an incident tied to the deployment just before, which an owner acknowledges, notes and resolves', async ({ browser, request }) => {
  const adminToken = { 'X-Admin-Token': 'dev-only-admin-token-do-not-use' };
  const tick = async () => {
    const r = await request.post(`${API}/admin/alerts/evaluate`, { headers: adminToken });
    expect([200, 409]).toContain(r.status());
  };
  const owner = await newPerson(browser, 'incident-owner');
  const projectId = await createProject(owner.page, 'Incident shop');
  const key = await createIngestKey(owner.page, projectId);
  await sendSpans(request, key, [{ traceId: hex(16), spanId: hex(8), service: 'payment-service', name: 'GET /old', startMsAgo: 60_000, durationMs: 5, error: 'old', exception: { type: 'OldError', message: 'from before' } }]);

  await owner.page.goto(`/p/${projectId}/alerts`);
  await owner.page.getByRole('button', { name: 'New rule' }).click();
  const ruleForm = owner.page.getByRole('form', { name: 'New rule' });
  await ruleForm.getByLabel('Name').fill('New payment errors');
  await ruleForm.getByLabel('Fire when').selectOption('new_error_group');
  await ruleForm.getByLabel('Service').fill('payment-service');
  await ruleForm.getByRole('button', { name: 'Save rule' }).click();
  await expect(owner.page.getByTestId('rule')).toContainText('New payment errors');
  await tick();   // learns the errors that already exist

  const deployed = await request.post(`${API}/v1/deployments`, { headers: { Authorization: `Bearer ${key}` }, data: {
    service: 'payment-service', version: 'v2.0.1', environment: 'production', time: new Date(Date.now() - 3 * 60_000).toISOString(),
  } });
  expect(deployed.status()).toBe(201);
  await sendSpans(request, key, [{ traceId: hex(16), spanId: hex(8), service: 'payment-service', name: 'POST /charge', startMsAgo: 1_000, durationMs: 5, error: 'declined', exception: { type: 'CardDeclined', message: 'declined' } }]);

  await owner.page.getByRole('link', { name: 'Incidents', exact: true }).click();
  await expect(owner.page.getByRole('heading', { name: 'Incidents', level: 1 })).toBeVisible();
  const row = owner.page.getByTestId('incident').first();
  // received times are read 15 seconds behind, so keep checking for a short while
  await expect(async () => {
    await tick();
    await owner.page.reload();
    await expect(row).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 60_000, intervals: [3000] });
  await expect(row).toContainText('Open');
  await expect(row.getByTestId('after-deployment')).toHaveText('Started 3 minutes after deployment v2.0.1');
  await row.getByRole('link', { name: 'payment-service: New payment errors' }).click();

  await expect(owner.page.getByRole('heading', { name: 'payment-service: New payment errors', level: 1 })).toBeVisible();
  const events = owner.page.getByTestId('timeline-event');
  await expect(events.nth(0)).toContainText('Deployment: payment-service v2.0.1 to production');
  await expect(events.nth(1)).toContainText('Incident opened');
  await expect(events.nth(2)).toContainText('Alert “New payment errors” fired: 1 new kind of error');
  await owner.page.getByRole('button', { name: 'Acknowledge' }).click();
  await expect(owner.page.getByTestId('incident-status')).toHaveText('Acknowledged');
  await owner.page.getByRole('textbox', { name: 'Add a note' }).fill('Rolling back <b>now</b>');
  await owner.page.getByRole('button', { name: 'Add note' }).click();
  await expect(owner.page.getByTestId('note')).toHaveText('Rolling back <b>now</b>');
  await owner.page.getByRole('button', { name: 'Resolve' }).click();
  await owner.page.getByRole('dialog').getByRole('button', { name: 'Resolve' }).click();
  await expect(owner.page.getByTestId('incident-status')).toHaveText('Resolved');
  await expect(events.last()).toContainText(`Resolved by ${owner.email}`);

  await owner.page.goto(`/p/${projectId}/alerts`);
  await expect(owner.page.getByRole('link', { name: 'Part of incident #1' })).toBeVisible();
  await owner.context.close();
});
