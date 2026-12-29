import { useRef, useState } from 'react';
import type { SuiteInput } from './input';

/** Two thumb pads for touch screens. Push up to advance, down to pull back, sideways to turn; farther is faster. */
export function Pads({
  input,
  control,
}: {
  readonly input: () => SuiteInput | null;
  readonly control: boolean;
}) {
  return (
    <>
      <Pad side="outer" area="left" name={control ? 'C-arm' : 'Catheter'} input={input} />
      <Pad side="inner" area="right" name={control ? 'Table' : 'Wire'} input={input} />
    </>
  );
}

const REACH = 56;
function Pad({
  side,
  area,
  name,
  input,
}: {
  readonly side: 'inner' | 'outer';
  readonly area: string;
  readonly name: string;
  readonly input: () => SuiteInput | null;
}) {
  const from = useRef<[number, number] | null>(null);
  const [at, setAt] = useState<[number, number]>([0, 0]);
  const move = (x: number, y: number) => {
    const n = Math.max(1, Math.hypot(x, y) / REACH);
    const [kx, ky] = [x / n / REACH, y / n / REACH];
    setAt([kx, ky]);
    const curve = (v: number) =>
      Math.abs(v) < 0.12 ? 0 : Math.sign(v) * ((Math.abs(v) - 0.12) / 0.88) ** 1.5;
    // Mostly up or mostly sideways: do not turn the device by accident while pushing it.
    const lean = Math.abs(kx) > Math.abs(ky);
    const hands = input();
    if (hands)
      hands.touch[side] = { push: curve(ky) * (lean ? 0.35 : 1) * -1, turn: curve(kx) * (lean ? 1 : 0.35) };
  };
  const stop = () => {
    from.current = null;
    setAt([0, 0]);
    const hands = input();
    if (hands) hands.touch[side] = null;
  };
  return (
    <div
      className="suite-pad relative flex touch-none items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-white/[0.07] to-white/[0.02] select-none"
      style={{ gridArea: area }}
      data-testid={`pad-${side}`}
      aria-label={`${name}: drag up to advance, down to pull back, sideways to turn`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = [e.clientX, e.clientY];
        move(0, 0);
      }}
      onPointerMove={(e) => from.current && move(e.clientX - from.current[0], e.clientY - from.current[1])}
      onPointerUp={stop}
      onPointerCancel={stop}
    >
      <span className="absolute top-2 left-3 text-sm font-medium text-ink-100">{name}</span>
      <svg
        viewBox="-60 -60 120 120"
        className="h-28 w-28 text-white/25"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M-8 -44 0 -53 8 -44M-8 44 0 53 8 44M-44 -8-53 0-44 8M44 -8 53 0 44 8" />
        <circle r="32" strokeWidth="1" />
      </svg>
      <span
        className="absolute h-14 w-14 rounded-full border border-white/25 bg-gradient-to-b from-[#4a525b] to-[#23282e] shadow-lg shadow-black/60"
        style={{ transform: `translate(${at[0] * 30}px, ${at[1] * 30}px)` }}
      />
    </div>
  );
}
