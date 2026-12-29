import { FEEL, tool } from '../content/devices';
import type { Step } from '../content/types';
import {
  aims,
  exchange,
  facingError,
  finish,
  IDLE,
  isDone,
  nextPair,
  selectTool,
  targetOf,
  tipNode,
  wire,
  working,
  workNode,
  type Controls,
  type Sim,
} from './sim';
import { branchDirection, leader, steerAngle, type Aim } from './nav';
import { at, canon, clamp, dot, fraction, len, need, nodeAt, pathBetween, sub, unit, vesselOf } from './tree';

/**
 * The automatic player: it drives the same controls a learner has, one step of the case at a time. It powers "Show me"
 * in guided mode and proves in the tests that every case can be finished.
 */

export interface Bot {
  hold: number;
  phase: string;
  stuck: number;
  best: number;
  settle: number;
}
export const makeBot = (): Bot => ({ hold: 0, phase: '', stuck: 0, best: Infinity, settle: 0 });

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Where a step wants the working catheter: vessel node. */
function goalNode(sim: Sim, s: Step): number {
  if (s.do === 'treat') {
    const t = targetOf(sim, s.target);
    return nodeAt(need(sim.tree, t.vessel), (t.at[0] + t.at[1]) / 2);
  }
  const v = need(sim.tree, s.vessel);
  if (s.do === 'reach') return nodeAt(v, Math.min(1, (s.at ?? 0.1) + 0.02));
  return nodeAt(v, v.flow === -1 || v.def.parent === null ? 0.4 : 0.25);
}

function wantStack(sim: Sim, s: Step): boolean {
  const { units } = sim.nav;
  const cath = units[0]?.def.id;
  const hasMicro = units.length > 2;
  const stack = s.stack ?? (hasMicro ? [cath ?? '', 'micro'] : [cath ?? '']);
  if (hasMicro && !stack.includes('micro')) {
    exchange(sim, 'micro', null);
    return false;
  }
  const needMicro = stack.includes('micro');
  if (!hasMicro && stack[0] !== undefined && stack[0] !== cath) {
    // Large catheters need the rail wire first, and any exchange needs wire ahead.
    exchange(sim, 'catheter', stack[0]);
    return false;
  }
  if (needMicro && !hasMicro) {
    // The parent catheter first goes as far as it can follow.
    const path = pathBetween(sim.tree, sim.nav.route[0] ?? 0, goalNode(sim, s));
    const parked = parkArc(sim, path);
    if (parked !== null) return true;
    exchange(sim, 'micro', 'micro');
    return false;
  }
  return true;
}

/** Path arc where a 5F parent should stop: the last branch vessel of 3.4 mm or more, or null once it is there. */
function parkArc(sim: Sim, path: readonly number[]): number | null {
  const cath = sim.nav.units[0];
  if (!cath) return null;
  let arc = 0;
  let stop = 0;
  for (let i = 1; i < path.length; i += 1) {
    arc += len(sub(at(sim.tree, path[i] ?? 0), at(sim.tree, path[i - 1] ?? 0)));
    if ((sim.tree.r[path[i] ?? 0] ?? 0) * 2 >= 3.6) stop = arc;
    else break;
  }
  const goal = Math.max(20, stop - 8);
  return cath.depth >= goal - 6 ? null : goal;
}

