//! The baked ARW decode's exposure: matched to the camera's own rendering
//! of the same frame, the JPEG preview Sony embeds in every ARW, so a file
//! opens as bright as the camera showed it.
//!
//! **The preview.** Of the JPEGs in IFD0's chain (`JPEGInterchangeFormat`),
//! those that are the whole picture: the crop's aspect, after orientation,
//! within 1 % (the EXIF thumbnail is 4:3 with bands, and is left out). Of
//! those, the smallest whose long edge is at least 1000 pixels (the
//! 1616 × 1080 preview on every sample), else the largest of at least 256.
//! It is decoded at the first scale (1, 1/2, 1/4, 1/8) whose long edge is
//! at least 800 pixels. None, or one that does not decode: no lift, and
//! the decode is what it was before exposure matching.
//!
//! **The median.** Luminance is Rec. 709 Y of linear sRGB, encoded with the
//! sRGB curve, so a median is "a middle grey as seen". The preview's comes
//! from its decoded pixels. Ours comes from a copy of the decode, after the
//! camera matrix, box-averaged in linear light to the preview's pixel
//! count, put through exactly the per-pixel steps the full decode takes for
//! a given exposure ([`render_pixel`]).
//!
//! **The exposure** is the one at which the two medians are equal, found
//! by bisection on that small copy (16 steps over the bounds, far finer
//! than a visible difference), never by re-running the full decode. Its
//! bounds are −1 and +3 stops: the camera's JPEG can be darker than a
//! neutral rendering (a scene the photographer exposed to the right, or a
//! dark creative style), but rarely by more than a stop; and on the
//! samples it is up to +1.75 brighter, so +3 leaves room for an
//! underexposed frame without letting a black or blank preview push a
//! file to a white sheet. A preview whose median is nearly black or white
//! (below 0.02 or above 0.98 encoded) says nothing about exposure: no lift.
//!
//! **Highlights** roll off instead of clipping, with the develop chain's
//! output-step roll-off (`output::rolloff` on luminance, the three channels
//! scaled together so hue is kept, then `output::gamut_map` toward white
//! for a channel still above 1). Neither of its two numbers is fitted to
//! anything; both come from the file and the gain `g`:
//! - the knee is the picture's median luminance after the gain, so the
//!   darker half of the picture takes the gain alone (a pure exposure
//!   change) and only the brighter half is compressed;
//! - the peak is the one at which the brightest value the sensor recorded
//!   (white after the clip below, luminance `g` after the gain) lands at
//!   `CLIP_WHITE`, just under white: what the camera clipped stays white,
//!   everything under it stays under it.
//! With `g ≤ 1` nothing is above white and there is no roll-off. Before
//! the matrix, every channel is clipped at the lowest clip level, so a
//! clipped highlight is white whatever the white-balance gains.
//!
//! **Auto-levels** (the DNG baked decode's percentile stretch) is not used
//! when the exposure is matched: it is a second adaptation of the same
//! brightness, and would move the median off the camera's. A file without
//! a usable preview keeps it, as before.

use crate::container::tiff::TiffReader;
use crate::output::{gamut_map, rolloff};
use crate::working_space::{luma, srgb_decode, srgb_encode, Gamut};

/// The bounds on the exposure, in stops.
pub const MIN_EV: f32 = -1.0;
pub const MAX_EV: f32 = 3.0;
/// Where the sensor's clipped white lands after the roll-off (linear; 254
/// of 255 encoded).
pub const CLIP_WHITE: f32 = 0.99;
/// A preview's median outside this range is not used.
const MEDIAN_RANGE: (f32, f32) = (0.02, 0.98);
const MIN_LONG_EDGE: u32 = 1000;
const FALLBACK_LONG_EDGE: u32 = 256;
const DECODE_LONG_EDGE: u16 = 800;
/// The largest JPEG preview read, in bytes, and its decode buffer.
const MAX_PREVIEW_BYTES: usize = 32 << 20;
pub(crate) const MAX_DECODE_BYTES: usize = 64 << 20;

/// An opening exposure matched to a camera's preview, and the preview's
/// median it was matched to (encoded luminance): what another curve needs
/// to take the exposure that renders the same median
/// (`raw::look::exposure_for_curve`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PreviewMatch {
    pub ev: f32,
    pub median: f32,
}

