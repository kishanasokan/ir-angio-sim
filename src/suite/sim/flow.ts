import { canon, clamp, vesselOf, type Tree, type Vessel } from './tree';

/**
 * Lightweight blood flow and contrast. Resting bed flows add up toward the root, an occlusion scales what passes it,
 * and an injection is worked out once: when contrast reaches each node and how dilute it is. A push stronger than the
 * vessel's own flow runs backward to the parent, which is reflux.
 */

export interface Injection {
  readonly start: number;
  end: number;
  readonly rate: number;
  /** Seconds from the start until contrast reaches a node, and its concentration there (0 to 1). */
  readonly delay: Float32Array;
  readonly amount: Float32Array;
  readonly refluxed: boolean;
}

const bedFlow = (vessel: Vessel, tree: Tree): number => {
  const hasKids = tree.vessels.some((kid) => kid.def.parent === vessel.def.id);
  return vessel.def.q ?? (hasKids ? 0 : 0.35 * vessel.def.d[1] * vessel.def.d[1]);
};

/** Flow at every node, mL/s. */
export function flows(tree: Tree): Float64Array {
  const out = new Float64Array(tree.pos.length);
  const visit = (vessel: Vessel): number => {
    let q = bedFlow(vessel, tree);
    for (let i = vessel.start + vessel.count - 1; i >= vessel.start; i -= 1) {
      for (const kid of tree.kids.get(i) ?? [])
        if (vessel.flow === kid.flow || kid.flow === 1) q += visit(kid);
      q *= tree.open[i] ?? 1;
      out[i] = q;
    }
    // Everything beyond a block sees only what gets through it.
    let pass = 1;
    for (let i = vessel.start; i < vessel.start + vessel.count; i += 1) {
      pass = Math.min(pass, tree.open[i] ?? 1);
      out[i] = Math.min(out[i] ?? 0, (out[vessel.start] ?? 0) + 1e-6, (out[i] ?? 0) * (pass < 1 ? pass : 1));
    }
    return out[vessel.start] ?? 0;
  };
  for (const vessel of tree.vessels) if (vessel.root < 0) visit(vessel);
  // Veins that empty into a root chamber of the other direction still need their own flow.
  for (const vessel of tree.vessels) if (vessel.root >= 0 && (out[vessel.start] ?? 0) === 0) visit(vessel);
  return out;
}

/** Nodes blood reaches next from a node, with the flow direction of each vessel. */
function onward(tree: Tree, node: number): number[] {
  const out: number[] = [];
  const vessel = vesselOf(tree, node);
  if (vessel.flow === 1) {
    if (node + 1 < vessel.start + vessel.count) out.push(node + 1);
  } else if (node > vessel.start) out.push(node - 1);
  else if (vessel.root >= 0) out.push(vessel.root);
  for (const kid of tree.kids.get(node) ?? []) if (kid.flow === 1) out.push(kid.start);
  return out;
}

