//! Lens corrections: distortion, colour fringes (lateral chromatic
//! aberration), light fall-off (vignetting) and lens shading, as one
//! resample of the photo's own layer. The CPU reference of
//! `engine/src/gpu/shaders/develop/lens.wgsl`; change them together.
//!
//! **What it corrects, and where.** The pass makes the photo's layer from
//! its kept copy of the framed image, before the layers are composited:
//! where Straighten already resamples it, and doing Straighten and
//! perspective too, so the photo is interpolated once. Each colour plane
//! is sampled at its own place (that is how fringes are corrected), and
//! fall-off is a gain on the sampled value. The layer holds linear camera
//! RGB for a RAW photo, so the gain acts on the RAW data; an encoded photo
//! (`encoded`: not RAW, or the 8-bit fallback) is decoded through the sRGB
//! curve for the gain and encoded again (`working_space::srgb_decode` and
//! `srgb_encode`, the curve extended past 0..1, odd about 0, so nothing is
//! clipped on the way). Everything downstream reads the layer and agrees
//! without knowing about the lens.
//!
//! **Spaces.** S, the oriented frame (what the RAW decode gives; a file's
//! lens model lives here, [`LensDescription`]). F, the framed image: S
//! after Rotate and Flip, exact texel moves; the layer's kept copy holds
//! it. Q, squared: F after perspective, in the same pixel box. T, Q after
//! Straighten's turn about the box's centre: what the layer holds after
//! this pass (D, the document, is T cropped). Forward, a photo goes lens
//! correction (on S), Rotate and Flip, perspective, the turn, the crop;
//! the pass runs it backwards per destination pixel: un-turn, then
//! un-perspective (both in `toSource`), then the lens model. Lens
//! coordinates Δ: a framed pixel unframed back into S, less the lens
//! centre, over the lens radius, turned into the model's axes, so |Δ| = 1
//! at the model's radius. The host builds the maps between them
//! ([`LensSettings`]): `toSource` T → F, a homography (T → Q, the turn
//! undone, then Q → F, the perspective undone; affine with Straighten
//! alone), `toLens` F → Δ and `fromLens` back. The engine knows nothing of
//! how the host models perspective: it is given the homography. Everything
//! is in pixels of the layer being made, at its scale.
//!
//! **The file's model.** A file offers, on S at full size, a warp per
//! colour plane, a radial gain and a gain map (DNG's `WarpRectilinear`,
//! `FixVignetteRadial` and `GainMap`, read by `dng::opcodes`): for each
//! destination pixel the warp gives where each plane is on the sensor,
//! `Δs = Δ·f(r²) + t(Δ)` with `f = kr0 + kr1 r² + kr2 r⁴ + kr3 r⁶` and
//! the tangential terms `t`, the radial gain is
//! `1 + k0 r² + k1 r⁴ + k2 r⁶ + k3 r⁸ + k4 r¹⁰`, and the gain map
//! ([`LensGainMap`]) is a grid of red, green and blue gains over the frame
//! (lens shading: how phones and drones store fall-off and its colour
//! cast), bilinear between its points and its edge's values past them.
//! They are applied as the file gives them: a camera writes a warp that
//! fills its frame, so the corrected picture keeps the frame's size.
//!
//! **Radial curves.** A file whose lens data is tables of radius knots, not
//! polynomials (a RAF's, read by `raf::lens`), arrives as [`LensCurves`]:
//! curves through [`CURVE_SAMPLES`] evenly spaced samples, sample `i` at
//! lens radius `r = i·step`, linear between samples ([`curve_value`]) and
//! the last sample's value past the end. A warp curve gives each plane's
//! scale at the destination radius, after the polynomial warp (the
//! identity without one): `Δs_k = warp_plane(Δ_k) · scale_k(|Δ_k|)`. A
//! gain curve gives a gain at the plane's sensor radius `|Δs_k|`. Either
//! may be absent; without curves the pass is exactly what it was.
//!
//! **Where the gain map is read.** A map the file applies before its warp
//! belongs to the sensor, so each plane reads it where that plane is on
//! the sensor (`q`, one read when the planes share it); one after the warp
//! belongs to the corrected picture, read at `fromLens · Δm` (with no
//! geometry both are `pf`). Its grid comes as `toGrid`
//! ([`GainMapSettings`], [`LensGainMap::to_grid`]), from a framed pixel to
//! grid coordinates, and its gains beside the settings, not in their JSON:
//! a map is a few thousand numbers. The GPU holds them as a small texture
//! of half floats ([`GAIN_TEXEL_SCALE`]). A phone's map is written per
//! Bayer phase, for the mosaic before demosaic; here the four are one
//! colour map applied after demosaic, per colour, which differs from the
//! specification's order only by the demosaic's interpolation of a gain
//! that changes over hundreds of pixels: nothing a picture shows, except
//! where a clipped channel is reconstructed.
//!
//! **The manual models** are this project's own choices, not anyone's
//! standard; their constants are ours, picked to give a useful range on
//! the sliders (−100..100):
//! - Distortion `d`: a radial term on the destination,
//!   `Δm = Δ · scale · (1 + k |Δ|²)` with `k = DISTORTION_K · d / 100`
//!   (positive `d` corrects barrel distortion), and `scale` the largest
//!   that keeps every destination pixel's source inside the framed image:
//!   `1 / max(g(rNear), g(rFar))`, `g(r) = 1 + k r²`, `rNear` the
//!   lens-space distance from the lens centre to the nearest edge line of
//!   the framed image and `rFar` to its farthest corner. It is applied
//!   before the file's warp. The map `r·g(r)` must keep increasing out to
//!   `rFar` (no fold), which holds over the whole range when the radius
//!   reaches the farthest corner (`rFar` = 1, as a file's radius does and
//!   the half-diagonal does about the frame's centre); [`resolve`] refuses
//!   settings where it does not, with a sentence.
//! - Color fringes `c`: the red plane scaled by `1 + e` and the blue by
//!   `1 − e` about the lens centre, `e = FRINGES_E · c / 100`.
//! - Vignetting `v`: a gain `(1 + a r²)²` for `v ≥ 0` and `1 / (1 + a r²)²`
//!   below, `a = VIGNETTING_A · |v| / 100`, `r` where the plane is on the
//!   sensor.
//!
//! Without file data the host puts the lens centre at the oriented frame's
//! centre and the radius at its half-diagonal.
//!
//! **The pass, per destination position** (at a pixel's centre, or at
//! each of the prefilter's positions below), in f32 and in this order,
//! which the shader repeats helper for helper:
//! `p` the pixel's centre; `pf = toSource · p` ([`apply_homography`]); a
//! pixel behind the horizon (`w ≤ 0`) or whose `pf` is outside
//! `[0, W] × [0, H]` (the framed image) is transparent black, as Straighten
//! and perspective leave the frame's corners. `Δ = toLens · pf`. With no
//! geometry (no warp, Distortion and Color fringes 0) every plane is
//! sampled at `pf` itself, exactly, with no trip through lens coordinates;
//! otherwise
//! [`manual_distortion`], then per plane the fringe scale and
//! [`warp_plane`], times the warp curve's scale at the scaled plane's
//! radius when there is one, and `q = fromLens · Δs`. Each plane's value is
//! [`sample_catmull_rom`] at its `q`, alpha the green plane's; when the
//! three planes share `q` ([`LensPass::same_planes`]) the texture is
//! sampled once. Then the gain ([`file_gain`] × [`manual_gain`] ×
//! [`gain_map_gains`], times the gain curve at `|Δs|` when there is one),
//! the file's at `|Δm|²` when it follows the warp in the file and at
//! `|Δs|²` when it precedes it, the manual one at `|Δs|²`, the map's as
//! above. No value is clipped, here or after.
//!
//! **Why texel reads.** The kernel reads texels one by one (`textureLoad`
//! in the shader, no sampler) with weights from the position's fraction,
//! so a tile and the whole picture compute the same value: positions are
//! computed in the whole's coordinates and a tile's texture origin (an
//! integer) is subtracted exactly. A GPU's filtering hardware rounds its
//! weights and differs between devices; this does not. The kernel is
//! Catmull-Rom (sharp, no blur at integer positions), clamped to the
//! nearest 2 × 2 texels' range so it never rings past real values. Taps
//! outside the texture clamp to its edge. With no geometry and `toSource`
//! the identity, the weights are exactly (0, 1, 0, 0): the texel itself,
//! times the gain.
//!
//! **The prefilter.** Where a projective `toSource` reduces the picture
//! (to about 0.45× near the corrected picture's edge at the strongest
//! tilt and shortest focal length, 0.8–0.9× at a moderate one), one read
//! per pixel would let detail finer than the destination's pixels come
//! back as a coarser false pattern. There a pixel is the mean of the whole
//! single-position pass at a grid of destination positions
//! ([`prefilter_steps`]): along each destination axis, from the Jacobian
//! of `toSource` at the pixel, `r` source pixels a destination pixel, three
//! positions over a spread `min(1.25, 1.2·√(r² − 1))` pixels where
//! `r > 1`, one where it is not, averaged premultiplied by alpha so the
//! picture's edge is antialiased, not darkened. The spread starts at 0
//! where the reduction does, so no line across the picture marks where it
//! begins. Box and kernel together hold back aliasing about as well as a
//! Catmull-Rom scaled to the reduced picture; frequencies just above the
//! destination's Nyquist still partly alias (at 0.75×, lines at 0.4 to 0.44
//! cycles a source pixel come back at about 0.4 of their strength, where a
//! scaled Catmull-Rom leaves 0.3–0.4). An affine `toSource` (Straighten,
//! nothing) takes one position, bit for bit the pass without it.
//!
//! **Tiles.** [`source_window`] says which framed pixels a destination
//! rectangle reads, so a tile's window can be cut from the framed image,
//! and [`window_bound`] the largest such window for planning (with a
//! projective `toSource`, from rectangles that hold every placement).

use serde::{Deserialize, Serialize};

use crate::working_space::{srgb_decode, srgb_encode};

/// Distortion's radial coefficient at 100 (ours).
pub const DISTORTION_K: f64 = -0.25;
/// Color fringes' plane scale at 100 (ours).
pub const FRINGES_E: f64 = 0.004;
/// Vignetting's coefficient at 100 (ours).
pub const VIGNETTING_A: f64 = 0.5;

/// The largest framed image the settings may describe, either side.
const MAX_SOURCE_SIDE: f64 = (1u32 << 20) as f64;

/// One colour plane's warp: DNG `WarpRectilinear`'s radial `kr0..kr3` and
/// tangential `kt0, kt1`, in lens coordinates.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlaneWarp {
    pub radial: [f64; 4],
    pub tangential: [f64; 2],
}

impl PlaneWarp {
    /// The warp that moves nothing.
    pub const IDENTITY: PlaneWarp = PlaneWarp { radial: [1.0, 0.0, 0.0, 0.0], tangential: [0.0, 0.0] };

    pub fn is_identity(&self) -> bool {
        *self == Self::IDENTITY
    }
}

/// A radial fall-off correction: the gain `1 + k0 r² + … + k4 r¹⁰`, and
/// whether the file applies it after its warp (on destination positions)
/// or before (on sensor positions).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LensFalloff {
    pub gain: [f64; 5],
    pub after_warp: bool,
}

/// A gain map (lens shading: DNG's `GainMap`), an RGB grid on the oriented
/// frame at full size. Grid point `(i, j)` sits at frame position
/// `origin + (i·spacing[0], j·spacing[1])` (pixel `i`'s centre is
/// `i + 0.5`), and its gains are `gains[3·(j·cols + i) ..][..3]`, red,
/// green, blue. Between points the gain is bilinear; outside the grid the
/// edge's values carry on ([`sample_gain_map`]).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LensGainMap {
    pub cols: u32,
    pub rows: u32,
    pub origin: [f64; 2],
    /// Pixels between points, each positive.
    pub spacing: [f64; 2],
    /// The file applies it after its warp (on corrected positions), or
    /// before (on where each plane is on the sensor).
    pub after_warp: bool,
    pub gains: Vec<f32>,
}

impl LensGainMap {
    /// `toGrid` for the lens settings: `to_frame` is the row-major 2 × 3
    /// affine from a framed source pixel of the layer being made to the
    /// oriented frame at full size (what `toLens` starts with, before the
    /// lens centre and radius), and the result takes the same pixel to
    /// continuous grid coordinates, `(to_frame · p − origin) / spacing`.
    pub fn to_grid(&self, to_frame: &[f64; 6]) -> [f64; 6] {
        let (sx, sy) = (self.spacing[0], self.spacing[1]);
        let m = to_frame;
        [m[0] / sx, m[1] / sx, (m[2] - self.origin[0]) / sx, m[3] / sy, m[4] / sy, (m[5] - self.origin[1]) / sy]
    }
}

/// How many samples a radial curve has ([`LensCurves`]).
pub const CURVE_SAMPLES: usize = 64;

/// The radius out to which [`resolve`] requires each plane's radial map
/// `r·scale(r)` of a warp curve to keep increasing: the frame's corner
/// (`r = 1` about the frame's centre) and a little past it, for the fringe
/// scale and rounding.
const CURVE_MONOTONE_TO: f64 = 1.02;

/// Radial curves through evenly spaced samples: a file whose lens data is
/// tables of radius knots (not a polynomial) arrives as these. Sample `i`
/// is at lens radius `r = i·step`; between samples the value is linear in
/// `r` ([`curve_value`]); past the last sample its value carries on.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LensCurves {
    /// The radius between samples, in lens units.
    pub step: f64,
    /// Each plane's scale at the destination radius, R, G, B, each
    /// [`CURVE_SAMPLES`] long: `Δs = warp_plane(Δ)·scale_k(|Δ|)`.
    #[serde(default)]
    pub warp: Option<[Vec<f64>; 3]>,
    /// The gain at the plane's sensor radius `|Δs_k|`, [`CURVE_SAMPLES`]
    /// long.
    #[serde(default)]
    pub gain: Option<Vec<f64>>,
}

/// What a file's lens data corrects, for the app to say.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LensCorrects {
    /// A warp that moves the green plane (or all planes alike), or a warp
    /// curve whose green scale is not constant over the frame.
    pub distortion: bool,
    /// A warp, or a warp curve, whose planes differ.
    pub fringes: bool,
    /// A gain that is not 1: a radial fall-off, a gain map or a gain curve.
    pub falloff: bool,
}

/// What a file offers, on its oriented frame at full size. In
/// `raw::RawDescription` as `lens`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LensDescription {
    /// The lens centre, pixels in the oriented frame (pixel `i`'s centre is
    /// `i + 0.5`).
    pub centre: [f64; 2],
    /// Pixels: the distance from the centre at which `r = 1`.
    pub radius: f64,
    /// Row-major 2 × 2, orthogonal: the oriented frame's axes to the
    /// model's, `Δ = axes · (p − centre) / radius`.
    pub axes: [f64; 4],
    /// The warp of the red, green and blue planes.
    pub warp: Option<[PlaneWarp; 3]>,
    pub falloff: Option<LensFalloff>,
    /// Lens shading: a gain per colour over the frame.
    #[serde(default)]
    pub gain_map: Option<LensGainMap>,
    /// Radial curves (a file whose lens data is tables of radius knots).
    /// Left out of the JSON when absent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub curves: Option<LensCurves>,
    pub corrects: LensCorrects,
    /// What is in use when the photo opens (while the app's switch is
    /// unset), where that is not all of it: a file whose camera says which
    /// of the corrections it had on (a Sony ARW's switches) opens as the
    /// camera had them. `None`, and left out of the JSON, when the photo
    /// opens with everything `corrects` says.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opening: Option<LensOpening>,
}

/// The part of a file's lens data in use when the photo opens
/// ([`LensDescription::opening`]).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LensOpening {
    /// Which of the description's corrections are in use: never one the
    /// description does not offer, and not all of them.
    pub corrects: LensCorrects,
    /// The radial curves of those corrections alone, where the
    /// description's data is curves; `None` when nothing is in use.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub curves: Option<LensCurves>,
}

/// The scale `c` that keeps a `width × height` frame filled under a radial
/// distortion whose green plane reads the sensor at `scale(u)` times the
/// destination radius `u` (frame half-diagonals, about the frame's centre),
/// as a camera's own picture is: `1 / max(scale(|p|))` over points `p`
/// along the frame's four edges (`FILL_EDGE_POINTS` a side, corners and
/// middles included).
pub fn fill_scale(scale: impl Fn(f64) -> f64, width: f64, height: f64) -> f64 {
    let (hw, hh) = (width / 2.0, height / 2.0);
    let half_diagonal = hw.hypot(hh);
    let mut most = f64::NEG_INFINITY;
    for i in 0..=FILL_EDGE_POINTS {
        let t = f64::from(i) / f64::from(FILL_EDGE_POINTS);
        let (x, y) = (-hw + width * t, -hh + height * t);
        for p in [[x, -hh], [x, hh], [-hw, y], [hw, y]] {
            let u = p[0].hypot(p[1]) / half_diagonal;
            most = most.max(scale(u));
        }
    }
    1.0 / most
}

