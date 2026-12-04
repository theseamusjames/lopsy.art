//! The develop chain's output step, on the CPU: rendered linear Rec. 2020
//! (`crate::working_space`) to what a screen or a file holds. The GPU side
//! is `engine/src/gpu/shaders/develop/output.wgsl`; change the two together.
//!
//! In order:
//!
//! 1. **Highlight roll-off.** Luminance above `knee` is brought under
//!    `peak` by scaling the three channels together, so hue is kept:
//!    `knee + e / (1 + e / (peak − knee))` with `e = L − knee`, which leaves
//!    the slope at 1 where it starts and never reaches `peak`. An SDR target
//!    has `knee = peak = 1`: luminance above white becomes white and nothing
//!    below it moves, because the tone step's curve already shoulders into
//!    white. An HDR target ([`OutputSettings::hdr`]) sets `peak` to its
//!    headroom (in units of SDR white, [`DEFAULT_HDR_PEAK`] to start) and
//!    `knee` at white ([`HDR_KNEE`]), so luminance up to white is left as
//!    the SDR rendering has it and only what is above white differs: SDR
//!    makes it white, HDR rolls it off from white toward the peak. Of the
//!    same rendered pixel, the two renderings are then equal wherever its
//!    luminance is at most 1 and, after step 2's first part (which does not
//!    depend on the peak), its largest channel is under `Y + s · (1 − Y)`,
//!    `s` the gamut threshold (at most 1): there the SDR rendering's second
//!    part of step 2 does not act, and the HDR one, whose ceiling is higher,
//!    does not either. A colour whose luminance is under white but whose
//!    largest channel is near or over 1 (a bright saturated orange) is paled
//!    toward white by SDR and kept by HDR; a grey is equal up to white.
//! 2. **Gamut mapping**, in the target's linear RGB, toward the neutral
//!    axis, in two parts.
//!    - *Below 0* (a colour more saturated than the target's primaries):
//!      each channel's distance from the largest one, `d = (max − c) / max`,
//!      is 0 for the largest channel, 1 for a channel at 0 and above 1 for a
//!      negative one. A distance above `gamut_threshold` is compressed to
//!      `t + x / (1 + x / (1 − t))`, `x = d − t`, which has slope 1 at the
//!      threshold and approaches 1 (the boundary) without reaching it. This
//!      is the method of ACES' reference gamut compression, without its
//!      limit, so a saturation ramp never meets a hard edge. It keeps the
//!      largest channel, so a colour that is out of gamut because a channel
//!      went negative keeps its brightness; mapping at constant luminance
//!      instead darkened such colours badly, since their negative channel
//!      had pulled their luminance down.
//!    - *Above `peak`* (a bright colour whose largest channel is over the
//!      top though its luminance is not): `u = (max − Y) / (peak − Y)`,
//!      how far the largest channel is toward the top from the colour's own
//!      grey, is compressed the same way, which gives the largest channel's
//!      new value; the colour is then moved along the line toward the grey
//!      at `a = Y · Y / peak` until its largest channel has that value.
//!      Every point of that line has the colour's hue, so a bright orange
//!      stays orange where a clipped channel turned it yellow. The anchor
//!      slides with luminance: a darker colour keeps most of its saturation
//!      and loses brightness, one near white keeps its brightness and turns
//!      pale, and at `Y = peak` the anchor is the colour's own grey, so
//!      brightening a colour into white is continuous and its luminance
//!      never falls. (Aiming always at the colour's own luminance made
//!      bright skies and lamps pale; always at black, dark; always at half
//!      of it, a colour got darker as it neared white and then jumped.) A
//!      grey has `u` below 1 for any luminance under `peak`, so it is never
//!      moved; a colour whose luminance is at or above `peak` is white.
//!
//!    A threshold of 1 compresses nothing: what is outside is moved onto
//!    the boundary along the same lines (a negative channel to 0). That is
//!    used when the image cannot hold a colour outside the target to begin
//!    with (an sRGB photo to an sRGB file), so an unedited photo comes back
//!    as it went in. A colour with no positive channel is black.
//! 3. **The transfer curve**: the sRGB curve for sRGB and Display P3; for
//!    Rec. 2020, [`REC2020_TRANSFER`] (the BT.709 / BT.2020 OETF its ICC
//!    profile declares); for the print files, Adobe RGB (1998)'s pure
//!    power ([`ADOBE_RGB_TRANSFER`]) and ROMM RGB's 1.8 curve with its
//!    linear toe ([`romm_encode`]), as their profiles declare
//!    (`crate::colorimetry`). ROMM RGB's white is D50: the conversion into
//!    its primaries adapts D65 to it (`colorimetry::conversion`), so the
//!    working space's white is the file's. The HDR canvas targets ([`OutputTarget::ExtendedSrgb`],
//!    [`OutputTarget::ExtendedDisplayP3`]) use the sRGB curve continued past
//!    1 (and mirrored below 0), which is what a WebGPU canvas configured
//!    `rgba16float` with extended tone mapping holds: encoded 1.0 is the
//!    display's SDR white and the peak is `srgb_encode(peak)` (1.82 for
//!    4). The HDR file target ([`OutputTarget::LinearRec2020`]) is linear,
//!    1.0 = SDR white, what `hdr_png` and `gain_map` take.
//! 4. **Dither**, for 8-bit targets only: one value per pixel from a hash
//!    of its position (`finish::hash`), uniform in ±`dither` / 2 of an
//!    encoded step, the same on every channel so a grey stays grey. It does
//!    not change from frame to frame.

use crate::color::ColorSpace;
use crate::colorimetry::{apply, conversion, luma, srgb_encode, Gamut};

/// What a pixel is encoded with after the gamut mapping.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Transfer {
    /// The sRGB curve.
    Srgb,
    /// A pure power, `v^(1/γ)`.
    Gamma(f32),
    /// The BT.709 / BT.2020 OETF: `4.5·v` below β, `α·v^0.45 − (α − 1)`
    /// above ([`bt709_oetf`]).
    Bt709,
    /// None: linear light.
    Linear,
    /// ROMM RGB's: `16·v` below 1/512, `v^(1/1.8)` above
    /// ([`romm_encode`]).
    Romm,
}

/// The transfer curve of an Adobe RGB (1998)-compatible output: the pure
/// power its ICC profile declares, 563/256 (exact in f32).
pub const ADOBE_RGB_TRANSFER: Transfer = Transfer::Gamma(crate::colorimetry::ADOBE_RGB_GAMMA as f32);

