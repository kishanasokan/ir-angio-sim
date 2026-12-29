import type { CaseDef } from '../content/types';
import { score, type Sim } from '../sim/sim';

/** Best scores in this browser, and the result object another page can listen for. */

const KEY = 'irsim:cases';
export interface Best {
  guided?: number;
  exam?: number;
}

export function bests(): Record<string, Best> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Best>;
  } catch {
    return {};
  }
}

export interface CaseResult {
  readonly type: 'irsim:case-result';
  readonly caseId: string;
  readonly topic: string;
  readonly mode: 'guided' | 'exam';
  readonly success: boolean;
  readonly score: number;
  readonly criticalErrors: readonly string[];
  readonly missedSteps: readonly string[];
}

export function record(def: CaseDef, sim: Sim): CaseResult {
  const s = score(sim);
  const mode = sim.guided ? 'guided' : 'exam';
  const result: CaseResult = {
    type: 'irsim:case-result',
    caseId: def.id,
    topic: def.topic,
    mode,
    success: s.success,
    score: s.total,
    criticalErrors: sim.mistakes.map((m) => m.text),
    missedSteps: def.steps.slice(sim.step).map((x) => x.text),
  };
  try {
    const all = bests();
    const mine = all[def.id] ?? {};
    if (s.success && s.total > (mine[mode] ?? -1))
      localStorage.setItem(KEY, JSON.stringify({ ...all, [def.id]: { ...mine, [mode]: s.total } }));
  } catch {
    // Without storage the score still shows; it just is not kept.
  }
  window.dispatchEvent(new CustomEvent('irsim:case-result', { detail: result }));
  if (window.parent !== window) window.parent.postMessage(result, '*');
  return result;
}
