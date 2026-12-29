import { useMemo, useRef, useState } from 'react';
import { DISCLAIMER } from '../../app/disclaimer';
import { Button } from '../../ui/primitives';
import { useMenuPad } from '../../ui/useMenuPad';
import { CASES } from '../content/cases';
import { pictureOf } from '../content/pictures';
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
      <div className="mx-auto max-w-[86rem]">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">Choose a case</h1>
            <p className="mt-1.5 text-base text-ink-300">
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
        <ul className="mt-6 grid gap-x-5 gap-y-3 sm:grid-cols-2 sm:gap-y-8 lg:grid-cols-3 xl:grid-cols-4">
          {list.map((c) => {
            const mine = best[c.id];
            const top = Math.max(mine?.guided ?? -1, mine?.exam ?? -1);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  data-testid={`case-${c.id}`}
                  onClick={() => onPick(c.id)}
                  className="group grid h-full w-full grid-cols-[7.5rem_1fr] gap-x-4 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-400 focus-visible:ring-offset-4 focus-visible:ring-offset-suite-950 sm:flex sm:flex-col"
                >
                  <span className="relative block aspect-[4/3] w-full self-start overflow-hidden rounded-lg bg-black">
                    <img
                      src={pictureOf(c.id)}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover brightness-[.82] transition duration-300 group-hover:brightness-105 group-focus-visible:brightness-105"
                    />
                    {top >= 0 && (
                      <span className="absolute right-1.5 bottom-1.5 rounded-md bg-black/80 px-2 py-1 text-sm font-medium text-white">
                        Best {top}
                      </span>
                    )}
                  </span>
                  <span className="block sm:mt-3">
                    <span className="block text-base leading-snug font-semibold text-ink-100">{c.title}</span>
                    <span className="mt-0.5 block text-sm text-ink-500">
                      {c.group}, {(LEVEL[c.level] ?? '').toLowerCase()}
                    </span>
                    <span className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-ink-300">
                      {c.patient}. {c.story}
                    </span>
                  </span>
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
