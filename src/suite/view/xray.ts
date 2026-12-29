import type { P3 } from '../content/anatomy';
import { concentration, stain } from '../sim/flow';
import { leader, shapeOf } from '../sim/nav';
import { bleeding, isDone, type Sim } from '../sim/sim';
import { at, need, nodeAt, type V3 } from '../sim/tree';
import { Gpu } from './gpu';
import { twigsOf } from './twigs';

/** Draws the monitor on 2D canvas: fluoro, DSA, roadmap, last image hold and the 3D map. Design values throughout. */

export type Mode = 'fluoro' | 'dsa' | 'hold' | 'map';
export interface Pose {
  rao: number;
  cranial: number;
  x: number;
  z: number;
  fov: number;
}

const SIZE = 960;
const DEG = Math.PI / 180;

/** `soft` keeps the canvas in main memory: thousands of blended strokes are faster there than on a weak graphics chip. */
function make(size = SIZE, soft = false): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: soft });
  if (!ctx) throw new Error('This browser has no 2D canvas.');
  return [canvas, ctx];
}

/** Point projection from the X-ray source below the table to the detector above it; patient left is on screen right. */
export function projector(pose: Pose, size: number): (p: P3) => [number, number, number] {
  const [c, s] = [Math.cos(pose.rao * DEG), Math.sin(pose.rao * DEG)];
  const [cc, cs] = [Math.cos(pose.cranial * DEG), Math.sin(pose.cranial * DEG)];
  const k = size / pose.fov;
  return ([px, py, pz]) => {
    const x = px - pose.x;
    const a = -(py - 8);
    const h = pz - pose.z;
    const u = x * c + a * s;
    const w = a * c - x * s;
    const depth = w * cc + h * cs;
    const v = h * cc - w * cs;
    const m = 750 / Math.max(200, 750 + depth);
    return [size / 2 + u * m * k, size / 2 - v * m * k, m * k];
  };
}

/** Breathing lifts the upper abdomen and the heartbeat shakes the chest: small motion of vessels and devices over bone. */
function alive(p: P3, time: number, still: boolean): P3 {
  if (still) return p;
  const [x, y, z] = p;
  const belly = Math.exp(-(((z - 120) / 90) ** 2));
  const chest = Math.exp(-(((z - 260) / 60) ** 2));
  const breath = Math.sin(time * 1.35) ** 3 * 2.6 * belly;
  const beat = Math.max(0, Math.sin(time * 7.8)) ** 4 * 1.3 * chest;
  return [x + beat, y, z + breath - beat * 0.8];
}

const poseKey = (p: Pose): string =>
  `${p.rao.toFixed(1)}|${p.cranial.toFixed(1)}|${p.x.toFixed(1)}|${p.z.toFixed(1)}|${p.fov}`;

/** A cylinder's thickness across its width. */
const ROUND = [
  [1, 0.18],
  [0.93, 0.42],
  [0.8, 0.64],
  [0.6, 0.83],
  [0.3, 1],
] as const;
const THIN = [
  [1, 0.55],
  [0.55, 1],
] as const;

/** Strokes a smooth curve through projected points. */
function smooth(g: CanvasRenderingContext2D, pts: readonly (readonly [number, number, number])[]): void {
  g.beginPath();
  const first = pts[0];
  if (!first) return;
  g.moveTo(first[0], first[1]);
  for (let i = 1; i + 1 < pts.length; i += 1) {
    const [a, b] = [pts[i], pts[i + 1]];
    if (a && b) g.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  }
  const end = pts[pts.length - 1];
  if (end) g.lineTo(end[0], end[1]);
  g.stroke();
}

export class XRay {
  /** Freezes breathing and heartbeat, for the reference picture. */
  private steady = false;
  private readonly out: CanvasRenderingContext2D;
  private readonly tools = make(SIZE, true);
  private readonly glow = make(SIZE, true);
  private readonly bones = make();
  private bonesKey = '';
  private readonly gpu = Gpu.create(SIZE);
  private readonly dye = make(SIZE, true);
  private readonly held = make();
  readonly reference = make(384);
  /** Highest contrast each node reached in the latest run: the roadmap. */
  peak: Float32Array | null = null;
  roadmap = false;
  private runStart = -1;
  private frame = 0;
  private exposed = false;

