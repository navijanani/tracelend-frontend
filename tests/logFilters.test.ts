import { describe, expect, it } from 'vitest';
import { activeLogFilterCount, logFiltersToParams, parseLogFilters, toLogApiQuery } from '../src/lib/logFilters';

const parse = (qs: string) => parseLogFilters(new URLSearchParams(qs));

describe('log filters in the address bar', () => {
  it('has sensible defaults', () => {
    expect(parse('')).toEqual({ range: '1h' });
  });

  it('reads every filter', () => {
    const trace = 'ab'.repeat(16);
    expect(parse(`range=24h&service=api&level=warn&q=card%20declined&trace=${trace}`)).toEqual({
      range: '24h', service: 'api', level: 'warn', q: 'card declined', traceId: trace,
    });
  });

  it('ignores anything invalid instead of trusting it', () => {
    expect(parse('range=forever&level=loud&trace=nothex&service=' + 'x'.repeat(300))).toEqual({ range: '1h' });
    expect(parse('q=' + 'a'.repeat(201))).toEqual({ range: '1h' });
    expect(parse('q=%20%20')).toEqual({ range: '1h' });
  });

  it('keeps spaces and special characters in the search text', () => {
    expect(parse('q=%20100%25%20full%20').q).toBe(' 100% full ');
    const round = parseLogFilters(logFiltersToParams({ range: '1h', q: 'a b%_\\' }));
    expect(round.q).toBe('a b%_\\');
  });

  it('writes only what differs from the defaults', () => {
    expect(logFiltersToParams({ range: '1h' }).toString()).toBe('');
    expect(logFiltersToParams({ range: '6h', level: 'error' }).toString()).toBe('range=6h&level=error');
  });

  it('builds the API query with one fixed window', () => {
    const anchor = Date.parse('2026-11-09T12:00:00Z');
    const q = toLogApiQuery({ range: '1h', service: 'api', level: 'error', q: 'x', traceId: 'ab'.repeat(16) }, anchor, 'cur');
    expect(q.get('from')).toBe('2026-11-09T11:00:00.000Z');
    expect(q.get('to')).toBe('2026-11-09T12:00:00.000Z');
    expect(q.get('minSeverity')).toBe('error');
    expect(q.get('service')).toBe('api');
    expect(q.get('q')).toBe('x');
    expect(q.get('traceId')).toBe('ab'.repeat(16));
    expect(q.get('cursor')).toBe('cur');
    expect(q.get('limit')).toBe('100');
  });

  it('counts active filters but not the time range', () => {
    expect(activeLogFilterCount({ range: '7d' })).toBe(0);
    expect(activeLogFilterCount({ range: '1h', service: 'a', q: 'b' })).toBe(2);
  });
});
