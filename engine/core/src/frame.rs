//! The export frame: a photo placed on a canvas of its own size or a fixed
//! one, with a background, a border with rounded corners outside and
//! inside, and optionally a film edge. The CPU reference of
//! `engine/src/gpu/shaders/develop/frame.wgsl`; change them together.
//!
//! The frame is not part of the develop chain: it is drawn over the
//! picture after the output step, in the file's own encoding, when an
//! export or its preview asks for it (`setExportFrame`). Where the frame
//! covers part of a pixel of the photo, the two are mixed as sRGB-encoded
//! values, also in an HDR file's picture, which holds linear light
//! ([`blend`]): the SDR and HDR pictures of one gain-map file then agree at
//! the frame's soft edges. The photo's pixels
//! are not resampled by it: the photo arrives at the size of its rectangle
//! and each of its pixels lands on one pixel of the canvas.
//!
//! `setExportFrame` takes [`VALUES_LEN`] floats, in canvas pixels counted
//! from the top left:
//! `[canvasWidth, canvasHeight,
//!   photoX, photoY, photoWidth, photoHeight,
//!   borderX, borderY, borderWidth, borderHeight,
//!   outerRadius, innerRadius,
//!   backgroundR, G, B, borderR, G, B,
//!   filmEdge 0..1, seed]`.
//! The photo's rectangle holds whole numbers and lies inside the border's
//! (the border's outer edge), which lies inside the canvas. The colours are
//! sRGB-encoded, 0 to 1; [`colour_for`] takes each to the encoding of the
//! picture it is drawn over.
//!
//! **Plain frame.** A pixel is the photo inside the photo's rounded
//! rectangle (`innerRadius`), the border's colour between that and the
//! border's rounded rectangle (`outerRadius`), and the background outside
//! it. Each edge is antialiased over one pixel through a signed distance,
//! as Lopsy's border is (`frame_fill.wgsl`).
//!
//! **Film edge** (`filmEdge` above 0; 1 is the whole effect). The border
//! becomes the unexposed film around a negative's frame (the rebate) and
//! the photo's edge the shadow of the camera's film gate, as scans of 35 mm
//! negatives and contact sheets show them: a crisp edge that is not
//! pixel-hard, nearly but not quite straight, with small rounded corners,
//! against film that is dark in a positive and not perfectly even. It is
//! meant to be subtle. With `s` the photo's shorter side (24 mm of a 35 mm
//! frame):
//! - the gate's corners are rounded, each by its own radius between
//!   [`CORNER_LOW`] and [`CORNER_HIGH`] of [`GATE_RADIUS`] `· s` (about
//!   0.3 mm, a little different at each corner, as one gate's are), never
//!   less than the border's own inner radius. The radius is the edge's as
//!   drawn: the distance it is measured through is rounded by that much
//!   more than the edge is moved in;
//! - the edge is not ruler-straight: its distance is moved by value noise
//!   ([`wobble`]), a slow wander of [`WOBBLE_SLOW`] `· s` over cells of
//!   [`WOBBLE_SLOW_CELL`] `· s` (a few hundredths of a millimetre along
//!   some centimetres), a much fainter one of [`WOBBLE_FINE`] `· s` over
//!   cells of [`WOBBLE_FINE_CELL`] `· s`, and the grain's own roughness,
//!   [`EDGE_GRAIN`] `· s` over the grain's cells, so that close up the edge
//!   is not a drawn curve. The slow cells are measured in `s`, so a
//!   preview and a full-size export have the same edge;
//! - it is a little soft, and not equally all the way round: the photo
//!   fades over `±` [`SOFTNESS`] `· s` (about a tenth of a millimetre in
//!   all) times a factor between [`SOFT_LOW`] and [`SOFT_HIGH`] that
//!   drifts over cells of [`SOFT_CELL`] `· s`, never less than the plain
//!   edge's half pixel;
//! - it lies wholly inside the photo's rectangle, as a gate's shadow lies
//!   inside the picture the lens threw: the edge is moved in by its
//!   softness and by the most it can wander, so the photo gives up a sliver
//!   at each side (under one per cent of `s`), nothing outside its own
//!   pixels ever shows, and no light of the picture reaches the border:
//!   scans show none there;
//! - the film is not perfectly even: the border's colour is moved by grain,
//!   up to `±` [`GRAIN`] over cells of [`GRAIN_CELL`] `· s` (at least a
//!   pixel), and by a slow unevenness of up to `±` [`MOTTLE`] over cells of
//!   [`MOTTLE_CELL`] `· s`, both laid over the whole canvas from its top
//!   left corner. The colour is moved as an sRGB-encoded one, whatever the
//!   picture's encoding: [`Colours::border_uneven`] holds the border's
//!   colour moved by steps from the most it darkens to the most it
//!   lightens, each taken to the picture's encoding, and a pixel reads
//!   between two of them. Moved in the picture's own encoding instead, an
//!   HDR file's border, which holds linear light, was lightened by ten
//!   times as much as an SDR file's.
//!
//! Nothing else of a film strip is imitated: no perforations, no edge
//! printing, no maker's name.
//!
//! Everything a pixel needs is its own position, so the frame at one
//! pixel never depends on another pixel of the frame.

