import { useEffect, useRef } from 'react';
import type { Sim } from '../sim/sim';

/** The patient monitor: three sweeping traces with their numbers, drawn from the simulated heart rate and pressures. */

const bump = (x: number, at: number, w: number): number => Math.exp(-(((x - at) / w) ** 2));
/** One beat, phase 0 to 1. */
const ecg = (x: number): number =>
  0.12 * bump(x, 0.16, 0.028) -
  0.14 * bump(x, 0.262, 0.01) +
  bump(x, 0.285, 0.0115) -
  0.24 * bump(x, 0.312, 0.012) +
  0.24 * bump(x, 0.52, 0.045);
const pulse = (x: number): number => {
  const t = (x + 0.62) % 1;
  return t < 0.13
    ? Math.sin((t / 0.13) * 1.57)
    : Math.exp(-(t - 0.13) * 2.7) * (1 - 0.1 * bump(t, 0.36, 0.03)) + 0.09 * bump(t, 0.43, 0.05);
};

const ROWS = [
  { color: '#4be08a', wave: ecg, low: -0.3, high: 1.1 },
  { color: '#ff6b5e', wave: pulse, low: -0.1, high: 1.15 },
  { color: '#5cc8ff', wave: (x: number) => pulse((x + 0.93) % 1) ** 1.25, low: -0.15, high: 1.2 },
] as const;

export function Hemo({ sim }: { readonly sim: Sim }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext('2d');
    if (!el || !g) return;
    const [W, H] = [el.width, el.height];
    g.clearRect(0, 0, W, H);
    let frame = 0;
    let before = sim.time;
    let x = 0;
    let phase = 0;
    const last: number[] = [];
    const loop = () => {
      frame = requestAnimationFrame(loop);
      let left = Math.min(0.2, sim.time - before);
      before = sim.time;
      while (left > 0) {
        const dt = Math.min(0.006, left);
        left -= dt;
        phase = (phase + (dt * sim.hr) / 60) % 1;
        const nx = x + dt * 92;
        g.clearRect(nx, 0, 14, H);
        ROWS.forEach((row, i) => {
          const h = H / 3;
          const strength = i === 0 ? 1 : i === 1 ? Math.min(1, sim.sbp / 130) : 0.95;
          const v = row.wave(phase) * strength;
          const y = h * i + h * 0.92 - ((v - row.low) / (row.high - row.low)) * h * 0.82;
          g.strokeStyle = row.color;
          g.lineWidth = 2.4;
          g.lineJoin = 'round';
          g.beginPath();
          g.moveTo(x, last[i] ?? y);
          g.lineTo(nx, y);
          g.stroke();
          last[i] = y;
        });
        x = nx;
        if (x > W) {
          x = 0;
          g.clearRect(0, 0, 14, H);
        }
      }
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [sim]);
  const dia = Math.round(sim.sbp * 0.62);
  const rows = [
    ['HR', Math.round(sim.hr), '', '#4be08a', sim.hr > 125],
    [
      'ART',
      `${Math.round(sim.sbp)}/${dia}`,
      `(${Math.round((sim.sbp + 2 * dia) / 3)})`,
      '#ff6b5e',
      sim.sbp < 90,
    ],
    ['SpO₂', Math.round(sim.spo2), '%', '#5cc8ff', sim.spo2 < 88],
  ] as const;
  return (
    <div className="relative grid grid-cols-[minmax(0,1fr)_6.4rem] bg-black" data-testid="vitals">
      <canvas ref={canvas} width={420} height={330} className="h-full max-h-44 w-full" aria-hidden />
      <div className="grid grid-rows-3 py-1">
        {rows.map(([name, value, extra, color, alarm]) => (
          <div
            key={name}
            className={`flex flex-col justify-center px-2 leading-none ${alarm ? 'animate-pulse bg-danger-400/20 motion-reduce:animate-none' : ''}`}
            style={{ color }}
          >
            <span className="text-[11px]">
              {name} <span className="opacity-70">{extra}</span>
            </span>
            <span
              className={`mt-1 font-medium tabular-nums ${name === 'ART' ? 'text-[1.3rem]' : 'text-[1.7rem]'}`}
            >
              {value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