/// Points sampled along each edge of the frame for [`fill_scale`].
const FILL_EDGE_POINTS: u32 = 256;

impl LensCorrects {
    /// What a warp, a fall-off and a gain map correct.
    pub fn of(warp: Option<&[PlaneWarp; 3]>, falloff: Option<&LensFalloff>, gain_map: Option<&LensGainMap>) -> LensCorrects {
        LensCorrects {
            distortion: warp.is_some_and(|w| w.iter().any(|p| !p.is_identity())),
            fringes: warp.is_some_and(|w| w[0] != w[1] || w[2] != w[1]),
            falloff: falloff.is_some_and(|f| f.gain.iter().any(|&k| k != 0.0)) || gain_map.is_some_and(|m| m.gains.iter().any(|&g| g != 1.0)),
        }
    }

    /// What radial curves correct: distortion when the green scale is not
    /// constant over the frame (samples at `r ≤ 1`), fringes when the red or
    /// blue scale differs from green's, fall-off when a gain is not 1.
    pub fn of_curves(curves: &LensCurves) -> LensCorrects {
        let inside = |i: usize| i as f64 * curves.step <= 1.0;
        LensCorrects {
            distortion: curves.warp.as_ref().is_some_and(|w| {
                let g = &w[1];
                g.iter().enumerate().any(|(i, &v)| inside(i) && v != g[0])
            }),
            fringes: curves.warp.as_ref().is_some_and(|w| w[0] != w[1] || w[2] != w[1]),
            falloff: curves.gain.as_ref().is_some_and(|g| g.iter().any(|&v| v != 1.0)),
        }
    }
}

/// Check radial curves: the step a positive number, each curve
/// [`CURVE_SAMPLES`] numbers, the scales and gains positive, and each
/// plane's radial map `r·scale(r)` increasing at every sample out to just
/// past the frame's corner (no fold). An error is a sentence.
pub fn check_curves(curves: &LensCurves) -> Result<(), String> {
    let step = curves.step;
    if !(step.is_finite() && step > 0.0) {
        return Err(format!("the lens curves' step must be a positive number, not {step}"));
    }
    let check = |what: &str, v: &[f64]| -> Result<(), String> {
        if v.len() != CURVE_SAMPLES {
            return Err(format!("the lens {what} curve has {} samples, not {CURVE_SAMPLES}", v.len()));
        }
        if !finite(v) {
            return Err(format!("a sample of the lens {what} curve is not a number"));
        }
        if !v.iter().all(|&x| x > 0.0) {
            return Err(format!("the lens {what} curve must be positive everywhere"));
        }
        Ok(())
    };
    if let Some(warp) = &curves.warp {
        for (plane, name) in warp.iter().zip(["red", "green", "blue"]) {
            check(&format!("{name} warp"), plane)?;
            // r·scale(r) increasing from each sample to the next, out to
            // the frame's corner and a little past it.
            for i in 0..CURVE_SAMPLES - 1 {
                let r = i as f64 * step;
                if r >= CURVE_MONOTONE_TO {
                    break;
                }
                if !(((i + 1) as f64 * step) * plane[i + 1] > r * plane[i]) {
                    return Err(format!("the lens {name} warp curve folds back near r = {:.3}: a picture needs its radial map to keep increasing", (i + 1) as f64 * step));
                }
            }
        }
    }
    if let Some(gain) = &curves.gain {
        check("gain", gain)?;
    }
    Ok(())
}

/// The lens settings' gain map: where the host's gains are (they travel
/// beside the JSON, `cols × rows × 3` values, [`LensGainMap::gains`]).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GainMapSettings {
    /// Row-major 2 × 3 affine: framed source pixel to continuous grid
    /// coordinates, where an integer is a grid point
    /// ([`LensGainMap::to_grid`]).
    pub to_grid: [f64; 6],
    /// `[cols, rows]`.
    pub size: [u32; 2],
    /// Sampled at the corrected picture's position (after the warp) or at
    /// each plane's sensor position (before it).
    pub after_warp: bool,
}

/// The lens pass's settings, built by the host (JSON, camelCase). Lengths
/// are in pixels of the layer being made.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LensSettings {
    /// Row-major 3 × 3 homography: a destination pixel `(x, y, 1)` in T to
    /// the framed source image's pixel, before the lens (Straighten's turn
    /// and perspective undone). Its `w` must be positive over the
    /// destination: a pixel where it is not is behind the horizon and left
    /// transparent.
    pub to_source: [f64; 9],
    /// Row-major 2 × 3 affine: framed source pixel to lens coordinates Δ.
    pub to_lens: [f64; 6],
    /// Its inverse: Δ to framed source pixel.
    pub from_lens: [f64; 6],
    /// The whole framed source image, pixels.
    pub source_size: [f64; 2],
    /// The file's warp for R, G, B; `None` when off or absent.
    #[serde(default)]
    pub warp: Option<[PlaneWarp; 3]>,
    /// The file's fall-off; `None` when off or absent.
    #[serde(default)]
    pub falloff: Option<LensFalloff>,
    /// The file's gain map; `None` when off or absent. Its gains are given
    /// beside the settings.
    #[serde(default)]
    pub gain_map: Option<GainMapSettings>,
    /// The file's radial curves (the description's, possibly with `warp`
    /// or `gain` turned off); `None` when off or absent. Left out of the
    /// JSON when absent, so settings without curves are what they were.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub curves: Option<LensCurves>,
    /// The recipe's sliders, −100..100.
    pub distortion: f64,
    pub vignetting: f64,
    pub fringes: f64,
    /// The layer holds sRGB-encoded values (not RAW linear data).
    pub encoded: bool,
}

/// Whether the settings do nothing the affine layer transform cannot: no
/// warp, no fall-off, no gain map, no curve, all three sliders 0, and
/// `toSource` affine (its third row `0, 0, w`: Straighten alone, or
/// nothing). Then the host may take today's path and this pass need not
/// run. A projective `toSource` (perspective) needs the pass even with no
/// lens correction.
pub fn is_identity(settings: &LensSettings) -> bool {
    settings.to_source[6] == 0.0
        && settings.to_source[7] == 0.0
        && settings.warp.is_none()
        && settings.falloff.is_none()
        && settings.gain_map.is_none()
        && settings.curves.as_ref().is_none_or(|c| c.warp.is_none() && c.gain.is_none())
        && settings.distortion == 0.0
        && settings.vignetting == 0.0
        && settings.fringes == 0.0
}

/// The most grid points a gain map may have on either side.
pub const MAX_GAIN_MAP_SIDE: u32 = 1024;
/// The most grid points a gain map may have in all.
pub const MAX_GAIN_MAP_POINTS: u32 = 1 << 18;

/// A gain map's grid in the pass.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GainMapPass {
    pub to_grid: [f32; 6],
    /// `[cols, rows]`.
    pub size: [u32; 2],
    pub after_warp: bool,
}

/// The radial curves in the pass: a row per sample, (scale of R, G, B,
/// gain), 1 in the columns of a curve that is absent.
#[derive(Clone, Debug, PartialEq)]
pub struct CurvePass {
    /// `1 / step`.
    pub inv_step: f32,
    /// The warp columns are applied.
    pub warp: bool,
    /// The gain column is applied.
    pub gain: bool,
    pub table: [[f32; 4]; CURVE_SAMPLES],
}

/// The numbers the shader and the reference both use, from the settings
/// ([`resolve`]).
#[derive(Clone, Debug, PartialEq)]
pub struct LensPass {
    /// Positions go through lens coordinates (a warp, a warp curve,
    /// Distortion or Color fringes); otherwise every plane samples at `pf`
    /// itself.
    pub geometry: bool,
    /// The three planes sample at one position (sample once).
    pub same_planes: bool,
    /// A gain other than 1 is applied (a fall-off, a gain map, a gain curve
    /// or Vignetting); without one an encoded value is not decoded and
    /// encoded again.
    pub gain: bool,
    pub to_source: [f32; 9],
    pub to_lens: [f32; 6],
    pub from_lens: [f32; 6],
    pub source_size: [f32; 2],
    pub manual_k: f32,
    pub manual_scale: f32,
    /// Color fringes' scale of the R, G and B planes.
    pub plane_scale: [f32; 3],
    pub radial: [[f32; 4]; 3],
    pub tangential: [[f32; 2]; 3],
    /// The file's `k0..k4`; zeros without one.
    pub file_gain: [f32; 5],
    pub gain_after_warp: bool,
    /// Vignetting's signed `a`: brightens towards the edge when positive.
    pub manual_gain: f32,
    /// The file's gain map; its gains are given beside the pass.
    pub gain_map: Option<GainMapPass>,
    /// The file's radial curves, when a warp or a gain curve is on.
    pub curve: Option<CurvePass>,
    pub encoded: bool,
}

impl LensPass {
    /// How many gains the pass reads: `cols × rows × 3` with a gain map, 0
    /// without one.
    pub fn gain_count(&self) -> usize {
        self.gain_map.map_or(0, |m| m.size[0] as usize * m.size[1] as usize * 3)
    }
}

/// Check the gains given beside the settings against the pass: as many as
/// its gain map has (none without one), each a number. An error is a
/// sentence.
pub fn check_gains(pass: &LensPass, gains: &[f32]) -> Result<(), String> {
    let want = pass.gain_count();
    if gains.len() != want {
        return Err(match pass.gain_map {
            Some(m) => format!("the gain map is {} × {} points, so it needs {want} gains, not {}", m.size[0], m.size[1], gains.len()),
            None => format!("the lens settings have no gain map, but {} gains were given", gains.len()),
        });
    }
    if !gains.iter().all(|g| g.is_finite()) {
        return Err("a gain of the gain map is not a number".into());
    }
    Ok(())
}

fn finite(v: &[f64]) -> bool {
    v.iter().all(|x| x.is_finite())
}

fn affine(m: &[f64; 6], p: [f64; 2]) -> [f64; 2] {
    [m[0] * p[0] + m[1] * p[1] + m[2], m[3] * p[0] + m[4] * p[1] + m[5]]
}

/// The lens-space distances from the lens centre to the nearest edge line
/// of the framed image (`rNear`) and to its farthest corner (`rFar`).
fn frame_radii(to_lens: &[f64; 6], size: [f64; 2]) -> (f64, f64) {
    let [w, h] = size;
    let corners = [[0.0, 0.0], [w, 0.0], [w, h], [0.0, h]].map(|p| affine(to_lens, p));
    let mut near = f64::INFINITY;
    let mut far = 0.0f64;
    for i in 0..4 {
        let (a, b) = (corners[i], corners[(i + 1) % 4]);
        let len = (b[0] - a[0]).hypot(b[1] - a[1]);
        near = near.min((a[0] * b[1] - a[1] * b[0]).abs() / len);
        far = far.max(a[0].hypot(a[1]));
    }
    (near, far)
}

fn check_slider(name: &str, v: f64) -> Result<(), String> {
    if v.is_finite() && (-100.0..=100.0).contains(&v) {
        Ok(())
    } else {
        Err(format!("{name} must be a number from −100 to 100, not {v}"))
    }
}

/// Check the settings and make the pass's numbers. An error is a sentence.
pub fn resolve(settings: &LensSettings) -> Result<LensPass, String> {
    let s = settings;
    if !finite(&s.to_source) || !finite(&s.to_lens) || !finite(&s.from_lens) || !finite(&s.source_size) {
        return Err("the lens settings hold a value that is not a number".into());
    }
    let [w, h] = s.source_size;
    if !(1.0..=MAX_SOURCE_SIDE).contains(&w) || !(1.0..=MAX_SOURCE_SIDE).contains(&h) {
        return Err(format!("a {w} × {h} source image is not a size the lens pass takes"));
    }
    let m = &s.to_source;
    let det3 = m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
    if !(m[8] > 0.0) || !(det3.abs() > 1e-12) {
        return Err("toSource is not a usable homography: its third row must give a positive w at the origin, and it must be invertible".into());
    }
    let t = &s.to_lens;
    let det2 = t[0] * t[4] - t[1] * t[3];
    if !(det2.abs() > 1e-18) {
        return Err("toLens is degenerate".into());
    }
    // fromLens must undo toLens, at the frame's corners and centre.
    for p in [[0.0, 0.0], [w, 0.0], [w, h], [0.0, h], [w / 2.0, h / 2.0]] {
        let back = affine(&s.from_lens, affine(t, p));
        if (back[0] - p[0]).hypot(back[1] - p[1]) > 1e-4 + 1e-7 * w.max(h) {
            return Err("fromLens is not the inverse of toLens".into());
        }
    }
    check_slider("Distortion", s.distortion)?;
    check_slider("Vignetting", s.vignetting)?;
    check_slider("Color fringes", s.fringes)?;
    if let Some(warp) = &s.warp {
        if !warp.iter().all(|p| finite(&p.radial) && finite(&p.tangential)) {
            return Err("a warp coefficient is not a number".into());
        }
    }
    if let Some(f) = &s.falloff {
        if !finite(&f.gain) {
            return Err("a fall-off coefficient is not a number".into());
        }
    }
    if let Some(m) = &s.gain_map {
        if !finite(&m.to_grid) {
            return Err("the gain map's toGrid holds a value that is not a number".into());
        }
        let [cols, rows] = m.size;
        if !(1..=MAX_GAIN_MAP_SIDE).contains(&cols) || !(1..=MAX_GAIN_MAP_SIDE).contains(&rows) || cols * rows > MAX_GAIN_MAP_POINTS {
            return Err(format!("a {cols} × {rows} gain map is not a size the lens pass takes (at most {MAX_GAIN_MAP_SIDE} a side, {MAX_GAIN_MAP_POINTS} points)"));
        }
    }
    if let Some(c) = &s.curves {
        check_curves(c)?;
    }

    // Distortion: the largest scale that keeps the frame filled.
    let k = DISTORTION_K * s.distortion / 100.0;
    let scale = if k == 0.0 {
        1.0
    } else {
        let (near, far) = frame_radii(t, s.source_size);
        let g = |r: f64| 1.0 + k * r * r;
        // The radial map r·g(r) must keep increasing out to the corners.
        if !(g(far) > 0.0 && 1.0 + 3.0 * k * far * far > 0.0) {
            return Err(format!("the lens radius is too small for Distortion {}: the frame reaches r = {far:.3}", s.distortion));
        }
        1.0 / g(near).max(g(far))
    };
    let e = FRINGES_E * s.fringes / 100.0;
    let plane_scale = [1.0 + e, 1.0, 1.0 - e];
    let warp = s.warp.unwrap_or([PlaneWarp::IDENTITY; 3]);
    let curve = s.curves.as_ref().filter(|c| c.warp.is_some() || c.gain.is_some()).map(|c| {
        let mut table = [[1.0f32; 4]; CURVE_SAMPLES];
        for (i, row) in table.iter_mut().enumerate() {
            if let Some(w) = &c.warp {
                for k in 0..3 {
                    row[k] = w[k][i] as f32;
                }
            }
            if let Some(g) = &c.gain {
                row[3] = g[i] as f32;
            }
        }
        CurvePass { inv_step: (1.0 / c.step) as f32, warp: c.warp.is_some(), gain: c.gain.is_some(), table }
    });
    let curve_warp = curve.as_ref().is_some_and(|c| c.warp);
    let curve_planes_differ = curve.as_ref().is_some_and(|c| c.warp && c.table.iter().any(|r| r[0] != r[1] || r[2] != r[1]));
    let geometry = s.warp.is_some() || s.distortion != 0.0 || s.fringes != 0.0 || curve_warp;
    let same_planes = !geometry || (warp[0] == warp[1] && warp[2] == warp[1] && plane_scale[0] == plane_scale[1] && plane_scale[2] == plane_scale[1] && !curve_planes_differ);
    let falloff = s.falloff.unwrap_or(LensFalloff { gain: [0.0; 5], after_warp: false });
    let manual_gain = VIGNETTING_A * s.vignetting / 100.0;
    let gain = falloff.gain.iter().any(|&k| k != 0.0) || manual_gain != 0.0 || s.gain_map.is_some() || curve.as_ref().is_some_and(|c| c.gain);
    Ok(LensPass {
        geometry,
        same_planes,
        gain,
        to_source: std::array::from_fn(|i| s.to_source[i] as f32),
        to_lens: std::array::from_fn(|i| s.to_lens[i] as f32),
        from_lens: std::array::from_fn(|i| s.from_lens[i] as f32),
        source_size: [w as f32, h as f32],
        manual_k: k as f32,
        manual_scale: scale as f32,
        plane_scale: plane_scale.map(|x| x as f32),
        radial: warp.map(|p| p.radial.map(|x| x as f32)),
        tangential: warp.map(|p| p.tangential.map(|x| x as f32)),
        file_gain: falloff.gain.map(|x| x as f32),
        gain_after_warp: falloff.after_warp,
        manual_gain: manual_gain as f32,
        gain_map: s.gain_map.map(|m| GainMapPass { to_grid: std::array::from_fn(|i| m.to_grid[i] as f32), size: m.size, after_warp: m.after_warp }),
        curve,
        encoded: s.encoded,
    })
}

