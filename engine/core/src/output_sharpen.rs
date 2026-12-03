//! Output sharpening: the sharpening an export's photo gets at its
//! exported size, for the screen or the paper it is made for. The first
//! half of the export photo pass (`engine/src/gpu/shaders/develop/export_photo.wgsl`,
//! `engine/src/develop/export_photo.rs`); [`crate::watermark`] is the
//! second, and [`crate::watermark::export_photo_reference`] the whole
//! pass's CPU reference. Change them and the shader together.
//!
//! A Gaussian unsharp mask on encoded luma, `Y = 0.2126 R + 0.7152 G +
//! 0.0722 B` of the encoded values. The blur is 7 × 7 taps ([`REACH`] 3),
//! weighted `exp(-(dx² + dy²) / (2σ²))` and normalised by their sum; a tap
//! past the photo's rectangle (or the picture's edge) reads the nearest
//! pixel inside both. With `blur` that weighted mean,
//!
//! ```text
//! d = Y − blur = Σ w(q) · (Y(p) − Y(q))       (the weights sum to 1)
//! d = d · limit / (limit + |d|)              (a soft limit on halos)
//! rgb += amount · d                           (the same on R, G and B)
//! ```
//!
//! and alpha is untouched. The difference is summed term by term, so a
//! flat field gives exactly 0. The 2-D weight is the product of two 1-D
//! ones ([`OutputSharpen::weights`]), the same numbers exactly, which the
//! engine computes once and hands the shader, so the GPU and this
//! reference weigh every tap alike. The soft limit keeps any overshoot
//! below `amount · limit` however hard the edge.
//!
//! The parameters are the host's numbers (Photonamous' table of screen and
//! paper settings lives in its own code): `amount` 0 to 4, `sigma` 0.3 to 2
//! pixels of the exported file, `limit` above 0, in encoded units.
//!
//! **Encoding.** On the SDR paths (the canvas, the 8- and 16-bit reads) the
//! values are display-encoded already ([`Encoding::Display`]). The HDR read
//! holds linear light ([`Encoding::Linear`]): a pixel the pass changes is
//! encoded with the engine's extended sRGB curve
//! ([`crate::colorimetry::srgb_encode`], odd about 0 and continued above
//! white) before the arithmetic and decoded after, so it is sharpened as
//! the SDR picture is.

use crate::colorimetry::{srgb_decode, srgb_encode};

/// How far a tap reaches from the pixel it sharpens, in pixels: the 7 × 7
/// blur's half width, and what a tile's apron grows by
/// (`develop::tile::apron`).
pub const REACH: u32 = 3;

/// The luma weights, on the encoded R, G and B.
pub const LUMA: [f32; 3] = crate::colorimetry::REC709_LUMA;

pub const AMOUNT_MAX: f32 = 4.0;
pub const SIGMA_MIN: f32 = 0.3;
pub const SIGMA_MAX: f32 = 2.0;

/// Output sharpening's three numbers, checked.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct OutputSharpen {
    pub amount: f32,
    pub sigma: f32,
    pub limit: f32,
}

impl OutputSharpen {
    /// Fails with a sentence for a number that is not finite or out of
    /// its range.
    pub fn new(amount: f32, sigma: f32, limit: f32) -> Result<Self, String> {
        if !(amount.is_finite() && (0.0..=AMOUNT_MAX).contains(&amount)) {
            return Err(format!("Output sharpening's amount must be from 0 to {AMOUNT_MAX}, not {amount}"));
        }
        if !(sigma.is_finite() && (SIGMA_MIN..=SIGMA_MAX).contains(&sigma)) {
            return Err(format!("Output sharpening's radius must be from {SIGMA_MIN} to {SIGMA_MAX} pixels, not {sigma}"));
        }
        if !(limit.is_finite() && limit > 0.0) {
            return Err(format!("Output sharpening's limit must be a number above 0, not {limit}"));
        }
        Ok(Self { amount, sigma, limit })
    }

    /// Whether it changes anything: an amount of 0 does not, and then the
    /// pass skips it.
    pub fn draws(&self) -> bool {
        self.amount > 0.0
    }

