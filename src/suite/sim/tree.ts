import type { P3, VesselDef } from '../content/anatomy';

/** The vessel tree the suite navigates: vessels resampled into evenly spaced nodes with one flat index. */

export type V3 = [number, number, number];

export const sub = (a: P3, b: P3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a: P3): number => Math.sqrt(dot(a, a));
export const mad = (a: P3, b: P3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const cross = (a: P3, b: P3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const unit = (a: P3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

export interface Vessel {
  readonly def: VesselDef;
  readonly index: number;
  /** Flat index of node 0; node i is start + i. */
  readonly start: number;
  readonly count: number;
  readonly spacing: number;
  /** Flat node on the parent that this vessel leaves from, or -1. */
  readonly root: number;
  readonly flow: 1 | -1;
}

export interface Tree {
  readonly vessels: Vessel[];
  readonly byId: ReadonlyMap<string, Vessel>;
  readonly pos: V3[];
  /** Healthy lumen radius, and the current one (stenosis, clot, spasm), mm. */
  readonly r0: Float64Array;
  readonly r: Float64Array;
  /** 1 open, 0 occluded (embolized or clotted): scales flow and stops devices when closed by an embolic. */
  readonly open: Float64Array;
  /** 1 where an embolic or a deployed device blocks passage. */
  readonly plug: Uint8Array;
  readonly owner: Int32Array;
  /** Children that leave from a flat node. */
  readonly kids: ReadonlyMap<number, readonly Vessel[]>;
}

const SPACING = 3;

function catmull(points: readonly P3[], ds: readonly number[]): { p: V3; d: number }[] {
  const out: { p: V3; d: number }[] = [];
  const at = (i: number): P3 => points[clamp(i, 0, points.length - 1)] ?? [0, 0, 0];
  for (let k = 0; k + 1 < points.length; k += 1) {
    const [a, b, c, e] = [at(k - 1), at(k), at(k + 1), at(k + 2)];
    for (let s = 0; s < 24; s += 1) {
      const t = s / 24;
      const f = (i: 0 | 1 | 2) =>
        0.5 *
        (2 * b[i] +
          (c[i] - a[i]) * t +
          (2 * a[i] - 5 * b[i] + 4 * c[i] - e[i]) * t * t +
          (3 * b[i] - a[i] - 3 * c[i] + e[i]) * t * t * t);
      out.push({ p: [f(0), f(1), f(2)], d: (ds[k] ?? 1) * (1 - t) + (ds[k + 1] ?? 1) * t });
    }
  }
  out.push({ p: [...at(points.length - 1)], d: ds[points.length - 1] ?? 1 });
  return out;
}

function resample(fine: { p: V3; d: number }[]): { p: V3; d: number }[] {
  const arc = [0];
  for (let i = 1; i < fine.length; i += 1)
    arc.push((arc[i - 1] ?? 0) + len(sub(fine[i]?.p ?? [0, 0, 0], fine[i - 1]?.p ?? [0, 0, 0])));
  const total = arc[arc.length - 1] ?? 0;
  const n = Math.max(2, Math.round(total / SPACING));
  const out: { p: V3; d: number }[] = [];
  let k = 0;
  for (let i = 0; i <= n; i += 1) {
    const s = (total * i) / n;
    while (k + 2 < arc.length && (arc[k + 1] ?? 0) < s) k += 1;
    const a = fine[k];
    const b = fine[k + 1];
    if (!a || !b) continue;
    const t = clamp((s - (arc[k] ?? 0)) / Math.max(1e-9, (arc[k + 1] ?? 0) - (arc[k] ?? 0)), 0, 1);
    out.push({ p: mad(a.p, sub(b.p, a.p), t), d: a.d + (b.d - a.d) * t });
  }
  return out;
}

/** Where one named vessel simply becomes the next, rounds off the corner between the two drawn courses. */
function blend(vessels: readonly Vessel[], pos: V3[], kids: ReadonlyMap<number, readonly Vessel[]>): void {
  const SPAN = 9;
  for (const parent of vessels) {
    const end = parent.start + parent.count - 1;
    const here = pos[end];
    const before = pos[end - 2];
    if (!here || !before) continue;
    const t = unit(sub(here, before));
    const next = [...(kids.get(end) ?? [])]
      .map((k) => ({ k, turn: dot(unit(sub(pos[k.start + 2] ?? here, here)), t) }))
      .sort((a, b) => b.turn - a.turn)[0];
    if (!next || next.turn < 0.35) continue;
    const back = Math.min(SPAN, parent.count - 2);
    const ahead = Math.min(SPAN, next.k.count - 2);
    const chain: number[] = [];
    for (let i = -back; i <= 0; i += 1) chain.push(end + i);
    for (let i = 1; i <= ahead; i += 1) chain.push(next.k.start + i);
    const old = [...here] as V3;
    for (let pass = 0; pass < 30; pass += 1)
      for (let i = 1; i + 1 < chain.length; i += 1) {
        const [a, b, c] = [pos[chain[i - 1] ?? 0], pos[chain[i] ?? 0], pos[chain[i + 1] ?? 0]];
        if (a && b && c) pos[chain[i] ?? 0] = mad(b, mad(mad(a, sub(c, a), 0.5), b, -1), 0.5);
      }
    // Everything that left from the moved corner comes along, fading out over a few nodes.
    const shift = sub(pos[end] ?? here, old);
    for (const kid of kids.get(end) ?? []) {
      pos[kid.start] = [...(pos[end] ?? here)] as V3;
      if (kid === next.k) continue;
      for (let i = 1; i < Math.min(6, kid.count); i += 1)
        pos[kid.start + i] = mad(pos[kid.start + i] ?? here, shift, 1 - i / 6);
    }
    // Branches along the rounded stretch start at its new course.
    for (const n of chain)
      for (const kid of kids.get(n) ?? []) if (n !== end) pos[kid.start] = [...(pos[n] ?? here)] as V3;
  }
}

export function buildTree(defs: readonly VesselDef[]): Tree {
  const vessels: Vessel[] = [];
  const byId = new Map<string, Vessel>();
  const pos: V3[] = [];
  const radii: number[] = [];
  const owner: number[] = [];
  const kids = new Map<number, Vessel[]>();
  const pending = [...defs];
  // Parents first, whatever order the content lists them in.
  while (pending.length > 0) {
    const at = pending.findIndex((d) => d.parent === null || byId.has(d.parent));
    const def = pending[at];
    if (def === undefined) throw new Error(`No parent for ${pending.map((d) => d.id).join(', ')}`);
    pending.splice(at, 1);
    const parent = def.parent === null ? undefined : byId.get(def.parent);
    let root = -1;
    const points = [...def.pts];
    if (parent !== undefined) {
      let best = Infinity;
      for (let i = parent.start; i < parent.start + parent.count; i += 1) {
        const d = len(sub(pos[i] ?? [0, 0, 0], points[0] ?? [0, 0, 0]));
        if (d < best) [best, root] = [d, i];
      }
      if (best > 12) throw new Error(`${def.id} starts ${best.toFixed(0)} mm from ${parent.def.id}`);
      points[0] = pos[root] ?? [0, 0, 0];
      // A branch that starts at its parent's first node really leaves from the grandparent.
      let holder = parent;
      while (root === holder.start && holder.root >= 0) {
        root = holder.root;
        holder = vessels[owner[root] ?? 0] ?? holder;
      }
    }
    const n = points.length - 1;
    const ds = def.ds ?? points.map((_, i) => def.d[0] + ((def.d[1] - def.d[0]) * i) / n);
    const nodes = resample(catmull(points, ds));
    const first = nodes[0];
    const second = nodes[1];
    const vessel: Vessel = {
      def,
      index: vessels.length,
      start: pos.length,
      count: nodes.length,
      spacing: first && second ? len(sub(second.p, first.p)) : SPACING,
      root,
      flow: def.flow ?? 1,
    };
    for (const node of nodes) {
      pos.push(node.p);
      radii.push(node.d / 2);
      owner.push(vessel.index);
    }
    vessels.push(vessel);
    byId.set(def.id, vessel);
    if (root >= 0) kids.set(root, [...(kids.get(root) ?? []), vessel]);
  }
  blend(vessels, pos, kids);
  return {
    vessels,
    byId,
    pos,
    r0: Float64Array.from(radii),
    r: Float64Array.from(radii),
    open: new Float64Array(radii.length).fill(1),
    plug: new Uint8Array(radii.length),
    owner: Int32Array.from(owner),
    kids,
  };
}

export const vesselOf = (tree: Tree, node: number): Vessel => {
  const vessel = tree.vessels[tree.owner[node] ?? 0];
  if (vessel === undefined) throw new Error(`No vessel for node ${node}`);
  return vessel;
};
export const need = (tree: Tree, id: string): Vessel => {
  const vessel = tree.byId.get(id);
  if (vessel === undefined) throw new Error(`No vessel ${id}`);
  return vessel;
};
export const at = (tree: Tree, node: number): V3 => tree.pos[node] ?? [0, 0, 0];
export const nodeAt = (vessel: Vessel, f: number): number =>
  vessel.start + Math.round(clamp(f, 0, 1) * (vessel.count - 1));
export const fraction = (tree: Tree, node: number): number => {
  const vessel = vesselOf(tree, node);
  return (node - vessel.start) / (vessel.count - 1);
};
/** A vessel's first node and its parent's branch node are the same place. */
export const canon = (tree: Tree, node: number): number => {
  const vessel = vesselOf(tree, node);
  return node === vessel.start && vessel.root >= 0 ? vessel.root : node;
};

/** Nodes one step from `node` (canonical), over every vessel that meets there. */
export function neighbors(tree: Tree, node: number): number[] {
  const n = canon(tree, node);
  const vessel = vesselOf(tree, n);
  const out: number[] = [];
  if (n + 1 < vessel.start + vessel.count) out.push(n + 1);
  if (n > vessel.start) out.push(canon(tree, n - 1));
  for (const kid of tree.kids.get(n) ?? []) out.push(kid.start + 1);
  return out;
}

/** The unique path between two nodes of the tree. */
export function pathBetween(tree: Tree, from: number, to: number): number[] {
  const up = (n: number): number[] => {
    const out = [canon(tree, n)];
    for (;;) {
      const last = out[out.length - 1] ?? 0;
      const vessel = vesselOf(tree, last);
      if (last === vessel.start) return out;
      out.push(canon(tree, last - 1));
    }
  };
  const a = up(from);
  const b = up(to);
  const seen = new Map(b.map((n, i) => [n, i]));
  const meet = a.findIndex((n) => seen.has(n));
  const j = seen.get(a[meet] ?? -1) ?? 0;
  return [...a.slice(0, meet + 1), ...b.slice(0, j).reverse()];
}

/** Every vessel fed from beyond `node`, its own vessel included. */
export function downstream(tree: Tree, node: number): Set<string> {
  const out = new Set<string>();
  const visit = (vessel: Vessel, from: number): void => {
    out.add(vessel.def.id);
    for (const kid of tree.vessels)
      if (kid.root >= from && kid.root < vessel.start + vessel.count) visit(kid, kid.start);
  };
  visit(vesselOf(tree, node), node);
  return out;
}