// ---- The per-pixel arithmetic, one helper per step, as the shader has it.

/// A point through a row-major 3 × 3 homography: `(h.x / h.z, h.y / h.z)`,
/// or `None` where `h.z` is not positive (behind the horizon). Each
/// component is `m0·x + m1·y + m2`, summed left to right.
#[inline]
pub fn apply_homography(m: &[f32; 9], p: [f32; 2]) -> Option<[f32; 2]> {
    let hz = m[6] * p[0] + m[7] * p[1] + m[8];
    if !(hz > 0.0) {
        return None;
    }
    let hx = m[0] * p[0] + m[1] * p[1] + m[2];
    let hy = m[3] * p[0] + m[4] * p[1] + m[5];
    Some([hx / hz, hy / hz])
}

/// A point through a row-major 2 × 3 affine map: `m0·x + m1·y + m2` and
/// `m3·x + m4·y + m5`, summed left to right.
#[inline]
pub fn apply_affine(m: &[f32; 6], p: [f32; 2]) -> [f32; 2] {
    [m[0] * p[0] + m[1] * p[1] + m[2], m[3] * p[0] + m[4] * p[1] + m[5]]
}

/// `|d|²` as `d.x·d.x + d.y·d.y`.
#[inline]
pub fn length_squared(d: [f32; 2]) -> f32 {
    d[0] * d[0] + d[1] * d[1]
}

/// Manual Distortion: `Δm = Δ · (scale · (1 + k·|Δ|²))`.
#[inline]
pub fn manual_distortion(d: [f32; 2], k: f32, scale: f32) -> [f32; 2] {
    let s = scale * (1.0 + k * length_squared(d));
    [d[0] * s, d[1] * s]
}

/// One plane's warp (DNG `WarpRectilinear`): with `r² = |Δ|²`,
/// `f = kr0 + r²·(kr1 + r²·(kr2 + r²·kr3))` and, with `xy2 = 2·Δx·Δy`,
/// `t = (kt0·xy2 + kt1·(r² + 2·Δx·Δx), kt1·xy2 + kt0·(r² + 2·Δy·Δy))`;
/// the result is `Δ·f + t`, where the plane is on the sensor.
#[inline]
pub fn warp_plane(d: [f32; 2], radial: [f32; 4], tangential: [f32; 2]) -> [f32; 2] {
    let r2 = length_squared(d);
    let f = radial[0] + r2 * (radial[1] + r2 * (radial[2] + r2 * radial[3]));
    let xy2 = 2.0 * d[0] * d[1];
    let tx = tangential[0] * xy2 + tangential[1] * (r2 + 2.0 * d[0] * d[0]);
    let ty = tangential[1] * xy2 + tangential[0] * (r2 + 2.0 * d[1] * d[1]);
    [d[0] * f + tx, d[1] * f + ty]
}

/// The file's fall-off gain (DNG `FixVignetteRadial`) at `r²`:
/// `1 + r²·(k0 + r²·(k1 + r²·(k2 + r²·(k3 + r²·k4))))`.
#[inline]
pub fn file_gain(k: &[f32; 5], r2: f32) -> f32 {
    1.0 + r2 * (k[0] + r2 * (k[1] + r2 * (k[2] + r2 * (k[3] + r2 * k[4]))))
}

/// Vignetting's gain at `r²` for the signed `a`: with `b = 1 + |a|·r²`,
/// `b·b` when `a ≥ 0` and `1 / (b·b)` below.
#[inline]
pub fn manual_gain(a: f32, r2: f32) -> f32 {
    let b = 1.0 + a.abs() * r2;
    let g = b * b;
    if a >= 0.0 {
        g
    } else {
        1.0 / g
    }
}

/// Column `col` of a radial curve's table at radius `r` (≥ 0): with
/// `x = min(r·inv_step, CURVE_SAMPLES − 1)`, `i = min(floor(x),
/// CURVE_SAMPLES − 2)` and `t = x − i`, `a + (b − a)·t`, `a` and `b`
/// samples `i` and `i + 1`. Past the last sample, `t = 1`.
#[inline]
pub fn curve_value(table: &[[f32; 4]; CURVE_SAMPLES], col: usize, inv_step: f32, r: f32) -> f32 {
    let x = (r * inv_step).min((CURVE_SAMPLES - 1) as f32);
    let i = x.floor().min((CURVE_SAMPLES - 2) as f32);
    let t = x - i;
    let (a, b) = (table[i as usize][col], table[i as usize + 1][col]);
    a + (b - a) * t
}

/// What the GPU stores a gain map's gains divided by, so that its texture
/// holds them in 0..1 for the most part. A power of two: on a float texture
/// the division and the shader's multiplication back are exact, and on an
/// 8-bit one (the WebGL fallback) gains up to 4 survive, in steps of
/// 4/255.
pub const GAIN_TEXEL_SCALE: f32 = 4.0;

/// Continuous grid coordinates of the framed position `pos`:
/// `toGrid · pos` ([`apply_affine`]), each clamped to `0..=size − 1`
/// ([`clamp_to_range`]), so a position outside the grid takes the values
/// of its edge, as the DNG specification has it.
#[inline]
pub fn grid_position(to_grid: &[f32; 6], size: [u32; 2], pos: [f32; 2]) -> [f32; 2] {
    let g = apply_affine(to_grid, pos);
    [clamp_to_range(g[0], 0.0, (size[0] - 1) as f32), clamp_to_range(g[1], 0.0, (size[1] - 1) as f32)]
}

#[inline]
fn gain_point(gains: &[f32], cols: u32, i: i32, j: i32) -> [f32; 3] {
    let at = (j as usize * cols as usize + i as usize) * 3;
    [gains[at], gains[at + 1], gains[at + 2]]
}

/// The gain map's red, green and blue gains at grid coordinates `g` (from
/// [`grid_position`], so inside the grid): with `f = floor(g)` and
/// `t = g − f`, the points `f` and `f + 1` each way (the second clamped to
/// the last point), and per channel
/// `(a·(1 − tx) + b·tx)·(1 − ty) + (c·(1 − tx) + d·tx)·ty`, `a`, `b` the
/// row at `f.y` and `c`, `d` the next.
#[inline]
pub fn sample_gain_map(gains: &[f32], size: [u32; 2], g: [f32; 2]) -> [f32; 3] {
    let (fx, fy) = (g[0].floor(), g[1].floor());
    let (tx, ty) = (g[0] - fx, g[1] - fy);
    let (i0, j0) = (fx as i32, fy as i32);
    let (i1, j1) = ((i0 + 1).min(size[0] as i32 - 1), (j0 + 1).min(size[1] as i32 - 1));
    let (a, b) = (gain_point(gains, size[0], i0, j0), gain_point(gains, size[0], i1, j0));
    let (c, d) = (gain_point(gains, size[0], i0, j1), gain_point(gains, size[0], i1, j1));
    let (ux, uy) = (1.0 - tx, 1.0 - ty);
    std::array::from_fn(|k| (a[k] * ux + b[k] * tx) * uy + (c[k] * ux + d[k] * tx) * ty)
}

/// Catmull-Rom weights for the four taps around a position whose fraction
/// past tap 1 is `t` (0..1), in Horner form:
/// `w0 = t·(t·(−0.5·t + 1) − 0.5)`, `w1 = t·t·(1.5·t − 2.5) + 1`,
/// `w2 = t·(t·(−1.5·t + 2) + 0.5)`, `w3 = t·t·(0.5·t − 0.5)`.
/// At `t = 0` they are exactly (0, 1, 0, 0).
#[inline]
pub fn catmull_rom_weights(t: f32) -> [f32; 4] {
    [t * (t * (-0.5 * t + 1.0) - 0.5), t * t * (1.5 * t - 2.5) + 1.0, t * (t * (-1.5 * t + 2.0) + 0.5), t * t * (0.5 * t - 0.5)]
}

/// A tap's texel index clamped to the texture: `0..=size − 1`.
#[inline]
pub fn clamp_tap(i: i32, size: u32) -> i32 {
    i.clamp(0, size as i32 - 1)
}

/// `v` clamped to `lo..hi` as WGSL's `clamp` does: `min(max(v, lo), hi)`.
#[inline]
pub fn clamp_to_range(v: f32, lo: f32, hi: f32) -> f32 {
    v.max(lo).min(hi)
}

#[inline]
fn texel(src: &[f32], w: u32, x: i32, y: i32) -> [f32; 4] {
    let i = (y as usize * w as usize + x as usize) * 4;
    [src[i], src[i + 1], src[i + 2], src[i + 3]]
}

/// Catmull-Rom at `pos`, in the texture's pixels (texel `i`'s centre is
/// `i + 0.5`): `u = pos − 0.5`, tap 1 at `floor(u)`, `t = u − floor(u)`.
/// Each of the four rows is `((w0·a + w1·b) + w2·c) + w3·d` across, then
/// the rows the same down; every tap clamped to the texture
/// ([`clamp_tap`]). The result is clamped, per channel, to the minimum and
/// maximum of the nearest 2 × 2 texels, taps 1 and 2 each way
/// ([`clamp_to_range`]), so it does not ring past real values.
#[inline]
pub fn sample_catmull_rom(src: &[f32], w: u32, h: u32, pos: [f32; 2]) -> [f32; 4] {
    sample_observed(src, w, h, pos, &mut |_, _| {})
}

/// [`sample_catmull_rom`], telling `taps` each tap's texel before it is
/// clamped.
#[inline]
fn sample_observed<F: FnMut(i32, i32)>(src: &[f32], w: u32, h: u32, pos: [f32; 2], taps: &mut F) -> [f32; 4] {
    let (ux, uy) = (pos[0] - 0.5, pos[1] - 0.5);
    let (fx, fy) = (ux.floor(), uy.floor());
    let (wx, wy) = (catmull_rom_weights(ux - fx), catmull_rom_weights(uy - fy));
    let (ix, iy) = (fx as i32, fy as i32);
    let mut acc = [0.0f32; 4];
    for (j, &wyj) in wy.iter().enumerate() {
        let ty = iy - 1 + j as i32;
        let y = clamp_tap(ty, h);
        let mut row = [0.0f32; 4];
        for (i, &wxi) in wx.iter().enumerate() {
            let tx = ix - 1 + i as i32;
            taps(tx, ty);
            let t = texel(src, w, clamp_tap(tx, w), y);
            for c in 0..4 {
                row[c] = if i == 0 { wxi * t[c] } else { row[c] + wxi * t[c] };
            }
        }
        for c in 0..4 {
            acc[c] = if j == 0 { wyj * row[c] } else { acc[c] + wyj * row[c] };
        }
    }
    let near = [(ix, iy), (ix + 1, iy), (ix, iy + 1), (ix + 1, iy + 1)].map(|(x, y)| texel(src, w, clamp_tap(x, w), clamp_tap(y, h)));
    std::array::from_fn(|c| {
        let lo = near.iter().map(|t| t[c]).fold(f32::INFINITY, f32::min);
        let hi = near.iter().map(|t| t[c]).fold(f32::NEG_INFINITY, f32::max);
        clamp_to_range(acc[c], lo, hi)
    })
}

/// Where one destination pixel samples: each plane's framed source
/// position `q`, and the lens positions its gains are measured at.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SamplePositions {
    /// Framed source pixels, R, G, B.
    pub q: [[f32; 2]; 3],
    /// After manual Distortion, before the planes part (`Δ` with no
    /// geometry).
    pub delta_m: [f32; 2],
    /// Where each plane is on the sensor, in lens coordinates (`Δ` with no
    /// geometry).
    pub delta_s: [[f32; 2]; 3],
    /// The corrected picture's framed position, `fromLens · Δm` (`pf` with
    /// no geometry): where a gain map that follows the warp is read.
    pub corrected: [f32; 2],
}

/// The positions of the destination point `p` (a pixel's centre in T):
/// `None` when its framed position is outside the framed image (or behind
/// the horizon), which leaves the pixel transparent. With `inside` false
/// the frame is not checked (for [`source_window`]).
#[inline]
fn positions(pass: &LensPass, p: [f32; 2], inside: bool) -> Option<SamplePositions> {
    let pf = apply_homography(&pass.to_source, p)?;
    let [w, h] = pass.source_size;
    if inside && !(pf[0] >= 0.0 && pf[0] <= w && pf[1] >= 0.0 && pf[1] <= h) {
        return None;
    }
    let d = apply_affine(&pass.to_lens, pf);
    if !pass.geometry {
        return Some(SamplePositions { q: [pf; 3], delta_m: d, delta_s: [d; 3], corrected: pf });
    }
    let dm = manual_distortion(d, pass.manual_k, pass.manual_scale);
    let delta_s: [[f32; 2]; 3] = std::array::from_fn(|k| {
        let dk = [dm[0] * pass.plane_scale[k], dm[1] * pass.plane_scale[k]];
        let w = warp_plane(dk, pass.radial[k], pass.tangential[k]);
        match &pass.curve {
            // The warp curve's scale at the scaled plane's radius.
            Some(c) if c.warp => {
                let s = curve_value(&c.table, k, c.inv_step, length_squared(dk).sqrt());
                [w[0] * s, w[1] * s]
            }
            _ => w,
        }
    });
    Some(SamplePositions { q: delta_s.map(|ds| apply_affine(&pass.from_lens, ds)), delta_m: dm, delta_s, corrected: apply_affine(&pass.from_lens, dm) })
}

/// The gain map's gain for each plane at `at`: read at the corrected
/// position when the map follows the warp, else at each plane's sensor
/// position `q` (once when the planes share it), each time
/// [`grid_position`] then [`sample_gain_map`], plane `k` taking channel
/// `k`.
#[inline]
pub fn gain_map_gains(map: &GainMapPass, same_planes: bool, gains: &[f32], at: &SamplePositions) -> [f32; 3] {
    let read = |pos: [f32; 2]| sample_gain_map(gains, map.size, grid_position(&map.to_grid, map.size, pos));
    if map.after_warp {
        read(at.corrected)
    } else if same_planes {
        read(at.q[1])
    } else {
        let g = read(at.q[1]);
        [read(at.q[0])[0], g[1], read(at.q[2])[2]]
    }
}

/// [`positions`] of a destination point, with the frame checked.
pub fn sample_positions(pass: &LensPass, p: [f32; 2]) -> Option<SamplePositions> {
    positions(pass, p, true)
}

/// One destination pixel whose centre is `p` (prefiltered where a
/// projective `toSource` reduces the picture), from the texture `src`
/// (`src_w × src_h` RGBA f32) whose texel (0, 0) is framed pixel
/// `src_origin`, with the gain map's `gains` (empty without one).
pub fn lens_pixel(src: &[f32], src_w: u32, src_h: u32, src_origin: [i32; 2], pass: &LensPass, gains: &[f32], p: [f32; 2]) -> [f32; 4] {
    assert_eq!(gains.len(), pass.gain_count(), "the gains are not the gain map's");
    lens_pixel_observed(src, src_w, src_h, src_origin, pass, gains, p, &mut |_, _| {})
}

/// Below this spread a destination axis takes one position (destination
/// pixels). There the three positions sit ±1/768 of a pixel from the
/// centre, about that of a texel: for the worst content, a full-range
/// (−1..1) one-pixel checker, whose Catmull-Rom curvature is 12 a texel²,
/// their mean moves the value by under 7e-6, less than half a 16-bit step,
/// so the count changes where nothing can see it. (Two positions between
/// one and three would not help: their mean differs from three's by a
/// second moment of `0.012·s²`, so the change from two to three would have
/// to come almost as early.)
pub const SPREAD_MIN: f32 = 1.0 / 256.0;
/// The widest spread, destination pixels: three positions a third of it
/// apart stay within the pixel's own square.
pub const SPREAD_MAX: f32 = 1.25;
/// The spread is `SPREAD_GAIN·√(r² − 1)`. With 1.2 the box and the
/// Catmull-Rom read together hold back aliasing about as well as a
/// Catmull-Rom scaled to the reduced picture (the proper reduction with
/// this kernel) and pass about as much below the destination's Nyquist
/// (`√(1 − 1/r²)`, the box that adds the reduction's width in quadrature,
/// was too narrow: half the aliasing left at 0.6×).
pub const SPREAD_GAIN: f32 = 1.2;
/// A third, as f32 (the shader's literal is the same number).
const THIRD: f32 = 1.0 / 3.0;

/// The prefilter's step along one destination axis, from `j`, the source
/// pixels one destination pixel moves along it (`r = |j|`): the spread
/// `s = min(SPREAD_MAX, SPREAD_GAIN·√(r² − 1))`, 0 at no reduction and
/// growing continuously from there, and the step between the axis's
/// three positions, `s / 3`; 0 (one position) while `r ≤ 1` or
/// `s < SPREAD_MIN` (and for a NaN).
#[inline]
pub fn prefilter_step(j: [f32; 2]) -> f32 {
    let e = length_squared(j) - 1.0;
    if !(e > 0.0) {
        return 0.0;
    }
    let s = SPREAD_GAIN * e.sqrt();
    if !(s >= SPREAD_MIN) {
        return 0.0;
    }
    s.min(SPREAD_MAX) * THIRD
}

