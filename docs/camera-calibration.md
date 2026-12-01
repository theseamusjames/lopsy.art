# Camera colour from a ColorChecker

How a camera body gets a measured colour matrix: photograph a ColorChecker
Classic (or take a studio scene that has one in it), run `lopsy-calibrate`
on the RAW file, check what it reports, and add the line it prints to
`engine/core/src/camera_colour.rs`.

Written 2026-12-01. The tool and its tests exist; no body has been
calibrated with it yet, because the studio scenes it was built for
(DPReview's) could not be downloaded from the sandbox it was written in.
Nothing in `camera_colour.rs` has changed.

- The tool: `engine/core/src/bin/lopsy-calibrate.rs` (`--help` lists its
  options).
- The method: `engine/core/src/chart_calibration/` (`mod.rs` is the map).
- Its tests: `engine/core/tests/chart_calibration.rs` (synthetic charts,
  and a synthetic X-Trans RAF through the RAW interface) and
  `chart_calibration_spectral.rs` (measured camera spectra).

## What it does

1. **Reads the camera's own RGB.** The RAW file is prepared through the
   format-neutral RAW interface (`lopsy_core::raw::prepare`), exactly as
   Photonamous prepares it, and only the rectangle that holds the chart is
   rendered, band by band at full size (`raw::plan_window_bands`,
   `raw::render_linear_band`). Those renders are linear camera RGB at the
   file's as-shot white balance, black subtracted, before any matrix.
   Dividing by the file's clip levels (`RawDescription::clip_levels`, the
   as-shot gains) gives the camera's own RGB over its white level: what a
   DNG ColorMatrix is written for. Every format the RAW interface opens
   works: RAF, DNG, ARW, CR2, NEF.
2. **Finds the patches.** You give the centres of the four corner patches
   (or `--find` looks for the chart, below), in this order: dark skin,
   bluish green, black, white (the chart's top left, top right, bottom
   right and bottom left as it is printed, whichever way it lies in the
   picture). A projective map from them
   places every patch, so a chart seen at an angle is sampled where its
   patches are. Each patch is sampled over a square half its pitch across,
   about its centre (`--sample`); a patch fills about 85 % of its pitch,
   so corners up to about a sixth of a pitch out still sample inside the
   patches.
3. **Measures each patch robustly.** Samples at or above 90 % of a
   channel's clip level, where the decoders' highlight reconstruction
   starts to blend a channel (`raf::highlights::RAMP_START`), are left out
   and counted; a patch more than 1 % clipped, or with fewer than 20
   samples, is left out of the fit. Each
   channel's highest and lowest 10 % are dropped before the mean
   (`--trim`): dust, specks of glare, hot pixels. The report gives each
   patch's spread and how much its four quadrants differ (a square that
   strays onto an edge, or light that falls off across it).
4. **White-balances from the greys.** The light's colour in camera RGB
   (the camera neutral, green 1) is the per-channel slope of the four
   middle greys (neutral 8, 6.5, 5 and 3.5) against their reference
   luminance. The white patch is left out (it is visibly warmer than
   neutral on the 2014 chart, b* 2.93, and the first to clip), and so is
   black (flare lifts it). The greys are not quite neutral either (a*, b*
   within 0.8), so once a matrix is fitted the neutral is measured again
   against each grey's own reference colour through it; two rounds settle
   it.
5. **Fits a matrix that keeps neutrals neutral.** The matrix `F` takes
   white-balanced camera RGB to CIE XYZ relative to D50, and is held to
   `F · (1, 1, 1) = D50` by construction, so whatever the camera calls
   neutral under the chart's light comes out exactly neutral. A weighted
   linear least-squares solve in XYZ starts it (each patch weighted by
   `Y^(−4/3)`, about how a lightness difference grows as Y falls); then
   Levenberg–Marquardt minimises CIEDE2000 (`--metric de76` for ΔE*ab,
   `--kl` for the lightness weight) over the patches, with the exposure
   free. `F` is what the DNG specification calls a ForwardMatrix.