/// The embedded preview's luminance: encoded Y of each pixel.
pub struct Preview {
    pub width: u32,
    pub height: u32,
    pub median: f32,
}

fn encoded_luma(rgb: [f32; 3]) -> f32 {
    let w = luma(Gamut::Srgb);
    srgb_encode((w[0] * rgb[0] + w[1] * rgb[1] + w[2] * rgb[2]).clamp(0.0, 1.0))
}

/// The median of `v` (reordered), or `None` when empty.
pub fn median(v: &mut [f32]) -> Option<f32> {
    if v.is_empty() {
        return None;
    }
    let mid = v.len() / 2;
    let (_, m, _) = v.select_nth_unstable_by(mid, f32::total_cmp);
    Some(*m)
}

/// The JPEGs in IFD0's chain as (offset, length), inside the file.
fn jpeg_ranges(data: &[u8]) -> Vec<(usize, usize)> {
    let Ok(reader) = TiffReader::new(data) else { return Vec::new() };
    let mut out = Vec::new();
    for i in 0..8 {
        let Ok(ifd) = reader.read_ifd(i) else { break };
        let get = |tag: u16| ifd.iter().find(|e| e.tag == tag).and_then(|e| e.as_u32());
        if let (Some(o), Some(n)) = (get(0x201), get(0x202)) {
            let (o, n) = (o as usize, n as usize);
            if n > 0 && n <= MAX_PREVIEW_BYTES && o.checked_add(n).is_some_and(|end| end <= data.len()) {
                out.push((o, n));
            }
        }
    }
    out
}

/// The camera's preview of the whole picture (`width` × `height` after
/// orientation), its luminance median, or `None` (see the module notes).
/// Never fails: a JPEG that does not decode is skipped.
pub fn whole_picture_preview(data: &[u8], width: u32, height: u32) -> Option<Preview> {
    preview_of(data, &jpeg_ranges(data), &[f64::from(width) / f64::from(height.max(1))], width.max(height))
}

/// Whether a preview candidate's JPEG header (from `read_info`, before any
/// pixel buffer is made) may be decoded: jpeg-decoder sizes its buffers
/// from it. A camera's preview is rendered from the raw picture and is
/// never larger than it, so each side is at most the picture's longer side
/// (`picture_long`), and the pixel count within [`crate::decode::RAW_LIMITS`].
/// A progressive JPEG keeps every coefficient of the full-size frame
/// whatever scale it is decoded at (two bytes each, a 64-coefficient block
/// per 8 × 8 of each component); its coefficients must fit the decode
/// buffer cap ([`MAX_DECODE_BYTES`], 64 MB: a progressive RGB preview of up
/// to about 10.6 MP), and a larger one is skipped. A baseline JPEG decoded
/// at a reduced scale holds a row of blocks at a time.
pub fn preview_header_fits(width: u16, height: u16, components: u32, progressive: bool, picture_long: u32) -> bool {
    let (w, h) = (u32::from(width), u32::from(height));
    if w == 0 || h == 0 || w.max(h) > picture_long || components == 0 {
        return false;
    }
    if u64::from(w) * u64::from(h) > crate::decode::RAW_LIMITS.max_pixels {
        return false;
    }
    let coefficients = u64::from(w.div_ceil(8)) * 8 * u64::from(h.div_ceil(8)) * 8 * u64::from(components) * 2;
    !progressive || coefficients <= MAX_DECODE_BYTES as u64
}

