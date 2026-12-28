/**
 * A small layered layout for the service map: callers on the left, the services they call to the right.
 * No graph library; the same input always gives the same drawing.
 */
export interface LayoutEdge {
  caller: string;
  callee: string;
}

export interface PlacedNode {
  service: string;
  layer: number;
  row: number;
  x: number;
  y: number;
}

export interface PlacedEdge {
  caller: string;
  callee: string;
  /** SVG path from the caller's right side to the callee's left side. */
  path: string;
  /** Where the label sits. */
  labelX: number;
  labelY: number;
  /** True when the call goes back towards an earlier layer (a cycle). */
  backward: boolean;
}

export interface Layout {
  nodes: PlacedNode[];
  edges: PlacedEdge[];
  width: number;
  height: number;
  hasCycle: boolean;
}

export const NODE_W = 176;
export const NODE_H = 64;
const GAP_X = 180;
const GAP_Y = 36;
const PAD = 24;

/** Layer of every service: the longest chain of callers above it, ignoring calls that point back (cycles). */
export function assignLayers(services: string[], edges: LayoutEdge[]): { layers: Map<string, number>; back: Set<string> } {
  const out = new Map<string, string[]>();
  for (const s of services) out.set(s, []);
  for (const e of edges) out.get(e.caller)?.push(e.callee);
  for (const list of out.values()) list.sort();

  const state = new Map<string, 0 | 1 | 2>(); // 1 = on the current path, 2 = finished
  const back = new Set<string>();
  const key = (a: string, b: string) => `${a}\u0000${b}`;
  const order: string[] = [];
  const visit = (start: string) => {
    // iterative depth-first search: deep chains must not overflow the call stack
    const stack: Array<{ node: string; next: number }> = [{ node: start, next: 0 }];
    state.set(start, 1);
    while (stack.length > 0) {
      const top = stack[stack.length - 1]!;
      const targets = out.get(top.node) ?? [];
      if (top.next < targets.length) {
        const to = targets[top.next++]!;
        const st = state.get(to);
        if (st === 1) back.add(key(top.node, to));
        else if (st === undefined) {
          state.set(to, 1);
          stack.push({ node: to, next: 0 });
        }
      } else {
        state.set(top.node, 2);
        order.push(top.node);
        stack.pop();
      }
    }
  };
  for (const s of [...services].sort()) if (!state.has(s)) visit(s);

  const layers = new Map<string, number>();
  for (const s of services) layers.set(s, 0);
  // reverse finishing order is a topological order of the graph without its back edges
  for (const s of [...order].reverse()) {
    for (const t of out.get(s) ?? []) {
      if (back.has(key(s, t))) continue;
      layers.set(t, Math.max(layers.get(t) ?? 0, (layers.get(s) ?? 0) + 1));
    }
  }
  return { layers, back };
}

export function layoutMap(services: string[], edges: LayoutEdge[]): Layout {
  const names = [...new Set(services)].sort();
  const valid = edges.filter((e) => names.includes(e.caller) && names.includes(e.callee) && e.caller !== e.callee);
  const { layers, back } = assignLayers(names, valid);

  const maxLayer = Math.max(0, ...layers.values());
  const columns: string[][] = Array.from({ length: maxLayer + 1 }, () => []);
  for (const n of names) columns[layers.get(n) ?? 0]!.push(n);

  // A few sweeps ordering each column by the average row of its neighbours cut down crossings; ties keep name order.
  const rowOf = new Map<string, number>();
  columns.forEach((col) => col.forEach((n, i) => rowOf.set(n, i)));
  const neighbours = (n: string, towardsLeft: boolean) =>
    valid.filter((e) => (towardsLeft ? e.callee === n : e.caller === n)).map((e) => (towardsLeft ? e.caller : e.callee));
  for (let sweep = 0; sweep < 4; sweep++) {
    const forward = sweep % 2 === 0;
    const indexes = forward ? columns.map((_, i) => i) : columns.map((_, i) => columns.length - 1 - i);
    for (const c of indexes) {
      const col = columns[c]!;
      const score = (n: string) => {
        const near = neighbours(n, forward).filter((m) => layers.get(m) !== layers.get(n));
        if (near.length === 0) return rowOf.get(n) ?? 0;
        return near.reduce((sum, m) => sum + (rowOf.get(m) ?? 0), 0) / near.length;
      };
      col.sort((a, b) => score(a) - score(b) || a.localeCompare(b));
      col.forEach((n, i) => rowOf.set(n, i));
    }
  }

  const tallest = Math.max(1, ...columns.map((c) => c.length));
  const innerHeight = tallest * NODE_H + (tallest - 1) * GAP_Y;
  const nodes: PlacedNode[] = [];
  columns.forEach((col, layer) => {
    const colHeight = col.length * NODE_H + (col.length - 1) * GAP_Y;
    const top = PAD + (innerHeight - colHeight) / 2;
    col.forEach((service, row) => {
      nodes.push({ service, layer, row, x: PAD + layer * (NODE_W + GAP_X), y: top + row * (NODE_H + GAP_Y) });
    });
  });
  const at = new Map(nodes.map((n) => [n.service, n]));

  // Calls that go back towards an earlier column loop underneath the whole drawing, one lane each, so they never
  // run behind a service that sits between the two.
  const bottom = Math.max(...nodes.map((n) => n.y + NODE_H));
  let lane = 0;
  const placed: PlacedEdge[] = valid.map((e) => {
    const a = at.get(e.caller)!;
    const b = at.get(e.callee)!;
    const isBack = back.has(`${e.caller}\u0000${e.callee}`) || a.layer >= b.layer;
    if (isBack) {
      const low = bottom + 30 + lane * 16;
      lane += 1;
      // out of the caller's right side, along its own lane under everything, and up into the callee from below
      const sx = a.x + NODE_W;
      const sy = a.y + NODE_H / 2;
      const ex = b.x + NODE_W / 2;
      const ey = b.y + NODE_H;
      const mid = (sx + ex) / 2;
      const path = `M ${sx} ${sy} C ${sx + 70} ${sy}, ${sx + 70} ${low}, ${mid} ${low} S ${ex} ${low}, ${ex} ${ey}`;
      return { caller: e.caller, callee: e.callee, path, labelX: (sx + ex) / 2, labelY: low - 4, backward: true };
    }
    // two services calling each other get two lines: bend them to opposite sides
    const bend = e.caller < e.callee ? -8 : 8;
    const x1 = a.x + NODE_W;
    const y1 = a.y + NODE_H / 2 + bend;
    const x2 = b.x;
    const y2 = b.y + NODE_H / 2 + bend;
    const mx = (x1 + x2) / 2;
    const path = `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
    // the middle of the curve, where it is easiest to read
    return { caller: e.caller, callee: e.callee, path, labelX: mx, labelY: (y1 + y2) / 2 - 6, backward: false };
  });

  const hasBack = placed.some((p) => p.backward);
  const width = PAD * 2 + (maxLayer + 1) * NODE_W + maxLayer * GAP_X + (hasBack ? 60 : 0);
  const extra = placed.some((p) => p.backward) ? 30 + lane * 16 : 0;
  return { nodes, edges: placed, width, height: PAD * 2 + innerHeight + extra, hasCycle: placed.some((p) => p.backward) };
}