  constructor(readonly canvas: HTMLCanvasElement) {
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser has no 2D canvas.');
    this.out = ctx;
    this.out.fillStyle = '#0b0d0f';
    this.out.fillRect(0, 0, SIZE, SIZE);
    this.held[1].drawImage(canvas, 0, 0);
  }

  /** Vessels as soft cylinders on white, darkest where contrast is densest. */
  private contrast(
    sim: Sim,
    pose: Pose,
    level: (node: number) => number,
    stains: boolean,
    twig: (node: number, delay: number) => number = (n) => level(n) * 0.9,
  ): boolean {
    const [canvas, g] = this.dye;
    const flat = projector(pose, SIZE);
    const to = (p: P3) => flat(alive(p, sim.time, this.steady));
    const { tree } = sim;
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.globalCompositeOperation = 'darken';
    g.lineCap = 'round';
    let any = false;
    // Contrast in tissue has no edge: many soft lobes, scattered the same way every time, build an uneven cloud.
    const cloud = (p: P3, r: number, a: number, seed: number, lobes = 22, fall = 0) => {
      if (a < 0.01) return;
      any = true;
      g.globalCompositeOperation = 'multiply';
      const each = 1 - (1 - Math.min(0.92, a)) ** (3.4 / lobes);
      for (let k = 0; k < lobes; k += 1) {
        const f = (k + 0.5) / lobes;
        const turn = k * 2.39996 + seed;
        const rough = Math.sin(k * 12.9898 + seed * 78.233) * 0.5;
        const far = r * Math.sqrt(f) * (0.72 + rough * 0.42);
        const [x, y, m] = to([
          p[0] + Math.cos(turn) * far * (1 - fall * 0.45),
          p[1],
          p[2] + Math.sin(turn) * far - fall * r * f * 0.9,
        ]);
        const R = r * m * (0.52 + rough * 0.3);
        const grad = g.createRadialGradient(x, y, 0, x, y, R);
        for (const [at, w] of [
          [0, 1],
          [0.35, 0.78],
          [0.65, 0.3],
          [1, 0],
        ] as const) {
          const v = Math.round(255 * (1 - each * w));
          grad.addColorStop(at, `rgb(${v},${v},${v})`);
        }
        g.fillStyle = grad;
        g.fillRect(x - R, y - R, 2 * R, 2 * R);
      }
      g.globalCompositeOperation = 'darken';
    };
    if (stains) {
      for (const v of tree.vessels) {
        if (v.def.blush === undefined) continue;
        const end = v.start + v.count - 1;
        const c = stain(sim.injections, end, sim.time);
        const p = at(tree, end);
        const prev = at(tree, end - 2);
        cloud(
          [p[0] + (p[0] - prev[0]) * 1.5, p[1], p[2] + (p[2] - prev[2]) * 1.5],
          v.def.blush * 1.15,
          c * 0.3,
          v.start,
        );
      }
      sim.def.lesions.forEach((l, i) => {
        if (l.kind === 'tumor') {
          const v = need(tree, l.vessel);
          const end = v.start + v.count - 1;
          const closed = l.stops.every((id) => isDone(sim, id));
          const c = Math.max(
            stain(sim.injections, end, sim.time),
            concentration(sim.injections, end, sim.time) * 0.7,
          );
          if (!closed) cloud(at(tree, end), l.radius * 1.1, c * 0.72, i + 3, 30);
        }
        if (l.kind === 'bleed') {
          const p = at(tree, nodeAt(need(tree, l.vessel), l.at));
          const pool = sim.pool[i] ?? 0;
          cloud(
            [p[0], p[1], p[2] - pool * 3],
            3 + pool * 11,
            Math.min(0.9, pool * 2.6),
            i + 1,
            26,
            0.6 * pool,
          );
          void bleeding;
        }
      });
    }
    for (const v of tree.vessels) {
      let prev = to(at(tree, v.start));
      const flows = v.count;
      for (let i = 1; i < flows; i += 1) {
        const node = v.start + i;
        const cur = to(at(tree, node));
        const back = level(Math.max(v.start, node - 2));
        const c = (back + level(node) + level(Math.min(v.start + flows - 1, node + 2))) / 3;
        const r = tree.r[node] ?? 1;
        if (
          c > 0.012 &&
          r > 0 &&
          Math.max(cur[0], prev[0]) > -30 &&
          Math.min(cur[0], prev[0]) < SIZE + 30 &&
          Math.max(cur[1], prev[1]) > -30 &&
          Math.min(cur[1], prev[1]) < SIZE + 30
        ) {
          any = true;
          // Attenuation along the ray grows with the vessel's thickness.
          const full = 1 - Math.exp(-c * (0.42 + 0.4 * r));
          for (const [w, k] of r * cur[2] < 2 ? THIN : ROUND) {
            const g8 = Math.round(255 * (1 - full * k * 0.95));
            g.strokeStyle = `rgb(${g8},${g8},${g8})`;
            g.lineWidth = Math.max(0.9, 2 * r * cur[2] * w);
            g.beginPath();
            g.moveTo(prev[0], prev[1]);
            g.lineTo(cur[0], cur[1]);
            g.stroke();
          }
        }
        prev = cur;
      }
    }
    // Small arteries beyond the ones a device can enter.
    for (const t of twigsOf(tree)) {
      const c = twig(t.node, t.delay);
      if (c < 0.03) continue;
      const pts = t.pts.map(to);
      const mid = pts[1];
      if (!mid || mid[0] < -40 || mid[1] < -40 || mid[0] > SIZE + 40 || mid[1] > SIZE + 40) continue;
      any = true;
      const v = Math.round(255 * (1 - (1 - Math.exp(-c * (0.2 + 0.62 * t.r))) * 0.9));
      g.strokeStyle = `rgb(${v},${v},${v})`;
      g.lineWidth = Math.max(0.8, 2 * t.r * mid[2]);
      smooth(g, pts);
    }
    g.globalCompositeOperation = 'source-over';
    return any;
  }

