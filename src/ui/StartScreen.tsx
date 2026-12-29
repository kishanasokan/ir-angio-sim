import { useCallback, useRef, useState } from 'react';
import { appData } from '../app/appData';
import hero from '../suite/view/hero.webp';
import { DISCLAIMER } from '../app/disclaimer';
import { defaultSheathFrench } from '../data/sandboxChoices';
import { useSession } from '../state/session';
import { ControlsReference, PadPrompt } from './ControlsOverlay';
import { DEMO_TITLES } from './demos';
import { Button, Panel } from './primitives';
import { SettingsPanel } from './SettingsPanel';
import { useMenuPad } from './useMenuPad';

/**
 * The start screen (prompts/M1-foundations.md §7): the title, the exact disclaimer (golden rule 1), Enter sandbox,
 * Watch a demo, the controls reference with the detected controller's glyphs, and Settings. The D-pad and A work
 * here too.
 */

type Sheet = 'demos' | 'controls' | 'settings' | null;

export function StartScreen() {
  const data = appData();
  const goTo = useSession((state) => state.goTo);
  const start = useSession((state) => state.start);
  const [sheet, setSheet] = useState<Sheet>(null);
  const root = useRef<HTMLElement>(null);
  const back = useCallback(() => setSheet(null), []);
  const pad = useMenuPad(root, back);
  const sandbox = data.sandbox;
  const defaultWire = sandbox.initialStack.at(-1) ?? '';
  const defaultFrench = defaultSheathFrench(sandbox);

  return (
    <main
      ref={root}
      className="relative flex min-h-full items-center justify-center overflow-hidden px-4 py-12"
    >
      <img
        src={hero}
        alt=""
        className="hero pointer-events-none absolute inset-y-0 right-0 h-full w-full object-cover object-[50%_30%] opacity-25 lg:w-[62%] lg:opacity-100"
      />
      <div className="relative grid w-full max-w-6xl gap-10 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <h1 className="max-w-lg text-4xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-6xl">
            IR Angio Suite Simulator
          </h1>
          <p className="mt-5 max-w-md text-lg leading-relaxed text-ink-300">
            Steer wires and catheters under fluoroscopy, run angiograms and treat 32 patients, from bleeding
            ulcers to stroke. Use a controller, a keyboard and mouse, or your thumbs on a phone.
          </p>

          <div className="mt-8 flex flex-wrap gap-3">
            <Button
              variant="primary"
              className="px-6 py-3 text-base"
              data-testid="open-cases"
              autoFocus
              onClick={() => goTo('cases')}
            >
              Choose a case
            </Button>
            <Button variant="ghost" data-testid="enter-sandbox" onClick={() => goTo('setup')}>
              Physics sandbox
            </Button>
            <Button
              variant="ghost"
              data-testid="watch-demo"
              onClick={() => setSheet(sheet === 'demos' ? null : 'demos')}
            >
              Sandbox demos
            </Button>
            <Button variant="ghost" onClick={() => setSheet(sheet === 'controls' ? null : 'controls')}>
              Controls
            </Button>
            <Button variant="ghost" onClick={() => setSheet(sheet === 'settings' ? null : 'settings')}>
              Settings
            </Button>
          </div>
          <div className="mt-4 pointer-coarse:hidden">
            <PadPrompt status={pad.status} glyphs={pad.glyphs} />
          </div>

          <section
            aria-labelledby="disclaimer-heading"
            className="mt-10 max-w-lg border-l-2 border-xray pl-4"
          >
            <h2 id="disclaimer-heading" className="text-sm font-semibold">
              Disclaimer
            </h2>
            <p data-testid="disclaimer" className="mt-1 text-sm leading-relaxed text-ink-300">
              {DISCLAIMER}
            </p>
          </section>
          <p className="mt-4 max-w-lg text-xs leading-relaxed text-ink-500">
            X-ray images are computed from CT scans in the TotalSegmentator dataset (Wasserthal et al., CC BY
            4.0), modified.
          </p>
        </div>

        <div className="self-center">
          {sheet === 'demos' && (
            <Panel
              title="Watch a demo"
              subtitle="The autopilot drives through the same controls you use. Take over at any time."
            >
              <ul className="space-y-2 p-4">
                {sandbox.autopilot.map((script) => (
                  <li key={script.id}>
                    <button
                      type="button"
                      data-testid={`demo-${script.id}`}
                      onClick={() =>
                        start({
                          anatomyId: script.anatomy,
                          sheathFrench: defaultFrench,
                          wire: defaultWire,
                          demo: script.id,
                        })
                      }
                      className="w-full rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 text-left transition outline-none hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:ring-accent-400"
                    >
                      <span className="block text-sm font-semibold text-ink-100">
                        {DEMO_TITLES[script.id] ?? script.id}
                      </span>
                      <span className="mt-1 block text-xs leading-relaxed text-ink-300">
                        {script.description}
                      </span>
                      <span className="mt-2 block text-[11px] text-ink-500">
                        {data.repository.anatomyGraphs.get(script.anatomy)?.name ?? script.anatomy}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          {sheet === 'controls' && (
            <Panel title="Controls" subtitle="Y (or C) switches between Cath mode and Control mode.">
              <div className="max-h-[70vh] overflow-auto p-4">
                <ControlsReference glyphs={pad.glyphs} />
              </div>
            </Panel>
          )}
          {sheet === 'settings' && (
            <Panel title="Settings">
              <div className="px-5 py-3">
                <SettingsPanel limits={data.limits} />
              </div>
            </Panel>
          )}
        </div>
      </div>
    </main>
  );
}
