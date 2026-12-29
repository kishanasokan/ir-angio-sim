import { ARTERIES, settle, VEINS, type VesselDef } from '../content/anatomy';
import { FEEL, device, tool, type ToolDef, type ToolKind } from '../content/devices';
import type { CaseDef, Lesion, Step, Target } from '../content/types';
import { concentration, flows, inject, type Injection } from './flow';
import {
  aims,
  indexAt,
  leader,
  makeNav,
  makeUnit,
  nodeOf,
  push,
  relax,
  rotate,
  steerAngle,
  type Nav,
  type NavEvent,
} from './nav';
import { buildTree, clamp, downstream, fraction, need, nodeAt, vesselOf, type Tree } from './tree';

/** One case in play: devices, blood, contrast, treatment, the patient and the score. Pure: no DOM, clock or random. */

export interface Controls {
  /** -1 to 1: push and rotate the outer and inner device of the active pair. */
  outer: number;
  outerTurn: number;
  inner: number;
  innerTurn: number;
  fluoro: boolean;
  inject: boolean;
  dsa: boolean;
  act: boolean;
  fine: boolean;
  /** C-arm: degrees/s fractions, and table pan. */
  rao: number;
  cranial: number;
  panX: number;
  panZ: number;
}
export const IDLE: Controls = {
  outer: 0,
  outerTurn: 0,
  inner: 0,
  innerTurn: 0,
  fluoro: false,
  inject: false,
  dsa: false,
  act: false,
  fine: false,
  rao: 0,
  cranial: 0,
  panX: 0,
  panZ: 0,
};

export interface Note {
  id: number;
  time: number;
  kind: 'info' | 'good' | 'warn' | 'bad';
  text: string;
}
export interface Mistake {
  text: string;
  points: number;
}
export interface Embolus {
  node: number;
  size: number;
  kind: ToolKind;
  seed: number;
}
export interface Run {
  start: number;
  end: number;
  vessel: string;
  node: number;
  rao: number;
  cranial: number;
}

export interface Sim {
  readonly def: CaseDef;
  readonly guided: boolean;
  readonly tree: Tree;
  readonly nav: Nav;
  time: number;
  /** The outer device of the pair in hand. */
  pair: number;
  locked: boolean;
  injections: Injection[];
  hand: Injection | null;
  run: Run | null;
  runs: Run[];
  tool: ToolKind | null;
  size: number;
  /** Over-the-wire delivery position along the route, mm; null when no such tool is up. */
  rail: number | null;
  acting: number;
  pressure: number;
  done: Map<string, number>;
  readonly emboli: Embolus[];
  readonly placed: { node: number; kind: ToolKind; radius: number }[];
  /** Pooled extravasation per bleeding lesion, 0 to 1. */
  readonly pool: number[];
  lost: number;
  given: number;
  sedation: number;
  heparin: boolean;
  nitro: number;
  contrast: number;
  fluoroTime: number;
  dose: number;
  view: { rao: number; cranial: number; x: number; z: number; fov: number; follow: boolean };
  hr: number;
  sbp: number;
  spo2: number;
  bare: number;
  strain: number;
  notes: Note[];
  mistakes: Mistake[];
  step: number;
  treatedAt: number;
  over: 'done' | 'failed' | null;
  overReason: string;
  readings: string[];
  seq: number;
}

function definitions(def: CaseDef): VesselDef[] {
  const base = def.system === 'artery' ? ARTERIES : VEINS;
  return [
    ...base.filter((v) => (v.sex === undefined || v.sex === def.sex) && !(def.omit ?? []).includes(v.id)),
    ...(def.add ?? []).map(settle),
  ];
}

export const lesionNodes = (tree: Tree, l: { vessel: string; at: number; length: number }): number[] => {
  const v = need(tree, l.vessel);
  const c = nodeAt(v, l.at);
  const half = Math.max(1, Math.round(l.length / v.spacing / 2));
  const out: number[] = [];
  for (let i = Math.max(v.start + 1, c - half); i <= Math.min(v.start + v.count - 1, c + half); i += 1)
    out.push(i);
  return out;
};

