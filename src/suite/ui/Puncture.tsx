import { useEffect, useRef, useState } from 'react';
import { readGamepad } from '../../input/sources/gamepad';
import { Button } from '../../ui/primitives';
import type { CaseDef } from '../content/types';

/** Speckled tissue as an ultrasound machine shows it: skin, fat, fascia, then muscle. Made once. */
function tissueOf(W: number, H: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [W, H];
  const g = canvas.getContext('2d');
  if (!g) return canvas;
  const image = g.createImageData(W, H);
  const rough = new Float32Array(W * H).map(() => Math.random());
  const bump = (y: number, at: number, w: number) => Math.exp(-(((y - at) / w) ** 2));
  for (let j = 0; j < H; j += 1)
    for (let i = 0; i < W; i += 1) {
      const x = i / W;
      // Speckle: noise smeared sideways, more so with depth, as the beam widens.
      const reach = 2 + Math.floor((j / H) * 4);
      let n = 0;
      for (let k = -reach; k <= reach; k += 1)
        n +=
          (rough[j * W + Math.min(W - 1, Math.max(0, i + k))] ?? 0) +
          (rough[Math.min(H - 1, j + 1) * W + Math.min(W - 1, Math.max(0, i + k))] ?? 0);
      n = (n / (4 * reach + 2) - 0.5) * Math.sqrt(4 * reach + 2) * 1.5;
      const y = j / H + Math.sin(x * 5 + 1) * 0.008 + Math.sin(x * 17) * 0.003;
      const fat = bump(y, 0.15, 0.09) * (0.13 + 0.1 * Math.max(0, Math.sin(x * 21 + Math.sin(y * 60) * 1.6)));
      const muscle = y > 0.27 ? 0.2 + 0.09 * Math.sin(y * 150 + x * 9 + Math.sin(x * 14) * 2) : 0.12;
      const lines =
        0.75 * bump(y, 0.018, 0.014) +
        0.5 * bump(y, 0.255, 0.006) +
        0.32 * bump(y, 0.28, 0.004) +
        0.4 * bump(y + x * 0.05, 0.79, 0.008);
      const base = (muscle + fat + lines) * (1 - 0.45 * (j / H));
      const v = 255 * Math.max(0.015, base * (0.95 + n * 0.75));
      const at = (j * W + i) * 4;
      image.data[at] = v * 0.97;
      image.data[at + 1] = v;
      image.data[at + 2] = v * 1.03;
      image.data[at + 3] = 255;
    }
  g.putImageData(image, 0, 0);
  return canvas;
}