/// The prefilter's steps along the destination's x and y at `p`, from
/// `toSource` alone: with `w = m6·x + m7·y + m8` and `pf` as
/// [`apply_homography`] makes it, the Jacobian's columns
/// `((m0, m3) − pf·m6) / w` and `((m1, m4) − pf·m7) / w`, each through
/// [`prefilter_step`]. `[0, 0]` (one position, the pass as it was) for an
/// affine `toSource` (`m6` and `m7` both 0) and behind the horizon.
#[inline]
pub fn prefilter_steps(m: &[f32; 9], p: [f32; 2]) -> [f32; 2] {
    if m[6] == 0.0 && m[7] == 0.0 {
        return [0.0; 2];
    }
    let hz = m[6] * p[0] + m[7] * p[1] + m[8];
    if !(hz > 0.0) {
        return [0.0; 2];
    }
    let hx = m[0] * p[0] + m[1] * p[1] + m[2];
    let hy = m[3] * p[0] + m[4] * p[1] + m[5];
    let pf = [hx / hz, hy / hz];
    let jx = [(m[0] - pf[0] * m[6]) / hz, (m[3] - pf[1] * m[6]) / hz];
    let jy = [(m[1] - pf[0] * m[7]) / hz, (m[4] - pf[1] * m[7]) / hz];
    [prefilter_step(jx), prefilter_step(jy)]
}

/// One destination pixel: with no prefilter step ([`prefilter_steps`]),
/// [`lens_point_observed`] at its centre and nothing else, exactly the
/// pass's arithmetic before the prefilter. Otherwise the mean over a grid
/// of positions, three along each axis that has a step (at `−step, 0,
/// +step` from the centre, rows then columns), one along one that has
/// not, each through the whole single-position pass, premultiplied by
/// alpha: `rgb = Σ rgb·a / Σ a`, `a = Σ a / n` (a position outside the
/// frame or behind the horizon gives `a = 0`), so the picture's edge is
/// antialiased, not darkened; transparent when `Σ a` is not positive.
#[allow(clippy::too_many_arguments)]
fn lens_pixel_observed<F: FnMut(i32, i32)>(src: &[f32], src_w: u32, src_h: u32, origin: [i32; 2], pass: &LensPass, gains: &[f32], p: [f32; 2], taps: &mut F) -> [f32; 4] {
    let step = prefilter_steps(&pass.to_source, p);
    if step[0] == 0.0 && step[1] == 0.0 {
        return lens_point_observed(src, src_w, src_h, origin, pass, gains, p, taps);
    }
    let n = step.map(|s| if s > 0.0 { 3i32 } else { 1 });
    let (mut sum, mut alpha) = ([0.0f32; 3], 0.0f32);
    for j in 0..n[1] {
        let y = p[1] + (j - (n[1] - 1) / 2) as f32 * step[1];
        for i in 0..n[0] {
            let x = p[0] + (i - (n[0] - 1) / 2) as f32 * step[0];
            let v = lens_point_observed(src, src_w, src_h, origin, pass, gains, [x, y], taps);
            for k in 0..3 {
                sum[k] += v[k] * v[3];
            }
            alpha += v[3];
        }
    }
    if !(alpha > 0.0) {
        return [0.0; 4];
    }
    [sum[0] / alpha, sum[1] / alpha, sum[2] / alpha, alpha / (n[0] * n[1]) as f32]
}

/// The pass at one destination position `p`, no prefilter: the positions,
/// each plane's read and the gains.
#[allow(clippy::too_many_arguments)]
fn lens_point_observed<F: FnMut(i32, i32)>(src: &[f32], src_w: u32, src_h: u32, origin: [i32; 2], pass: &LensPass, gains: &[f32], p: [f32; 2], taps: &mut F) -> [f32; 4] {
    let Some(at) = positions(pass, p, true) else { return [0.0; 4] };
    let (ox, oy) = (origin[0] as f32, origin[1] as f32);
    let mut tap = |x: i32, y: i32| taps(x + origin[0], y + origin[1]);
    let mut sample = |q: [f32; 2]| sample_observed(src, src_w, src_h, [q[0] - ox, q[1] - oy], &mut tap);
    let mut out = if pass.same_planes {
        sample(at.q[1])
    } else {
        let g = sample(at.q[1]);
        let (r, b) = (sample(at.q[0]), sample(at.q[2]));
        [r[0], g[1], b[2], g[3]]
    };
    if pass.gain {
        let after = length_squared(at.delta_m);
        let map = pass.gain_map.map_or([1.0; 3], |m| gain_map_gains(&m, pass.same_planes, gains, &at));
        for k in 0..3 {
            let sensor = length_squared(at.delta_s[k]);
            let mut g = file_gain(&pass.file_gain, if pass.gain_after_warp { after } else { sensor }) * manual_gain(pass.manual_gain, sensor) * map[k];
            if let Some(c) = pass.curve.as_ref().filter(|c| c.gain) {
                // The gain curve at the plane's sensor radius.
                g *= curve_value(&c.table, 3, c.inv_step, sensor.sqrt());
            }
            out[k] = if pass.encoded { srgb_encode(srgb_decode(out[k]) * g) } else { out[k] * g };
        }
    }
    out
}

/// The CPU reference. `src` is RGBA f32 rows of a `src_w × src_h` texture
/// whose texel (0, 0) is the framed source pixel `src_origin`; `gains` the
/// gain map's (`cols × rows × 3`, empty without one); returns RGBA f32 for
/// the destination rectangle `[x, y, w, h]` in T. The GPU holds the gains
/// in a texture of the layer's float format (half floats; divided by
/// [`GAIN_TEXEL_SCALE`] and multiplied back, both exact), so the reference
/// matches it given the gains as halves.
///
/// # Panics
/// When `src` does not hold `src_w × src_h` pixels, or is empty, or
/// `gains` fails [`check_gains`].
pub fn lens_reference(src: &[f32], src_w: u32, src_h: u32, src_origin: [i32; 2], pass: &LensPass, gains: &[f32], dst: [i32; 4]) -> Vec<f32> {
    lens_reference_observed(src, src_w, src_h, src_origin, pass, gains, dst, &mut |_, _| {})
}

#[allow(clippy::too_many_arguments)]
fn lens_reference_observed<F: FnMut(i32, i32)>(src: &[f32], src_w: u32, src_h: u32, origin: [i32; 2], pass: &LensPass, gains: &[f32], dst: [i32; 4], taps: &mut F) -> Vec<f32> {
    assert!(src_w > 0 && src_h > 0 && src.len() == src_w as usize * src_h as usize * 4, "the source is not {src_w} × {src_h} RGBA");
    if let Err(why) = check_gains(pass, gains) {
        panic!("{why}");
    }
    let [x0, y0, w, h] = dst;
    let mut out = Vec::with_capacity(w.max(0) as usize * h.max(0) as usize * 4);
    for y in y0..y0 + h {
        for x in x0..x0 + w {
            let p = [x as f32 + 0.5, y as f32 + 0.5];
            out.extend_from_slice(&lens_pixel_observed(src, src_w, src_h, origin, pass, gains, p, taps));
        }
    }
    out
}

/// The framed source pixels the destination rectangle `[x, y, w, h]` reads,
/// kernel reach included, not clipped: `[x0, y0, x1, y1]`, `x1` and `y1`
/// exclusive. It samples the rectangle's boundary every 8 pixels (and at
/// its last pixels) for every plane, without the frame check, clamps each
/// position to the framed image (the host clips the window to it anyway),
/// and adds 2 for the kernel and 2 for rounding and the curve between
/// samples. The warps increase along each axis over the frame (the DNG
/// specification's constraint, what the manual model keeps, and what
/// [`check_curves`] requires of a warp curve's radial map `r·scale(r)` out
/// past the frame's corner), so the rectangle's inside reads nothing its
/// boundary does not bound. A projective `toSource` keeps that: with
/// `w > 0` over the rectangle it is a convex quadrilateral in F, its edges
/// straight, its extremes at its corners; and since the prefilter's
/// positions ([`prefilter_steps`]) are off the pixels' centres, but inside
/// their squares, a projective map's rectangle is sampled along its outer
/// edges instead of its outer pixels' centres. A rectangle that reaches
/// the horizon (some of it `w ≤ 0`; the host never asks for one) may read
/// anywhere: its window is the whole frame.
pub fn source_window(settings: &LensSettings, dst: [i32; 4]) -> Result<[i32; 4], String> {
    let pass = resolve(settings)?;
    window_of(&pass, dst)
}

fn window_of(pass: &LensPass, dst: [i32; 4]) -> Result<[i32; 4], String> {
    let [x, y, w, h] = dst;
    if w <= 0 || h <= 0 {
        return Err(format!("a {w} × {h} rectangle is empty"));
    }
    let mut points: Vec<[f32; 2]> = Vec::new();
    if pass.to_source[6] == 0.0 && pass.to_source[7] == 0.0 {
        // Affine: one position a pixel, its centre.
        let steps = |n: i32| (0..n).step_by(8).chain(std::iter::once(n - 1));
        for i in steps(w) {
            points.push([(x + i) as f32 + 0.5, y as f32 + 0.5]);
            points.push([(x + i) as f32 + 0.5, (y + h - 1) as f32 + 0.5]);
        }
        for j in steps(h) {
            points.push([x as f32 + 0.5, (y + j) as f32 + 0.5]);
            points.push([(x + w - 1) as f32 + 0.5, (y + j) as f32 + 0.5]);
        }
    } else {
        // Projective: the prefilter's positions lie within SPREAD_MAX / 3
        // of a pixel's centre, so inside the pixels' own squares: the
        // rectangle's outer edges bound them.
        let steps = |n: i32| (0..=n).step_by(8).chain(std::iter::once(n));
        for i in steps(w) {
            points.push([(x + i) as f32, y as f32]);
            points.push([(x + i) as f32, (y + h) as f32]);
        }
        for j in steps(h) {
            points.push([x as f32, (y + j) as f32]);
            points.push([(x + w) as f32, (y + j) as f32]);
        }
    }
    let [sw, sh] = pass.source_size;
    let (mut lo, mut hi) = ([f32::INFINITY; 2], [f32::NEG_INFINITY; 2]);
    let mut behind = false;
    for p in points {
        let Some(at) = positions(pass, p, false) else {
            behind = true;
            continue;
        };
        for q in at.q {
            let q = [q[0].clamp(0.0, sw), q[1].clamp(0.0, sh)];
            for a in 0..2 {
                lo[a] = lo[a].min(q[a]);
                hi[a] = hi[a].max(q[a]);
            }
        }
    }
    if !(lo[0].is_finite() && lo[1].is_finite()) {
        // Every boundary point is behind the horizon: nothing is read but
        // the frame's corner.
        return Ok([-4, -4, 4, 4]);
    }
    if behind {
        // Some of the rectangle is past the horizon (`w` is affine, so the
        // corners say so) and some in front: the source position runs off
        // to infinity between the last boundary sample in front and the
        // horizon, so the pixels in front may read anywhere in the frame.
        // The host never asks for this; take the whole frame.
        return Ok([-4, -4, sw.ceil() as i32 + 4, sh.ceil() as i32 + 4]);
    }
    Ok([lo[0].floor() as i32 - 4, lo[1].floor() as i32 - 4, hi[0].ceil() as i32 + 4, hi[1].ceil() as i32 + 4])
}

/// The largest source window any `w × h` rectangle of the destination frame
/// `frame` (`[width, height]`) needs, `[width, height]`, for planning
/// tiles, plus 1 % and 2.
///
/// With an affine `toSource` (Straighten alone), [`source_window`] at a
/// 5 × 5 grid of places: the warps change slowly over the frame.
///
/// With a projective one (perspective), the largest window is not at those
/// places: the magnification grows towards where `w` is least, a corner
/// of the frame, but there the source runs out of the framed image and the
/// window is clipped to it, so the largest window sits somewhere along the
/// edge of the corrected picture (at the strongest tilt, a 24-pixel
/// square's window up to 89 pixels tall where the 5 × 5 places gave 56).
/// So the bound is made from rectangles that hold every placement: a grid
/// of steps an eighth of the rectangle's size, and at each step the
/// rectangle grown by one step (clipped to the frame). A window only grows
/// with its rectangle, so the largest of theirs bounds every `w × h`
/// rectangle's, at the cost of up to an eighth more.
pub fn window_bound(settings: &LensSettings, frame: [u32; 2], w: u32, h: u32) -> Result<[u32; 2], String> {
    let pass = resolve(settings)?;
    if w == 0 || h == 0 {
        return Err(format!("a {w} × {h} rectangle is empty"));
    }
    let mut most = [0i32; 2];
    let mut widen = |win: [i32; 4]| {
        most[0] = most[0].max(win[2] - win[0]);
        most[1] = most[1].max(win[3] - win[1]);
    };
    if pass.to_source[6] == 0.0 && pass.to_source[7] == 0.0 {
        let place = |i: u32, n: u32, size: u32| (f64::from(i) * f64::from(n.saturating_sub(size)) / 4.0).round() as i32;
        for j in 0..5 {
            for i in 0..5 {
                widen(window_of(&pass, [place(i, frame[0], w), place(j, frame[1], h), w as i32, h as i32])?);
            }
        }
    } else {
        // At least a 256th of the frame a step (a tile of the usual sizes
        // steps by more), so a tiny rectangle cannot make the loop run
        // millions of times; a longer step only grows the rectangles
        // measured, so the bound stays a bound.
        let (cw, ch) = (w.div_ceil(8).max(frame[0].div_ceil(256)), h.div_ceil(8).max(frame[1].div_ceil(256)));
        // Placement x in 0..=frame − w lies in [gx, gx + cw) for one step gx
        // here, and its rectangle inside the grown one.
        let grown = |at: u32, n: u32, size: u32, step: u32| (size + step).min(n.saturating_sub(at)).max(size) as i32;
        for gy in (0..=frame[1].saturating_sub(h)).step_by(ch as usize) {
            for gx in (0..=frame[0].saturating_sub(w)).step_by(cw as usize) {
                widen(window_of(&pass, [gx as i32, gy as i32, grown(gx, frame[0], w, cw), grown(gy, frame[1], h, ch)])?);
            }
        }
    }
    Ok(most.map(|m| (f64::from(m) * 1.01).ceil() as u32 + 2))
}

// ---- The oriented frame, for a file's lens data.

/// A point of a `w × h` stored image (continuous pixel coordinates, pixel
/// `i`'s centre at `i + 0.5`) in the image turned by EXIF `orientation`, as
/// `orientation::apply_exif_orientation` moves its pixels.
pub fn orient_point(orientation: u16, w: f64, h: f64, [x, y]: [f64; 2]) -> [f64; 2] {
    match orientation {
        2 => [w - x, y],
        3 => [w - x, h - y],
        4 => [x, h - y],
        5 => [y, x],
        6 => [h - y, x],
        7 => [h - y, w - x],
        8 => [y, w - x],
        _ => [x, y],
    }
}