/// ROMM RGB's curve on `v` (0 or more): the constants are
/// `crate::colorimetry`'s, which its ICC profile is built from.
pub fn romm_encode(v: f32) -> f32 {
    use crate::colorimetry::{ROMM_GAMMA, ROMM_TOE, ROMM_TOE_SLOPE};
    if v < ROMM_TOE as f32 {
        ROMM_TOE_SLOPE as f32 * v
    } else {
        v.powf(1.0 / ROMM_GAMMA as f32)
    }
}

/// The transfer curve of a Rec. 2020 output: the curve its ICC profile
/// declares (the BT.709 / BT.2020 OETF). One constant, so the export's
/// profile and the pixels can be kept in agreement by changing it here.
pub const REC2020_TRANSFER: Transfer = Transfer::Bt709;

/// BT.2020's α and β: `crate::colorimetry`'s, which the ICC profile is
/// built from, in f32.
pub const BT709_ALPHA: f32 = crate::colorimetry::BT709_ALPHA as f32;
pub const BT709_BETA: f32 = crate::colorimetry::BT709_BETA as f32;

/// The BT.709 / BT.2020 OETF on `v` (0 or more).
pub fn bt709_oetf(v: f32) -> f32 {
    if v < BT709_BETA {
        4.5 * v
    } else {
        BT709_ALPHA * v.powf(0.45) - (BT709_ALPHA - 1.0)
    }
}

/// Where gamut compression starts, as a fraction of the way to the
/// target's boundary, when the image may hold colours outside the target.
/// Colours outside are brought into the last 5% before the boundary. A
/// wider zone (ACES uses about 0.8) also pales the saturated colours inside
/// it, which a RAW photo has plenty of: at 0.8 the median golden-render
/// cell of a saturated scene moved by 2% against the old clipping chain, at
/// 0.95 by under 1%.
pub const GAMUT_THRESHOLD: f32 = 0.95;

/// The dither of an 8-bit target: one 8-bit step from end to end.
pub const DITHER_8BIT: f32 = 1.0 / 255.0;

/// The seed of the dither's hash.
pub const DITHER_SEED: u32 = 0x5d17;

/// The HDR peak to start with, in units of SDR white: two stops, which most
/// HDR laptops and phones reach (`docs/photonamous-linear-plan.md`,
/// decision 8). A page cannot learn the display's own headroom; the browser
/// limits what the display cannot show.
pub const DEFAULT_HDR_PEAK: f32 = 4.0;

/// The largest HDR peak accepted: PQ's 10,000 cd/m² over a 203 cd/m² white
/// is about 49, so a peak above 64 holds nothing any HDR format carries.
pub const MAX_HDR_PEAK: f32 = 64.0;

/// Where an HDR target's roll-off starts: SDR white, so nothing up to white
/// moves between the SDR and HDR renderings (step 1).
pub const HDR_KNEE: f32 = 1.0;

/// `peak` as an HDR target takes it: between 1 (SDR) and [`MAX_HDR_PEAK`],
/// [`DEFAULT_HDR_PEAK`] for a value that is not a number.
pub fn hdr_peak(peak: f32) -> f32 {
    if peak.is_nan() {
        DEFAULT_HDR_PEAK
    } else {
        peak.clamp(1.0, MAX_HDR_PEAK)
    }
}

/// A space the output step renders for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OutputTarget {
    Srgb,
    DisplayP3,
    Rec2020,
    /// An HDR canvas configured with the "srgb" colour space: sRGB primaries,
    /// the sRGB curve extended past 1.
    ExtendedSrgb,
    /// An HDR canvas configured with the "display-p3" colour space.
    ExtendedDisplayP3,
    /// An HDR file's picture: linear Rec. 2020, 1.0 = SDR white.
    LinearRec2020,
    /// A file in Adobe RGB (1998)'s primaries and curve, for print.
    AdobeRgb,
    /// A file in ROMM RGB (ProPhoto RGB), for print: D50, its 1.8 curve.
    Romm,
}

impl OutputTarget {
    /// The code the exports take: 0 sRGB, 1 Display P3, 2 Rec. 2020, 3
    /// Adobe RGB (1998)-compatible, 4 ROMM RGB. The one parse of that code:
    /// every export reads it here, and an unknown code is refused, never
    /// taken for sRGB. The file's tag is [`Self::file_space`] of the answer.
    pub fn from_code(code: u8) -> Result<Self, String> {
        match code {
            0 => Ok(Self::Srgb),
            1 => Ok(Self::DisplayP3),
            2 => Ok(Self::Rec2020),
            3 => Ok(Self::AdobeRgb),
            4 => Ok(Self::Romm),
            _ => Err(format!(
                "Colour space {code} is not 0 (sRGB), 1 (Display P3), 2 (Rec. 2020), 3 (Adobe RGB (1998) compatible) or 4 (ROMM RGB)"
            )),
        }
    }

    pub const fn gamut(self) -> Gamut {
        match self {
            Self::Srgb | Self::ExtendedSrgb => Gamut::Srgb,
            Self::DisplayP3 | Self::ExtendedDisplayP3 => Gamut::DisplayP3,
            Self::Rec2020 | Self::LinearRec2020 => Gamut::Rec2020,
            Self::AdobeRgb => Gamut::AdobeRgb,
            Self::Romm => Gamut::Romm,
        }
    }

    pub const fn transfer(self) -> Transfer {
        match self {
            Self::Srgb | Self::DisplayP3 | Self::ExtendedSrgb | Self::ExtendedDisplayP3 => Transfer::Srgb,
            Self::Rec2020 => REC2020_TRANSFER,
            Self::LinearRec2020 => Transfer::Linear,
            Self::AdobeRgb => ADOBE_RGB_TRANSFER,
            Self::Romm => Transfer::Romm,
        }
    }

    /// The colour space a file whose pixels are rendered for this target is
    /// tagged with (its ICC profile and PNG chunks, `crate::export`): the
    /// one mapping from what the pixels are to what the file says they
    /// are. `None` for the screen and HDR targets, which no tagged SDR
    /// file holds; [`Self::from_code`] gives only targets that have one.
    pub const fn file_space(self) -> Option<ColorSpace> {
        match self {
            Self::Srgb => Some(ColorSpace::Srgb),
            Self::DisplayP3 => Some(ColorSpace::DisplayP3),
            Self::Rec2020 => Some(ColorSpace::Rec2020),
            Self::AdobeRgb => Some(ColorSpace::AdobeRgbCompatible),
            Self::Romm => Some(ColorSpace::Romm),
            Self::ExtendedSrgb | Self::ExtendedDisplayP3 | Self::LinearRec2020 => None,
        }
    }

    /// An export's colour-space code as the target its pixels are rendered
    /// for and the space its file is tagged with: [`Self::from_code`], then
    /// [`Self::file_space`].
    pub fn export_spaces(code: u8) -> Result<(Self, ColorSpace), String> {
        let target = Self::from_code(code)?;
        let space = target.file_space().ok_or_else(|| format!("Colour space {code} has no file tag"))?;
        Ok((target, space))
    }

