import type { P3 } from '../content/anatomy';
import { concentration, stain } from '../sim/flow';
import { leader, shapeOf } from '../sim/nav';
import { bleeding, isDone, type Sim } from '../sim/sim';
import { at, need, nodeAt, type V3 } from '../sim/tree';
import { BLOBS, STROKES } from './anatomy2d';

/** Draws the monitor on 2D canvas: fluoro, DSA, roadmap, last image hold and the 3D map. Design values throughout. */

export type Mode = 'fluoro' | 'dsa' | 'hold' | 'map';
export interface Pose {
  rao: number;
  cranial: number;
  x: number;
  z: number;
  fov: number;
}

const SIZE = 768;
const DEG = Math.PI / 180;

function make(size = SIZE): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: false });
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

const poseKey = (p: Pose): string =>
  `${p.rao.toFixed(1)}|${p.cranial.toFixed(1)}|${p.x.toFixed(1)}|${p.z.toFixed(1)}|${p.fov}`;

export class XRay {
  private readonly out: CanvasRenderingContext2D;
  private readonly bg = make(SIZE / 2);
  private readonly dye = make();
  private readonly held = make();
  private readonly noise: HTMLCanvasElement[] = [];
  readonly reference = make(384);
  private bgKey = '';
  /** Highest contrast each node reached in the latest run: the roadmap. */
  peak: Float32Array | null = null;
  roadmap = false;
  private runStart = -1;
  private frame = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser has no 2D canvas.');
    this.out = ctx;
    for (let i = 0; i < 5; i += 1) {
      const [tile, t] = make(256);
      const img = t.createImageData(256, 256);
      for (let j = 0; j < img.data.length; j += 4) {
        const v = 128 + (Math.random() + Math.random() + Math.random() - 1.5) * 95;
        img.data.set([v, v, v, 255], j);
      }
      t.putImageData(img, 0, 0);
      this.noise.push(tile);
    }
    this.out.fillStyle = '#0b0d0f';
    this.out.fillRect(0, 0, SIZE, SIZE);
    this.held[1].drawImage(canvas, 0, 0);
  }

  private background(pose: Pose): void {
    const key = poseKey(pose);
    if (key === this.bgKey) return;
    this.bgKey = key;
    const [, g] = this.bg;
    const n = SIZE / 2;
    const to = projector(pose, n);
    g.globalAlpha = 1;
    g.fillStyle = '#a9acae';
    g.fillRect(0, 0, n, n);
    // Body thickness: darker in the middle of the trunk, air beyond the skin.
    const mid = to([0, 0, pose.z]);
    const half = pose.z > 500 ? 90 : pose.z > 440 ? 150 : pose.z < -200 ? 150 : 185;
    const shade = g.createLinearGradient(mid[0] - half * mid[2], 0, mid[0] + half * mid[2], 0);
    shade.addColorStop(0, 'rgba(20,22,24,0)');
    shade.addColorStop(0.18, 'rgba(20,22,24,.22)');
    shade.addColorStop(0.5, 'rgba(20,22,24,.3)');
    shade.addColorStop(0.82, 'rgba(20,22,24,.22)');
    shade.addColorStop(1, 'rgba(20,22,24,0)');
    g.fillStyle = shade;
    g.fillRect(0, 0, n, n);
    for (const b of BLOBS) {
      const [x, y, m] = to(b.p);
      const r = b.r * m;
      const ry = (b.ry ?? b.r) * m;
      if (x < -r || y < -ry || x > n + r || y > n + ry) continue;
      g.save();
      g.translate(x, y);
      g.scale(1, ry / r);
      const grad = g.createRadialGradient(0, 0, r * 0.35, 0, 0, r);
      const tone = b.light ? '222,226,228' : '18,20,22';
      grad.addColorStop(0, `rgba(${tone},${b.a})`);
      grad.addColorStop(0.8, `rgba(${tone},${b.a * 0.75})`);
      grad.addColorStop(1, `rgba(${tone},0)`);
      g.fillStyle = grad;
      g.fillRect(-r, -r, 2 * r, 2 * r);
      g.restore();
    }
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const s of STROKES) {
      const pts = s.pts.map(to);
      if (pts.every(([x, y]) => x < -60 || y < -60 || x > n + 60 || y > n + 60)) continue;
      g.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
      const tone = s.light ? '215,219,221' : '16,18,20';
      if (s.fill) {
        g.fillStyle = `rgba(${tone},${s.a * 0.62})`;
        g.fill();
      }
      const w = s.w * (pts[0]?.[2] ?? 1);
      g.strokeStyle = `rgba(${tone},${s.fill ? s.a : s.a * 0.7})`;
      g.lineWidth = Math.max(0.6, w);
      g.stroke();
      if (!s.fill && s.w > 8 && !s.light) {
        // Dense cortex at the edges of long bones.
        g.strokeStyle = `rgba(${tone},${s.a * 0.35})`;
        g.lineWidth = w * 1.14;
        g.stroke();
      }
    }
  }

  /** Vessels as soft cylinders on white, darkest where contrast is densest. */
  private contrast(sim: Sim, pose: Pose, level: (node: number) => number, stains: boolean): boolean {
    const [canvas, g] = this.dye;
    const to = projector(pose, SIZE);
    const { tree } = sim;
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.globalCompositeOperation = 'darken';
    g.lineCap = 'round';
    let any = false;
    const blob = (p: P3, r: number, a: number, soft = 0.2) => {
      if (a < 0.01) return;
      any = true;
      const [x, y, m] = to(p);
      const R = r * m;
      const grad = g.createRadialGradient(x, y, R * soft, x, y, R);
      const v = Math.round(255 * (1 - a));
      grad.addColorStop(0, `rgb(${v},${v},${v})`);
      grad.addColorStop(
        0.7,
        `rgb(${Math.round(255 - (255 - v) * 0.7)},${Math.round(255 - (255 - v) * 0.7)},${Math.round(255 - (255 - v) * 0.7)})`,
      );
      grad.addColorStop(1, '#fff');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, R, 0, 7);
      g.fill();
    };
    if (stains) {
      for (const v of tree.vessels) {
        if (v.def.blush === undefined) continue;
        const end = v.start + v.count - 1;
        const c = stain(sim.injections, end, sim.time);
        const p = at(tree, end);
        const prev = at(tree, end - 2);
        blob([p[0] + (p[0] - prev[0]) * 1.5, p[1], p[2] + (p[2] - prev[2]) * 1.5], v.def.blush, c * 0.17);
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
          if (!closed) blob(at(tree, end), l.radius, c * 0.5, 0.5);
        }
        if (l.kind === 'bleed') {
          const p = at(tree, nodeAt(need(tree, l.vessel), l.at));
          const pool = sim.pool[i] ?? 0;
          for (let k = 0; k < 6; k += 1)
            blob(
              [
                p[0] + Math.sin(k * 2.4) * (2 + pool * 9),
                p[1],
                p[2] - k * pool * 2.6 + Math.cos(k * 1.7) * 3 * pool,
              ],
              2.4 + pool * (8 - k * 0.6),
              Math.min(0.85, pool * 2.2),
              0.4,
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
        const c = level(node);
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
          const full = 1 - Math.exp(-c * (0.55 + 0.42 * r));
          for (const [w, k] of [
            [1, 0.5],
            [0.78, 0.8],
            [0.45, 1],
          ] as const) {
            const g8 = Math.round(255 * (1 - full * k * 0.93));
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
    g.globalCompositeOperation = 'source-over';
    return any;
  }

  private line(
    g: CanvasRenderingContext2D,
    pts: readonly [number, number, number][],
    width: number,
    style: string,
  ): void {
    g.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
    g.strokeStyle = style;
    g.lineWidth = width;
    g.stroke();
  }

  private devices(g: CanvasRenderingContext2D, sim: Sim, pose: Pose, map: boolean, alpha: number): void {
    const to = projector(pose, SIZE);
    const { nav, tree } = sim;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    nav.units.forEach((u) => {
      const pts = shapeOf(nav, u).map(to);
      const m = pts[pts.length - 1]?.[2] ?? 2;
      const w = Math.max(u.def.role === 'wire' ? 1.7 : 2, u.def.od * m);
      if (map)
        this.line(
          g,
          pts,
          w * 1.1,
          u.def.role === 'wire' ? '#f4f7f9' : u.def.role === 'micro' ? '#f2b84b' : '#4fb3bf',
        );
      else if (u.def.role === 'wire') this.line(g, pts, w, `rgba(10,11,12,${0.88 * alpha})`);
      else {
        this.line(g, pts, w, `rgba(16,18,20,${0.42 * alpha})`);
        this.line(g, pts, w * 0.45, `rgba(200,204,206,${0.13 * alpha})`);
        // Radiopaque tip marker.
        this.line(g, pts.slice(-3), w * 1.05, `rgba(8,9,10,${0.85 * alpha})`);
      }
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

  private grain(strength: number): void {
    const g = this.out;
    const tile = this.noise[(this.frame += 1) % this.noise.length];
    if (!tile) return;
    g.globalCompositeOperation = 'overlay';
    g.globalAlpha = strength;
    const [ox, oy] = [Math.random() * 256, Math.random() * 256];
    const k = 1.6;
    for (let x = -ox; x < SIZE; x += 256 * k)
      for (let y = -oy; y < SIZE; y += 256 * k) g.drawImage(tile, x, y, 256 * k, 256 * k);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  draw(sim: Sim, mode: Mode, target: { node: number; label: string } | null): void {
    const g = this.out;
    const pose: Pose = sim.view;
    if (mode === 'map') return this.map(sim, pose, target);
    if (mode === 'hold') {
      g.drawImage(this.held[0], 0, 0);
      return;
    }
    const dsa = mode === 'dsa';
    if (dsa && sim.run && this.runStart !== sim.run.start) {
      this.runStart = sim.run.start;
      this.peak = new Float32Array(sim.tree.pos.length);
    }
    this.background(pose);
    g.globalCompositeOperation = 'source-over';
    if (dsa) {
      g.fillStyle = '#c3c6c8';
      g.fillRect(0, 0, SIZE, SIZE);
      g.globalAlpha = sim.time - (sim.run?.start ?? 0) < 0.45 ? 1 : 0.05;
      g.drawImage(this.bg[0], 0, 0, SIZE, SIZE);
      g.globalAlpha = 1;
    } else g.drawImage(this.bg[0], 0, 0, SIZE, SIZE);
    const levels = (node: number) => concentration(sim.injections, node, sim.time);
    if (dsa && this.peak)
      for (let i = 0; i < this.peak.length; i += 1) this.peak[i] = Math.max(this.peak[i] ?? 0, levels(i));
    if (!dsa && this.roadmap && this.peak) {
      const { peak } = this;
      if (this.contrast(sim, pose, (n) => peak[n] ?? 0, false)) {
        // Inverted, so the mapped vessels glow under the live devices.
        g.globalCompositeOperation = 'lighten';
        const [, d] = this.dye;
        d.globalCompositeOperation = 'difference';
        d.fillStyle = '#fff';
        d.fillRect(0, 0, SIZE, SIZE);
        d.globalCompositeOperation = 'source-over';
        g.globalAlpha = 0.42;
        g.globalCompositeOperation = 'screen';
        g.drawImage(this.dye[0], 0, 0);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
      }
    }
    if (this.contrast(sim, pose, levels, true)) {
      g.globalCompositeOperation = 'multiply';
      g.drawImage(this.dye[0], 0, 0);
      g.globalCompositeOperation = 'source-over';
    }
    this.devices(g, sim, pose, false, dsa ? 0.16 : 1);
    this.grain(dsa ? 0.16 : 0.26);
    const edge = g.createRadialGradient(SIZE / 2, SIZE / 2, SIZE * 0.4, SIZE / 2, SIZE / 2, SIZE * 0.72);
    edge.addColorStop(0, 'rgba(0,0,0,0)');
    edge.addColorStop(1, 'rgba(0,0,0,.55)');
    g.fillStyle = edge;
    g.fillRect(0, 0, SIZE, SIZE);
    this.held[1].drawImage(this.canvas, 0, 0);
    if (dsa && this.peak && sim.time - (sim.run?.start ?? 0) > 0.8) this.saveReference(sim, pose);
  }

  /** The reference monitor keeps the fullest picture of the latest run. */
  private saveReference(sim: Sim, pose: Pose): void {
    const { peak } = this;
    if (!peak || this.frame % 4 !== 0) return;
    this.contrast(sim, pose, (n) => peak[n] ?? 0, true);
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
    g.lineCap = 'round';
    const vein = sim.def.system === 'vein';
    const list = tree.vessels.map((v) => {
      const pts: [number, number, number][] = [];
      for (let i = v.start; i < v.start + v.count; i += 1) pts.push(to(at(tree, i)));
      return { v, pts, depth: at(tree, v.start + (v.count >> 1))[1] };
    });
    list.sort((a, b) => b.depth - a.depth);
    for (const [w, light, dark] of [
      [1.12, '#3c0f12', '#0f1c33'],
      [1, '#a3373b', '#33548f'],
      [0.62, '#c9565a', '#4d74b8'],
      [0.26, '#e98f8c', '#8fb0e6'],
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
          g.globalAlpha = w > 0.9 ? 0.75 : 0.5;
          g.lineWidth = Math.max(1, 2 * r * b[2] * w);
          g.beginPath();
          g.moveTo(a[0], a[1]);
          g.lineTo(b[0], b[1]);
          g.stroke();
        }
      }
    }
    g.globalAlpha = 1;
    this.devices(g, sim, pose, true, 1);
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
