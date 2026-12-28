import { SERIES_COUNT, assignServiceColors, hashName } from '../src/lib/colors';

describe('service colors', () => {
  it('gives the same service the same color every time', () => {
    const a = assignServiceColors(['api-gateway', 'order-service', 'payment-service']);
    const b = assignServiceColors(['payment-service', 'api-gateway', 'order-service']);
    expect([...a.entries()].sort()).toEqual([...b.entries()].sort());
  });

  it('never repeats a color inside one trace while slots remain', () => {
    const names = Array.from({ length: SERIES_COUNT }, (_, i) => `service-${i}`);
    const slots = [...assignServiceColors(names).values()];
    expect(new Set(slots).size).toBe(SERIES_COUNT);
  });

  it('reuses colors only after all eight are taken, and still colors every service', () => {
    const names = Array.from({ length: 12 }, (_, i) => `svc-${i}`);
    const map = assignServiceColors(names);
    expect(map.size).toBe(12);
    for (const slot of map.values()) expect(slot).toBeGreaterThanOrEqual(0);
    for (const slot of map.values()) expect(slot).toBeLessThan(SERIES_COUNT);
  });

  it('hashes deterministically', () => {
    expect(hashName('checkout')).toBe(hashName('checkout'));
    expect(hashName('checkout')).not.toBe(hashName('checkouts'));
  });
});
