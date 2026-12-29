import { glyphSetFor, notePadPress, type GlyphSet } from '../../input/sources/gamepad';
import { FEEL } from '../content/devices';
import { IDLE, type Controls } from '../sim/sim';

/** One input path for the suite: controller, keyboard and mouse all become the same Controls, plus named presses. */

export type Press =
  | 'mode'
  | 'pair'
  | 'lock'
  | 'tray'
  | 'roadmap'
  | 'map'
  | 'pause'
  | 'back'
  | 'zoomIn'
  | 'zoomOut'
  | 'help'
  | 'fine'
  | 'latch'
  | 'follow';
export type HandMode = 'cath' | 'control';

const KEYS: Readonly<Record<string, Press>> = {
  KeyC: 'mode',
  Tab: 'pair',
  KeyL: 'lock',
  KeyB: 'tray',
  KeyT: 'tray',
  KeyR: 'roadmap',
  KeyG: 'map',
  Escape: 'pause',
  Backspace: 'back',
  KeyX: 'zoomIn',
  KeyZ: 'zoomOut',
  KeyH: 'help',
  KeyV: 'latch',
  KeyN: 'follow',
};
const PAD: readonly (readonly [number, Press])[] = [
  [3, 'mode'],
  [12, 'pair'],
  [13, 'pair'],
  [11, 'lock'],
  [5, 'tray'],
  [2, 'roadmap'],
  [8, 'map'],
  [9, 'pause'],
  [1, 'back'],
  [15, 'zoomIn'],
  [14, 'zoomOut'],
  [10, 'fine'],
];
const DEAD = 0.14;
const curve = (x: number): number =>
  Math.abs(x) < DEAD ? 0 : Math.sign(x) * ((Math.abs(x) - DEAD) / (1 - DEAD)) ** 1.8;
const clampUnit = (x: number): number => Math.max(-1, Math.min(1, x));

export class SuiteInput {
  private readonly down = new Set<string>();
  private readonly presses = new Set<Press>();
  private padBefore: boolean[] = [];
  private drag = { outer: 0, outerTurn: 0, inner: 0, innerTurn: 0, rao: 0, cranial: 0, panX: 0, panZ: 0 };
  /** On-screen buttons being held. */
  readonly held = new Set<'fluoro' | 'dsa' | 'inject' | 'act'>();
  /** Thumb pads: how far each is pushed, or null when no finger is on it. */
  readonly touch: Record<'inner' | 'outer', { push: number; turn: number } | null> = {
    inner: null,
    outer: null,
  };
  /** Smoothed hand speeds, so a key press starts and stops like a hand instead of a switch. */
  private readonly smooth = { inner: 0, outer: 0, innerTurn: 0, outerTurn: 0 };
  mode: HandMode = 'cath';
  padFine = false;
  glyphs: GlyphSet | null = null;
  /** True when a person moved something this frame, which stops "Show me". */
  live = false;
  private readonly off: () => void;