export function createSim(def: CaseDef, guided: boolean): Sim {
  const tree = buildTree(definitions(def));
  for (const l of def.lesions) {
    if (l.kind === 'stenosis')
      for (const i of lesionNodes(tree, l)) tree.r[i] = (tree.r0[i] ?? 1) * l.residual;
    if (l.kind === 'clot') for (const i of lesionNodes(tree, l)) tree.open[i] = 0.02;
  }
  for (const id of def.closed ?? []) {
    const v = need(tree, id);
    for (let i = v.start; i < v.start + v.count; i += 1) tree.r[i] = 0;
  }
  const v = need(tree, def.access.vessel);
  const start = nodeAt(v, def.access.at);
  const nav = makeNav(tree, start, def.access.toward === 'root' ? start - 1 : start + 1, def.stack);
  const sim: Sim = {
    def,
    guided,
    tree,
    nav,
    time: 0,
    pair: Math.max(0, def.stack.length - 2),
    locked: false,
    injections: [],
    hand: null,
    run: null,
    runs: [],
    tool: null,
    size: 0,
    rail: null,
    acting: 0,
    pressure: 0,
    done: new Map(),
    emboli: [],
    placed: [],
    pool: def.lesions.map(() => 0),
    lost: def.lost ?? 0,
    given: 0,
    sedation: 0,
    heparin: false,
    nitro: 0,
    contrast: 0,
    fluoroTime: 0,
    dose: 0,
    view: { rao: 0, cranial: 0, x: 0, z: 0, fov: 300, follow: true },
    hr: def.vitals.hr,
    sbp: def.vitals.sbp,
    spo2: def.vitals.spo2,
    bare: 0,
    strain: 0,
    notes: [],
    mistakes: [],
    step: 0,
    treatedAt: 0,
    over: null,
    overReason: '',
    readings: [],
    seq: 0,
  };
  const caught = def.targets.find((t) => t.tools.includes('snare'));
  if (caught)
    sim.placed.push({ node: nodeAt(need(tree, caught.vessel), caught.at[1]), kind: 'filter', radius: 11 });
  const tip = tree.pos[nodeOf(nav, leader(nav).depth)];
  if (tip) [sim.view.x, sim.view.z] = [tip[0], tip[2]];
  return sim;
}

export function note(sim: Sim, kind: Note['kind'], text: string): void {
  const recent = sim.notes[sim.notes.length - 1];
  if (recent && recent.text === text && sim.time - recent.time < 5) return;
  sim.notes = [...sim.notes.slice(-5), { id: (sim.seq += 1), time: sim.time, kind, text }];
}
export function mistake(sim: Sim, text: string, points: number): void {
  if (sim.mistakes.some((m) => m.text === text)) return;
  sim.mistakes = [...sim.mistakes, { text, points }];
  note(sim, 'bad', text);
}
function fail(sim: Sim, reason: string): void {
  if (sim.over) return;
  sim.over = 'failed';
  sim.overReason = reason;
}

export const tipNode = (sim: Sim): number => nodeOf(sim.nav, leader(sim.nav).depth);
/** The innermost device that carries contrast and embolics. */
export function working(sim: Sim) {
  const tubes = sim.nav.units.filter((u) => u.def.role !== 'wire');
  return tubes[tubes.length - 1] as (typeof tubes)[number];
}
export const workNode = (sim: Sim): number => nodeOf(sim.nav, working(sim).depth);
export const wire = (sim: Sim) => sim.nav.units[sim.nav.units.length - 1] as Sim['nav']['units'][number];
export const targetOf = (sim: Sim, id: string): Target => {
  const t = sim.def.targets.find((x) => x.id === id);
  if (t === undefined) throw new Error(`No target ${id}`);
  return t;
};
export const isDone = (sim: Sim, id: string): boolean =>
  (sim.done.get(id) ?? 0) >= targetOf(sim, id).need - 1e-6;

/** How much a bleeding lesion still bleeds, 0 to 1. */
export function bleeding(sim: Sim, l: Lesion): number {
  if (l.kind !== 'bleed') return 0;
  const left = l.stops.map((id) => 1 - Math.min(1, (sim.done.get(id) ?? 0) / targetOf(sim, id).need));
  // Two doors: with only one closed it still bleeds, from the other side.
  return left.reduce((a, b) => a + b, 0) / Math.max(1, left.length);
}

// ---------------------------------------------------------------- devices