use crate::finish::hash;
use crate::output::{encode, OutputTarget, Transfer};
use crate::colorimetry::{apply, conversion, srgb_decode, srgb_encode, Gamut};

/// Floats `setExportFrame` takes.
pub const VALUES_LEN: usize = 20;

/// The largest canvas side.
pub const MAX_SIDE: f32 = 65_536.0;

/// The film gate's corner radius, of the photo's shorter side, and the
/// share of it each corner takes, least and most.
pub const GATE_RADIUS: f32 = 0.012;
pub const CORNER_LOW: f32 = 0.85;
pub const CORNER_HIGH: f32 = 1.15;
/// Half the width the photo fades over at a film edge, of the shorter
/// side; the factor it is multiplied by round the frame, least and most,
/// and the cell that factor drifts over, of the shorter side.
pub const SOFTNESS: f32 = 0.002;
pub const SOFT_LOW: f32 = 0.75;
pub const SOFT_HIGH: f32 = 1.45;
pub const SOFT_CELL: f32 = 0.7;
/// The slow wander of a film edge, of the shorter side, and its cell.
pub const WOBBLE_SLOW: f32 = 0.0012;
pub const WOBBLE_SLOW_CELL: f32 = 0.16;
/// The fine roughness of a film edge, of the shorter side, and its cell.
pub const WOBBLE_FINE: f32 = 0.0003;
pub const WOBBLE_FINE_CELL: f32 = 0.021;
/// The grain's roughness in a film edge's place, of the shorter side, over the grain's cells.
pub const EDGE_GRAIN: f32 = 0.0003;
/// How far the film's grain moves the border's colour, each way.
pub const GRAIN: f32 = 0.022;
/// The grain's cell, of the shorter side; never under a pixel.
pub const GRAIN_CELL: f32 = 0.0012;
/// How far the film's slow unevenness moves the border's colour, each way, and its cell, of the shorter side.
pub const MOTTLE: f32 = 0.012;
pub const MOTTLE_CELL: f32 = 0.22;
/// The most the film's unevenness moves the border's colour, each way.
pub const UNEVEN_END: f32 = GRAIN + MOTTLE;
/// How many colours [`Colours::border_uneven`] holds, from the border
/// darkened by [`UNEVEN_END`] to it lightened by as much.
pub const UNEVEN_STEPS: usize = 9;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Frame {
    /// The canvas: the finished picture's width and height.
    pub canvas: [f32; 2],
    /// Where the photo lies: x, y, width, height, whole numbers.
    pub photo: [f32; 4],
    /// The border's outer edge: x, y, width, height.
    pub border: [f32; 4],
    pub outer_radius: f32,
    pub inner_radius: f32,
    /// sRGB-encoded.
    pub background: [f32; 3],
    /// sRGB-encoded.
    pub border_color: [f32; 3],
    /// 0 for a plain edge, up to 1 for the film edge.
    pub film: f32,
    pub seed: u32,
}

fn is_whole(v: f32) -> bool {
    v.fract() == 0.0
}

fn half_short(rect: [f32; 4]) -> f32 {
    0.5 * rect[2].min(rect[3])
}