    /// Whether the target holds values above white.
    pub const fn is_hdr(self) -> bool {
        matches!(self, Self::ExtendedSrgb | Self::ExtendedDisplayP3 | Self::LinearRec2020)
    }

    /// The HDR canvas target for a screen that is Display P3 or not.
    pub const fn hdr_screen(is_display_p3: bool) -> Self {
        if is_display_p3 {
            Self::ExtendedDisplayP3
        } else {
            Self::ExtendedSrgb
        }
    }
}

/// Everything the output step needs.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct OutputSettings {
    pub target: OutputTarget,
    /// The brightest value the target holds, in rendered units: 1 (white)
    /// for SDR.
    pub peak: f32,
    /// Luminance where the roll-off starts; `peak` for none below white.
    pub knee: f32,
    /// See the module notes, step 2.
    pub gamut_threshold: f32,
    /// Dither from end to end, in encoded units; 0 for none.
    pub dither: f32,
}

impl OutputSettings {
    /// An SDR output to `target` of an image whose colours can lie anywhere
    /// in `source`: compression only when `source` reaches outside
    /// `target`. `dither` for an 8-bit target.
    pub fn sdr(target: OutputTarget, source: Gamut, dither: bool) -> Self {
        OutputSettings {
            target,
            peak: 1.0,
            knee: 1.0,
            gamut_threshold: if source.is_inside(target.gamut()) { 1.0 } else { GAMUT_THRESHOLD },
            dither: if dither { DITHER_8BIT } else { 0.0 },
        }
    }

    /// An HDR output to `target` with highlights up to `peak` (in units of
    /// SDR white, through [`hdr_peak`]), rolled off from [`HDR_KNEE`]. The
    /// gamut compression is the SDR output's for the same `source`, and
    /// nothing is dithered: every HDR target is float.
    pub fn hdr(target: OutputTarget, source: Gamut, peak: f32) -> Self {
        let peak = hdr_peak(peak);
        OutputSettings { peak, knee: HDR_KNEE.min(peak), ..Self::sdr(target, source, false) }
    }
}

/// Step 1's curve on luminance.
pub fn rolloff(l: f32, knee: f32, peak: f32) -> f32 {
    if l <= knee {
        return l;
    }
    if knee >= peak {
        return peak;
    }
    let e = l - knee;
    knee + e / (1.0 + e / (peak - knee))
}

/// Step 2's curve on `u`, the distance toward the boundary.
pub fn compress(u: f32, threshold: f32) -> f32 {
    if threshold >= 1.0 {
        return u.min(1.0);
    }
    if u <= threshold {
        return u;
    }
    let x = u - threshold;
    threshold + x / (1.0 + x / (1.0 - threshold))
}

/// Snaps a channel this close under `peak` to it: a value the maths meant to
/// be the peak (white after the roll-off) can come out a rounding error
/// below it, which a GPU that rounds toward zero would then store a whole
/// half-float step lower.
const PEAK_SNAP: f32 = 1e-5;

/// Step 2 on one colour in the target's linear RGB, luminance weights
/// `w`: see the module notes.
pub fn gamut_map(c: [f32; 3], w: [f32; 3], peak: f32, threshold: f32) -> [f32; 3] {
    let ach = c[0].max(c[1]).max(c[2]);
    if ach <= 0.0 {
        return [0.0; 3];
    }
    let start = threshold.min(1.0);
    let mut t = c.map(|v| {
        let d = (ach - v) / ach;
        if d > start { ach - compress(d, threshold) * ach } else { v }
    });
    let y = w[0] * t[0] + w[1] * t[1] + w[2] * t[2];
    if y >= peak {
        return [peak; 3];
    }
    let u = (ach - y) / (peak - y);
    if u > start {
        // The largest channel's new value, then the move toward the anchor
        // that gives it.
        let top = y + compress(u, threshold) * (peak - y);
        let a = y * (y / peak);
        let k = (top - a) / (ach - a);
        t = t.map(|v| a + k * (v - a));
    }
    t.map(|v| if v > peak * (1.0 - PEAK_SNAP) { peak } else { v.max(0.0) })
}

/// One pixel of rendered linear Rec. 2020 through steps 1–3.
pub fn output_rgb(c: [f32; 3], s: &OutputSettings) -> [f32; 3] {
    let w = luma(Gamut::Rec2020);
    let y = w[0] * c[0] + w[1] * c[1] + w[2] * c[2];
    let mut c = c;
    if y > s.knee {
        let rolled = rolloff(y, s.knee, s.peak);
        c = c.map(|v| v * (rolled / y));
    }
    let t = apply(&conversion(Gamut::Rec2020, s.target.gamut()), c);
    let t = gamut_map(t, luma(s.target.gamut()), s.peak, s.gamut_threshold);
    t.map(|v| encode(v, s.target.transfer()))
}

/// `v` (0 or more) through `transfer`.
pub fn encode(v: f32, transfer: Transfer) -> f32 {
    match transfer {
        Transfer::Srgb => srgb_encode(v),
        Transfer::Gamma(g) => v.powf(1.0 / g),
        Transfer::Bt709 => bt709_oetf(v),
        Transfer::Linear => v,
        Transfer::Romm => romm_encode(v),
    }
}

/// The inverse of [`encode`].
pub fn decode(e: f32, transfer: Transfer) -> f32 {
    match transfer {
        Transfer::Srgb => crate::colorimetry::srgb_decode(e),
        Transfer::Gamma(g) => e.max(0.0).powf(g),
        Transfer::Bt709 => {
            if e < 4.5 * BT709_BETA {
                e / 4.5
            } else {
                ((e + BT709_ALPHA - 1.0) / BT709_ALPHA).powf(1.0 / 0.45)
            }
        }
        Transfer::Linear => e,
        Transfer::Romm => {
            if e < 16.0 / 512.0 {
                e / 16.0
            } else {
                e.max(0.0).powf(1.8)
            }
        }
    }
}

/// The dither added at pixel (`x`, `y`) with amplitude `dither`.
pub fn dither_at(x: u32, y: u32, dither: f32) -> f32 {
    (crate::finish::hash(x, y, DITHER_SEED) - 0.5) * dither
}

/// The output step on the CPU over a `width`-wide straight-alpha RGBA image
/// of rendered linear Rec. 2020: encoded values for the target, alpha
/// untouched.
pub fn output_reference(rgba: &[f32], width: u32, s: &OutputSettings) -> Vec<f32> {
    output_reference_at(rgba, width, s, None)
}