export function botStep(sim: Sim, bot: Bot, dt: number): Controls {
  const c: Controls = { ...IDLE, fluoro: true };
  const s = sim.def.steps[sim.step];
  if (s === undefined) {
    finish(sim);
    return c;
  }
  if (sim.sbp < 92 && sim.given < sim.lost) sim.given += 350;
  const { nav, tree } = sim;
  if (sim.acting === 0 && sim.tool !== null && !(s.do === 'treat' && s.tool === sim.tool))
    selectTool(sim, null);
  if (sim.run !== null) {
    // Film four seconds.
    if (sim.time - sim.run.start < 5) c.dsa = true;
    return c;
  }
  if (bot.settle > 0) {
    bot.settle -= dt;
    return c;
  }
  const large = s.stack?.[0] === 'aspir';
  if (large && nav.units[0]?.def.id !== 'aspir') {
    // Rail first: the current catheter goes to the target, then the stiff wire, then the exchange.
    if (wire(sim).def.id !== 'amplatz') {
      const far = goalNode(sim, s);
      if (vesselOf(tree, workNode(sim)).def.id !== vesselOf(tree, far).def.id)
        return drive(sim, bot, far, c, false);
      exchange(sim, 'wire', 'amplatz');
      return c;
    }
    const w = wire(sim);
    const base = working(sim);
    if (w.depth < base.depth + 32 && bot.hold < 4) {
      bot.hold += dt;
      c.inner = 1;
      return c;
    }
    bot.hold = 0;
    exchange(sim, 'catheter', 'aspir');
    if (nav.units[0]?.def.id !== 'aspir') base.depth -= 12;
    return c;
  }
  if (!wantStack(sim, s)) {
    bot.settle = 0.3;
    return c;
  }
  const goal = goalNode(sim, s);
  const t = s.do === 'treat' ? targetOf(sim, s.target) : null;
  if (s.do === 'treat' && tool(s.tool).via === 'wire') {
    // Wire well across, then slide the device onto the lesion.
    const v = need(tree, t?.vessel ?? '');
    const w = wire(sim);
    if (sim.rail === null) {
      const beyond = pathBetween(tree, nav.route[0] ?? 0, goal);
      const goalArc = arcOf(sim, beyond);
      const onPath = beyond.slice(0, -1).every((n, i) => nav.route[i] === undefined || nav.route[i] === n);
      if (!onPath || w.depth < goalArc + 24) {
        // Give up on extra purchase where the vessel ends.
        const far = pathBetween(
          tree,
          nav.route[0] ?? 0,
          nodeAt(
            v,
            v.flow === -1 && sim.def.access.toward === 'root' && nav.route.includes(v.start + 1) ? 0 : 1,
          ),
        );
        if (onPath && w.depth >= goalArc + 10 && bot.hold > 3) bot.phase = 'rail';
        else {
          bot.hold += onPath && w.depth >= goalArc ? dt : 0;
          return drive(sim, bot, far[far.length - 1] ?? goal, c, true);
        }
      }
      bot.hold = 0;
      if (s.size !== undefined) sim.size = s.size;
      selectTool(sim, s.tool);
      if (s.size !== undefined) sim.size = s.size;
      return c;
    }
    const target = arcOf(sim, pathBetween(tree, nav.route[0] ?? 0, goal));
    const gap = target - sim.rail;
    if (Math.abs(gap) > 1.5) {
      c.outer = clamp(gap / 6, -1, 1);
      return c;
    }
    c.act = s.tool !== 'balloon' || sim.pressure < 11;
    return c;
  }
  if (s.do === 'treat' && t) {
    const node = workNode(sim);
    const f = fraction(tree, node);
    const inside = vesselOf(tree, node).def.id === t.vessel && f >= t.at[0] + 0.01 && f <= t.at[1] - 0.01;
    if (inside) {
      const w = wire(sim);
      const tube = working(sim);
      if (w.depth > tube.depth + 2) {
        while (nav.units[sim.pair + 1] !== w) nextPair(sim);
        c.inner = -1;
        return c;
      }
      if (t.face && facingError(sim) > 0.15) {
        c.outerTurn = -clamp(wrap(steerAngle(nav).rot) * 2, -1, 1) * 0.6;
        return c;
      }
      if (sim.tool !== s.tool) {
        if (s.size !== undefined) sim.size = s.size;
        selectTool(sim, s.tool);
        if (s.size !== undefined) sim.size = s.size;
      }
      c.act = !isDone(sim, t.id);
      return c;
    }
    return drive(sim, bot, goal, c, false);
  }
  if (s.do === 'run') {
    const id = vesselOf(tree, workNode(sim)).def.id;
    if (id === s.vessel || s.also?.includes(id)) {
      c.dsa = true;
      return c;
    }
  }
  return drive(sim, bot, goal, c, false);
}

