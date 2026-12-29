import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Button, Kbd } from '../../ui/primitives';
import { useMenuPad } from '../../ui/useMenuPad';
import { DEVICES, TOOLS, tool, type ToolKind } from '../content/devices';
import { botStep, makeBot, type Bot } from '../sim/bot';
import { steerAngle } from '../sim/nav';
import {
  advance,
  aims,
  canUse,
  exchange,
  finish,
  give,
  isDone,
  landing,
  nextPair,
  note,
  selectTool,
  stepDone,
  targetOf,
  wire,
  working,
  workNode,
  type Sim,
} from '../sim/sim';
import { cross, need, nodeAt, pathBetween, vesselOf } from '../sim/tree';
import { pointAt, leader } from '../sim/nav';
import { XRay, type Mode } from '../view/xray';
import { Hemo } from './Hemo';
import { Icon, TipShape, type IconName } from './icons';
import { Pads } from './Pads';
import { SuiteInput, type HandMode, type Press } from './input';

/** The angio suite: monitor in the middle, the case on the left, patient and devices on the right. */

const FOVS = [420, 300, 220, 160, 110];
type Tab = 'devices' | 'treat' | 'drugs';

export function SuiteView({
  sim,
  onEnd,
  onExit,
}: {
  readonly sim: Sim;
  readonly onEnd: () => void;
  readonly onExit: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reference = useRef<HTMLCanvasElement>(null);
  const input = useRef<SuiteInput | null>(null);
  const bot = useRef<Bot | null>(null);
  const xray = useRef<XRay | null>(null);
  const ui = useRef({
    panel: null as null | 'tray' | 'pause',
    map: false,
    latch: false,
    showMode: 'hold',
    sound: false,
  });
  const [, redraw] = useState(0);
  const [tab, setTab] = useState<Tab>('devices');
  const refresh = () => redraw((n) => n + 1);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const view = new XRay(el);
    const hands = new SuiteInput(el);
    xray.current = view;
    input.current = hands;
    let audio: AudioContext | null = null;
    const beep = (f: number, gain: number) => {
      if (!ui.current.sound) return;
      audio ??= new AudioContext();
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(gain, audio.currentTime);
      g.gain.linearRampToValueAtTime(0, audio.currentTime + 0.09);
      o.connect(g).connect(audio.destination);
      o.start();
      o.stop(audio.currentTime + 0.1);
    };
    let frame = 0;
    let last = performance.now();
    let drawn = 0;
    let shown = 0;
    let carry = 0;
    let cost = 0;
    let gap = 16;
    let beat = 0;
    let lastMistakes = sim.mistakes.length;
    let ended = false;
    const act = (p: Press) => {
      const u = ui.current;
      if (p === 'pause') u.panel = u.panel === null ? 'pause' : null;
      if (p === 'tray') u.panel = u.panel === 'tray' ? null : 'tray';
      if (p === 'back') {
        if (u.panel) u.panel = null;
        else if (sim.tool) selectTool(sim, null);
      }
      if (u.panel) return;
      if (p === 'mode') hands.mode = hands.mode === 'cath' ? 'control' : 'cath';
      if (p === 'pair') nextPair(sim);
      if (p === 'lock') sim.locked = !sim.locked;
      if (p === 'roadmap') {
        if (view.peak) view.roadmap = !view.roadmap;
        else note(sim, 'info', 'Do a DSA run first: the roadmap is made from it.');
      }
      if (p === 'map') u.map = !u.map;
      if (p === 'latch') u.latch = !u.latch;
      if (p === 'fine') hands.padFine = !hands.padFine;
      if (p === 'follow') sim.view.follow = !sim.view.follow;
      const i = FOVS.indexOf(sim.view.fov);
      if (p === 'zoomIn') sim.view.fov = FOVS[Math.min(FOVS.length - 1, i + 1)] ?? 300;
      if (p === 'zoomOut') sim.view.fov = FOVS[Math.max(0, i - 1)] ?? 300;
      if (p === 'help' && sim.guided) bot.current = bot.current ? null : makeBot();
    };
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      // The graphics card works after the draw call returns, so the time between frames shows its true load.
      gap += (Math.min(1000, now - last) - gap) * 0.2;
      // A slow computer still runs in real time, down to four frames a second.
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      const u = ui.current;
      const { controls, presses } = hands.read(dt, u.panel !== null);
      presses.forEach(act);
      if (u.latch) controls.fluoro = true;
      if (hands.live && bot.current) {
        bot.current = null;
        note(sim, 'info', 'You have the controls.');
      }
      // A tapped run ends by itself after eight seconds.
      if (sim.run && sim.time - sim.run.start > 8) hands.held.delete('dsa');
      const startStep = sim.step;
      if (u.panel === null) {
        carry += dt;
        while (carry >= 1 / 60) {
          carry -= 1 / 60;
          const helper = bot.current;
          const c = helper && sim.step < sim.def.steps.length ? botStep(sim, helper, 1 / 60) : controls;
          // The helper moves at a watchable pace.
          if (helper) for (const k of ['inner', 'outer'] as const) c[k] *= 0.75;
          advance(sim, c, 1 / 60);
          if (helper) controls.fluoro ||= c.fluoro;
        }
      }
      if (bot.current && sim.step !== startStep) bot.current = null;
      if (sim.mistakes.length > lastMistakes) {
        lastMistakes = sim.mistakes.length;
        hands.rumble(1, 0.6, 400);
        beep(220, 0.2);
      }
      const push = Math.max(...sim.nav.units.map((x) => x.force));
      if (push > 0.45 && now - drawn > 60) hands.rumble(push > 0.9 ? 0.5 : 0, Math.min(0.7, push * 0.6), 90);
      beat += (dt * sim.hr) / 60;
      if (beat >= 1) {
        beat = 0;
        beep(500 + sim.spo2 * 3.2, 0.035);
      }
      const mode: Mode = u.map ? 'map' : sim.run ? 'dsa' : controls.fluoro ? 'fluoro' : 'hold';
      u.showMode = mode;
      // About 30 pictures a second; a slow graphics chip gets fewer, so the hands never lag.
      if (now - drawn > Math.max(mode === 'hold' ? 200 : 30, cost * 1.6, gap > 45 ? gap * 3 : 0)) {
        drawn = now;
        const before = performance.now();
        view.draw(sim, mode, sim.guided ? goalOf(sim) : null);
        cost += (performance.now() - before - cost) * 0.3;
      }
      if (now - shown > 110) {
        shown = now;
        const ref = reference.current?.getContext('2d');
        if (ref && view.peak) ref.drawImage(view.reference[0], 0, 0, 384, 384);
        refresh();
      }
      if (sim.over && !ended) {
        ended = true;
        cancelAnimationFrame(frame);
        onEnd();
      }
    };
    // First picture, so the monitor is never empty.
    view.draw(sim, 'fluoro', null);
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      hands.dispose();
      view.dispose();
      void audio?.close();
    };
  }, [sim, onEnd]);

  const u = ui.current;
  const { def } = sim;
  const hands = input.current;
  const mode: HandMode = hands?.mode ?? 'cath';
  const allDone = def.targets.every((t) => isDone(sim, t.id)) && sim.step >= def.steps.length;
  // A mouse holds the button like a pedal; a tap on a touch screen switches X-ray on and off.
  const holder = (name: 'fluoro' | 'dsa' | 'inject' | 'act') => {
    const sticks = name === 'fluoro' || name === 'dsa';
    const release = (e: ReactPointerEvent) => {
      if (e.pointerType !== 'touch' || !sticks) hands?.held.delete(name);
    };
    return {
      onPointerDown: (e: ReactPointerEvent) => {
        if (e.pointerType === 'touch' && sticks && hands?.held.has(name)) hands.held.delete(name);
        else hands?.held.add(name);
      },
      onPointerUp: release,
      onPointerLeave: release,
      onPointerCancel: release,
    };
  };
  const plain = (f: () => void) => ({
    tabIndex: -1,
    onClick: (e: { currentTarget: HTMLElement }) => {
      e.currentTarget.blur();
      f();
      refresh();
    },
  });
  const label =
    u.showMode === 'dsa'
      ? 'DSA'
      : u.showMode === 'fluoro'
        ? 'Fluoro'
        : u.showMode === 'map'
          ? '3D map'
          : 'Last image';
  const angle = `${sim.view.rao >= 0 ? 'RAO' : 'LAO'} ${Math.abs(Math.round(sim.view.rao))}  ${sim.view.cranial >= 0 ? 'CRA' : 'CAU'} ${Math.abs(Math.round(sim.view.cranial))}`;

  const live = u.showMode === 'fluoro' || u.showMode === 'dsa';
  const zoom = (d: number) => {
    sim.view.fov = FOVS[Math.max(0, Math.min(FOVS.length - 1, FOVS.indexOf(sim.view.fov) + d))] ?? 300;
  };
  const askHelp = () => {
    bot.current = bot.current ? null : makeBot();
    refresh();
  };

  return (
    <main
      className="suite text-ink-100"
      data-testid="suite"
      data-step={sim.step}
      data-fps-ready={xray.current ? 'yes' : 'no'}
    >
      <section
        style={{ gridArea: 'case' }}
        className="flex min-h-0 flex-col max-lg:px-1 lg:overflow-auto lg:p-5"
        aria-label="Case"
      >
        <p className="text-sm text-ink-300 max-lg:hidden">{def.title}</p>
        {sim.guided ? (
          <Guide sim={sim} helping={bot.current !== null} onHelp={askHelp} />
        ) : (
          <Goals sim={sim} />
        )}
        <Button
          variant={allDone ? 'primary' : 'ghost'}
          className={`w-full max-lg:mt-1.5 lg:mt-auto ${allDone ? '' : 'max-lg:hidden'}`}
          data-testid="finish-case"
          onClick={() => {
            finish(sim);
            onEnd();
          }}
        >
          {allDone ? 'Close and finish the case' : 'End the case here'}
        </Button>
      </section>

      <section
        style={{ gridArea: 'monitor' }}
        className="flex min-h-0 items-center justify-center bg-black!"
        aria-label="Monitor"
      >
        <div className="monitor-size relative aspect-square overflow-hidden bg-black">
          <canvas ref={canvas} data-testid="monitor" className="h-full w-full touch-none select-none" />
          <div className="overlay pointer-events-none absolute inset-x-[2%] top-[1.6%] flex justify-between">
            <span>
              <span className={`flex items-center gap-1.5 font-medium ${live ? 'text-xray' : ''}`}>
                {live && <span className="h-2 w-2 rounded-full bg-xray" />}
                {label}
                {xray.current?.roadmap ? ', roadmap' : ''}
              </span>
              <span className="flex gap-3 lg:hidden">
                <span className="text-[#4be08a]">{Math.round(sim.hr)}</span>
                <span className={sim.sbp < 90 ? 'animate-pulse text-danger-400' : 'text-[#ff8d82]'}>
                  {Math.round(sim.sbp)}/{Math.round(sim.sbp * 0.62)}
                </span>
                <span className="text-[#5cc8ff]">{Math.round(sim.spo2)}%</span>
              </span>
            </span>
            <span className="text-right whitespace-pre">{angle}</span>
          </div>
          <span className="overlay pointer-events-none absolute top-1/2 left-[2%]">R</span>
          <div className="overlay pointer-events-none absolute inset-x-[2%] bottom-[1.6%] flex items-end justify-between">
            <span>
              {sim.view.follow && <span className="block text-white/65">Table follows the tip</span>}
              {sim.view.fov / 10} cm field
            </span>
            <span className="text-right">
              <span className="block text-white/65">
                {Math.round(sim.dose)} mGy, {Math.round(sim.contrast)} mL
              </span>
              Fluoro time {clock(sim.fluoroTime)}
            </span>
          </div>
          <div className="absolute top-1/2 right-[1.4%] flex -translate-y-1/2 flex-col gap-1.5">
            {(
              [
                ['plus', 'Zoom in', () => zoom(1)],
                ['minus', 'Zoom out', () => zoom(-1)],
                ['follow', 'Table follows the tip', () => (sim.view.follow = !sim.view.follow)],
              ] as const
            ).map(([icon, name, run]) => (
              <button
                key={icon}
                type="button"
                aria-label={name}
                title={name}
                {...plain(run)}
                className={`flex h-10 w-10 items-center justify-center rounded-md bg-black/45 hover:bg-black/70 ${icon === 'follow' && sim.view.follow ? 'text-xray' : 'text-white/85'}`}
              >
                <Icon name={icon} className="h-4 w-4" />
              </button>
            ))}
          </div>
          <Notes sim={sim} />
          {sim.tool && <ToolBar sim={sim} hold={holder('act')} onChange={refresh} />}
        </div>
      </section>

      <section
        style={{ gridArea: 'side' }}
        className="side flex min-h-0 flex-col divide-y divide-white/[0.07] overflow-auto"
        aria-label="Patient and devices"
      >
        <Hemo sim={sim} />
        <Stack sim={sim} />
        <AimDial sim={sim} />
        <div className="relative min-h-40 flex-1 bg-black">
          <canvas
            ref={reference}
            width={384}
            height={384}
            className={`absolute inset-0 h-full w-full object-contain ${xray.current?.peak ? '' : 'invisible'}`}
          />
          <p className="absolute top-2 left-4 text-xs text-white/60 mix-blend-difference">
            {xray.current?.peak ? 'Last run' : 'Your last DSA run appears here'}
          </p>
        </div>
      </section>

      <nav
        style={{ gridArea: 'deck' }}
        className="deck flex items-stretch gap-1.5 overflow-x-auto lg:justify-center lg:px-3 lg:py-2"
        aria-label="Suite controls"
      >
        <Tool icon="fluoro" k="Space" p="LT" lit active={u.showMode === 'fluoro'} {...holder('fluoro')}>
          Fluoro
        </Tool>
        <Tool icon="dsa" k="F" p="LB" lit active={sim.run !== null} {...holder('dsa')}>
          DSA run
        </Tool>
        <Tool icon="contrast" k="E" p="RT" active={hands?.held.has('inject') ?? false} {...holder('inject')}>
          Contrast
        </Tool>
        <span className="mx-1 w-px shrink-0 bg-white/10 max-lg:hidden" />
        <Tool
          icon="tray"
          k="B"
          p="RB"
          active={u.panel === 'tray'}
          testId="open-tray"
          {...plain(() => (u.panel = u.panel === 'tray' ? null : 'tray'))}
        >
          Devices
        </Tool>
        {sim.guided && (
          <span className="flex lg:hidden">
            <Tool icon="help" k="H" active={bot.current !== null} {...plain(askHelp)}>
              Show me
            </Tool>
          </span>
        )}
        {sim.nav.units.length > 2 && (
          <Tool icon="pair" k="Tab" p="D-pad" {...plain(() => nextPair(sim))}>
            Other pair
          </Tool>
        )}
        <Tool icon="lock" k="L" p="R3" active={sim.locked} {...plain(() => (sim.locked = !sim.locked))}>
          Lock pair
        </Tool>
        <span className="mx-1 w-px shrink-0 bg-white/10 max-lg:hidden" />
        <Tool
          icon="roadmap"
          k="R"
          p="X"
          active={xray.current?.roadmap ?? false}
          {...plain(() => {
            const x = xray.current;
            if (x?.peak) x.roadmap = !x.roadmap;
            else note(sim, 'info', 'Do a DSA run first: the roadmap is made from it.');
          })}
        >
          Roadmap
        </Tool>
        <Tool icon="map" k="G" p="View" active={u.map} {...plain(() => (u.map = !u.map))}>
          3D map
        </Tool>
        <Tool
          icon="carm"
          k="C"
          p="Y"
          active={mode === 'control'}
          {...plain(() => {
            if (hands) hands.mode = mode === 'cath' ? 'control' : 'cath';
          })}
        >
          C-arm
        </Tool>
        <span className="mx-1 w-px shrink-0 bg-white/10 max-lg:hidden" />
        <Tool icon="latch" k="V" active={u.latch} {...plain(() => (u.latch = !u.latch))}>
          Keep on
        </Tool>
        <Tool icon="pause" k="Esc" p="Menu" testId="pause" {...plain(() => (u.panel = 'pause'))}>
          Pause
        </Tool>
      </nav>
      <Pads input={() => input.current} control={mode === 'control'} />

      {u.panel === 'tray' && (
        <Tray
          sim={sim}
          tab={tab}
          setTab={setTab}
          close={() => {
            u.panel = null;
            refresh();
          }}
        />
      )}
      {u.panel === 'pause' && (
        <Pause
          sound={u.sound}
          onSound={() => {
            u.sound = !u.sound;
            refresh();
          }}
          close={() => {
            u.panel = null;
            refresh();
          }}
          onExit={onExit}
          onFinish={() => {
            finish(sim);
            onEnd();
          }}
        />
      )}
    </main>
  );
}

