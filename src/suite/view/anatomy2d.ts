import type { P3 } from '../content/anatomy';

/** Bones, lungs and soft tissue for the X-ray background: simple 3D strokes and blobs (illustrative, ESTIMATED). */

export interface Stroke {
  pts: P3[];
  w: number;
  a: number;
  fill?: boolean;
  light?: boolean;
}
export interface Blob {
  p: P3;
  r: number;
  ry?: number;
  a: number;
  light?: boolean;
}

const strokes: Stroke[] = [];
const blobs: Blob[] = [];
const pair = (pts: P3[], w: number, a: number, fill = false): void => {
  strokes.push({ pts, w, a, fill });
  strokes.push({ pts: pts.map(([x, y, z]) => [-x, y, z] as const), w, a, fill });
};

// Spine, sacrum to C2.
const SPINE_Y = 48;
let z = -36;
for (let i = 0; i < 23; i += 1) {
  const lumbar = i < 5;
  const thoracic = i >= 5 && i < 17;
  const half = lumbar ? 24 - i * 0.6 : thoracic ? 20 - (i - 5) * 0.45 : 11;
  const tall = lumbar ? 28 : thoracic ? 22 - (i - 5) * 0.35 : 12.5;
  const y = i > 16 ? 26 : SPINE_Y - (thoracic ? 0 : 0);
  const box: P3[] = [
    [-half, y, z + tall / 2],
    [-half * 0.88, y, z],
    [-half, y, z - tall / 2],
    [half, y, z - tall / 2],
    [half * 0.88, y, z],
    [half, y, z + tall / 2],
    [-half, y, z + tall / 2],
  ];
  strokes.push({ pts: box, w: 1.6, a: 0.3, fill: true });
  for (const s of [-1, 1]) {
    blobs.push({ p: [s * half * 0.62, y + 20, z + tall * 0.12], r: half * 0.17, ry: tall * 0.2, a: 0.34 });
    if (i < 17)
      strokes.push({
        pts: [
          [s * half * 0.8, y + 18, z + 2],
          [s * (half + 17), y + 26, z + 4],
        ],
        w: 6,
        a: 0.11,
      });
  }
  strokes.push({
    pts: [
      [0, y + 32, z + 2],
      [0, y + 42, z - tall * 0.4],
    ],
    w: 5.5,
    a: 0.2,
  });
  // Ribs.
  if (thoracic) {
    const k = i - 5;
    const reach = k < 1 ? 70 : k < 3 ? 105 + k * 8 : k < 9 ? 138 - (k - 3) * 3 : 100 - (k - 9) * 22;
    if (reach > 30) {
      const r: P3[] = [];
      const sweep = k < 2 ? 0.55 : 0.92;
      for (let j = 0; j <= 16; j += 1) {
        const t = (j / 16) * Math.PI * sweep;
        r.push([14 + reach * Math.sin(t), 62 - (1 - Math.cos(t)) * 88, z + 6 - (1 - Math.cos(t)) * 34]);
      }
      pair(r, 9, 0.1);
      pair(
        r.map(([x, yy, zz]) => [x, yy, zz + 4.5] as const),
        1.2,
        0.13,
      );
      pair(
        r.map(([x, yy, zz]) => [x, yy, zz - 4.5] as const),
        1.4,
        0.17,
      );
    }
  }
  z += lumbar ? 34.5 : thoracic ? 27 - (i - 5) * 0.55 : 16;
}
// Sacrum and pelvis.
strokes.push({
  pts: [
    [-44, 58, -52],
    [-36, 72, -86],
    [-14, 82, -128],
    [14, 82, -128],
    [36, 72, -86],
    [44, 58, -52],
    [-44, 58, -52],
  ],
  w: 1.5,
  a: 0.22,
  fill: true,
});
for (const s of [-1, 1])
  for (let i = 0; i < 4; i += 1)
    blobs.push({ p: [s * (19 - i * 2.2), 70, -66 - i * 15], r: 4, a: 0.25, light: true });
