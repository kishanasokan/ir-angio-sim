import { FEEL, device, type DeviceDef } from '../content/devices';
import {
  at,
  canon,
  clamp,
  cross,
  dot,
  len,
  mad,
  neighbors,
  sub,
  unit,
  vesselOf,
  type Tree,
  type V3,
} from './tree';

/**
 * The lightweight wire and catheter model. Every device lies on one shared route through the vessel tree; the device
 * whose tip leads chooses the way at each branch from its tip curve and rotation. Tortuosity stores slack, a held tip
 * builds resistance until something gives way, and a catheter needs wire support to follow around a corner.
 */

export interface Unit {
  def: DeviceDef;
  /** Tip position along the route, mm from the puncture. */
  depth: number;
  /** Hub and tip rotation, rad; the tip lags the hub around curves. */
  hub: number;
  tip: number;
  slack: number;
  /** Resistance at the hub, 0 to 1 and above. */
  force: number;
}

export interface Corner {
  arc: number;
  angle: number;
}

export interface Nav {
  readonly tree: Tree;
  /** Outermost first; the wire last. */
  units: Unit[];
  route: number[];
  arc: number[];
  /** Transported reference direction at each route node, for rotation angles. */
  frame: V3[];
  /** Total turning up to each route node, rad. */
  turn: number[];
  /** Branches taken: where and how sharply. */
  corners: Corner[];
  /** The ostium the tip has just left, so it does not hook again at once. */
  left: number;
  /** Where the device really lies: x, y, z every STEP mm from the puncture, a little past the leading tip. */
  rod: Float64Array;
  /** Points of `rod` in use. */
  rodCount: number;
}

/** Spacing of the drawn device, mm, and the most points it can have. */
const STEP = 3;
const MOST = 700;

export type NavEvent =
  | { type: 'engaged'; vessel: string }
  | { type: 'gave-way'; unit: number }
  | { type: 'wire-force'; radius: number };

export const makeUnit = (id: string, depth: number): Unit => ({
  def: device(id),
  depth,
  hub: 0,
  tip: 0,
  slack: 0,
  force: 0,
});

export function makeNav(tree: Tree, start: number, second: number, devices: readonly string[]): Nav {
  const nav: Nav = {
    tree,
    units: devices.map((id) => makeUnit(id, FEEL.sheath)),
    route: [],
    arc: [],
    frame: [],
    turn: [],
    corners: [],
    left: -1,
    rod: new Float64Array(MOST * 3),
    rodCount: 0,
  };
  append(nav, canon(tree, start));
  append(nav, canon(tree, second));
  extend(nav, FEEL.sheath, true);
  for (let k = 0; k < 60; k += 1) settle(nav, 1 / 30);
  return nav;
}

const last = <T>(list: readonly T[]): T => list[list.length - 1] as T;

function append(nav: Nav, node: number): void {
  const n = nav.route.length;
  const p = at(nav.tree, node);
  if (n === 0) {
    nav.route.push(node);
    nav.arc.push(0);
    nav.frame.push([0, -1, 0]);
    nav.turn.push(0);
  } else {
    const prev = at(nav.tree, last(nav.route));
    const t = unit(sub(p, prev));
    const before = n > 1 ? unit(sub(prev, at(nav.tree, nav.route[n - 2] ?? 0))) : t;
    const f = last(nav.frame);
    nav.route.push(node);
    nav.arc.push(last(nav.arc) + len(sub(p, prev)));
    let e = mad(f, t, -dot(f, t));
    if (len(e) < 0.05) e = cross(t, [1, 0, 0]);
    nav.frame.push(unit(e));
    nav.turn.push(last(nav.turn) + Math.acos(clamp(dot(t, before), -1, 1)));
  }
}

function trimTo(nav: Nav, count: number): void {
  for (const list of [nav.route, nav.arc, nav.frame, nav.turn]) list.length = Math.max(2, count);
  nav.corners = nav.corners.filter((c) => c.arc < last(nav.arc) - 0.5);
}

