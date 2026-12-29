import type { DeviceDef } from '../content/devices';

/** Line icons of the control deck, drawn for this app. */
const PATHS = {
  fluoro: 'M4 5h16M12 5v5M8 19h8M9 10h6l2 9H7z',
  latch: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6zM12 14v3',
  dsa: 'M12 21v-8M12 13c0-4-5-3-5-9M12 13c0-4 5-3 5-9M7 9 4 7M17 9l3-2',
  contrast: 'M9 3h6M12 3v4M8 7h8v9l-4 5-4-5zM8 12h8',
  roadmap: 'M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2zM9 4v14M15 6v14',
  tray: 'M3 8h18v10H3zM7 8V5h10v3M8 13h8',
  carm: 'M17 4a9 9 0 1 0 0 16M14 3h6v3h-6zM14 18h6v3h-6zM4 12H1',
  map: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5',
  pause: 'M8 5v14M16 5v14',
  lock: 'M9 7h-2a4 4 0 0 0 0 8h2M15 7h2a4 4 0 0 1 0 8h-2M8 11h8',
  pair: 'M4 8h13l-3-3M20 16H7l3 3',
  help: 'M8 5l11 7-11 7z',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  follow: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  className = 'h-5 w-5',
}: {
  readonly name: IconName;
  readonly className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** A device's own tip shape, from the curve the simulation uses. */
export function TipShape({
  def,
  className = 'h-14 w-14',
}: {
  readonly def: DeviceDef;
  readonly className?: string;
}) {
  const pts: [number, number][] = [
    [0, 0],
    [0, -26],
  ];
  const curve = Math.max(8, def.curve);
  let [x, y, a] = [0, -26, 0];
  for (let k = 0; k < 24; k += 1) {
    a += def.bend / 24;
    x += (Math.sin(a) * curve) / 24;
    y -= (Math.cos(a) * curve) / 24;
    pts.push([x, y]);
  }
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const size = Math.max(x1 - x0, y1 - y0) + 10;
  const d = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join('');
  const w = def.role === 'wire' ? size * 0.028 : size * 0.065;
  const end = pts.slice(-3).map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`);
  return (
    <svg
      viewBox={`${(x0 + x1 - size) / 2} ${(y0 + y1 - size) / 2} ${size} ${size}`}
      className={className}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path
        d={d}
        stroke={def.role === 'wire' ? '#c9d2da' : def.role === 'micro' ? '#d8a24a' : '#5f8fb8'}
        strokeWidth={w}
      />
      {def.role !== 'wire' && <path d={d} stroke="rgba(255,255,255,.35)" strokeWidth={w * 0.25} />}
      <path d={end.join('')} stroke="#f3f6f8" strokeWidth={w * 1.05} />
    </svg>
  );
}