    /// The 1-D weights at distances 0 to [`REACH`], normalised so that the
    /// 2-D weights `w[|dx|] · w[|dy|]` sum to 1: `exp(-k² / (2σ²))` over
    /// the sum of the seven.
    pub fn weights(&self) -> [f32; 4] {
        let two_s2 = 2.0 * self.sigma * self.sigma;
        let g: [f32; 4] = std::array::from_fn(|k| (-((k * k) as f32) / two_s2).exp());
        let sum = g[0] + 2.0 * (g[1] + g[2] + g[3]);
        g.map(|v| v / sum)
    }
}

/// What the values the pass reads hold.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Encoding {
    /// Display-encoded already: every SDR path.
    Display,
    /// Linear light (the HDR read): encoded with the extended sRGB curve
    /// for the arithmetic and decoded after.
    Linear,
}

impl Encoding {
    /// The shader's `u_encoding`: 0 display, 1 linear.
    pub const fn code(self) -> i32 {
        match self {
            Encoding::Display => 0,
            Encoding::Linear => 1,
        }
    }

    pub fn encode(self, rgb: [f32; 3]) -> [f32; 3] {
        match self {
            Encoding::Display => rgb,
            Encoding::Linear => rgb.map(srgb_encode),
        }
    }

    pub fn decode(self, rgb: [f32; 3]) -> [f32; 3] {
        match self {
            Encoding::Display => rgb,
            Encoding::Linear => rgb.map(srgb_decode),
        }
    }
}

/// Encoded luma, summed in the shader's order.
pub fn luma(rgb: [f32; 3]) -> f32 {
    LUMA[0] * rgb[0] + LUMA[1] * rgb[1] + LUMA[2] * rgb[2]
}

/// The picture's encoded luma, one value a pixel.
pub fn luma_plane(rgba: &[f32], encoding: Encoding) -> Vec<f32> {
    rgba.chunks_exact(4).map(|p| luma(encoding.encode([p[0], p[1], p[2]]))).collect()
}

/// The photo's rectangle in a picture: `[x, y, width, height]` in its
/// pixels, which may reach past the picture (a crop of the photo on the
/// screen); taps clamp to the part inside both.
pub type PhotoRect = [i32; 4];

/// The sharpened encoded colour of pixel (`x`, `y`), `encoded` its own
/// encoded colour, `plane` the picture's encoded luma ([`luma_plane`]),
/// `width` × `height` its size. The pixel lies in the photo's rectangle and
/// in the picture.
///
/// The Gaussian is taken in two halves, as the GPU does: across, each
/// row's weighted differences from its own luma; then down, the pixel's
/// luma less each row's own and those differences. It is the 2-D sum
/// `Σ w[dy]·w[dx]·(yp − y[q])` in the GPU's order (the GPU keeps the
/// differences in two half floats, about f32's precision).
#[allow(clippy::too_many_arguments)]
pub fn sharpen_pixel(encoded: [f32; 3], plane: &[f32], width: u32, height: u32, photo: PhotoRect, x: i32, y: i32, s: &OutputSharpen) -> [f32; 3] {
    let w = s.weights();
    let (lo_x, lo_y) = (photo[0].max(0), photo[1].max(0));
    let hi_x = (photo[0] + photo[2]).min(width as i32) - 1;
    let hi_y = (photo[1] + photo[3]).min(height as i32) - 1;
    let yp = luma(encoded);
    let reach = REACH as i32;
    let at = |qx: i32, qy: i32| plane[(qy as u32 * width + qx as u32) as usize];
    let mut d = 0.0f32;
    for dy in -reach..=reach {
        let qy = (y + dy).clamp(lo_y, hi_y);
        let own = at(x, qy);
        let mut across = 0.0f32;
        for dx in -reach..=reach {
            let qx = (x + dx).clamp(lo_x, hi_x);
            across += w[dx.unsigned_abs() as usize] * (at(qx, qy) - own);
        }
        d +=w[dy.unsigned_abs() as usize] * (yp - own - across);
    }
    let d = d * s.limit / (s.limit + d.abs());
    encoded.map(|c| c + s.amount * d)
}