export function exchange(sim: Sim, slot: 'catheter' | 'micro' | 'wire', id: string | null): void {
  const { units } = sim.nav;
  const cath = units[0];
  if (!cath) return;
  const w = wire(sim);
  sim.rail = null;
  sim.tool = null;
  if (slot === 'wire' && id !== null) {
    const next = device(id);
    const holder = units[units.length - 2] ?? cath;
    if (next.od > (holder.def.lumen ?? 1) + 1e-6)
      return note(
        sim,
        'warn',
        `${next.name} does not fit ${holder.def.name} (${holder.def.lumen} mm lumen).`,
      );
    // The new wire goes up inside the catheter; the catheter holds position.
    units[units.length - 1] = makeUnit(id, holder.depth);
    push(sim.nav, units.length - 1, -0.01, []);
  } else if (slot === 'catheter' && id !== null) {
    const next = device(id);
    if ((next.lumen ?? 0) < w.def.od) return note(sim, 'warn', `${next.name} does not take ${w.def.name}.`);
    if (units.length > 2)
      return note(sim, 'warn', 'Remove the microcatheter before exchanging the catheter.');
    const overWire = w.depth - cath.depth > 30;
    if (next.od > 3 && w.def.stiff < 2)
      return note(sim, 'warn', `${next.name} needs a stiff rail wire (Amplatz) across the target first.`);
    const depth = overWire ? cath.depth : FEEL.sheath;
    units[0] = makeUnit(id, depth);
    if (!overWire) w.depth = FEEL.sheath;
    push(sim.nav, 1, -0.01, []);
    if (!overWire)
      note(sim, 'info', 'Exchanged without a wire ahead, so the catheter starts again at the sheath.');
  } else if (slot === 'micro') {
    const has = units.length > 2;
    if (id !== null && !has) {
      if (cath.def.role !== 'catheter') return;
      units.splice(1, 1, makeUnit(id, cath.depth), makeUnit('gt', cath.depth));
      sim.pair = 1;
      note(
        sim,
        'info',
        'Microcatheter and 0.016" microwire loaded through the catheter. The sticks now drive that pair.',
      );
    } else if (id === null && has) {
      units.splice(1, 2, makeUnit('glide', cath.depth));
      sim.pair = 0;
    }
    push(sim.nav, units.length - 1, -0.01, []);
  }
  sim.hand = null;
}

export function nextPair(sim: Sim): void {
  sim.pair = (sim.pair + 1) % (sim.nav.units.length - 1);
}

// ---------------------------------------------------------------- treatment

export interface Fit {
  ok: boolean;
  text: string;
}
/** Vessel diameter where the tool would work, mm. */
export function landing(sim: Sim): { node: number; diameter: number } {
  const node = sim.rail === null ? workNode(sim) : nodeOf(sim.nav, sim.rail);
  const lesion = sim.def.targets.find(
    (t) => t.vessel === vesselOf(sim.tree, node).def.id && t.size !== undefined,
  );
  return { node, diameter: lesion?.size ?? (sim.tree.r0[node] ?? 1) * 2 };
}

/** Whether a tool can be used here now, and why not (blocked actions explain themselves). */
export function canUse(sim: Sim, t: ToolDef): Fit {
  const tube = working(sim);
  const w = wire(sim);
  if (t.via === 'micro' && tube.def.role !== 'micro' && t.kind !== 'stentriever')
    return { ok: false, text: `${t.name} goes through a microcatheter. Add one first.` };
  if (t.via === 'cath' && tube.def.role !== 'catheter')
    return {
      ok: false,
      text: `${t.name} goes through the 5F or larger catheter. Take the microcatheter out first.`,
    };
  if (t.kind === 'plug' && (tube.def.lumen ?? 0) < 0.9)
    return { ok: false, text: 'The plug needs a 0.038" lumen catheter.' };
  if (t.kind === 'aspirate' && (tube.def.lumen ?? 0) < 1.5)
    return {
      ok: false,
      text: `${tube.def.name} is too small to aspirate clot. Exchange for an aspiration or guide catheter.`,
    };
  if (t.via === 'wire' && tube.def.role === 'micro')
    return { ok: false, text: 'Balloons and stents run over the wire: take the microcatheter out first.' };
  if (t.via === 'wire' && sim.rail === null) return { ok: true, text: '' };
  if (t.via === 'wire' && w.depth < (sim.rail ?? 0) + 8)
    return { ok: false, text: 'Cross the lesion with the wire first: this device runs over it.' };
  if (t.via !== 'wire' && w.depth > tube.depth + 6)
    return { ok: false, text: 'Pull the wire back into the catheter first.' };
  return { ok: true, text: '' };
}

export function selectTool(sim: Sim, kind: ToolKind | null): void {
  sim.acting = 0;
  sim.pressure = 0;
  sim.rail = null;
  sim.tool = kind;
  if (kind === null) return;
  const t = tool(kind);
  const fit = canUse(sim, t);
  if (!fit.ok) note(sim, 'warn', fit.text);
  if (t.sizes && !t.sizes.includes(sim.size)) sim.size = t.sizes[Math.floor(t.sizes.length / 2)] ?? 0;
  if (t.via === 'wire') sim.rail = Math.min(wire(sim).depth - 8, working(sim).depth + 4);
}