/// [`whole_picture_preview`] over the JPEGs at `ranges` (offset, length,
/// inside `data`), any of whose aspect is within 1 % of one of `aspects`,
/// for a picture whose longer side is `picture_long`
/// ([`preview_header_fits`]).
pub fn preview_of(data: &[u8], ranges: &[(usize, usize)], aspects: &[f64], picture_long: u32) -> Option<Preview> {
    // Headers first, to choose without decoding every candidate.
    let mut candidates: Vec<(usize, usize, u32, u32)> = Vec::new();
    for &(o, n) in ranges {
        if n == 0 || n > MAX_PREVIEW_BYTES || o.checked_add(n).is_none_or(|end| end > data.len()) {
            continue;
        }
        let mut dec = jpeg_decoder::Decoder::new(&data[o..o + n]);
        if dec.read_info().is_err() {
            continue;
        }
        let Some(info) = dec.info() else { continue };
        let components = match info.pixel_format {
            jpeg_decoder::PixelFormat::L8 | jpeg_decoder::PixelFormat::L16 => 1,
            jpeg_decoder::PixelFormat::RGB24 => 3,
            jpeg_decoder::PixelFormat::CMYK32 => 4,
        };
        if !preview_header_fits(info.width, info.height, components, info.coding_process == jpeg_decoder::CodingProcess::DctProgressive, picture_long) {
            continue;
        }
        let (w, h) = (u32::from(info.width), u32::from(info.height));
        if !aspects.iter().any(|a| (f64::from(w) / f64::from(h) / a - 1.0).abs() <= 0.01) {
            continue;
        }
        candidates.push((o, n, w, h));
    }
    let long = |c: &(usize, usize, u32, u32)| c.2.max(c.3);
    let chosen = candidates
        .iter()
        .filter(|c| long(c) >= MIN_LONG_EDGE)
        .min_by_key(|c| long(c))
        .or_else(|| candidates.iter().filter(|c| long(c) >= FALLBACK_LONG_EDGE).max_by_key(|c| long(c)))?;
    let (o, n, w, h) = *chosen;
    let mut dec = jpeg_decoder::Decoder::new(&data[o..o + n]);
    dec.set_max_decoding_buffer_size(MAX_DECODE_BYTES);
    let scale = f64::from(DECODE_LONG_EDGE) / f64::from(w.max(h));
    let (rw, rh) = ((f64::from(w) * scale).ceil() as u16, (f64::from(h) * scale).ceil() as u16);
    dec.scale(rw.max(1), rh.max(1)).ok()?;
    let px = dec.decode().ok()?;
    let info = dec.info()?;
    let (dw, dh) = (u32::from(info.width), u32::from(info.height));
    let lut: Vec<f32> = (0..256).map(|i| srgb_decode(i as f32 / 255.0)).collect();
    let mut lum: Vec<f32> = match info.pixel_format {
        jpeg_decoder::PixelFormat::RGB24 => px.chunks_exact(3).map(|p| encoded_luma([lut[p[0] as usize], lut[p[1] as usize], lut[p[2] as usize]])).collect(),
        jpeg_decoder::PixelFormat::L8 => px.iter().map(|&v| encoded_luma([lut[v as usize]; 3])).collect(),
        _ => return None,
    };
    if lum.len() != (dw * dh) as usize {
        return None;
    }
    let m = median(&mut lum)?;
    (MEDIAN_RANGE.0..=MEDIAN_RANGE.1).contains(&m).then_some(Preview { width: dw, height: dh, median: m })
}

/// The roll-off for a gain `gain` on a picture whose median linear
/// luminance before the gain is `median`: (knee, peak) for
/// `output::rolloff`, `None` for none (see the module notes).
pub fn rolloff_for(gain: f32, median: f32) -> Option<(f32, f32)> {
    let t = CLIP_WHITE;
    if gain <= 1.0 || !(median.is_finite() && median >= 0.0) {
        return None;
    }
    let knee = (gain * median).min(t * 0.9);
    // rolloff(gain, knee, peak) = t: knee + e / (1 + e / (peak − knee)) = t.
    let (e, room) = (gain - knee, t - knee);
    (e > room).then(|| (knee, knee + e * room / (e - room)))
}

/// One pixel of linear sRGB (after the camera matrix) through the gain, the
/// roll-off and the gamut map: what the decode then gives the base curve.
pub fn render_pixel(c: [f32; 3], gain: f32, roll: Option<(f32, f32)>) -> [f32; 3] {
    let w = luma(Gamut::Srgb);
    let mut c = c.map(|v| v * gain);
    let y = w[0] * c[0] + w[1] * c[1] + w[2] * c[2];
    if let Some((knee, peak)) = roll {
        if y > knee {
            let rolled = rolloff(y, knee, peak);
            c = c.map(|v| v * (rolled / y));
        }
    }
    gamut_map(c, w, 1.0, 1.0)
}

