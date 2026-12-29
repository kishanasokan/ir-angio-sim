/**
 * The body-wide vessel map for the case suite. Coordinates are mm: x toward the patient's left, y toward the back,
 * z toward the head; z = 0 is the aortic bifurcation (L4). Each vessel starts on its parent at the point nearest its
 * first coordinate. `d` is the lumen diameter in mm, start to end.
 *
 * Confidence: ESTIMATED. Courses and most calibers are typical adult values, written for teaching and not yet reviewed.
 * Aortic, celiac, SMA, IMA, iliac and prostatic calibers follow data/anatomy/reference.json.
 */

export type P3 = readonly [number, number, number];

export interface VesselDef {
  readonly id: string;
  readonly name: string;
  readonly parent: string | null;
  readonly pts: readonly P3[];
  readonly d: readonly [number, number];
  /** Diameter at each point, when the taper is not linear. */
  readonly ds?: readonly number[];
  /** Resting flow of the bed at the vessel's end, mL/s; estimated from the end diameter when absent. */
  readonly q?: number;
  /** -1 when blood runs toward the root (veins). */
  readonly flow?: -1;
  /** Radius (mm) of the tissue stain at the vessel's end. */
  readonly blush?: number;
  readonly sex?: 'f' | 'm';
}

const v = (
  id: string,
  name: string,
  parent: string | null,
  d: readonly [number, number],
  pts: readonly P3[],
  more: Partial<VesselDef> = {},
): VesselDef => ({ id, name, parent, d, pts, ...more });

/** The left-sided twin of a right-sided vessel; ids start with r / l. */
function mirror(def: VesselDef): VesselDef {
  const swap = (id: string) => `l${id.slice(1)}`;
  return {
    ...def,
    id: swap(def.id),
    name: def.name.replace('Right', 'Left').replace('right', 'left'),
    parent: def.parent === null ? null : swap(def.parent),
    pts: def.pts.map(([x, y, z]) => [-x, y, z] as const),
  };
}
const both = (def: VesselDef): VesselDef[] => [def, mirror(def)];

const HEAD: VesselDef[] = [
  ...both(
    v(
      'rica',
      'Right internal carotid artery',
      'rcca',
      [5.5, 3.4],
      [
        [-34, -20, 505],
        [-38, -8, 530],
        [-36, -4, 565],
        [-30, -12, 585],
        [-24, -20, 592],
        [-22, -32, 600],
        [-20, -25, 612],
      ],
    ),
  ),
  ...both(
    v(
      'rmca',
      'Right middle cerebral artery, M1',
      'rica',
      [2.9, 2.5],
      [
        [-20, -25, 612],
        [-34, -28, 614],
        [-48, -26, 614],
      ],
    ),
  ),
  ...both(
    v(
      'rm2s',
      'Right superior M2 division',
      'rmca',
      [2.1, 1.1],
      [
        [-48, -26, 614],
        [-57, -20, 630],
        [-62, 0, 650],
        [-60, 28, 660],
      ],
      { q: 1.5, blush: 22 },
    ),
  ),
  ...both(
    v(
      'rm2i',
      'Right inferior M2 division',
      'rmca',
      [2, 1.1],
      [
        [-48, -26, 614],
        [-58, -10, 620],
        [-64, 15, 630],
        [-58, 50, 635],
      ],
      { q: 1.5, blush: 22 },
    ),
  ),
  ...both(
    v(
      'raca',
      'Right anterior cerebral artery',
      'rica',
      [2.3, 1.2],
      [
        [-20, -25, 612],
        [-6, -35, 618],
        [-4, -44, 640],
        [-4, -24, 664],
        [-4, 20, 668],
      ],
      { q: 1.4, blush: 18 },
    ),
  ),
  ...both(
    v(
      'reca',
      'Right external carotid artery',
      'rcca',
      [4.6, 3],
      [
        [-34, -20, 505],
        [-44, -26, 528],
        [-50, -14, 560],
      ],
    ),
  ),
  ...both(
    v(
      'rfac',
      'Right facial artery',
      'reca',
      [2.4, 1.4],
      [
        [-43, -26, 525],
        [-42, -50, 534],
        [-30, -76, 560],
      ],
      { q: 0.8 },
    ),
  ),
  ...both(
    v(
      'rmma',
      'Right middle meningeal artery',
      'reca',
      [1.8, 1],
      [
        [-50, -14, 560],
        [-50, -24, 574],
        [-58, -22, 600],
        [-64, -8, 630],
        [-58, 14, 656],
      ],
      { q: 0.5 },
    ),
  ),
  ...both(
    v(
      'rsta',
      'Right superficial temporal artery',
      'reca',
      [2, 1.3],
      [
        [-50, -14, 560],
        [-66, -5, 588],
        [-72, 0, 640],
      ],
      { q: 0.7 },
    ),
  ),
  ...both(
    v(
      'rver',
      'Right vertebral artery',
      'rsca',
      [3.8, 3],
      [
        [-50, -19, 451],
        [-42, 0, 474],
        [-22, 13, 490],
        [-22, 15, 530],
        [-20, 28, 548],
        [-6, 10, 575],
        [-1, -2, 590],
      ],
      { q: 0.6 },
    ),
  ),
];