const inTarget = (sim: Sim, t: Target, node: number): boolean => {
  const id = vesselOf(sim.tree, node).def.id;
  if (t.also?.includes(id)) return true;
  const f = fraction(sim.tree, node);
  return id === t.vessel && f >= t.at[0] - 0.02 && f <= t.at[1] + 0.02;
};

export const facingError = (sim: Sim): number => {
  // Zero rotation points to the front of the patient in these vessels; see FRAME in nav.ts.
  const { rot } = steerAngle(sim.nav);
  return Math.abs(Math.atan2(Math.sin(rot), Math.cos(rot)));
};

function finishUnit(sim: Sim, kind: ToolKind): void {
  const t = tool(kind);
  const { node, diameter } = landing(sim);
  const vessel = vesselOf(sim.tree, node);
  const hit = sim.def.targets.find(
    (x) => x.tools.includes(kind) && inTarget(sim, x, node) && !isDone(sim, x.id),
  );
  const finished = sim.def.targets.find((x) => x.tools.includes(kind) && inTarget(sim, x, node));
  const embolic = ['coil', 'plug', 'gelfoam', 'particles', 'chemo', 'y90', 'liquid', 'sclerosant'].includes(
    kind,
  );
  if (t.sizes && t.fit) {
    const ratio = sim.size / diameter;
    if (ratio < t.fit[0]) {
      if (embolic) {
        mistake(
          sim,
          `Undersized ${t.name.toLowerCase()} (${sim.size} mm in a ${diameter.toFixed(1)} mm vessel) migrated downstream.`,
          8,
        );
        sim.emboli.push({ node: vessel.start + vessel.count - 1, size: sim.size, kind, seed: sim.seq });
      } else
        note(
          sim,
          'warn',
          `${sim.size} mm is small for a ${diameter.toFixed(1)} mm vessel: it does not appose the wall.`,
        );
      return;
    }
    if (ratio > t.fit[1]) {
      if (embolic)
        return note(
          sim,
          'warn',
          `${sim.size} mm is too large for this ${diameter.toFixed(1)} mm vessel: it will not form. Choose a smaller one.`,
        );
      mistake(
        sim,
        `Oversized ${t.name.toLowerCase()} (${sim.size} mm in a ${diameter.toFixed(1)} mm vessel) dissected the wall.`,
        15,
      );
      return;
    }
  }
  if (hit?.after && !isDone(sim, hit.after.target)) return mistake(sim, hit.after.else, 12);
  if (embolic) embolize(sim, t, node, hit, finished);
  if (!hit) {
    if (!embolic)
      note(
        sim,
        'warn',
        finished
          ? `${finished.label} is already treated.`
          : `Nothing to treat with this here (${vessel.def.name}).`,
      );
    return;
  }
  if (hit.face === 'anterior' && facingError(sim) > 0.7) {
    if (kind === 'needle')
      mistake(sim, 'The needle passed away from the portal vein. Turn the tip anterior and try again.', 4);
    else mistake(sim, 'The core was taken toward the capsule. Turn the tip anterior.', 6);
    return;
  }
  const count = (sim.done.get(hit.id) ?? 0) + 1;
  sim.done = new Map(sim.done).set(hit.id, count);
  sim.treatedAt = sim.time;
  if (!embolic) sim.placed.push({ node, kind, radius: (t.sizes ? sim.size : diameter) / 2 });
  if (kind === 'balloon' || kind === 'stent' || kind === 'covered' || kind === 'carotid')
    openLesion(sim, hit.id, kind === 'balloon' ? 0.85 : 1);
  if (kind === 'aspirate' || kind === 'stentriever') if (isDone(sim, hit.id)) openLesion(sim, hit.id, 1);
  if (kind === 'needle') {
    for (const id of sim.def.closed ?? []) {
      const v = need(sim.tree, id);
      for (let i = v.start; i < v.start + v.count; i += 1) sim.tree.r[i] = sim.tree.r0[i] ?? 1;
    }
  }
  if (kind === 'snare') sim.placed.splice(0, sim.placed.length);
  if (kind === 'sample' || kind === 'pressure') sim.readings = [...sim.readings, hit.label];
  if (isDone(sim, hit.id)) note(sim, 'good', `${hit.label}: done.`);
  else note(sim, 'info', `${hit.label}: ${count} of ${hit.need}.`);
}

