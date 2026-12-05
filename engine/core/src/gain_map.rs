//! Gain maps: the second picture in a JPEG that a gain-map-aware reader
//! uses to turn the ordinary (SDR) photo into its HDR rendition.
//!
//! The model is the one ISO 21496-1, Adobe's Gain Map specification and
//! Google's Ultra HDR Image Format v1.1 share. For each colour channel `c`
//! of each pixel the map holds a gain
//!
//! ```text
//! G_c = log2((HDR_c + k_c) / (SDR_c + k_c))
//! ```
//!
//! normalised between that channel's `gain_map_min` and `gain_map_max`
//! (log2), raised to `gamma` and stored in 8 bits: one channel of an RGB
//! JPEG. A reader recovers the HDR picture as
//!
//! ```text
//! HDR_c = (SDR_c + k_c) · 2^(G_c · weight) − k_c
//! ```
//!
//! with `weight` from 0 to 1 depending on how much headroom the display has
//! between `hdr_capacity_min` and `hdr_capacity_max`.
//!
//! **Three channels.** The map has one gain per colour channel (ISO
//! 21496-1's "multichannel" map; Ultra HDR's per-channel values), not one
//! on luminance. The HDR rendition of a saturated colour often keeps more
//! of its colour than the SDR one can: a deep blue sky whose blue channel
//! is near twice white while its luminance is half of it is paled by the
//! SDR output step and kept by the HDR one. A single gain per pixel scales
//! the three channels alike, so it could only make the pale SDR colour
//! brighter; a gain per channel gives the reader the HDR colour itself.
//! Measured on such a sky, macOS 15 (ImageIO and Core Image) and Chromium
//! rebuild it within about 1.5% per channel from a three-channel map, and
//! within 30% (blue 1.33 where the HDR picture has 1.91) from a one-channel
//! map. A picture whose three gains are equal everywhere (a monochrome one)
//! gets a map whose three channels are equal, which a JPEG stores at about
//! the cost of a grey one, so there is no second, single-channel path.
//!
//! **Where the maths runs.** In the SDR picture's own colour space (ISO
//! 21496-1's "use base colour space"), which every reader supports. Core
//! Image applies a map in the base's space even when the file names an
//! alternate one, so a map computed in a wider space is misread there. The
//! HDR picture can hold colours outside the base's primaries (a channel
//! below 0 there): each channel's offset `k_c` is Ultra HDR's 1/64, raised
//! by the most negative value that channel takes in the HDR picture, so
//! that `HDR_c + k_c` is always positive. The SDR and HDR offsets of a
//! channel are kept equal: a reader at part headroom computes
//! `(SDR + k_sdr) · 2^(G · weight) − k_hdr`, which at small weight is the
//! SDR picture moved by `k_sdr − k_hdr`; with a wider HDR offset alone that
//! turned a channel negative and tinted the picture at every headroom
//! between none and the file's own.
//!
//! **Headroom.** `hdr_capacity_max` is the HDR picture's brightest channel
//! in the base's primaries, in stops (log2): a display with that much
//! headroom shows the whole HDR rendition. It is not the largest gain: with
//! a raised offset, a channel the SDR picture holds near 0 can have a large
//! gain and a small value, and a headroom taken from it would make readers
//! apply only part of the map on most displays. `hdr_capacity_min` is 0.

use crate::color::ColorSpace;
use crate::colorimetry::{mat_vec, rgb_space, rgb_to_rgb_matrix};

/// Ultra HDR's recommended offsets, 1/64, which keep the ratio finite in
/// black and limit how much noise near black can swing the gain.
pub const DEFAULT_OFFSET: f64 = 1.0 / 64.0;

/// The colour channels a map holds a gain for.
pub const CHANNELS: usize = 3;

/// The smallest span between `gain_map_min` and `gain_map_max`, and the
/// smallest `hdr_capacity_max`, in stops. A picture with no highlights
/// still needs `hdr_capacity_max` above `hdr_capacity_min`, which Ultra HDR
/// requires.
const MIN_SPAN: f64 = 1.0 / 64.0;

/// How many numbers [`GainMapMetadata::to_values`] gives.
pub const VALUES_LEN: usize = 5 * CHANNELS + 2;