const LEGS: VesselDef[] = [
  ...both(
    v(
      'riia',
      'Right internal iliac artery',
      'rcia',
      [6, 5.4],
      [
        [-34, 20, -52],
        [-37, 36, -70],
        [-40, 46, -90],
      ],
    ),
  ),
  ...both(
    v(
      'riap',
      'Right posterior division',
      'riia',
      [4.6, 3.6],
      [
        [-40, 46, -90],
        [-50, 62, -98],
        [-62, 70, -102],
      ],
    ),
  ),
  ...both(
    v(
      'rsga',
      'Right superior gluteal artery',
      'riap',
      [3.4, 2],
      [
        [-62, 70, -102],
        [-80, 76, -98],
        [-98, 74, -88],
      ],
      { q: 1.6, blush: 14 },
    ),
  ),
  ...both(
    v(
      'rlsa',
      'Right lateral sacral artery',
      'riap',
      [2, 1.2],
      [
        [-52, 63, -99],
        [-38, 68, -110],
        [-26, 70, -128],
      ],
      { q: 0.4 },
    ),
  ),
  ...both(
    v(
      'riaa',
      'Right anterior division',
      'riia',
      [4.2, 3],
      [
        [-40, 46, -90],
        [-45, 38, -108],
        [-48, 28, -124],
      ],
    ),
  ),
  ...both(
    v(
      'rob',
      'Right obturator artery',
      'riaa',
      [2.2, 1.4],
      [
        [-45, 37, -109],
        [-60, 12, -122],
        [-64, -8, -138],
      ],
      { q: 0.6 },
    ),
  ),
  ...both(
    v(
      'rua',
      'Right uterine artery',
      'riaa',
      [2.8, 1.6],
      [
        [-46.5, 34, -115],
        [-52, 20, -128],
        [-38, 6, -136],
        [-20, 2, -130],
        [-15, 0, -112],
        [-14, -2, -92],
      ],
      { q: 1.6, sex: 'f', blush: 16 },
    ),
  ),
  ...both(
    v(
      'rpro',
      'Right prostatic artery',
      'riaa',
      [1.7, 1.3],
      [
        [-46.5, 34, -115],
        [-42, 18, -130],
        [-26, 8, -141],
        [-12, 4, -146],
      ],
      { q: 0.5, sex: 'm', blush: 13 },
    ),
  ),
  ...both(
    v(
      'rpud',
      'Right internal pudendal artery',
      'riaa',
      [2.6, 1.6],
      [
        [-48, 28, -124],
        [-54, 32, -140],
        [-46, 20, -160],
      ],
      { q: 0.7 },
    ),
  ),
  ...both(
    v(
      'reia',
      'Right external iliac artery',
      'rcia',
      [8, 7.6],
      [
        [-34, 20, -52],
        [-52, 8, -85],
        [-70, -25, -125],
        [-78, -42, -150],
      ],
    ),
  ),
  ...both(
    v(
      'rcfa',
      'Right common femoral artery',
      'reia',
      [7.6, 7.2],
      [
        [-78, -42, -150],
        [-80, -44, -175],
        [-81, -42, -195],
      ],
    ),
  ),
  ...both(
    v(
      'rpfa',
      'Right profunda femoris',
      'rcfa',
      [5, 3],
      [
        [-81, -42, -195],
        [-94, -26, -230],
        [-98, -10, -320],
      ],
      { q: 2 },
    ),
  ),
  ...both(
    v(
      'rsfa',
      'Right superficial femoral artery',
      'rcfa',
      [6, 5.5],
      [
        [-81, -42, -195],
        [-84, -38, -260],
        [-78, -20, -380],
        [-70, 8, -470],
      ],
    ),
  ),
  ...both(
    v(
      'rpop',
      'Right popliteal artery',
      'rsfa',
      [5.4, 5],
      [
        [-70, 8, -470],
        [-72, 18, -510],
        [-76, 16, -560],
      ],
    ),
  ),
  ...both(
    v(
      'rdga',
      'Right descending genicular artery',
      'rsfa',
      [1.9, 1.1],
      [
        [-72, 2, -450],
        [-60, -6, -474],
        [-53, -12, -505],
      ],
      { q: 0.35, blush: 9 },
    ),
  ),
  ...both(
    v(
      'rsmg',
      'Right superior medial genicular artery',
      'rpop',
      [1.6, 1.1],
      [
        [-71, 15, -493],
        [-60, 11, -498],
        [-50, -6, -507],
      ],
      { q: 0.3, blush: 9 },
    ),
  ),
  ...both(
    v(
      'rslg',
      'Right superior lateral genicular artery',
      'rpop',
      [1.6, 1.1],
      [
        [-72, 17, -505],
        [-86, 11, -506],
        [-95, -8, -510],
      ],
      { q: 0.3 },
    ),
  ),
  ...both(
    v(
      'rilg',
      'Right inferior lateral genicular artery',
      'rpop',
      [1.4, 1],
      [
        [-75, 17, -543],
        [-89, 10, -546],
        [-95, -8, -542],
      ],
      { q: 0.3 },
    ),
  ),
  ...both(
    v(
      'rata',
      'Right anterior tibial artery',
      'rpop',
      [3, 2.2],
      [
        [-76, 16, -560],
        [-88, 2, -585],
        [-90, -8, -700],
        [-85, -30, -850],
      ],
      { q: 1.2 },
    ),
  ),
  ...both(
    v(
      'rtpt',
      'Right tibioperoneal trunk',
      'rpop',
      [3.4, 3.2],
      [
        [-76, 16, -560],
        [-76, 17, -575],
        [-76, 17, -592],
      ],
    ),
  ),
  ...both(
    v(
      'rpta',
      'Right posterior tibial artery',
      'rtpt',
      [2.8, 2.1],
      [
        [-76, 17, -592],
        [-66, 18, -700],
        [-62, 15, -850],
      ],
      { q: 1.1 },
    ),
  ),
  ...both(
    v(
      'rper',
      'Right peroneal artery',
      'rtpt',
      [2.6, 1.8],
      [
        [-76, 17, -592],
        [-83, 18, -700],
        [-80, 18, -830],
      ],
      { q: 0.8 },
    ),
  ),
];