function openLesion(sim: Sim, id: string, gain: number): void {
  for (const l of sim.def.lesions) {
    if ((l.kind !== 'stenosis' && l.kind !== 'clot') || !l.fixedBy.includes(id)) continue;
    for (const i of lesionNodes(sim.tree, l)) {
      sim.tree.r[i] = Math.max(sim.tree.r[i] ?? 0, (sim.tree.r0[i] ?? 1) * gain);
      sim.tree.open[i] = 1;
    }
  }
}

function embolize(
  sim: Sim,
  t: ToolDef,
  node: number,
  hit: Target | undefined,
  finished: Target | undefined,
): void {
  const vessel = vesselOf(sim.tree, node);
  sim.emboli.push({ node, size: t.sizes ? sim.size : 1, kind: t.kind, seed: sim.seq + sim.emboli.length });
  const reach = downstream(sim.tree, node);
  if (!t.drifts)
    reach.forEach((id) => {
      if (id !== vessel.def.id && !nodeFeeds(sim, node, id)) reach.delete(id);
    });
  for (const [id, harm] of Object.entries(sim.def.protect)) {
    if (reach.has(id) && !(hit ?? finished)?.also?.includes(id)) {
      mistake(
        sim,
        `Non-target embolization of the ${need(sim.tree, id).def.name.toLowerCase()}: ${harm}`,
        40,
      );
      if (/stroke|paralysis|death/i.test(harm)) fail(sim, `Non-target embolization: ${harm}`);
    }
  }
  if (!hit) {
    if (finished && t.drifts)
      mistake(
        sim,
        `Kept injecting after stasis in the ${vessel.def.name.toLowerCase()}: the embolic refluxed.`,
        12,
      );
    else if (!finished)
      mistake(sim, `Embolized the ${vessel.def.name.toLowerCase()}, which was not a target.`, 10);
  }
  const goal = hit ?? finished;
  const units = goal?.need ?? 2;
  const now = Math.max(0, (sim.tree.open[node] ?? 1) - 1 / units);
  // Y-90 treats by radiation and leaves the artery open.
  if (t.kind === 'y90') return;
  sim.tree.open[node] = now < 0.12 ? 0 : now;
  if (!t.drifts && now < 0.12) sim.tree.plug[Math.min(node + 1, vessel.start + vessel.count - 1)] = 1;
}
const nodeFeeds = (sim: Sim, node: number, id: string): boolean => {
  const v = vesselOf(sim.tree, node);
  let w = sim.tree.byId.get(id);
  while (w !== undefined && w.root >= 0) {
    if (w.root >= node && w.root < v.start + v.count) return true;
    w = vesselOf(sim.tree, w.root);
  }
  return false;
};

function act(sim: Sim, c: Controls, dt: number): void {
  const kind = sim.tool;
  if (kind === null) return;
  const t = tool(kind);
  const balloon = kind === 'balloon';
  if (!c.act) {
    if (!balloon) sim.acting = Math.max(0, sim.acting - dt * 2);
    sim.pressure = Math.max(0, sim.pressure - dt * 9);
    return;
  }
  const fit = canUse(sim, t);
  if (!fit.ok) return note(sim, 'warn', fit.text);
  if (balloon) {
    // Pressure climbs while held; the lesion yields only in the working band (6 to 12 atm).
    sim.pressure = Math.min(18, sim.pressure + dt * 5);
    if (sim.pressure > 15) {
      mistake(sim, 'The balloon burst above its rated pressure.', 8);
      sim.pressure = 0;
      sim.acting = 0;
      return;
    }
    if (sim.pressure >= 6 && sim.pressure <= 13) sim.acting += (dt / t.time) * 2.4;
  } else sim.acting += dt / t.time;
  if (kind === 'aspirate') sim.lost += dt * 6;
  if (sim.acting >= 1) {
    sim.acting = 0;
    sim.pressure = 0;
    finishUnit(sim, kind);
  }
}

// ---------------------------------------------------------------- patient

export function give(sim: Sim, what: 'sedation' | 'heparin' | 'blood' | 'nitro'): void {
  if (what === 'sedation') {
    sim.sedation += 1;
    if (sim.sedation > 3) mistake(sim, 'Too much sedation: the patient stopped breathing well.', 12);
    else note(sim, 'info', 'Midazolam and fentanyl given. Watch the saturation.');
  }
  if (what === 'heparin') {
    sim.heparin = true;
    if (sim.def.lesions.some((l) => l.kind === 'bleed'))
      mistake(sim, 'Heparin given to a bleeding patient.', 15);
    else note(sim, 'info', 'Heparin given.');
  }
  if (what === 'blood') {
    sim.given += 350;
    note(sim, 'info', 'One unit of blood running.');
  }
  if (what === 'nitro') {
    sim.nitro = 20;
    sim.strain = 0;
    note(sim, 'info', 'Nitroglycerin given through the catheter: spasm relaxes.');
  }
}

