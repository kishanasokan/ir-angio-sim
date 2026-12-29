import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Kbd } from '../../ui/primitives';
import { useMenuPad } from '../../ui/useMenuPad';
import { caseById } from '../content/cases';
import type { CaseDef } from '../content/types';
import { createSim, mistake, score, type Sim } from '../sim/sim';
import { LEVEL } from './CaseList';
import { Puncture } from './Puncture';
import { record } from './records';
import { SuiteView } from './SuiteView';

type Phase = 'brief' | 'access' | 'suite' | 'debrief';

/** One case from briefing to debrief. */
export function CaseScreen({ id, onExit }: { readonly id: string; readonly onExit: () => void }) {
  const def = caseById(id);
  const [phase, setPhase] = useState<Phase>('brief');
  const [guided, setGuided] = useState(true);
  const [sim, setSim] = useState<Sim | null>(null);
  const start = (g: boolean) => {
    setGuided(g);
    setSim(createSim(def, g));
    setPhase('access');
  };
  const enter = useCallback(() => setPhase('suite'), []);
  const miss = useCallback((text: string) => sim && mistake(sim, text, 4), [sim]);
  const end = useCallback(() => {
    if (sim) record(def, sim);
    setPhase('debrief');
  }, [def, sim]);
  if (phase === 'brief' || sim === null) return <Brief def={def} onStart={start} onExit={onExit} />;
  if (phase === 'access') return <Puncture def={def} onDone={enter} onMiss={miss} />;
  if (phase === 'suite') return <SuiteView sim={sim} onEnd={end} onExit={onExit} />;
  return (
    <Debrief def={def} sim={sim} onAgain={() => start(guided)} onExam={() => start(false)} onExit={onExit} />
  );
}

function Brief({
  def,
  onStart,
  onExit,
}: {
  readonly def: CaseDef;
  readonly onStart: (guided: boolean) => void;
  readonly onExit: () => void;
}) {
  const root = useRef<HTMLElement>(null);
  useMenuPad(root, onExit);
  return (
    <main ref={root} className="flex min-h-full items-center justify-center px-4 py-8" data-testid="brief">
      <div className="w-full max-w-4xl">
        <p className="text-sm text-ink-300">
          {def.group} · {LEVEL[def.level]}
        </p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">{def.title}</h1>
        <div className="mt-6 grid gap-6 md:grid-cols-[1.25fr_1fr]">
          <div>
            <p className="text-lg leading-relaxed">
              {def.patient}. {def.story}
            </p>
            <ul className="mt-4 space-y-2 text-base text-ink-300">
              {def.findings.map((f) => (
                <li key={f} className="flex gap-3">
                  <span aria-hidden className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-400" />
                  {f}
                </li>
              ))}
            </ul>
            <h2 className="mt-6 text-sm font-semibold text-ink-100">Plan</h2>
            <p className="mt-1 text-base leading-relaxed text-ink-300">{def.plan}</p>
            <h2 className="mt-4 text-sm font-semibold text-ink-100">Access</h2>
            <p className="mt-1 text-base text-ink-300">
              {def.access.label}, {def.access.french}F sheath
            </p>
          </div>
          <div className="rounded-xl bg-suite-900 p-5">
            <h2 className="text-sm font-semibold">Controls</h2>
            <ul className="mt-3 space-y-2.5 text-sm text-ink-300">
              {[
                ['W S A D', 'Right stick', 'Wire: push, pull, turn'],
                ['Arrows', 'Left stick', 'Catheter: push, pull, turn'],
                ['Space', 'LT', 'Fluoro (hold)'],
                ['F', 'LB', 'DSA run (hold)'],
                ['E', 'RT', 'Contrast puff'],
                ['B', 'RB', 'Devices and treatment tools'],
                ['Enter', 'A', 'Use the tool (hold)'],
                ['C', 'Y', 'Switch to C-arm controls'],
              ].map(([k, p, t]) => (
                <li key={t} className="grid grid-cols-[4.75rem_5.25rem_1fr] items-center gap-2">
                  <span>
                    <Kbd>{k}</Kbd>
                  </span>
                  <span className="text-xs text-ink-500">{p}</span>
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button variant="primary" autoFocus data-testid="start-guided" onClick={() => onStart(true)}>
            Guided case
          </Button>
          <Button data-testid="start-exam" onClick={() => onStart(false)}>
            Independent case, no hints
          </Button>
          <Button variant="ghost" onClick={onExit}>
            Back to cases
          </Button>
        </div>
      </div>
    </main>
  );
}

function Debrief({
  def,
  sim,
  onAgain,
  onExam,
  onExit,
}: {
  readonly def: CaseDef;
  readonly sim: Sim;
  readonly onAgain: () => void;
  readonly onExam: () => void;
  readonly onExit: () => void;
}) {
  const root = useRef<HTMLElement>(null);
  useMenuPad(root, onExit);
  const s = score(sim);
  useEffect(() => root.current?.scrollTo(0, 0), []);
  return (
    <main ref={root} className="flex min-h-full items-center justify-center px-4 py-8" data-testid="debrief">
      <div className="w-full max-w-4xl">
        <p className="text-sm text-ink-300">
          {def.title} · {sim.guided ? 'Guided' : 'Independent'}
        </p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">
          {s.success
            ? 'The case is finished'
            : sim.over === 'failed'
              ? 'The case ended early'
              : 'Finished with work left to do'}
        </h1>
        {sim.overReason && <p className="mt-2 text-base text-danger-400">{sim.overReason}</p>}
        <div className="mt-6 grid gap-8 md:grid-cols-[1fr_1.2fr]">
          <div>
            <p className="text-7xl font-semibold tabular-nums" data-testid="score">
              {s.total}
            </p>
            <p className="mt-1 text-base text-accent-400">{s.grade}</p>
            <ul className="mt-6 space-y-3">
              {s.parts.map((p) => (
                <li key={p.label} className="text-sm">
                  <span className="flex justify-between">
                    <span className="text-ink-300">{p.label}</span>
                    <span className="tabular-nums">
                      {p.value} · {p.points}/{p.of}
                    </span>
                  </span>
                  <span className="mt-1 block h-1.5 rounded-full bg-suite-700">
                    <span
                      className="block h-full rounded-full bg-accent-400"
                      style={{ width: `${(100 * p.points) / p.of}%` }}
                    />
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className="space-y-5 text-base leading-relaxed">
            <section>
              <h2 className="text-sm font-semibold">Safety</h2>
              {sim.mistakes.length === 0 ? (
                <p className="text-ink-300">No safety errors.</p>
              ) : (
                <ul className="mt-1 space-y-1 text-ink-300">
                  {sim.mistakes.map((m) => (
                    <li key={m.text}>
                      {m.text} <span className="text-danger-400">−{m.points}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {sim.step < def.steps.length && (
              <section>
                <h2 className="text-sm font-semibold">Steps not completed</h2>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-ink-300">
                  {def.steps.slice(sim.step).map((x) => (
                    <li key={x.text}>{x.text}</li>
                  ))}
                </ul>
              </section>
            )}
            <section>
              <h2 className="text-sm font-semibold">Remember</h2>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-ink-300">
                {def.pearls.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </section>
            <section>
              <h2 className="text-sm font-semibold">Closure</h2>
              <p className="text-ink-300">{def.closure}</p>
            </section>
          </div>
        </div>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button variant="primary" autoFocus onClick={onExit}>
            Choose another case
          </Button>
          <Button onClick={onAgain}>Play again</Button>
          {sim.guided && <Button onClick={onExam}>Try it without hints</Button>}
        </div>
      </div>
    </main>
  );
}