const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function goalOf(sim: Sim): { node: number; label: string } | null {
  const s = sim.def.steps[sim.step];
  if (!s) return null;
  if (s.do === 'treat') {
    const t = targetOf(sim, s.target);
    return { node: nodeAt(need(sim.tree, t.vessel), (t.at[0] + t.at[1]) / 2), label: t.label };
  }
  return { node: nodeAt(need(sim.tree, s.vessel), s.do === 'reach' ? (s.at ?? 0.1) : 0.3), label: '' };
}

function Tool({
  icon,
  k,
  p,
  active = false,
  lit = false,
  testId,
  children,
  ...rest
}: {
  readonly icon: IconName;
  readonly k: string;
  readonly p?: string;
  readonly active?: boolean;
  /** X-ray is on: the button glows yellow, as the lamp in the room does. */
  readonly lit?: boolean;
  readonly testId?: string;
  readonly children: ReactNode;
} & Record<string, unknown>) {
  const on = lit ? 'bg-xray text-black shadow-[0_0_22px_rgba(255,211,77,.35)]' : 'bg-ink-100 text-suite-950';
  return (
    <button
      type="button"
      tabIndex={-1}
      data-testid={testId}
      aria-pressed={active}
      title={`Key ${k}${p ? `, controller ${p}` : ''}`}
      {...rest}
      className={`flex min-h-13 min-w-[4.1rem] shrink-0 flex-col items-center justify-center gap-1 rounded-lg px-2 text-xs whitespace-nowrap transition-colors select-none lg:min-w-[5.4rem] ${lit ? 'touch-none' : 'touch-manipulation'} ${active ? on : 'bg-white/[0.055] text-ink-100 hover:bg-white/[0.11]'}`}
    >
      <Icon name={icon} />
      <span>
        {children}
        <span className={`ml-1.5 hidden xl:inline ${active ? 'opacity-60' : 'text-ink-500'}`}>{k}</span>
      </span>
    </button>
  );
}