const VOLUME = 5000;
function patient(sim: Sim, dt: number): void {
  let rate = 0;
  sim.def.lesions.forEach((l, i) => {
    if (l.kind !== 'bleed') return;
    const open = bleeding(sim, l);
    rate += l.rate * open;
    const node = nodeAt(need(sim.tree, l.vessel), l.at);
    let c = concentration(sim.injections, node, sim.time);
    if (l.backdoor) {
      const back = need(sim.tree, l.backdoor);
      c = Math.max(c, 0.7 * concentration(sim.injections, back.start + back.count - 1, sim.time));
    }
    sim.pool[i] = clamp((sim.pool[i] ?? 0) + (c * open * 0.45 - 0.012) * dt, 0, 1);
  });
  sim.lost += (rate / 60) * dt;
  const loss = clamp((sim.lost - sim.given) / VOLUME, -0.1, 1);
  const calm = Math.min(3, sim.sedation) * 3;
  // ATLS classes (data/patient/physiology.json): pressure holds to about 15%, then falls.
  const hr = sim.def.vitals.hr + clamp(loss, 0, 0.5) * 130 - calm;
  const sbp = sim.def.vitals.sbp - Math.max(0, loss - 0.12) * 230 - calm - (sim.nitro > 0 ? 8 : 0);
  const spo2 = sim.def.vitals.spo2 - (sim.sedation > 3 ? 14 : sim.sedation > 2 ? 3 : 0);
  const k = Math.min(1, dt / 4);
  sim.hr += (hr - sim.hr) * k;
  sim.sbp += (sbp - sim.sbp) * k;
  sim.spo2 += (Math.min(100, spo2) - sim.spo2) * k;
  sim.nitro = Math.max(0, sim.nitro - dt);
  if (sim.sbp < 85 && rate > 0) note(sim, 'bad', 'Pressure is falling. Give blood and stop the bleeding.');
  if (loss > 0.46) fail(sim, 'The patient bled out before the bleeding was controlled.');
}

// ---------------------------------------------------------------- the step

export function powerRate(sim: Sim): number {
  const tube = working(sim);
  const node = workNode(sim);
  const q = flows(sim.tree)[node] ?? 1;
  const d = 2 * (sim.tree.r[node] ?? 1);
  const limb = d >= FEEL.refluxFrom && d < FEEL.wide && vesselOf(sim.tree, node).flow === 1;
  // A sheath or straight catheter in an iliac artery takes a faster injection than a selective one.
  return limb
    ? Math.min(12, Math.max(4, q * FEEL.refluxGain))
    : Math.min(tube.def.power ?? 4, Math.max(1, q * 1.25));
}