const arcOf = (sim: Sim, path: readonly number[]): number => {
  let arc = 0;
  for (let i = 1; i < path.length; i += 1)
    arc += len(sub(at(sim.tree, path[i] ?? 0), at(sim.tree, path[i - 1] ?? 0)));
  return arc;
};

/** Moves the working pair so that the inner catheter (or only the wire) arrives at a node. */
function drive(sim: Sim, bot: Bot, goal: number, c: Controls, wireOnly: boolean): Controls {
  const { nav, tree } = sim;
  const path = pathBetween(tree, nav.route[0] ?? 0, goal);
  const goalArc = arcOf(sim, path);
  const w = wire(sim);
  const s = sim.def.steps[sim.step];
  const parked = s?.stack?.includes('micro') && nav.units.length === 2 ? parkArc(sim, path) : null;
  if (nav.units.length > 2) {
    while (nav.units[sim.pair + 1] !== w) nextPair(sim);
    // The parent must be on the way at all: pull it back if the path left it.
    const cath = nav.units[0];
    const off = divergence(nav.route, path, nav.arc);
    if (cath && off !== null && cath.depth > off - 2) {
      sim.pair = 0;
      c.inner = -1;
      if (nav.units[1] && nav.units[1].depth <= cath.depth + 2) c.outer = -1;
      if (w.depth > cath.depth + 2) {
        sim.pair = 1;
        c.outer = -1;
        c.inner = -1;
      }
      return c;
    }
  }
  const tube = nav.units[sim.pair];
  if (!tube) return c;
  const off = divergence(nav.route, path, nav.arc);
  const lead = leader(nav);
  if (off !== null && lead.depth > off - 2) {
    // Wrong branch, or a different target: come back before it.
    if (w.depth > off - 3 && w.depth > 12) c.inner = -1;
    if (tube.depth > off - 3) c.outer = -1;
    return c;
  }
  const stop = parked ?? goalArc;
  if (tube.depth > stop + 3 && !wireOnly) {
    c.outer = -clamp((tube.depth - stop) / 8, 0.25, 1);
    if (w.depth > tube.depth) c.inner = -0.6;
    return c;
  }
  // The next place where the straight way is not our way, and which device can make the turn.
  const turnHere = nextTurn(sim, path, lead.depth);
  // A branch we do not want comes first: turn away from it, then slide past.
  const reachNow =
    tube.def.role === 'micro' || (lead === w && w.depth - tube.depth > 7) ? w.def.reach : tube.def.reach;
  const stray = aims(nav, 8, 2).find(
    (a) => !path.includes(a.next) && a.angle >= reachNow[0] && a.angle <= reachNow[1],
  );
  if (stray !== undefined && (turnHere === null || turnHere.arc - lead.depth > stray.dist + 2)) {
    if (stray.err < FEEL.aimTolerance + 0.12) {
      c.innerTurn = 0.6;
      if (lead === tube || w.depth - tube.depth < 7) c.outerTurn = 0.6;
      return c;
    }
    if (turnHere !== null && turnHere.arc - lead.depth < 23) {
      if (nav.units.length === 2 && w.depth - tube.depth < 7) {
        c.outer = 0.5;
        if (w.depth > tube.depth + 1) c.inner = -1;
      } else c.inner = 0.5;
      return c;
    }
  }
  if (turnHere !== null && turnHere.arc - lead.depth < 23) {
    const fits = (r: readonly [number, number]) =>
      turnHere.angle >= r[0] - 0.02 && turnHere.angle <= r[1] - 0.02;
    const steer = fits(w.def.reach) && (turnHere.arc - tube.depth > 9 || !fits(tube.def.reach)) ? w : tube;
    if (steer === tube && w.depth > tube.depth + 1) {
      if (tube.depth < turnHere.arc - 9) c.outer = clamp((turnHere.arc - 7 - tube.depth) / 8, 0.2, 1);
      else c.inner = -1;
      return c;
    }
    if (steer === w && w.depth < tube.depth + 8) {
      if (turnHere.arc - tube.depth < 9) c.outer = -0.6;
      else c.inner = 0.6;
      return c;
    }
    const err = wrap(turnHere.az - steer.tip);
    if (Math.abs(err) > 0.16) {
      const turn = clamp(err * 1.6, -1, 1);
      if (steer === w) c.innerTurn = turn;
      else c.outerTurn = turn;
      return c;
    }
    // Aimed. The shaped catheter hooks; the wire steers.
    const pace = turnHere.arc - lead.depth > 6 ? 0.6 : 0.35;
    if (steer === tube) c.outer = pace;
    else c.inner = pace;
    return c;
  }
  const end = arcOf(sim, path);
  const wireGoal = wireOnly ? end : Math.min(end + 40, wireLimit(sim, path));
  const lead0 = turnHere === null ? wireGoal : Math.min(wireGoal, turnHere.arc - 12);
  if (w.depth < Math.min(lead0, tube.depth + 45) - 0.5)
    c.inner = clamp((Math.min(lead0, tube.depth + 45) - w.depth) / 8, 0.25, 1);
  else if (!wireOnly && tube.depth < stop) c.outer = clamp((stop - tube.depth) / 8, 0.25, 1);
  else if (wireOnly && w.depth < end) c.inner = 0.6;
  else if (wireOnly) bot.hold += 1 / 60;
  return c;
}

