//! Defringe: purple and green fringes taken out near strong edges (stage
//! 2f of the develop chain, `engine/src/develop/mod.rs`). The CPU reference
//! of `engine/src/gpu/shaders/develop/defringe_guide.wgsl`,
//! `defringe_window.wgsl` and `defringe_apply.wgsl`; change each function
//! and its shader together. `engine/src/develop/defringe.rs` drives the
//! passes.
//!
//! # What it is for
//!
//! A lens brings each wavelength to focus at a slightly different distance
//! (longitudinal, or axial, chromatic aberration). In front of the plane of
//! focus the blue and red ends of the spectrum are blurred more than green,
//! which leaves a purple (or blue) rim on the dark side of a bright edge;
//! behind it, a green one. Unlike the lateral aberration the lens pass
//! corrects (stage 1L's "Color fringes", each plane scaled about the
//! centre), these fringes are anywhere in the frame and point every way, so
//! no warp removes them: they can only be found by what they look like and
//! where they are, and their colour taken out.
//!
//! # The method
//!
//! On scene linear Rec. 2020, after noise reduction (2n) and before haze
//! (2h) and the tone pass, so hues are the photo's own before any creative
//! colour, and the edge test sees the data with its noise reduced. Per
//! pixel, with `R` the edge reach and `Rs = SHARE_SCALE · R` the share's
//! (both [`EDGE_REACH`] full-resolution pixels and its multiple, times the
//! pixel scale, as the other detail stages scale their radii):
//!
//! 1. **The guide** (`guide_pass`): the log luminance `log2(max(Y, 0) +
//!    LOG_FLOOR)` and, for each of the two bands, the pixel's *fringe
//!    weight*: how far its OkLCh hue is inside the band's range (1 inside,
//!    falling to 0 over [`HUE_FEATHER`] degrees across each end, measured on
//!    the hue circle by the cosine of the angle to the band's centre, so no
//!    arctangent is taken), times a chroma gate on its relative chroma
//!    `C / max(L, L_FLOOR)` (from [`SAT_LO`] to [`SAT_HI`]), so greys and
//!    near-neutral noise are never fringe. A band at amount 0 weighs 0.
//! 2. **The windows** (`window_pass`, across then down): the largest and
//!    smallest log luminance within `R` (a square), and each band's mean
//!    fringe weight within `Rs` (a box), the band's *share*.
//! 3. **The edge**: the window's contrast in stops, `max − min`, through
//!    `smoothstep(EDGE_LO, EDGE_HI, ·)`. A fringe needs a strong edge within
//!    a few pixels; a purple flower against its leaves, a stop or two apart,
//!    is not one. The log luminance makes the test the same at any exposure,
//!    and its floor keeps noise in the deep shadows from reading as stops.
//! 4. **Protection by share**: a fringe is a thin rim, so within `Rs` it
//!    covers a small part of the box (a band `R` wide along a straight edge
//!    covers about `1 / (2 · SHARE_SCALE)` of it); an object of that hue
//!    covers much more of the box round its own rim. Each band's weight is
//!    scaled by `1 − smoothstep(SHARE_LO, SHARE_HI, share)`, so a purple
//!    flower against a bright sky keeps its colour.
//! 5. **The correction** (`apply_pass`): `k = edge · clamp(Σ amount ·
//!    weight · protection, 0, 1)` over the two bands. Where `k` is 0 the
//!    pixel is returned as it is, bit for bit. Otherwise its OkLab `a, b`
//!    move toward a target by `k`, its lightness `L` kept: the target is the
//!    colour of its neighbourhood that is not fringe, [`PULL`] of the
//!    weighted mean relative chroma `ab / max(L, L_FLOOR)` of 16 taps (eight
//!    directions at `R` and `2R`), each weighted by `1 −` its own largest
//!    fringe weight, at the pixel's own lightness, with confidence growing
//!    with the taps' total weight up to [`NEIGHBOUR_FULL`], and never more
//!    chroma than the pixel had. With no non-fringe neighbour the target is
//!    grey: the fringe is desaturated.
//!
//! This follows the published approach of detecting colour fringes as
//! chroma near strong luminance transitions and replacing it from the
//! surroundings (S.-W. Chung, B.-K. Kim and W.-J. Song, "Removing chromatic
//! aberration by digital image processing", Optical Engineering 49(6), 2010;
//! S. B. Kang, "Automatic removal of chromatic aberration from a single
//! image", CVPR 2007), with its own edge test (contrast in stops within a
//! reach, not a gradient threshold), hue ranges in OkLCh (B. Ottosson,
//! "A perceptual color space for image processing", 2020) and the
//! protection by share, which is ours.
//!
//! Every read is at an integer texel, clamped to the image, and nothing
//! depends on a pixel's place, so a tile with [`reach`] pixels of apron
//! equals the whole bit for bit.