/// The median linear luminance of interleaved linear sRGB.
pub fn median_luminance(rgb: &[f32]) -> f32 {
    let w = luma(Gamut::Srgb);
    let mut lum: Vec<f32> = rgb.chunks_exact(3).map(|c| w[0] * c[0] + w[1] * c[1] + w[2] * c[2]).collect();
    median(&mut lum).unwrap_or(0.0)
}

/// Box-average interleaved RGB (`w` × `h`) in linear light down to about
/// `pixels` pixels (never up).
pub fn downscale(rgb: &[f32], w: usize, h: usize, pixels: usize) -> (usize, usize, Vec<f32>) {
    let s = ((pixels as f64) / (w * h) as f64).sqrt().min(1.0);
    let (ow, oh) = (((w as f64 * s).round() as usize).max(1), ((h as f64 * s).round() as usize).max(1));
    let mut sum = vec![0f64; ow * oh * 3];
    let mut n = vec![0u32; ow * oh];
    for y in 0..h {
        let oy = (y * oh / h).min(oh - 1);
        for x in 0..w {
            let o = oy * ow + (x * ow / w).min(ow - 1);
            for k in 0..3 {
                sum[o * 3 + k] += f64::from(rgb[(y * w + x) * 3 + k]);
            }
            n[o] += 1;
        }
    }
    let out = sum.iter().enumerate().map(|(i, s)| (s / f64::from(n[i / 3].max(1))) as f32).collect();
    (ow, oh, out)
}

/// The median encoded luminance of `small` (linear sRGB after the matrix)
/// rendered with `ev`, through the base curve `curve` (a table on
/// luminance 0..1, as `dng::color::apply_lut` takes it).
pub fn rendered_median(small: &[f32], ev: f32, curve: &[f32]) -> f32 {
    let gain = ev.exp2();
    let roll = rolloff_for(gain, median_luminance(small));
    let mut rgb: Vec<f32> = small.chunks_exact(3).flat_map(|c| render_pixel([c[0], c[1], c[2]], gain, roll)).collect();
    crate::dng::color::apply_lut(&mut rgb, curve);
    let mut lum: Vec<f32> = rgb.chunks_exact(3).map(|c| encoded_luma([c[0].min(1.0), c[1].min(1.0), c[2].min(1.0)])).collect();
    median(&mut lum).unwrap_or(0.0)
}

