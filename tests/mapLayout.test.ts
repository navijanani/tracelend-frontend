import { assignLayers, layoutMap, NODE_H, NODE_W } from '../src/lib/mapLayout';

const e = (caller: string, callee: string) => ({ caller, callee });

describe('service map layout', () => {
  it('puts callers to the left of what they call', () => {
    const l = layoutMap(['web', 'api', 'db'], [e('web', 'api'), e('api', 'db')]);
    const x = (s: string) => l.nodes.find((n) => n.service === s)!.x;
    expect(x('web')).toBeLessThan(x('api'));
    expect(x('api')).toBeLessThan(x('db'));
    expect(l.hasCycle).toBe(false);
  });

  it('uses the longest chain for the layer', () => {
    const { layers } = assignLayers(['a', 'b', 'c'], [e('a', 'b'), e('b', 'c'), e('a', 'c')]);
    expect(layers.get('c')).toBe(2);
  });

  it('keeps services with no calls, in the first column', () => {
    const l = layoutMap(['solo', 'a', 'b'], [e('a', 'b')]);
    expect(l.nodes).toHaveLength(3);
    expect(l.nodes.find((n) => n.service === 'solo')!.layer).toBe(0);
  });

  it('draws a cycle as two edges and does not hang', () => {
    const l = layoutMap(['a', 'b'], [e('a', 'b'), e('b', 'a')]);
    expect(l.edges).toHaveLength(2);
    expect(l.hasCycle).toBe(true);
    expect(l.edges[0]!.path).not.toBe(l.edges[1]!.path);
    for (const edge of l.edges) expect(edge.path).not.toMatch(/NaN/);
  });

  it('handles a longer cycle and a self reference', () => {
    const l = layoutMap(['a', 'b', 'c'], [e('a', 'b'), e('b', 'c'), e('c', 'a'), e('a', 'a')]);
    expect(l.edges).toHaveLength(3); // the self call is not an edge
    expect(l.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))).toBe(true);
  });

  it('never overlaps two nodes', () => {
    const names = Array.from({ length: 20 }, (_, i) => `svc-${i}`);
    const edges = names.slice(1).map((n, i) => e(names[Math.floor(i / 2)]!, n));
    const l = layoutMap(names, edges);
    for (const a of l.nodes) {
      for (const b of l.nodes) {
        if (a === b) continue;
        const overlap = a.x < b.x + NODE_W && b.x < a.x + NODE_W && a.y < b.y + NODE_H && b.y < a.y + NODE_H;
        expect(overlap).toBe(false);
      }
    }
  });

  it('gives the same drawing for the same input', () => {
    const input = [e('web', 'api'), e('web', 'auth'), e('api', 'db'), e('auth', 'db')];
    expect(layoutMap(['db', 'auth', 'api', 'web'], input)).toEqual(layoutMap(['web', 'api', 'auth', 'db'], input));
  });

  it('copes with a very long chain without overflowing the stack', () => {
    const names = Array.from({ length: 3000 }, (_, i) => `s${i}`);
    const edges = names.slice(1).map((n, i) => e(names[i]!, n));
    const l = layoutMap(names, edges);
    expect(l.nodes.length).toBe(3000);
  });

  it('is empty for nothing', () => {
    const l = layoutMap([], []);
    expect(l.nodes).toEqual([]);
    expect(l.edges).toEqual([]);
  });
});