export function leader(nav: Nav): Unit {
  // Flush tips: a shaped catheter leads its wire, but a microcatheter system leads with the microwire.
  const tie = nav.units.length > 2 ? -0.5 : 0.5;
  return nav.units.reduce((a, b) => (b.depth > a.depth + tie ? b : a));
}
/** Index of the first route node at or beyond an arc. */
export function indexAt(nav: Nav, arc: number): number {
  let lo = 0;
  let hi = nav.arc.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((nav.arc[mid] ?? 0) < arc) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
export function pointAt(nav: Nav, arc: number): { p: V3; t: V3; i: number; k: number } {
  const i = Math.max(1, indexAt(nav, arc));
  const a = at(nav.tree, nav.route[i - 1] ?? 0);
  const b = at(nav.tree, nav.route[i] ?? 0);
  const a0 = nav.arc[i - 1] ?? 0;
  const k = (arc - a0) / Math.max(1e-6, (nav.arc[i] ?? 0) - a0);
  return { p: mad(a, sub(b, a), k), t: unit(sub(b, a)), i, k };
}
/** The node a tip at `arc` sits at, for "which vessel is the tip in". */
export const nodeOf = (nav: Nav, arc: number): number => nav.route[pointAt(nav, arc).i] ?? 0;

/** The curve that steers now: a wire just out of the catheter takes the catheter's direction. */
function steering(nav: Nav): { bend: number; reach: readonly [number, number]; rot: number; unit: Unit } {
  const lead = leader(nav);
  const outer = nav.units[nav.units.indexOf(lead) - 1];
  if (
    lead.def.role === 'wire' &&
    outer !== undefined &&
    outer.def.role === 'catheter' &&
    lead.depth - outer.depth < 7
  ) {
    return { bend: outer.def.bend, reach: outer.def.reach, rot: outer.tip, unit: outer };
  }
  return { bend: lead.def.bend, reach: lead.def.reach, rot: lead.tip, unit: lead };
}

export function branchDirection(tree: Tree, from: number, next: number): V3 {
  // Look a little way down the branch, past the ostium.
  let prev = from;
  let node = next;
  for (let k = 0; k < 2; k += 1) {
    const vessel = vesselOf(tree, node);
    const ahead = neighbors(tree, node).find((m) => m !== prev && tree.owner[m] === vessel.index);
    if (ahead === undefined) break;
    [prev, node] = [node, ahead];
  }
  return unit(sub(at(tree, node), at(tree, from)));
}

export interface Aim {
  next: number;
  vessel: string;
  name: string;
  dist: number;
  angle: number;
  az: number;
  err: number;
  ok: boolean;
}

/** How each branch at route index `i` lies relative to the tip: take-off angle, azimuth, and whether the tip can take it. */
function options(nav: Nav, i: number): (Aim & { dir: V3; radius: number })[] {
  const { tree } = nav;
  const node = nav.route[i] ?? 0;
  const prev = nav.route[i - 1] ?? -1;
  const t = unit(sub(at(tree, node), at(tree, prev)));
  const f = nav.frame[i] ?? [0, -1, 0];
  const g = cross(t, f);
  const s = steering(nav);
  return neighbors(tree, node)
    .filter((n) => n !== prev && tree.r[n] !== 0)
    .map((next) => {
      const dir = branchDirection(tree, node, next);
      const angle = Math.acos(clamp(dot(dir, t), -1, 1));
      const az = Math.atan2(dot(dir, g), dot(dir, f));
      const err = Math.abs(Math.atan2(Math.sin(az - s.rot), Math.cos(az - s.rot)));
      const vessel = vesselOf(tree, next).def;
      return {
        next,
        vessel: vessel.id,
        name: vessel.name,
        dist: 0,
        angle,
        az,
        err,
        dir,
        radius: tree.r[next] ?? 1,
        ok: err < FEEL.aimTolerance && angle >= s.reach[0] && angle <= s.reach[1],
      };
    });
}

/** The way a tip takes when nothing steers it: nearly straight on, into a vessel of similar size. */
const straightOn = <T extends { angle: number; radius: number }>(
  list: readonly T[],
  here: number,
): T | undefined =>
  list.filter((o) => o.angle < 0.9 && o.radius > 0.55 * here).sort((a, b) => a.angle - b.angle)[0];

function choose(nav: Nav): number | null {
  const i = nav.route.length - 1;
  const list = options(nav, i);
  if (list.length < 2) return list[0]?.next ?? null;
  const here = nav.tree.r[nav.route[i] ?? 0] ?? 1;
  const straight = straightOn(list, here);
  const hooked = list.filter((o) => o !== straight && o.ok).sort((a, b) => a.err - b.err)[0];
  if (hooked && (straight === undefined || hooked.angle > 0.25)) return hooked.next;
  if (straight) return straight.next;
  // A fork: the daughter closest to where the tip points.
  const s = steering(nav);
  const score = (o: (typeof list)[number]) =>
    Math.cos(o.angle) * Math.cos(s.bend) +
    Math.sin(o.angle) * Math.sin(Math.min(s.bend, 1.4)) * Math.cos(o.err);
  return [...list].sort((a, b) => score(b) - score(a))[0]?.next ?? null;
}

function extend(nav: Nav, depth: number, straight = false): void {
  while (last(nav.arc) < depth) {
    const next = straight
      ? (options(nav, nav.route.length - 1).sort((a, b) => a.angle - b.angle)[0]?.next ?? null)
      : choose(nav);
    if (next === null) return;
    take(nav, next);
  }
}
function take(nav: Nav, next: number): void {
  const node = last(nav.route);
  const from = nav.route[nav.route.length - 2] ?? node;
  const angle = Math.acos(
    clamp(
      dot(branchDirection(nav.tree, node, next), unit(sub(at(nav.tree, node), at(nav.tree, from)))),
      -1,
      1,
    ),
  );
  if (nav.tree.owner[next] !== nav.tree.owner[node] || angle > 1)
    nav.corners.push({ arc: last(nav.arc), angle });
  append(nav, next);
}

/** Branches near the leading tip, for the aim dial. */
export function aims(nav: Nav, ahead = 26, behind = 9): Aim[] {
  const lead = leader(nav);
  const s = steering(nav);
  const out: Aim[] = [];
  const probe: Nav = {
    ...nav,
    route: [...nav.route],
    arc: [...nav.arc],
    frame: [...nav.frame],
    turn: [...nav.turn],
    corners: [...nav.corners],
  };
  extend(probe, lead.depth + ahead, true);
  for (let i = Math.max(1, indexAt(probe, lead.depth - behind)); i < probe.route.length; i += 1) {
    const dist = (probe.arc[i] ?? 0) - lead.depth;
    const list = options(probe, i);
    if (list.length < 2) continue;
    const natural = straightOn(list, nav.tree.r[probe.route[i] ?? 0] ?? 1);
    for (const o of list) {
      if (o === natural) continue;
      const err = Math.abs(Math.atan2(Math.sin(o.az - s.rot), Math.cos(o.az - s.rot)));
      out.push({
        next: o.next,
        vessel: o.vessel,
        name: o.name,
        dist,
        angle: o.angle,
        az: o.az,
        err,
        ok: o.ok,
      });
    }
  }
  return out;
}
export const steerAngle = (nav: Nav): { rot: number; curved: boolean } => {
  const s = steering(nav);
  return { rot: s.rot, curved: s.bend > 0 && s.reach[1] > 0 };
};

/** How far a unit's tip may go now: vessel size, blockages, the vessel's end and, for a follower, wire support. */
function limit(nav: Nav, unitIndex: number): { max: number; why: 'end' | 'size' | 'support' | 'free' } {
  const u = nav.units[unitIndex];
  if (!u) return { max: 0, why: 'end' };
  const { tree } = nav;
  const lead = leader(nav);
  const from = indexAt(nav, u.depth);
  for (let i = from; i < nav.route.length && (nav.arc[i] ?? 0) <= u.depth + 12; i += 1) {
    const node = nav.route[i] ?? 0;
    if (tree.plug[node] === 1 || (tree.r[node] ?? 1) * 2 < u.def.od * 0.98)
      return { max: Math.max(0, (nav.arc[i] ?? 0) - 2), why: 'size' };
  }
  if (u !== lead && u.def.role !== 'wire') {
    const support = lead.def.stiff;
    for (const c of nav.corners) {
      if (c.arc < u.depth - 1 || c.arc > u.depth + 4 || c.angle < 0.7) continue;
      const wanted = clamp((c.angle / 1.57) * 22 * (u.def.stiff / support), 6, 60);
      if (lead.depth - c.arc < wanted) return { max: c.arc, why: 'support' };
    }
  }
  return { max: Infinity, why: 'free' };
}

export function push(nav: Nav, unitIndex: number, delta: number, events: NavEvent[]): void {
  const u = nav.units[unitIndex];
  if (!u || delta === 0) return;
  const before = u.depth;
  const wasLead = leader(nav) === u;
  if (delta < 0) {
    const eased = Math.min(u.slack, -delta);
    u.slack -= eased;
    u.depth = Math.max(8, u.depth + delta + eased * 0.8);
  } else {
    const i = indexAt(nav, u.depth);
    const base = FEEL.slackPerRad * (nav.turn[i] ?? 0) * u.def.stiff;
    let move = delta;
    if (u.slack < base) {
      const stored = Math.min(base - u.slack, delta * 0.5);
      u.slack += stored;
      move -= stored;
    }
    // A slippery wire crosses a tight lesion slowly.
    const tight = (nav.tree.r[nav.route[i] ?? 0] ?? 1) < 0.62 * (nav.tree.r0[nav.route[i] ?? 0] ?? 1);
    if (tight) move *= 0.4;
    const target = u.depth + move;
    if (target > last(nav.arc) - 3 && (wasLead || target >= leader(nav).depth)) {
      u.depth = Math.min(target, last(nav.arc));
      extend(nav, target + 3);
      u.depth = before;
    }
    const { max, why } = limit(nav, unitIndex);
    const end = nav.arc[nav.arc.length - 1] ?? 0;
    const allowed = Math.min(max, end);
    if (target <= allowed) {
      u.depth = target;
      u.slack = Math.max(base, u.slack - move * 0.3);
    } else {
      const over = target - Math.max(before, allowed);
      u.depth = Math.max(before, allowed);
      u.slack += over;
      if (u.def.role === 'wire' && u.slack - base > FEEL.giveWay * 0.7)
        events.push({ type: 'wire-force', radius: nav.tree.r[nodeOf(nav, u.depth)] ?? 1 });
      if (u.slack - base > FEEL.giveWay) {
        u.slack = base;
        events.push({ type: 'gave-way', unit: unitIndex });
        const lead = leader(nav);
        if (why === 'support' && lead !== u) lead.depth = Math.max(u.depth, lead.depth - 14);
      }
    }
    u.force = clamp((u.slack - base) / FEEL.giveWay, 0, 1.2) + 0.08 * Math.min(2, (nav.turn[i] ?? 0) / 3);
  }
  settleRoute(nav, before, u, events);
}

function settleRoute(nav: Nav, before: number, u: Unit, events: NavEvent[]): void {
  const lead = leader(nav);
  // The route ends a little beyond the leading tip; retracting past a branch forgets the choice.
  const keep = indexAt(nav, lead.depth) + 1;
  if (keep < nav.route.length) {
    const dropped = nav.corners.filter((c) => c.arc > lead.depth);
    if (dropped.length > 0) nav.left = nav.route[indexAt(nav, dropped[0]?.arc ?? 0) + 1] ?? -1;
    trimTo(nav, keep);
  }
  if (lead !== u || u.def.role !== 'catheter' || u.def.reach[1] < u.def.reach[0]) return;
  // A shaped catheter tip hooks an ostium it slides past, advancing or pulling down.
  const here = nav.tree.r[nodeOf(nav, u.depth)] ?? 1;
  if (here * 2 < 7) return;
  for (let i = Math.max(1, indexAt(nav, Math.min(before, u.depth) - 4)); i < nav.route.length; i += 1) {
    if (Math.abs((nav.arc[i] ?? 0) - u.depth) > 4) continue;
    const nextOnRoute = nav.route[i + 1];
    const hit = options(nav, i)
      .filter(
        (o) =>
          o.ok && o.next !== nextOnRoute && o.next !== nav.left && o.angle > 0.3 && o.radius * 2 > u.def.od,
      )
      .sort((a, b) => a.err - b.err)[0];
    if (hit === undefined) {
      continue;
    }
    trimTo(nav, i + 1);
    take(nav, hit.next);
    extend(nav, (nav.arc[i] ?? 0) + 8);
    u.depth = Math.min((nav.arc[i] ?? 0) + 6, last(nav.arc));
    for (const other of nav.units) if (other !== u && other.depth > u.depth) other.depth = u.depth;
    events.push({ type: 'engaged', vessel: hit.vessel });
    return;
  }
  if (nav.left >= 0) {
    const root = canon(nav.tree, vesselOf(nav.tree, nav.left).start);
    if (len(sub(at(nav.tree, root), pointAt(nav, u.depth).p)) > 14) nav.left = -1;
  }
}

export function rotate(nav: Nav, unitIndex: number, delta: number): void {
  const u = nav.units[unitIndex];
  if (u) u.hub += delta;
}

/** Springs: the tip catches up with the hub, resistance eases, and the device band settles against the wall. */
export function relax(nav: Nav, dt: number): void {
  for (const u of nav.units) {
    const turn = nav.turn[indexAt(nav, u.depth)] ?? 0;
    const lag = u.hub - u.tip;
    const dead = 0.03 * turn;
    if (Math.abs(lag) > dead)
      u.tip += (lag - Math.sign(lag) * dead) * Math.min(1, dt * (9 / (1 + 0.25 * turn)));
    u.force *= Math.exp(-dt * 2.5);
  }
  settle(nav, dt);
}

/** Free lumen around the centerline at an arc: a branch's first millimeters still lie inside its parent. */
function roomAt(nav: Nav, i: number, od: number): number {
  const { tree } = nav;
  const node = nav.route[i] ?? 0;
  const r = tree.r[node] ?? 1;
  const vessel = vesselOf(tree, node);
  let room = r;
  if (vessel.root >= 0) {
    const inside = (tree.r[vessel.root] ?? 0) - (node - vessel.start) * vessel.spacing;
    if (inside > 0) room = Math.max(r, inside);
  }
  return Math.max(0.12, room - od / 2 - 0.15);
}

/**
 * The device as a springy rod: every stretch relaxes toward the straightest line its neighbors allow, load bows it
 * outward, and the lumen holds it in. Coarse strides first, so a whole aorta's worth settles in a few steps. The free
 * tip then takes its own preshaped curve, turned by the hub.
 */
function settle(nav: Nav, dt: number): void {
  const q = nav.rod;
  const lead = leader(nav);
  const end = last(nav.arc);
  const count = Math.min(MOST, Math.ceil(lead.depth / STEP) + 2);
  const wide = Math.max(...nav.units.map((u) => u.def.od));
  const center = (k: number): { p: V3; t: V3; i: number } => pointAt(nav, Math.min(k * STEP, end));
  for (let k = nav.rodCount; k < count; k += 1) {
    // New length starts where the tip was heading, so it slides into place instead of jumping.
    const { p } = center(k);
    for (let a = 0; a < 3; a += 1) {
      const heading = k > 1 ? 2 * (q[(k - 1) * 3 + a] ?? 0) - (q[(k - 2) * 3 + a] ?? 0) : (p[a] ?? 0);
      q[k * 3 + a] = nav.rodCount === 0 ? (p[a] ?? 0) : heading;
    }
  }
  nav.rodCount = count;
  // Only what sticks out of the next device outward is free to take its own shape.
  const outer = nav.units[nav.units.indexOf(lead) - 1];
  const bare = outer === undefined ? lead.def.curve : Math.max(4, lead.depth - outer.depth);
  const curve = Math.min(lead.def.curve, lead.depth - 10, bare);
  const base = Math.max(3, Math.floor((lead.depth - curve) / STEP));
  const hold: { p: V3; t: V3; room: number }[] = [];
  for (let k = 0; k <= base && k < count; k += 1) {
    const { p, i } = center(k);
    // Across a corner the rod may cut inward, so "along" is the chord between the neighbors.
    const t = unit(sub(center(k + 1).p, center(Math.max(0, k - 1)).p));
    hold.push({ p, t, room: roomAt(nav, i, wide) });
  }
  const keep = (k: number, x: number, y: number, z: number): void => {
    const h = hold[k];
    if (!h) return;
    let [dx, dy, dz] = [x - h.p[0], y - h.p[1], z - h.p[2]];
    const along = dx * h.t[0] + dy * h.t[1] + dz * h.t[2];
    dx -= along * h.t[0];
    dy -= along * h.t[1];
    dz -= along * h.t[2];
    const off = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const s = off > h.room ? h.room / off : 1;
    q[k * 3] = h.p[0] + dx * s;
    q[k * 3 + 1] = h.p[1] + dy * s;
    q[k * 3 + 2] = h.p[2] + dz * s;
  };
  const load = clamp(lead.slack / FEEL.giveWay - 0.2, 0, 1) * 0.9;
  const ease = 1 - Math.exp(-dt * 40);
  for (const s of [8, 4, 2, 2, 1, 1, 1, 1]) {
    for (let k = 2; k < hold.length; k += 1) {
      const goal = [0, 0, 0];
      const past = k - 2 * s < 0 ? 0 : k - 2 * s;
      const far = k + 2 * s;
      for (let a = 0; a < 3; a += 1) {
        const here = q[k * 3 + a] ?? 0;
        const before = q[Math.max(0, k - s) * 3 + a] ?? 0;
        let g: number;
        if (k + s >= hold.length) g = k - s < 1 ? here : 2 * before - (q[past * 3 + a] ?? 0);
        else {
          const after = q[(k + s) * 3 + a] ?? 0;
          if (k - 2 * s < 0 || far >= hold.length) g = k - s < 0 ? here : (before + after) / 2;
          else g = (4 * (before + after) - (q[past * 3 + a] ?? 0) - (q[far * 3 + a] ?? 0)) / 6;
          if (s === 2) g += (here - (before + after) / 2) * load * 2;
        }
        goal[a] = here + (g - here) * ease;
      }
      keep(k, goal[0] ?? 0, goal[1] ?? 0, goal[2] ?? 0);
    }
  }
  // The preshaped end.
  const bent = lead.def.bend / Math.max(1, lead.def.curve);
  const from = Math.min(base, count - 1);
  const get = (k: number): V3 => [q[k * 3] ?? 0, q[k * 3 + 1] ?? 0, q[k * 3 + 2] ?? 0];
  let p = get(from);
  let d = unit(sub(p, get(from - 2)));
  let along = from * STEP;
  const quick = 1 - Math.exp(-dt * 24);
  for (let k = from + 1; k < count; k += 1) {
    const { p: c, t, i } = pointAt(nav, clamp(along + STEP * 0.7, 0, end));
    const f = nav.frame[i] ?? [0, -1, 0];
    const g = cross(t, f);
    const aim = mad(mad([0, 0, 0], f, Math.cos(lead.tip)), g, Math.sin(lead.tip));
    if (k * STEP > lead.depth - curve) {
      // Turn the heading about the axis square to the aim, as a pre-bent tip does.
      const axis = unit(cross(t, aim));
      const turn = bent * STEP;
      d = unit(mad(mad([0, 0, 0], d, Math.cos(turn)), cross(axis, d), Math.sin(turn)));
    } else d = unit(mad(d, t, 0.25));
    let next = mad(p, d, STEP);
    let away = sub(next, c);
    const forward = dot(away, t);
    away = mad(away, t, -forward);
    const off = len(away);
    const room = roomAt(nav, i, lead.def.od);
    if (off > room) {
      next = mad(mad(c, t, forward), away, room / off);
      const slid = sub(next, p);
      if (len(slid) > 0.3) d = unit(slid);
    }
    along += clamp(dot(sub(next, p), t), 0, STEP);
    for (let a = 0; a < 3; a += 1) {
      const now = q[k * 3 + a] ?? 0;
      q[k * 3 + a] = now + ((next[a] ?? 0) - now) * quick;
    }
    p = next;
  }
}

/** The device's shape for drawing: points from the puncture to its tip. */
export function shapeOf(nav: Nav, u: Unit): V3[] {
  const q = nav.rod;
  const out: V3[] = [];
  const whole = Math.min(nav.rodCount - 2, Math.floor(u.depth / STEP));
  const get = (k: number): V3 => [q[k * 3] ?? 0, q[k * 3 + 1] ?? 0, q[k * 3 + 2] ?? 0];
  for (let k = 0; k <= whole; k += 1) out.push(get(k));
  if (whole >= 0) {
    const a = get(whole);
    const k = clamp(u.depth / STEP - whole, 0, 1);
    if (k > 0.05) out.push(mad(a, sub(get(whole + 1), a), k));
  }
  // Where a tight corner bunches the points, they can fold by a millimeter; a real shaft never does.
  for (let pass = 0; pass < 4; pass += 1) {
    let before = out[0];
    for (let k = 1; k < out.length - 1; k += 1) {
      const [here, after] = [out[k], out[k + 1]];
      if (!before || !here || !after) continue;
      out[k] = mad(mad(mad([0, 0, 0], before, 0.25), here, 0.5), after, 0.25);
      before = here;
    }
  }
  return out;
}