/** Ultrasound-guided puncture: center the needle over the vessel, advance to the lumen, see the flash. */
export function Puncture({
  def,
  onDone,
  onMiss,
}: {
  readonly def: CaseDef;
  readonly onDone: () => void;
  readonly onMiss: (text: string) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // Shown as the other pictures are, patient's right on the left. In the groin the vein is medial to the artery, so
  // the pair swaps sides between the two groins; in the right neck the jugular vein is lateral to the carotid.
  const veinOnRight = def.access.label.startsWith('Right common femoral');
  const state = useRef({
    x: veinOnRight ? 0.7 : 0.3,
    depth: 0,
    done: 0,
    hit: '',
    keys: new Set<string>(),
    hold: { x: 0, y: 0 },
  });
  const [message, setMessage] = useState('Center the needle over the target, then advance.');
  const [flash, setFlash] = useState(false);
  const vein = def.system === 'vein';
  useEffect(() => {
    const s = state.current;
    const el = canvas.current;
    const g = el?.getContext('2d');
    if (!el || !g) return;
    const down = (e: KeyboardEvent) => {
      s.keys.add(e.code);
      if (e.code.startsWith('Arrow')) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => s.keys.delete(e.code);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    const [W, H] = [el.width, el.height];
    const tissue = tissueOf(W, H);
    const artery = { x: veinOnRight ? 0.4 : 0.6, y: 0.5, r: 0.085 };
    const cava = { x: veinOnRight ? 0.6 : 0.4, y: 0.54, r: 0.115 };
    let frame = 0;
    let last = performance.now();
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const { pad } = readGamepad(navigator);
      const k = (a: string, b: string) => (s.keys.has(a) || s.keys.has(b) ? 1 : 0);
      const ax = pad?.axes[0] ?? 0;
      const ay = pad?.axes[1] ?? 0;
      if (s.done === 0) {
        s.x = Math.max(
          0.15,
          Math.min(
            0.85,
            s.x +
              (k('ArrowRight', 'KeyD') - k('ArrowLeft', 'KeyA') + s.hold.x + (Math.abs(ax) > 0.2 ? ax : 0)) *
                dt *
                0.25,
          ),
        );
        // Pushing needs the needle to start above the skin each pass.
        s.depth = Math.max(
          0,
          s.depth +
            (k('ArrowDown', 'KeyS') - k('ArrowUp', 'KeyW') + s.hold.y + (Math.abs(ay) > 0.2 ? ay : 0)) *
              dt *
              0.28,
        );
      }
      const press = Math.min(1, s.depth * 1.2);
      const t = now / 1000;
      const beat = 1 + 0.07 * Math.max(0, Math.sin(t * 7));
      const tip = { x: s.x, y: 0.06 + s.depth };
      const inside = (v: typeof artery) => Math.hypot(tip.x - v.x, tip.y - v.y) < v.r * 0.78;
      if (s.done === 0) {
        const good = vein ? cava : artery;
        const wrong = vein ? artery : cava;
        if (inside(good)) {
          s.done = now;
          setFlash(true);
          setMessage(
            vein
              ? 'Dark venous return. Wire and sheath are in.'
              : 'Bright pulsatile flash. Wire and sheath are in.',
          );
        } else if (inside(wrong)) {
          onMiss(
            vein ? 'Punctured the artery instead of the vein.' : 'Punctured the vein instead of the artery.',
          );
          setMessage(
            vein
              ? 'Bright, pulsatile blood: that is the artery. Pull back and hold pressure.'
              : 'Dark, slow blood: that is the vein. Pull back and try again.',
          );
          s.depth = 0;
        } else if (tip.y > 0.8) {
          setMessage('Too deep: you passed the vessel. Pull back and center first.');
          s.depth = 0;
        }
      }
      // The probe is never quite still.
      g.drawImage(tissue, Math.sin(t * 0.9) * 1.2, Math.sin(t * 1.3) * 0.8, W, H);
      const lumen = (v: typeof artery, squash: number, scale: number, wall: number) => {
        const [x, y, rx] = [v.x * W, v.y * H, v.r * W * scale];
        const ry = rx * squash;
        // Fluid lets more sound through: the tissue below is brighter.
        const glow = g.createLinearGradient(0, y + ry * 0.7, 0, H);
        glow.addColorStop(0, 'rgba(225,230,235,.26)');
        glow.addColorStop(1, 'rgba(225,230,235,0)');
        g.fillStyle = glow;
        g.globalAlpha = 0.16;
        for (let k = 0; k < 7; k += 1) {
          const half = rx * (0.95 - k * 0.1);
          g.fillRect(x - half, y + ry * 0.6, half * 2, H);
        }
        g.globalAlpha = 1;
        g.save();
        g.translate(x, y);
        g.scale(1, squash);
        const fill = g.createRadialGradient(0, 0, 0, 0, 0, rx * 1.16);
        fill.addColorStop(0, 'rgba(5,6,8,.97)');
        fill.addColorStop(0.8, 'rgba(8,9,11,.95)');
        fill.addColorStop(0.87, `rgba(205,210,214,${wall})`);
        fill.addColorStop(1, 'rgba(120,124,128,0)');
        g.fillStyle = fill;
        g.beginPath();
        g.arc(0, 0, rx * 1.16, 0, 7);
        g.fill();
        g.restore();
        // Walls that face the beam shine.
        g.strokeStyle = `rgba(240,243,246,${wall})`;
        g.lineWidth = 2.5;
        for (const from of [-2.1, 1.05]) {
          g.beginPath();
          g.ellipse(x, y, rx * 0.98, ry * 0.98, 0, from, from + 1.05);
          g.stroke();
        }
      };
      lumen(cava, vein ? 0.85 : 0.82 - press * 0.25, 1, 0.3);
      lumen(artery, 1, beat, 0.62);
      const [nx, ny] = [tip.x * W, tip.y * H];
      // The needle: a bright shaft, its echoes, and the tip.
      const shaft = g.createLinearGradient(0, 0, 0, ny);
      shaft.addColorStop(0, 'rgba(235,240,244,.35)');
      shaft.addColorStop(1, 'rgba(255,255,255,.95)');
      g.lineCap = 'round';
      for (const [dx, w, a] of [
        [0, 3, 1],
        [6, 1.5, 0.28],
        [11, 1.2, 0.14],
      ] as const) {
        g.globalAlpha = a;
        g.strokeStyle = shaft;
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(nx + dx, 0);
        g.lineTo(nx + dx, ny);
        g.stroke();
      }
      g.globalAlpha = 1;
      const spark = g.createRadialGradient(nx, ny, 0, nx, ny, 12);
      spark.addColorStop(0, 'rgba(255,255,255,.95)');
      spark.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = spark;
      g.fillRect(nx - 12, ny - 12, 24, 24);
      g.strokeStyle = 'rgba(255,211,77,.4)';
      g.setLineDash([3, 9]);
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(nx, ny + 8);
      g.lineTo(nx, H);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = 'rgba(255,255,255,.85)';
      g.font = '600 15px ui-sans-serif, system-ui, sans-serif';
      g.textBaseline = 'alphabetic';
      g.fillText('R', 12, H - 14);
      g.fillText('L', W - 38, H - 14);
      // Depth marks.
      g.fillStyle = 'rgba(255,255,255,.6)';
      for (let i = 1; i < 8; i += 1) g.fillRect(W - (i % 2 ? 9 : 15), (i * H) / 8, i % 2 ? 6 : 12, 1.5);
      if (s.done > 0 && now - s.done > 1100) {
        cancelAnimationFrame(frame);
        onDone();
      }
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [onDone, onMiss, vein, veinOnRight]);
  const hold = (x: number, y: number) => ({
    onPointerDown: () => (state.current.hold = { x, y }),
    onPointerUp: () => (state.current.hold = { x: 0, y: 0 }),
    onPointerLeave: () => (state.current.hold = { x: 0, y: 0 }),
  });
  return (
    <main className="flex min-h-full items-center justify-center p-4" data-testid="puncture">
      <div className="w-full max-w-2xl">
        <h1 className="text-xl font-semibold">Access: {def.access.label}</h1>
        <p className="mt-1 text-sm leading-relaxed text-ink-300">
          {vein
            ? 'Target the vein: larger, thin-walled, flattens with pressure.'
            : 'Target the artery: round, thick-walled, pulsing. The vein beside it flattens with pressure.'}{' '}
          Use the arrow keys, the left stick or the buttons.
        </p>
        <canvas
          ref={canvas}
          width={560}
          height={420}
          className="mt-4 max-h-[58dvh] w-full rounded-lg bg-black object-contain"
        />
        <p role="status" className={`mt-3 min-h-10 text-sm ${flash ? 'text-emerald-300' : 'text-ink-100'}`}>
          {message}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button className="touch-none select-none" {...hold(-1, 0)}>
            Left
          </Button>
          <Button className="touch-none select-none" {...hold(1, 0)}>
            Right
          </Button>
          <Button variant="primary" className="touch-none select-none" {...hold(0, 1)}>
            Hold to advance
          </Button>
          <Button className="touch-none select-none" {...hold(0, -1)}>
            Pull back
          </Button>
          <Button variant="ghost" className="ml-auto" data-testid="skip-access" onClick={onDone}>
            Skip to the sheath
          </Button>
        </div>
      </div>
    </main>
  );
}
