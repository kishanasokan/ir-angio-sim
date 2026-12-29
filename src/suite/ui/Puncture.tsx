import { useEffect, useRef, useState } from 'react';
import { readGamepad } from '../../input/sources/gamepad';
import { Button } from '../../ui/primitives';
import type { CaseDef } from '../content/types';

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
  const state = useRef({
    x: 0.32,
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
    const speck = Array.from({ length: 1500 }, () => [Math.random(), Math.random(), Math.random()] as const);
    const [W, H] = [el.width, el.height];
    const artery = { x: 0.6, y: 0.5, r: 0.085 };
    const cava = { x: 0.4, y: 0.54, r: 0.115 };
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
      g.fillStyle = '#050607';
      g.fillRect(0, 0, W, H);
      for (const [a, b, c] of speck) {
        const v = 50 + c * 90 * (1 - b * 0.5);
        g.fillStyle = `rgba(${v},${v},${v + 4},.55)`;
        g.fillRect(a * W, b * H, 2 + c * 7, 1.4);
      }
      for (const [y, a] of [
        [0.1, 0.35],
        [0.24, 0.2],
        [0.33, 0.28],
        [0.72, 0.18],
      ] as const) {
        g.strokeStyle = `rgba(200,205,210,${a})`;
        g.lineWidth = 3;
        g.beginPath();
        for (let x = 0; x <= W; x += 12) g.lineTo(x, y * H + Math.sin(x / 70 + y * 20) * 5);
        g.stroke();
      }
      const ring = (v: typeof artery, squash: number, scale: number) => {
        g.fillStyle = '#030303';
        g.strokeStyle = 'rgba(215,220,225,.75)';
        g.lineWidth = scale === 1 ? 2 : 4;
        g.beginPath();
        g.ellipse(v.x * W, v.y * H, v.r * W * scale, v.r * W * scale * squash, 0, 0, 7);
        g.fill();
        g.stroke();
      };
      ring(cava, vein ? 0.85 : 0.82 - press * 0.25, 1);
      ring(artery, 1, beat);
      g.strokeStyle = 'rgba(245,248,250,.9)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(tip.x * W, 0);
      g.lineTo(tip.x * W, tip.y * H);
      g.stroke();
      g.strokeStyle = 'rgba(79,179,191,.35)';
      g.setLineDash([4, 8]);
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(tip.x * W, tip.y * H);
      g.lineTo(tip.x * W, H);
      g.stroke();
      g.setLineDash([]);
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
  }, [onDone, onMiss, vein]);
  const hold = (x: number, y: number) => ({
    onPointerDown: () => (state.current.hold = { x, y }),
    onPointerUp: () => (state.current.hold = { x: 0, y: 0 }),
    onPointerLeave: () => (state.current.hold = { x: 0, y: 0 }),
  });
  return (
    <main className="flex min-h-full items-center justify-center p-4" data-testid="puncture">
      <div className="w-full max-w-xl">
        <h1 className="text-xl font-semibold">Access: {def.access.label}</h1>
        <p className="mt-1 text-sm leading-relaxed text-ink-300">
          {vein
            ? 'Target the vein: larger, thin-walled, flattens with pressure.'
            : 'Target the artery: round, thick-walled, pulsing. The vein beside it flattens with pressure.'}{' '}
          Arrow keys or left stick.
        </p>
        <canvas ref={canvas} width={560} height={420} className="mt-4 w-full rounded-xl bg-black" />
        <p role="status" className={`mt-3 min-h-10 text-sm ${flash ? 'text-emerald-300' : 'text-ink-100'}`}>
          {message}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button {...hold(-1, 0)}>Left</Button>
          <Button {...hold(1, 0)}>Right</Button>
          <Button variant="primary" {...hold(0, 1)}>
            Hold to advance
          </Button>
          <Button {...hold(0, -1)}>Pull back</Button>
          <Button variant="ghost" className="ml-auto" data-testid="skip-access" onClick={onDone}>
            Skip to the sheath
          </Button>
        </div>
      </div>
    </main>
  );
}