6. **Fits how the light falls across the chart** (by default;
   `--even-light` turns it off): a gain `1 + a·u + b·v + c·r²` on each
   patch, `u` and `v` its column and row across the chart, `r²` its
   squared distance from the frame's centre. Uneven light and lens
   fall-off darken some patches against others, which no matrix can
   explain and which otherwise pulls the matrix. The report says what
   light it found and what the other choice would have given.
7. **Reports.** Every patch's reference L*a*b*, the fitted prediction, and
   its CIEDE2000 under the linear start, the fit, and the body's current
   matrix (the decoder's own opening matrix, `develop_defaults.camToRgb`,
   at the same white balance and its own best exposure: what Photonamous
   would show today), with the summaries, the grey row's luminance against
   the fit, and warnings when greys disagree on the light, the grey row
   does not darken in order (corners in the wrong order), the fit is poor
   (mean ΔE00 above 3) or the matrix is implausible.
8. **Writes the matrix**, three ways:
   - the line for `camera_colour.rs`: white-balanced camera RGB → linear
     sRGB (D65), `xyz_d50_to_linear_srgb · F`, rows summing to one, four
     places, keyed by the file's `Model` (for an ARW without the "SONY "
     that the decoder's description adds; `--model` overrides);
   - the ForwardMatrix `F`;
   - a DNG/DCP single-illuminant pair: `CalibrationIlluminant1`,
     `ColorMatrix1 = diag(neutral) · F⁻¹ · Bradford(light → D50)` (the
     light's XYZ at Y = 1 maps to the camera neutral, green 1) and
     `ForwardMatrix1 = F`. A test runs the pair back through the engine's
     own DNG colour method (`dng::camera_color::DngCalibration`) and gets
     `F` again. `--dcp` writes the pair as a DNG camera profile file
     (`chart_calibration::dcp`: the matrices alone, one illuminant), to
     load in other RAW software and compare; its camera name is a best
     guess at Adobe's spelling (`--dcp-camera` sets it).

`--json` writes all of it for scripts, `--preview` writes the picture with
the sampling squares drawn on it, and `--zoom` makes that preview a part of
the frame at full size.

`--snap` makes rough corners exact (`chart_calibration::snap`). A square
smaller than a patch is equally even anywhere inside it, so evenness alone
cannot find a patch's middle; but the larger the square, the less room it
has, and the largest even square fits only in the middle. The snap grows a
square about every patch centre and, at each size, moves the corners
(each coordinate, and the whole chart shifted, scaled and turned) to keep
the 24 squares as even as they can be, stopping at the first size whose
squares no longer fit. Corners up to about a quarter of a pitch out come
back to within 0.03 of a pitch on the synthetic charts; the report says how
far they moved, and warns past a quarter of a pitch.

### The reference values

X-Rite's own published L*a*b* (D50, 2° observer) for the ColorChecker
Classic, from "New color specifications for ColorChecker SG and Classic
Charts" (X-Rite, 2016), which gives both editions: the chart was
reformulated in November 2014. `--chart classic-2014` (the default) is the
edition made after November 2014; `--chart classic-2005` the one before.
X-Rite's site could not be reached from the sandbox, so the values were
checked number for number against the copy of the same X-Rite tables the
colour-science project carries
(`colour.characterisation.datasets.colour_checkers`, BSD-3-Clause, which
cites X-Rite 2016). The two editions differ by 0.85 ΔE00 on average, by
1.95 at most (the white patch); use the edition of the chart in the
picture. The ColorChecker Passport's 24-patch target has the same layout;
whether X-Rite specifies it to exactly these values was not checked.

### Assumptions and limits

- **One light.** The matrix is fitted under the chart's light, and
  `camera_colour` keeps one matrix per body whatever the white balance
  (the RAF model). A body calibrated under daylight is best at daylight
  and drifts under tungsten; the DNG method (two illuminants interpolated)
  would need a second chart shot under illuminant A.
- **The light's colour is assumed, for the ColorMatrix only.** A chart
  with D50 reference values cannot say what colour the light was: the fit
  maps the camera's neutral to D50 whatever it is. Only the ColorMatrix
  (which maps the light's own XYZ to the camera) depends on it.
  `--illuminant` says what it was: `d50`, `d55` (the default: daylight
  balanced studio light), `d65`, `d75`, or a daylight temperature such as
  `5600k` (then `CalibrationIlluminant1` is 255, "other", and the report
  gives the chromaticity). The ForwardMatrix and the `camera_colour` line
  do not change with it.
- **A 3×3 matrix.** A camera is not colorimetric, so no matrix is exact:
  with three Sony bodies' measured spectral sensitivities and 190
  reflectances, the best matrix over all 190 still leaves a mean ΔE00 of
  0.93 to 1.15 (max 3.9 to 5.3). Hue-dependent corrections (a DCP's
  HueSatMap or LookTable) are beyond this tool.
- **24 patches are enough for a matrix.** On the same three bodies, a
  24-patch chart (18 of the 190 surfaces spread across colour and six
  flat greys) gives a matrix whose mean ΔE00 on all 190 surfaces is 0.94,
  0.98 and 1.17, within 0.02 of the fit to all 190
  (`chart_calibration_spectral.rs`).
- **Flare and glare.** Veiling glare lifts the dark patches toward the
  light's colour; it is why black is left out of the white balance, and
  the grey row's luminance against the fit shows it (black typically
  reading a few per cent bright). A glossy reflection on a patch shows as
  spread and quadrant unevenness. Matte charts, light from the side and a
  lens hood avoid both.
- **An old or faded chart** is not the reference any more; nothing here
  can tell. Prefer a chart within its stated life.
- **The decode is the develop chain's.** A RAF's linear renders pass
  through its chroma noise filter (through the body's matrix and back)
  and its demosaic; on an exact synthetic chart that leaves the matrix within
  0.001 of the truth. Highlight reconstruction does not touch a sample
  below 90 % of its clip level, which is all the tool uses: expose the
  chart so its white patch stays under that.

### What the synthetic tests measured

The truth is the Sony ILCE-6000's matrix in `camera_colour`, under a light
the camera sees as (0.47, 1, 0.66), with the as-shot gains a RAW decode
applies; "matrix off" is the largest difference of any of the nine
`camera_colour` entries from the truth. The X-T5's matrix is the "current"
one the fits are compared with.

| Case | Matrix off | Mean ΔE00 fitted | X-T5's matrix |
|---|---|---|---|
| Exact chart, seen at an angle | 0.0000 | 0.00 | 1.95 |
| Noise, white balance, 30 % lens fall-off, light taken as even | 0.033 | 0.54 | 2.02 |
| the same, kL = 2 | 0.017 | 0.55 | |
| the same, light fitted | 0.0006 | 0.03 | |
| Light falling 20 % across the frame, light taken as even | 0.015 | 0.68 | |
| the same, light fitted | 0.0014 | 0.03 | |
| White patch clipped and left out (light taken as even) | 0.027 | 0.50 | |
| Exact chart in a synthetic X-Trans RAF, through the RAW interface | 0.0009 | 0.02 | 1.95 |
| Noise and fall-off in that RAF, light taken as even | 0.029 | 0.54 | 2.02 |
| the same, light fitted | 0.0045 | 0.07 | 1.96 |

The noise is a base-ISO sensor's: shot noise of about 50,000 electrons at
the white level and a read noise of 8 levels in 16,383 (variance
`2e-5 · v + 0.0005²` of the white level). Each patch is measured from about
1,300 (the RAF) to 2,800 pixels. Every case passes its test's tolerance
with seven other noise draws. With ten times that noise variance (about
ISO 1600), the RAF case without the light fitted came out 0.024 to 0.049
off over five noise draws, against 0.029 to 0.036 at base ISO: calibrate
from base-ISO shots.

## Which bodies to calibrate first

Bodies that open today with their white balance alone, whose colour the
decoders call approximate ("Colour is approximate: … only its white
balance is applied and colours look washed out"), gain the most: a matrix
takes them from washed out to right. Recent and popular bodies first.

**Nikon NEF** (`camera_colour::nikon`; only the D850 and Z 9 have
matrices). The RAW interface opens uncompressed and lossless or lossy
compressed NEFs, not High Efficiency ones, so use a studio shot in a
lossless or lossy compressed NEF:

1. Z 6II and Z 7II
2. Z 6III
3. Z 8 (shares the Z 9's sensor; check whether the Z 9's matrix already
   fits it before calibrating anew)
4. Zf and Z 5 (the Zf is reported to share the Z 6II's sensor: if a
   calibration of each agrees, one matrix serves both)
5. Z 50, Z fc, Z 30, Z50II (DX)
6. Z 6 and Z 7
7. D780, D750, D7500, D500, D810, D5600, D3500

**Canon CR2** (`camera_colour::canon`; only the 5D Mark III and IV have
matrices). CR3, which every Canon since 2018 writes, is not decoded yet,
so the R bodies, the 90D and the M50 cannot be opened at all; calibrate
CR2 bodies:

1. EOS 6D Mark II
2. EOS 80D, 77D, Rebel T7i / 800D, Rebel SL2 / 200D
3. EOS 7D Mark II, EOS 6D, EOS 5DS and 5DS R
4. EOS M5, M6, M100 (mirrorless, still CR2)
5. Rebel T7 / 2000D, T6 / 1300D, 1D X Mark II

Canon sells one body under up to three names (Rebel T7i, 800D, Kiss X9i),
and `camera_colour` matches IFD0's `Model` exactly: add the line once per
name, each with the same matrix. Nikon's second and third generations are
written "NIKON Z 6_2" and the like: use the `Model` the tool prints, never
the marketing name.

**Then**, bodies whose colour is approximate in another way: Sony bodies
without measured spectral data, which open with the partial matrix of
their SR2 block (the a7C, a6100, a6600, a7R V, a1, a9 II, ZV-E10, RX100
VII among them), and Fujifilm's X-H2S and X-Trans III bodies (X-T2, X-T20,
X-Pro2, X100F, X-E3, X-H1), which take a table in `raf`.

**Before any of them**, run the tool on studio shots of bodies that
already have a matrix (X-T5, D850, 5D Mark IV, ILCE-6700): its fit should
do at least as well as the current matrix, and its matrix should be close
to it. That checks the tool on real files, and the studio's light, before
anything it says is trusted.

## Using it on DPReview studio scenes

DPReview's studio comparison scene is shot under daylight-balanced studio
light and has a ColorChecker in it. dpreview.com was blocked by the
sandbox's network policy when this was written, so the steps below could
not be tried; check them against the site as it is.

### Getting the files

1. Allow the hosts. In the cloud environment's network settings, allow
   `www.dpreview.com` and the host its downloads come from. DPReview has
   served full-size files from its own image hosts (names like
   `2.img-dpreview.com`); the first blocked download's proxy message
   names the exact host to add.
2. Open the studio scene comparison tool
   (`https://www.dpreview.com/reviews/image-comparison`).
3. Pick the camera in one of its panes, the **Daylight** scene (not Low
   Light), **RAW** (not JPEG), and the camera's base ISO (100, or 64 for
   the D850 and Z 7 family, 125 or 160 for some Fujifilm bodies): the
   lowest noise, and nothing clipped on the chart.
4. Open the full-size image and use its RAW download link. Keep the file
   name with the camera's name in it. Never commit these files; they are
   DPReview's.
5. Check its licence notice on the site: the files are for evaluation;
   the matrix measured from one is a measurement, but say where it came
   from in the commit.

### Running the tool

```bash
cd engine
cargo build -p lopsy-core --release --bin lopsy-calibrate
T=./target/release/lopsy-calibrate

# 0. Let the tool look for the chart. If it finds one, this is the whole job;
#    check /tmp/check.png and the notes as below.
$T ~/dpreview/canon-6d-ii.CR2 --find --chart classic-2014 --illuminant d55 \
    --preview /tmp/check.png --json /tmp/canon-6d-ii.json

# Otherwise, by hand:
# 1. The whole scene, to find the chart.
$T ~/dpreview/canon-6d-ii.CR2 --preview /tmp/scene.png
#    "its pixel (i, j) is the frame's (3.00·i, 3.00·j); as fractions, (i / 2000, j / 1333)"

# 2. The chart at full size: a window round it, as fractions of the frame.
$T ~/dpreview/canon-6d-ii.CR2 --zoom 0.05,0.55,0.30,0.80 --preview /tmp/chart.png
#    "its pixel (i, j) is the frame's (312 + i, 2934 + j)"
#    Read the centres of dark skin, bluish green, black and white in chart.png
#    and add the offset. Roughly is enough with --snap.

# 3. Calibrate. Say the chart's edition and the light.
$T ~/dpreview/canon-6d-ii.CR2 \
    --corners "1012,3121 1650,3118 1655,3540 1015,3546" \
    --chart classic-2014 --illuminant d55 --snap \
    --zoom 0.05,0.55,0.30,0.80 --preview /tmp/check.png --json /tmp/canon-6d-ii.json
```

Then check, in this order:

1. `/tmp/check.png`: every square is inside its patch (green: used, red:
   left out, the yellow one on dark skin).
2. No `WARNING` notes. An "uneven" note on a patch means its square
   touches an edge or a reflection: move the corners, or `--exclude` it.
3. The fitted mean ΔE00 is well under the current one, and around 1 to 2
   (a real camera under real light; the synthetic charts reach 0.1).
4. The grey row against the fit: within a few per cent, except black.
5. The note on the other choice about the light: if the two matrices
   differ by more than about 0.02, look at the fitted light. A chart lit
   evenly should show only a few per cent.
6. Both chart editions (`--chart classic-2005` and `classic-2014`). The
   age of the chart in DPReview's scene is not known here, and the scene
   has been in use for years, so it may well be the older edition. The
   editions differ by 0.85 ΔE00 on average; if one fits clearly better
   across several bodies, use it for all of them, and say which in the
   commit.

### Adding the result

1. Paste the printed line into the body's table in
   `engine/core/src/camera_colour.rs` (`CANON`, `NIKON` or `SONY`), once
   per `Model` name the body is sold under. Fujifilm bodies go by sensor,
   in a constant.
2. Add the body to `a_body_takes_its_own_sensors_matrix`.
3. The decoder now opens that body with the matrix: its "approximate"
   note goes (`Cr2Colour::CameraTable`, `NefColour`), and the baked
   decode of any sample of that body in `cr2_baked_hash.rs` or
   `nef_baked_hash.rs` changes: run those with the sample directories set
   and update the hashes in the same commit.
4. In the commit message, say which file the matrix was measured from,
   the chart edition and light assumed, and the fitted and current mean
   ΔE00.

## The chart finder

`--find` looks for the chart when no corners are given
(`chart_calibration::locate`). It searches the binned view (about 1600
pixels across) for a chart facing the camera, upright or turned a quarter,
a half or three quarters: every pitch from 10 pixels up in steps of 6 %,
every position a third of a pitch apart, with summed-area tables so each
patch's mean and spread is a few lookups. A placement counts only if its
grey row darkens in order (each step at least 15 %, white at least four
times black), its middle greys agree on the light's colour to 12 %, and,
white-balanced by them, its 18 colour patches' log chromaticities
correlate with the reference patches' through sRGB primaries. The score is
that correlation less the patches' spread; the best placement is snapped,
in the binned view and again at full size.

Measured: on synthetic scenes (a patterned background, 40 coloured cards,
and a decoy grid with the chart's grey row and its colours in reverse
order) it finds the chart at all four quarter turns, tilted up to 2°, at
pitches of 15 to 34 pixels, to within 0.03 of a pitch, scoring 0.83 to 0.87
while the decoy scores about 0; on the eight sample RAFs, none of which
holds a chart, the best placements score 0.12 to 0.47, and the tool
refuses anything under 0.6. It takes about 6 seconds on a 40-megapixel
file. It has not seen a real chart: on DPReview's still life, full of
saturated objects and other targets, check its preview every time, and
fall back to `--corners` (with `--snap`) when it refuses or picks the
wrong thing. A placement elsewhere scoring within 0.3 of the best is
reported as a warning.
