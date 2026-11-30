//! The watermark: an image laid over an export's photo, the second half of
//! the export photo pass (`engine/src/gpu/shaders/develop/export_photo.wgsl`,
//! `engine/src/develop/export_photo.rs`), after [`crate::output_sharpen`].
//! [`export_photo_reference`] is the whole pass's CPU reference; change it
//! and the shader together.
//!
//! The mark is a straight-alpha RGBA image (the host draws it, text on
//! transparent, at the size of the exported photo) placed 1:1 with its top
//! left pixel at a whole-number (`x`, `y`) of the whole photo. Where it
//! covers a pixel of the photo it is laid on source-over, on the encoded
//! values, as a 2D canvas lays one image on another:
//!
//! ```text
//! a = mark.a · opacity
//! rgb = rgb · (1 − a) + mark.rgb · a
//! ```
//!
//! and the photo's alpha is untouched. A mark that hangs off an edge of the
//! photo is clipped there; nothing of it reaches a frame's border. For the
//! HDR read the arithmetic is done encoded, as output sharpening's is
//! ([`Encoding`]), so the mark's white is SDR white.
//!
//! **Placement.** The pass works on a picture (the screen, or an export's
//! read) that holds the photo in a rectangle ([`Place::photo`]); the
//! rectangle's pixel (0, 0) is pixel [`Place::origin`] of the whole photo.
//! For a tile that is the region's origin, so a tile's mark lands where the
//! whole photo's does; otherwise (0, 0).

use crate::output_sharpen::{luma_plane, sharpen_pixel, Encoding, OutputSharpen, PhotoRect};

pub const OPACITY_MAX: f32 = 1.0;

/// Where a watermark lies and how strongly: its top left pixel in the whole
/// photo, its size in pixels, and its opacity 0 to 1.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Mark {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub opacity: f32,
}

impl Mark {
    /// Fails with a sentence for an empty mark or an opacity that is not
    /// a number from 0 to 1.
    pub fn new(x: i32, y: i32, width: u32, height: u32, opacity: f32) -> Result<Self, String> {
        if width == 0 || height == 0 {
            return Err(format!("A {width}x{height} watermark is empty"));
        }
        if !(opacity.is_finite() && (0.0..=OPACITY_MAX).contains(&opacity)) {
            return Err(format!("A watermark's opacity must be from 0 to 1, not {opacity}"));
        }
        Ok(Self { x, y, width, height, opacity })
    }

    /// The mark's pixel at pixel (`x`, `y`) of the whole photo, if it
    /// covers it.
    pub fn texel_at(&self, x: i64, y: i64) -> Option<(u32, u32)> {
        let (mx, my) = (x - i64::from(self.x), y - i64::from(self.y));
        let inside = (0..i64::from(self.width)).contains(&mx) && (0..i64::from(self.height)).contains(&my);
        inside.then_some((mx as u32, my as u32))
    }

    /// The shader's `u_mark`: x, y, width, height.
    pub fn uniform(&self) -> [f32; 4] {
        [self.x as f32, self.y as f32, self.width as f32, self.height as f32]
    }
}

/// One encoded colour with the mark's pixel `mark` (straight alpha) laid on
/// it at `opacity`. Written as a weighted sum, so an opacity of 0 keeps the
/// colour and an opaque pixel at full opacity gives the mark's exactly.
pub fn lay(rgb: [f32; 3], mark: [f32; 4], opacity: f32) -> [f32; 3] {
    let a = mark[3] * opacity;
    let keep = 1.0 - a;
    [rgb[0] * keep + mark[0] * a, rgb[1] * keep + mark[1] * a, rgb[2] * keep + mark[2] * a]
}

/// A watermark with its pixels: `width × height × 4` straight-alpha floats,
/// rows from the top.
pub struct MarkImage<'a> {
    pub mark: Mark,
    pub pixels: &'a [f32],
}

/// Where the photo lies in the picture the pass works on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Place {
    /// The photo's rectangle in the picture's pixels, `[x, y, width,
    /// height]`; it may reach past the picture.
    pub photo: PhotoRect,
    /// The whole photo's pixel at the rectangle's pixel (0, 0).
    pub origin: [i32; 2],
}