/// What a reader needs to apply a gain map, in the units of Ultra HDR's
/// `hdrgm` XMP: gains and capacities are log2, offsets linear (in units
/// of SDR white). Each per-channel value is red, green, blue.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GainMapMetadata {
    /// log2 of the smallest gain each channel stores (code 0). At most 0.
    pub gain_map_min: [f64; CHANNELS],
    /// log2 of the largest gain each channel stores (code 255). At least 0.
    pub gain_map_max: [f64; CHANNELS],
    /// Each channel's encoding gamma; 1.0 stores the normalised gain linearly.
    pub gamma: [f64; CHANNELS],
    /// k_sdr, added to the SDR picture before the gain.
    pub offset_sdr: [f64; CHANNELS],
    /// k_hdr, taken from the result after the gain.
    pub offset_hdr: [f64; CHANNELS],
    /// log2 of the display headroom below which the reader shows SDR.
    pub hdr_capacity_min: f64,
    /// log2 of the display headroom at and above which it applies all of
    /// the map.
    pub hdr_capacity_max: f64,
    /// Always false here: the base picture is the SDR rendition.
    pub base_rendition_is_hdr: bool,
}

impl GainMapMetadata {
    /// The metadata as [`VALUES_LEN`] numbers, the form a host passes
    /// across to JavaScript and back: gain map min, gain map max, gamma,
    /// offset SDR and offset HDR, three each (red, green, blue), then HDR
    /// capacity min and max. The base is the SDR rendition, so
    /// `base_rendition_is_hdr` is not among them.
    pub fn to_values(&self) -> [f64; VALUES_LEN] {
        let mut v = [0.0; VALUES_LEN];
        for (i, part) in [self.gain_map_min, self.gain_map_max, self.gamma, self.offset_sdr, self.offset_hdr].iter().enumerate() {
            v[i * CHANNELS..(i + 1) * CHANNELS].copy_from_slice(part);
        }
        v[5 * CHANNELS] = self.hdr_capacity_min;
        v[5 * CHANNELS + 1] = self.hdr_capacity_max;
        v
    }

    /// The inverse of `to_values`.
    pub fn from_values(v: &[f64]) -> Result<Self, String> {
        if v.len() != VALUES_LEN {
            return Err(format!("gain map metadata is {VALUES_LEN} numbers, got {}", v.len()));
        }
        let part = |i: usize| -> [f64; CHANNELS] { [v[i * CHANNELS], v[i * CHANNELS + 1], v[i * CHANNELS + 2]] };
        Ok(Self {
            gain_map_min: part(0),
            gain_map_max: part(1),
            gamma: part(2),
            offset_sdr: part(3),
            offset_hdr: part(4),
            hdr_capacity_min: v[5 * CHANNELS],
            hdr_capacity_max: v[5 * CHANNELS + 1],
            base_rendition_is_hdr: false,
        })
    }
}

/// The gain map's size relative to the picture.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GainMapScale {
    Full,
    /// Half the width and height, rounded up, each value the average of
    /// the log2 gains of a 2×2 block. Ultra HDR leaves the size to the
    /// writer; a smaller map costs little because gains vary slowly.
    Half,
}

impl GainMapScale {
    /// 1 is full size, 2 half; anything else is an error.
    pub fn from_divisor(d: u32) -> Result<Self, String> {
        match d {
            1 => Ok(Self::Full),
            2 => Ok(Self::Half),
            _ => Err(format!("gain map scale must be 1 (full) or 2 (half), got {d}")),
        }
    }

    fn divisor(self) -> usize {
        match self {
            Self::Full => 1,
            Self::Half => 2,
        }
    }
}

/// A computed gain map: 8-bit RGBA, each colour channel that channel's
/// gain codes, alpha 255.
#[derive(Debug, Clone, PartialEq)]
pub struct GainMap {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
    pub metadata: GainMapMetadata,
}

impl GainMap {
    /// The map as the JPEG a gain-map file carries, at `quality` (1 to
    /// 100), with its three channels at the map's own resolution
    /// (`jpeg_encode`, which says why a browser's encoder is not used).
    pub fn to_jpeg(&self, quality: u8) -> Result<Vec<u8>, String> {
        let pixels = (self.width as usize).checked_mul(self.height as usize).ok_or("The gain map is too large")?;
        if self.rgba.len() != pixels.checked_mul(4).ok_or("The gain map is too large")? {
            return Err("The gain map's pixels do not match its size".to_string());
        }
        let rgb: Vec<u8> = self.rgba.chunks_exact(4).flat_map(|px| [px[0], px[1], px[2]]).collect();
        crate::jpeg_encode::encode_rgb_444(&rgb, self.width, self.height, quality)
    }
}