function wireLimit(sim: Sim, path: readonly number[]): number {
  // Beyond the goal the wire may run on inside the same vessel.
  const goal = path[path.length - 1] ?? 0;
  const prev = path[path.length - 2] ?? goal;
  const v = vesselOf(sim.tree, goal);
  const steps = goal > prev ? v.start + v.count - 1 - goal : goal - v.start;
  return arcOf(sim, path) + Math.max(0, steps - 1) * v.spacing;
}

function divergence(
  route: readonly number[],
  path: readonly number[],
  arc: readonly number[],
): number | null {
  for (let i = 0; i < route.length && i < path.length; i += 1)
    if (route[i] !== path[i]) return arc[i - 1] ?? 0;
  return null;
}

/** The next branch on the path that the devices would not take by going straight on. */
function nextTurn(
  sim: Sim,
  path: readonly number[],
  from: number,
): { arc: number; angle: number; az: number } | null {
  const { nav, tree } = sim;
  const near = aims(nav, 24, 2);
  let arc = 0;
  for (let i = 1; i + 1 < path.length; i += 1) {
    const node = path[i] ?? 0;
    arc += len(sub(at(tree, node), at(tree, path[i - 1] ?? 0)));
    if (arc < from - 1.5) continue;
    if (arc > from + 60) return null;
    const next = path[i + 1] ?? 0;
    const kids = (tree.kids.get(canon(tree, node)) ?? []).length;
    if (kids === 0 && node !== vesselOf(tree, node).start) continue;
    const t = unit(sub(at(tree, node), at(tree, path[i - 1] ?? 0)));
    const angle = Math.acos(clamp(dot(branchDirection(tree, node, next), t), -1, 1));
    const aim: Aim | undefined = near.find((a) => a.next === next);
    if (aim === undefined) {
      if (tree.owner[next] !== tree.owner[node] && arc > from + 20) return { arc, angle, az: 0 };
      continue;
    }
    return { arc, angle: aim.angle, az: aim.az };
  }
  return null;
}
export { FEEL, tipNode };