impl Place {
    /// A photo at `photo` that is the whole photo.
    pub const fn photo(photo: PhotoRect) -> Self {
        Self { photo, origin: [0, 0] }
    }
}

/// The export photo pass on the CPU: on a picture (straight-alpha RGBA f32,
/// `width × height`, rows from the top), every pixel inside the photo's
/// rectangle sharpened (`sharpen`, when it draws) and then marked (`mark`),
/// encoded and decoded as `encoding` says. Every other pixel, and every
/// alpha, is as it was; so is a pixel neither step touches. No dither: the
/// screen's is the final blit's, added after.
pub fn export_photo_reference(
    rgba: &[f32],
    width: u32,
    height: u32,
    place: Place,
    sharpen: Option<&OutputSharpen>,
    mark: Option<&MarkImage>,
    encoding: Encoding,
) -> Vec<f32> {
    assert_eq!(rgba.len(), (width * height * 4) as usize);
    if let Some(m) = mark {
        assert_eq!(m.pixels.len(), (m.mark.width * m.mark.height * 4) as usize);
    }
    let sharpen = sharpen.filter(|s| s.draws());
    let plane = sharpen.map(|_| luma_plane(rgba, encoding));
    let mut out = rgba.to_vec();
    let [px, py, pw, ph] = place.photo;
    let (x0, y0) = (px.max(0), py.max(0));
    let (x1, y1) = ((px + pw).min(width as i32), (py + ph).min(height as i32));
    for y in y0..y1 {
        for x in x0..x1 {
            let i = ((y as u32 * width + x as u32) * 4) as usize;
            let whole_x = i64::from(x - px) + i64::from(place.origin[0]);
            let whole_y = i64::from(y - py) + i64::from(place.origin[1]);
            let under = mark.and_then(|m| m.mark.texel_at(whole_x, whole_y).map(|t| (m, t)));
            if sharpen.is_none() && under.is_none() {
                continue;
            }
            let mut c = encoding.encode([rgba[i], rgba[i + 1], rgba[i + 2]]);
            if let (Some(s), Some(plane)) = (sharpen, plane.as_deref()) {
                c = sharpen_pixel(c, plane, width, height, place.photo, x, y, s);
            }
            if let Some((m, (mx, my))) = under {
                let j = ((my * m.mark.width + mx) * 4) as usize;
                c = lay(c, [m.pixels[j], m.pixels[j + 1], m.pixels[j + 2], m.pixels[j + 3]], m.mark.opacity);
            }
            out[i..i + 3].copy_from_slice(&encoding.decode(c));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn picture(w: u32, h: u32) -> Vec<f32> {
        (0..w * h).flat_map(|i| {
            let (x, y) = (i % w, i / w);
            [x as f32 / w as f32, y as f32 / h as f32, 0.5, 0.9]
        }).collect()
    }

    /// A `w`×`h` white mark whose alpha rises across it.
    fn mark_pixels(w: u32, h: u32) -> Vec<f32> {
        (0..w * h).flat_map(|i| [1.0, 1.0, 1.0, ((i % w) + 1) as f32 / w as f32]).collect()
    }

    #[test]
    fn a_mark_is_checked() {
        assert!(Mark::new(0, 0, 4, 4, 0.5).is_ok());
        assert!(Mark::new(-3, 7, 1, 1, 1.0).is_ok());
        assert!(Mark::new(0, 0, 0, 4, 0.5).is_err());
        assert!(Mark::new(0, 0, 4, 4, 1.01).is_err());
        assert!(Mark::new(0, 0, 4, 4, -0.1).is_err());
        assert!(Mark::new(0, 0, 4, 4, f32::NAN).is_err());
    }

    #[test]
    fn an_opacity_of_zero_changes_nothing() {
        let (w, h) = (16, 12);
        let rgba = picture(w, h);
        let pixels = mark_pixels(8, 6);
        let mark = MarkImage { mark: Mark::new(2, 3, 8, 6, 0.0).unwrap(), pixels: &pixels };
        let out = export_photo_reference(&rgba, w, h, Place::photo([0, 0, 16, 12]), None, Some(&mark), Encoding::Display);
        assert_eq!(out, rgba);
    }

    #[test]
    fn a_mark_lies_where_it_is_placed_and_only_there() {
        let (w, h) = (16, 12);
        let rgba = picture(w, h);
        let pixels = mark_pixels(4, 3);
        let mark = MarkImage { mark: Mark::new(5, 6, 4, 3, 0.5).unwrap(), pixels: &pixels };
        let out = export_photo_reference(&rgba, w, h, Place::photo([0, 0, 16, 12]), None, Some(&mark), Encoding::Display);
        for y in 0..h {
            for x in 0..w {
                let i = ((y * w + x) * 4) as usize;
                let covered = (5..9).contains(&x) && (6..9).contains(&y);
                if covered {
                    let a = ((x - 5 + 1) as f32 / 4.0) * 0.5;
                    let expected = lay([rgba[i], rgba[i + 1], rgba[i + 2]], [1.0, 1.0, 1.0, a / 0.5], 0.5);
                    assert_eq!(out[i..i + 3], expected, "({x}, {y})");
                    assert!(out[i] > rgba[i]);
                } else {
                    assert_eq!(out[i..i + 3], rgba[i..i + 3], "({x}, {y}) is not under the mark");
                }
                assert_eq!(out[i + 3], rgba[i + 3], "alpha is untouched");
            }
        }
        // Opacity 1 and an opaque mark pixel: the mark's colour exactly.
        let opaque = [0.2, 0.4, 0.6, 1.0];
        assert_eq!(lay([0.9, 0.1, 0.3], opaque, 1.0), [0.2, 0.4, 0.6]);
    }

    #[test]
    fn a_mark_hanging_off_an_edge_is_clipped() {
        let (w, h) = (16, 12);
        let rgba = picture(w, h);
        let pixels = mark_pixels(6, 6);
        // Off the left and top, and off the right and bottom.
        for (mx, my) in [(-3, -2), (13, 9)] {
            let mark = MarkImage { mark: Mark::new(mx, my, 6, 6, 1.0).unwrap(), pixels: &pixels };
            let out = export_photo_reference(&rgba, w, h, Place::photo([0, 0, 16, 12]), None, Some(&mark), Encoding::Display);
            let changed: Vec<(u32, u32)> = (0..w * h).filter(|&i| out[(i * 4) as usize] != rgba[(i * 4) as usize]).map(|i| (i % w, i / w)).collect();
            let expected = ((mx.max(0))..((mx + 6).min(16))).count() * ((my.max(0))..((my + 6).min(12))).count();
            assert_eq!(changed.len(), expected, "mark at ({mx}, {my})");
            // The mark's own pixel (3, 2) lands at whole pixel (mx + 3, my + 2).
            let (x, y) = ((mx + 3) as u32, (my + 2) as u32);
            if x < w && y < h {
                let i = ((y * w + x) * 4) as usize;
                let a = 4.0 / 6.0;
                assert_eq!(out[i], rgba[i] * (1.0 - a) + a);
            }
        }
    }

    #[test]
    fn a_tile_places_its_mark_by_its_origin() {
        // The whole photo, then its rectangle at (6, 4) as a tile would hold
        // it: the same pixels come out at the same whole-photo places.
        let (w, h) = (20, 14);
        let rgba = picture(w, h);
        let pixels = mark_pixels(7, 5);
        let mark = MarkImage { mark: Mark::new(4, 3, 7, 5, 0.8).unwrap(), pixels: &pixels };
        let whole = export_photo_reference(&rgba, w, h, Place::photo([0, 0, 20, 14]), None, Some(&mark), Encoding::Display);
        let (tx, ty, tw, th) = (6u32, 4u32, 10u32, 8u32);
        let tile: Vec<f32> = (0..tw * th).flat_map(|i| {
            let j = (((ty + i / tw) * w + tx + i % tw) * 4) as usize;
            rgba[j..j + 4].to_vec()
        }).collect();
        let place = Place { photo: [0, 0, tw as i32, th as i32], origin: [tx as i32, ty as i32] };
        let out = export_photo_reference(&tile, tw, th, place, None, Some(&mark), Encoding::Display);
        for i in 0..tw * th {
            let j = (((ty + i / tw) * w + tx + i % tw) * 4) as usize;
            assert_eq!(out[(i * 4) as usize..(i * 4 + 4) as usize], whole[j..j + 4]);
        }
    }

    #[test]
    fn outside_the_photos_rectangle_nothing_changes() {
        let (w, h) = (16, 12);
        let rgba = picture(w, h);
        let pixels = mark_pixels(16, 12);
        let mark = MarkImage { mark: Mark::new(0, 0, 16, 12, 1.0).unwrap(), pixels: &pixels };
        let s = OutputSharpen::new(2.0, 1.0, 0.2).unwrap();
        let photo = [3, 2, 8, 6];
        let out = export_photo_reference(&rgba, w, h, Place::photo(photo), Some(&s), Some(&mark), Encoding::Display);
        for y in 0..h as i32 {
            for x in 0..w as i32 {
                let i = ((y * w as i32 + x) * 4) as usize;
                let inside = (3..11).contains(&x) && (2..8).contains(&y);
                assert_eq!(out[i..i + 3] != rgba[i..i + 3], inside, "({x}, {y})");
            }
        }
        // The mark's pixel (0, 0) is at the rectangle's pixel (0, 0).
        let i = ((2 * w + 3) * 4) as usize;
        assert!(out[i] > rgba[i]);
    }

    #[test]
    fn the_mark_is_laid_on_the_encoded_values_of_a_linear_picture() {
        // An opaque white mark at full opacity on linear light gives SDR
        // white, 1.0; at half opacity, half way in the encoding.
        let (w, h) = (4, 1);
        let rgba: Vec<f32> = (0..w * h).flat_map(|_| [0.18, 0.18, 0.18, 1.0]).collect();
        let white = [1.0f32, 1.0, 1.0, 1.0];
        let full = MarkImage { mark: Mark::new(0, 0, 1, 1, 1.0).unwrap(), pixels: &white };
        let out = export_photo_reference(&rgba, w, h, Place::photo([0, 0, 4, 1]), None, Some(&full), Encoding::Linear);
        assert!((out[0] - 1.0).abs() < 1e-6);
        assert_eq!(out[4..], rgba[4..]);
        let half = MarkImage { mark: Mark::new(0, 0, 1, 1, 0.5).unwrap(), pixels: &white };
        let out = export_photo_reference(&rgba, w, h, Place::photo([0, 0, 4, 1]), None, Some(&half), Encoding::Linear);
        let e = crate::working_space::srgb_encode(0.18);
        assert!((out[0] - crate::working_space::srgb_decode(e + (1.0 - e) * 0.5)).abs() < 1e-6);
    }

    #[test]
    fn sharpening_comes_before_the_mark() {
        // An opaque mark at full opacity covers the sharpened pixel entirely.
        let (w, h) = (12, 6);
        let rgba: Vec<f32> = (0..w * h).flat_map(|i| if i % w < 6 { [0.2, 0.2, 0.2, 1.0] } else { [0.8, 0.8, 0.8, 1.0] }).collect();
        let s = OutputSharpen::new(3.0, 1.0, 0.3).unwrap();
        let ink = [0.0f32, 0.5, 1.0, 1.0];
        let mark = MarkImage { mark: Mark::new(6, 2, 1, 1, 1.0).unwrap(), pixels: &ink };
        let out = export_photo_reference(&rgba, w, h, Place::photo([0, 0, 12, 6]), Some(&s), Some(&mark), Encoding::Display);
        let i = ((2 * w + 6) * 4) as usize;
        assert_eq!(out[i..i + 4], [0.0, 0.5, 1.0, 1.0]);
        let j = ((3 * w + 6) * 4) as usize;
        assert!(out[j] > 0.8, "the pixel beside it is sharpened");
    }
}