const TRUNK: VesselDef[] = [
  v(
    'aorta',
    'Aorta',
    null,
    [30, 18],
    [
      [-5, -35, 330],
      [-20, -45, 370],
      [-8, -38, 405],
      [8, -10, 418],
      [20, 22, 400],
      [22, 30, 360],
      [20, 28, 300],
      [16, 22, 230],
      [10, 8, 150],
      [8, 2, 90],
      [6, 0, 40],
      [4, 0, 0],
    ],
    { ds: [30, 30, 28, 26, 25, 24, 23, 22.5, 22, 20.4, 19, 18] },
  ),
  v(
    'inn',
    'Brachiocephalic trunk',
    'aorta',
    [12, 11],
    [
      [-9, -38, 404],
      [-22, -32, 424],
      [-32, -25, 440],
    ],
  ),
  v(
    'rcca',
    'Right common carotid artery',
    'inn',
    [7, 6.5],
    [
      [-32, -25, 440],
      [-31, -25, 480],
      [-34, -20, 505],
    ],
  ),
  v(
    'rsca',
    'Right subclavian artery',
    'inn',
    [8, 6.5],
    [
      [-32, -25, 440],
      [-55, -18, 452],
      [-85, -12, 440],
      [-130, -5, 425],
    ],
    { q: 3 },
  ),
  v(
    'lcca',
    'Left common carotid artery',
    'aorta',
    [7, 6.5],
    [
      [2, -20, 416],
      [12, -22, 440],
      [28, -24, 480],
      [34, -20, 505],
    ],
  ),
  v(
    'lsca',
    'Left subclavian artery',
    'aorta',
    [9, 6.5],
    [
      [15, 10, 411],
      [26, 5, 436],
      [50, -16, 452],
      [85, -12, 440],
      [130, -5, 425],
    ],
    { q: 3 },
  ),
  v(
    'bas',
    'Basilar artery',
    'lver',
    [3.4, 3],
    [
      [1, -2, 590],
      [0, -8, 603],
      [0, -10, 618],
    ],
  ),
  v(
    'rpca',
    'Right posterior cerebral artery',
    'bas',
    [2.1, 1.2],
    [
      [0, -10, 618],
      [-16, -4, 622],
      [-28, 25, 626],
      [-18, 60, 632],
    ],
    { q: 1, blush: 16 },
  ),
  v(
    'lpca',
    'Left posterior cerebral artery',
    'bas',
    [2.1, 1.2],
    [
      [0, -10, 618],
      [16, -4, 622],
      [28, 25, 626],
      [18, 60, 632],
    ],
    { q: 1, blush: 16 },
  ),
  v(
    'rbr',
    'Right bronchial artery',
    'aorta',
    [2.6, 1.6],
    [
      [21, 29, 335],
      [8, 12, 340],
      [-12, 4, 346],
      [-38, 4, 352],
      [-62, 2, 348],
    ],
    { q: 0.8, blush: 20 },
  ),
  v(
    'lbr',
    'Left bronchial artery',
    'aorta',
    [2.2, 1.4],
    [
      [22, 29, 322],
      [34, 14, 328],
      [58, 8, 334],
    ],
    { q: 0.5 },
  ),
  v(
    'cel',
    'Celiac trunk',
    'aorta',
    [6, 6],
    [
      [9, 6, 142],
      [8, -12, 136],
      [6, -24, 137],
    ],
  ),
  v(
    'lga',
    'Left gastric artery',
    'cel',
    [3, 1.6],
    [
      [8, -12, 136],
      [13, -22, 154],
      [24, -32, 168],
      [32, -40, 158],
      [28, -48, 138],
    ],
    { q: 0.8 },
  ),
  v(
    'spl',
    'Splenic artery',
    'cel',
    [5.6, 4.8],
    [
      [6, -24, 137],
      [24, -15, 149],
      [45, -2, 139],
      [65, 8, 152],
      [88, 18, 147],
      [104, 25, 150],
    ],
  ),
  v(
    'spls',
    'Superior splenic branch',
    'spl',
    [2.8, 1.5],
    [
      [104, 25, 150],
      [117, 25, 164],
      [126, 30, 180],
    ],
    { q: 2.2, blush: 24 },
  ),
  v(
    'spli',
    'Inferior splenic branch',
    'spl',
    [2.8, 1.5],
    [
      [104, 25, 150],
      [118, 22, 138],
      [126, 25, 122],
    ],
    { q: 2.2, blush: 24 },
  ),
  v(
    'cha',
    'Common hepatic artery',
    'cel',
    [5.2, 4.8],
    [
      [6, -24, 137],
      [-9, -29, 131],
      [-25, -32, 130],
    ],
  ),
  v(
    'gda',
    'Gastroduodenal artery',
    'cha',
    [4.2, 3],
    [
      [-25, -32, 130],
      [-28, -39, 112],
      [-26, -43, 92],
      [-22, -44, 76],
    ],
  ),
  v(
    'gep',
    'Right gastroepiploic artery',
    'gda',
    [2.2, 1.3],
    [
      [-22, -44, 76],
      [0, -55, 68],
      [26, -56, 78],
    ],
    { q: 0.7 },
  ),
  v(
    'spd',
    'Superior pancreaticoduodenal artery',
    'gda',
    [1.9, 1.2],
    [
      [-27.5, -40, 106],
      [-38, -30, 92],
      [-36, -22, 72],
      [-24, -18, 60],
    ],
    { q: 0.4 },
  ),
  v(
    'pha',
    'Proper hepatic artery',
    'cha',
    [4.6, 4.2],
    [
      [-25, -32, 130],
      [-34, -30, 141],
      [-39, -28, 153],
    ],
  ),
  v(
    'rga',
    'Right gastric artery',
    'pha',
    [1.4, 1],
    [
      [-33, -30, 140],
      [-20, -43, 135],
      [2, -50, 130],
    ],
    { q: 0.25 },
  ),
  v(
    'rha',
    'Right hepatic artery',
    'pha',
    [3.8, 3],
    [
      [-39, -28, 153],
      [-55, -25, 160],
      [-72, -20, 168],
    ],
  ),
  v(
    'cys',
    'Cystic artery',
    'rha',
    [1.5, 1],
    [
      [-56, -25, 160],
      [-58, -40, 146],
      [-62, -52, 130],
    ],
    { q: 0.25 },
  ),
  v(
    'rhaa',
    'Right anterior hepatic artery',
    'rha',
    [2.4, 1.3],
    [
      [-72, -20, 168],
      [-92, -34, 178],
      [-116, -40, 186],
    ],
    { q: 1.6, blush: 26 },
  ),
  v(
    'rhap',
    'Right posterior hepatic artery',
    'rha',
    [2.4, 1.3],
    [
      [-72, -20, 168],
      [-94, 0, 160],
      [-118, 10, 148],
    ],
    { q: 1.6, blush: 26 },
  ),
  v(
    'lha',
    'Left hepatic artery',
    'pha',
    [3, 1.5],
    [
      [-39, -28, 153],
      [-28, -38, 168],
      [-10, -50, 178],
      [12, -58, 182],
    ],
    { q: 1.4, blush: 22 },
  ),
  v(
    'sma',
    'Superior mesenteric artery',
    'aorta',
    [5.9, 2.6],
    [
      [9, 3, 112],
      [7, -16, 102],
      [4, -22, 80],
      [0, -24, 50],
      [-12, -24, 15],
      [-26, -24, -12],
    ],
    { q: 1.5, blush: 16 },
  ),
  v(
    'ipd',
    'Inferior pancreaticoduodenal artery',
    'sma',
    [1.8, 1.2],
    [
      [6, -18, 95],
      [-8, -18, 78],
      [-20, -18, 62],
    ],
    { q: 0.3 },
  ),
  v(
    'mca',
    'Middle colic artery',
    'sma',
    [2.6, 1.4],
    [
      [5, -21, 86],
      [-6, -45, 92],
      [-30, -60, 100],
      [-56, -60, 95],
    ],
    { q: 0.9 },
  ),
  v(
    'jej',
    'Jejunal branch',
    'sma',
    [2.4, 1.3],
    [
      [3, -23, 70],
      [25, -32, 64],
      [52, -38, 58],
    ],
    { q: 1, blush: 18 },
  ),
  v(
    'rcol',
    'Right colic artery',
    'sma',
    [2.1, 1.3],
    [
      [0, -24, 48],
      [-30, -33, 50],
      [-64, -30, 56],
    ],
    { q: 0.7 },
  ),
  v(
    'ile',
    'Ileal branch',
    'sma',
    [2.2, 1.3],
    [
      [-6, -24, 32],
      [14, -34, 8],
      [28, -38, -18],
    ],
    { q: 1, blush: 18 },
  ),
  v(
    'icol',
    'Ileocolic artery',
    'sma',
    [2.7, 1.9],
    [
      [-12, -24, 15],
      [-35, -26, 6],
      [-55, -24, -8],
    ],
  ),
  v(
    'cec',
    'Cecal branch',
    'icol',
    [1.6, 1],
    [
      [-55, -24, -8],
      [-68, -28, -18],
      [-80, -24, -28],
    ],
    { q: 0.3 },
  ),
  v(
    'icol2',
    'Ascending ileocolic branch',
    'icol',
    [1.6, 1],
    [
      [-55, -24, -8],
      [-70, -22, 4],
      [-82, -20, 22],
    ],
    { q: 0.3 },
  ),
  v(
    'ima',
    'Inferior mesenteric artery',
    'aorta',
    [3.2, 2.6],
    [
      [6, -2, 40],
      [10, -14, 26],
      [20, -14, 5],
      [24, -8, -20],
    ],
  ),
  v(
    'lcol',
    'Left colic artery',
    'ima',
    [2.1, 1.3],
    [
      [13, -14, 19],
      [40, -14, 26],
      [72, -8, 52],
    ],
    { q: 0.7 },
  ),
  v(
    'sig',
    'Sigmoid branch',
    'ima',
    [2.1, 1.2],
    [
      [22, -12, -4],
      [44, -18, -14],
      [58, -24, -36],
    ],
    { q: 0.6 },
  ),
  v(
    'srec',
    'Superior rectal artery',
    'ima',
    [2.2, 1.4],
    [
      [24, -8, -20],
      [15, 15, -50],
      [6, 35, -84],
    ],
    { q: 0.6 },
  ),
  v(
    'rra',
    'Right renal artery',
    'aorta',
    [5.6, 5],
    [
      [8, 3, 101],
      [-20, 12, 94],
      [-42, 25, 90],
    ],
  ),
  v(
    'rrau',
    'Right upper renal branch',
    'rra',
    [3, 1.6],
    [
      [-42, 25, 90],
      [-55, 30, 102],
      [-68, 35, 112],
    ],
    { q: 4, blush: 22 },
  ),
  v(
    'rral',
    'Right lower renal branch',
    'rra',
    [3, 1.6],
    [
      [-42, 25, 90],
      [-55, 32, 80],
      [-68, 38, 64],
    ],
    { q: 4, blush: 22 },
  ),
  v(
    'lra',
    'Left renal artery',
    'aorta',
    [5.6, 5],
    [
      [8, 3, 97],
      [34, 14, 95],
      [55, 27, 96],
    ],
  ),
  v(
    'lrau',
    'Left upper renal branch',
    'lra',
    [3, 1.6],
    [
      [55, 27, 96],
      [68, 32, 108],
      [81, 37, 118],
    ],
    { q: 4, blush: 22 },
  ),
  v(
    'lral',
    'Left lower renal branch',
    'lra',
    [3, 1.6],
    [
      [55, 27, 96],
      [68, 34, 86],
      [81, 40, 70],
    ],
    { q: 4, blush: 22 },
  ),
  v(
    'rcia',
    'Right common iliac artery',
    'aorta',
    [12.2, 10],
    [
      [4, 0, 0],
      [-14, 8, -25],
      [-34, 20, -52],
    ],
  ),
  v(
    'lcia',
    'Left common iliac artery',
    'aorta',
    [11.8, 10],
    [
      [4, 0, 0],
      [18, 8, -25],
      [34, 20, -52],
    ],
  ),
];