use crate::look::{from_oklab, oklab_matrices, to_oklab, OkLabMatrices};
use crate::working_space::{luma, Gamut};

/// Floats `setDevelopDefringe` takes: purple amount (0..100), hue (OkLCh
/// degrees, the range's centre) and width (degrees), then green's three,
/// then the pixel scale (working width / full width).
pub const VALUES_LEN: usize = 7;

/// Each band's hue centre, its range in OkLCh degrees: purple and blue
/// fringes, and green and cyan ones. The app's sliders keep to these.
pub const PURPLE_HUES: (f32, f32) = (240.0, 360.0);
pub const GREEN_HUES: (f32, f32) = (90.0, 210.0);
/// A band's width, degrees.
pub const WIDTHS: (f32, f32) = (10.0, 120.0);

/// How near a strong edge a fringe is looked for, in full-resolution
/// pixels: the window of the edge test, and the taps' first ring.
pub const EDGE_REACH: f32 = 5.0;
/// The most the edge reach is, in working pixels.
pub const MAX_EDGE_RADIUS: u32 = 8;
/// The share's box, in edge reaches.
pub const SHARE_SCALE: u32 = 3;
/// What log luminance adds to `Y` before the logarithm (scene units;
/// middle grey is 0.18), so black is finite and noise far below it is not
/// read as stops of contrast.
pub const LOG_FLOOR: f32 = 1.0 / 128.0;
/// The edge test: contrast within the reach, in stops, where it starts and
/// where it is whole.
pub const EDGE_LO: f32 = 1.5;
pub const EDGE_HI: f32 = 3.0;
/// The chroma gate, on relative chroma `C / max(L, L_FLOOR)`.
pub const SAT_LO: f32 = 0.04;
pub const SAT_HI: f32 = 0.10;
/// The least lightness relative chroma divides by.
pub const L_FLOOR: f32 = 0.05;
/// How soft a band's ends are, degrees, across each end.
pub const HUE_FEATHER: f32 = 20.0;
/// Protection by share: where a band's mean weight within the share's box
/// starts to hold the correction back, and where it stops it.
pub const SHARE_LO: f32 = 0.3;
pub const SHARE_HI: f32 = 0.5;
/// How much of the neighbourhood's colour the target takes (the rest is
/// grey).
pub const PULL: f32 = 0.75;
/// The taps' total weight at which the neighbourhood's colour is trusted
/// fully.
pub const NEIGHBOUR_FULL: f32 = 4.0;
/// The taps' directions; each at the edge reach and at twice it.
pub const TAP_DIRECTIONS: [[i32; 2]; 8] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

/// One band: its amount (0..1), its hue range's centre and half-width.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Band {
    pub amount: f32,
    pub hue: f32,
    pub width: f32,
}

