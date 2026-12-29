import type { VesselDef } from './anatomy';
import type { ToolKind } from './devices';

export interface Target {
  readonly id: string;
  readonly label: string;
  readonly vessel: string;
  /** Where on the vessel, 0 (origin) to 1 (end). */
  readonly at: readonly [number, number];
  readonly tools: readonly ToolKind[];
  /** Units (coils, vials, inflations) to finish. */
  readonly need: number;
  /** Reference diameter for sizing, mm; the vessel's own when absent. */
  readonly size?: number;
  /** Other vessels where the same treatment also counts. */
  readonly also?: readonly string[];
  /** Must be finished first, or the learner is told why. */
  readonly after?: { readonly target: string; readonly else: string };
  /** Direction the tip must face (needle and biopsy). */
  readonly face?: 'anterior';
}

export type Lesion =
  | {
      readonly kind: 'bleed';
      readonly vessel: string;
      readonly at: number;
      readonly rate: number;
      readonly stops: readonly string[];
      readonly backdoor?: string;
    }
  | {
      readonly kind: 'stenosis';
      readonly vessel: string;
      readonly at: number;
      readonly length: number;
      readonly residual: number;
      readonly fixedBy: readonly string[];
    }
  | {
      readonly kind: 'clot';
      readonly vessel: string;
      readonly at: number;
      readonly length: number;
      readonly fixedBy: readonly string[];
    }
  | {
      readonly kind: 'tumor';
      readonly vessel: string;
      readonly radius: number;
      readonly stops: readonly string[];
      readonly label: string;
    };

export type Step = {
  readonly text: string;
  readonly why: string;
  /** Devices and tools a mentor would hand you. */
  readonly gear?: string;
  /** Catheter, and microcatheter if any, for this step. */
  readonly stack?: readonly string[];
} & (
  | { readonly do: 'reach'; readonly vessel: string; readonly at?: number }
  | { readonly do: 'run'; readonly vessel: string; readonly also?: readonly string[] }
  | { readonly do: 'treat'; readonly target: string; readonly tool: ToolKind; readonly size?: number }
);

export interface CaseDef {
  readonly id: string;
  /** Number in the owner's case list. */
  readonly n: number;
  readonly title: string;
  readonly group:
    'Bleeding' | 'Embolization' | 'Oncology' | 'Veins and filters' | 'Clot and stenosis' | 'Neuro' | 'Portal';
  readonly level: 1 | 2 | 3;
  readonly system: 'artery' | 'vein';
  readonly sex: 'f' | 'm';
  readonly patient: string;
  readonly story: string;
  readonly findings: readonly string[];
  readonly plan: string;
  readonly access: {
    readonly vessel: string;
    readonly at: number;
    readonly toward: 'root' | 'end';
    readonly label: string;
    readonly french: number;
  };
  readonly stack: readonly string[];
  readonly vitals: { readonly hr: number; readonly sbp: number; readonly spo2: number };
  /** Blood already lost, mL. */
  readonly lost?: number;
  readonly add?: readonly VesselDef[];
  readonly omit?: readonly string[];
  /** Vessels hidden and closed until a needle opens them. */
  readonly closed?: readonly string[];
  readonly lesions: readonly Lesion[];
  readonly targets: readonly Target[];
  readonly steps: readonly Step[];
  /** Territories that must not be embolized: vessel id to consequence. */
  readonly protect: Readonly<Record<string, string>>;
  readonly pearls: readonly string[];
  readonly closure: string;
  /** Topic tag, so a later learning platform can link to the case. */
  readonly topic: string;
}