function Guide({
  sim,
  helping,
  onHelp,
}: {
  readonly sim: Sim;
  readonly helping: boolean;
  readonly onHelp: () => void;
}) {
  const { steps } = sim.def;
  const s = steps[sim.step];
  const gear =
    s?.gear ?? (s?.do === 'treat' ? `${tool(s.tool).name}${s.size ? `, ${sizeText(s.size)}` : ''}` : '');
  const [open, setOpen] = useState(false);
  return (
    <div className="lg:mt-4">
      <div
        className="flex gap-1"
        aria-label={`Step ${Math.min(sim.step + 1, steps.length)} of ${steps.length}`}
      >
        {steps.map((x, i) => (
          <span
            key={x.text}
            className={`h-1 flex-1 rounded-full ${i < sim.step ? 'bg-ink-100' : i === sim.step ? 'bg-xray' : 'bg-white/12'}`}
          />
        ))}
      </div>
      {s ? (
        <div className="mt-1.5 lg:mt-5">
          <p className="mb-1 text-sm text-ink-300 max-lg:hidden">
            Step {sim.step + 1} of {steps.length}
          </p>
          <button
            type="button"
            tabIndex={-1}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="block w-full text-left text-[15px] leading-snug font-semibold lg:pointer-events-none lg:text-xl"
          >
            <span data-testid="step-text">{s.text}</span>
            <span className="ml-2 font-normal text-ink-300 underline lg:hidden">{open ? 'Less' : 'Why'}</span>
          </button>
          <p className={`mt-2 text-[15px] leading-relaxed text-ink-300 ${open ? '' : 'max-lg:hidden'}`}>
            {s.why}
          </p>
          {gear && (
            <p className={`mt-3 text-[15px] leading-relaxed ${open ? '' : 'max-lg:hidden'}`}>
              <span className="text-ink-300">Use: </span>
              {gear}
            </p>
          )}
          <Hint sim={sim} />
          <Button
            className="mt-5 w-full max-lg:hidden"
            data-testid="show-me"
            onClick={(e) => {
              e.currentTarget.blur();
              onHelp();
            }}
          >
            {helping ? 'Stop: I will drive' : 'Show me this step'} <Kbd>H</Kbd>
          </Button>
        </div>
      ) : (
        <p className="mt-4 text-base leading-relaxed">All steps are done. Remove the devices and close.</p>
      )}
    </div>
  );
}