/// The exposure in [`MIN_EV`]..[`MAX_EV`] at which `small`'s rendered
/// median is `target`, by bisection (the median rises with the exposure).
pub fn match_exposure(small: &[f32], target: f32, curve: &[f32]) -> f32 {
    let (mut lo, mut hi) = (MIN_EV, MAX_EV);
    if rendered_median(small, lo, curve) >= target {
        return lo;
    }
    if rendered_median(small, hi, curve) <= target {
        return hi;
    }
    for _ in 0..16 {
        let mid = (lo + hi) / 2.0;
        if rendered_median(small, mid, curve) < target {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    (lo + hi) / 2.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_roll_off_keeps_the_dark_half_and_brings_the_sensor_white_just_under_white() {
        assert_eq!(rolloff_for(0.7, 0.1), None);
        assert_eq!(rolloff_for(1.0, 0.1), None);
        for (g, m) in [(1.2f32, 0.1f32), (2.0, 0.05), (2.83, 0.2), (8.0, 0.02)] {
            let (k, p) = rolloff_for(g, m).unwrap();
            assert!((k - g * m).abs() < 1e-6 && p > k);
            assert!((rolloff(g, k, p) - CLIP_WHITE).abs() < 1e-4, "{g}: {k} {p}");
        }
        // Below the knee nothing moves but the gain; a grey stays grey.
        let roll = rolloff_for(2.0, 0.2);
        let c = render_pixel([0.1, 0.1, 0.1], 2.0, roll);
        assert!((c[0] - 0.2).abs() < 1e-6 && c[0] == c[1] && c[1] == c[2]);
        let white = render_pixel([1.0, 1.0, 1.0], 2.0, roll);
        assert!(white.iter().all(|&v| (v - CLIP_WHITE).abs() < 1e-3), "{white:?}");
    }

    #[test]
    fn the_matched_exposure_reaches_the_target_median_within_bounds() {
        // A ramp of greys, linear 0.001..0.5.
        let small: Vec<f32> = (0..1000).flat_map(|i| [0.001 + 0.0005 * i as f32; 3]).collect();
        let curve: Vec<f32> = (0..4096).map(|i| i as f32 / 4095.0).collect();
        let ev = match_exposure(&small, 0.6, &curve);
        assert!((rendered_median(&small, ev, &curve) - 0.6).abs() < 1e-3, "{ev}");
        assert_eq!(match_exposure(&small, 0.999, &curve), MAX_EV);
        assert_eq!(match_exposure(&small, 0.0001, &curve), MIN_EV);
        let mut v = vec![3.0, 1.0, 2.0];
        assert_eq!(median(&mut v), Some(2.0));
        assert_eq!(median(&mut []), None);
    }

    #[test]
    fn no_preview_in_bytes_that_hold_none() {
        assert!(whole_picture_preview(b"not a tiff", 3, 2).is_none());
        assert!(whole_picture_preview(&[], 3, 2).is_none());
    }

    #[test]
    fn a_preview_header_larger_than_the_picture_or_too_costly_is_skipped() {
        // A 6000 × 4000 picture: its 1616 × 1080 and full-size previews fit.
        assert!(preview_header_fits(1616, 1080, 3, false, 6000));
        assert!(preview_header_fits(6000, 4000, 3, false, 6000));
        assert!(preview_header_fits(4000, 6000, 3, false, 6000), "either way round");
        // A header claiming more than the picture, or nothing.
        assert!(!preview_header_fits(60000, 40000, 3, false, 6000));
        assert!(!preview_header_fits(6001, 4000, 3, false, 6000));
        assert!(!preview_header_fits(0, 4000, 3, false, 6000));
        assert!(!preview_header_fits(1616, 1080, 0, false, 6000));
        // Progressive: its full-size coefficients must fit 64 MB.
        assert!(preview_header_fits(1616, 1080, 3, true, 6000));
        assert!(preview_header_fits(3264, 3264, 3, true, 65535), "3264 × 3264 × 3 × 2 = 63.9 MB");
        assert!(!preview_header_fits(6000, 4000, 3, true, 6000), "144 MB of coefficients");
        // The pixel budget, for a huge picture.
        assert!(!preview_header_fits(65535, 65535, 1, false, 65535));
    }
}

/// The exposure (stops) at which the develop chain's default rendering of a
/// prepared ARW has the median brightness of the camera's embedded preview,
/// or `None` without a usable preview: [`match_develop_exposure_with`] and
/// `develop_defaults`.
pub fn match_develop_exposure(data: &[u8], params: &super::linear::ArwRenderParams, plane: &[f32]) -> Option<f32> {
    match_develop_exposure_with(data, params, plane, &super::linear::develop_defaults(params)).map(|m| m.ev)
}

/// The exposure (stops) at which the develop chain's rendering of a
/// prepared ARW with `settings` (its exposure replaced) has the median
/// brightness of the camera's embedded preview, or `None` without a usable
/// preview. The rendering is the chain's CPU references at that exposure:
/// `scene_reference` (white balance, matrix, exposure into linear Rec.
/// 2020), the scene tone step with every slider at 0, the tone step (the
/// settings' base curve and its shoulder) and the SDR output step for sRGB,
/// so the median is matched after the curve, whatever the curve. It is
/// rendered on the binned view of the plane at the preview's long edge,
/// reduced to the preview's pixel count (a quarter of it moved the median
/// by 0.011), and bisected over [`MIN_EV`]..[`MAX_EV`] to 1/256 stop on
/// every 8th pixel of it ([`match_rendered_median`]); the median is the one
/// [`whole_picture_preview`] takes (encoded Rec. 709 luminance of linear
/// sRGB). The match comes with that median.
pub fn match_develop_exposure_with(data: &[u8], params: &super::linear::ArwRenderParams, plane: &[f32], settings: &crate::raw::settings::RawDevelopSettings) -> Option<PreviewMatch> {
    let (ow, oh) = params.oriented_size();
    let preview = whole_picture_preview(data, ow, oh)?;
    let (sw, sh, rgba) = preview_sized_view(plane, params, &preview)?;
    Some(match_preview(&rgba, sw, sh, settings, &preview, (MIN_EV, MAX_EV)))
}

/// [`match_rendered_median`] to `preview`'s median, with that median.
pub fn match_preview(rgba: &[f32], sw: usize, sh: usize, settings: &crate::raw::settings::RawDevelopSettings, preview: &Preview, bounds: (f32, f32)) -> PreviewMatch {
    PreviewMatch { ev: match_rendered_median(rgba, sw, sh, settings, preview.median, bounds), median: preview.median }
}

/// The binned view of `plane` at `preview`'s long edge, box-reduced in
/// linear light to its pixel count: (width, height, RGBA).
pub fn preview_sized_view<P: crate::dng::linear::PlaneParams + ?Sized>(plane: &[f32], params: &P, preview: &Preview) -> Option<(usize, usize, Vec<f32>)> {
    let long = preview.width.max(preview.height);
    let (bw, bh, binned) = crate::dng::linear::render_binned_linear_for(plane, params, long).ok()?;
    let rgb: Vec<f32> = binned.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect();
    let (sw, sh, small) = downscale(&rgb, bw as usize, bh as usize, (preview.width * preview.height) as usize);
    let rgba: Vec<f32> = small.chunks_exact(3).flat_map(|c| [c[0], c[1], c[2], 1.0]).collect();
    Some((sw, sh, rgba))
}

/// The pixels the develop match renders: every `MATCH_STRIDE`th, when
/// that leaves at least `MATCH_MIN_SAMPLES`; else every one.
const MATCH_STRIDE: usize = 8;
const MATCH_MIN_SAMPLES: usize = 16_384;
/// The develop match's bisection ends when its interval is at most this
/// (stops): under a visible difference. 10 steps over [`MIN_EV`]..[`MAX_EV`].
const MATCH_RESOLUTION: f32 = 1.0 / 256.0;

/// The exposure in `bounds` (stops) at which the develop chain renders
/// `rgba` (linear camera RGB, `sw` × `sh`) with `settings` to an encoded
/// median luminance of `target`: the CPU references as
/// [`match_develop_exposure_with`] describes, on every 8th pixel of a
/// large view, bisected to 1/256 stop (the median rises with the
/// exposure). A bound when the target is outside.
pub fn match_rendered_median(rgba: &[f32], sw: usize, sh: usize, settings: &crate::raw::settings::RawDevelopSettings, target: f32, bounds: (f32, f32)) -> f32 {
    use crate::output::{output_reference, OutputSettings, OutputTarget};
    use crate::raw::stage::{scene_reference, tone_settings};
    debug_assert_eq!(rgba.len(), sw * sh * 4);
    let mut settings = settings.clone();
    let output = OutputSettings::sdr(OutputTarget::Srgb, Gamut::Rec2020, false);
    // Every 8th pixel: a median of a fifth of a million samples moves by
    // far less than the bisection's last step, and each step renders an
    // eighth of the pixels. Every stage here is per pixel, so the samples
    // need not stay a picture. The scene tone step (sliders at 0, no
    // areas) is the identity and is left out; the luminance weights and
    // matrices are built once (`working_space::conversion`).
    let stride = if sw * sh >= MATCH_STRIDE * MATCH_MIN_SAMPLES { MATCH_STRIDE } else { 1 };
    let sampled: Vec<f32> = rgba.chunks_exact(4).step_by(stride).flatten().copied().collect();
    let mut lum: Vec<f32> = Vec::with_capacity(sampled.len() / 4);
    let mut median_at = |ev: f32, settings: &mut crate::raw::settings::RawDevelopSettings| -> f32 {
        settings.exposure_ev = ev;
        let scene = scene_reference(&sampled, settings);
        let rendered = crate::tone::tone_reference(&scene, &tone_settings(settings));
        let out = output_reference(&rendered, (sampled.len() / 4) as u32, &output);
        lum.clear();
        lum.extend(out.chunks_exact(4).map(|c| encoded_luma([srgb_decode(c[0]), srgb_decode(c[1]), srgb_decode(c[2])])));
        median(&mut lum).unwrap_or(0.0)
    };
    let (mut lo, mut hi) = bounds;
    if median_at(lo, &mut settings) >= target {
        return lo;
    }
    if median_at(hi, &mut settings) <= target {
        return hi;
    }
    while hi - lo > MATCH_RESOLUTION {
        let mid = (lo + hi) / 2.0;
        if median_at(mid, &mut settings) < target {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    (lo + hi) / 2.0
}
