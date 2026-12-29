/**
 * Wires, catheters and treatment tools of the case suite. `ref` is the item in data/devices/ that carries the sourced
 * sizes and compatibility; the feel values here (curve, reach, stiffness, support) are DESIGN values for the
 * lightweight model, and treatment amounts are ESTIMATED teaching values.
 */

const DEG = Math.PI / 180;

export interface DeviceDef {
  readonly id: string;
  readonly ref: string;
  readonly name: string;
  readonly role: 'wire' | 'catheter' | 'micro';
  /** Outer diameter, mm. */
  readonly od: number;
  /** Largest wire it takes, mm. */
  readonly lumen?: number;
  /** Tip curve: total bend (rad) over `curve` mm. */
  readonly bend: number;
  readonly curve: number;
  /** Take-off angles (rad from straight ahead) the tip can hook or steer into. */
  readonly reach: readonly [number, number];
  /** Wires: support for a catheter. Catheters: how much support they ask for. 1 is average. */
  readonly stiff: number;
  /** Hand and power injection rates, mL/s. */
  readonly hand?: number;
  readonly power?: number;
  readonly note: string;
}

const dev = (
  d: Omit<DeviceDef, 'bend' | 'reach'> & { bend: number; reach: readonly [number, number] },
): DeviceDef => ({
  ...d,
  bend: d.bend * DEG,
  reach: [d.reach[0] * DEG, d.reach[1] * DEG],
});

