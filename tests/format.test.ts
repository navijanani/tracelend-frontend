import { ago, formatDuration, formatUtc, plural } from '../src/lib/format';

describe('formatDuration', () => {
  it.each([
    [0, '0 ns'],
    [850, '850 ns'],
    [1_500, '1.5 µs'],
    [12_340, '12.3 µs'],
    [999_000, '999 µs'],
    [1_000_000, '1 ms'],
    [16_400_000, '16.4 ms'],
    [239_000_000, '239 ms'],
    [1_250_000_000, '1.25 s'],
    [59_000_000_000, '59 s'],
    [60_000_000_000, '1 min'],
    [125_000_000_000, '2 min 5 s'],
  ])('%d ns reads as %s', (ns, text) => {
    expect(formatDuration(ns)).toBe(text);
  });

  it('never shows nonsense for bad input', () => {
    expect(formatDuration(-5)).toBe('–');
    expect(formatDuration(Number.NaN)).toBe('–');
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe('–');
  });
});

describe('formatUtc', () => {
  it('shows the exact UTC instant', () => {
    expect(formatUtc('2026-11-09T15:42:11.123Z')).toBe('2026-11-09 15:42:11.123 UTC');
    expect(formatUtc('nonsense')).toBe('');
  });
});

describe('plural and ago', () => {
  it('uses the right noun', () => {
    expect(plural(1, 'service')).toBe('1 service');
    expect(plural(3, 'service')).toBe('3 services');
    expect(plural(1200, 'span')).toBe('1,200 spans');
  });

  it('describes recency in plain words', () => {
    const now = Date.parse('2026-11-09T12:00:00Z');
    expect(ago(null, now)).toBe('never');
    expect(ago('2026-11-09T11:59:40Z', now)).toBe('just now');
    expect(ago('2026-11-09T11:55:00Z', now)).toBe('5 min ago');
    expect(ago('2026-11-09T09:00:00Z', now)).toBe('3 hours ago');
    expect(ago('2026-11-07T12:00:00Z', now)).toBe('2 days ago');
  });
});