impl Band {
    /// What the shaders take: the amount, and the cosines of the angle to
    /// the centre where the window is 0 (outer) and 1 (inner).
    pub fn uniform(&self) -> [f32; 4] {
        let half = self.width / 2.0;
        let outer = (half + HUE_FEATHER / 2.0).min(180.0).to_radians().cos();
        let inner = (half - HUE_FEATHER / 2.0).max(0.0).to_radians().cos();
        // The shader's smoothstep needs them apart.
        let inner = inner.max(outer + 1e-4);
        [self.amount, outer, inner, 0.0]
    }

    /// The centre's direction in OkLab's `a, b`.
    pub fn direction(&self) -> [f32; 2] {
        let r = self.hue.to_radians();
        [r.cos(), r.sin()]
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DefringeSettings {
    pub purple: Band,
    pub green: Band,
    pub pixel_scale: f32,
}

impl DefringeSettings {
    /// From `setDevelopDefringe`'s floats; amounts held to 0..100, hues to
    /// their band's range, widths to [`WIDTHS`], the pixel scale to
    /// 0.001..1.
    pub fn from_values(v: &[f32]) -> Result<Self, String> {
        if v.len() != VALUES_LEN {
            return Err(format!("Defringe takes {VALUES_LEN} values, not {}", v.len()));
        }
        if v.iter().any(|x| !x.is_finite()) {
            return Err("Defringe values must be finite".to_string());
        }
        let band = |amount: f32, hue: f32, width: f32, hues: (f32, f32)| Band {
            amount: amount.clamp(0.0, 100.0) / 100.0,
            hue: hue.clamp(hues.0, hues.1),
            width: width.clamp(WIDTHS.0, WIDTHS.1),
        };
        Ok(Self {
            purple: band(v[0], v[1], v[2], PURPLE_HUES),
            green: band(v[3], v[4], v[5], GREEN_HUES),
            pixel_scale: v[6].clamp(1e-3, 1.0),
        })
    }

    /// Whether the stage does anything: either amount above 0.
    pub fn draws(&self) -> bool {
        self.purple.amount > 0.0 || self.green.amount > 0.0
    }

    /// The edge reach in working pixels: at least 1, at most
    /// [`MAX_EDGE_RADIUS`].
    pub fn edge_radius(&self) -> u32 {
        ((EDGE_REACH * self.pixel_scale).round() as u32).clamp(1, MAX_EDGE_RADIUS)
    }

    /// The share's box radius in working pixels.
    pub fn share_radius(&self) -> u32 {
        SHARE_SCALE * self.edge_radius()
    }
}

/// The pixels round a pixel the stage reads, through its windows and taps:
/// what a tile's apron needs for it. 0 when it does not draw.
pub fn reach(s: &DefringeSettings) -> u32 {
    if s.draws() { s.share_radius().max(2 * s.edge_radius()) } else { 0 }
}

fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// A pixel's fringe weight in `band` (0 when its amount is 0), from its
/// OkLab colour.
pub fn band_weight(band: &Band, lab: [f32; 3]) -> f32 {
    if band.amount <= 0.0 {
        return 0.0;
    }
    let c = (lab[1] * lab[1] + lab[2] * lab[2]).sqrt();
    if c <= 1e-6 {
        return 0.0;
    }
    let rel = c / lab[0].max(L_FLOOR);
    let gate = smoothstep(SAT_LO, SAT_HI, rel);
    let d = band.direction();
    let cos = (lab[1] * d[0] + lab[2] * d[1]) / c;
    let u = band.uniform();
    gate * smoothstep(u[1], u[2], cos)
}

fn load(img: &[f32], w: usize, h: usize, x: i64, y: i64) -> [f32; 4] {
    let x = x.clamp(0, w as i64 - 1) as usize;
    let y = y.clamp(0, h as i64 - 1) as usize;
    let i = (y * w + x) * 4;
    [img[i], img[i + 1], img[i + 2], img[i + 3]]
}

/// Pass 1 (`defringe_guide.wgsl`): `(v, v, purple weight, green weight)`
/// per pixel, `v = log2(max(Y, 0) + LOG_FLOOR)` twice so the windows read
/// it as their own largest and smallest.
pub fn guide_pass(img: &[f32], s: &DefringeSettings) -> Vec<f32> {
    let m = oklab_matrices();
    let l = luma(Gamut::Rec2020);
    img.chunks_exact(4)
        .flat_map(|p| {
            let rgb = [p[0], p[1], p[2]];
            let y = rgb[0] * l[0] + rgb[1] * l[1] + rgb[2] * l[2];
            let lab = to_oklab(&m, rgb);
            let v = (y.max(0.0) + LOG_FLOOR).log2();
            [v, v, band_weight(&s.purple, lab), band_weight(&s.green, lab)]
        })
        .collect()
}

/// Pass 2 (`defringe_window.wgsl`), once across (`horizontal`) and once
/// down: of `t` = (largest, smallest, purple, green), the largest of the
/// first and smallest of the second within the edge reach, and the mean of
/// the last two within the share's. Across, it reads the guide.
pub fn window_pass(t: &[f32], w: usize, h: usize, s: &DefringeSettings, horizontal: bool) -> Vec<f32> {
    let r = s.edge_radius() as i64;
    let rs = s.share_radius() as i64;
    let n = (2 * rs + 1) as f32;
    let mut out = vec![0.0f32; w * h * 4];
    for y in 0..h as i64 {
        for x in 0..w as i64 {
            let (mut hi, mut lo, mut sp, mut sg) = (f32::NEG_INFINITY, f32::INFINITY, 0.0f32, 0.0f32);
            for d in -rs..=rs {
                let q = if horizontal { load(t, w, h, x + d, y) } else { load(t, w, h, x, y + d) };
                if d.abs() <= r {
                    hi = hi.max(q[0]);
                    lo = lo.min(q[1]);
                }
                sp += q[2];
                sg += q[3];
            }
            let i = (y as usize * w + x as usize) * 4;
            out[i..i + 4].copy_from_slice(&[hi, lo, sp / n, sg / n]);
        }
    }
    out
}

/// The correction's strength at a pixel: the edge, times each band's
/// amount, weight and protection by share, held to 0..1.
pub fn strength(s: &DefringeSettings, window: [f32; 4], weights: [f32; 2]) -> f32 {
    let edge = smoothstep(EDGE_LO, EDGE_HI, window[0] - window[1]);
    let protect = |share: f32| 1.0 - smoothstep(SHARE_LO, SHARE_HI, share);
    let bands = s.purple.amount * weights[0] * protect(window[2]) + s.green.amount * weights[1] * protect(window[3]);
    edge * bands.clamp(0.0, 1.0)
}

/// Pass 3 (`defringe_apply.wgsl`): the source corrected, from the windows
/// (after both directions). The pixel's and the taps' fringe weights are
/// worked out again from the source, at full precision, so the guide's
/// texture is free for the window down.
pub fn apply_pass(img: &[f32], windows: &[f32], w: usize, h: usize, s: &DefringeSettings) -> Vec<f32> {
    let m = oklab_matrices();
    let r = s.edge_radius() as i64;
    let mut out = img.to_vec();
    for y in 0..h as i64 {
        for x in 0..w as i64 {
            let i = (y as usize * w + x as usize) * 4;
            let lab = to_oklab(&m, [img[i], img[i + 1], img[i + 2]]);
            let g = [band_weight(&s.purple, lab), band_weight(&s.green, lab)];
            let k = strength(s, [windows[i], windows[i + 1], windows[i + 2], windows[i + 3]], g);
            if k <= 0.0 {
                continue;
            }
            let mut acc = [0.0f32; 2];
            let mut total = 0.0f32;
            for ring in 1..=2 {
                for d in TAP_DIRECTIONS {
                    let (qx, qy) = (x + d[0] as i64 * r * ring, y + d[1] as i64 * r * ring);
                    let q = load(img, w, h, qx, qy);
                    let lq = to_oklab(&m, [q[0], q[1], q[2]]);
                    let nw = 1.0 - band_weight(&s.purple, lq).max(band_weight(&s.green, lq));
                    let inv = 1.0 / lq[0].max(L_FLOOR);
                    acc[0] += nw * lq[1] * inv;
                    acc[1] += nw * lq[2] * inv;
                    total += nw;
                }
            }
            let target = neighbour_target(&lab, acc, total);
            let a = lab[1] + (target[0] - lab[1]) * k;
            let b = lab[2] + (target[1] - lab[2]) * k;
            let rgb = from_oklab(&m, [lab[0], a, b]);
            out[i..i + 3].copy_from_slice(&rgb);
        }
    }
    out
}

/// The colour a fringe pixel moves toward: [`PULL`] of the neighbourhood's
/// mean relative chroma at the pixel's lightness, trusted as the taps'
/// weight grows, never more chroma than the pixel's own.
pub fn neighbour_target(lab: &[f32; 3], acc: [f32; 2], total: f32) -> [f32; 2] {
    if total <= 0.0 {
        return [0.0, 0.0];
    }
    let conf = smoothstep(0.0, NEIGHBOUR_FULL, total);
    let scale = PULL * conf * lab[0].max(L_FLOOR) / total;
    let t = [acc[0] * scale, acc[1] * scale];
    let tc = (t[0] * t[0] + t[1] * t[1]).sqrt();
    let c = (lab[1] * lab[1] + lab[2] * lab[2]).sqrt();
    if tc > c && tc > 0.0 {
        let f = c / tc;
        [t[0] * f, t[1] * f]
    } else {
        t
    }
}

/// The stage on the CPU (straight RGBA f32, `w`×`h`, linear Rec. 2020),
/// each intermediate image passed to `store` as it is made (the guide, the
/// window across, the window down), so a test can round it as the GPU's
/// half-float textures do. With nothing to do the image comes back as it is.
pub fn defringe_reference_stored(img: &[f32], w: usize, h: usize, s: &DefringeSettings, store: &mut dyn FnMut(&mut [f32])) -> Vec<f32> {
    if !s.draws() || w == 0 || h == 0 {
        return img.to_vec();
    }
    let mut guide = guide_pass(img, s);
    store(&mut guide);
    let mut across = window_pass(&guide, w, h, s, true);
    store(&mut across);
    let mut down = window_pass(&across, w, h, s, false);
    store(&mut down);
    apply_pass(img, &down, w, h, s)
}

/// [`defringe_reference_stored`] with nothing rounded.
pub fn defringe_reference(img: &[f32], w: usize, h: usize, s: &DefringeSettings) -> Vec<f32> {
    defringe_reference_stored(img, w, h, s, &mut |_| {})
}

/// OkLab of a linear Rec. 2020 colour, for measurements.
pub fn oklab(m: &OkLabMatrices, rgb: [f32; 3]) -> [f32; 3] {
    to_oklab(m, rgb)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The app's defaults: purple at 310° ± 30, green at 150° ± 25.
    fn settings(purple: f32, green: f32) -> DefringeSettings {
        DefringeSettings::from_values(&[purple, 310.0, 60.0, green, 150.0, 50.0, 1.0]).unwrap()
    }

    fn gaussian_blur_row(v: &[f32], sigma: f32) -> Vec<f32> {
        if sigma <= 0.0 {
            return v.to_vec();
        }
        let r = (3.0 * sigma).ceil() as i64;
        let k: Vec<f32> = (-r..=r).map(|d| (-(d * d) as f32 / (2.0 * sigma * sigma)).exp()).collect();
        let sum: f32 = k.iter().sum();
        (0..v.len() as i64)
            .map(|x| (-r..=r).map(|d| v[(x + d).clamp(0, v.len() as i64 - 1) as usize] * k[(d + r) as usize]).sum::<f32>() / sum)
            .collect()
    }

    /// A bright, backlit edge (sky at `bright`, a dark branch at `dark`,
    /// both neutral) along x = w/2, with axial aberration: red, green and
    /// blue blurred by `sigma` each (blue most, as in front of the plane of
    /// focus, gives a purple rim on the dark side and a green one on the
    /// bright). Columns only, repeated down `h` rows. Returns the picture
    /// and the sharp one.
    fn fringed_edge(w: usize, h: usize, bright: f32, dark: f32, sigma: [f32; 3]) -> (Vec<f32>, Vec<f32>) {
        let row: Vec<f32> = (0..w).map(|x| if x < w / 2 { bright } else { dark }).collect();
        let planes = sigma.map(|s| gaussian_blur_row(&row, s));
        let mut img = Vec::with_capacity(w * h * 4);
        let mut sharp = Vec::with_capacity(w * h * 4);
        for _ in 0..h {
            for x in 0..w {
                img.extend_from_slice(&[planes[0][x], planes[1][x], planes[2][x], 1.0]);
                sharp.extend_from_slice(&[row[x], row[x], row[x], 1.0]);
            }
        }
        (img, sharp)
    }

    /// The aberration of the tests: blue spread most, red less, green
    /// least.
    const AXIAL: [f32; 3] = [1.6, 0.6, 2.5];

    /// Sum of OkLab chroma over the picture: what a fringe adds to a
    /// neutral edge.
    fn chroma_energy(img: &[f32]) -> f32 {
        let m = oklab_matrices();
        img.chunks_exact(4)
            .map(|p| {
                let lab = to_oklab(&m, [p[0], p[1], p[2]]);
                (lab[1] * lab[1] + lab[2] * lab[2]).sqrt()
            })
            .sum()
    }

    #[test]
    fn values_are_checked_and_held() {
        assert!(DefringeSettings::from_values(&[0.0; 6]).is_err());
        assert!(DefringeSettings::from_values(&[f32::NAN, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0]).is_err());
        let s = DefringeSettings::from_values(&[150.0, 0.0, 500.0, -3.0, 400.0, 0.0, 9.0]).unwrap();
        assert_eq!(s.purple, Band { amount: 1.0, hue: PURPLE_HUES.0, width: WIDTHS.1 });
        assert_eq!(s.green, Band { amount: 0.0, hue: GREEN_HUES.1, width: WIDTHS.0 });
        assert_eq!(s.pixel_scale, 1.0);
        assert!(s.draws());
        assert!(!settings(0.0, 0.0).draws());
        assert_eq!(reach(&settings(0.0, 0.0)), 0);
    }

    #[test]
    fn radii_scale_with_the_photo() {
        let at = |scale: f32| DefringeSettings::from_values(&[50.0, 310.0, 60.0, 0.0, 150.0, 50.0, scale]).unwrap();
        assert_eq!(at(1.0).edge_radius(), 5);
        assert_eq!(at(1.0).share_radius(), 15);
        assert_eq!(reach(&at(1.0)), 15);
        assert_eq!(at(0.4).edge_radius(), 2);
        assert_eq!(at(0.05).edge_radius(), 1);
        assert_eq!(reach(&at(0.05)), 3);
    }

    #[test]
    fn a_band_weighs_its_hues_and_not_greys() {
        let s = settings(100.0, 100.0);
        let lab_at = |hue: f32, c: f32| [0.5, c * hue.to_radians().cos(), c * hue.to_radians().sin()];
        assert_eq!(band_weight(&s.purple, lab_at(310.0, 0.1)), 1.0);
        assert_eq!(band_weight(&s.purple, lab_at(150.0, 0.1)), 0.0);
        assert_eq!(band_weight(&s.green, lab_at(150.0, 0.1)), 1.0);
        // The feather: about half way at the range's end (a smoothstep on
        // the cosine, not the angle), whole and nothing a feather's half
        // either side.
        let end = band_weight(&s.purple, lab_at(340.0, 0.1));
        assert!((end - 0.5).abs() < 0.2, "{end}");
        assert!(band_weight(&s.purple, lab_at(328.0, 0.1)) > 0.9);
        assert_eq!(band_weight(&s.purple, lab_at(352.0, 0.1)), 0.0);
        // Greys and near-greys are never fringe.
        assert_eq!(band_weight(&s.purple, [0.5, 0.0, 0.0]), 0.0);
        assert_eq!(band_weight(&s.purple, lab_at(310.0, 0.01)), 0.0);
        // A band at 0 weighs nothing.
        assert_eq!(band_weight(&settings(0.0, 100.0).purple, lab_at(310.0, 0.1)), 0.0);
        // The range wraps round 360°.
        let wrap = DefringeSettings::from_values(&[100.0, 350.0, 40.0, 0.0, 150.0, 40.0, 1.0]).unwrap();
        assert_eq!(band_weight(&wrap.purple, lab_at(358.0, 0.1)), 1.0);
        assert!(band_weight(&wrap.purple, lab_at(10.0, 0.1)) > 0.5);
    }

    #[test]
    fn off_is_the_identity_and_away_from_edges_nothing_moves() {
        let (img, _) = fringed_edge(64, 8, 1.0, 0.03, AXIAL);
        assert_eq!(defringe_reference(&img, 64, 8, &settings(0.0, 0.0)), img);
        // A flat, saturated purple: in the band, far from any edge.
        let purple: Vec<f32> = (0..32 * 32).flat_map(|_| [0.30f32, 0.05, 0.45, 1.0]).collect();
        let m = oklab_matrices();
        let lab = to_oklab(&m, [0.30, 0.05, 0.45]);
        assert!(band_weight(&settings(100.0, 0.0).purple, lab) > 0.99, "the test colour is in the band");
        assert_eq!(defringe_reference(&purple, 32, 32, &settings(100.0, 100.0)), purple);
    }

    #[test]
    fn a_fringed_bright_edge_loses_most_of_its_fringe() {
        let (w, h) = (96, 8);
        // Purple on the dark side (red and blue spread further than green).
        let (img, sharp) = fringed_edge(w, h, 1.0, 0.03, AXIAL);
        let before = chroma_energy(&img);
        assert!(before > 1.0 && chroma_energy(&sharp) < 1e-3);
        let out = defringe_reference(&img, w, h, &settings(100.0, 100.0));
        let after = chroma_energy(&out);
        eprintln!("purple-and-green edge: chroma energy {before:.3} -> {after:.3} ({:.0} % left)", 100.0 * after / before);
        assert!(after < 0.2 * before, "{before} -> {after}");
        // Lightness is kept.
        let m = oklab_matrices();
        for (a, b) in img.chunks_exact(4).zip(out.chunks_exact(4)) {
            let (la, lb) = (to_oklab(&m, [a[0], a[1], a[2]]), to_oklab(&m, [b[0], b[1], b[2]]));
            assert!((la[0] - lb[0]).abs() < 1e-4);
            assert_eq!(a[3], b[3]);
        }
        // Half the amount takes less out.
        let half = chroma_energy(&defringe_reference(&img, w, h, &settings(50.0, 50.0)));
        assert!(half > after && half < before, "{after} < {half} < {before}");
    }

    #[test]
    fn a_purple_object_by_a_bright_edge_keeps_its_colour() {
        // A wide purple band (an object, 24 px) right beside a bright sky:
        // the edge is strong, but the purple fills most of the share's box.
        let (w, h) = (96, 8);
        let mut img = Vec::with_capacity(w * h * 4);
        for _ in 0..h {
            for x in 0..w {
                let p: [f32; 4] = if x < 40 { [1.0, 1.0, 1.0, 1.0] } else if x < 64 { [0.20, 0.03, 0.30, 1.0] } else { [0.03, 0.03, 0.03, 1.0] };
                img.extend_from_slice(&p);
            }
        }
        let out = defringe_reference(&img, w, h, &settings(100.0, 0.0));
        let m = oklab_matrices();
        let chroma_at = |v: &[f32], x: usize| {
            let i = (4 * w + x) * 4;
            let lab = to_oklab(&m, [v[i], v[i + 1], v[i + 2]]);
            (lab[1] * lab[1] + lab[2] * lab[2]).sqrt()
        };
        // Its middle is untouched; its rim keeps most of its chroma.
        assert_eq!(chroma_at(&out, 52), chroma_at(&img, 52));
        for x in 40..64 {
            let kept = chroma_at(&out, x) / chroma_at(&img, x);
            assert!(kept > 0.6, "column {x} keeps {kept}");
        }
    }

    #[test]
    fn a_purple_next_to_its_leaves_is_no_edge() {
        // A purple flower against darker leaves, about a stop and a half
        // apart: under the edge test's start.
        let (w, h) = (64, 8);
        let mut img = Vec::with_capacity(w * h * 4);
        for _ in 0..h {
            for x in 0..w {
                let p: [f32; 4] = if x < 32 { [0.20, 0.06, 0.32, 1.0] } else { [0.03, 0.07, 0.02, 1.0] };
                img.extend_from_slice(&p);
            }
        }
        assert_eq!(defringe_reference(&img, w, h, &settings(100.0, 100.0)), img);
    }

    #[test]
    fn the_fringe_takes_the_colour_beside_it_not_its_own() {
        // A blue sky (not neutral) and a dark branch with a purple fringe:
        // the fringe pixels move toward the sky's hue or grey, never further
        // toward purple, and never gain chroma.
        let (w, h) = (96, 8);
        let (neutral, _) = fringed_edge(w, h, 1.0, 0.03, AXIAL);
        let img: Vec<f32> = neutral.chunks_exact(4).flat_map(|p| [p[0] * 0.7, p[1] * 0.85, p[2], p[3]]).collect();
        let out = defringe_reference(&img, w, h, &settings(100.0, 100.0));
        let m = oklab_matrices();
        for (a, b) in img.chunks_exact(4).zip(out.chunks_exact(4)) {
            let (la, lb) = (to_oklab(&m, [a[0], a[1], a[2]]), to_oklab(&m, [b[0], b[1], b[2]]));
            let (ca, cb) = ((la[1].powi(2) + la[2].powi(2)).sqrt(), (lb[1].powi(2) + lb[2].powi(2)).sqrt());
            assert!(cb <= ca + 1e-4, "{ca} -> {cb}");
        }
    }

    #[test]
    fn a_tile_with_its_apron_is_the_whole() {
        let (w, h) = (80, 40);
        let (mut img, _) = fringed_edge(w, h, 1.0, 0.03, AXIAL);
        // Some texture down the picture so rows differ.
        for (i, v) in img.iter_mut().enumerate() {
            if i % 4 != 3 {
                *v *= 1.0 + 0.2 * (((i / 4) % 7) as f32 / 7.0);
            }
        }
        let s = DefringeSettings::from_values(&[80.0, 310.0, 60.0, 80.0, 150.0, 50.0, 0.6]).unwrap();
        let whole = defringe_reference(&img, w, h, &s);
        let a = reach(&s) as usize;
        // The tile keeps x 30..50, y 10..30, with the apron round it.
        let (x0, y0, x1, y1) = (30 - a, 10 - a, 50 + a, 30 + a);
        let tw = x1 - x0;
        let tile: Vec<f32> = (y0..y1).flat_map(|y| img[(y * w + x0) * 4..(y * w + x1) * 4].to_vec()).collect();
        let out = defringe_reference(&tile, tw, y1 - y0, &s);
        for y in 10..30 {
            for x in 30..50 {
                let (i, j) = ((y * w + x) * 4, ((y - y0) * tw + (x - x0)) * 4);
                assert_eq!(whole[i..i + 4], out[j..j + 4], "pixel ({x}, {y})");
            }
        }
    }
}