const VEIN_SIDE: VesselDef[] = [
  ...both(
    v(
      'reiv',
      'Right external iliac vein',
      'rciv',
      [12, 11],
      [
        [-38, 26, -58],
        [-54, 12, -90],
        [-68, -18, -128],
        [-71, -38, -150],
      ],
      { flow: -1 },
    ),
  ),
  ...both(
    v(
      'riiv',
      'Right internal iliac vein',
      'rciv',
      [10, 7],
      [
        [-38, 26, -58],
        [-44, 44, -80],
        [-50, 52, -105],
      ],
      { flow: -1, q: 4 },
    ),
  ),
  ...both(
    v(
      'rcfv',
      'Right common femoral vein',
      'reiv',
      [11, 10],
      [
        [-71, -38, -150],
        [-70, -38, -175],
        [-71, -36, -195],
      ],
      { flow: -1 },
    ),
  ),
  ...both(
    v(
      'rfv',
      'Right femoral vein',
      'rcfv',
      [9, 8],
      [
        [-71, -36, -195],
        [-78, -30, -260],
        [-72, -10, -380],
        [-66, 10, -480],
      ],
      { flow: -1, q: 6 },
    ),
  ),
];

const VEIN_MAP: readonly VesselDef[] = [
  v(
    'heart',
    'Right heart',
    null,
    [32, 26],
    [
      [-35, -20, 285],
      [-15, -45, 280],
      [5, -60, 296],
      [8, -54, 330],
      [5, -40, 355],
    ],
  ),
  v(
    'rpa',
    'Right pulmonary artery',
    'heart',
    [20, 16],
    [
      [5, -40, 355],
      [-20, -25, 356],
      [-50, -15, 346],
    ],
  ),
  v(
    'rpau',
    'Right upper lobe pulmonary artery',
    'rpa',
    [9, 4],
    [
      [-50, -15, 346],
      [-64, -15, 370],
      [-78, -10, 395],
    ],
    { q: 16, blush: 30 },
  ),
  v(
    'rpal',
    'Right interlobar pulmonary artery',
    'rpa',
    [13, 6],
    [
      [-50, -15, 346],
      [-64, -5, 318],
      [-80, 10, 280],
    ],
    { q: 24, blush: 34 },
  ),
  v(
    'lpa',
    'Left pulmonary artery',
    'heart',
    [20, 16],
    [
      [5, -40, 355],
      [28, -15, 362],
      [46, 0, 350],
    ],
  ),
  v(
    'lpau',
    'Left upper lobe pulmonary artery',
    'lpa',
    [9, 4],
    [
      [46, 0, 350],
      [59, -8, 374],
      [70, -8, 397],
    ],
    { q: 16, blush: 30 },
  ),
  v(
    'lpal',
    'Left lower lobe pulmonary artery',
    'lpa',
    [13, 6],
    [
      [46, 0, 350],
      [62, 10, 312],
      [82, 20, 272],
    ],
    { q: 22, blush: 34 },
  ),
  v(
    'ivc',
    'Inferior vena cava',
    'heart',
    [24, 21],
    [
      [-35, -20, 285],
      [-28, -5, 250],
      [-22, 2, 200],
      [-18, 5, 150],
      [-16, 5, 90],
      [-14, 6, 40],
      [-12, 8, -10],
    ],
    { flow: -1 },
  ),
  v(
    'rhv',
    'Right hepatic vein',
    'ivc',
    [9, 5],
    [
      [-27, -3, 238],
      [-52, 5, 233],
      [-88, 5, 214],
    ],
    { flow: -1, q: 9 },
  ),
  v(
    'mhv',
    'Middle hepatic vein',
    'ivc',
    [8, 5],
    [
      [-27, -4, 243],
      [-40, -25, 234],
      [-56, -38, 204],
    ],
    { flow: -1, q: 7 },
  ),
  v(
    'rrv',
    'Right renal vein',
    'ivc',
    [10, 9],
    [
      [-16, 5, 100],
      [-30, 12, 97],
      [-46, 24, 91],
    ],
    { flow: -1, q: 9 },
  ),
  v(
    'lrv',
    'Left renal vein',
    'ivc',
    [10, 8.5],
    [
      [-16, 5, 108],
      [6, -12, 108],
      [30, 6, 103],
      [54, 26, 96],
    ],
    { flow: -1, q: 9 },
  ),
  v(
    'lgv',
    'Left gonadal vein',
    'lrv',
    [5, 4],
    [
      [30, 6, 103],
      [36, 12, 82],
      [44, 6, 20],
      [50, 0, -60],
      [60, -22, -120],
      [44, -60, -190],
    ],
    { flow: -1, q: 0.6 },
  ),
  v(
    'lav',
    'Left adrenal vein',
    'lrv',
    [3.2, 2.4],
    [
      [24, 2, 105],
      [27, 6, 118],
      [30, 10, 132],
    ],
    { flow: -1, q: 0.3 },
  ),
  v(
    'rav',
    'Right adrenal vein',
    'ivc',
    [3, 2.2],
    [
      [-20, 4, 128],
      [-26, 12, 132],
      [-34, 18, 136],
    ],
    { flow: -1, q: 0.3 },
  ),
  v(
    'rciv',
    'Right common iliac vein',
    'ivc',
    [15, 13],
    [
      [-12, 8, -10],
      [-26, 18, -35],
      [-38, 26, -58],
    ],
    { flow: -1 },
  ),
  v(
    'lciv',
    'Left common iliac vein',
    'ivc',
    [15, 13],
    [
      [-12, 8, -10],
      [8, 15, -28],
      [38, 26, -58],
    ],
    { flow: -1 },
  ),
  v(
    'svc',
    'Superior vena cava',
    'heart',
    [20, 18],
    [
      [-35, -20, 285],
      [-31, -20, 325],
      [-28, -18, 385],
    ],
    { flow: -1 },
  ),
  v(
    'rijv',
    'Right internal jugular vein',
    'svc',
    [14, 11],
    [
      [-28, -18, 385],
      [-34, -20, 420],
      [-40, -22, 470],
      [-42, -15, 520],
    ],
    { flow: -1, q: 7 },
  ),
  v(
    'lbcv',
    'Left brachiocephalic vein',
    'svc',
    [13, 11],
    [
      [-28, -18, 385],
      [0, -30, 404],
      [36, -22, 424],
    ],
    { flow: -1, q: 7 },
  ),
  ...VEIN_SIDE,
];