impl Frame {
    pub fn from_values(v: &[f32]) -> Result<Self, String> {
        if v.len() != VALUES_LEN || !v.iter().all(|x| x.is_finite()) {
            return Err(format!("An export frame is {VALUES_LEN} finite floats"));
        }
        let canvas = [v[0], v[1]];
        let photo = [v[2], v[3], v[4], v[5]];
        let border = [v[6], v[7], v[8], v[9]];
        if !canvas.iter().all(|&s| is_whole(s) && (1.0..=MAX_SIDE).contains(&s)) {
            return Err(format!("An export frame's canvas is {}x{}: each side must be a whole number from 1 to {MAX_SIDE}", v[0], v[1]));
        }
        if !photo.iter().all(|&s| is_whole(s)) || photo[2] < 1.0 || photo[3] < 1.0 {
            return Err("An export frame's photo rectangle must hold whole numbers and at least one pixel".to_string());
        }
        let inside = |inner: [f32; 4], outer: [f32; 4]| {
            inner[0] >= outer[0] && inner[1] >= outer[1] && inner[0] + inner[2] <= outer[0] + outer[2] && inner[1] + inner[3] <= outer[1] + outer[3]
        };
        if !inside(photo, border) || !inside(border, [0.0, 0.0, canvas[0], canvas[1]]) {
            return Err("An export frame's photo must lie inside its border, and the border inside the canvas".to_string());
        }
        Ok(Self {
            canvas,
            photo,
            border,
            outer_radius: v[10].clamp(0.0, half_short(border)),
            inner_radius: v[11].clamp(0.0, half_short(photo)),
            background: [v[12], v[13], v[14]].map(|c| c.clamp(0.0, 1.0)),
            border_color: [v[15], v[16], v[17]].map(|c| c.clamp(0.0, 1.0)),
            film: v[18].clamp(0.0, 1.0),
            seed: v[19].abs().min(16_777_216.0) as u32,
        })
    }

    pub fn canvas_size(&self) -> (u32, u32) {
        (self.canvas[0] as u32, self.canvas[1] as u32)
    }

    pub fn photo_size(&self) -> (u32, u32) {
        (self.photo[2] as u32, self.photo[3] as u32)
    }

    /// The frame with its two colours taken to `target`'s encoding.
    pub fn colours_for(&self, target: OutputTarget) -> Colours {
        Colours {
            background: colour_for(target, self.background),
            border: colour_for(target, self.border_color),
            border_uneven: self.uneven_steps().map(|c| colour_for(target, c)),
            linear: target.transfer() == Transfer::Linear,
        }
    }

    /// The border's sRGB-encoded colour moved by the film's unevenness, in
    /// even steps from −[`UNEVEN_END`] to +[`UNEVEN_END`], kept within 0..1.
    fn uneven_steps(&self) -> [[f32; 3]; UNEVEN_STEPS] {
        std::array::from_fn(|i| {
            let moved = UNEVEN_END * (2.0 * i as f32 / (UNEVEN_STEPS - 1) as f32 - 1.0);
            self.border_color.map(|c| (c + moved).clamp(0.0, 1.0))
        })
    }

    /// The frame's colours as they are: for a picture that holds
    /// sRGB-encoded values.
    pub fn colours(&self) -> Colours {
        Colours { background: self.background, border: self.border_color, border_uneven: self.uneven_steps(), linear: false }
    }
}

/// A frame's colours in the encoding of the picture it is drawn over.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Colours {
    pub background: [f32; 3],
    pub border: [f32; 3],
    /// The border moved by a film edge's unevenness: [`UNEVEN_STEPS`]
    /// colours from the darkest it gets to the lightest, moved as sRGB
    /// values and then taken to the picture's encoding.
    pub border_uneven: [[f32; 3]; UNEVEN_STEPS],
    /// The picture holds linear light (an HDR file's). The photo and the
    /// frame are then mixed as sRGB-encoded values ([`blend`]), as they are
    /// in an SDR picture, so that an edge the frame softens is the same
    /// in both.
    pub linear: bool,
}

impl Colours {
    /// The border's colour where a film edge's unevenness moves it by
    /// `moved` (sRGB-encoded, within ±[`UNEVEN_END`]): read between the two
    /// nearest of [`Colours::border_uneven`].
    pub fn border_moved(&self, moved: f32) -> [f32; 3] {
        let t = (moved / UNEVEN_END * 0.5 + 0.5).clamp(0.0, 1.0) * (UNEVEN_STEPS - 1) as f32;
        let i = (t.floor() as usize).min(UNEVEN_STEPS - 2);
        mix(self.border_uneven[i], self.border_uneven[i + 1], t - i as f32)
    }
}

/// An sRGB-encoded colour as `target` holds it: its primaries and its
/// transfer curve (linear for an HDR file's picture, where 1.0 is SDR
/// white). sRGB comes back as it went in, so white is exactly 1.
pub fn colour_for(target: OutputTarget, srgb: [f32; 3]) -> [f32; 3] {
    if target.gamut() == Gamut::Srgb {
        return srgb;
    }
    // A grey stays that grey (each row of the matrix sums to 1 only to
    // rounding), and white stays exactly 1 (the sRGB curve at 1 decodes a
    // hair under it).
    if srgb[0] == srgb[1] && srgb[1] == srgb[2] {
        let grey = match target.transfer() {
            Transfer::Srgb => srgb[0],
            _ if srgb[0] >= 1.0 => 1.0,
            transfer => encode(srgb_decode(srgb[0]), transfer),
        };
        return [grey; 3];
    }
    let linear = apply(&conversion(Gamut::Srgb, target.gamut()), srgb.map(srgb_decode));
    linear.map(|v| encode(v.max(0.0), target.transfer()))
}

fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn mix(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

/// The photo's colour `under` with the frame's `colour` over it, covering
/// `cover` of the pixel. In a picture of linear light (`linear`) the two
/// are mixed as sRGB-encoded values (the curve extended past 0 and 1) and
/// the result decoded, as an SDR picture mixes them: mixed in linear light
/// instead, the soft edge of a film edge was much brighter in an HDR file
/// than in the SDR picture of the same file, and a gain map between the two
/// held a ring of gains of up to two stops there, which set the file's
/// headroom.
pub fn blend(under: [f32; 3], colour: [f32; 3], cover: f32, linear: bool) -> [f32; 3] {
    if !linear || cover <= 0.0 {
        return mix(under, colour, cover);
    }
    if cover >= 1.0 {
        return colour;
    }
    mix(under.map(srgb_encode), colour.map(srgb_encode), cover).map(srgb_decode)
}

/// The signed distance from `p` to the rounded rectangle `rect` (x, y,
/// width, height) of corner radius `r`: negative inside.
pub fn sd_round_rect(p: [f32; 2], rect: [f32; 4], r: f32) -> f32 {
    let (hx, hy) = (rect[2] * 0.5, rect[3] * 0.5);
    let qx = (p[0] - (rect[0] + hx)).abs() - hx + r;
    let qy = (p[1] - (rect[1] + hy)).abs() - hy + r;
    let (ox, oy) = (qx.max(0.0), qy.max(0.0));
    (ox * ox + oy * oy).sqrt() + qx.max(qy).min(0.0) - r
}

fn value_noise(x: f32, y: f32, cell: f32, seed: u32) -> f32 {
    let (gx, gy) = (x / cell, y / cell);
    let (ix, iy) = (gx.floor(), gy.floor());
    let (fx, fy) = (smoothstep(0.0, 1.0, gx - ix), smoothstep(0.0, 1.0, gy - iy));
    // The lattice starts two cells outside the photo, where the edge's far side is.
    let (ix, iy) = ((ix + 4.0).max(0.0) as u32, (iy + 4.0).max(0.0) as u32);
    let n00 = hash(ix, iy, seed);
    let n10 = hash(ix + 1, iy, seed);
    let n01 = hash(ix, iy + 1, seed);
    let n11 = hash(ix + 1, iy + 1, seed);
    let top = n00 + fx * (n10 - n00);
    let bottom = n01 + fx * (n11 - n01);
    top + fy * (bottom - top)
}

/// How far a film edge's slow wander and fine roughness move it at
/// `local`, a point measured from the photo's top left corner, for a photo
/// of shorter side `short`: pixels, positive toward the photo's inside.
pub fn wobble(local: [f32; 2], short: f32, seed: u32) -> f32 {
    let slow = value_noise(local[0], local[1], WOBBLE_SLOW_CELL * short, seed) - 0.5;
    let fine = value_noise(local[0], local[1], WOBBLE_FINE_CELL * short, seed.wrapping_add(1)) - 0.5;
    2.0 * short * (WOBBLE_SLOW * slow + WOBBLE_FINE * fine)
}

/// The share of [`GATE_RADIUS`] the corner nearest `local` takes: one of
/// four, picked by the seed.
pub fn corner_share(local: [f32; 2], size: [f32; 2], seed: u32) -> f32 {
    let quadrant = u32::from(local[0] > 0.5 * size[0]) + 2 * u32::from(local[1] > 0.5 * size[1]);
    CORNER_LOW + (CORNER_HIGH - CORNER_LOW) * hash(quadrant, 0, seed.wrapping_add(5))
}

/// What the frame puts over the photo at canvas point `p` (a pixel's
/// centre): its colour, and how much of the pixel it covers (1 where the
/// photo does not show).
pub fn frame_at(frame: &Frame, colours: &Colours, p: [f32; 2]) -> ([f32; 3], f32) {
    let outer = 1.0 - smoothstep(-0.5, 0.5, sd_round_rect(p, frame.border, frame.outer_radius));
    let colour = mix(colours.background, colours.border, outer);
    if frame.film <= 0.0 {
        let inner = 1.0 - smoothstep(-0.5, 0.5, sd_round_rect(p, frame.photo, frame.inner_radius));
        return (colour, 1.0 - inner);
    }
    let size = [frame.photo[2], frame.photo[3]];
    let short = size[0].min(size[1]);
    let local = [p[0] - frame.photo[0], p[1] - frame.photo[1]];
    let grain_cell = (GRAIN_CELL * short).max(1.0);
    let share = SOFT_LOW + (SOFT_HIGH - SOFT_LOW) * value_noise(local[0], local[1], SOFT_CELL * short, frame.seed.wrapping_add(3));
    let soft = (SOFTNESS * short * frame.film * share).max(0.5);
    // Moved in by the most it can wander and by its softness: at the rectangle's side the border covers all.
    let reach = short * (WOBBLE_SLOW + WOBBLE_FINE + EDGE_GRAIN);
    let rough = 2.0 * short * EDGE_GRAIN * (value_noise(p[0], p[1], grain_cell, frame.seed.wrapping_add(4)) - 0.5);
    let wander = (wobble(local, short, frame.seed) + rough + reach).max(0.0);
    // An edge moved in by a distance has corners that much tighter: the rounding makes up for it.
    let gate = frame.inner_radius.max(GATE_RADIUS * short * frame.film * corner_share(local, size, frame.seed));
    let radius = (gate + frame.film * reach + soft).min(0.5 * short);
    let d = sd_round_rect(p, frame.photo, radius) + frame.film * wander + soft;
    let cover = smoothstep(-soft, soft, d);
    if cover <= 0.0 {
        return (colour, 0.0);
    }
    // The film's grain and slow unevenness, where the border shows. Over the canvas, not the photo: the border
    // reaches far outside the photo, where a lattice counted from the photo's corner runs out.
    let grain = 2.0 * GRAIN * (value_noise(p[0], p[1], grain_cell, frame.seed.wrapping_add(2)) - 0.5);
    let mottle = 2.0 * MOTTLE * (value_noise(p[0], p[1], MOTTLE_CELL * short, frame.seed.wrapping_add(6)) - 0.5);
    (mix(colours.background, colours.border_moved(frame.film * (grain + mottle)), outer), cover)
}

/// The framed picture: `photo` (straight RGBA, the frame's photo size, rows
/// from the top) on the frame's canvas, as `frame.wgsl` draws it into a
/// texture. The result is opaque RGBA of the canvas's size.
pub fn frame_reference(photo: &[f32], frame: &Frame, colours: &Colours) -> Vec<f32> {
    let (cw, ch) = (frame.canvas[0] as usize, frame.canvas[1] as usize);
    let (pw, ph) = (frame.photo[2] as usize, frame.photo[3] as usize);
    let (ox, oy) = (frame.photo[0] as isize, frame.photo[1] as isize);
    let texel = |x: isize, y: isize| -> [f32; 3] {
        let (x, y) = (x.clamp(0, pw as isize - 1) as usize, y.clamp(0, ph as isize - 1) as usize);
        let i = (y * pw + x) * 4;
        [photo[i], photo[i + 1], photo[i + 2]]
    };
    let mut out = vec![0.0f32; cw * ch * 4];
    for y in 0..ch {
        for x in 0..cw {
            let p = [x as f32 + 0.5, y as f32 + 0.5];
            let (colour, cover) = frame_at(frame, colours, p);
            let under = texel(x as isize - ox, y as isize - oy);
            let c = blend(under, colour, cover, colours.linear);
            let i = (y * cw + x) * 4;
            out[i..i + 3].copy_from_slice(&c);
            out[i + 3] = 1.0;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn values(film: f32) -> [f32; VALUES_LEN] {
        // A 40×30 photo with a 5 px border, on a 60×60 canvas.
        [60.0, 60.0, 10.0, 15.0, 40.0, 30.0, 5.0, 10.0, 50.0, 40.0, 6.0, 4.0, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0, film, 7.0]
    }

    fn grey_photo(frame: &Frame, v: f32) -> Vec<f32> {
        let (w, h) = frame.photo_size();
        [v, v, v, 1.0].repeat((w * h) as usize)
    }

    fn at(out: &[f32], frame: &Frame, x: usize, y: usize) -> [f32; 3] {
        let i = (y * frame.canvas[0] as usize + x) * 4;
        [out[i], out[i + 1], out[i + 2]]
    }

    #[test]
    fn values_are_checked() {
        assert!(Frame::from_values(&values(0.0)).is_ok());
        assert!(Frame::from_values(&values(0.0)[..19]).is_err());
        let mut v = values(0.0);
        v[2] = 10.5;
        assert!(Frame::from_values(&v).is_err(), "the photo's place is a whole number");
        let mut v = values(0.0);
        v[6] = 12.0;
        assert!(Frame::from_values(&v).is_err(), "the photo lies inside the border");
        let mut v = values(0.0);
        v[8] = 70.0;
        assert!(Frame::from_values(&v).is_err(), "the border lies inside the canvas");
        let mut v = values(0.0);
        v[10] = 500.0;
        v[11] = 500.0;
        let f = Frame::from_values(&v).unwrap();
        assert_eq!((f.outer_radius, f.inner_radius), (20.0, 15.0), "radii stop at half the shorter side");
    }

    #[test]
    fn a_plain_frame_is_photo_border_and_background() {
        let frame = Frame::from_values(&values(0.0)).unwrap();
        let out = frame_reference(&grey_photo(&frame, 0.5), &frame, &frame.colours());
        assert_eq!(out.len(), 60 * 60 * 4);
        assert_eq!(at(&out, &frame, 30, 30), [0.5; 3], "the photo, untouched");
        assert_eq!(at(&out, &frame, 30, 12), [0.0; 3], "the border above the photo");
        assert_eq!(at(&out, &frame, 30, 3), [1.0; 3], "the background above the border");
        assert_eq!(at(&out, &frame, 0, 0), [1.0; 3]);
        // The border's outer corner is rounded: its corner pixel is background.
        assert_eq!(at(&out, &frame, 5, 10), [1.0; 3]);
        // The photo's corner is rounded: its corner pixel is border.
        assert_eq!(at(&out, &frame, 10, 15), [0.0; 3]);
        // Every pixel of the photo's middle rows and columns is the photo, to its last pixel.
        assert_eq!(at(&out, &frame, 10, 30), [0.5; 3]);
        assert_eq!(at(&out, &frame, 49, 30), [0.5; 3]);
        assert_eq!(at(&out, &frame, 9, 30), [0.0; 3]);
        assert_eq!(at(&out, &frame, 50, 30), [0.0; 3]);
    }

    #[test]
    fn square_corners_keep_every_photo_pixel() {
        let mut v = values(0.0);
        v[10] = 0.0;
        v[11] = 0.0;
        let frame = Frame::from_values(&v).unwrap();
        let out = frame_reference(&grey_photo(&frame, 0.25), &frame, &frame.colours());
        for (x, y) in [(10, 15), (49, 15), (10, 44), (49, 44)] {
            assert_eq!(at(&out, &frame, x, y), [0.25; 3], "the photo's corner pixel at {x}, {y}");
        }
        for (x, y) in [(9, 15), (10, 14), (50, 44), (49, 45)] {
            assert_eq!(at(&out, &frame, x, y), [0.0; 3], "the border beside the corner at {x}, {y}");
        }
        assert_eq!(at(&out, &frame, 4, 30), [1.0; 3]);
        assert_eq!(at(&out, &frame, 5, 30), [0.0; 3]);
    }

    #[test]
    fn a_film_edge_is_soft_uneven_and_wholly_inside_the_photo() {
        // A 2400 × 1600 photo, as wide as a screen shows one: a tenth of a millimetre of film is some 7 pixels.
        let v = [2800.0, 2000.0, 200.0, 200.0, 2400.0, 1600.0, 0.0, 0.0, 2800.0, 2000.0, 0.0, 0.0, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 1.0, 3.0];
        let frame = Frame::from_values(&v).unwrap();
        let colours = frame.colours();
        let cover = |p: [f32; 2]| frame_at(&frame, &colours, p).1;
        // Nothing of the photo shows outside its rectangle, in the first pixels beyond any side, anywhere along it.
        for i in 0..200 {
            let along = 210.5 + 7.0 * i as f32;
            for p in [[199.5, along], [2600.5, along], [along, 199.5], [along, 1800.5]] {
                assert_eq!(cover(p), 1.0, "the photo shows outside its rectangle, at {p:?}");
            }
        }
        // Deep inside, the photo shows whole; outside, the border does: its colour, moved only by the film's unevenness.
        assert_eq!(cover([1400.5, 1000.5]), 0.0);
        for p in [[40.5, 1000.5], [198.5, 1000.5], [1400.5, 12.5]] {
            let (colour, cover) = frame_at(&frame, &colours, p);
            assert_eq!(cover, 1.0);
            assert!(colour.iter().all(|&c| (c - 0.2).abs() <= GRAIN + MOTTLE + 1e-6), "{colour:?} at {p:?}");
        }
        // The grain differs from place to place, across the border and down it, far from the photo too.
        for (dx, dy) in [(7.0, 0.0), (0.0, 7.0)] {
            let grains: Vec<f32> = (0..24).map(|i| frame_at(&frame, &colours, [8.5 + dx * i as f32, 8.5 + dy * i as f32]).0[0]).collect();
            let (low, high) = grains.iter().fold((f32::MAX, f32::MIN), |(l, h), &x| (l.min(x), h.max(x)));
            assert!(high - low > GRAIN * 0.5, "the border's grain spans {} along ({dx}, {dy})", high - low);
        }
        // The edge is a little soft: across it the cover rises through a few pixels, not one and not dozens.
        let covers: Vec<f32> = (0..30).map(|i| cover([216.5 - i as f32, 1000.5])).collect();
        assert!(covers.windows(2).filter(|w| w[1] < w[0] - 0.05).count() == 0, "{covers:?}");
        let partial = covers.iter().filter(|&&c| c > 0.02 && c < 0.98).count();
        assert!((3..=12).contains(&partial), "the edge is {partial} pixels wide: {covers:?}");
        // And nearly but not quite straight: where it crosses half differs along the edge, by a few pixels at most.
        let crossing = |y: f32| (0..800).map(|i| 185.0 + i as f32 * 0.05).find(|&x| cover([x, y]) < 0.5).unwrap();
        let places: Vec<f32> = (0..20).map(|i| crossing(300.5 + 70.0 * i as f32)).collect();
        let (low, high) = places.iter().fold((f32::MAX, f32::MIN), |(l, h), &x| (l.min(x), h.max(x)));
        assert!(high - low > 0.5 && high - low < 6.0, "the edge wanders by {} px: {places:?}", high - low);
        // The corners are not all one radius.
        let size = [2400.0, 1600.0];
        let shares: Vec<f32> = [[1.0, 1.0], [2399.0, 1.0], [1.0, 1599.0], [2399.0, 1599.0]].iter().map(|&l| corner_share(l, size, 3)).collect();
        assert!(shares.iter().all(|&s| (CORNER_LOW..=CORNER_HIGH).contains(&s)), "{shares:?}");
        assert!(shares.iter().any(|&s| (s - shares[0]).abs() > 0.05), "{shares:?}");
    }

    /// The film's unevenness is the same picture in every encoding: an
    /// HDR file's border, held in linear light, is the SDR file's border
    /// taken to linear light, not the border lightened by the same number.
    #[test]
    fn a_film_edges_unevenness_is_the_same_in_an_hdr_file() {
        // Film black, as the dialog sets it.
        let v = [2800.0, 2000.0, 200.0, 200.0, 2400.0, 1600.0, 0.0, 0.0, 2800.0, 2000.0, 0.0, 0.0, 1.0, 1.0, 1.0, 0.043, 0.043, 0.047, 1.0, 3.0];
        let frame = Frame::from_values(&v).unwrap();
        let (sdr, hdr) = (frame.colours(), frame.colours_for(OutputTarget::LinearRec2020));
        let mut lightest = 0.0f32;
        for i in 0..400 {
            let p = [20.5 + 6.0 * i as f32, 40.5 + (i % 7) as f32 * 9.0];
            let (encoded, cover) = frame_at(&frame, &sdr, p);
            let (linear, _) = frame_at(&frame, &hdr, p);
            assert_eq!(cover, 1.0);
            let expected = colour_for(OutputTarget::LinearRec2020, encoded);
            for c in 0..3 {
                assert!((linear[c] - expected[c]).abs() < 2e-4, "{linear:?} against {expected:?} at {p:?}");
            }
            lightest = lightest.max(linear[1]);
        }
        // sRGB 0.043 + 0.034 is 0.0068 of linear light; added in linear light it was 0.037.
        assert!(lightest < 0.008, "the border reaches {lightest} in linear light");
        // An sRGB picture's border is moved exactly as before.
        let (colour, _) = frame_at(&frame, &sdr, [40.5, 1000.5]);
        assert!((colour[0] - 0.043).abs() <= UNEVEN_END + 1e-6 && colour[0] != 0.043);
    }

    /// A gain-map file's two pictures, framed with a film edge: an SDR one
    /// (sRGB-encoded) and an HDR one (linear Rec. 2020) whose photo is
    /// twice as bright, a gain of one stop. At the soft edge each channel's
    /// gain stays between the frame's (none) and the photo's: before the
    /// frame was mixed as encoded values in the HDR picture too, the edge
    /// held gains of up to two stops, a ring that set the file's headroom.
    #[test]
    fn a_film_edge_has_no_ring_of_gains_between_the_sdr_and_hdr_pictures() {
        let v = [400.0, 300.0, 20.0, 20.0, 360.0, 260.0, 0.0, 0.0, 400.0, 300.0, 0.0, 0.0, 1.0, 1.0, 1.0, 0.043, 0.043, 0.047, 1.0, 3.0];
        let frame = Frame::from_values(&v).unwrap();
        let (pw, ph) = frame.photo_size();
        // A blue sky as the SDR picture holds it, and its HDR rendition: each channel twice the light.
        let sky_encoded = [0.47f32, 0.65, 1.0];
        let sky_linear = sky_encoded.map(srgb_decode);
        let to_2020 = conversion(Gamut::Srgb, Gamut::Rec2020);
        let hdr_sky = apply(&to_2020, sky_linear.map(|c| 2.0 * c));
        let photo = |c: [f32; 3]| -> Vec<f32> { (0..pw * ph).flat_map(|_| [c[0], c[1], c[2], 1.0]).collect() };
        let sdr = frame_reference(&photo(sky_encoded), &frame, &frame.colours());
        let hdr = frame_reference(&photo(hdr_sky), &frame, &frame.colours_for(OutputTarget::LinearRec2020));
        let to_srgb = conversion(Gamut::Rec2020, Gamut::Srgb);
        let k = 1.0 / 64.0;
        let (mut worst, mut softened) = (0f32, 0usize);
        for (s, h) in sdr.chunks_exact(4).zip(hdr.chunks_exact(4)) {
            let s = [s[0], s[1], s[2]].map(srgb_decode);
            let h = apply(&to_srgb, [h[0], h[1], h[2]]);
            // A pixel the photo partly shows through.
            if s[2] > 0.01 && s[2] < 0.95 * sky_linear[2] {
                softened += 1;
            }
            for c in 0..3 {
                worst = worst.max(((h[c] + k) / (s[c] + k)).log2());
            }
        }
        assert!(softened > 100, "the film edge softens {softened} pixels");
        assert!(worst < 1.02, "a channel's gain reaches {worst} stops at the film edge; the photo's is 1");
        // An SDR picture's frame is mixed exactly as before.
        assert_eq!(blend([0.5, 0.25, 1.0], [0.0; 3], 0.5, false), [0.25, 0.125, 0.5]);
    }

    #[test]
    fn a_film_edge_is_the_same_at_a_preview_size() {
        // Sizes where the grain's cell is over a pixel in both, so every part of the edge scales with the photo.
        let full = Frame::from_values(&[5600.0, 4000.0, 400.0, 400.0, 4800.0, 3200.0, 0.0, 0.0, 5600.0, 4000.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 3.0]).unwrap();
        let half = Frame::from_values(&[2800.0, 2000.0, 200.0, 200.0, 2400.0, 1600.0, 0.0, 0.0, 2800.0, 2000.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 3.0]).unwrap();
        for i in 0..200 {
            // The same place in each picture: an edge pixel's centre in the half-size one.
            let (x, y) = (195.5 + (i % 20) as f32, 220.5 + 7.5 * i as f32);
            let a = frame_at(&half, &half.colours(), [x, y]).1;
            let b = frame_at(&full, &full.colours(), [2.0 * x, 2.0 * y]).1;
            assert!((a - b).abs() < 1e-3, "cover {a} at half size, {b} at full, at {x}, {y}");
        }
    }

    #[test]
    fn colours_go_to_the_targets_encoding() {
        assert_eq!(colour_for(OutputTarget::Srgb, [1.0, 0.5, 0.25]), [1.0, 0.5, 0.25]);
        for target in [OutputTarget::DisplayP3, OutputTarget::Rec2020, OutputTarget::LinearRec2020] {
            assert_eq!(colour_for(target, [1.0; 3]), [1.0; 3], "white is white in {target:?}");
            assert_eq!(colour_for(target, [0.0; 3]), [0.0; 3]);
            let grey = colour_for(target, [0.5; 3]);
            assert!(grey[0] == grey[1] && grey[1] == grey[2], "{grey:?}");
        }
        // sRGB red is inside Display P3: less than full red there.
        let red = colour_for(OutputTarget::DisplayP3, [1.0, 0.0, 0.0]);
        assert!(red[0] > 0.9 && red[0] < 0.93 && red[1] > 0.15 && red[1] < 0.25, "{red:?}");
        // An HDR file's picture is linear: mid grey is about 0.214.
        let linear = colour_for(OutputTarget::LinearRec2020, [0.5; 3]);
        assert!((linear[0] - 0.214).abs() < 0.001, "{linear:?}");
    }
}
