import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CASES } from '../../src/suite/content/cases';
import { DEVICES, tool } from '../../src/suite/content/devices';
import { botStep, makeBot } from '../../src/suite/sim/bot';
import { shapeOf } from '../../src/suite/sim/nav';
import { concentration, flows, inject } from '../../src/suite/sim/flow';
import {
  advance,
  createSim,
  exchange,
  finish,
  IDLE,
  score,
  stepDone,
  tipNode,
  wire,
} from '../../src/suite/sim/sim';
import { need, nodeAt, vesselOf } from '../../src/suite/sim/tree';

const caseOf = (id: string) => {
  const found = CASES.find((c) => c.id === id);
  if (!found) throw new Error(id);
  return found;
};

describe('every case can be finished with the ordinary controls', () => {
  it.each(CASES.map((c) => [c.id, c] as const))('%s', (_, def) => {
    const sim = createSim(def, true);
    const bot = makeBot();
    while (!sim.over && sim.step < def.steps.length && sim.time < 400)
      advance(sim, botStep(sim, bot, 1 / 30), 1 / 30);
    expect(sim.step).toBe(def.steps.length);
    expect(sim.mistakes).toEqual([]);
    finish(sim);
    expect(score(sim).success).toBe(true);
  });
});

describe('case content', () => {
  it('has unique ids that work in a link', () => {
    expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length);
    for (const c of CASES) expect(c.id).toMatch(/^[a-z0-9-]+$/);
  });

  it('points to vessels, targets and tools that exist', () => {
    for (const def of CASES) {
      const { tree } = createSim(def, false);
      for (const s of def.steps) {
        if (s.do === 'treat') {
          const target = def.targets.find((t) => t.id === s.target);
          expect(target, `${def.id}: ${s.target}`).toBeDefined();
          expect(target?.tools, `${def.id}: ${s.target}`).toContain(s.tool);
          expect(tool(s.tool).name).not.toBe('');
        } else expect(() => need(tree, s.vessel)).not.toThrow();
      }
      expect(def.pearls.length).toBeGreaterThan(0);
    }
  });

  it('links each device to its sourced entry in data/devices', () => {
    const text = readdirSync('data/devices')
      .map((f) => readFileSync(`data/devices/${f}`, 'utf8'))
      .join('\n');
    for (const d of DEVICES) expect(text, d.id).toContain(`"${d.ref}"`);
  });
});

describe('the lightweight engine', () => {
  it('replays the same inputs to the same state', () => {
    const play = () => {
      const sim = createSim(caseOf('gda-bleed'), true);
      const bot = makeBot();
      for (let i = 0; i < 900; i += 1) advance(sim, botStep(sim, bot, 1 / 30), 1 / 30);
      return [sim.step, sim.contrast, ...sim.nav.units.map((u) => u.depth)];
    };
    expect(play()).toEqual(play());
  });

  it('keeps contrast out of a blocked artery', () => {
    const { tree } = createSim(caseOf('gda-bleed'), true);
    const celiac = nodeAt(need(tree, 'cel'), 0.3);
    const gda = need(tree, 'gda');
    const end = nodeAt(gda, 0.9);
    const before = inject(tree, celiac, 5, 0);
    expect(concentration([before], end, 3)).toBeGreaterThan(0.2);
    const flow = flows(tree)[gda.start] ?? 0;
    tree.open[nodeAt(gda, 0.3)] = 0;
    expect(flows(tree)[gda.start] ?? 0).toBeLessThan(flow * 0.1);
    expect(concentration([inject(tree, celiac, 5, 0)], end, 3)).toBeLessThan(0.01);
  });

  it('shows the iliac stenosis on a run from below, through reflux', () => {
    const sim = createSim(caseOf('iliac-stent'), true);
    for (let i = 0; i < 120; i += 1) advance(sim, { ...IDLE, dsa: true }, 1 / 30);
    expect(concentration(sim.injections, nodeAt(need(sim.tree, 'rcia'), 0.4), sim.time)).toBeGreaterThan(0.3);
    advance(sim, IDLE, 1 / 30);
    expect(sim.def.steps[0] && stepDone(sim, sim.def.steps[0])).toBe(true);
  });

  it('does not steer a straight wire into a side branch', () => {
    const sim = createSim(caseOf('gda-bleed'), true);
    exchange(sim, 'wire', 'bentson');
    for (let i = 0; i < 400; i += 1) advance(sim, { ...IDLE, inner: 1, fluoro: true }, 1 / 30);
    expect(wire(sim).depth).toBeGreaterThan(200);
    expect(vesselOf(sim.tree, tipNode(sim)).def.id).toBe('aorta');
  });

  it.each(['gda-bleed', 'cerebral', 'pelvic-trauma', 'tips'])('draws %s devices as smooth curves', (id) => {
    const sim = createSim(caseOf(id), true);
    const bot = makeBot();
    let sharp = 0;
    let points = 0;
    for (let i = 0; i < 1200 && sim.step < sim.def.steps.length; i += 1) {
      advance(sim, botStep(sim, bot, 1 / 30), 1 / 30);
      if (i % 60 !== 0) continue;
      for (const u of sim.nav.units) {
        const q = shapeOf(sim.nav, u);
        for (let k = 1; k < q.length - 1; k += 1) {
          const [a, b, c] = [q[k - 1], q[k], q[k + 1]];
          if (!a || !b || !c) continue;
          expect(b.every(Number.isFinite)).toBe(true);
          const p = b.map((x, n) => x - (a[n] ?? 0));
          const r = c.map((x, n) => x - (b[n] ?? 0));
          const size = Math.hypot(...p) * Math.hypot(...r);
          if (size < 0.5) continue;
          const turn = Math.acos(Math.min(1, p.reduce((sum, x, n) => sum + x * (r[n] ?? 0), 0) / size));
          points += 1;
          if (turn > 0.8) sharp += 1;
        }
      }
    }
    expect(points).toBeGreaterThan(500);
    expect(sharp / points).toBeLessThan(0.005);
  });
});