  private line(
    g: CanvasRenderingContext2D,
    pts: readonly [number, number, number][],
    width: number,
    style: string,
  ): void {
    g.strokeStyle = style;
    g.lineWidth = width;
    smooth(g, pts);
  }

  private devices(g: CanvasRenderingContext2D, sim: Sim, pose: Pose, map: boolean): void {
    const flat = projector(pose, SIZE);
    const to = (p: P3) => flat(alive(p, sim.time, this.steady));
    const alpha = 1;
    const { nav, tree } = sim;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    nav.units.forEach((u, k) => {
      const pts = shapeOf(nav, u).map(to);
      const m = pts[pts.length - 1]?.[2] ?? 2;
      const wire = u.def.role === 'wire';
      // Drawn a little wide: a monitor is smaller than the real one.
      const w = Math.max(wire ? 1.9 : 3, u.def.od * m * (wire ? 1.2 : 1.45));
      if (map) {
        this.line(g, pts, w * 1.15 + 2.5, 'rgba(4,8,12,.55)');
        this.line(g, pts, w * 1.15, wire ? '#dfe7ec' : u.def.role === 'micro' ? '#f2b84b' : '#3ea9c4');
        this.line(g, pts, w * 0.4, 'rgba(255,255,255,.55)');
        return;
      }
      if (wire) {
        // Inside a catheter only the core shows; the platinum tip is the densest part.
        this.line(g, pts, w * 0.9, 'rgba(12,13,14,.74)');
        this.line(g, pts.slice(-11), w * 1.12, 'rgba(6,7,8,.8)');
        return;
      }
      // A braided wall: denser at both edges, with a lumen that reads lighter.
      this.line(g, pts, w, 'rgba(16,18,20,.62)');
      this.line(g, pts, w * 0.52, 'rgba(255,255,255,.2)');
      const micro = u.def.role === 'micro';
      const tip = pts.slice(-2);
      g.lineCap = 'butt';
      this.line(g, tip, w * 1.1, 'rgba(6,7,8,.88)');
      if (micro) this.line(g, pts.slice(-12, -11 + 1), w * 1.1, 'rgba(6,7,8,.8)');
      g.lineCap = 'round';
      void k;
    });
    for (const e of sim.emboli) {
      const p = at(tree, e.node);
      const [x, y, m] = to(p);
      const r = Math.max(2.2, tree.r0[e.node] ?? 1) * m;
      g.strokeStyle = map ? '#ffd58a' : `rgba(6,7,8,${0.9 * alpha})`;
      g.lineWidth = Math.max(1, 0.35 * m);
      if (e.kind === 'coil' || e.kind === 'plug') {
        g.beginPath();
        for (let k = 0; k < 46; k += 1) {
          const t = k * 0.75 + e.seed;
          const px = x + Math.cos(t) * r * (0.75 + 0.3 * Math.sin(k * 1.9 + e.seed));
          const py =
            y + Math.sin(t) * r * (0.75 + 0.3 * Math.cos(k * 1.3)) + Math.sin(k * 0.4 + e.seed) * r * 0.7;
          if (k === 0) g.moveTo(px, py);
          else g.lineTo(px, py);
        }
        g.stroke();
      }
    }
    for (const d of sim.placed) {
      const p = at(tree, d.node);
      const before = to(at(tree, Math.max(0, d.node - 3)));
      const after = to(at(tree, Math.min(tree.pos.length - 1, d.node + 3)));
      const [x, y, m] = to(p);
      if (['sample', 'pressure', 'biopsy', 'needle', 'aspirate', 'balloon', 'stentriever'].includes(d.kind))
        continue;
      const dir = Math.atan2(after[1] - before[1], after[0] - before[0]);
      g.save();
      g.translate(x, y);
      g.rotate(d.kind === 'filter' ? 0 : dir);
      g.strokeStyle = map ? '#ffd58a' : `rgba(10,11,12,${0.62 * alpha})`;
      g.lineWidth = Math.max(1, 0.32 * m);
      const R = d.radius * m;
      g.beginPath();
      if (d.kind === 'filter') {
        for (let k = -3; k <= 3; k += 1) {
          g.moveTo(0, -24 * m);
          g.quadraticCurveTo((k / 3) * R * 0.8, -12 * m, (k / 3) * R, 14 * m);
        }
        g.moveTo(0, -24 * m);
        g.arc(0, -26 * m, 1.4 * m, 1.5, 7);
      } else {
        const L = (d.kind === 'occlusion' ? 9 : 14) * m;
        for (let k = -5; k < 5; k += 1) {
          g.moveTo((k / 5) * L, -R);
          g.lineTo(((k + 1) / 5) * L, R);
          g.moveTo((k / 5) * L, R);
          g.lineTo(((k + 1) / 5) * L, -R);
        }
      }
      g.stroke();
      g.restore();
    }
    if (sim.rail !== null) {
      // Balloon or stent on its wire: two marker bands and the shape while it opens.
      const at0 = this.onRoute(sim, sim.rail - 11);
      const at1 = this.onRoute(sim, sim.rail + 11);
      const [a, b] = [to(at0), to(at1)];
      const m = a[2];
      if (sim.acting > 0 || sim.pressure > 0) {
        const grow = Math.min(1, Math.max(sim.acting, sim.pressure / 8));
        this.line(
          g,
          [a, b],
          Math.max(3, sim.size * m * grow),
          map ? 'rgba(255,213,138,.55)' : 'rgba(12,13,14,.38)',
        );
      } else this.line(g, [a, b], 2.4 * m, map ? 'rgba(255,213,138,.8)' : 'rgba(16,18,20,.45)');
      for (const q of [a, b]) {
        g.fillStyle = map ? '#fff' : '#060708';
        g.beginPath();
        g.arc(q[0], q[1], 1.3 * m, 0, 7);
        g.fill();
      }
    }
  }

