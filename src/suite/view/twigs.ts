import type { P3 } from '../content/anatomy';
import { at, cross, len, mad, sub, unit, type Tree, type V3 } from '../sim/tree';

/** Small distal arteries for angiograms: grown once per tree, for the picture only (ILLUSTRATIVE). */
export interface Twig {
  /** Tree node that feeds it, and the extra seconds contrast needs to reach it. */
  readonly node: number;
  readonly delay: number;
  readonly pts: readonly P3[];
  readonly r: number;
}

const cache = new WeakMap<Tree, Twig[]>();
/** Vessels that leave the modeled region rather than ending in a bed. */
const THROUGH = /^(.(ica|cca|sca|ata|pta|per|cfa|sfa|pop|eia)|aorta|heart|.*ver|spin|sac|feed|tract)$/;

export function twigsOf(tree: Tree): Twig[] {
  const known = cache.get(tree);
  if (known) return known;
  const out: Twig[] = [];
  let seed = 7;
  const random = (): number => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const grow = (
    node: number,
    p: V3,
    dir: V3,
    r: number,
    length: number,
    delay: number,
    left: number,
  ): void => {
    const side = unit(cross(dir, [random() - 0.5, 1, random() - 0.5]));
    const bend = (random() - 0.5) * 0.5;
    const pts: V3[] = [p];
    let d = dir;
    for (let k = 0; k < 4; k += 1) {
      d = unit(mad(mad(d, side, bend * 0.45), [random() - 0.5, random() - 0.5, random() - 0.5], 0.42));
      pts.push(mad(pts[k] ?? p, d, length / 4));
    }
    out.push({ node, delay, pts, r });
    if (left === 0) return;
    const end = pts[4] ?? p;
    const across = unit(cross(d, [random() * 0.6 - 0.3, 1, random() * 0.6 - 0.3]));
    const lean = 0.35 + random() * 0.35;
    for (const s of [-1, 1])
      grow(
        node,
        end,
        unit(mad(mad(d, across, s * lean * (0.7 + random() * 0.6)), [0, random() - 0.5, 0], 0.5)),
        r * (0.62 + random() * 0.16),
        length * (0.66 + random() * 0.3),
        delay + length / 55,
        left - 1,
      );
  };
  for (const v of tree.vessels) {
    if (v.flow === -1 || THROUGH.test(v.def.id) || (tree.r0[v.start + 1] ?? 0) === 0) continue;
    const end = v.start + v.count - 1;
    const r = Math.min(3, tree.r0[end] ?? 1);
    const total = v.count * v.spacing;
    const p = at(tree, end);
    const dir = unit(sub(p, at(tree, end - 2)));
    const size = Math.min(26, 7 + 7 * r);
    if (!tree.vessels.some((k) => k.root === end))
      grow(end, [...p], dir, r * 0.78, size, 0.05, r > 1.6 ? 4 : 3);
    // Side branches along smaller arteries.
    if (r > 2.2) continue;
    for (let i = 4; i < v.count - 3; i += 4 + Math.floor(random() * 4)) {
      const node = v.start + i;
      const t = unit(sub(at(tree, node + 1), at(tree, node)));
      const lean = unit(cross(t, [random() - 0.5, 1, random() - 0.5]));
      const s = random() < 0.5 ? -1 : 1;
      if (len(lean) === 0 || total < 15) continue;
      grow(
        node,
        [...at(tree, node)],
        unit(mad(t, lean, s * 1.2)),
        (tree.r0[node] ?? 1) * 0.36,
        size * 0.6,
        0.12,
        2,
      );
    }
  }
  cache.set(tree, out);
  return out;
}