/// The oriented frame's axes to the stored frame's, row-major 2 × 2: the
/// transpose of the turn [`orient_point`] makes (its inverse, since the
/// turn is orthogonal).
pub fn orientation_axes(orientation: u16) -> [f64; 4] {
    // The linear part of `orient_point`, row-major.
    let turn = match orientation {
        2 => [-1.0, 0.0, 0.0, 1.0],
        3 => [-1.0, 0.0, 0.0, -1.0],
        4 => [1.0, 0.0, 0.0, -1.0],
        5 => [0.0, 1.0, 1.0, 0.0],
        6 => [0.0, -1.0, 1.0, 0.0],
        7 => [0.0, -1.0, -1.0, 0.0],
        8 => [0.0, 1.0, -1.0, 0.0],
        _ => [1.0, 0.0, 0.0, 1.0],
    };
    [turn[0], turn[2], turn[1], turn[3]]
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Settings whose lens frame is a `w × h` framed image's centre and
    /// half-diagonal (or `centre` and `radius`), straightened by `angle`
    /// radians about the frame's centre.
    pub(crate) fn settings_for(w: f64, h: f64, centre: [f64; 2], radius: f64, angle: f64) -> LensSettings {
        let (c, s) = (angle.cos(), angle.sin());
        let (cx, cy) = (w / 2.0, h / 2.0);
        // Destination to framed: the inverse rotation about the centre.
        let to_source = [c, s, cx - c * cx - s * cy, -s, c, cy + s * cx - c * cy, 0.0, 0.0, 1.0];
        let k = 1.0 / radius;
        LensSettings {
            to_source,
            to_lens: [k, 0.0, -centre[0] * k, 0.0, k, -centre[1] * k],
            from_lens: [radius, 0.0, centre[0], 0.0, radius, centre[1]],
            source_size: [w, h],
            warp: None,
            falloff: None,
            gain_map: None,
            curves: None,
            distortion: 0.0,
            vignetting: 0.0,
            fringes: 0.0,
            encoded: false,
        }
    }

    fn plain(w: f64, h: f64) -> LensSettings {
        settings_for(w, h, [w / 2.0, h / 2.0], (w * w + h * h).sqrt() / 2.0, 0.0)
    }

    fn mul3(a: &[f64; 9], b: &[f64; 9]) -> [f64; 9] {
        std::array::from_fn(|i| (0..3).map(|k| a[i / 3 * 3 + k] * b[k * 3 + i % 3]).sum())
    }

    /// `toSource` as the host builds it for perspective and Straighten (the
    /// engine is given only the homography; this is a test's model of the
    /// host's, not an API). On a `w × h` framed image, `c` its centre and
    /// `R` its half-diagonal, `u = (p − c) / R`. The tilt `g` and `f` give
    /// the stretch `s = √(1 + f²|g|²)` along `ĝ`; Q → F is `w = M⁻¹u'`,
    /// `u = w / (1 − g·w)`, `M⁻¹ = I + (1/s − 1) ĝĝᵀ`: in `u` the 3 × 3
    /// `[[M⁻¹, 0], [−g/s, 1]]`. T → Q undoes Straighten's turn by `angle`
    /// degrees about `c`. `toSource = (Q → F) ∘ (T → Q)` in pixels,
    /// row-major, scaled so its last entry is 1.
    pub(crate) fn perspective_to_source(w: f64, h: f64, g: [f64; 2], f: f64, angle: f64) -> [f64; 9] {
        let (cx, cy, r) = (w / 2.0, h / 2.0, w.hypot(h) / 2.0);
        let n = g[0].hypot(g[1]);
        let q_to_f = if n == 0.0 {
            [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0]
        } else {
            let s = (1.0 + f * f * n * n).sqrt();
            let (ex, ey, k) = (g[0] / n, g[1] / n, 1.0 / s - 1.0);
            [1.0 + k * ex * ex, k * ex * ey, 0.0, k * ex * ey, 1.0 + k * ey * ey, 0.0, -g[0] / s, -g[1] / s, 1.0]
        };
        let to_u = [1.0 / r, 0.0, -cx / r, 0.0, 1.0 / r, -cy / r, 0.0, 0.0, 1.0];
        let from_u = [r, 0.0, cx, 0.0, r, cy, 0.0, 0.0, 1.0];
        let (s, c) = angle.to_radians().sin_cos();
        let t_to_q = [c, s, cx - c * cx - s * cy, -s, c, cy + s * cx - c * cy, 0.0, 0.0, 1.0];
        let m = mul3(&mul3(&from_u, &mul3(&q_to_f, &to_u)), &t_to_q);
        m.map(|v| v / m[8])
    }

    /// `s` with `toSource` replaced by [`perspective_to_source`] on its frame.
    fn with_perspective(s: &LensSettings, g: [f64; 2], f: f64, angle: f64) -> LensSettings {
        LensSettings { to_source: perspective_to_source(s.source_size[0], s.source_size[1], g, f, angle), ..s.clone() }
    }

    /// The strongest tilts and both ends of `f`, the host's range.
    const F_SHORT: f64 = 0.65;
    const F_LONG: f64 = 9.3;

    fn picture(w: u32, h: u32) -> Vec<f32> {
        let mut v = Vec::new();
        for y in 0..h {
            for x in 0..w {
                let (fx, fy) = (x as f32, y as f32);
                v.extend_from_slice(&[(fx * 0.37 + fy * 0.11).sin() * 0.5 + 0.5, ((fx * fy) * 0.013).cos() * 0.4 + 0.45, (fx * 0.05).fract() * 1.3, 1.0]);
            }
        }
        v
    }

    fn barrel() -> [PlaneWarp; 3] {
        let p = |k: f64| PlaneWarp { radial: [0.9996 + k, -0.048, -0.098, 0.055], tangential: [0.0005, -0.0003] };
        [p(0.0004), p(0.0), p(-0.0004)]
    }

    #[test]
    fn identity_settings_are_identity_and_round_trip_as_json() {
        let s = plain(40.0, 30.0);
        assert!(is_identity(&s));
        let json = serde_json::to_string(&s).unwrap();
        assert!(json.contains("\"toSource\"") && json.contains("\"sourceSize\"") && json.contains("\"encoded\""), "{json}");
        let back: LensSettings = serde_json::from_str(&json).unwrap();
        assert_eq!(back, s);
        // warp and falloff may be left out; other fields may not, and no
        // unknown field is taken.
        let without = json.replace(",\"warp\":null", "").replace(",\"falloff\":null", "");
        assert_eq!(serde_json::from_str::<LensSettings>(&without).unwrap(), s);
        assert!(serde_json::from_str::<LensSettings>(&json.replace("\"encoded\":false", "\"encoded\":false,\"perspective\":1")).is_err());
        let mut v = s.clone();
        v.vignetting = 5.0;
        assert!(!is_identity(&v));
        v.vignetting = 0.0;
        v.falloff = Some(LensFalloff { gain: [0.0; 5], after_warp: false });
        assert!(!is_identity(&v));
        let with: LensSettings = serde_json::from_str(&serde_json::to_string(&LensSettings { warp: Some(barrel()), falloff: Some(LensFalloff { gain: [0.1, 0.0, 0.0, 0.0, 0.0], after_warp: true }), ..s.clone() }).unwrap()).unwrap();
        assert!(serde_json::to_string(&with).unwrap().contains("\"afterWarp\":true"));
    }

    #[test]
    fn settings_are_checked_with_sentences() {
        let good = plain(40.0, 30.0);
        assert!(resolve(&good).is_ok());
        let bad = |f: &dyn Fn(&mut LensSettings)| {
            let mut s = good.clone();
            f(&mut s);
            resolve(&s).unwrap_err()
        };
        assert!(bad(&|s| s.to_source[2] = f64::NAN).contains("not a number"));
        assert!(bad(&|s| s.to_source[8] = 0.0).contains("toSource"));
        assert!(bad(&|s| s.to_source = [0.0; 9]).contains("toSource"));
        assert!(bad(&|s| s.to_lens = [0.0; 6]).contains("toLens"));
        assert!(bad(&|s| s.from_lens[2] += 1.0).contains("fromLens"));
        assert!(bad(&|s| s.source_size = [0.0, 10.0]).contains("size"));
        assert!(bad(&|s| s.distortion = 101.0).contains("Distortion"));
        assert!(bad(&|s| s.fringes = f64::INFINITY).contains("Color fringes"));
        assert!(bad(&|s| s.warp = Some([PlaneWarp { radial: [f64::NAN, 0.0, 0.0, 0.0], tangential: [0.0; 2] }; 3])).contains("warp"));
        // A lens radius far too small for the frame.
        assert!(bad(&|s| {
            *s = settings_for(40.0, 30.0, [20.0, 15.0], 5.0, 0.0);
            s.distortion = 100.0;
        })
        .contains("too small"));
    }

    #[test]
    fn the_weights_sum_to_one_and_are_exact_at_whole_positions() {
        assert_eq!(catmull_rom_weights(0.0), [0.0, 1.0, 0.0, 0.0]);
        for i in 0..=16 {
            let w = catmull_rom_weights(i as f32 / 16.0);
            assert!((w.iter().sum::<f32>() - 1.0).abs() < 1e-6);
        }
        assert_eq!(manual_gain(0.0, 0.7), 1.0);
        assert_eq!(file_gain(&[0.0; 5], 0.7), 1.0);
        assert!((manual_gain(0.5, 1.0) - 2.25).abs() < 1e-6 && (manual_gain(-0.5, 1.0) - 1.0 / 2.25).abs() < 1e-6);
    }

    fn assert_bits(a: &[f32], b: &[f32], what: &str) {
        assert_eq!(a.len(), b.len(), "{what}");
        for (i, (x, y)) in a.iter().zip(b).enumerate() {
            assert!(x.to_bits() == y.to_bits(), "{what}: value {i}: {x} against {y}");
        }
    }

    #[test]
    fn with_no_geometry_and_no_turn_the_source_comes_back_exactly() {
        let (w, h) = (23u32, 17u32);
        let src = picture(w, h);
        let s = plain(w as f64, h as f64);
        let pass = resolve(&s).unwrap();
        assert!(!pass.geometry && pass.same_planes && !pass.gain);
        assert_bits(&lens_reference(&src, w, h, [0, 0], &pass, &[], [0, 0, w as i32, h as i32]), &src, "identity");
        // A window of the source placed at its own origin reads the same.
        let win: Vec<f32> = (5..12).flat_map(|y| src[(y * w as usize + 3) * 4..(y * w as usize + 15) * 4].to_vec()).collect();
        let whole = lens_reference(&src, w, h, [0, 0], &pass, &[], [5, 7, 6, 3]);
        assert_bits(&lens_reference(&win, 12, 7, [3, 5], &pass, &[], [5, 7, 6, 3]), &whole, "window");
        // With a gain: the texel times the gain, linear and encoded.
        for encoded in [false, true] {
            let g = LensSettings { vignetting: 40.0, falloff: Some(LensFalloff { gain: [0.3, -0.1, 0.0, 0.0, 0.01], after_warp: false }), encoded, ..s.clone() };
            let pass = resolve(&g).unwrap();
            assert!(!pass.geometry && pass.gain);
            let out = lens_reference(&src, w, h, [0, 0], &pass, &[], [0, 0, w as i32, h as i32]);
            for y in 0..h {
                for x in 0..w {
                    let i = ((y * w + x) * 4) as usize;
                    let d = apply_affine(&pass.to_lens, [x as f32 + 0.5, y as f32 + 0.5]);
                    let r2 = length_squared(d);
                    let gain = file_gain(&pass.file_gain, r2) * manual_gain(pass.manual_gain, r2);
                    for c in 0..3 {
                        let want = if encoded { srgb_encode(srgb_decode(src[i + c]) * gain) } else { src[i + c] * gain };
                        assert_eq!(out[i + c].to_bits(), want.to_bits(), "{x},{y} channel {c}");
                    }
                    assert_eq!(out[i + 3], src[i + 3]);
                }
            }
        }
    }

    #[test]
    fn a_pixel_outside_the_frame_is_transparent_and_straighten_turns_about_the_centre() {
        let (w, h) = (40u32, 30u32);
        let src: Vec<f32> = (0..w * h).flat_map(|_| [0.5, 0.5, 0.5, 1.0]).collect();
        let s = settings_for(w as f64, h as f64, [20.0, 15.0], 25.0, 0.3);
        let pass = resolve(&s).unwrap();
        let out = lens_reference(&src, w, h, [0, 0], &pass, &[], [-10, -10, 60, 50]);
        let at = |x: i32, y: i32| out[(((y + 10) * 60 + x + 10) * 4) as usize + 3];
        assert_eq!(at(-10, -10), 0.0);
        assert_eq!(at(20, 15), 1.0);
        // The centre stays where it is.
        let p = sample_positions(&pass, [20.0, 15.0]).unwrap();
        assert!((p.q[1][0] - 20.0).abs() < 1e-4 && (p.q[1][1] - 15.0).abs() < 1e-4);
    }

    #[test]
    fn manual_distortion_keeps_the_frame_filled_and_touches_its_edge() {
        for (w, h) in [(300.0f64, 200.0f64), (200.0, 300.0), (256.0, 256.0), (400.0, 120.0)] {
            for centre in [[w / 2.0, h / 2.0], [w * 0.4, h * 0.58]] {
                // The spec's radius: the farthest corner from the centre.
                let radius = [[0.0, 0.0], [w, 0.0], [0.0, h], [w, h]].iter().map(|c: &[f64; 2]| (c[0] - centre[0]).hypot(c[1] - centre[1])).fold(0.0, f64::max);
                for d in [-100.0, -37.0, 100.0] {
                    let mut s = settings_for(w, h, centre, radius, 0.0);
                    s.distortion = d;
                    let pass = resolve(&s).unwrap();
                    let mut slack = f32::INFINITY;
                    // Every pixel centre, and the frame's edges themselves.
                    let n = 64;
                    for j in 0..=n {
                        for i in 0..=n {
                            let p = [(w as f32) * i as f32 / n as f32, (h as f32) * j as f32 / n as f32];
                            let q = sample_positions(&pass, p).unwrap().q[1];
                            let inside = q[0].min(q[1]).min(w as f32 - q[0]).min(h as f32 - q[1]);
                            assert!(inside > -1e-3, "{w}×{h} centre {centre:?} d {d}: {p:?} samples {q:?}");
                            slack = slack.min(inside);
                        }
                    }
                    assert!(slack < 0.05, "{w}×{h} centre {centre:?} d {d}: the source never reaches the edge (slack {slack})");
                }
            }
        }
    }

    fn rectangles() -> Vec<[i32; 4]> {
        vec![[0, 0, 64, 48], [10, 7, 21, 13], [-6, -5, 30, 20], [40, 30, 30, 25], [63, 47, 1, 1], [0, 20, 64, 9]]
    }

    /// A 7 × 5 gain map over a 64 × 48 frame, reaching a little past it on
    /// the left and top and short of it on the right and bottom, with a
    /// different shading per colour.
    fn test_gain_map(after_warp: bool) -> LensGainMap {
        let (cols, rows) = (7u32, 5u32);
        let gains = (0..rows)
            .flat_map(|j| (0..cols).map(move |i| (i, j)))
            .flat_map(|(i, j)| {
                let (u, v) = (i as f32 / 6.0 - 0.5, j as f32 / 4.0 - 0.5);
                let r2 = u * u + v * v;
                [1.0 + 0.9 * r2 + 0.05 * u, 1.0 + 0.6 * r2, 1.0 + 0.4 * r2 - 0.07 * v]
            })
            .collect();
        LensGainMap { cols, rows, origin: [-1.5, -2.0], spacing: [10.25, 11.5], after_warp, gains }
    }

    /// Settings with `map` on the frame as it is (framed = oriented, full size).
    fn with_map(s: &LensSettings, map: &LensGainMap) -> LensSettings {
        let to_grid = map.to_grid(&[1.0, 0.0, 0.0, 0.0, 1.0, 0.0]);
        LensSettings { gain_map: Some(GainMapSettings { to_grid, size: [map.cols, map.rows], after_warp: map.after_warp }), ..s.clone() }
    }

    fn window_cases() -> Vec<(&'static str, LensSettings, Vec<f32>)> {
        let (w, h) = (64.0, 48.0);
        let base = settings_for(w, h, [30.0, 25.0], 40.0, 0.0);
        let turned = settings_for(w, h, [30.0, 25.0], 40.0, -0.21);
        let (before, after) = (test_gain_map(false), test_gain_map(true));
        let fringes = LensSettings { fringes: 100.0, warp: Some(barrel()), vignetting: -50.0, ..turned.clone() };
        vec![
            ("plain", base.clone(), vec![]),
            ("straighten", turned.clone(), vec![]),
            ("warp", LensSettings { warp: Some(barrel()), ..base.clone() }, vec![]),
            ("one-plane warp", LensSettings { warp: Some([barrel()[1]; 3]), ..base.clone() }, vec![]),
            ("pincushion", LensSettings { warp: Some([PlaneWarp { radial: [0.97, 0.06, 0.02, -0.01], tangential: [0.0, 0.0] }; 3]), ..turned.clone() }, vec![]),
            ("distortion", LensSettings { distortion: 80.0, ..turned.clone() }, vec![]),
            ("negative distortion", LensSettings { distortion: -100.0, ..base.clone() }, vec![]),
            ("fringes", fringes.clone(), vec![]),
            ("gain map, no geometry", with_map(&base, &before), before.gains.clone()),
            ("gain map before the warp, fringes", with_map(&fringes, &before), before.gains.clone()),
            ("gain map after the warp, fringes", with_map(&fringes, &after), after.gains.clone()),
            ("curves: warp, fringes and gain", with_curves(&base, test_curves(true, true, true)), vec![]),
            ("curves: warp, fringes and gain, straightened", with_curves(&turned, test_curves(true, true, true)), vec![]),
            ("curves with the file's warp and the sliders", with_curves(&fringes, test_curves(true, true, true)), vec![]),
            ("gain curve alone", with_curves(&base, test_curves(false, false, true)), vec![]),
            ("strong perspective with curves", with_perspective(&with_curves(&base, test_curves(true, true, true)), [0.4, 0.4], F_SHORT, 0.0), vec![]),
            ("perspective, curves, the file's warp and the sliders, turned", with_perspective(&with_curves(&fringes, test_curves(true, true, true)), [-0.3, 0.4], F_LONG, 5.0), vec![]),
            ("perspective, gain curve alone, encoded", with_perspective(&LensSettings { encoded: true, ..with_curves(&base, test_curves(false, false, true)) }, [0.0, -0.4], F_SHORT, -2.0), vec![]),
            ("perspective, vertical", with_perspective(&base, [0.0, 0.4], F_SHORT, 0.0), vec![]),
            ("perspective, horizontal, long", with_perspective(&base, [-0.4, 0.0], F_LONG, 0.0), vec![]),
            ("strong perspective, short", with_perspective(&base, [0.4, 0.4], F_SHORT, 0.0), vec![]),
            ("strong perspective, long, turned", with_perspective(&base, [0.4, -0.4], F_LONG, 7.0), vec![]),
            ("perspective, turned the other way", with_perspective(&base, [-0.25, 0.3], 1.4, -12.0), vec![]),
            ("perspective with fringes", with_perspective(&fringes, [-0.4, -0.4], F_SHORT, 4.0), vec![]),
            ("perspective, gain map after the warp, fringes", with_perspective(&with_map(&fringes, &after), [0.3, 0.4], 2.0, -3.0), after.gains.clone()),
            ("perspective, distortion", with_perspective(&LensSettings { distortion: -90.0, ..base.clone() }, [0.4, 0.1], F_LONG, 2.0), vec![]),
            // Beyond what the host makes: the horizon (w = 0) crosses the
            // destination at y = 30.
            ("horizon across the destination", LensSettings { to_source: [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, -1.0 / 30.0, 1.0], ..base.clone() }, vec![]),
            ("horizon across, with the warp", LensSettings { to_source: [1.0, 0.1, 0.0, -0.05, 1.0, 0.0, -1.0 / 50.0, -1.0 / 40.0, 1.0], warp: Some(barrel()), ..base.clone() }, vec![]),
        ]
    }

    /// Radial curves like a camera's tables give: a green scale that
    /// corrects barrel distortion with a little wiggle no polynomial of low
    /// order has, the red plane a little out and the blue a little in
    /// (`fringes`), and a gain that brightens the corners. Each value is a
    /// multiple of 2⁻¹², so it survives a trip through JSON exactly.
    fn test_curves(warp: bool, fringes: bool, gain: bool) -> LensCurves {
        let step = 1.0 / 64.0;
        let r = |i: usize| i as f64 * step;
        let q = |v: f64| (v * 4096.0).round() / 4096.0;
        let green: Vec<f64> = (0..CURVE_SAMPLES).map(|i| q(0.985 * (1.0 + 0.035 * r(i) * r(i) - 0.006 * r(i).powi(4) + 0.002 * (5.0 * r(i)).sin()))).collect();
        let part = |e: f64| -> Vec<f64> { green.iter().enumerate().map(|(i, g)| if fringes { q(g * (1.0 + e * r(i) * r(i))) } else { *g }).collect() };
        LensCurves {
            step,
            warp: warp.then(|| [part(0.0021), green.clone(), part(-0.0016)]),
            gain: gain.then(|| (0..CURVE_SAMPLES).map(|i| q(1.0 + 0.45 * r(i) * r(i) + 0.08 * r(i).powi(4))).collect()),
        }
    }

    fn with_curves(s: &LensSettings, curves: LensCurves) -> LensSettings {
        LensSettings { curves: Some(curves), ..s.clone() }
    }

    #[test]
    fn curves_parse_and_settings_without_them_are_unchanged() {
        let s = plain(40.0, 30.0);
        // Settings without curves: no `curves` in their JSON, and that JSON
        // parses back to the same settings.
        let json = serde_json::to_string(&s).unwrap();
        assert!(!json.contains("curves"), "{json}");
        assert_eq!(serde_json::from_str::<LensSettings>(&json).unwrap(), s);
        let with = with_curves(&s, test_curves(true, true, true));
        let json = serde_json::to_string(&with).unwrap();
        assert!(json.contains("\"curves\":{\"step\":"), "{json}");
        assert_eq!(serde_json::from_str::<LensSettings>(&json).unwrap(), with);
        // Unknown fields are refused, in the curves as in the settings.
        assert!(serde_json::from_str::<LensSettings>(&json.replace("\"step\":", "\"knots\":[],\"step\":")).is_err());
        // A curve may be left out.
        let gain_only = r#"{"step":0.5,"gain":[1.0]}"#;
        assert_eq!(serde_json::from_str::<LensCurves>(gain_only).unwrap(), LensCurves { step: 0.5, warp: None, gain: Some(vec![1.0]) });
        // Curves with nothing on do nothing.
        assert!(is_identity(&with_curves(&s, LensCurves { step: 0.1, warp: None, gain: None })));
        assert!(resolve(&with_curves(&s, LensCurves { step: 0.1, warp: None, gain: None })).unwrap().curve.is_none());
        assert!(!is_identity(&with));
        assert!(!is_identity(&with_curves(&s, test_curves(false, false, true))));
        // A description without curves writes none and reads back.
        let d = LensDescription { centre: [20.0, 15.0], radius: 25.0, axes: [1.0, 0.0, 0.0, 1.0], warp: None, falloff: None, gain_map: None, curves: None, corrects: LensCorrects::default(), opening: None };
        let json = serde_json::to_string(&d).unwrap();
        assert!(!json.contains("curves"), "{json}");
        assert_eq!(serde_json::from_str::<LensDescription>(&json).unwrap(), d);
        let d = LensDescription { curves: Some(test_curves(true, false, true)), ..d };
        assert_eq!(serde_json::from_str::<LensDescription>(&serde_json::to_string(&d).unwrap()).unwrap(), d);
    }

    #[test]
    fn curves_are_checked_with_sentences() {
        let s = with_curves(&plain(40.0, 30.0), test_curves(true, true, true));
        assert!(resolve(&s).is_ok());
        let bad = |f: &dyn Fn(&mut LensCurves)| {
            let mut c = test_curves(true, true, true);
            f(&mut c);
            resolve(&with_curves(&s, c)).unwrap_err()
        };
        assert!(bad(&|c| c.step = 0.0).contains("step"));
        assert!(bad(&|c| c.step = f64::NAN).contains("step"));
        assert!(bad(&|c| {
            c.warp.as_mut().unwrap()[2].pop();
        })
        .contains("blue warp curve has 63 samples, not 64"));
        assert!(bad(&|c| c.gain.as_mut().unwrap().push(1.0)).contains("gain curve has 65 samples"));
        assert!(bad(&|c| c.warp.as_mut().unwrap()[0][5] = f64::INFINITY).contains("not a number"));
        assert!(bad(&|c| c.gain.as_mut().unwrap()[9] = f64::NAN).contains("not a number"));
        assert!(bad(&|c| c.warp.as_mut().unwrap()[1][0] = 0.0).contains("positive"));
        assert!(bad(&|c| c.gain.as_mut().unwrap()[40] = -1.0).contains("positive"));
        // A scale that turns the radial map back on itself inside the frame.
        let folds = bad(&|c| c.warp.as_mut().unwrap()[1] = (0..CURVE_SAMPLES).map(|i| 1.0 - 0.6 * (i as f64 / 64.0).powi(2)).collect());
        assert!(folds.contains("green warp curve folds back"), "{folds}");
        // Past the corner a fold is nobody's business: at a step of 1/60
        // the last sample is at r = 1.05, past 1.02.
        let mut late = LensCurves { step: 1.0 / 60.0, ..test_curves(true, false, false) };
        for plane in late.warp.as_mut().unwrap() {
            plane[63] = 0.5;
        }
        assert!(resolve(&with_curves(&s, late)).is_ok());
    }

    #[test]
    fn a_curve_is_linear_between_samples_and_carries_on_past_the_end() {
        let mut table = [[0.0f32; 4]; CURVE_SAMPLES];
        for (i, row) in table.iter_mut().enumerate() {
            *row = [i as f32 * 0.5, 1.0, 2.0 - i as f32 * 0.01, (i * i) as f32];
        }
        // At samples: the sample itself.
        for i in 0..CURVE_SAMPLES {
            assert_eq!(curve_value(&table, 0, 4.0, i as f32 / 4.0), table[i][0], "sample {i}");
            assert_eq!(curve_value(&table, 3, 4.0, i as f32 / 4.0), table[i][3], "sample {i}");
        }
        // Between: a + (b − a)·t.
        let v = curve_value(&table, 3, 4.0, 2.6 / 4.0);
        let t = 2.6f32 / 4.0 * 4.0 - 2.0;
        assert_eq!(v, 4.0 + (9.0 - 4.0) * t);
        assert!((v - 7.0).abs() < 1e-5, "{v}");
        assert!((curve_value(&table, 2, 4.0, 0.3) - (2.0 - 0.012)).abs() < 1e-6);
        // Past the end: the last sample's value.
        for r in [63.0 / 4.0, 16.0, 100.0, 1e9] {
            assert_eq!(curve_value(&table, 0, 4.0, r), 31.5, "r {r}");
            assert_eq!(curve_value(&table, 3, 4.0, r), 3969.0, "r {r}");
        }
    }

    #[test]
    fn curves_of_one_change_nothing() {
        let (w, h) = (48u32, 36u32);
        let src = picture(w, h);
        let ones = || LensCurves { step: 1.0 / 60.0, warp: Some([vec![1.0; CURVE_SAMPLES], vec![1.0; CURVE_SAMPLES], vec![1.0; CURVE_SAMPLES]]), gain: Some(vec![1.0; CURVE_SAMPLES]) };
        let base = settings_for(w as f64, h as f64, [22.0, 19.0], 30.0, 0.13);
        let cases = [
            LensSettings { warp: Some(barrel()), fringes: 40.0, vignetting: 20.0, falloff: Some(LensFalloff { gain: [0.2, 0.05, 0.0, 0.0, 0.0], after_warp: true }), ..base.clone() },
            LensSettings { distortion: -60.0, vignetting: -35.0, encoded: true, ..base.clone() },
            LensSettings { warp: Some([barrel()[1]; 3]), ..base.clone() },
        ];
        for (n, s) in cases.iter().enumerate() {
            let without = resolve(s).unwrap();
            let with = resolve(&with_curves(s, ones())).unwrap();
            assert_eq!((with.geometry, with.same_planes), (without.geometry, without.same_planes), "case {n}");
            let a = lens_reference(&src, w, h, [0, 0], &without, &[], [-3, -2, w as i32 + 6, h as i32 + 4]);
            let b = lens_reference(&src, w, h, [0, 0], &with, &[], [-3, -2, w as i32 + 6, h as i32 + 4]);
            assert_bits(&b, &a, &format!("case {n}"));
        }
        // A gain curve of one with no geometry: the texel itself.
        let s = LensSettings { curves: Some(LensCurves { warp: None, ..ones() }), ..plain(w as f64, h as f64) };
        let pass = resolve(&s).unwrap();
        assert!(!pass.geometry && pass.gain && pass.same_planes);
        assert_bits(&lens_reference(&src, w, h, [0, 0], &pass, &[], [0, 0, w as i32, h as i32]), &src, "gain curve of one");
    }

    /// `curve` (f64 samples at `step`) at `r`, linear between samples, held
    /// past the last.
    fn curve_f64(curve: &[f64], step: f64, r: f64) -> f64 {
        let x = (r / step).min((CURVE_SAMPLES - 1) as f64);
        let i = x.floor().min((CURVE_SAMPLES - 2) as f64);
        let t = x - i;
        curve[i as usize] + (curve[i as usize + 1] - curve[i as usize]) * t
    }

    #[test]
    fn a_warp_curve_moves_each_plane_as_f64_math_does() {
        let (w, h) = (300.0f64, 200.0f64);
        let centre = [w / 2.0, h / 2.0];
        let radius = (w * w + h * h).sqrt() / 2.0;
        let c = test_curves(true, true, false);
        let s = with_curves(&settings_for(w, h, centre, radius, 0.0), c.clone());
        let pass = resolve(&s).unwrap();
        assert!(pass.geometry && !pass.same_planes && !pass.gain);
        let planes = c.warp.as_ref().unwrap();
        let mut worst = 0.0f64;
        for p in [[150.5, 100.5], [10.5, 12.5], [299.5, 0.5], [77.25, 180.75], [220.5, 60.5], [0.5, 199.5], [150.5, 0.5]] {
            let at = sample_positions(&pass, [p[0] as f32, p[1] as f32]).unwrap();
            let d = [(p[0] - centre[0]) / radius, (p[1] - centre[1]) / radius];
            let r = d[0].hypot(d[1]);
            for k in 0..3 {
                let s = curve_f64(&planes[k], c.step, r);
                let want = [centre[0] + radius * d[0] * s, centre[1] + radius * d[1] * s];
                let got = at.q[k];
                worst = worst.max((f64::from(got[0]) - want[0]).abs()).max((f64::from(got[1]) - want[1]).abs());
            }
        }
        assert!(worst < 2e-3, "worst {worst} pixels");
        // The red plane reads a little farther out than green and the blue
        // a little nearer in, towards the corner.
        let at = sample_positions(&pass, [290.5, 190.5]).unwrap();
        let out = |q: [f32; 2]| (f64::from(q[0]) - centre[0]).hypot(f64::from(q[1]) - centre[1]);
        assert!(out(at.q[0]) > out(at.q[1]) + 0.1 && out(at.q[2]) < out(at.q[1]) - 0.1, "{:?}", at.q);
        // Without fringes the planes share one place.
        let one = resolve(&with_curves(&s, test_curves(true, false, false))).unwrap();
        assert!(one.geometry && one.same_planes);
    }

    #[test]
    fn a_gain_curve_multiplies_at_the_sensor_radius() {
        let (w, h) = (40u32, 30u32);
        let src = picture(w, h);
        // With no geometry: the texel times the curve at |Δ|, linear and
        // encoded.
        for encoded in [false, true] {
            let s = LensSettings { encoded, ..with_curves(&plain(w as f64, h as f64), test_curves(false, false, true)) };
            let pass = resolve(&s).unwrap();
            assert!(!pass.geometry && pass.gain);
            let c = pass.curve.as_ref().unwrap();
            let out = lens_reference(&src, w, h, [0, 0], &pass, &[], [0, 0, w as i32, h as i32]);
            for y in 0..h {
                for x in 0..w {
                    let i = ((y * w + x) * 4) as usize;
                    let d = apply_affine(&pass.to_lens, [x as f32 + 0.5, y as f32 + 0.5]);
                    let g = 1.0 * 1.0 * 1.0 * curve_value(&c.table, 3, c.inv_step, length_squared(d).sqrt());
                    for k in 0..3 {
                        let want = if encoded { srgb_encode(srgb_decode(src[i + k]) * g) } else { src[i + k] * g };
                        assert_eq!(out[i + k].to_bits(), want.to_bits(), "{x},{y} channel {k}");
                    }
                }
            }
        }
        // With a warp curve, each plane's gain is at its own sensor radius.
        let base = with_curves(&settings_for(w as f64, h as f64, [20.0, 15.0], 25.0, 0.0), test_curves(true, true, false));
        let without = resolve(&base).unwrap();
        let with = resolve(&with_curves(&base, test_curves(true, true, true))).unwrap();
        let a = lens_reference(&src, w, h, [0, 0], &without, &[], [0, 0, w as i32, h as i32]);
        let b = lens_reference(&src, w, h, [0, 0], &with, &[], [0, 0, w as i32, h as i32]);
        let c = with.curve.as_ref().unwrap();
        for y in 0..h {
            for x in 0..w {
                let i = ((y * w + x) * 4) as usize;
                let at = sample_positions(&with, [x as f32 + 0.5, y as f32 + 0.5]).unwrap();
                for k in 0..3 {
                    let g = curve_value(&c.table, 3, c.inv_step, length_squared(at.delta_s[k]).sqrt());
                    assert_eq!(b[i + k].to_bits(), (a[i + k] * g).to_bits(), "{x},{y} channel {k}");
                }
                assert_eq!(b[i + 3], a[i + 3]);
            }
        }
    }

    #[test]
    fn what_curves_correct() {
        let all = LensCorrects::of_curves(&test_curves(true, true, true));
        assert_eq!(all, LensCorrects { distortion: true, fringes: true, falloff: true });
        assert_eq!(LensCorrects::of_curves(&test_curves(true, false, false)), LensCorrects { distortion: true, fringes: false, falloff: false });
        assert_eq!(LensCorrects::of_curves(&test_curves(false, false, true)), LensCorrects { distortion: false, fringes: false, falloff: true });
        // A constant green scale with planes apart: fringes, no distortion.
        let flat = LensCurves { step: 1.0 / 60.0, warp: Some([vec![1.001; CURVE_SAMPLES], vec![0.99; CURVE_SAMPLES], vec![0.98; CURVE_SAMPLES]]), gain: Some(vec![1.0; CURVE_SAMPLES]) };
        assert_eq!(LensCorrects::of_curves(&flat), LensCorrects { distortion: false, fringes: true, falloff: false });
    }

    #[test]
    fn the_source_window_holds_every_tap_and_a_window_render_is_the_whole() {
        let (w, h) = (64u32, 48u32);
        let src = picture(w, h);
        for (name, s, gains) in window_cases() {
            let pass = resolve(&s).unwrap();
            let whole = lens_reference(&src, w, h, [0, 0], &pass, &gains, [0, 0, w as i32, h as i32]);
            for r in rectangles() {
                let win = source_window(&s, r).unwrap();
                let (mut lo, mut hi) = ([i32::MAX; 2], [i32::MIN; 2]);
                lens_reference_observed(&src, w, h, [0, 0], &pass, &gains, r, &mut |x, y| {
                    lo = [lo[0].min(x), lo[1].min(y)];
                    hi = [hi[0].max(x), hi[1].max(y)];
                });
                if lo[0] != i32::MAX {
                    assert!(lo[0] >= win[0] && lo[1] >= win[1] && hi[0] < win[2] && hi[1] < win[3], "{name} {r:?}: taps {lo:?}..={hi:?} outside the window {win:?}");
                }
                // The window clipped to the frame, as the host cuts it, and
                // the same destination pixels rendered from it.
                let c = [win[0].max(0), win[1].max(0), win[2].min(w as i32), win[3].min(h as i32)];
                if c[0] >= c[2] || c[1] >= c[3] {
                    continue;
                }
                let (cw, ch) = ((c[2] - c[0]) as usize, (c[3] - c[1]) as usize);
                let cut: Vec<f32> = (c[1] as usize..c[3] as usize).flat_map(|y| src[(y * w as usize + c[0] as usize) * 4..(y * w as usize + c[2] as usize) * 4].to_vec()).collect();
                let part = lens_reference(&cut, cw as u32, ch as u32, [c[0], c[1]], &pass, &gains, r);
                let mut same = Vec::new();
                for y in r[1]..r[1] + r[3] {
                    for x in r[0]..r[0] + r[2] {
                        if x >= 0 && y >= 0 && x < w as i32 && y < h as i32 {
                            let i = ((y as u32 * w + x as u32) * 4) as usize;
                            same.extend_from_slice(&whole[i..i + 4]);
                        } else {
                            same.extend_from_slice(&lens_reference(&src, w, h, [0, 0], &pass, &gains, [x, y, 1, 1]));
                        }
                    }
                }
                assert_bits(&part, &same, &format!("{name} {r:?}"));
            }
            let bound = window_bound(&s, [w, h], 21, 13).unwrap();
            for r in rectangles().into_iter().filter(|r| r[2] == 21 && r[3] == 13) {
                let win = source_window(&s, r).unwrap();
                assert!(((win[2] - win[0]) as u32) <= bound[0] && ((win[3] - win[1]) as u32) <= bound[1], "{name}: {win:?} over the bound {bound:?}");
            }
        }
    }

    /// A destination rectangle that reaches the horizon (`w ≤ 0` past it;
    /// the host never makes one, but nothing may go wrong if it does): the
    /// pixels past it are transparent and read nothing, and the window
    /// still holds every tap of the pixels in front of it. Sampling the
    /// boundary every 8 pixels is not enough here: the source position runs
    /// off to infinity between the last sample in front and the horizon,
    /// so pixels between them can read past every sample (in the first
    /// case pixel (33, 0) read column 58 of a window that ended at 54,
    /// before `source_window` took the whole frame for such a rectangle).
    #[test]
    fn nothing_is_read_behind_the_horizon_and_the_window_holds_what_is_read_before_it() {
        let (w, h) = (64u32, 48u32);
        let src = picture(w, h);
        let base = plain(64.0, 48.0);
        let cases = [
            // The horizon at x = 40.2, between the top edge's last two samples.
            ([0.3, 0.0, 0.0, 0.0, 1.0, 0.0, -1.0 / 40.2, 0.0, 1.0], vec![[0, 0, 41, 13], [0, 0, 64, 48], [30, 2, 20, 9]]),
            ([1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, -1.0 / 30.0, 1.0], vec![[0, 0, 64, 48], [5, 20, 30, 17], [0, 31, 64, 10]]),
            ([0.8, 0.1, 2.0, -0.05, 0.9, 1.0, -1.0 / 50.0, -1.0 / 40.0, 1.0], vec![[0, 0, 64, 48], [10, 10, 40, 30], [-6, -5, 30, 20]]),
        ];
        for (to_source, rects) in cases {
            for s in [LensSettings { to_source, ..base.clone() }, LensSettings { to_source, warp: Some(barrel()), ..base.clone() }] {
                let pass = resolve(&s).unwrap();
                for r in rects.iter().copied() {
                    let win = source_window(&s, r).unwrap();
                    for y in r[1]..r[1] + r[3] {
                        for x in r[0]..r[0] + r[2] {
                            let p = [x as f32 + 0.5, y as f32 + 0.5];
                            let behind = !(pass.to_source[6] * p[0] + pass.to_source[7] * p[1] + pass.to_source[8] > 0.0);
                            let mut taps = Vec::new();
                            let out = lens_reference_observed(&src, w, h, [0, 0], &pass, &[], [x, y, 1, 1], &mut |tx, ty| taps.push((tx, ty)));
                            if behind {
                                assert!(taps.is_empty() && out == [0.0; 4], "{to_source:?} {r:?}: ({x}, {y}) is behind the horizon but read {} taps", taps.len());
                            }
                            for (tx, ty) in taps {
                                assert!(tx >= win[0] && ty >= win[1] && tx < win[2] && ty < win[3], "{to_source:?} {r:?}: ({x}, {y}) reads ({tx}, {ty}) outside the window {win:?}");
                            }
                        }
                    }
                }
            }
        }
    }

    /// `window_bound` against every placement: each tile size's rectangle at
    /// every position of the frame on a fine grid (and the far edges), under
    /// strong perspective, with a turn and with the file's warp, and once
    /// without perspective. The 5 × 5 places the bound took for every map
    /// missed the largest window under perspective by up to 38 pixels (the
    /// window is clipped where the source leaves the frame, so the largest
    /// is along the corrected picture's edge, not at a corner); a
    /// projective map's bound now holds every placement by construction.
    /// Without perspective the 5 × 5 places, unchanged, miss it by less
    /// than a pixel, which the margin holds.
    #[test]
    fn the_window_bound_holds_every_placement_under_perspective() {
        let (fw, fh) = (640u32, 427u32);
        let base = settings_for(640.0, 427.0, [300.0, 220.0], 390.0, 0.0);
        let warped = LensSettings { warp: Some(barrel()), fringes: 60.0, ..base.clone() };
        let cases = [
            ("vertical, short", with_perspective(&base, [0.0, 0.4], F_SHORT, 0.0)),
            ("both, short", with_perspective(&base, [0.4, 0.4], F_SHORT, 0.0)),
            ("both, long", with_perspective(&base, [-0.4, 0.4], F_LONG, 0.0)),
            ("both, short, turned 9°", with_perspective(&base, [0.4, -0.4], F_SHORT, 9.0)),
            ("across, long, turned −14°", with_perspective(&base, [-0.4, 0.15], F_LONG, -14.0)),
            ("both, short, turned 5°, warp and fringes", with_perspective(&warped, [0.4, 0.4], F_SHORT, 5.0)),
            ("no perspective, turned 5°, warp", LensSettings { to_source: perspective_to_source(640.0, 427.0, [0.0, 0.0], 1.0, 5.0), ..warped.clone() }),
            ("both, short, turned −4°, curves", with_perspective(&with_curves(&base, test_curves(true, true, true)), [-0.4, 0.4], F_SHORT, -4.0)),
            ("no perspective, turned 3°, curves and the warp", LensSettings { to_source: perspective_to_source(640.0, 427.0, [0.0, 0.0], 1.0, 3.0), ..with_curves(&warped, test_curves(true, true, true)) }),
        ];
        let mut tightest = f64::INFINITY;
        let mut failures = Vec::new();
        for (name, s) in &cases {
            let pass = resolve(s).unwrap();
            for (tw, th) in [(24u32, 24u32), (64, 40), (160, 160), (301, 97), (500, 380)] {
                let bound = window_bound(s, [fw, fh], tw, th).unwrap();
                let raw = bound.map(|b| f64::from(b - 2) / 1.01);
                let positions = |n: u32, size: u32| {
                    let last = n - size;
                    let step = (last / 80).max(1);
                    (0..=last).step_by(step as usize).chain(std::iter::once(last)).collect::<Vec<_>>()
                };
                let mut most = [0i32; 2];
                let mut at = [[0u32; 2]; 2];
                for &y in &positions(fh, th) {
                    for &x in &positions(fw, tw) {
                        let win = window_of(&pass, [x as i32, y as i32, tw as i32, th as i32]).unwrap();
                        if win[2] - win[0] > most[0] { at[0] = [x, y]; }
                        if win[3] - win[1] > most[1] { at[1] = [x, y]; }
                        most = [most[0].max(win[2] - win[0]), most[1].max(win[3] - win[1])];
                    }
                }
                if !(most[0] as u32 <= bound[0] && most[1] as u32 <= bound[1]) { failures.push(format!("{name}, {tw} × {th}: a window of {most:?} (at {at:?}) is over the bound {bound:?}")); }
                tightest = tightest.min((raw[0] - f64::from(most[0])).min(raw[1] - f64::from(most[1])));
                eprintln!("{name}, {tw} × {th}: largest window {most:?}, bound {bound:?} ({raw:.0?} before its margin)");
            }
        }
        eprintln!("the bound before its margin misses the largest window by at most {:.1} pixels", -tightest.min(0.0));
        assert!(failures.is_empty(), "{failures:#?}");
    }

    /// A one-pixel rectangle on a large frame under perspective visits at
    /// most 257 × 257 placements, not one per pixel step (follow-up 3.2).
    #[test]
    fn a_tiny_rectangle_on_a_large_frame_is_bounded_quickly() {
        let base = settings_for(12000.0, 8000.0, [6000.0, 4000.0], 7000.0, 0.0);
        let s = with_perspective(&base, [0.3, 0.3], F_SHORT, 0.0);
        let t = std::time::Instant::now();
        let bound = window_bound(&s, [12000, 8000], 1, 1).unwrap();
        assert!(bound[0] >= 1 && bound[1] >= 1);
        assert!(t.elapsed().as_secs_f64() < 20.0, "{:?}", t.elapsed());
    }

    /// The pass works in f32. At the far corners of a 12000 × 8000 frame
    /// under the strongest tilt, `apply_homography` with the f32 matrix
    /// (`resolve` rounds each entry) is within 0.01 of a pixel of the same
    /// map in f64; the reference and the shader share that arithmetic, so
    /// their agreement does not hide a large error.
    #[test]
    fn the_homography_in_f32_is_within_a_hundredth_of_a_pixel_on_a_large_frame() {
        let (w, h) = (12000.0f64, 8000.0f64);
        let base = plain(w, h);
        let mut worst = 0.0f64;
        for (g, f, angle) in [([0.4, 0.4], F_SHORT, 0.0), ([0.4, 0.4], F_LONG, 0.0), ([-0.4, 0.4], F_SHORT, 8.0), ([0.4, -0.4], F_LONG, -8.0), ([0.0, 0.4], F_SHORT, 3.0)] {
            let s = with_perspective(&base, g, f, angle);
            let pass = resolve(&s).unwrap();
            let m = s.to_source;
            // The destination box's corners and edges, and a little past
            // them, where a turned layer's bounds reach.
            for j in 0..=8 {
                for i in 0..=8 {
                    let p = [-600.0 + (w + 1200.0) * f64::from(i) / 8.0 - 0.5, -600.0 + (h + 1200.0) * f64::from(j) / 8.0 - 0.5];
                    let p = [p[0].floor() + 0.5, p[1].floor() + 0.5];
                    let z = m[6] * p[0] + m[7] * p[1] + m[8];
                    let exact = [(m[0] * p[0] + m[1] * p[1] + m[2]) / z, (m[3] * p[0] + m[4] * p[1] + m[5]) / z];
                    let got = apply_homography(&pass.to_source, [p[0] as f32, p[1] as f32]).unwrap();
                    worst = worst.max((f64::from(got[0]) - exact[0]).hypot(f64::from(got[1]) - exact[1]));
                }
            }
        }
        eprintln!("f32 against f64 at 12000 × 8000: {worst:.5} px at most");
        assert!(worst < 0.01, "{worst} px");
    }

    /// `resolve` takes the host's homographies, strong ones included, and
    /// still refuses one it cannot use. "w positive at the origin": `w` is
    /// affine in the destination point and its zero line is the horizon; a
    /// homography and its negation are the same map of points, but the pass
    /// reads only where `w > 0`, so the sign must say which side is in
    /// front. The check fixes it at the destination's origin, the frame's
    /// corner, which is in front of the horizon whenever the whole frame
    /// is (as the host keeps it): the host's `toSource` has 1 there. A map
    /// with its horizon across the frame is taken, the pixels past it left
    /// transparent; its negation is refused.
    #[test]
    fn resolve_takes_projective_maps_and_refuses_a_degenerate_one() {
        let base = plain(600.0, 400.0);
        for (g, f, angle) in [([0.0, 0.4], F_SHORT, 0.0), ([0.4, 0.4], F_LONG, 0.0), ([-0.4, -0.4], F_SHORT, 30.0), ([0.4, -0.1], F_LONG, -45.0)] {
            let s = with_perspective(&base, g, f, angle);
            assert_eq!(s.to_source[8], 1.0);
            let pass = resolve(&s).unwrap();
            assert!(!pass.geometry && !pass.gain && pass.same_planes, "perspective alone is neither geometry nor a gain");
            assert!(!is_identity(&s), "{g:?}: perspective is something to do");
            // The whole frame is in front of the horizon.
            for p in [[0.0, 0.0], [600.0, 0.0], [600.0, 400.0], [0.0, 400.0]] {
                assert!(s.to_source[6] * p[0] + s.to_source[7] * p[1] + s.to_source[8] > 0.0);
            }
        }
        // Straighten alone is still affine, and still nothing for the pass.
        assert!(is_identity(&with_perspective(&base, [0.0, 0.0], F_SHORT, 4.0)));
        let horizon = LensSettings { to_source: [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, -1.0 / 300.0, 1.0], ..base.clone() };
        assert!(resolve(&horizon).is_ok());
        assert!(resolve(&LensSettings { to_source: horizon.to_source.map(|v| -v), ..base.clone() }).unwrap_err().contains("positive w"));
        // Rank 2: the plane is sent onto a line.
        assert!(resolve(&LensSettings { to_source: [1.0, 2.0, 0.0, 0.5, 1.0, 0.0, 0.001, 0.002, 1.0], ..base.clone() }).unwrap_err().contains("invertible"));
        // w = 0 at the origin.
        assert!(resolve(&LensSettings { to_source: [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.01, 0.0, 0.0], ..base.clone() }).unwrap_err().contains("toSource"));
    }

    /// With an affine `toSource` (nothing, Straighten up to ±45°, any lens
    /// correction, radial curves included) the pass is what it was before
    /// the prefilter: every
    /// pixel is the single-position pass at its centre, bit for bit, with
    /// no step and no averaging.
    #[test]
    fn an_affine_map_takes_one_position_bit_for_bit() {
        let (w, h) = (64u32, 48u32);
        let src = picture(w, h);
        let mut cases = window_cases().into_iter().filter(|(_, s, _)| s.to_source[6] == 0.0 && s.to_source[7] == 0.0).collect::<Vec<_>>();
        assert!(cases.len() >= 15, "the lens cases, curves included, are affine");
        let base = settings_for(64.0, 48.0, [30.0, 25.0], 40.0, 0.0);
        let fringes = LensSettings { fringes: 100.0, warp: Some(barrel()), vignetting: -50.0, ..base.clone() };
        for angle in [45.0, -45.0, 30.0, -13.0, 0.25] {
            let turn = perspective_to_source(64.0, 48.0, [0.0, 0.0], 1.0, angle);
            cases.push(("turned", LensSettings { to_source: turn, ..base.clone() }, vec![]));
            cases.push(("turned, fringes", LensSettings { to_source: turn, ..fringes.clone() }, vec![]));
            cases.push(("turned, encoded gain map", with_map(&LensSettings { to_source: turn, encoded: true, ..fringes.clone() }, &test_gain_map(true)), test_gain_map(true).gains));
            cases.push(("turned, curves", with_curves(&LensSettings { to_source: turn, ..base.clone() }, test_curves(true, true, true)), vec![]));
            cases.push(("turned, curves with the file's warp and the sliders", with_curves(&LensSettings { to_source: turn, ..fringes.clone() }, test_curves(true, true, true)), vec![]));
            cases.push(("turned, encoded gain curve", with_curves(&LensSettings { to_source: turn, encoded: true, ..base.clone() }, test_curves(false, false, true)), vec![]));
        }
        for (name, s, gains) in cases {
            let pass = resolve(&s).unwrap();
            for y in -8..56 {
                for x in -8..72 {
                    let p = [x as f32 + 0.5, y as f32 + 0.5];
                    assert_eq!(prefilter_steps(&pass.to_source, p), [0.0; 2], "{name}");
                    let whole = lens_pixel(&src, w, h, [0, 0], &pass, &gains, p);
                    let point = lens_point_observed(&src, w, h, [0, 0], &pass, &gains, p, &mut |_, _| {});
                    assert_bits(&whole, &point, &format!("{name} at {p:?}"));
                }
            }
        }
    }

    /// The prefilter's steps: none on the side perspective magnifies, three
    /// positions along an axis it reduces, the spread
    /// `SPREAD_GAIN·√(r² − 1)` up to its cap; and where the count changes (`SPREAD_MIN`), the three
    /// positions' mean on the worst content, a full-range (−1..1)
    /// one-pixel checker, is within half a 16-bit step of the one.
    #[test]
    fn the_prefilter_steps_follow_the_reduction_and_start_unseen() {
        // A pure reduction by 1 / r across, made projective by a third row
        // too small to move w.
        let across = |r: f32| [r, 0.0, 0.37, 0.0, 1.0, 0.0, 0.0, 1e-20, 1.0];
        assert_eq!(prefilter_steps(&across(1.0), [10.5, 1.5]), [0.0, 0.0]);
        assert_eq!(prefilter_steps(&across(0.7), [10.5, 1.5]), [0.0, 0.0]);
        for r in [1.01f32, 1.25, 1.5, 3.0] {
            let s = (SPREAD_GAIN * (r * r - 1.0).sqrt()).min(SPREAD_MAX);
            let got = prefilter_steps(&across(r), [10.5, 1.5]);
            assert!((got[0] - s / 3.0).abs() < 1e-6 && got[1] == 0.0, "r {r}: {got:?}");
        }
        let (w, h) = (64u32, 4u32);
        let src: Vec<f32> = (0..w * h).flat_map(|i| { let v = if i % 2 == 0 { 1.0 } else { -1.0 }; [v, v, v, 1.0] }).collect();
        let pass = resolve(&LensSettings { to_source: [1.0, 0.0, 0.37, 0.0, 1.0, 0.0, 0.0, 1e-20, 1.0], ..plain(64.0, 4.0) }).unwrap();
        let step = SPREAD_MIN / 3.0;
        let mut worst = 0.0f32;
        for i in 0..200 {
            let p = [10.0 + i as f32 * 0.137, 1.5];
            let one = lens_point_observed(&src, w, h, [0, 0], &pass, &[], p, &mut |_, _| {})[0];
            let three = (-1..=1).map(|k| lens_point_observed(&src, w, h, [0, 0], &pass, &[], [p[0] + k as f32 * step, p[1]], &mut |_, _| {})[0]).sum::<f32>() / 3.0;
            worst = worst.max((one - three).abs());
        }
        eprintln!("at SPREAD_MIN the three positions move a ±1 checker by {worst:.2e} at most");
        assert!(worst < 0.5 / 65535.0, "{worst}");
    }

    /// Where the frame's edge crosses a reduced pixel, the pixel holds part
    /// of the picture: its alpha is the share of its positions inside, and
    /// its colour is the inside's, not darkened by the transparent outside.
    #[test]
    fn a_reduced_pixel_on_the_frames_edge_is_antialiased_not_darkened() {
        let (w, h) = (64u32, 48u32);
        let colour = [0.7f32, 0.25, 1.4];
        let src: Vec<f32> = (0..w * h).flat_map(|_| [colour[0], colour[1], colour[2], 1.0]).collect();
        // A reduction by 1 / 1.6 across: x = 39.6875 in T reads the frame's
        // right edge.
        let pass = resolve(&LensSettings { to_source: [1.6, 0.0, 0.5, 0.0, 1.0, 0.0, 0.0, 1e-20, 1.0], ..plain(64.0, 48.0) }).unwrap();
        let row: Vec<[f32; 4]> = (36..44).map(|x| lens_pixel(&src, w, h, [0, 0], &pass, &[], [x as f32 + 0.5, 20.5])).collect();
        let alphas: Vec<f32> = row.iter().map(|v| v[3]).collect();
        eprintln!("alpha across the edge: {alphas:?}");
        assert!(alphas.windows(2).all(|a| a[0] >= a[1]), "alpha falls across the edge: {alphas:?}");
        assert_eq!(alphas[0], 1.0);
        assert_eq!(*alphas.last().unwrap(), 0.0);
        let edge: Vec<&[f32; 4]> = row.iter().filter(|v| v[3] > 0.0 && v[3] < 1.0).collect();
        assert!(!edge.is_empty(), "a pixel holds part of the picture");
        for v in &edge {
            assert!((0.3..=0.7).contains(&v[3]), "{v:?}");
            for k in 0..3 {
                assert!((v[k] - colour[k]).abs() < 1e-6, "the inside's colour: {v:?}");
            }
        }
    }

    /// The prefilter against aliasing. Vertical lines
    /// `0.5 + 0.25·cos(2π f0 i)` through a reduction to `s` across (a map
    /// made projective by a third row too small to move `w`, so only the
    /// local scale acts). "alias" is the RMS of what the destination shows
    /// that is not the pattern at its own frequency, over the pattern's
    /// RMS (0 for an ideal prefilter, 1 for a point sample; for
    /// `f0 / s > 0.5` all of it); "passes" how much of the pattern comes
    /// through where it can. At scale 1 nothing changes: the values are the
    /// single-position read's, bit for bit.
    #[test]
    fn the_prefilter_holds_back_aliasing_under_reduction() {
        let (sw, sh) = (4096u32, 4u32);
        let mut table = std::collections::HashMap::new();
        for f0 in [0.5f64, 0.44, 0.4, 0.35, 0.28, 0.2] {
            let src: Vec<f32> = (0..sw * sh)
                .flat_map(|i| {
                    let v = (0.5 + 0.25 * (std::f64::consts::TAU * f0 * f64::from(i % sw)).cos()) as f32;
                    [v, v, v, 1.0]
                })
                .collect();
            let mut line = format!("f0 {f0:.2}:");
            for s in [1.0f64, 0.9, 0.75, 0.6, 0.45] {
                let to_source = [1.0 / s, 0.0, 0.37, 0.0, 1.0, 0.0, 0.0, 1e-20, 1.0];
                let pass = resolve(&LensSettings { to_source, ..plain(f64::from(sw), f64::from(sh)) }).unwrap();
                let n = ((f64::from(sw) - 40.0) * s) as i32 - 20;
                let out = lens_reference(&src, sw, sh, [0, 0], &pass, &[], [10, 1, n, 1]);
                if s == 1.0 {
                    for (d, v) in out.chunks(4).enumerate() {
                        let p = [(10 + d) as f32 + 0.5, 1.5];
                        assert_bits(v, &lens_point_observed(&src, sw, sh, [0, 0], &pass, &[], p, &mut |_, _| {}), "scale 1");
                    }
                }
                let v: Vec<f64> = out.chunks(4).map(|p| f64::from(p[0])).collect();
                let mean = v.iter().sum::<f64>() / v.len() as f64;
                let var = v.iter().map(|x| (x - mean) * (x - mean)).sum::<f64>() / v.len() as f64;
                let fd = f0 / s;
                let (passes, alias_var) = if fd < 0.5 - 1e-6 {
                    let (mut a, mut b) = (0.0, 0.0);
                    for (d, x) in v.iter().enumerate() {
                        let t = std::f64::consts::TAU * fd * (10.0 + d as f64);
                        a += (x - mean) * t.cos();
                        b += (x - mean) * t.sin();
                    }
                    let amp = 2.0 * a.hypot(b) / v.len() as f64;
                    (amp / 0.25, (var - amp * amp / 2.0).max(0.0))
                } else {
                    (0.0, var)
                };
                let alias = alias_var.sqrt() / (0.25 / 2f64.sqrt());
                table.insert(((f0 * 100.0) as i32, (s * 100.0) as i32), alias);
                line += &format!("  {s:.2}×: passes {passes:.2}, alias {alias:.3};");
            }
            eprintln!("{line}");
        }
        // Without the prefilter every one of these was 0.64 to 0.99.
        for f0 in [50, 44, 40] {
            assert!(table[&(f0, 60)] < 0.25, "f0 0.{f0} at 0.6×: {}", table[&(f0, 60)]);
        }
        for f0 in [50, 44, 40, 35, 28] {
            assert!(table[&(f0, 45)] < 0.35, "f0 0.{f0} at 0.45×: {}", table[&(f0, 45)]);
        }
    }

    /// The bilinear read against the same done in f64 from the map's own
    /// definition (points at `origin + i·spacing`), inside the grid and
    /// out past each edge, where the edge's values carry on.
    #[test]
    fn the_gain_map_is_bilinear_and_replicates_its_edges() {
        let map = test_gain_map(false);
        let s = with_map(&plain(64.0, 48.0), &map);
        let pass = resolve(&s).unwrap();
        let m = pass.gain_map.unwrap();
        assert!(pass.gain && !pass.geometry);
        let point = |i: usize, j: usize, k: usize| f64::from(map.gains[(j * 7 + i) * 3 + k]);
        let expected = |x: f64, y: f64, k: usize| {
            let gx = ((x - map.origin[0]) / map.spacing[0]).clamp(0.0, 6.0);
            let gy = ((y - map.origin[1]) / map.spacing[1]).clamp(0.0, 4.0);
            let (i, j) = ((gx.floor() as usize).min(5), (gy.floor() as usize).min(3));
            let (tx, ty) = (gx - i as f64, gy - j as f64);
            let top = point(i, j, k) * (1.0 - tx) + point(i + 1, j, k) * tx;
            let bottom = point(i, j + 1, k) * (1.0 - tx) + point(i + 1, j + 1, k) * tx;
            top * (1.0 - ty) + bottom * ty
        };
        let mut worst = 0.0f64;
        for y in -40..=120 {
            for x in -40..=150 {
                let p = [x as f32 * 0.5 + 0.25, y as f32 * 0.5 + 0.25];
                let got = sample_gain_map(&map.gains, m.size, grid_position(&m.to_grid, m.size, p));
                for k in 0..3 {
                    worst = worst.max((f64::from(got[k]) - expected(f64::from(p[0]), f64::from(p[1]), k)).abs());
                }
            }
        }
        assert!(worst < 2e-6, "worst {worst}");
        // On a grid point, its own gains exactly; past a corner, the corner's.
        let at = |i: f64, j: f64| [(map.origin[0] + i * map.spacing[0]) as f32, (map.origin[1] + j * map.spacing[1]) as f32];
        let on = sample_gain_map(&map.gains, m.size, grid_position(&m.to_grid, m.size, at(3.0, 2.0)));
        assert_eq!(on, [map.gains[(2 * 7 + 3) * 3], map.gains[(2 * 7 + 3) * 3 + 1], map.gains[(2 * 7 + 3) * 3 + 2]]);
        let far = sample_gain_map(&map.gains, m.size, grid_position(&m.to_grid, m.size, [500.0, 500.0]));
        assert_eq!(far, [map.gains[34 * 3], map.gains[34 * 3 + 1], map.gains[34 * 3 + 2]]);
        // A 1 × 1 map is one gain everywhere.
        let one = sample_gain_map(&[1.5, 1.25, 2.0], [1, 1], grid_position(&[0.1, 0.0, -3.0, 0.0, 0.1, 7.0], [1, 1], [13.0, 2.0]));
        assert_eq!(one, [1.5, 1.25, 2.0]);
        // With no geometry the pass is the texel times the map's gain.
        let src = picture(64, 48);
        let out = lens_reference(&src, 64, 48, [0, 0], &pass, &map.gains, [0, 0, 64, 48]);
        for y in 0..48 {
            for x in 0..64 {
                let i = ((y * 64 + x) * 4) as usize;
                let g = sample_gain_map(&map.gains, m.size, grid_position(&m.to_grid, m.size, [x as f32 + 0.5, y as f32 + 0.5]));
                for k in 0..3 {
                    assert_eq!(out[i + k].to_bits(), (src[i + k] * (1.0 * 1.0 * g[k])).to_bits(), "{x},{y} channel {k}");
                }
            }
        }
    }

    #[test]
    fn gain_map_settings_parse_and_are_checked() {
        let s = plain(40.0, 30.0);
        // Settings without the field parse as before.
        let json = serde_json::to_string(&s).unwrap();
        assert!(json.contains("\"gainMap\":null"), "{json}");
        assert_eq!(serde_json::from_str::<LensSettings>(&json.replace(",\"gainMap\":null", "")).unwrap(), s);
        let map = test_gain_map(true);
        let with = with_map(&s, &map);
        assert!(!is_identity(&with));
        let json = serde_json::to_string(&with).unwrap();
        assert!(json.contains("\"gainMap\":{\"toGrid\":[") && json.contains("\"size\":[7,5],\"afterWarp\":true}"), "{json}");
        assert_eq!(serde_json::from_str::<LensSettings>(&json).unwrap(), with);
        assert!(serde_json::from_str::<LensSettings>(&json.replace("\"afterWarp\":true", "\"afterWarp\":true,\"gains\":[]")).is_err());
        let pass = resolve(&with).unwrap();
        assert!(pass.gain && pass.gain_count() == 105);
        assert!(check_gains(&pass, &map.gains).is_ok());
        assert!(check_gains(&pass, &map.gains[..104]).unwrap_err().contains("needs 105 gains, not 104"));
        assert!(check_gains(&resolve(&s).unwrap(), &[1.0; 3]).unwrap_err().contains("no gain map"));
        let mut nan = map.gains.clone();
        nan[7] = f32::NAN;
        assert!(check_gains(&pass, &nan).unwrap_err().contains("not a number"));
        let bad = |f: &dyn Fn(&mut GainMapSettings)| {
            let mut w = with.clone();
            f(w.gain_map.as_mut().unwrap());
            resolve(&w).unwrap_err()
        };
        assert!(bad(&|m| m.size = [0, 5]).contains("gain map"));
        assert!(bad(&|m| m.size = [2000, 5]).contains("gain map"));
        assert!(bad(&|m| m.size = [1000, 1000]).contains("gain map"));
        assert!(bad(&|m| m.to_grid[4] = f64::INFINITY).contains("toGrid"));
    }

    /// `to_grid` takes a framed pixel at the layer's scale to the grid
    /// through the frame map the host gives it.
    #[test]
    fn to_grid_composes_the_frame_map_and_the_grid() {
        let map = test_gain_map(false);
        // The layer at half size, flipped left to right in a 64-wide frame.
        let to_frame = [-2.0, 0.0, 64.0, 0.0, 2.0, 0.0];
        let g = map.to_grid(&to_frame);
        for p in [[0.0, 0.0], [10.5, 3.25], [31.0, 23.5]] {
            let s = [to_frame[0] * p[0] + to_frame[1] * p[1] + to_frame[2], to_frame[3] * p[0] + to_frame[4] * p[1] + to_frame[5]];
            let want = [(s[0] - map.origin[0]) / map.spacing[0], (s[1] - map.origin[1]) / map.spacing[1]];
            let got = [g[0] * p[0] + g[1] * p[1] + g[2], g[3] * p[0] + g[4] * p[1] + g[5]];
            assert!((got[0] - want[0]).abs() < 1e-12 && (got[1] - want[1]).abs() < 1e-12, "{p:?}: {got:?} against {want:?}");
        }
    }

    #[test]
    fn planes_part_only_when_they_differ() {
        let s = plain(40.0, 30.0);
        assert!(resolve(&LensSettings { warp: Some([barrel()[1]; 3]), ..s.clone() }).unwrap().same_planes);
        assert!(!resolve(&LensSettings { warp: Some(barrel()), ..s.clone() }).unwrap().same_planes);
        assert!(!resolve(&LensSettings { fringes: 10.0, ..s.clone() }).unwrap().same_planes);
        assert!(resolve(&LensSettings { distortion: 10.0, ..s.clone() }).unwrap().same_planes);
    }

    #[test]
    fn orientation_moves_points_as_it_moves_pixels() {
        let (w, h) = (5u32, 3u32);
        for o in 1..=8u16 {
            for y in 0..h {
                for x in 0..w {
                    let mut img = vec![0.0f32; (w * h * 4) as usize];
                    img[((y * w + x) * 4) as usize] = 1.0;
                    let (ow, _, out) = crate::orientation::apply_exif_orientation(w, h, &img, o);
                    let at = out.chunks_exact(4).position(|p| p[0] == 1.0).unwrap() as u32;
                    let want = [(at % ow) as f64 + 0.5, (at / ow) as f64 + 0.5];
                    assert_eq!(orient_point(o, w as f64, h as f64, [x as f64 + 0.5, y as f64 + 0.5]), want, "orientation {o}, pixel {x},{y}");
                }
            }
            // The axes undo the turn's linear part.
            let a = orientation_axes(o);
            let (p0, px, py) = (orient_point(o, 5.0, 3.0, [0.0, 0.0]), orient_point(o, 5.0, 3.0, [1.0, 0.0]), orient_point(o, 5.0, 3.0, [0.0, 1.0]));
            for (d, want) in [([px[0] - p0[0], px[1] - p0[1]], [1.0, 0.0]), ([py[0] - p0[0], py[1] - p0[1]], [0.0, 1.0])] {
                assert_eq!([a[0] * d[0] + a[1] * d[1], a[2] * d[0] + a[3] * d[1]], want, "orientation {o}");
            }
        }
    }

}
