import { useMemo, useRef, useState } from 'react';
import { DISCLAIMER } from '../../app/disclaimer';
import { Button, Eyebrow } from '../../ui/primitives';
import { useMenuPad } from '../../ui/useMenuPad';
import { CASES } from '../content/cases';
import type { CaseDef } from '../content/types';
import { bests } from './records';

const GROUPS = [
  'All',
  'Bleeding',
  'Embolization',
  'Oncology',
  'Veins and filters',
  'Clot and stenosis',
  'Neuro',
  'Portal',
] as const;
export const LEVEL = ['', 'Core', 'Intermediate', 'Advanced'] as const;
const TONE: Readonly<Record<CaseDef['group'], string>> = {
  Bleeding: '#e0615c',
  Embolization: '#d98a4e',
  Oncology: '#c7a14a',
  'Veins and filters': '#5b8fd6',
  'Clot and stenosis': '#4fb3bf',
  Neuro: '#9b86d8',
  Portal: '#6fae7d',
};

export function CaseList({
  onPick,
  onBack,
}: {
  readonly onPick: (id: string) => void;
  readonly onBack: () => void;
}) {
  const [group, setGroup] = useState<(typeof GROUPS)[number]>('All');
  const root = useRef<HTMLElement>(null);
  useMenuPad(root, onBack);
  const best = useMemo(() => bests(), []);
  const list = CASES.filter((c) => group === 'All' || c.group === group);
  const solved = CASES.filter((c) => best[c.id] !== undefined).length;
  return (
    <main ref={root} className="min-h-full px-4 py-8 sm:px-8" data-testid="case-list">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Eyebrow>Case library</Eyebrow>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight">Choose a case</h1>
            <p className="mt-2 text-sm text-ink-300">
              {solved} of {CASES.length} finished
            </p>
          </div>
          <Button onClick={onBack}>Back to start</Button>
        </div>
        <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="Filter cases">
          {GROUPS.map((g) => (
            <button
              key={g}
              type="button"
              aria-pressed={g === group}
              onClick={() => setGroup(g)}
              className={`rounded-full px-3.5 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent-400 ${g === group ? 'bg-ink-100 font-semibold text-suite-950' : 'bg-white/[0.05] text-ink-300 hover:bg-white/10'}`}
            >
              {g}
            </button>
          ))}
        </div>
        <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((c) => {
            const mine = best[c.id];
            const top = Math.max(mine?.guided ?? -1, mine?.exam ?? -1);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  data-testid={`case-${c.id}`}
                  onClick={() => onPick(c.id)}
                  className="flex h-full w-full flex-col rounded-xl bg-suite-900 p-4 text-left transition outline-none hover:bg-suite-800 focus-visible:ring-2 focus-visible:ring-accent-400"
                >
                  <span className="flex items-center gap-2 text-xs text-ink-300">
                    <span className="h-2 w-2 rounded-full" style={{ background: TONE[c.group] }} />
                    {c.group}
                    <span className="ml-auto text-ink-500">{LEVEL[c.level]}</span>
                  </span>
                  <span className="mt-2 text-base leading-snug font-semibold text-ink-100">{c.title}</span>
                  <span className="mt-1.5 text-sm leading-relaxed text-ink-300">
                    {c.patient}. {c.story}
                  </span>
                  {top >= 0 && (
                    <span className="mt-auto pt-3 text-sm font-medium text-accent-400">Best score {top}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        <p className="mt-10 max-w-3xl text-xs leading-relaxed text-ink-500">{DISCLAIMER}</p>
      </div>
    </main>
  );
}