/// `output_reference` for a document that is `region` of a larger
/// picture: the dither of each pixel's place in the whole.
pub fn output_reference_at(rgba: &[f32], width: u32, s: &OutputSettings, region: Option<crate::tile::Region>) -> Vec<f32> {
    let (ox, oy) = region.map_or((0, 0), |r| (r.x, r.y));
    let mut out = Vec::with_capacity(rgba.len());
    for (i, px) in rgba.chunks_exact(4).enumerate() {
        let e = output_rgb([px[0], px[1], px[2]], s);
        let n = if s.dither > 0.0 { dither_at(ox + i as u32 % width, oy + i as u32 / width, s.dither) } else { 0.0 };
        out.extend_from_slice(&[e[0] + n, e[1] + n, e[2] + n, px[3]]);
    }
    out
}

/// How far past a proof target's boundary a rendered colour must be before
/// the gamut warning marks it, as a fraction of its largest channel in the
/// target: a channel below `−m · max`, or the largest one above `1 + m`.
/// 2⁻⁸. A colour on the boundary is off it only by f32 rounding (about
/// 1e-7). A half-float texture keeps 11 significant bits, so a store moves
/// each Rec. 2020 channel by up to 2⁻¹¹ of itself rounding to nearest and
/// 2⁻¹⁰ toward zero; Rec. 2020 to sRGB has rows whose absolute sums reach
/// 2.32, and every Rec. 2020 channel of a colour inside sRGB is at most its
/// largest sRGB channel, so one store can put an in-gamut colour up to
/// 2.32 · 2⁻¹⁰ ≈ 0.0023 of its largest channel past the boundary (less for
/// Display P3): the margin covers that with room for a second store. A
/// neutral highlight rolled to white has its largest channel 1 within f32
/// rounding. What it lets through moves by under 0.4% of its largest
/// channel in linear light when the output step brings it inside, which
/// does not change how it looks.
pub const GAMUT_WARNING_MARGIN: f32 = 1.0 / 256.0;

/// The gamut warning ignores a colour whose largest channel in the target
/// is under this: the half float's smallest normal value, 2⁻¹⁴. Below it a
/// texture keeps fewer significant bits than the margin assumes, so the
/// relative test would mark rounding noise; such a colour is under a fifth
/// of an 8-bit step on every target, black to the eye.
pub const GAMUT_WARNING_FLOOR: f32 = 1.0 / 16384.0;

/// The gamut warning's colour, linear light: a flat middle grey, encoded
/// 0.5 by the sRGB curve (and so by Display P3's). Out-of-gamut colours are
/// saturated by nature, so a grey reads against them, and it is neither of
/// the clipping warning's red and blue. A grey is the same in every target,
/// so the output step renders it as this grey whatever the screen is.
pub const GAMUT_WARNING_GREY: f32 = 0.214_041_14;

/// Whether the proof gamut `proof` cannot hold the rendered linear Rec. 2020
/// colour `c` (the CPU reference of `develop/gamut_warning.wgsl`). Taken
/// where the output step would map it for an SDR file in `proof`: after the
/// SDR highlight roll-off (knee and peak 1: luminance above white scaled to
/// white), converted to `proof`'s linear RGB; then outside when a channel's
/// distance from the largest one, `(max − c) / max` as [`gamut_map`] measures
/// it, is above `1 + m` (a channel below 0), or the largest channel is above
/// `1 + m` (over white), `m` the [`GAMUT_WARNING_MARGIN`]. A colour whose
/// largest channel is under [`GAMUT_WARNING_FLOOR`] renders black and is
/// never outside. With `proof` Rec. 2020 it is the working space's own
/// gamut, which the engine never proofs against.
pub fn out_of_gamut(c: [f32; 3], proof: Gamut) -> bool {
    out_of_gamut_with(c, &conversion(Gamut::Rec2020, proof))
}

/// [`out_of_gamut`] with Rec. 2020 to the proof's linear RGB, `to_proof`.
fn out_of_gamut_with(c: [f32; 3], to_proof: &[f32; 9]) -> bool {
    let w = luma(Gamut::Rec2020);
    let y = w[0] * c[0] + w[1] * c[1] + w[2] * c[2];
    let mut c = c;
    if y > 1.0 {
        let rolled = rolloff(y, 1.0, 1.0);
        c = c.map(|v| v * (rolled / y));
    }
    let t = apply(to_proof, c);
    let top = t[0].max(t[1]).max(t[2]);
    if top < GAMUT_WARNING_FLOOR {
        return false;
    }
    let limit = 1.0 + GAMUT_WARNING_MARGIN;
    top > limit || t.iter().any(|&v| (top - v) / top > limit)
}

/// The gamut warning on the CPU over straight-alpha RGBA rendered linear
/// Rec. 2020: each pixel [`out_of_gamut`] of `proof` becomes
/// [`GAMUT_WARNING_GREY`], alpha kept; every other pixel is untouched.
pub fn gamut_warning_reference(rgba: &[f32], proof: Gamut) -> Vec<f32> {
    let to_proof = conversion(Gamut::Rec2020, proof);
    let mut out = rgba.to_vec();
    for px in out.chunks_exact_mut(4) {
        if out_of_gamut_with([px[0], px[1], px[2]], &to_proof) {
            px[..3].fill(GAMUT_WARNING_GREY);
        }
    }
    out
}

/// Bins a channel of the HDR histogram has, as the SDR one
/// (`develop_stats::BINS`), so the two can be drawn the same way.
pub const HDR_HISTOGRAM_BINS: usize = 256;

/// The encoded value at the HDR histogram's right end: the peak on the HDR
/// canvas's scale (the sRGB curve continued past 1). Never under 1: the
/// curve at 1 rounds a hair below it in f32.
pub fn hdr_histogram_top(peak: f32) -> f32 {
    srgb_encode(hdr_peak(peak)).max(1.0)
}

/// Where SDR white falls on the HDR histogram's axis, in bins from the
/// left: `255 / srgb_encode(peak)`, 139.7 for a peak of 4. Everything to
/// its right is above white.
pub fn hdr_histogram_white_bin(peak: f32) -> f32 {
    (HDR_HISTOGRAM_BINS - 1) as f32 / hdr_histogram_top(peak)
}