/** What stands between the devices and the goal right now. */
function Hint({ sim }: { readonly sim: Sim }) {
  const s = sim.def.steps[sim.step];
  if (!s) return null;
  let text = '';
  const goal = goalOf(sim);
  const lead = leader(sim.nav);
  const needs = s.do === 'treat' ? tool(s.tool).via : null;
  const there = goal
    ? sim.nav.arc[pathBetween(sim.tree, sim.nav.route[0] ?? 0, goal.node).length - 1]
    : undefined;
  if (needs === 'wire' && there !== undefined && (sim.rail !== null || wire(sim).depth > there + 8)) {
    const off = Math.round((sim.rail ?? there) - there);
    if (sim.rail === null) text = 'Leave the wire across the lesion and choose the tool.';
    else if (Math.abs(off) > 3) text = `Slide it ${Math.abs(off)} mm ${off < 0 ? 'forward' : 'back'}.`;
    else text = 'Centered. Hold to use it.';
  } else if (goal) {
    const path = pathBetween(sim.tree, sim.nav.route[0] ?? 0, goal.node);
    const split = sim.nav.route.findIndex((n, i) => i < path.length && path[i] !== n);
    const dist = split >= 0 ? (sim.nav.arc[split] ?? 0) : Infinity;
    if (split >= 0 && lead.depth > dist)
      text = `The tip is in the ${vesselOf(sim.tree, sim.nav.route[split] ?? 0).def.name.toLowerCase()}, off the route. Pull back.`;
    else {
      const next = aims(sim.nav, 60, 4).find((a) => path.includes(a.next));
      if (next) {
        const cath = working(sim);
        const fits = (r: readonly [number, number]) => next.angle >= r[0] && next.angle <= r[1];
        const w = wire(sim);
        if (next.ok)
          text = `Aimed at the ${next.name.toLowerCase()}. Advance ${Math.max(0, Math.round(next.dist))} mm.`;
        else if (fits(cath.def.reach) && !fits(w.def.reach))
          text = `Next: ${next.name.toLowerCase()}, a sharp turn. Draw the wire inside and hook it with the catheter curve: turn toward the marked dot.`;
        else if (fits(w.def.reach) || fits(cath.def.reach))
          text = `Next: ${next.name.toLowerCase()}. Turn the tip toward the marked dot.`;
        else
          text = `Next: ${next.name.toLowerCase()}. This tip shape cannot make the turn: choose another catheter or wire.`;
      } else if (s.do === 'run') text = 'Pull the wire back, then hold DSA for at least 3 seconds.';
      else if (
        s.do === 'treat' &&
        s.tool !== 'needle' &&
        sim.nav.arc[path.length - 1] !== undefined &&
        working(sim).depth > (sim.nav.arc[path.length - 1] ?? 0) + 14
      )
        text = `The catheter is ${Math.round(working(sim).depth - (sim.nav.arc[path.length - 1] ?? 0))} mm past the target. Pull it back.`;
      else if (s.do === 'treat' && wire(sim).depth > working(sim).depth + 6 && tool(s.tool).via !== 'wire')
        text = 'In position? Pull the wire back, then choose the tool.';
      else text = 'Advance the wire first, then follow with the catheter.';
    }
    if (s.do === 'run' && stepDone(sim, s)) text = '';
  }
  return text ? (
    <p
      className="mt-1 text-sm leading-snug text-xray lg:mt-4 lg:text-[15px] lg:leading-relaxed"
      data-testid="hint"
    >
      {text}
    </p>
  ) : null;
}