/**
 * The coordinates above were drafted on a schematic body. This moves them onto the CT-based body the monitor shows
 * (scripts/build-body.py): each row pairs a drafted height with the height of the same landmark in the scan.
 */
const HEIGHTS: readonly (readonly [number, number])[] = [
  [-860, -890], // calf
  [-510, -606], // knee joint
  [-195, -196], // femoral bifurcation
  [-165, -165], // femoral head
  [-52, -72], // iliac bifurcation
  [0, -32], // aortic bifurcation
  [102, 76], // renal arteries
  [141, 112], // celiac trunk
  [186, 150], // liver hilum
  [240, 182], // hepatic veins
  [285, 206], // right atrium
  [355, 284], // pulmonary trunk
  [411, 345], // top of the arch
  [440, 364],
  [505, 412], // carotid bifurcation, C4
  [592, 470], // skull base
  [612, 486], // carotid terminus
  [668, 552], // top of the anterior cerebral arteries
];
const along = (table: readonly (readonly [number, number])[], x: number): number => {
  let i = 0;
  while (i + 2 < table.length && x > (table[i + 1]?.[0] ?? 0)) i += 1;
  const [a, b] = [table[i] ?? [0, 0], table[i + 1] ?? [1, 0]];
  return a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
};
/** Front-to-back shift by drafted height: behind the knee, and inside the skull. */
const DEPTHS: readonly (readonly [number, number])[] = [
  [-860, 36],
  [-520, 40],
  [-300, 6],
  [-195, 0],
  [505, 0],
  [560, -18],
  [700, -20],
];
export const settle = (def: VesselDef): VesselDef => ({
  ...def,
  pts: def.pts.map(([x, y, z]) => [x, y + along(DEPTHS, z), along(HEIGHTS, z)] as const),
});

export const ARTERIES: readonly VesselDef[] = [...TRUNK, ...HEAD, ...LEGS].map(settle);
export const VEINS: readonly VesselDef[] = VEIN_MAP.map(settle);
