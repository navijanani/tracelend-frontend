import { DEFAULT_FILTERS, activeFilterCount, filtersToParams, parseFilters, toApiQuery, type Filters } from '../src/lib/filters';

const parse = (qs: string) => parseFilters(new URLSearchParams(qs));

describe('filters in the address bar', () => {
  it('starts from the default: last hour, newest first', () => {
    expect(parse('')).toEqual({ range: '1h', sort: 'start' });
    expect(filtersToParams(DEFAULT_FILTERS).toString()).toBe('');
  });

  it('survives a round trip', () => {
    const f: Filters = {
      range: '24h',
      sort: 'duration',
      service: 'order-service',
      endpoint: 'POST /orders',
      status: 'error',
      rootStatus: 'unset',
      minMs: 10,
      maxMs: 500,
      httpStatus: 503,
      completeness: 'partial',
      roots: 'multiple',
    };
    expect(parse(filtersToParams(f).toString())).toEqual(f);
  });

  it('keeps a custom range', () => {
    const f: Filters = { range: 'custom', from: '2026-11-09T10:00:00.000Z', to: '2026-11-09T11:00:00.000Z', sort: 'start' };
    expect(parse(filtersToParams(f).toString())).toEqual(f);
  });

  it.each([
    'range=99y',
    'status=maybe',
    'sort=sideways',
    'minMs=-5',
    'minMs=abc',
    'http=99',
    'http=700',
    'trace=not-a-trace-id',
    'completeness=half',
    'from=garbage&to=garbage',
    'service=',
    `service=${'x'.repeat(300)}`,
  ])('ignores the bad value in %s', (qs) => {
    const f = parse(qs);
    expect(f.range).toBe('1h');
    expect(f.service).toBeUndefined();
    expect(f.status).toBeUndefined();
    expect(f.minMs).toBeUndefined();
    expect(f.httpStatus).toBeUndefined();
    expect(f.traceId).toBeUndefined();
    expect(f.completeness).toBeUndefined();
  });

  it('drops a maximum that is below the minimum', () => {
    const f = parse('minMs=100&maxMs=50');
    expect(f.minMs).toBe(100);
    expect(f.maxMs).toBeUndefined();
  });

  it('counts active filters but not range or sort', () => {
    expect(activeFilterCount({ range: '6h', sort: 'duration' })).toBe(0);
    expect(activeFilterCount({ range: '1h', sort: 'start', service: 'a', status: 'ok', minMs: 0 })).toBe(3);
  });
});

describe('the query sent to the API', () => {
  const anchor = Date.parse('2026-11-09T12:00:00.000Z');

  it('ends relative ranges at the anchor so one search keeps one window', () => {
    const q = toApiQuery({ range: '6h', sort: 'start' }, anchor);
    expect(q.get('to')).toBe('2026-11-09T12:00:00.000Z');
    expect(q.get('from')).toBe('2026-11-09T06:00:00.000Z');
    expect(q.get('limit')).toBe('50');
  });

  it('translates every filter to the API name', () => {
    const q = toApiQuery(
      { range: '1h', sort: 'duration', service: 's', endpoint: 'e', status: 'error', rootStatus: 'ok', minMs: 5, maxMs: 9, httpStatus: 500, traceId: 'a'.repeat(32), completeness: 'complete', roots: 'single' },
      anchor,
      'CURSOR',
    );
    expect(Object.fromEntries(q)).toMatchObject({
      sort: 'duration', service: 's', endpoint: 'e', status: 'error', rootStatus: 'ok', minDurationMs: '5', maxDurationMs: '9',
      httpStatus: '500', traceId: 'a'.repeat(32), partial: 'false', multipleRoots: 'false', cursor: 'CURSOR',
    });
  });

  it('uses the custom range as given', () => {
    const q = toApiQuery({ range: 'custom', from: '2026-11-08T00:00:00Z', to: '2026-11-09T00:00:00Z', sort: 'start' }, anchor);
    expect(q.get('from')).toBe('2026-11-08T00:00:00.000Z');
    expect(q.get('to')).toBe('2026-11-09T00:00:00.000Z');
  });
});