function Goals({ sim }: { readonly sim: Sim }) {
  return (
    <div className="text-sm leading-relaxed text-ink-300 max-lg:max-h-16 max-lg:overflow-auto lg:mt-4 lg:text-[15px]">
      <p>{sim.def.story}</p>
      <ul className="mt-3 list-disc space-y-1 pl-4">
        {sim.def.findings.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      <p className="mt-4 text-ink-100">{sim.def.plan}</p>
    </div>
  );
}

function Notes({ sim }: { readonly sim: Sim }) {
  const list = sim.notes.filter((n) => sim.time - n.time < (n.kind === 'bad' ? 8 : 4.5)).slice(-3);
  const tone = {
    info: 'text-ink-100',
    good: 'text-emerald-300',
    warn: 'text-xray',
    bad: 'text-danger-400',
  } as const;
  return (
    <div
      role="status"
      className="pointer-events-none absolute inset-x-0 top-[11%] flex flex-col items-center gap-1.5 px-6"
    >
      {list.map((n) => (
        <p
          key={n.id}
          className={`max-w-md rounded-lg bg-suite-950/85 px-3 py-1.5 text-center text-sm ${tone[n.kind]}`}
        >
          {n.text}
        </p>
      ))}
    </div>
  );
}

const sizeText = (s: number): string => (s >= 1 ? `${s} mm` : `${Math.round(s * 1000)} µm`);

function ToolBar({
  sim,
  hold,
  onChange,
}: {
  readonly sim: Sim;
  readonly hold: Record<string, (e: ReactPointerEvent) => void>;
  readonly onChange: () => void;
}) {
  const t = tool(sim.tool as ToolKind);
  const { node, diameter } = landing(sim);
  const fit = canUse(sim, t);
  const step = (d: number) => {
    const list = t.sizes ?? [];
    sim.size = list[Math.max(0, Math.min(list.length - 1, list.indexOf(sim.size) + d))] ?? sim.size;
    onChange();
  };
  return (
    <div
      className="absolute inset-x-2 bottom-2 rounded-lg bg-[#0c0e10]/92 p-3 lg:inset-x-[6%] lg:bottom-[7%]"
      data-testid="tool-bar"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-40 flex-1">
          <p className="text-sm font-semibold">{t.name}</p>
          <p className="text-xs text-ink-300">
            {fit.ok ? `${vesselOf(sim.tree, node).def.name}, ${diameter.toFixed(1)} mm` : fit.text}
          </p>
        </div>
        {t.sizes && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              tabIndex={-1}
              aria-label="Smaller"
              onClick={(e) => {
                e.currentTarget.blur();
                step(-1);
              }}
              className="h-10 w-10 rounded-lg bg-suite-700 text-lg"
            >
              −
            </button>
            <span className="w-16 text-center text-sm tabular-nums" data-testid="tool-size">
              {sizeText(sim.size)}
            </span>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Larger"
              onClick={(e) => {
                e.currentTarget.blur();
                step(1);
              }}
              className="h-10 w-10 rounded-lg bg-suite-700 text-lg"
            >
              +
            </button>
          </div>
        )}
        <button
          type="button"
          tabIndex={-1}
          {...hold}
          className="min-h-11 touch-none rounded-lg bg-ink-100 px-4 text-sm font-semibold text-suite-950 select-none"
        >
          Hold to use <span className="text-xs font-normal max-lg:hidden">Enter</span>
        </button>
      </div>
      {sim.rail !== null && (
        <p className="mt-2 text-xs text-ink-300">
          Slide it along the wire with the catheter control, until the two markers span the lesion.
        </p>
      )}
      {t.kind === 'balloon' && (
        <div className="relative mt-2 h-3 rounded-full bg-suite-700">
          <span
            className="absolute inset-y-0 rounded-full bg-emerald-500/40"
            style={{ left: `${(6 / 18) * 100}%`, width: `${(7 / 18) * 100}%` }}
          />
          <span
            className="absolute inset-y-0 left-0 rounded-full bg-white/70"
            style={{ width: `${(sim.pressure / 18) * 100}%` }}
          />
          <span className="absolute -top-0.5 right-1 text-[11px] text-white">
            {sim.pressure.toFixed(0)} atm
          </span>
        </div>
      )}
      <div className="mt-2 h-1.5 rounded-full bg-suite-700">
        <div
          className="h-full rounded-full bg-ink-100"
          style={{ width: `${Math.min(1, sim.acting) * 100}%` }}
        />
      </div>
    </div>
  );
}