export function advance(sim: Sim, c: Controls, dt: number): void {
  if (sim.over) return;
  sim.time += dt;
  const { nav } = sim;
  const events: NavEvent[] = [];
  const wide = 2 * (sim.tree.r[tipNode(sim)] ?? 1) >= FEEL.wide ? FEEL.wideGain : 1;
  const speed = FEEL.advance * (c.fine ? FEEL.fine : wide);
  const turn = FEEL.rotate * (c.fine ? FEEL.fine : 1);
  const move = (x: number) => Math.sign(x) * Math.min(1, Math.abs(x)) * speed * dt;
  const outer = sim.pair;
  const inner = Math.min(sim.pair + 1, nav.units.length - 1);
  if (sim.rail !== null) {
    sim.rail = clamp(sim.rail + move(c.outer), 12, wire(sim).depth - 8);
  } else if (sim.acting === 0) {
    push(nav, outer, move(c.outer), events);
    if (sim.locked) push(nav, inner, move(c.outer), events);
  }
  if (sim.acting === 0) push(nav, inner, move(c.inner), events);
  rotate(nav, outer, c.outerTurn * turn * dt);
  rotate(nav, inner, c.innerTurn * turn * dt);
  relax(nav, dt);
  // An inner device never sits behind the tip of the one that holds it by more than the hub allows.
  for (const e of events) {
    if (e.type === 'engaged')
      note(sim, 'good', `Tip engages the ${need(sim.tree, e.vessel).def.name.toLowerCase()}.`);
    if (e.type === 'gave-way') {
      const u = nav.units[e.unit];
      if (u?.def.role === 'wire')
        note(sim, 'warn', 'The wire buckled. Pull back, turn the tip and try again.');
      else
        note(
          sim,
          'warn',
          'The catheter kicked back: it needs more wire beyond the corner, or a stiffer wire.',
        );
    }
    if (e.type === 'wire-force') {
      sim.strain += dt;
      if (sim.strain > 0.15) note(sim, 'warn', 'Resistance at the wire tip. Stop pushing.');
      if (sim.strain > 1.4 && e.radius < 1.6) {
        mistake(sim, 'Wire perforation of a small vessel: you kept pushing against resistance.', 15);
        sim.lost += 60;
        sim.strain = 0;
      }
    }
  }
  sim.strain = Math.max(0, sim.strain - dt * 0.1);

  // A catheter pushed far along a branch with no wire ahead can dissect it.
  const lead = leader(nav);
  const here = sim.tree.r[tipNode(sim)] ?? 1;
  const pushing = (outer === nav.units.indexOf(lead) && c.outer > 0.1) || sim.locked;
  if (lead.def.role === 'catheter' && lead.def.power !== 20 && here * 2 < 7 && pushing && sim.rail === null) {
    sim.bare += move(Math.max(0, c.outer));
    if (sim.bare > 22)
      note(sim, 'warn', 'You are advancing the catheter without a wire ahead. Lead with the wire.');
    if (sim.bare > 60) mistake(sim, 'Catheter advanced without a wire and dissected the vessel.', 10);
  } else if (lead.def.role === 'wire') sim.bare = 0;

  // Contrast.
  const tube = working(sim);
  const node = workNode(sim);
  const dsa = c.dsa;
  if (dsa && sim.run === null) {
    sim.run = {
      start: sim.time,
      end: Infinity,
      vessel: vesselOf(sim.tree, node).def.id,
      node,
      rao: sim.view.rao,
      cranial: sim.view.cranial,
    };
    if (sim.hand) sim.hand.end = sim.time;
    sim.hand = inject(sim.tree, node, powerRate(sim), sim.time + 0.6);
  } else if (!dsa && sim.run !== null) {
    const run = { ...sim.run, end: sim.time };
    sim.run = null;
    if (sim.hand) sim.hand.end = Math.min(sim.hand.end, sim.time);
    if (run.end - run.start > 1.5) sim.runs = [...sim.runs, run];
    sim.hand = null;
  } else if (sim.run === null && c.inject && sim.hand === null)
    sim.hand = inject(sim.tree, node, tube.def.hand ?? 3, sim.time);
  else if (sim.run === null && !c.inject && sim.hand !== null) {
    sim.hand.end = sim.time;
    sim.hand = null;
  }
  if (sim.hand && sim.time >= sim.hand.start) {
    if (!sim.injections.includes(sim.hand))
      sim.injections = [...sim.injections.filter((i) => sim.time - i.end < 25), sim.hand];
    // Power runs stop themselves after 3 seconds; keep filming for the late phase.
    if (sim.run && sim.time - sim.hand.start > 3) sim.hand.end = Math.min(sim.hand.end, sim.time);
    if (sim.hand.end >= sim.time) sim.contrast += sim.hand.rate * dt;
  }

  // Imaging and dose: Ka,r of roughly 12 mGy/min for fluoro and 1.6 mGy per DSA frame at 3/s (estimated).
  const seen = c.fluoro || sim.run !== null;
  if (seen) sim.fluoroTime += dt;
  sim.dose += (sim.run ? 4.8 : c.fluoro ? 0.2 : 0) * dt;
  if (!seen && (Math.abs(c.outer) > 0.3 || Math.abs(c.inner) > 0.3) && sim.time > 3)
    note(sim, 'info', 'You are moving devices without fluoro. Hold fluoro to see them.');

  const v = sim.view;
  v.rao = clamp(v.rao + c.rao * 40 * dt, -90, 90);
  v.cranial = clamp(v.cranial + c.cranial * 30 * dt, -40, 40);
  if (c.panX !== 0 || c.panZ !== 0) v.follow = false;
  v.x = clamp(v.x + c.panX * 160 * dt, -200, 220);
  v.z = clamp(v.z + c.panZ * 160 * dt, -880, 560);
  if (v.follow && !sim.run) {
    const p = sim.tree.pos[sim.rail === null ? tipNode(sim) : nodeOf(nav, sim.rail)];
    if (p) {
      const slackX = v.fov * 0.14;
      const dx = p[0] - v.x;
      const dz = p[2] - v.z;
      v.x += Math.sign(dx) * Math.max(0, Math.abs(dx) - slackX) * Math.min(1, dt * 3);
      v.z += Math.sign(dz) * Math.max(0, Math.abs(dz) - slackX) * Math.min(1, dt * 3);
    }
  }

  act(sim, c, dt);
  patient(sim, dt);
  while (sim.step < sim.def.steps.length && stepDone(sim, sim.def.steps[sim.step] as Step)) {
    sim.step += 1;
    if (sim.step < sim.def.steps.length) note(sim, 'good', 'Step complete.');
  }
}