export const DEVICES: readonly DeviceDef[] = [
  dev({
    id: 'bentson',
    ref: 'gw-bentson',
    name: 'Bentson 0.035"',
    role: 'wire',
    od: 0.89,
    bend: 0,
    curve: 0,
    reach: [0, 0],
    stiff: 1,
    note: 'Floppy, safe tip. Goes straight on; it will not steer into side branches.',
  }),
  dev({
    id: 'glide',
    ref: 'gw-glidewire',
    name: 'Angled Glidewire 0.035"',
    role: 'wire',
    od: 0.89,
    bend: 38,
    curve: 12,
    reach: [0, 80],
    stiff: 1,
    note: 'Slippery and steerable. The first choice for selecting branches and crossing stenoses.',
  }),
  dev({
    id: 'amplatz',
    ref: 'gw-amplatz-super-stiff-bsc',
    name: 'Amplatz Super Stiff 0.035"',
    role: 'wire',
    od: 0.89,
    bend: 0,
    curve: 0,
    reach: [0, 0],
    stiff: 2.4,
    note: 'A rail for sheaths, stents and large catheters. Not for steering.',
  }),
  dev({
    id: 'gt',
    ref: 'mw-glidewire-gt',
    name: 'Glidewire GT 0.016" microwire',
    role: 'wire',
    od: 0.41,
    bend: 45,
    curve: 6,
    reach: [0, 125],
    stiff: 0.6,
    note: 'Shapeable tip for small and sharply angled branches, through a microcatheter.',
  }),
  dev({
    id: 'pigtail',
    ref: 'cath-pigtail',
    name: '5F Pigtail',
    role: 'catheter',
    od: 1.67,
    lumen: 0.97,
    bend: 300,
    curve: 38,
    reach: [1, 0],
    stiff: 1,
    hand: 4,
    power: 20,
    note: 'Flush catheter for power runs in the aorta, vena cava and pulmonary arteries.',
  }),
  dev({
    id: 'cobra',
    ref: 'cath-cobra',
    name: '5F Cobra C2',
    role: 'catheter',
    od: 1.67,
    lumen: 0.97,
    bend: 95,
    curve: 34,
    reach: [40, 150],
    stiff: 1,
    hand: 4,
    power: 6,
    note: 'The all-round visceral catheter: celiac, SMA, renal, up-and-over and internal iliac.',
  }),
  dev({
    id: 'sos',
    ref: 'cath-sos-omni',
    name: '5F Sos Omni',
    role: 'catheter',
    od: 1.67,
    lumen: 0.97,
    bend: 175,
    curve: 38,
    reach: [70, 180],
    stiff: 1,
    hand: 4,
    power: 5,
    note: 'Reverse curve: form it in the aorta and pull down into steep branches.',
  }),
  dev({
    id: 'simmons',
    ref: 'cath-simmons',
    name: '5F Simmons 2',
    role: 'catheter',
    od: 1.67,
    lumen: 0.97,
    bend: 170,
    curve: 60,
    reach: [75, 180],
    stiff: 1,
    hand: 4,
    power: 6,
    note: 'Large reverse curve for a difficult arch.',
  }),
  dev({
    id: 'h1',
    ref: 'cath-headhunter',
    name: '5F Headhunter H1',
    role: 'catheter',
    od: 1.67,
    lumen: 0.97,
    bend: 62,
    curve: 30,
    reach: [15, 140],
    stiff: 0.9,
    hand: 4,
    power: 7,
    note: 'Forward curve for the great vessels of the arch.',
  }),
  dev({
    id: 'bern',
    ref: 'cath-berenstein',
    name: '5F Berenstein',
    role: 'catheter',
    od: 1.67,
    lumen: 0.97,
    bend: 40,
    curve: 14,
    reach: [10, 95],
    stiff: 0.8,
    hand: 4,
    power: 5,
    note: 'Short angled tip: simple forward selections, iliac, femoral and venous work.',
  }),
  dev({
    id: 'ruc',
    ref: 'cath-roberts-uterine',
    name: '5F Roberts uterine',
    role: 'catheter',
    od: 1.67,
    lumen: 0.97,
    bend: 170,
    curve: 55,
    reach: [45, 180],
    stiff: 0.9,
    hand: 4,
    power: 4,
    note: 'Long reverse curve shaped to reach both uterine arteries from one groin.',
  }),
  dev({
    id: 'mpa',
    ref: 'cath-multipurpose',
    name: '5F Multipurpose',
    role: 'catheter',
    od: 1.67,
    lumen: 0.97,
    bend: 55,
    curve: 20,
    reach: [10, 125],
    stiff: 0.9,
    hand: 4,
    power: 6,
    note: 'Gentle curve for hepatic veins, gonadal veins and pulmonary arteries.',
  }),
  dev({
    id: 'guide',
    ref: 'cath-guide',
    name: '6F Guide catheter',
    role: 'catheter',
    od: 2.1,
    lumen: 1.8,
    bend: 45,
    curve: 20,
    reach: [15, 130],
    stiff: 1.2,
    hand: 6,
    power: 8,
    note: 'Large lumen platform for neuro and stent work.',
  }),
  dev({
    id: 'aspir',
    ref: 'thrombectomy-flowtriever',
    name: 'Large-bore aspiration catheter',
    role: 'catheter',
    od: 6.7,
    lumen: 1.8,
    bend: 45,
    curve: 40,
    reach: [10, 130],
    stiff: 1.6,
    hand: 6,
    power: 10,
    note: '20F class catheter for pulmonary embolism. Needs a stiff rail wire.',
  }),
  dev({
    id: 'aspir8',
    ref: 'thrombectomy-indigo-lightning',
    name: '8F Aspiration catheter',
    role: 'catheter',
    od: 2.67,
    lumen: 1.8,
    bend: 35,
    curve: 20,
    reach: [10, 100],
    stiff: 1.1,
    hand: 5,
    power: 6,
    note: 'Continuous aspiration for leg clot.',
  }),
  dev({
    id: 'micro',
    ref: 'mc-progreat-2.4',
    name: 'Progreat 2.4F microcatheter',
    role: 'micro',
    od: 0.8,
    lumen: 0.5,
    bend: 0,
    curve: 0,
    reach: [0, 0],
    stiff: 0.45,
    hand: 1.6,
    power: 2.5,
    note: 'Superselective catheter for small arteries. Goes inside a 5F or larger catheter.',
  }),
];

export const device = (id: string): DeviceDef => {
  const found = DEVICES.find((d) => d.id === id);
  if (found === undefined) throw new Error(`No device ${id}`);
  return found;
};

export type ToolKind =
  | 'coil'
  | 'plug'
  | 'gelfoam'
  | 'particles'
  | 'chemo'
  | 'y90'
  | 'liquid'
  | 'sclerosant'
  | 'occlusion'
  | 'balloon'
  | 'stent'
  | 'covered'
  | 'carotid'
  | 'filter'
  | 'snare'
  | 'aspirate'
  | 'stentriever'
  | 'sample'
  | 'pressure'
  | 'biopsy'
  | 'needle';