function Stack({ sim }: { readonly sim: Sim }) {
  const { units } = sim.nav;
  return (
    <div className="px-4 py-3">
      <p className="flex justify-between gap-3 text-sm">
        <span className="text-ink-300">Tip in</span>
        <span className="text-right font-medium" data-testid="tip-vessel">
          {vesselOf(sim.tree, workNode(sim)).def.name}
        </span>
      </p>
      <ul className="mt-2 space-y-2">
        {units.map((u, i) => {
          const hand = i === sim.pair ? 'Arrows' : i === sim.pair + 1 ? 'W A S D' : 'Parked';
          return (
            <li key={`${u.def.id}${i}`} className={`flex gap-3 ${hand === 'Parked' ? 'opacity-50' : ''}`}>
              <TipShape def={u.def} className="h-10 w-10 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium" title={u.def.name}>
                  {u.def.name}
                </p>
                <p className="flex justify-between text-xs text-ink-300">
                  <span>{sim.locked && hand !== 'Parked' ? 'Locked together' : hand}</span>
                  <span className="tabular-nums">{(u.depth / 10).toFixed(1)} cm</span>
                </p>
                <div className="mt-1 h-0.5 bg-white/10" title="Resistance">
                  <div
                    className="h-full"
                    style={{
                      width: `${Math.min(1, u.force) * 100}%`,
                      background: u.force > 0.75 ? '#f06a5f' : u.force > 0.4 ? '#ffd34d' : '#a7aeb5',
                    }}
                  />
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Looking along the vessel: where the tip points, and in guided mode where the next branches leave. */
function AimDial({ sim }: { readonly sim: Sim }) {
  const { nav } = sim;
  const { rot, curved } = steerAngle(nav);
  const lead = leader(nav);
  const { t, i } = pointAt(nav, lead.depth);
  const f = nav.frame[i] ?? [0, -1, 0];
  const side = cross(t, f);
  const flip = side[0] < 0 ? -1 : 1;
  const place = (a: number, r: number) => [50 + Math.sin(a) * r * flip, 50 - Math.cos(a) * r] as const;
  const near = sim.guided ? aims(nav, 40, 8) : [];
  const goal = goalOf(sim);
  const path =
    goal && sim.guided ? new Set(pathBetween(sim.tree, nav.route[0] ?? 0, goal.node)) : new Set<number>();
  const [x, y] = place(rot, 27);
  const front = Math.abs(f[1]) > 0.6;
  return (
    <div className="flex items-center gap-4 px-4 py-2">
      <svg viewBox="0 0 100 100" className="block w-24 shrink-0" role="img" aria-label="Tip direction dial">
        <circle cx="50" cy="50" r="36" fill="#050607" stroke="#353a40" strokeWidth="2" />
        {front &&
          (
            [
              ['Front', 50, 9],
              ['L', 95, 52],
              ['Back', 50, 97],
              ['R', 5, 52],
            ] as const
          ).map(([n, a, b]) => (
            <text key={n} x={a} y={b} fontSize="7" fill="#a9b6c3" textAnchor="middle">
              {n}
            </text>
          ))}
        {near.map((a) => {
          const [bx, by] = place(a.az, 36);
          const mine = path.has(a.next);
          return (
            <circle
              key={a.next}
              cx={bx}
              cy={by}
              r={mine ? 6 : 3.4}
              fill={mine ? (a.ok ? '#4be08a' : '#ffd34d') : '#5d646b'}
            />
          );
        })}
        {curved ? (
          <line x1="50" y1="50" x2={x} y2={y} stroke="#e8ebee" strokeWidth="4" strokeLinecap="round" />
        ) : null}
        <circle cx="50" cy="50" r="3.5" fill={curved ? '#e8ebee' : '#a9b6c3'} />
      </svg>
      <p className="text-sm leading-snug text-ink-300">
        <span className="block text-ink-100">Tip direction</span>
        {curved
          ? (near
              .filter((a) => path.has(a.next))
              .map((a) => `${a.name}, ${Math.max(0, Math.round(a.dist))} mm ahead`)[0] ??
            'Turn the device to swing it.')
          : 'This tip is straight: it will not steer.'}
      </p>
    </div>
  );
}

const TOOL_GROUPS: readonly (readonly [string, readonly ToolKind[]])[] = [
  ['Embolize', ['coil', 'plug', 'gelfoam', 'particles', 'liquid', 'sclerosant', 'occlusion', 'chemo', 'y90']],
  ['Open a vessel', ['balloon', 'stent', 'covered', 'carotid', 'aspirate', 'stentriever']],
  ['Cava, liver and sampling', ['filter', 'snare', 'needle', 'pressure', 'biopsy', 'sample']],
];

function Tray({
  sim,
  tab,
  setTab,
  close,
}: {
  readonly sim: Sim;
  readonly tab: Tab;
  readonly setTab: (t: Tab) => void;
  readonly close: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  useMenuPad(root, close);
  const { units } = sim.nav;
  const has = (id: string) => units.some((u) => u.def.id === id);
  const micro = units.length > 2;
  const pick = (f: () => void) => () => {
    f();
    close();
  };
  const drawn = (id?: string) => {
    const def = DEVICES.find((d) => d.id === id);
    return def && <TipShape def={def} className="h-16 w-16 shrink-0 rounded-md bg-black/50" />;
  };
  const card = (
    key: string,
    name: string,
    text: string,
    on: boolean,
    run: () => void,
    off = false,
    shape?: string,
  ) => (
    <button
      key={key}
      type="button"
      disabled={off}
      data-testid={`pick-${key}`}
      onClick={pick(run)}
      className={`flex items-center gap-3 rounded-lg p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-400 disabled:opacity-40 ${on ? 'bg-white/[0.12] ring-1 ring-ink-100' : 'bg-white/[0.045] hover:bg-white/[0.09]'}`}
    >
      {drawn(shape)}
      <span>
        <span className="block text-[15px] leading-snug font-semibold">{name}</span>
        <span className="mt-0.5 block text-sm leading-snug text-ink-300">{text}</span>
      </span>
    </button>
  );
  const grid = 'mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3';
  return (
    <div
      data-suite-panel
      ref={root}
      role="dialog"
      aria-label="Devices and tools"
      className="fixed inset-0 z-20 flex items-end justify-center bg-black/50 p-3 sm:items-center"
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col rounded-2xl bg-suite-900 p-5">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['devices', 'Wires and catheters'],
              ['treat', 'Treatment tools'],
              ['drugs', 'Drugs'],
            ] as const
          ).map(([id, name]) => (
            <button
              key={id}
              type="button"
              data-testid={`tab-${id}`}
              autoFocus={id === tab}
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
              className={`rounded-full px-4 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent-400 ${tab === id ? 'bg-ink-100 font-semibold text-suite-950' : 'bg-white/[0.05] text-ink-300'}`}
            >
              {name}
            </button>
          ))}
          <Button variant="ghost" className="ml-auto" onClick={close}>
            Close
          </Button>
        </div>
        <div className="mt-4 overflow-auto pr-1">
          {tab === 'devices' && (
            <>
              <h2 className="text-sm font-semibold">Microcatheter</h2>
              <div className={grid}>
                {card(
                  'micro',
                  'Progreat 2.4F with 0.016" microwire',
                  'Goes inside the catheter for small arteries.',
                  micro,
                  () => exchange(sim, 'micro', 'micro'),
                  micro,
                  'micro',
                )}
                {card(
                  'no-micro',
                  'Take the microcatheter out',
                  'Returns to the 0.035" Glidewire.',
                  false,
                  () => exchange(sim, 'micro', null),
                  !micro,
                )}
              </div>
              <h2 className="mt-5 text-sm font-semibold">Catheter (exchanged over the wire)</h2>
              <div className={grid}>
                {DEVICES.filter((d) => d.role === 'catheter').map((d) =>
                  card(d.id, d.name, d.note, has(d.id), () => exchange(sim, 'catheter', d.id), micro, d.id),
                )}
              </div>
              <h2 className="mt-5 text-sm font-semibold">Wire</h2>
              <div className={grid}>
                {DEVICES.filter((d) => d.role === 'wire').map((d) =>
                  card(d.id, d.name, d.note, has(d.id), () => exchange(sim, 'wire', d.id), false, d.id),
                )}
              </div>
            </>
          )}
          {tab === 'treat' &&
            TOOL_GROUPS.map(([name, kinds]) => (
              <section key={name} className="mb-5">
                <h2 className="text-sm font-semibold">{name}</h2>
                <div className={grid}>
                  {TOOLS.filter((t) => kinds.includes(t.kind)).map((t) =>
                    card(t.kind, t.name, t.note, sim.tool === t.kind, () => selectTool(sim, t.kind)),
                  )}
                </div>
              </section>
            ))}
          {tab === 'drugs' && (
            <div className={grid}>
              {card(
                'sedation',
                'Midazolam and fentanyl',
                `Moderate sedation. Doses given: ${sim.sedation}.`,
                false,
                () => give(sim, 'sedation'),
              )}
              {card(
                'heparin',
                'Heparin',
                'Before arterial stents and clot work. Not in a bleeding patient.',
                sim.heparin,
                () => give(sim, 'heparin'),
                sim.heparin,
              )}
              {card('blood', 'Red cells, 1 unit', `Units given: ${sim.given / 350}.`, false, () =>
                give(sim, 'blood'),
              )}
              {card(
                'nitro',
                'Nitroglycerin',
                'Relaxes spasm in small arteries. Lowers the pressure.',
                false,
                () => give(sim, 'nitro'),
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Pause({
  sound,
  onSound,
  close,
  onExit,
  onFinish,
}: {
  readonly sound: boolean;
  readonly onSound: () => void;
  readonly close: () => void;
  readonly onExit: () => void;
  readonly onFinish: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  useMenuPad(root, close);
  const rows = [
    ['W S / A D', 'Right stick', 'Wire (inner device): push and pull, turn'],
    ['Arrow keys', 'Left stick', 'Catheter (outer device): push and pull, turn'],
    ['Shift', 'L3', 'Fine movement'],
    ['Space', 'LT', 'Fluoro while held'],
    ['F', 'LB', 'DSA run while held'],
    ['E', 'RT', 'Contrast puff'],
    ['Enter', 'A', 'Use the chosen tool while held'],
    ['B', 'RB', 'Devices, tools and drugs'],
    ['Tab', 'D-pad up, down', 'Change the pair in hand'],
    ['L', 'R3', 'Lock the pair together'],
    ['R', 'X', 'Roadmap'],
    ['Z X', 'D-pad left, right', 'Field of view'],
    ['G', 'View', '3D map'],
    ['N', '', 'Table follows the tip'],
    [
      'C',
      'Y',
      'C-arm mode: Q E or triggers turn it, W S or left stick tilt it, arrows or right stick move the table',
    ],
    ['Touch', '', 'Thumb pads: push up or down, turn sideways. Drag the picture to move the table'],
    ['Drag', '', 'Left: wire. Right: catheter. Wheel: small wire steps'],
  ] as const;
  return (
    <div
      data-suite-panel
      ref={root}
      role="dialog"
      aria-label="Paused"
      className="fixed inset-0 z-20 flex items-center justify-center bg-black/60 p-3"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-auto rounded-2xl bg-suite-900 p-6">
        <h2 className="text-xl font-semibold">Paused</h2>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button variant="primary" autoFocus onClick={close}>
            Resume
          </Button>
          <Button onClick={onSound}>{sound ? 'Turn monitor sound off' : 'Turn monitor sound on'}</Button>
          <Button onClick={onFinish}>End the case and see the score</Button>
          <Button onClick={onExit}>Leave the case</Button>
        </div>
        <table className="mt-6 w-full text-left text-sm">
          <thead className="text-ink-300">
            <tr>
              <th className="pb-2 font-medium">Keyboard</th>
              <th className="pb-2 font-medium">Controller</th>
              <th className="pb-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([k, p, a]) => (
              <tr key={a} className="border-t border-white/5">
                <td className="py-1.5 pr-3 font-mono text-xs">{k}</td>
                <td className="py-1.5 pr-3 text-xs text-ink-300">{p}</td>
                <td className="py-1.5">{a}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