export function stepDone(sim: Sim, s: Step): boolean {
  if (s.do === 'treat') return isDone(sim, s.target);
  if (s.do === 'run') {
    // A run counts once the previous steps are done, so a completion run is a new run.
    const since = sim.treatedAt;
    return sim.runs.some((r) => (r.vessel === s.vessel || s.also?.includes(r.vessel)) && r.start >= since);
  }
  const node = workNode(sim);
  const id = vesselOf(sim.tree, node).def.id;
  if (id === s.vessel) return fraction(sim.tree, node) >= (s.at ?? 0.05) - 0.03;
  // Beyond the vessel counts as having reached it.
  return downstream(sim.tree, need(sim.tree, s.vessel).start).has(id) && nav0(sim, s.vessel);
}
const nav0 = (sim: Sim, vessel: string): boolean => {
  const v = need(sim.tree, vessel);
  return sim.nav.route.some((n) => n > v.start && n < v.start + v.count);
};
export function finish(sim: Sim): void {
  if (sim.over) return;
  sim.over = 'done';
}

// ---------------------------------------------------------------- score

export interface Score {
  total: number;
  grade: string;
  parts: { label: string; value: string; points: number; of: number }[];
  success: boolean;
}
export function score(sim: Sim): Score {
  const treated = sim.def.targets.filter((t) => isDone(sim, t.id)).length;
  const goals = Math.max(1, sim.def.targets.length);
  const runs = sim.def.steps.filter((s) => s.do === 'run');
  const last = sim.def.steps[sim.def.steps.length - 1];
  const checked = last?.do !== 'run' || stepDone(sim, last) || runs.length === 0;
  const outcome =
    sim.over === 'failed'
      ? 0
      : sim.def.targets.length === 0
        ? (50 * sim.step) / sim.def.steps.length
        : (45 * treated) / goals + (checked ? 5 : 0);
  const safety = Math.max(0, 25 - sim.mistakes.reduce((a, m) => a + m.points, 0));
  const linear = (x: number, good: number, bad: number, of: number) =>
    of * clamp((bad - x) / (bad - good), 0, 1);
  const time = linear(sim.time / 60, 8, 30, 10);
  const dose = linear(sim.dose, 150, 1500, 8);
  const contrast = linear(sim.contrast, 90, 300, 7);
  const total = Math.round(outcome + safety + (outcome > 0 ? time + dose + contrast : 0));
  const parts = [
    {
      label: 'Treatment and outcome',
      value: sim.def.targets.length
        ? `${treated} of ${goals} targets`
        : `${sim.step} of ${sim.def.steps.length} steps`,
      points: Math.round(outcome),
      of: 50,
    },
    {
      label: 'Safety',
      value:
        sim.mistakes.length === 0
          ? 'No errors'
          : `${sim.mistakes.length} error${sim.mistakes.length > 1 ? 's' : ''}`,
      points: Math.round(safety),
      of: 25,
    },
    {
      label: 'Time',
      value: `${(sim.time / 60).toFixed(1)} min`,
      points: Math.round(outcome > 0 ? time : 0),
      of: 10,
    },
    {
      label: 'Radiation',
      value: `${Math.round(sim.dose)} mGy`,
      points: Math.round(outcome > 0 ? dose : 0),
      of: 8,
    },
    {
      label: 'Contrast',
      value: `${Math.round(sim.contrast)} mL`,
      points: Math.round(outcome > 0 ? contrast : 0),
      of: 7,
    },
  ];
  const success = sim.over === 'done' && treated === sim.def.targets.length && outcome > 40;
  const grade = !success
    ? 'Not finished'
    : total >= 90
      ? 'Attending'
      : total >= 78
        ? 'Fellow'
        : total >= 60
          ? 'Resident'
          : 'Needs practice';
  return { total, grade, parts, success };
}
export { aims, indexAt };
