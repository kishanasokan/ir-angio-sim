# The CT-based body

The case suite's X-ray is computed live from a CT volume, `src/suite/view/body/body-0..5.webp` (about 1.4 MB). `src/suite/view/gpu.ts` adds up attenuation along each ray for the current C-arm pose.

## Source and license

- **TotalSegmentator dataset v2.0.1**, Wasserthal J. et al., University Hospital Basel, [doi:10.5281/zenodo.10047292](https://doi.org/10.5281/zenodo.10047292), license [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The scans are de-identified research data.
- Subjects **s0287** (upper chest to the lower legs) and **s1380** (shoulders and head).
- **Changes made:** the two scans are aligned and joined at the shoulders; contrast in the vessels, the scanner table and the raised arms are removed; the pelvis is made neutral; bone is sharpened and soft tissue is denoised; the result is resampled to 1.75 mm.

Keep the credit on the start screen and in the README: the license asks for it. The MIT license of this repository does not cover these files.

## Format

263 x 163 x 853 voxels (x toward the patient's left, y toward the back, z toward the head), first voxel at (-230, -135, -896) mm. Each file holds 154 slices, 14 across and 11 down. A pixel is attenuation relative to water, 0 to 3.2, scaled to 0 to 255.

## Rebuild

`scripts/build-body.py` has the whole method. The vessels in `src/suite/content/anatomy.ts` are moved onto this body by `settle()`, so a different scan needs new tables there.