/// The HDR histogram of straight-alpha RGBA f32 pixels rendered for
/// [`OutputTarget::ExtendedSrgb`] with `peak`: 4 × [`HDR_HISTOGRAM_BINS`]
/// counts, red, green, blue, then Rec. 709 luminance of the encoded values,
/// as `develop_stats::histogram_from_rgba8` lays them out. A value `e` goes
/// to bin `round(e / top · 255)`, `top` the peak encoded
/// ([`hdr_histogram_top`]), so the axis runs from black to the peak and
/// white is at [`hdr_histogram_white_bin`]; with a peak of 1 the bins are
/// the SDR histogram's. Values outside are counted at the ends; pixels with
/// no alpha (under half an 8-bit step) are skipped.
pub fn hdr_histogram(pixels: &[f32], peak: f32) -> Vec<u32> {
    let n = HDR_HISTOGRAM_BINS;
    let scale = (n - 1) as f32 / hdr_histogram_top(peak);
    let bin = |e: f32| {
        let b = (e * scale).round();
        if b.is_nan() || b <= 0.0 { 0 } else { (b as usize).min(n - 1) }
    };
    let mut h = vec![0u32; 4 * n];
    for px in pixels.chunks_exact(4) {
        if px[3] < 0.5 / 255.0 {
            continue;
        }
        h[bin(px[0])] += 1;
        h[n + bin(px[1])] += 1;
        h[2 * n + bin(px[2])] += 1;
        h[3 * n + bin(crate::colorimetry::rec709_luma([px[0], px[1], px[2]]))] += 1;
    }
    h
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every code an export takes is one target with one file tag, and an
    /// unknown code is refused.
    #[test]
    fn each_export_code_is_one_target_and_one_file_tag() {
        let want = [
            (OutputTarget::Srgb, ColorSpace::Srgb),
            (OutputTarget::DisplayP3, ColorSpace::DisplayP3),
            (OutputTarget::Rec2020, ColorSpace::Rec2020),
            (OutputTarget::AdobeRgb, ColorSpace::AdobeRgbCompatible),
            (OutputTarget::Romm, ColorSpace::Romm),
        ];
        for (code, pair) in want.into_iter().enumerate() {
            assert_eq!(OutputTarget::export_spaces(code as u8), Ok(pair), "code {code}");
        }
        for code in [5u8, 7, 255] {
            assert!(OutputTarget::export_spaces(code).is_err(), "code {code}");
        }
        for hdr in [OutputTarget::ExtendedSrgb, OutputTarget::ExtendedDisplayP3, OutputTarget::LinearRec2020] {
            assert_eq!(hdr.file_space(), None);
        }
    }

    /// A grey ramp, from deep in the linear toe to white, encoded by the
    /// output step for each file target and decoded through the curve its
    /// file's ICC profile declares (`colorimetry::Transfer::icc_parametric`,
    /// which `export::build_icc_profile` writes), comes back as it went in.
    /// The two curves are written twice (here in f32 for the GPU's twin, in
    /// `colorimetry` in f64 for the profile): this keeps them one curve.
    #[test]
    fn a_ramp_round_trips_through_each_file_s_icc_curve() {
        for code in 0..=4u8 {
            let (target, space) = OutputTarget::export_spaces(code).unwrap();
            let [g, a, b, c, d] = crate::colorimetry::rgb_space(space).transfer.icc_parametric();
            let decode = |e: f64| if e >= d { (a * e + b).powf(g) } else { c * e };
            let settings = OutputSettings::sdr(target, Gamut::Rec2020, false);
            for i in 0..=1000 {
                let v = (i as f32 / 1000.0).powi(2);
                let encoded = output_rgb([v, v, v], &settings);
                for e in encoded {
                    let got = decode(f64::from(e));
                    let err = (got - f64::from(v)).abs();
                    assert!(err <= 2e-6 + 2e-5 * f64::from(v), "{target:?}: {v} encoded {e} decodes to {got}");
                }
            }
        }
    }

    #[test]
    fn the_hdr_histogram_runs_from_black_to_the_peak_with_white_marked() {
        let white = hdr_histogram_white_bin(4.0);
        assert!((white - 139.74).abs() < 0.05, "{white}");
        assert_eq!(hdr_histogram_white_bin(1.0), 255.0);
        let top = hdr_histogram_top(4.0);
        let px = [0.0f32, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0, 1.0, top, top, top, 1.0, 9.0, -1.0, 0.5, 0.0];
        let h = hdr_histogram(&px, 4.0);
        assert_eq!(h.len(), 4 * HDR_HISTOGRAM_BINS);
        assert_eq!((h[0], h[white.round() as usize], h[255]), (1, 1, 1), "red: black, white and the peak");
        assert_eq!(h[3 * 256..].iter().sum::<u32>(), 3, "the transparent pixel is skipped");
        // A peak of 1 bins as the SDR histogram does.
        let sdr = [0.2f32, 0.5, 0.9, 1.0];
        let bytes = sdr.map(|v| (v * 255.0).round() as u8);
        assert_eq!(hdr_histogram(&sdr, 1.0), crate::develop_stats::histogram_from_rgba8(&bytes));
    }
    use crate::working_space::SourceEncoding;
    use crate::colorimetry::srgb_decode;

    fn sdr(target: OutputTarget) -> OutputSettings {
        OutputSettings::sdr(target, Gamut::Rec2020, false)
    }

    #[test]
    fn an_srgb_photo_comes_back_out_as_it_went_in() {
        let s = OutputSettings::sdr(OutputTarget::Srgb, Gamut::Srgb, false);
        assert_eq!(s.gamut_threshold, 1.0);
        for px in [[1.0f32, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0], [1.0, 1.0, 1.0], [0.2, 0.5, 0.9], [0.0, 0.0, 0.0]] {
            let linear = crate::working_space::input_reference(&[px[0], px[1], px[2], 1.0], SourceEncoding::Srgb);
            let out = output_rgb([linear[0], linear[1], linear[2]], &s);
            for (o, p) in out.iter().zip(px) {
                assert!((o - p).abs() < 1e-4, "{px:?} came out {out:?}");
            }
        }
    }

    #[test]
    fn above_white_becomes_white_and_below_white_is_untouched() {
        let s = sdr(OutputTarget::Srgb);
        let white = output_rgb([3.0, 3.0, 3.0], &s);
        assert!(white.iter().all(|v| (v - 1.0).abs() < 1e-5), "{white:?}");
        let grey = output_rgb([0.18, 0.18, 0.18], &s);
        assert!(grey.iter().all(|v| (v - srgb_encode(0.18)).abs() < 1e-5));
        assert_eq!(rolloff(0.7, 0.8, 4.0), 0.7);
        assert!(rolloff(100.0, 0.8, 4.0) < 4.0 && rolloff(1.0, 0.8, 4.0) > 0.98);
    }

    #[test]
    fn colours_well_inside_are_untouched_and_outside_come_inside() {
        let s = sdr(OutputTarget::Srgb);
        let to_2020 = conversion(Gamut::Srgb, Gamut::Rec2020);
        let muted = [0.4f32, 0.3, 0.25];
        let out = output_rgb(apply(&to_2020, muted), &s);
        assert!(out.iter().zip(muted).all(|(o, m)| (srgb_decode(*o) - m).abs() < 1e-5), "{out:?}");
        // Rec. 2020 green is far outside sRGB.
        let green = output_rgb([0.0, 0.5, 0.0], &s);
        assert!(green.iter().all(|v| (0.0..=1.0).contains(v)) && green[1] > green[0] && green[1] > green[2], "{green:?}");
        assert!(green[0] > 0.0 && green[2] > 0.0, "compressed, not clipped to a channel at 0: {green:?}");
    }

    #[test]
    fn brightening_a_colour_never_darkens_its_output() {
        for target in [OutputTarget::Srgb, OutputTarget::DisplayP3, OutputTarget::Rec2020, OutputTarget::AdobeRgb, OutputTarget::Romm] {
            let s = sdr(target);
            let wt = luma(target.gamut());
            for colour in [[1.3f32, 0.9, 0.6], [0.2, 1.0, 0.1], [0.1, 0.2, 1.2], [1.0, 0.0, 0.8], [0.0, 0.5, 0.0], [0.6, 0.6, 0.6]] {
                let mut last = -1.0f32;
                for i in 0..2000 {
                    let k = i as f32 / 1999.0 * 4.0;
                    let out = output_rgb(colour.map(|v| v * k), &s);
                    let lin = out.map(|v| decode(v, target.transfer()));
                    let y: f32 = (0..3).map(|c| wt[c] * lin[c]).sum();
                    assert!(y >= last - 1e-4, "{target:?} {colour:?} at {k}: {last} -> {y}");
                    last = y;
                }
            }
        }
    }

    #[test]
    fn compression_is_continuous_and_monotonic() {
        let mut last = 0.0;
        for i in 0..400 {
            let u = i as f32 * 0.01;
            let v = compress(u, GAMUT_THRESHOLD);
            assert!(v >= last && v < 1.0);
            last = v;
        }
        assert_eq!(compress(0.5, GAMUT_THRESHOLD), 0.5);
        assert_eq!(compress(1.5, 1.0), 1.0);
    }

    #[test]
    fn the_print_targets_use_their_own_curves_and_keep_colours_inside_them() {
        let adobe = sdr(OutputTarget::AdobeRgb);
        let romm = sdr(OutputTarget::Romm);
        assert_eq!((OutputTarget::from_code(3), OutputTarget::from_code(4)), (Ok(OutputTarget::AdobeRgb), Ok(OutputTarget::Romm)));
        assert!(OutputTarget::from_code(5).is_err());
        // A grey: the same value on every channel, through each curve.
        let g = output_rgb([0.18, 0.18, 0.18], &adobe);
        assert!(g.iter().all(|v| (v - 0.18f32.powf(256.0 / 563.0)).abs() < 1e-5), "{g:?}");
        let g = output_rgb([0.18, 0.18, 0.18], &romm);
        assert!(g.iter().all(|v| (v - 0.18f32.powf(1.0 / 1.8)).abs() < 1e-5), "{g:?}");
        // ROMM's toe, and white at 1 on both.
        assert!((output_rgb([0.001, 0.001, 0.001], &romm)[0] - 0.016).abs() < 1e-5);
        for s in [adobe, romm] {
            assert!(output_rgb([1.0, 1.0, 1.0], &s).iter().all(|v| (v - 1.0).abs() < 1e-5));
        }
        // A colour inside the target comes out as itself: decoded and taken
        // back to Rec. 2020 it is the colour that went in. ROMM's matrix
        // adapts D65 to D50 and back.
        for (s, colour) in [(adobe, [0.2f32, 0.5, 0.3]), (romm, [0.6, 0.25, 0.1]), (romm, [0.05, 0.4, 0.7])] {
            let out = output_rgb(colour, &s);
            let lin = out.map(|v| decode(v, s.target.transfer()));
            let back = apply(&conversion(s.target.gamut(), Gamut::Rec2020), lin);
            assert!(back.iter().zip(colour).all(|(a, b)| (a - b).abs() < 1e-5), "{:?}: {colour:?} came back {back:?}", s.target);
        }
        // Rec. 2020's green is outside Adobe RGB and comes inside.
        let green = output_rgb([0.0, 0.5, 0.0], &adobe);
        assert!(green.iter().all(|v| (0.0..=1.0).contains(v)) && green[1] > green[0].max(green[2]), "{green:?}");
        // Neither is an HDR target, and ROMM RGB holds the working space.
        assert!(!OutputTarget::AdobeRgb.is_hdr() && !OutputTarget::Romm.is_hdr());
        assert_eq!(romm.gamut_threshold, 1.0);
        assert_eq!(adobe.gamut_threshold, GAMUT_THRESHOLD);
    }

    #[test]
    fn rec2020_uses_its_own_curve_and_dither_keeps_grey_grey() {
        let s = sdr(OutputTarget::Rec2020);
        let out = output_rgb([0.18, 0.18, 0.18], &s);
        assert!((out[0] - (1.099_296_8 * 0.18f32.powf(0.45) - 0.099_296_8)).abs() < 1e-5);
        // The two pieces of the OETF meet at β.
        assert!((bt709_oetf(BT709_BETA - 1e-7) - bt709_oetf(BT709_BETA)).abs() < 1e-5);
        let dithered = OutputSettings { dither: DITHER_8BIT, ..s };
        let img = output_reference(&[0.3, 0.3, 0.3, 1.0, 0.3, 0.3, 0.3, 1.0], 2, &dithered);
        assert_eq!(img[0], img[1]);
        assert_eq!(img[1], img[2]);
        assert!((img[0] - out[0]).abs() > 0.0 || (img[4] - out[0]).abs() > 0.0);
        assert!(img.iter().zip(output_reference(&[0.3, 0.3, 0.3, 1.0, 0.3, 0.3, 0.3, 1.0], 2, &s)).all(|(a, b)| (a - b).abs() <= DITHER_8BIT / 2.0 + 1e-6));
    }

    const HDR_TARGETS: [OutputTarget; 3] = [OutputTarget::ExtendedSrgb, OutputTarget::ExtendedDisplayP3, OutputTarget::LinearRec2020];

    /// The SDR target an HDR one shares its primaries with.
    fn sdr_twin(target: OutputTarget) -> OutputTarget {
        match target {
            OutputTarget::ExtendedSrgb => OutputTarget::Srgb,
            OutputTarget::ExtendedDisplayP3 => OutputTarget::DisplayP3,
            _ => OutputTarget::Rec2020,
        }
    }

    /// Linear light in the target's primaries.
    fn linear(e: [f32; 3], target: OutputTarget) -> [f32; 3] {
        e.map(|v| decode(v, target.transfer()))
    }

    #[test]
    fn hdr_settings_roll_off_from_white_to_the_peak() {
        let s = OutputSettings::hdr(OutputTarget::ExtendedDisplayP3, Gamut::Rec2020, DEFAULT_HDR_PEAK);
        assert_eq!((s.peak, s.knee, s.dither), (4.0, 1.0, 0.0));
        assert_eq!(s.gamut_threshold, GAMUT_THRESHOLD);
        assert_eq!(OutputSettings::hdr(OutputTarget::LinearRec2020, Gamut::Rec2020, 0.5).peak, 1.0);
        assert_eq!(OutputSettings::hdr(OutputTarget::LinearRec2020, Gamut::Rec2020, f32::NAN).peak, DEFAULT_HDR_PEAK);
        assert_eq!(OutputSettings::hdr(OutputTarget::LinearRec2020, Gamut::Rec2020, 1e9).peak, MAX_HDR_PEAK);
        assert!(HDR_TARGETS.iter().all(|t| t.is_hdr()));
        assert!(![OutputTarget::Srgb, OutputTarget::DisplayP3, OutputTarget::Rec2020].iter().any(|t| t.is_hdr()));
        // The HDR canvas holds the sRGB curve continued past 1.
        let top = output_rgb([16.0, 16.0, 16.0], &OutputSettings::hdr(OutputTarget::ExtendedSrgb, Gamut::Rec2020, 4.0));
        assert!(top[0] > 1.5 && top[0] < srgb_encode(4.0), "{top:?}");
    }

    #[test]
    fn a_grey_is_the_same_in_hdr_up_to_white_and_rises_to_the_peak_above_it() {
        for target in HDR_TARGETS {
            let hdr = OutputSettings::hdr(target, Gamut::Rec2020, 4.0);
            let sdr = OutputSettings::sdr(sdr_twin(target), Gamut::Rec2020, false);
            let mut last = -1.0f32;
            for i in 0..=4000 {
                let l = i as f32 / 4000.0 * 16.0;
                let h = output_rgb([l, l, l], &hdr);
                // Grey to within the conversion matrix's rounding.
                let spread = h[0].max(h[1]).max(h[2]) - h[0].min(h[1]).min(h[2]);
                assert!(spread <= 1e-5 * h[0].max(1.0), "{target:?}: grey {l} came out {h:?}");
                let y = linear(h, target)[0];
                if l <= 1.0 {
                    // Equal in linear light (the file target is linear, its
                    // SDR twin encoded); bit for bit on the canvas targets,
                    // which share the SDR ones' curve.
                    let d = output_rgb([l, l, l], &sdr);
                    if target.transfer() == sdr.target.transfer() {
                        assert_eq!(h, d, "{target:?}: grey {l}");
                    }
                    let (hl, dl) = (linear(h, target), linear(d, sdr.target));
                    assert!(hl.iter().zip(dl).all(|(a, b)| (a - b).abs() <= 1e-5 * b.max(1e-3)), "{target:?}: grey {l}: HDR {hl:?}, SDR {dl:?}");
                } else {
                    assert!(y > 1.0, "{target:?}: grey {l} is {y}, not above white");
                }
                assert!(y <= 4.0, "{target:?}: grey {l} is {y}, above the peak");
                assert!(y >= last, "{target:?}: grey falls at {l}: {last} -> {y}");
                // No jump: the curve's slope is at most 1.
                assert!(last < 0.0 || y - last <= 16.0 / 4000.0 + 1e-4, "{target:?}: grey jumps at {l}: {last} -> {y}");
                last = y;
            }
        }
    }

    #[test]
    fn a_saturated_highlight_keeps_its_hue_up_to_the_peak() {
        // Hue as the direction of a colour's offset from its own grey, c − Y,
        // in the target's linear RGB: the roll-off scales c, and the move
        // toward the anchor scales c − Y, so the direction stays. A P3 orange
        // and a Rec. 2020 one, both inside their target.
        for (target, colour) in [(OutputTarget::ExtendedDisplayP3, [1.0f32, 0.45, 0.1]), (OutputTarget::LinearRec2020, [0.9, 0.3, 0.05])] {
            let s = OutputSettings::hdr(target, Gamut::Rec2020, 4.0);
            let to_2020 = conversion(target.gamut(), Gamut::Rec2020);
            let w = luma(target.gamut());
            let offset = |c: [f32; 3]| {
                let y = w[0] * c[0] + w[1] * c[1] + w[2] * c[2];
                let d = c.map(|v| v - y);
                let n = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
                d.map(|v| v / n)
            };
            let base = offset(colour);
            for i in 1..=400 {
                let k = i as f32 / 400.0 * 8.0;
                let out = linear(output_rgb(apply(&to_2020, colour.map(|v| v * k)), &s), target);
                assert!(out.iter().all(|&v| v <= 4.0 + 1e-4), "{target:?} at {k}: {out:?}");
                let o = offset(out);
                let cos = base[0] * o[0] + base[1] * o[1] + base[2] * o[2];
                assert!(cos > 0.9999, "{target:?} at {k}: hue turned by {:.3} degrees ({out:?})", cos.min(1.0).acos().to_degrees());
            }
        }
    }

    #[test]
    fn hdr_and_sdr_agree_where_the_sdr_ceiling_does_not_act() {
        // Colours under white whose largest channel stays under the SDR
        // gamut mapping's start are the same in both; a bright saturated one
        // under white is paled by SDR and kept by HDR.
        let hdr = OutputSettings::hdr(OutputTarget::ExtendedDisplayP3, Gamut::Rec2020, 4.0);
        let sdr = OutputSettings::sdr(OutputTarget::DisplayP3, Gamut::Rec2020, false);
        let to_2020 = conversion(Gamut::DisplayP3, Gamut::Rec2020);
        for c in [[0.4f32, 0.3, 0.25], [0.8, 0.2, 0.1], [0.1, 0.5, 0.9], [0.05, 0.05, 0.05]] {
            let (h, d) = (output_rgb(apply(&to_2020, c), &hdr), output_rgb(apply(&to_2020, c), &sdr));
            assert!(h.iter().zip(d).all(|(a, b)| (a - b).abs() <= 1e-6), "{c:?}: HDR {h:?}, SDR {d:?}");
        }
        let orange = apply(&to_2020, [1.3f32, 0.5, 0.1]);
        let h = linear(output_rgb(orange, &hdr), OutputTarget::ExtendedDisplayP3);
        let d = linear(output_rgb(orange, &sdr), OutputTarget::DisplayP3);
        assert!(h[0] > 1.25 && d[0] <= 1.0, "HDR {h:?}, SDR {d:?}");
    }

    /// `v` stored in a half-float texture, to nearest or toward zero.
    fn half(v: f32, toward_zero: bool) -> f32 {
        use crate::half::{f16_to_f32, f32_to_f16};
        let bits = f32_to_f16(v);
        let nearest = f16_to_f32(bits);
        if toward_zero && nearest.abs() > v.abs() {
            f16_to_f32(bits - 1)
        } else {
            nearest
        }
    }

    /// Every 8-bit colour of a lattice (every value on the cube's edges,
    /// where the boundary is, and a coarse grid inside), decoded from
    /// `gamut`'s encoding into the working space.
    fn encoded_lattice(gamut: Gamut) -> Vec<[f32; 3]> {
        let to_2020 = conversion(gamut, Gamut::Rec2020);
        let mut v = Vec::new();
        let grid: Vec<u8> = (0..=255u8).step_by(15).chain([1, 2, 3, 254]).collect();
        for &a in &grid {
            for &b in &grid {
                for &c in &grid {
                    v.push([a, b, c]);
                }
            }
        }
        for k in 0..=255u8 {
            for (a, b) in [(0, 0), (0, 255), (255, 0), (255, 255)] {
                v.extend([[k, a, b], [a, k, b], [a, b, k]]);
            }
        }
        v.into_iter().map(|e| apply(&to_2020, e.map(|x| srgb_decode(f32::from(x) / 255.0)))).collect()
    }

    #[test]
    fn the_gamut_warning_grey_is_middle_grey_encoded() {
        assert!((srgb_encode(GAMUT_WARNING_GREY) - 0.5).abs() < 1e-6);
        assert!((srgb_decode(0.5) - GAMUT_WARNING_GREY).abs() < 1e-7);
    }

    #[test]
    fn colours_on_the_boundary_and_inside_after_half_rounding_are_not_marked() {
        for proof in [Gamut::Srgb, Gamut::DisplayP3] {
            // Each corner of the proof's cube, exactly: on its boundary.
            let to_2020 = conversion(proof, Gamut::Rec2020);
            for corner in 0..8u32 {
                let c = [corner & 1, corner >> 1 & 1, corner >> 2 & 1].map(|b| b as f32);
                for k in [1.0f32, 0.5, 0.01, 1e-4] {
                    let r = apply(&to_2020, c.map(|v| v * k));
                    assert!(!out_of_gamut(r, proof), "{proof:?}: corner {c:?} at {k}");
                }
            }
            // A photo encoded in the proof's space (an sRGB JPEG under an
            // sRGB proof), stored as half floats either way a GPU rounds.
            for (i, r) in encoded_lattice(proof).into_iter().enumerate() {
                for toward_zero in [false, true] {
                    let h = r.map(|v| half(v, toward_zero));
                    assert!(!out_of_gamut(h, proof), "{proof:?}: colour {i} {r:?} as halves {h:?} (toward zero {toward_zero})");
                }
            }
            // A Display P3 photo is inside a Display P3 proof whatever it holds.
            if proof == Gamut::DisplayP3 {
                for r in encoded_lattice(Gamut::Srgb) {
                    assert!(!out_of_gamut(r.map(|v| half(v, true)), proof));
                }
            }
        }
    }

    #[test]
    fn a_neutral_highlight_rolled_to_white_and_black_are_not_marked() {
        for proof in [Gamut::Srgb, Gamut::DisplayP3] {
            for i in 0..=2000 {
                let l = i as f32 / 2000.0 * 64.0;
                assert!(!out_of_gamut([l, l, l], proof), "{proof:?}: grey {l}");
                let h = half(l, true);
                assert!(!out_of_gamut([h, h, h], proof), "{proof:?}: grey {h} as a half");
            }
            assert!(!out_of_gamut([0.0; 3], proof));
            assert!(!out_of_gamut([-0.2, -0.1, -0.3], proof), "no positive channel renders black");
            assert!(!out_of_gamut([1e-5, -1e-5, 0.0], proof), "under the floor");
            assert!(!out_of_gamut([f32::NAN; 3], proof));
        }
    }

    #[test]
    fn saturated_colours_outside_the_proof_are_marked() {
        // Rec. 2020's green is outside both.
        for k in [0.05f32, 0.5, 1.0, 3.0] {
            assert!(out_of_gamut([0.0, k, 0.0], Gamut::Srgb), "green at {k}");
            assert!(out_of_gamut([0.0, k, 0.0], Gamut::DisplayP3), "green at {k}");
        }
        // Display P3's primaries are outside sRGB and on a Display P3 proof's boundary.
        let p3 = conversion(Gamut::DisplayP3, Gamut::Rec2020);
        for primary in [[1.0f32, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.8, 0.0], [0.6, 0.0, 0.0]] {
            let r = apply(&p3, primary);
            assert!(out_of_gamut(r, Gamut::Srgb), "P3 {primary:?} under sRGB");
            assert!(!out_of_gamut(r, Gamut::DisplayP3), "P3 {primary:?} under P3");
        }
        // A bright orange inside sRGB's hue range whose largest channel is
        // over white though its luminance is not: the SDR file pales it.
        let orange = apply(&conversion(Gamut::Srgb, Gamut::Rec2020), [1.3, 0.5, 0.1]);
        assert!(out_of_gamut(orange, Gamut::Srgb));
        // Just past the margin and just inside it.
        let srgb = conversion(Gamut::Srgb, Gamut::Rec2020);
        let m = GAMUT_WARNING_MARGIN;
        assert!(out_of_gamut(apply(&srgb, [0.8, -0.8 * m * 1.1, 0.2]), Gamut::Srgb));
        assert!(!out_of_gamut(apply(&srgb, [0.8, -0.8 * m * 0.9, 0.2]), Gamut::Srgb));
        assert!(out_of_gamut(apply(&srgb, [1.0 + m * 1.1, 0.3, 0.2]), Gamut::Srgb));
        assert!(!out_of_gamut(apply(&srgb, [1.0 + m * 0.5, 0.3, 0.2]), Gamut::Srgb));
    }

    #[test]
    fn the_gamut_warning_reference_greys_what_is_outside_and_keeps_the_rest() {
        let img = [0.0f32, 0.5, 0.0, 0.25, 0.18, 0.18, 0.18, 1.0, 0.3, 0.2, 0.1, 0.0];
        let out = gamut_warning_reference(&img, Gamut::Srgb);
        let g = GAMUT_WARNING_GREY;
        assert_eq!(out, [g, g, g, 0.25, 0.18, 0.18, 0.18, 1.0, 0.3, 0.2, 0.1, 0.0]);
        assert_eq!(gamut_warning_reference(&img[4..], Gamut::DisplayP3), img[4..]);
    }
}