export interface ToolDef {
  readonly kind: ToolKind;
  readonly name: string;
  readonly ref?: string;
  /** How it is delivered: from the leading catheter tip, any catheter, or over a wire that crosses the target. */
  readonly via: 'tip' | 'micro' | 'cath' | 'wire';
  /** Sizes to choose from, mm, and the size-to-vessel ratio that works. */
  readonly sizes?: readonly number[];
  readonly fit?: readonly [number, number];
  /** Seconds of holding Act for one unit. */
  readonly time: number;
  /** Carried by blood flow: reaches every branch beyond the tip. */
  readonly drifts?: boolean;
  readonly verb: string;
  readonly note: string;
}

export const TOOLS: readonly ToolDef[] = [
  {
    kind: 'coil',
    name: 'Detachable coil',
    ref: 'emb-ruby',
    via: 'tip',
    sizes: [2, 3, 4, 5, 6, 8, 10, 12],
    fit: [1.05, 1.7],
    time: 1.6,
    verb: 'Deploying coil',
    note: 'Permanent, precise. Choose about 20 to 30% larger than the artery. Coils close one point: cover both sides of a bleeding vessel.',
  },
  {
    kind: 'plug',
    name: 'Vascular plug',
    ref: 'emb-avp4',
    via: 'cath',
    sizes: [4, 6, 8, 10, 12, 14, 16],
    fit: [1.25, 1.75],
    time: 2.2,
    verb: 'Deploying plug',
    note: 'One device closes a straight, larger vessel. Oversize by 30 to 50%.',
  },
  {
    kind: 'gelfoam',
    name: 'Gelfoam slurry',
    ref: 'emb-gelfoam',
    via: 'tip',
    time: 1.5,
    drifts: true,
    verb: 'Injecting Gelfoam',
    note: 'Temporary, for weeks. Fast for pelvic trauma and postpartum bleeding.',
  },
  {
    kind: 'particles',
    name: 'Microspheres',
    ref: 'emb-embosphere',
    via: 'tip',
    sizes: [0.1, 0.3, 0.5, 0.7],
    time: 1.4,
    drifts: true,
    verb: 'Injecting particles',
    note: 'Permanent and flow-directed. Inject slowly, then stop at near stasis: more will reflux.',
  },
  {
    kind: 'chemo',
    name: 'TACE: drug and Lipiodol or beads',
    ref: 'emb-lc-bead',
    via: 'micro',
    time: 1.6,
    drifts: true,
    verb: 'Injecting chemoembolic',
    note: 'Given as close to the tumor as the feeder allows.',
  },
  {
    kind: 'y90',
    name: 'Y-90 microspheres',
    ref: 'emb-y90-glass',
    via: 'micro',
    time: 1.8,
    drifts: true,
    verb: 'Infusing Y-90',
    note: 'Radiation carried by flow: every branch beyond the tip is treated.',
  },
  {
    kind: 'liquid',
    name: 'Liquid embolic (Onyx or glue)',
    ref: 'emb-onyx',
    via: 'micro',
    time: 1.8,
    drifts: true,
    verb: 'Injecting liquid embolic',
    note: 'Fills a network of vessels beyond the tip. Watch for reflux.',
  },
  {
    kind: 'sclerosant',
    name: 'Sclerosant foam',
    ref: 'emb-sts',
    via: 'tip',
    time: 1.4,
    drifts: true,
    verb: 'Injecting foam',
    note: 'Destroys the vein lining. For varices and gonadal veins, with outflow controlled.',
  },
  {
    kind: 'occlusion',
    name: 'Occlusion balloon',
    via: 'cath',
    time: 1.5,
    verb: 'Inflating occlusion balloon',
    note: 'Stops flow so an agent stays where you put it.',
  },
  {
    kind: 'balloon',
    name: 'Angioplasty balloon',
    ref: 'pta-mustang',
    via: 'wire',
    sizes: [2.5, 4, 5, 6, 7, 8, 10, 12],
    fit: [0.85, 1.15],
    time: 3,
    verb: 'Inflating',
    note: 'Size it 1:1 to the normal vessel next to the lesion. Keep the pressure in the green band.',
  },
  {
    kind: 'stent',
    name: 'Bare stent',
    ref: 'stent-categories',
    via: 'wire',
    sizes: [4, 5, 6, 7, 8, 10, 12, 14, 16, 18],
    fit: [0.95, 1.25],
    time: 2.4,
    verb: 'Deploying stent',
    note: 'Holds a stenosis open. Cover the whole lesion.',
  },
  {
    kind: 'covered',
    name: 'Covered stent',
    ref: 'stent-categories',
    via: 'wire',
    sizes: [5, 6, 7, 8, 10, 12],
    fit: [0.9, 1.3],
    time: 2.6,
    verb: 'Deploying covered stent',
    note: 'A lined stent, for the TIPS tract and vein outflow.',
  },
  {
    kind: 'carotid',
    name: 'Carotid stent with filter protection',
    ref: 'stent-categories',
    via: 'wire',
    sizes: [6, 7, 8, 10],
    fit: [1.0, 1.55],
    time: 3,
    verb: 'Filter open, deploying stent',
    note: 'A filter opens in the distal ICA first, to catch debris.',
  },
  {
    kind: 'filter',
    name: 'Retrievable IVC filter',
    ref: 'ivcf-denali',
    via: 'cath',
    time: 2.4,
    verb: 'Unsheathing filter',
    note: 'Goes just below the lowest renal vein, in a cava of 28 mm or less.',
  },
  {
    kind: 'snare',
    name: 'Snare',
    ref: 'snare-gooseneck',
    via: 'cath',
    time: 2.6,
    verb: 'Snaring the hook',
    note: 'Catch the filter hook from above, then sheath the filter.',
  },
  {
    kind: 'aspirate',
    name: 'Aspiration',
    ref: 'thrombectomy-flowtriever',
    via: 'cath',
    time: 2.4,
    verb: 'Aspirating',
    note: 'Suction at the clot face. Every second also removes blood.',
  },
  {
    kind: 'stentriever',
    name: 'Stent retriever',
    via: 'micro',
    time: 3,
    verb: 'Deploying and pulling',
    note: 'Opens inside the clot, then pulls it into the guide under suction.',
  },
  {
    kind: 'sample',
    name: 'Blood sample',
    via: 'cath',
    time: 1.6,
    verb: 'Drawing sample',
    note: 'Draw gently: small veins collapse and rupture.',
  },
  {
    kind: 'pressure',
    name: 'Pressure measurement',
    via: 'cath',
    time: 1.6,
    verb: 'Measuring pressure',
    note: 'Free, then wedged. The difference is the portal gradient.',
  },
  {
    kind: 'biopsy',
    name: 'Transjugular biopsy needle',
    via: 'cath',
    time: 1.4,
    verb: 'Taking core',
    note: 'Turn anterior from the right hepatic vein, away from the capsule.',
  },
  {
    kind: 'needle',
    name: 'TIPS needle',
    ref: 'tips-procedure',
    via: 'cath',
    time: 1.8,
    verb: 'Passing the needle',
    note: 'From the right hepatic vein, turn anterior toward the right portal vein.',
  },
];

export const tool = (kind: ToolKind): ToolDef => {
  const found = TOOLS.find((t) => t.kind === kind);
  if (found === undefined) throw new Error(`No tool ${kind}`);
  return found;
};

/** Design values of the lightweight model: speeds in mm/s and rad/s, forces 0 to 1. */
export const FEEL = {
  advance: 55,
  rotate: 4.2,
  fine: 0.25,
  /** Hands move faster while the tip is in a vessel wider than this diameter (mm). */
  wide: 12,
  wideGain: 1.8,
  /** Power runs in a vessel this wide (mm) are set above its flow, so contrast also climbs upstream. */
  refluxFrom: 6.5,
  refluxGain: 2.6,
  /** Slack a tortuous path takes up, mm per rad of turning, before the tip moves. */
  slackPerRad: 1.1,
  /** Extra push (mm) a held tip takes before it gives way. */
  giveWay: 14,
  aimTolerance: 38 * DEG,
  sheath: 60,
} as const;