pair(
  [
    [44, 60, -48],
    [70, 50, -22],
    [104, 26, -16],
    [132, -6, -34],
    [138, -30, -62],
    [124, -34, -88],
    [100, -10, -110],
    [84, 20, -118],
    [60, 50, -104],
    [46, 62, -70],
    [44, 60, -48],
  ],
  1.8,
  0.2,
  true,
);
pair(
  [
    [104, 26, -16],
    [132, -6, -34],
    [138, -30, -62],
  ],
  5,
  0.25,
);
pair(
  [
    [84, 18, -116],
    [58, 6, -128],
    [28, -18, -142],
    [6, -36, -150],
  ],
  11,
  0.2,
);
pair(
  [
    [8, -36, -152],
    [14, -30, -176],
    [34, -4, -190],
    [56, 20, -186],
    [72, 24, -160],
    [80, 20, -130],
  ],
  11,
  0.18,
);
pair(
  [
    [60, 48, -106],
    [48, 20, -124],
    [20, -20, -142],
  ],
  1.6,
  0.25,
);
// Hips, thighs, knees, lower legs.
for (const s of [-1, 1]) {
  blobs.push({ p: [s * 88, 2, -140], r: 24, a: 0.3 });
  strokes.push({
    pts: [
      [s * 88, 2, -140],
      [s * 112, 8, -164],
    ],
    w: 27,
    a: 0.26,
  });
  strokes.push({
    pts: [
      [s * 122, 12, -150],
      [s * 118, 10, -196],
      [s * 104, 4, -300],
      [s * 88, 2, -440],
      [s * 82, 4, -500],
    ],
    w: 29,
    a: 0.24,
  });
  strokes.push({
    pts: [
      [s * 119, 10, -200],
      [s * 105, 4, -300],
      [s * 90, 2, -430],
    ],
    w: 12,
    a: 0.12,
    light: true,
  });
  blobs.push({ p: [s * 66, 4, -512], r: 20, a: 0.26 });
  blobs.push({ p: [s * 96, 4, -512], r: 20, a: 0.26 });
  blobs.push({ p: [s * 81, -26, -494], r: 19, a: 0.13 });
  strokes.push({
    pts: [
      [s * 60, 6, -541],
      [s * 102, 6, -541],
    ],
    w: 16,
    a: 0.26,
  });
  strokes.push({
    pts: [
      [s * 80, 4, -545],
      [s * 80, 2, -590],
      [s * 78, 0, -700],
      [s * 74, -2, -850],
    ],
    w: 24,
    a: 0.24,
  });
  strokes.push({
    pts: [
      [s * 80, 2, -590],
      [s * 78, 0, -700],
      [s * 74, -2, -830],
    ],
    w: 9,
    a: 0.12,
    light: true,
  });
  strokes.push({
    pts: [
      [s * 108, 18, -556],
      [s * 106, 18, -700],
      [s * 98, 14, -850],
    ],
    w: 10,
    a: 0.22,
  });
  // Shoulders and arms.
  strokes.push({
    pts: [
      [s * 14, -34, 398],
      [s * 60, -22, 418],
      [s * 118, 0, 436],
    ],
    w: 12,
    a: 0.2,
  });
  blobs.push({ p: [s * 156, 10, 412], r: 25, a: 0.26 });
  strokes.push({
    pts: [
      [s * 162, 10, 405],
      [s * 168, 10, 330],
      [s * 176, 8, 160],
    ],
    w: 24,
    a: 0.23,
  });
  strokes.push({
    pts: [
      [s * 164, 10, 380],
      [s * 176, 8, 180],
    ],
    w: 9,
    a: 0.11,
    light: true,
  });
  strokes.push({
    pts: [
      [s * 62, 78, 422],
      [s * 128, 60, 428],
      [s * 110, 80, 320],
      [s * 62, 78, 422],
    ],
    w: 2,
    a: 0.07,
    fill: true,
  });
  // Lungs.
  for (let i = 0; i < 6; i += 1)
    blobs.push({ p: [s * (62 + i * 3), 0, 372 - i * 26], r: 40 + i * 6, a: 0.13, light: true });
  // Orbits, petrous bone, jaw.
  blobs.push({ p: [s * 32, -72, 590], r: 19, a: 0.2, light: true });
  strokes.push({
    pts: [
      [s * 14, 6, 586],
      [s * 66, 30, 594],
    ],
    w: 15,
    a: 0.24,
  });
  strokes.push({
    pts: [
      [s * 56, -14, 566],
      [s * 50, -40, 524],
      [s * 14, -82, 506],
    ],
    w: 13,
    a: 0.2,
  });
  // Flank and psoas edges.
  strokes.push({
    pts: [
      [s * 24, 40, 110],
      [s * 40, 36, 20],
      [s * 78, 10, -80],
    ],
    w: 34,
    a: 0.04,
  });
}
// Skull vault.
const vault: P3[] = [];
for (let i = 0; i <= 40; i += 1) {
  const t = (i / 40) * Math.PI * 2;
  vault.push([74 * Math.cos(t), 8, 628 + 78 * Math.sin(t)]);
}
strokes.push({ pts: vault, w: 6, a: 0.3, fill: true });
strokes.push({ pts: vault.map(([x, , zz]) => [0, 8 + x * 1.22, zz] as const), w: 6, a: 0.16 });
blobs.push({ p: [0, -80, 604], r: 12, a: 0.14, light: true });
blobs.push({ p: [0, -80, 560], r: 15, a: 0.14, light: true });
strokes.push({
  pts: [
    [-22, -84, 540],
    [0, -92, 538],
    [22, -84, 540],
  ],
  w: 15,
  a: 0.22,
});
// Heart, liver, spleen, diaphragm, bowel gas, bladder, trachea.
blobs.push({ p: [16, -45, 300], r: 56, ry: 50, a: 0.17 });
blobs.push({ p: [-80, 0, 180], r: 74, ry: 58, a: 0.12 });
blobs.push({ p: [100, 28, 158], r: 30, ry: 42, a: 0.09 });
blobs.push({ p: [34, -52, 160], r: 26, ry: 18, a: 0.2, light: true });
for (const [x, zz, r] of [
  [-78, 10, 17],
  [-84, 40, 14],
  [-72, -20, 15],
  [-40, 92, 15],
  [0, 84, 13],
  [40, 94, 15],
  [78, 60, 14],
  [84, 20, 12],
  [80, -14, 12],
  [20, 20, 12],
  [-14, -6, 11],
  [34, -20, 13],
  [6, 46, 10],
  [10, -96, 13],
] as const) {
  blobs.push({ p: [x, -45, zz], r, ry: r * 0.72, a: 0.15, light: true });
}
blobs.push({ p: [0, -18, -128], r: 28, ry: 20, a: 0.09 });
strokes.push({
  pts: [
    [0, 0, 500],
    [0, 2, 380],
  ],
  w: 13,
  a: 0.13,
  light: true,
});
strokes.push({
  pts: [
    [0, 2, 380],
    [-24, 8, 350],
  ],
  w: 10,
  a: 0.11,
  light: true,
});
strokes.push({
  pts: [
    [0, 2, 380],
    [30, 8, 346],
  ],
  w: 9,
  a: 0.11,
  light: true,
});

export const STROKES: readonly Stroke[] = strokes;
export const BLOBS: readonly Blob[] = blobs;