/// Compute the gain map that takes `sdr` to `hdr`.
///
/// - `hdr`: RGBA, four f32 per pixel, row-major from the top-left,
///   `width * height * 4` values; linear light in Rec. 2020 primaries with
///   1.0 at SDR reference white. Alpha is ignored. A pixel with a colour
///   channel that is NaN or infinite gets gain 0 on every channel and
///   counts toward neither the offsets nor the headroom.
/// - `sdr`: RGBA, four u8 per pixel, the same size: the picture as an
///   ordinary screen shows it, encoded in `sdr_space` (sRGB or Display
///   P3; any space `colorimetry::rgb_space` knows works). Alpha is ignored.
/// - `scale`: full or half size.
///
/// Gamma is 1. See the module notes for the offsets and the headroom. Each
/// channel's `gain_map_min` and `gain_map_max` are the smallest and largest
/// gains in that channel of the map, widened to include 0 (Ultra HDR
/// requires min ≤ 0 ≤ max) and to span at least 1/64 stop.
pub fn compute_gain_map(
    hdr: &[f32],
    sdr: &[u8],
    width: u32,
    height: u32,
    sdr_space: ColorSpace,
    scale: GainMapScale,
) -> Result<GainMap, String> {
    if width == 0 || height == 0 {
        return Err("image has no pixels".into());
    }
    let n = (width as usize).checked_mul(height as usize).ok_or("image is too large")?;
    let values = n.checked_mul(4).ok_or("image is too large")?;
    if hdr.len() != values {
        return Err(format!("expected {values} HDR floats for {width}×{height} RGBA, got {}", hdr.len()));
    }
    if sdr.len() != values {
        return Err(format!("expected {values} SDR bytes for {width}×{height} RGBA, got {}", sdr.len()));
    }

    let space = rgb_space(sdr_space);
    let to_base = rgb_to_rgb_matrix(&rgb_space(ColorSpace::Rec2020), &space);
    let decode: Vec<f32> = (0..=255u8).map(|v| space.transfer.to_linear(v as f64 / 255.0) as f32).collect();
    // The HDR pixel in the base's linear primaries, or None for one it has no number for.
    let hdr_at = |i: usize| -> Option<[f32; 3]> {
        let p = [hdr[i], hdr[i + 1], hdr[i + 2]];
        if !p.iter().all(|v| v.is_finite()) {
            return None;
        }
        Some(mat_vec(&to_base, &p.map(f64::from)).map(|v| v as f32))
    };

    // The offsets and the headroom, from the whole HDR picture.
    let (mut lowest, mut brightest) = ([0f32; CHANNELS], 1f32);
    for i in (0..values).step_by(4) {
        if let Some(h) = hdr_at(i) {
            for c in 0..CHANNELS {
                lowest[c] = lowest[c].min(h[c]);
                brightest = brightest.max(h[c]);
            }
        }
    }
    let offsets: [f64; CHANNELS] = lowest.map(|lo| DEFAULT_OFFSET + f64::from(-lo).max(0.0));
    let k = offsets.map(|v| v as f32);

    let (w, h) = (width as usize, height as usize);
    let d = scale.divisor();
    let (mw, mh) = (w.div_ceil(d), h.div_ceil(d));
    // Log2 gains, summed per map pixel and channel, then divided by the pixels summed.
    let no_memory = || "not enough memory for the gain map".to_string();
    let cells = (mw * mh).checked_mul(CHANNELS).ok_or_else(no_memory)?;
    let mut gains = crate::decode::try_filled(cells, 0f32).ok_or_else(no_memory)?;
    for y in 0..h {
        let row = (y / d) * mw;
        for x in 0..w {
            let i = (y * w + x) * 4;
            // A pixel the HDR picture has no number for shows its SDR
            // rendition: gain 0, which the sum already holds.
            let Some(hv) = hdr_at(i) else { continue };
            let at = (row + x / d) * CHANNELS;
            for c in 0..CHANNELS {
                let g = ((hv[c] + k[c]) / (decode[sdr[i + c] as usize] + k[c])).log2();
                gains[at + c] += if g.is_finite() { g } else { 0.0 };
            }
        }
    }
    if d > 1 {
        for my in 0..mh {
            let rows = (h - my * d).min(d);
            for mx in 0..mw {
                let cols = (w - mx * d).min(d);
                for g in &mut gains[(my * mw + mx) * CHANNELS..(my * mw + mx + 1) * CHANNELS] {
                    *g /= (rows * cols) as f32;
                }
            }
        }
    }

    let mut min = [0f64; CHANNELS];
    let mut max = [0f64; CHANNELS];
    for px in gains.chunks_exact(CHANNELS) {
        for c in 0..CHANNELS {
            min[c] = min[c].min(f64::from(px[c]));
            max[c] = max[c].max(f64::from(px[c]));
        }
    }
    for c in 0..CHANNELS {
        max[c] = max[c].max(min[c] + MIN_SPAN);
    }
    let metadata = GainMapMetadata {
        gain_map_min: min,
        gain_map_max: max,
        gamma: [1.0; CHANNELS],
        offset_sdr: offsets,
        offset_hdr: offsets,
        hdr_capacity_min: 0.0,
        hdr_capacity_max: f64::from(brightest).log2().max(MIN_SPAN),
        base_rendition_is_hdr: false,
    };

    let (minf, span) = (min.map(|v| v as f32), [0, 1, 2].map(|c| (max[c] - min[c]) as f32));
    let mut rgba = crate::decode::try_filled(mw * mh * 4, 255u8).ok_or_else(no_memory)?;
    for (px, g) in rgba.chunks_exact_mut(4).zip(gains.chunks_exact(CHANNELS)) {
        for c in 0..CHANNELS {
            // Gamma is 1.0, so the normalised gain is stored as it is.
            let v = ((g[c] - minf[c]) / span[c]).clamp(0.0, 1.0);
            px[c] = (v * 255.0 + 0.5) as u8;
        }
    }
    Ok(GainMap { width: mw as u32, height: mh as u32, rgba, metadata })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::colorimetry::rgb_to_rgb_matrix;

    /// The map's JPEG decodes to its three channels, each close to its codes.
    #[test]
    fn the_map_as_a_jpeg_decodes_to_its_rgb_codes() {
        let s = scene();
        let map = compute_gain_map(&s.hdr_2020, &s.sdr, s.w as u32, s.h as u32, ColorSpace::Srgb, GainMapScale::Full).unwrap();
        let bytes = map.to_jpeg(95).unwrap();
        let mut d = jpeg_decoder::Decoder::new(&bytes[..]);
        let pixels = d.decode().unwrap();
        let info = d.info().unwrap();
        assert_eq!((u32::from(info.width), u32::from(info.height)), (map.width, map.height));
        assert_eq!(info.pixel_format, jpeg_decoder::PixelFormat::RGB24);
        let mean = pixels.iter().zip(map.rgba.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]])).map(|(&a, b)| (f64::from(a) - f64::from(b)).abs()).sum::<f64>() / pixels.len() as f64;
        assert!(mean < 3.0, "the map's JPEG is {mean} codes off on average");

        let wrong = GainMap { rgba: vec![0; 8], ..map };
        assert!(wrong.to_jpeg(90).is_err());
    }

    /// What a reader does: SDR decoded to linear in its own primaries, each
    /// channel's gain from its own channel of the map, sampled at the
    /// nearest map pixel, applied with `weight` (1 at full headroom).
    fn apply(sdr: &[u8], space: ColorSpace, w: usize, map: &GainMap, weight: f64) -> Vec<[f64; 3]> {
        let t = rgb_space(space).transfer;
        let m = &map.metadata;
        let d = w.div_ceil(map.width as usize);
        sdr.chunks_exact(4)
            .enumerate()
            .map(|(i, px)| {
                let (x, y) = (i % w, i / w);
                let at = ((y / d) * map.width as usize + x / d) * 4;
                [0, 1, 2].map(|c| {
                    let code = map.rgba[at + c] as f64 / 255.0;
                    let g = m.gain_map_min[c] + (m.gain_map_max[c] - m.gain_map_min[c]) * code.powf(1.0 / m.gamma[c]);
                    (t.to_linear(px[c] as f64 / 255.0) + m.offset_sdr[c]) * (g * weight).exp2() - m.offset_hdr[c]
                })
            })
            .collect()
    }

    struct Scene {
        w: usize,
        h: usize,
        sdr: Vec<u8>,
        /// The HDR picture in the SDR's linear primaries (sRGB).
        hdr_srgb: Vec<[f64; 3]>,
        /// The same as the encoder's input: linear Rec. 2020 RGBA.
        hdr_2020: Vec<f32>,
    }

    fn scene_of(w: usize, h: usize, pixel: impl Fn(usize, usize) -> ([u8; 3], [f64; 3])) -> Scene {
        let to_2020 = rgb_to_rgb_matrix(&rgb_space(ColorSpace::Srgb), &rgb_space(ColorSpace::Rec2020));
        let (mut sdr, mut hdr_srgb, mut hdr_2020) = (Vec::new(), Vec::new(), Vec::new());
        for y in 0..h {
            for x in 0..w {
                let (rgb, hdr) = pixel(x, y);
                sdr.extend_from_slice(&[rgb[0], rgb[1], rgb[2], 255]);
                hdr_srgb.push(hdr);
                let r2020 = mat_vec(&to_2020, &hdr);
                hdr_2020.extend_from_slice(&[r2020[0] as f32, r2020[1] as f32, r2020[2] as f32, 1.0]);
            }
        }
        Scene { w, h, sdr, hdr_srgb, hdr_2020 }
    }

    /// A 64×32 picture in four bands, each HDR pixel a different colour from
    /// its SDR one, channel by channel: a neutral-to-warm highlight ramp up
    /// to 4× white; a deep blue sky whose blue is near twice white while
    /// the SDR picture's is at white and paler; saturated
    /// colours whose channels move apart; and shadows the HDR rendition
    /// holds darker.
    fn scene() -> Scene {
        let t = rgb_space(ColorSpace::Srgb).transfer;
        let lin = |rgb: [u8; 3]| rgb.map(|v| t.to_linear(v as f64 / 255.0));
        let saturated: [[u8; 3]; 4] = [[250, 20, 10], [20, 230, 30], [15, 25, 245], [240, 200, 5]];
        scene_of(64, 32, |x, y| match y / 8 {
            0 => {
                let rgb = [235u8, 230, 220 - (x as u8)];
                let b = 1.0 + 3.0 * x as f64 / 63.0;
                (rgb, lin(rgb).map(|v| v * b))
            }
            1 => {
                let rgb = [121u8, 165, 255 - (x as u8 / 8)];
                (rgb, [0.093, 0.509 + 0.002 * x as f64, 1.906 - 0.004 * x as f64])
            }
            2 => {
                let rgb = saturated[x * 4 / 64];
                let l = lin(rgb);
                (rgb, [l[0] * 2.5, l[1] * 1.5, l[2] * 3.0])
            }
            _ => {
                let rgb = [(x * 2) as u8 + 2, (x * 2) as u8 + 1, x as u8 + 3];
                (rgb, lin(rgb).map(|v| v * 0.5))
            }
        })
    }

    /// One code is span/255 stops, so half a code moves a value by this factor.
    fn half_code(m: &GainMapMetadata, c: usize) -> f64 {
        ((m.gain_map_max[c] - m.gain_map_min[c]) / 510.0).exp2() - 1.0
    }

    /// Applying the map to the SDR picture gives back the HDR one, each
    /// channel to within the map's 8-bit step: the colour, not only the
    /// brightness. The sky's blue comes back near twice white from an SDR
    /// blue at white.
    #[test]
    fn each_channel_round_trips() {
        let s = scene();
        let map = compute_gain_map(&s.hdr_2020, &s.sdr, s.w as u32, s.h as u32, ColorSpace::Srgb, GainMapScale::Full).unwrap();
        let m = map.metadata;
        assert_eq!(m.offset_sdr, m.offset_hdr);
        assert!(m.gain_map_min.iter().zip(&m.gain_map_max).all(|(lo, hi)| *lo <= 0.0 && *hi > *lo));
        // The channels' ranges differ: the sky moves blue up and red down.
        assert!(m.gain_map_min[0] < -0.5 && m.gain_map_max[2] > 0.9, "{m:?}");
        let applied = apply(&s.sdr, ColorSpace::Srgb, s.w, &map, 1.0);
        let mut worst = 0f64;
        for (i, (got, want)) in applied.iter().zip(&s.hdr_srgb).enumerate() {
            for c in 0..3 {
                let bound = (want[c] + m.offset_hdr[c]) * half_code(&m, c) + 1e-5;
                assert!((got[c] - want[c]).abs() <= bound, "pixel {i} channel {c}: {} vs {} (bound {bound})", got[c], want[c]);
                worst = worst.max((got[c] - want[c]).abs() / (want[c] + m.offset_hdr[c]));
            }
        }
        let sky = applied[8 * s.w];
        assert!((sky[2] - 1.906).abs() < 0.01 && (sky[0] - 0.093).abs() < 0.005, "the sky came back as {sky:?}");
        eprintln!("three-channel round trip: each channel within {:.3}% of its value", worst * 100.0);
    }

    /// An HDR colour outside the base's primaries (a channel below 0 in
    /// sRGB) comes back: that channel's offset is raised so that HDR + k
    /// stays positive, and the SDR offset with it.
    #[test]
    fn a_colour_outside_the_base_round_trips() {
        // A green more saturated than sRGB's: red below 0 in sRGB.
        let s = scene_of(16, 8, |x, _| if x < 8 { ([40, 200, 60], [-0.15, 0.9, 0.05]) } else { ([120, 160, 230], [0.2, 0.45, 1.4]) });
        let map = compute_gain_map(&s.hdr_2020, &s.sdr, s.w as u32, s.h as u32, ColorSpace::Srgb, GainMapScale::Full).unwrap();
        let m = map.metadata;
        assert!((m.offset_sdr[0] - (0.15 + DEFAULT_OFFSET)).abs() < 1e-4, "{m:?}");
        assert_eq!(m.offset_sdr, m.offset_hdr);
        assert_eq!(m.offset_sdr[2], DEFAULT_OFFSET);
        for (got, want) in apply(&s.sdr, ColorSpace::Srgb, s.w, &map, 1.0).iter().zip(&s.hdr_srgb) {
            for c in 0..3 {
                let bound = (want[c] + m.offset_hdr[c]) * half_code(&m, c) + 1e-5;
                assert!((got[c] - want[c]).abs() <= bound, "channel {c}: {} vs {}", got[c], want[c]);
            }
        }
    }

    /// At part headroom a reader weights every gain alike. Each channel then
    /// lies between the SDR picture (weight 0) and the HDR one (weight 1),
    /// moves one way as the weight grows, and never goes below 0: with a
    /// wider HDR offset than SDR one, as a first version had, red went
    /// negative and the dark parts were tinted.
    #[test]
    fn part_headroom_stays_between_sdr_and_hdr() {
        let s = scene_of(32, 8, |x, _| match x / 8 {
            0 => ([40, 200, 60], [-0.15, 0.9, 0.05]),
            1 => ([121, 165, 255], [0.093, 0.509, 1.906]),
            2 => ([10, 12, 30], [0.002, 0.003, 0.016]),
            _ => ([3, 3, 3], [0.0005, 0.0005, 0.0005]),
        });
        let map = compute_gain_map(&s.hdr_2020, &s.sdr, s.w as u32, s.h as u32, ColorSpace::Srgb, GainMapScale::Full).unwrap();
        let t = rgb_space(ColorSpace::Srgb).transfer;
        let weights = [0.0, 0.25, 0.5, 0.75, 1.0];
        let runs: Vec<Vec<[f64; 3]>> = weights.iter().map(|&wt| apply(&s.sdr, ColorSpace::Srgb, s.w, &map, wt)).collect();
        for i in 0..s.w * s.h {
            let sdr = [0, 1, 2].map(|c| t.to_linear(s.sdr[i * 4 + c] as f64 / 255.0));
            let hdr = runs[weights.len() - 1][i];
            for c in 0..3 {
                let (lo, hi) = (sdr[c].min(hdr[c]), sdr[c].max(hdr[c]));
                assert!((runs[0][i][c] - sdr[c]).abs() < 1e-9, "weight 0 is the SDR picture");
                for (r, run) in runs.iter().enumerate() {
                    let v = run[i][c];
                    assert!(v >= lo - 1e-6 && v <= hi + 1e-6, "pixel {i} channel {c} at weight {}: {v} outside {lo}..{hi}", weights[r]);
                    if hi > 0.0 {
                        assert!(v >= 0.0 || lo < 0.0, "pixel {i} channel {c} at weight {}: {v} below 0", weights[r]);
                    }
                    if r > 0 {
                        let step = v - runs[r - 1][i][c];
                        assert!(step * (hdr[c] - sdr[c]) >= -1e-9, "pixel {i} channel {c} turns back at weight {}", weights[r]);
                    }
                }
            }
        }
    }

    /// The headroom is the HDR picture's brightest channel (in stops), not
    /// the largest gain: a channel the SDR picture holds near 0, with a
    /// raised offset, has a large gain and a small value.
    #[test]
    fn the_headroom_is_the_brightest_channel() {
        let s = scene_of(8, 2, |x, _| if x < 4 { ([0, 160, 255], [-0.2, 0.4, 1.5]) } else { ([255, 255, 255], [2.5, 2.5, 2.5]) });
        let m = compute_gain_map(&s.hdr_2020, &s.sdr, 8, 2, ColorSpace::Srgb, GainMapScale::Full).unwrap().metadata;
        assert!((m.hdr_capacity_max - 2.5f64.log2()).abs() < 1e-3, "{m:?}");
        assert_eq!(m.hdr_capacity_min, 0.0);
        // A picture nowhere above white has the smallest headroom Ultra HDR allows.
        let dim = scene_of(4, 2, |_, _| ([200, 100, 50], [0.3, 0.1, 0.02]));
        let m = compute_gain_map(&dim.hdr_2020, &dim.sdr, 4, 2, ColorSpace::Srgb, GainMapScale::Full).unwrap().metadata;
        assert_eq!(m.hdr_capacity_max, MIN_SPAN);
    }

    /// A neutral picture's three channels are the same map.
    #[test]
    fn a_neutral_picture_has_three_equal_channels() {
        let t = rgb_space(ColorSpace::Srgb).transfer;
        let s = scene_of(32, 4, |x, _| {
            let v = (x * 8) as u8;
            ([v; 3], [t.to_linear(v as f64 / 255.0) * (1.0 + x as f64 / 10.0); 3])
        });
        let map = compute_gain_map(&s.hdr_2020, &s.sdr, 32, 4, ColorSpace::Srgb, GainMapScale::Full).unwrap();
        assert!(map.rgba.chunks_exact(4).all(|p| p[0] == p[1] && p[1] == p[2] && p[3] == 255), "{:?}", &map.rgba[..16]);
        let m = map.metadata;
        assert!(m.gain_map_max.iter().all(|&v| (v - m.gain_map_max[0]).abs() < 1e-6));
    }

    /// At half size each map pixel holds its 2×2 block's average gain, per
    /// channel, and odd sizes round up.
    #[test]
    fn half_size_averages_blocks() {
        let s = scene();
        let full = compute_gain_map(&s.hdr_2020, &s.sdr, s.w as u32, s.h as u32, ColorSpace::Srgb, GainMapScale::Full).unwrap();
        let half = compute_gain_map(&s.hdr_2020, &s.sdr, s.w as u32, s.h as u32, ColorSpace::Srgb, GainMapScale::Half).unwrap();
        assert_eq!((half.width, half.height), (32, 16));
        let g = |m: &GainMap, x: usize, y: usize, c: usize| {
            let code = m.rgba[(y * m.width as usize + x) * 4 + c] as f64 / 255.0;
            m.metadata.gain_map_min[c] + code * (m.metadata.gain_map_max[c] - m.metadata.gain_map_min[c])
        };
        for c in 0..3 {
            let one_code = (half.metadata.gain_map_max[c] - half.metadata.gain_map_min[c]) / 255.0;
            for (hx, hy) in [(0, 0), (31, 3), (3, 5), (20, 11), (9, 15)] {
                let avg = (g(&full, hx * 2, hy * 2, c) + g(&full, hx * 2 + 1, hy * 2, c) + g(&full, hx * 2, hy * 2 + 1, c) + g(&full, hx * 2 + 1, hy * 2 + 1, c)) / 4.0;
                let fc = (full.metadata.gain_map_max[c] - full.metadata.gain_map_min[c]) / 255.0;
                assert!((g(&half, hx, hy, c) - avg).abs() <= one_code + fc, "({hx}, {hy}) channel {c}");
            }
        }
        let odd: Vec<f32> = [2.0, 2.0, 2.0, 1.0].repeat(3 * 5);
        let map = compute_gain_map(&odd, &[255u8; 4].repeat(15), 3, 5, ColorSpace::DisplayP3, GainMapScale::Half).unwrap();
        assert_eq!((map.width, map.height), (2, 3));
    }

    /// A picture with nothing above white still gets a valid range.
    #[test]
    fn an_sdr_picture_gets_a_valid_range() {
        let hdr = [1.0f32, 1.0, 1.0, 1.0].repeat(4);
        let map = compute_gain_map(&hdr, &[255u8; 16], 2, 2, ColorSpace::Srgb, GainMapScale::Full).unwrap();
        let m = map.metadata;
        for c in 0..3 {
            assert!(m.gain_map_min[c] <= 0.0 && m.gain_map_max[c] > m.gain_map_min[c]);
            assert!(m.gain_map_min[c].abs() < 1e-5);
        }
        assert!(m.hdr_capacity_max > m.hdr_capacity_min);
    }

    /// A NaN or infinite HDR pixel gets gain 0 on every channel, not the
    /// gain of black, and moves neither the offsets nor the headroom.
    #[test]
    fn non_finite_hdr_pixels_get_no_gain() {
        let s = scene_of(16, 4, |_, _| ([128, 128, 128], [0.2158; 3]));
        let mut hdr = s.hdr_2020.clone();
        for (p, v) in [(5usize, f32::NAN), (20, f32::INFINITY), (40, f32::NEG_INFINITY)] {
            hdr[p * 4 + 1] = v;
        }
        let map = compute_gain_map(&hdr, &s.sdr, 16, 4, ColorSpace::Srgb, GainMapScale::Full).unwrap();
        let m = map.metadata;
        assert_eq!(m.offset_sdr, [DEFAULT_OFFSET; 3]);
        assert_eq!(m.hdr_capacity_max, MIN_SPAN);
        for c in 0..3 {
            assert!(m.gain_map_min[c] > -0.01 && m.gain_map_max[c] < 0.03, "{m:?}");
        }
        for p in [5usize, 20, 40] {
            for c in 0..3 {
                let code = map.rgba[p * 4 + c] as f64 / 255.0;
                let g = m.gain_map_min[c] + code * (m.gain_map_max[c] - m.gain_map_min[c]);
                assert!(g.abs() <= (m.gain_map_max[c] - m.gain_map_min[c]) / 255.0, "pixel {p}: gain {g}");
            }
        }
    }

    #[test]
    fn metadata_values_round_trip() {
        let s = scene();
        let m = compute_gain_map(&s.hdr_2020, &s.sdr, s.w as u32, s.h as u32, ColorSpace::Srgb, GainMapScale::Full).unwrap().metadata;
        let v = m.to_values();
        assert_eq!(v.len(), VALUES_LEN);
        assert_eq!(&v[..3], &m.gain_map_min);
        assert_eq!((v[15], v[16]), (m.hdr_capacity_min, m.hdr_capacity_max));
        assert_eq!(GainMapMetadata::from_values(&v), Ok(m));
        assert!(GainMapMetadata::from_values(&[0.0; 7]).is_err());
    }

    #[test]
    fn bad_input_is_an_error() {
        let s = |n: usize| vec![0u8; n];
        assert!(compute_gain_map(&[0.0; 4], &s(4), 0, 1, ColorSpace::Srgb, GainMapScale::Full).is_err());
        assert!(compute_gain_map(&[0.0; 4], &s(8), 1, 1, ColorSpace::Srgb, GainMapScale::Full).is_err());
        assert!(compute_gain_map(&[0.0; 8], &s(4), 1, 1, ColorSpace::Srgb, GainMapScale::Full).is_err());
        assert!(GainMapScale::from_divisor(3).is_err());
        let nan = [f32::NAN, 0.0, 0.0, 1.0];
        let map = compute_gain_map(&nan, &s(4), 1, 1, ColorSpace::Srgb, GainMapScale::Full).unwrap();
        assert!(map.metadata.gain_map_max.iter().all(|v| v.is_finite()));
    }
}