  private onRoute(sim: Sim, arc: number): V3 {
    const { nav } = sim;
    let i = nav.arc.findIndex((a) => a >= arc);
    if (i < 0) i = nav.arc.length - 1;
    return at(sim.tree, nav.route[Math.max(0, i)] ?? 0);
  }

  dispose(): void {
    this.gpu?.dispose();
  }

  draw(sim: Sim, mode: Mode, target: { node: number; label: string } | null): void {
    const g = this.out;
    const pose: Pose = sim.view;
    if (mode === 'map') return this.map(sim, pose, target);
    if (mode === 'hold' && !(this.gpu?.ready && !this.exposed)) {
      g.drawImage(this.held[0], 0, 0);
      return;
    }
    if (this.gpu?.ready) this.exposed = true;
    const dsa = mode === 'dsa';
    if (dsa && sim.run && this.runStart !== sim.run.start) {
      this.runStart = sim.run.start;
      this.peak = new Float32Array(sim.tree.pos.length);
    }
    this.frame += 1;
    const levels = (node: number) => concentration(sim.injections, node, sim.time);
    if (dsa && this.peak)
      for (let i = 0; i < this.peak.length; i += 1) this.peak[i] = Math.max(this.peak[i] ?? 0, levels(i));

    // Roadmap: the latest run, white under the live devices.
    let road: HTMLCanvasElement | null = null;
    if (!dsa && this.roadmap && this.peak) {
      const { peak } = this;
      if (this.contrast(sim, pose, (n) => peak[n] ?? 0, false)) {
        const [c, d] = this.glow;
        d.globalCompositeOperation = 'source-over';
        d.fillStyle = '#fff';
        d.fillRect(0, 0, SIZE, SIZE);
        d.globalCompositeOperation = 'difference';
        d.drawImage(this.dye[0], 0, 0);
        road = c;
      }
    }
    this.contrast(sim, pose, levels, true, (n, delay) => concentration(sim.injections, n, sim.time - delay));
    const [toolCanvas, t] = this.tools;
    t.globalCompositeOperation = 'source-over';
    t.fillStyle = '#fff';
    t.fillRect(0, 0, SIZE, SIZE);
    this.devices(t, sim, pose, false);

    // The mask is taken as the run starts; breathing since then leaves faint edges.
    const mask = dsa && sim.time - (sim.run?.start ?? 0) < 0.45;
    const since = Math.sin(sim.time * 1.35) ** 3 - Math.sin((sim.run?.start ?? 0) * 1.35) ** 3;
    if (this.gpu) {
      const picture = this.gpu.draw(pose, {
        dye: this.dye[0],
        tools: toolCanvas,
        road,
        dsa: dsa && !mask,
        drift: [0.5 + since * 0.4, 0.6 + since * 1.6],
      });
      g.globalCompositeOperation = 'source-over';
      g.drawImage(picture, 0, 0);
    } else {
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = dsa ? '#c3c6c8' : '#7d8184';
      g.fillRect(0, 0, SIZE, SIZE);
      if (road) {
        g.globalCompositeOperation = 'screen';
        g.globalAlpha = 0.4;
        g.drawImage(road, 0, 0);
        g.globalAlpha = 1;
      }
      g.globalCompositeOperation = 'multiply';
      g.drawImage(this.dye[0], 0, 0);
      g.globalAlpha = dsa ? 0.16 : 1;
      g.drawImage(toolCanvas, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
    this.held[1].drawImage(this.canvas, 0, 0);
    if (dsa && this.peak && sim.time - (sim.run?.start ?? 0) > 0.8) this.saveReference(sim, pose);
  }

  /** The reference monitor keeps the fullest picture of the latest run. */
  private saveReference(sim: Sim, pose: Pose): void {
    const { peak } = this;
    if (!peak || this.frame % 4 !== 0) return;
    this.steady = true;
    this.contrast(sim, pose, (n) => peak[n] ?? 0, true);
    this.steady = false;
    const [c, g] = this.reference;
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#c3c6c8';
    g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = 'multiply';
    g.drawImage(this.dye[0], 0, 0, c.width, c.height);
    g.globalCompositeOperation = 'source-over';
  }

  private map(sim: Sim, pose: Pose, target: { node: number; label: string } | null): void {
    const g = this.out;
    const to = projector(pose, SIZE);
    const { tree } = sim;
    g.globalCompositeOperation = 'source-over';
    const sky = g.createRadialGradient(SIZE / 2, SIZE / 2, 60, SIZE / 2, SIZE / 2, SIZE * 0.75);
    sky.addColorStop(0, '#16202a');
    sky.addColorStop(1, '#07090c');
    g.fillStyle = sky;
    g.fillRect(0, 0, SIZE, SIZE);
    if (this.gpu?.ready) {
      const key = poseKey(pose);
      if (key !== this.bonesKey) {
        const picture = this.gpu.bones(pose);
        const [, b] = this.bones;
        b.clearRect(0, 0, SIZE, SIZE);
        if (picture) b.drawImage(picture, 0, 0);
        this.bonesKey = key;
      }
      g.drawImage(this.bones[0], 0, 0);
    }
    g.lineCap = 'round';
    const vein = sim.def.system === 'vein';
    const list = tree.vessels.map((v) => {
      const pts: [number, number, number][] = [];
      for (let i = v.start; i < v.start + v.count; i += 1) pts.push(to(at(tree, i)));
      return { v, pts, depth: at(tree, v.start + (v.count >> 1))[1] };
    });
    list.sort((a, b) => b.depth - a.depth);
    for (const [w, light, dark] of [
      [1.14, '#1d0506', '#070e1c'],
      [1, '#6d1519', '#1c3463'],
      [0.88, '#85191e', '#254179'],
      [0.76, '#9a2126', '#2e4f8e'],
      [0.62, '#ac2c31', '#385da0'],
      [0.48, '#bb3b3f', '#456db2'],
      [0.34, '#c94f51', '#5680c4'],
      [0.2, '#d76a68', '#6f97d5'],
      [0.09, '#e58f89', '#93b4e6'],
    ] as const) {
      for (const { v, pts } of list) {
        const pulmonary = vein && v.flow === 1;
        g.strokeStyle = vein && !pulmonary ? dark : light;
        for (let i = 1; i < pts.length; i += 1) {
          const [a, b] = [pts[i - 1], pts[i]];
          const r = tree.r[v.start + i] ?? 0;
          if (
            !a ||
            !b ||
            r === 0 ||
            (b[0] < -40 && a[0] < -40) ||
            (b[0] > SIZE + 40 && a[0] > SIZE + 40) ||
            (b[1] < -40 && a[1] < -40) ||
            (b[1] > SIZE + 40 && a[1] > SIZE + 40)
          )
            continue;
          g.globalAlpha = w > 1.1 ? 0.55 : 1;
          g.lineWidth = Math.max(1, 2 * r * b[2] * w);
          g.beginPath();
          g.moveTo(a[0], a[1]);
          g.lineTo(b[0], b[1]);
          g.stroke();
        }
      }
    }
    g.globalAlpha = 1;
    this.devices(g, sim, pose, true);
    g.font = '600 15px ui-sans-serif, system-ui, sans-serif';
    g.textBaseline = 'middle';
    const used: [number, number][] = [];
    for (const { v, pts } of list) {
      const p = pts[Math.floor(pts.length * 0.55)];
      if (
        !p ||
        p[0] < 20 ||
        p[0] > SIZE - 130 ||
        p[1] < 46 ||
        p[1] > SIZE - 40 ||
        (tree.r[v.start + 1] ?? 0) === 0
      )
        continue;
      if (used.some(([x, y]) => Math.abs(x - p[0]) < 150 && Math.abs(y - p[1]) < 19)) continue;
      used.push([p[0], p[1]]);
      g.lineWidth = 3.5;
      g.strokeStyle = 'rgba(7,9,12,.85)';
      g.strokeText(v.def.name, p[0] + 12, p[1]);
      g.fillStyle = '#e6edf3';
      g.fillText(v.def.name, p[0] + 12, p[1]);
    }
    if (target) {
      const [x, y] = to(at(tree, target.node));
      const r = 16 + 3 * Math.sin(sim.time * 5);
      g.strokeStyle = '#f2b84b';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.stroke();
    }
    void leader;
  }
}