export function inject(tree: Tree, node: number, rate: number, now: number, wedged = false): Injection {
  const n = tree.pos.length;
  const q = flows(tree);
  const delay = new Float32Array(n).fill(Infinity);
  const amount = new Float32Array(n);
  const area = (i: number) => Math.PI * (tree.r[i] ?? 1) * (tree.r[i] ?? 1);
  const from = canon(tree, node);
  const local = Math.max(0.02, q[node] ?? 0.02);
  const spread = (start: number, time: number, c0: number, boost: number): void => {
    const queue: [number, number, number, number][] = [[start, time, c0, boost]];
    while (queue.length > 0) {
      const [i, t, c, push] = queue.shift() ?? [0, 0, 0, 0];
      if (t >= (delay[i] ?? Infinity) || c < 0.004 || t > 14) continue;
      delay[i] = t;
      amount[i] = c;
      if ((tree.open[i] ?? 1) < 0.03) continue;
      const here = q[i] ?? 0;
      for (const j of onward(tree, i)) {
        const there = q[j] ?? 0;
        // Joining a larger stream dilutes; a push faster than the local flow carries on in proportion.
        const joined =
          vesselOf(tree, j).flow === -1 ? clamp(Math.max(here, push) / Math.max(there, 0.01), 0, 1) : 1;
        const share = there / Math.max(here, 0.01);
        const flow = Math.max(there, push * Math.min(1, share), 0.02);
        queue.push([
          j,
          t + (area(j) * vesselOf(tree, j).spacing) / 1000 / flow,
          c * joined,
          push * Math.min(1, share),
        ]);
      }
    }
  };
  const refluxed = rate > local * 1.05 && !wedged;
  spread(node, 0, clamp(rate / Math.max(local, rate * 0.95), 0, 1), rate);
  if (refluxed) {
    // Back up the vessel against its flow, then into whatever feeds it.
    let vessel = vesselOf(tree, node);
    let t = 0;
    let extra = rate - local;
    const back: [number, number][] = [];
    let i = node;
    for (let k = 0; k < 90 && t < 1.8; k += 1) {
      const next = i + (vessel.flow === 1 ? -1 : 1);
      if (next >= vessel.start + vessel.count) break;
      if (next < vessel.start) {
        if (vessel.root < 0) break;
        // The part that spills into the parent runs on with the parent's own flow, and keeps climbing if it is strong enough.
        const c = clamp(extra / Math.max(0.1, q[vessel.root] ?? 1), 0, 0.9);
        extra -= (q[vessel.root] ?? 1) - (q[vessel.start] ?? 0);
        spread(vessel.root, t, c, extra);
        if (extra <= 0.2) break;
        i = vessel.root;
        vessel = vesselOf(tree, i);
      } else i = next;
      t += (area(i) * vessel.spacing) / 1000 / extra;
      back.push([i, t]);
      for (const kid of tree.kids.get(i) ?? [])
        if (kid.flow === 1 && kid.start !== canon(tree, node)) spread(kid.start, t, 0.9, extra * 0.4);
    }
    for (const [b, tb] of back)
      if (tb < (delay[b] ?? Infinity) || (amount[b] ?? 0) < 0.9) [delay[b], amount[b]] = [tb, 0.95];
  }
  if (from !== node && (delay[from] ?? Infinity) > 0.05)
    [delay[from], amount[from]] = [0.05, amount[node] ?? 0];
  return { start: now, end: Infinity, rate, delay, amount, refluxed };
}

const ease = (x: number): number => {
  const c = clamp(x, 0, 1);
  return c * c * (3 - 2 * c);
};

/** Contrast concentration at a node now, 0 to 1. */
export function concentration(list: readonly Injection[], node: number, now: number): number {
  let c = 0;
  for (const inj of list) {
    const delay = inj.delay[node] ?? Infinity;
    if (delay === Infinity || now < inj.start + delay) continue;
    const rise = 0.12 + 0.2 * delay;
    const wash = 0.35 + 0.6 * delay;
    const up = ease((now - inj.start - delay) / rise);
    const down = inj.end === Infinity ? 1 : 1 - ease((now - inj.end - delay) / wash);
    c = Math.max(c, (inj.amount[node] ?? 0) * up * down);
  }
  return c;
}

/** The tissue stain at a vessel's end: later and longer than the artery. */
export function stain(list: readonly Injection[], node: number, now: number): number {
  let c = 0;
  for (const inj of list) {
    const delay = inj.delay[node] ?? Infinity;
    if (delay === Infinity) continue;
    const t = now - inj.start - delay - 0.5;
    if (t <= 0) continue;
    const length = Math.min(4, Math.min(inj.end, now) - inj.start);
    const down = Math.exp(-Math.max(0, now - Math.min(inj.end, now) - delay) / 5);
    c = Math.max(c, (inj.amount[node] ?? 0) * ease(t / 1.8) * Math.min(1, 0.35 + length / 3) * down);
  }
  return c;
}