/// Output sharpening alone on a picture (straight-alpha RGBA, `width` ×
/// `height`): every pixel of `photo` sharpened, every other one as it was.
pub fn sharpen_reference(rgba: &[f32], width: u32, height: u32, photo: PhotoRect, s: &OutputSharpen, encoding: Encoding) -> Vec<f32> {
    crate::watermark::export_photo_reference(rgba, width, height, crate::watermark::Place::photo(photo), Some(s), None, encoding)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn grey(w: u32, h: u32, f: impl Fn(u32, u32) -> f32) -> Vec<f32> {
        (0..w * h).flat_map(|i| {
            let v = f(i % w, i / w);
            [v, v, v, 1.0]
        }).collect()
    }

    fn whole(w: u32, h: u32) -> PhotoRect {
        [0, 0, w as i32, h as i32]
    }

    #[test]
    fn the_parameters_are_checked() {
        assert!(OutputSharpen::new(0.6, 0.6, 0.12).is_ok());
        assert!(OutputSharpen::new(0.0, 0.3, 0.01).is_ok());
        assert!(OutputSharpen::new(4.0, 2.0, 1.0).is_ok());
        for (a, s, l) in [(-0.1, 1.0, 0.1), (4.1, 1.0, 0.1), (f32::NAN, 1.0, 0.1), (1.0, 0.29, 0.1), (1.0, 2.1, 0.1), (1.0, 1.0, 0.0), (1.0, 1.0, f32::INFINITY)] {
            assert!(OutputSharpen::new(a, s, l).is_err(), "{a} {s} {l}");
        }
    }

    #[test]
    fn the_weights_sum_to_one_in_two_dimensions() {
        for sigma in [0.3, 0.6, 0.9, 1.2, 2.0] {
            let s = OutputSharpen::new(1.0, sigma, 0.12).unwrap();
            let w = s.weights();
            let line: f32 = w[0] + 2.0 * (w[1] + w[2] + w[3]);
            assert!((line - 1.0).abs() < 1e-6, "σ {sigma}: {line}");
            assert!(w[0] > w[1] && w[1] > w[2] && w[2] >= w[3]);
            // exp(-(dx² + dy²) / 2σ²) / Σ is the product of the 1-D weights.
            let full = (-(2.0f32 * 2.0 + 1.0) / (2.0 * sigma * sigma)).exp();
            let sum: f32 = (-3..=3).flat_map(|dy: i32| (-3..=3).map(move |dx: i32| (-((dx * dx + dy * dy) as f32) / (2.0 * sigma * sigma)).exp())).sum();
            assert!((w[2] * w[1] - full / sum).abs() < 1e-6);
        }
    }

    #[test]
    fn an_amount_of_zero_changes_nothing() {
        let (w, h) = (24, 16);
        let rgba = grey(w, h, |x, y| if x < 12 { 0.2 } else { 0.8 } + 0.01 * y as f32);
        let s = OutputSharpen::new(0.0, 1.0, 0.12).unwrap();
        assert!(!s.draws());
        assert_eq!(sharpen_reference(&rgba, w, h, whole(w, h), &s, Encoding::Display), rgba);
    }

    #[test]
    fn a_flat_field_is_unchanged() {
        let (w, h) = (20, 12);
        let rgba: Vec<f32> = (0..w * h).flat_map(|_| [0.31, 0.57, 0.12, 0.8]).collect();
        let s = OutputSharpen::new(4.0, 2.0, 0.12).unwrap();
        assert_eq!(sharpen_reference(&rgba, w, h, whole(w, h), &s, Encoding::Display), rgba);
        // Linear: the difference is 0 exactly, and the encode and decode
        // round trip leaves a few f32 ulps.
        let linear = sharpen_reference(&rgba, w, h, whole(w, h), &s, Encoding::Linear);
        assert!(linear.iter().zip(&rgba).all(|(a, b)| (a - b).abs() <= 1e-6), "{:?}", &linear[..4]);
    }

    #[test]
    fn a_step_edge_overshoots_by_less_than_amount_times_limit() {
        let (w, h) = (32, 8);
        let (low, high) = (0.2, 0.8);
        let rgba = grey(w, h, |x, _| if x < 16 { low } else { high });
        for (amount, limit) in [(4.0, 0.12), (1.0, 0.05), (0.6, 0.5)] {
            let s = OutputSharpen::new(amount, 1.5, limit).unwrap();
            let out = sharpen_reference(&rgba, w, h, whole(w, h), &s, Encoding::Display);
            let values: Vec<f32> = out.chunks_exact(4).map(|p| p[0]).collect();
            let top = values.iter().cloned().fold(f32::MIN, f32::max);
            let bottom = values.iter().cloned().fold(f32::MAX, f32::min);
            assert!(top > high && bottom < low, "the edge is sharpened: {bottom} .. {top}");
            assert!(top - high < amount * limit && low - bottom < amount * limit, "amount {amount}, limit {limit}: {bottom} .. {top}");
            // Far from the edge nothing moves; the same delta on each channel; alpha untouched.
            assert_eq!(values[0], low);
            assert_eq!(values[31], high);
            assert!(out.chunks_exact(4).all(|p| p[0] == p[1] && p[1] == p[2] && p[3] == 1.0));
        }
    }

    #[test]
    fn taps_clamp_to_the_photos_rectangle() {
        // A bright frame round a mid-grey photo: clamped to the photo's
        // rectangle the taps never see the frame, so the flat photo stays flat.
        let (w, h) = (30, 20);
        let photo = [5, 4, 20, 12];
        let rgba = grey(w, h, |x, y| {
            let inside = (5..25).contains(&x) && (4..16).contains(&y);
            if inside { 0.4 } else { 1.0 }
        });
        let s = OutputSharpen::new(2.0, 2.0, 0.2).unwrap();
        assert_eq!(sharpen_reference(&rgba, w, h, photo, &s, Encoding::Display), rgba, "nothing outside the photo reaches it");
        // A rectangle reaching past the picture clamps to the picture too.
        let ramp = grey(w, h, |x, _| x as f32 / 40.0);
        let past = sharpen_reference(&ramp, w, h, [-10, -10, 60, 60], &s, Encoding::Display);
        let inside = sharpen_reference(&ramp, w, h, whole(w, h), &s, Encoding::Display);
        assert_eq!(past, inside);
    }

    #[test]
    fn the_linear_encoding_round_trips() {
        for v in [-0.5f32, -0.001, 0.0, 0.0005, 0.003, 0.18, 0.5, 1.0, 2.5, 8.0] {
            let back = Encoding::Linear.decode(Encoding::Linear.encode([v; 3]))[0];
            assert!((back - v).abs() <= 1e-6 * v.abs().max(1.0), "{v} came back as {back}");
        }
        assert_eq!(Encoding::Display.encode([0.3, 1.5, -0.2]), [0.3, 1.5, -0.2]);
    }

    #[test]
    fn a_linear_picture_is_sharpened_as_its_encoding_is() {
        let (w, h) = (24, 8);
        let lin = grey(w, h, |x, _| if x < 12 { 0.05 } else { 0.6 });
        let enc: Vec<f32> = lin.chunks_exact(4).flat_map(|p| {
            let e = Encoding::Linear.encode([p[0], p[1], p[2]]);
            [e[0], e[1], e[2], p[3]]
        }).collect();
        let s = OutputSharpen::new(1.0, 1.0, 0.12).unwrap();
        let a = sharpen_reference(&lin, w, h, whole(w, h), &s, Encoding::Linear);
        let b = sharpen_reference(&enc, w, h, whole(w, h), &s, Encoding::Display);
        for (pa, pb) in a.chunks_exact(4).zip(b.chunks_exact(4)) {
            let back = Encoding::Linear.encode([pa[0], pa[1], pa[2]]);
            assert!((back[0] - pb[0]).abs() < 1e-5, "{back:?} against {pb:?}");
        }
    }
}
