import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach } from 'vitest';
import { mockApi, ok, projectRoutes, PROJECT, renderApp, span, trace, TRACE, type Route } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const ROOT = 'root0000000000aa';
const CHILD = 'child000000000bb';
const spans = [
  span({ spanId: ROOT, name: 'POST /checkout', statusCode: 'STATUS_CODE_ERROR' }),
  span({ spanId: CHILD, parentSpanId: ROOT, parentStatus: 'linked', depth: 1, serviceName: 'payment-service', name: 'charge', startOffsetNs: 5_000_000, durationNs: 200_000_000, statusCode: 'STATUS_CODE_ERROR' }),
];
const detail = { ...trace({ hasError: true, errorCount: 2 }), missingParentIds: [], cycleCount: 0, groupCount: 1, truncated: false, spans };
const detailRoute: Route = ['GET', /\/traces\/[0-9a-f]{32}$/, () => ok(detail)];

const origin = {
  id: `failure_origin:${CHILD}`,
  rule: 'failure_origin',
  severity: 'problem',
  title: 'The failure most likely started in payment-service: charge',
  explanation: 'payment-service: charge was marked as failed. 1 span above it passed the failure along.',
  confidence: 'high',
  impactNs: null,
  impactPercent: null,
  evidence: [
    { kind: 'span', spanId: CHILD, logId: null, role: 'origin', value: 'status message: card declined' },
    { kind: 'span', spanId: ROOT, logId: null, role: 'passed the failure up', value: 'marked as failed' },
    { kind: 'log', spanId: CHILD, logId: 'l1', role: 'error log', value: 'card declined <b>now</b>' },
  ],
};
const slow = {
  id: 'time_contributor:x', rule: 'time_contributor', severity: 'note', title: 'A large share of the time was spent inside payment-service: charge',
  explanation: '180 ms (75% of the trace) passed in this span itself.', confidence: 'medium', impactNs: 180_000_000, impactPercent: 75,
  evidence: [{ kind: 'span', spanId: CHILD, logId: null, role: 'largest share', value: 'own time 180 ms' }],
};
const diag = (findings: unknown[], partial = false): Route => ['GET', /\/traces\/[0-9a-f]{32}\/diagnostics$/, () =>
  ok({ traceId: TRACE, completeness: partial ? 'partial' : 'complete', partial, findings, summary: { durationNs: 239_000_000, criticalPath: [ROOT, CHILD], selfTimeByService: [] } })];
const open = (extra = '') => renderApp(`/p/${PROJECT}/traces/${TRACE}${extra}`);

describe('findings tab', () => {
  it('shows a count and a danger mark on the tab when there is a problem', async () => {
    mockApi([diag([origin, slow]), detailRoute, ...projectRoutes()]);
    open();
    const tab = await screen.findByRole('tab', { name: /Findings \(2\)/ });
    expect(within(tab).getByText('This trace has a problem finding')).toBeInTheDocument();
  });

  it('has no danger mark when nothing is a problem', async () => {
    mockApi([diag([slow]), detailRoute, ...projectRoutes()]);
    open();
    const tab = await screen.findByRole('tab', { name: /Findings \(1\)/ });
    expect(within(tab).queryByText('This trace has a problem finding')).not.toBeInTheDocument();
  });

  it('shows each finding with its explanation, confidence in words and evidence', async () => {
    mockApi([diag([origin, slow]), detailRoute, ...projectRoutes()]);
    open('?tab=findings');
    const first = (await screen.findByRole('article', { name: /failure most likely started/ }));
    expect(within(first).getByText('Problem')).toBeInTheDocument();
    expect(within(first).getByText('How sure we are: Confident')).toBeInTheDocument();
    expect(within(first).getByText(/1 span above it passed the failure along/)).toBeInTheDocument();
    expect(within(first).getAllByRole('button', { name: /Show span/ })).toHaveLength(2);
    expect(within(first).getAllByRole('button', { name: /Show log/ })).toHaveLength(1);
    const second = screen.getByRole('article', { name: /large share of the time/ });
    expect(within(second).getByText('How sure we are: Fairly sure')).toBeInTheDocument();
    expect(within(second).getByText('About 180 ms, 75% of the trace')).toBeInTheDocument();
  });

  it('shows log excerpts as plain text, never as markup', async () => {
    mockApi([diag([origin]), detailRoute, ...projectRoutes()]);
    const { container } = open('?tab=findings');
    expect(await screen.findByText(/card declined <b>now<\/b>/)).toBeInTheDocument();
    expect(container.querySelector('b')).toBeNull();
  });

  it('jumps to the span from its evidence', async () => {
    mockApi([diag([origin]), detailRoute, ...projectRoutes()]);
    const view = open('?tab=findings');
    const card = await screen.findByRole('article');
    await userEvent.click(within(card).getAllByRole('button', { name: /Show span: payment-service · charge/ })[0]!);
    await waitFor(() => expect(view.where()).toContain(`span=${CHILD}`));
    expect(view.where()).not.toContain('tab=findings');
    expect(await screen.findByRole('complementary', { name: 'Span details' })).toBeInTheDocument();
  });

  it('marks the span where the failure started in the waterfall', async () => {
    mockApi([diag([origin]), detailRoute, ...projectRoutes()]);
    open();
    const tree = await screen.findByRole('tree');
    expect(await within(tree).findByText('Failure most likely started here')).toBeInTheDocument();
    expect(within(tree).getAllByText('Failure most likely started here')).toHaveLength(1);
  });

  it('says so when nothing stood out', async () => {
    mockApi([diag([]), detailRoute, ...projectRoutes()]);
    open('?tab=findings');
    expect(await screen.findByText('Nothing unusual stood out in this trace.')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Findings' })).toBeInTheDocument();
  });

  it('warns that partial data makes findings less certain', async () => {
    mockApi([diag([slow], true), detailRoute, ...projectRoutes()]);
    open('?tab=findings');
    expect(await screen.findByText(/hasn't arrived, so these findings may change/)).toBeInTheDocument();
  });

  it('offers a retry when findings cannot be loaded, and the spans still work', async () => {
    let calls = 0;
    mockApi([
      ['GET', /\/traces\/[0-9a-f]{32}\/diagnostics$/, () => (++calls === 1 ? ok({ code: 13, message: 'x' }, 500) : ok({ traceId: TRACE, completeness: 'complete', partial: false, findings: [], summary: { durationNs: 0, criticalPath: [], selfTimeByService: [] } }))],
      detailRoute,
      ...projectRoutes(),
    ]);
    open('?tab=findings');
    expect(await screen.findByText("We couldn't work out findings for this trace.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Nothing unusual stood out in this trace.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Spans' }));
    expect(await screen.findByRole('tree')).toBeInTheDocument();
  });
});