  constructor(surface: HTMLElement) {
    const onDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      const panel = document.querySelector('[data-suite-panel]');
      if (
        panel &&
        (e.code === 'Tab' || e.code === 'Enter' || e.code === 'Space' || e.code.startsWith('Arrow'))
      )
        return;
      if (e.metaKey || e.ctrlKey) return;
      if (!e.repeat && KEYS[e.code]) this.presses.add(KEYS[e.code] as Press);
      this.down.add(e.code);
      if (['Space', 'Tab', 'Backspace', 'Enter'].includes(e.code) || e.code.startsWith('Arrow'))
        e.preventDefault();
    };
    const onUp = (e: KeyboardEvent) => this.down.delete(e.code);
    const clear = () => {
      this.down.clear();
      this.held.clear();
    };
    let button = -1;
    const pointerDown = (e: PointerEvent) => {
      button = e.button;
      surface.setPointerCapture(e.pointerId);
      if (e.button === 1) this.presses.add('lock');
    };
    const pointerMove = (e: PointerEvent) => {
      if (button < 0 || button === 1) return;
      const d = this.drag;
      if (e.pointerType === 'touch') {
        // A finger on the picture slides the table.
        d.panX -= e.movementX * 0.7;
        d.panZ += e.movementY * 0.7;
      } else if (this.mode === 'control') {
        if (button === 0) {
          d.rao -= e.movementX * 0.3;
          d.cranial += e.movementY * 0.25;
        } else {
          d.panX -= e.movementX * 0.5;
          d.panZ += e.movementY * 0.5;
        }
      } else if (button === 0) {
        d.inner -= e.movementY * 0.35;
        d.innerTurn += e.movementX * 0.02;
      } else {
        d.outer -= e.movementY * 0.35;
        d.outerTurn += e.movementX * 0.02;
      }
    };
    const pointerUp = () => (button = -1);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (this.mode === 'control') this.presses.add(e.deltaY < 0 ? 'zoomIn' : 'zoomOut');
      else this.drag.inner -= Math.sign(e.deltaY) * 1.5;
    };
    const menu = (e: Event) => e.preventDefault();
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', clear);
    surface.addEventListener('pointerdown', pointerDown);
    surface.addEventListener('pointermove', pointerMove);
    surface.addEventListener('pointerup', pointerUp);
    surface.addEventListener('pointercancel', pointerUp);
    surface.addEventListener('wheel', wheel, { passive: false });
    surface.addEventListener('contextmenu', menu);
    this.off = () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', clear);
      surface.removeEventListener('pointerdown', pointerDown);
      surface.removeEventListener('pointermove', pointerMove);
      surface.removeEventListener('pointerup', pointerUp);
      surface.removeEventListener('pointercancel', pointerUp);
      surface.removeEventListener('wheel', wheel);
      surface.removeEventListener('contextmenu', menu);
    };
  }

  dispose(): void {
    this.off();
  }

  /** Reads everything once per frame. While a panel is open, only presses count. */
  read(dt: number, panelOpen: boolean): { controls: Controls; presses: Press[] } {
    const c: Controls = { ...IDLE };
    const key = (code: string) => (this.down.has(code) ? 1 : 0);
    let pad: Gamepad | null = null;
    try {
      pad =
        [...(navigator.getGamepads?.() ?? [])].find((p): p is Gamepad => p !== null && p.connected) ?? null;
    } catch {
      // Some frames do not allow the Gamepad API; the keyboard still works.
    }
    const button = (i: number) => pad?.buttons[i]?.value ?? 0;
    if (pad) {
      this.glyphs = glyphSetFor(pad.id);
      const now = pad.buttons.map((b) => b.value > 0.4);
      if (now.some((v, i) => v && !this.padBefore[i])) notePadPress();
      // Menu navigation has its own reader while a panel is open; here only pause and tray close it.
      for (const [i, press] of PAD)
        if (now[i] && !this.padBefore[i] && (!panelOpen || press === 'pause' || press === 'tray'))
          this.presses.add(press);
      this.padBefore = now;
    }
    const axis = (i: number) => curve(pad?.axes[i] ?? 0);
    if (!panelOpen) {
      if (this.mode === 'cath') {
        c.inner = key('KeyW') - key('KeyS') - axis(3);
        c.innerTurn = key('KeyD') - key('KeyA') + axis(2);
        c.outer = key('ArrowUp') - key('ArrowDown') - axis(1);
        c.outerTurn = key('ArrowRight') - key('ArrowLeft') + axis(0);
        c.inject = key('KeyE') === 1 || button(7) > 0.25;
        c.fluoro = button(6) > 0.25;
        c.dsa = button(4) > 0.4;
      } else {
        c.cranial = key('KeyW') - key('KeyS') - axis(1);
        c.rao = key('KeyQ') - key('KeyE') + button(6) - button(7);
        c.panX = key('ArrowRight') - key('ArrowLeft') + axis(2);
        c.panZ = key('ArrowUp') - key('ArrowDown') - axis(3);
        c.fluoro = button(4) > 0.4;
      }
      c.act = key('Enter') === 1 || button(0) > 0.4;
      c.fluoro ||= key('Space') === 1 || this.held.has('fluoro');
      c.dsa ||= key('KeyF') === 1 || this.held.has('dsa');
      c.inject ||= this.held.has('inject');
      c.act ||= this.held.has('act');
      c.fine = key('ShiftLeft') === 1 || key('ShiftRight') === 1 || this.padFine;
      // Drags are distances; hand them out at the devices' top speed.
      const spend = (name: keyof SuiteInput['drag'], rate: number): number => {
        const most = rate * dt;
        const part = Math.max(-most, Math.min(most, this.drag[name]));
        this.drag[name] =
          Math.abs(this.drag[name]) > most * 14
            ? Math.sign(this.drag[name]) * most * 14
            : this.drag[name] - part;
        return most > 0 ? part / most : 0;
      };
      c.inner = clampUnit(c.inner + spend('inner', FEEL.advance));
      c.outer = clampUnit(c.outer + spend('outer', FEEL.advance));
      c.innerTurn = clampUnit(c.innerTurn + spend('innerTurn', FEEL.rotate));
      c.outerTurn = clampUnit(c.outerTurn + spend('outerTurn', FEEL.rotate));
      c.rao = clampUnit(c.rao + spend('rao', 40));
      c.cranial = clampUnit(c.cranial + spend('cranial', 30));
      c.panX = clampUnit(c.panX + spend('panX', 160));
      c.panZ = clampUnit(c.panZ + spend('panZ', 160));
    }
    if (!panelOpen) {
      const { inner, outer } = this.touch;
      if (this.mode === 'cath') {
        c.inner = clampUnit(c.inner + (inner?.push ?? 0));
        c.innerTurn = clampUnit(c.innerTurn + (inner?.turn ?? 0));
        c.outer = clampUnit(c.outer + (outer?.push ?? 0));
        c.outerTurn = clampUnit(c.outerTurn + (outer?.turn ?? 0));
        // Two thumbs are busy, so the pedal follows them.
        c.fluoro ||= inner !== null || outer !== null;
      } else {
        c.rao = clampUnit(c.rao - (outer?.turn ?? 0));
        c.cranial = clampUnit(c.cranial + (outer?.push ?? 0));
        c.panX = clampUnit(c.panX + (inner?.turn ?? 0));
        c.panZ = clampUnit(c.panZ + (inner?.push ?? 0));
      }
    }
    const follow = 1 - Math.exp(-dt / 0.055);
    for (const k of ['inner', 'outer', 'innerTurn', 'outerTurn'] as const) {
      this.smooth[k] += (c[k] - this.smooth[k]) * follow;
      if (Math.abs(this.smooth[k]) < 0.01) this.smooth[k] = 0;
      c[k] = this.smooth[k];
    }
    this.live =
      [c.inner, c.outer, c.innerTurn, c.outerTurn].some((x) => Math.abs(x) > 0.2) ||
      c.dsa ||
      c.act ||
      c.inject;
    const presses = [...this.presses];
    this.presses.clear();
    return { controls: c, presses };
  }

  rumble(strong: number, weak: number, ms: number): void {
    try {
      const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected);
      void pad?.vibrationActuator
        ?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak })
        ?.catch?.(() => undefined);
    } catch {
      // Rumble is a bonus.
    }
  }
}
