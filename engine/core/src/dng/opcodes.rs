//! The opcode lists as far as the develop chain applies them: in
//! `OpcodeList2`, `MapPolynomial` (opcode 8) over whole sample planes, and
//! the lens opcodes of `OpcodeList2` and `OpcodeList3` (below). The DNG specification (chapter 7,
//! "Opcode List Processing") applies `OpcodeList2` to the raw image "just
//! after it has been mapped to linear reference values", in the logical
//! range 0..1, clipping to that range after each opcode. A lossy JPEG DNG
//! needs it: its 8-bit samples are stored through a curve, and three
//! `MapPolynomial` opcodes, one a plane, map them back to linear (on the
//! Adobe DNG Converter samples, `0.0625·x + 0.9375·x³`, near enough).
//!
//! **What is read.** An opcode list is big-endian whatever the file's byte
//! order: a count, then for each opcode its ID, the DNG version it was
//! defined in, flags (bit 0: optional), and a parameter area of the length
//! it gives. `MapPolynomial`'s parameters are Top, Left, Bottom, Right,
//! Plane, Planes, RowPitch, ColPitch, Degree (LONG each) and Degree + 1
//! DOUBLE coefficients, constant term first; Degree is at most 8.
//!
//! **What is applied.** Only a list this reader can apply whole: every
//! opcode a `MapPolynomial` that covers the whole stored image at pitch 1
//! (the case the converter writes), or an optional opcode, which the
//! specification lets a reader skip. Anything else is refused with a
//! sentence and the caller decides: a lossless file leaves the list
//! unapplied, as before, and a lossy one is refused, since its samples are
//! not linear without it. A `FixVignetteRadial` (opcode 3) and a `GainMap`
//! (opcode 9) that reads whole are the lens stage's, below, and passed over
//! here; a required `GainMap` that cannot be read refuses the list.
//!
//! **The lens opcodes** ([`read_lens_opcodes`]): `WarpRectilinear` (1),
//! `FixVignetteRadial` (3) and `GainMap` (9) in `OpcodeList3`, and a
//! `FixVignetteRadial` and gain maps in `OpcodeList2`, become a
//! `lens::LensDescription` on the oriented frame,
//! which the lens pass applies to the photo's layer (`lens` says how and
//! where). `WarpRectilinear`'s parameters are N (LONG; 1 for every plane,
//! or 3, one a plane) sets of `kr0..kr3, kt0, kt1` (DOUBLE), then the
//! centre `ĉx, ĉy` (DOUBLE), normalized from the top-left pixel to the
//! bottom-right one. `FixVignetteRadial`'s are `k0..k4` and `ĉx, ĉy`
//! (DOUBLE). `GainMap`'s are Top, Left, Bottom, Right, Plane, Planes,
//! RowPitch, ColPitch, MapPointsV, MapPointsH (LONG), MapSpacingV,
//! MapSpacingH, MapOriginV, MapOriginH (DOUBLE), MapPlanes (LONG), then
//! the gains (FLOAT), rows, then points, then map planes; its sizes are
//! checked (at most `lens::MAX_GAIN_MAP_SIDE` points a side and
//! `MAX_GAIN_MAP_POINTS` in all, the bytes there) before anything is
//! allocated from them.
//! - *Their image.* `OpcodeList3` applies to the raw image "just after it
//!   has been demosaiced", and `OpcodeList2` "just after it has been mapped
//!   to linear reference values": both before the default crop, so the
//!   image whose top-left and bottom-right pixels `ĉ` and the radius are
//!   measured from is the `ActiveArea`. In pixel-centre coordinates of a
//!   `W × H` active area, `cx = 0.5 + ĉx·(W − 1)`, `mx = max(|0.5 − cx|,
//!   |W − 0.5 − cx|)` (the same for y) and the radius `m = √(mx² + my²)`,
//!   the distance to the farthest pixel. The centre then moves into the
//!   decode's plane (less the default crop's origin, `ImageArea.from_active`)
//!   and through the EXIF orientation into the oriented frame, and the
//!   orientation's axes go with it, so the tangential terms keep their
//!   meaning (`lens::orientation_axes`).
//! - *Gain maps.* A map's grid is in relative coordinates of the image it
//!   modifies, the `ActiveArea`, pixel-centred as the specification's
//!   `ProfileGainTableMap` (which says its map fields mean what
//!   `GainMap`'s do) spells out: pixel `(x, y)` of a `W × H` area is at
//!   `((x + 0.5)/W, (y + 0.5)/H)` and point `i` at `MapOrigin +
//!   i·MapSpacing`. The reader moves it into the decode's plane and through
//!   the EXIF orientation, which reorders the grid (`lens::LensGainMap`).
//!   On three-colour data (all of `OpcodeList3`, and `OpcodeList2` of a
//!   `LinearRaw` file) a map at pitch 1 is applied to the planes it names,
//!   the last map plane serving those past `MapPlanes`; on a mosaic (a
//!   Bayer file's `OpcodeList2`) a map at pitch 1 of its one plane is
//!   every colour's gain, and four at pitch 2 × 2, one a Bayer phase (Top
//!   and Left modulo 2, its colour from `CFAPattern` at the active area's
//!   top-left), fold into one map: red, the mean of the two greens, blue.
//!   A map must cover the decoded frame (the default crop's rectangle, at
//!   its pitch). Maps on the same side of the warp with one grid multiply
//!   into one; a map on the other side or with another grid is not applied.
//!   A map of nothing but 1 is dropped without a word.
//! - *Whole or not at all.* Each opcode is applied whole or not at all.
//!   One that this reader does not apply (`WarpFisheye`,
//!   `WarpRectilinear2`, a gain map that is incomplete, partial, at
//!   another pitch or a second one, a second warp or vignette, a vignette
//!   with a centre other than the warp's, a warp whose radial function
//!   fails the specification's constraint `w′(r) > 0` on 0..1 for some
//!   plane, a malformed one, …) is listed as not applied with a sentence;
//!   an optional one is passed over silently, as the specification allows.
//!   The DNG 1.6 skip rule (a warp right after an optional
//!   `WarpRectilinear2` is skipped by a reader that processes the latter)
//!   needs no code: `WarpRectilinear2` is not processed here, so the
//!   baseline warp after it is applied.
//! - *Before or after the warp.* A vignette or gain map that follows an
//!   applied warp in `OpcodeList3` is measured on the corrected image
//!   (`after_warp`); one before it, or in `OpcodeList2`, on the sensor's.
//!   One in `OpcodeList2` is taken only when the rest of that list is
//!   applied ([`read_opcode_list2`] succeeded) and no `MapPolynomial`
//!   follows it, since the lens stage comes after the polynomials. The
//!   specification applies it to the mosaic before highlight
//!   reconstruction; here it is a gain in the lens pass, after demosaic,
//!   which for a gain this smooth differs only where a channel is clipped.
//! - *The lens frame* is the warp's centre, else the vignette's; a gain map
//!   alone takes the active area's centre (`ĉ` = 0.5, 0.5), which only the
//!   manual sliders use.
//! - *No clipping.* The specification clips values to 0..1 after each
//!   opcode of `OpcodeList2` and `OpcodeList3`. The lens pass does not: the
//!   develop chain keeps reconstructed highlights above 1, and a gain, a
//!   gain map or a resample of them must not throw that away.
//! - *Empty lists.* A list of no opcodes applies nothing and says nothing;
//!   the decode treats a list of no bytes as no list.

use crate::lens::{orient_point, orientation_axes, LensCorrects, LensDescription, LensFalloff, LensGainMap, PlaneWarp, MAX_GAIN_MAP_POINTS, MAX_GAIN_MAP_SIDE};

/// The most opcodes a list may hold here.
const MAX_OPCODES: u32 = 256;
/// The newest opcode version this reader was written to (DNG 1.7).
const NEWEST_VERSION: u32 = 0x0107_0000;
const MAP_POLYNOMIAL: u32 = 8;
const WARP_RECTILINEAR: u32 = 1;
const FIX_VIGNETTE_RADIAL: u32 = 3;
const GAIN_MAP: u32 = 9;
/// A `GainMap`'s parameters before its gains: ten LONGs, four DOUBLEs and
/// a LONG.
const GAIN_MAP_HEADER: usize = 76;

/// A polynomial over some sample planes, coefficients constant term first.
#[derive(Clone, Debug, PartialEq)]
pub struct PlanePolynomial {
    pub plane: usize,
    pub planes: usize,
    pub coefficients: Vec<f64>,
}

/// The applicable part of an `OpcodeList2`: polynomials in list order.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct LinearMaps {
    pub polynomials: Vec<PlanePolynomial>,
}

fn be_u32(b: &[u8], at: usize) -> Option<u32> {
    b.get(at..at + 4).map(|s| u32::from_be_bytes([s[0], s[1], s[2], s[3]]))
}

fn be_f64(b: &[u8], at: usize) -> Option<f64> {
    b.get(at..at + 8).map(|s| f64::from_be_bytes(std::array::from_fn(|i| s[i])))
}

/// Read an `OpcodeList2` value for a stored image of `width` × `height`
/// with `samples` planes. An error is a sentence saying why the list
/// cannot be applied whole.
pub fn read_opcode_list2(raw: &[u8], width: u32, height: u32, samples: usize) -> Result<LinearMaps, String> {
    let short = || "the opcode list is shorter than it says".to_string();
    let count = be_u32(raw, 0).ok_or_else(short)?;
    if count > MAX_OPCODES {
        return Err(format!("the opcode list holds {count} opcodes, more than {MAX_OPCODES}"));
    }
    let mut at = 4usize;
    let mut maps = LinearMaps::default();
    for _ in 0..count {
        let (id, version, flags, len) = match (be_u32(raw, at), be_u32(raw, at + 4), be_u32(raw, at + 8), be_u32(raw, at + 12)) {
            (Some(a), Some(b), Some(c), Some(d)) => (a, b, c, d as usize),
            _ => return Err(short()),
        };
        let body = at.checked_add(16).and_then(|s| raw.get(s..s.checked_add(len)?)).ok_or_else(short)?;
        at += 16 + len;
        let optional = flags & 1 == 1;
        // The lens stage's (`read_lens_opcodes`), which says when it cannot
        // take it.
        if id == FIX_VIGNETTE_RADIAL && version <= NEWEST_VERSION {
            continue;
        }
        // A gain map that reads whole is the lens stage's too; a malformed
        // one cannot be passed over unless it is optional.
        if id == GAIN_MAP && version <= NEWEST_VERSION {
            match parse_gain_map(body) {
                Ok(_) => continue,
                Err(_) if optional => continue,
                Err(why) => return Err(format!("opcode {id} (GainMap) is required and cannot be read: {why}")),
            }
        }
        if id != MAP_POLYNOMIAL || version > NEWEST_VERSION {
            if optional {
                continue;
            }
            return Err(format!("opcode {id} (version {version:#x}) is required and not one this decoder applies"));
        }
        let long = |i: usize| be_u32(body, 4 * i).ok_or_else(short);
        let (top, left, bottom, right) = (long(0)?, long(1)?, long(2)?, long(3)?);
        let (plane, planes, row_pitch, col_pitch, degree) = (long(4)? as usize, long(5)? as usize, long(6)?, long(7)?, long(8)? as usize);
        if degree > 8 {
            return Err(format!("a MapPolynomial of degree {degree} (at most 8)"));
        }
        let coefficients: Vec<f64> = (0..=degree).map(|k| be_f64(body, 36 + 8 * k).ok_or_else(short)).collect::<Result<_, _>>()?;
        if !coefficients.iter().all(|c| c.is_finite()) {
            return Err("a MapPolynomial coefficient is not a number".into());
        }
        let whole = top == 0 && left == 0 && bottom >= height && right >= width && row_pitch == 1 && col_pitch == 1;
        let planes_ok = planes >= 1 && plane.checked_add(planes).is_some_and(|end| end <= samples);
        if !(whole && planes_ok) {
            if optional {
                continue;
            }
            return Err(format!(
                "a MapPolynomial over rows {top}..{bottom}, columns {left}..{right}, planes {plane}+{planes}, pitch {row_pitch}×{col_pitch}, not the whole {width}×{height} image"
            ));
        }
        maps.polynomials.push(PlanePolynomial { plane, planes, coefficients });
    }
    Ok(maps)
}

/// The specification's name of an opcode, for the sentences.
fn opcode_name(id: u32) -> String {
    const NAMES: [&str; 14] = [
        "WarpRectilinear",
        "WarpFisheye",
        "FixVignetteRadial",
        "FixBadPixelsConstant",
        "FixBadPixelsList",
        "TrimBounds",
        "MapTable",
        "MapPolynomial",
        "GainMap",
        "DeltaPerRow",
        "DeltaPerColumn",
        "ScalePerRow",
        "ScalePerColumn",
        "WarpRectilinear2",
    ];
    match id {
        1..=14 => NAMES[id as usize - 1].to_string(),
        _ => format!("opcode {id}"),
    }
}

/// One opcode of a list: its ID, version, whether it is optional, and its
/// parameter area.
struct Opcode<'a> {
    id: u32,
    version: u32,
    optional: bool,
    body: &'a [u8],
}

/// Every opcode of a list, or why it cannot be read.
fn parse_list(raw: &[u8]) -> Result<Vec<Opcode<'_>>, String> {
    let short = || "the opcode list is shorter than it says".to_string();
    let count = be_u32(raw, 0).ok_or_else(short)?;
    if count > MAX_OPCODES {
        return Err(format!("the opcode list holds {count} opcodes, more than {MAX_OPCODES}"));
    }
    let mut at = 4usize;
    let mut out = Vec::with_capacity(count as usize);
    for _ in 0..count {
        let (id, version, flags, len) = match (be_u32(raw, at), be_u32(raw, at + 4), be_u32(raw, at + 8), be_u32(raw, at + 12)) {
            (Some(a), Some(b), Some(c), Some(d)) => (a, b, c, d as usize),
            _ => return Err(short()),
        };
        let body = at.checked_add(16).and_then(|s| raw.get(s..s.checked_add(len)?)).ok_or_else(short)?;
        at += 16 + len;
        out.push(Opcode { id, version, optional: flags & 1 == 1, body });
    }
    Ok(out)
}

/// The image the lens opcodes apply to and the frame they end up on: the
/// `ActiveArea`'s size, where the decode's plane starts in it (rows,
/// columns), the plane's size, its EXIF orientation, and, when
/// `OpcodeList2` acts on a mosaic, its Bayer pattern at the active area's
/// top-left (0 R, 1 G, 2 B; top-left, top-right, bottom-left,
/// bottom-right).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LensImage {
    pub active_width: usize,
    pub active_height: usize,
    pub from_active: (usize, usize),
    pub width: usize,
    pub height: usize,
    pub orientation: u16,
    /// `None` for three-colour (`LinearRaw`) data.
    pub cfa: Option<[u8; 4]>,
}

/// What [`read_lens_opcodes`] found: the description (`None` when nothing
/// can be applied), a sentence for each opcode that is not applied, and
/// what it did, for the debug log.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct LensOpcodes {
    pub lens: Option<LensDescription>,
    pub not_applied: Vec<String>,
    pub debug_log: Vec<String>,
}

/// Where a vignette came from, and its centre.
struct Vignette {
    list: u8,
    falloff: LensFalloff,
    centre: [f64; 2],
}

/// `n` big-endian DOUBLEs from `at`, finite, or why not.
fn doubles(body: &[u8], at: usize, n: usize) -> Result<Vec<f64>, String> {
    let v: Vec<f64> = (0..n).map(|i| be_f64(body, at + 8 * i)).collect::<Option<_>>().ok_or("its parameters are shorter than they should be")?;
    if v.iter().all(|x| x.is_finite()) {
        Ok(v)
    } else {
        Err("a parameter is not a number".into())
    }
}

/// Whether `w(r) = kr0·r + kr1·r³ + kr2·r⁵ + kr3·r⁷` increases on 0..1,
/// `w′(r) > 0` (the specification's constraint on each plane): `w′` is a
/// cubic in `s = r²`, `kr0 + 3·kr1·s + 5·kr2·s² + 7·kr3·s³`, whose least
/// value on 0..1 is at an end or where its derivative
/// `3·kr1 + 10·kr2·s + 21·kr3·s²` is 0. `Err((w′, r))` at its least value
/// when that is not positive.
pub fn radial_increasing(kr: [f64; 4]) -> Result<(), (f64, f64)> {
    let g = |s: f64| kr[0] + s * (3.0 * kr[1] + s * (5.0 * kr[2] + s * 7.0 * kr[3]));
    let mut at = vec![0.0, 1.0];
    let (a, b, c) = (21.0 * kr[3], 10.0 * kr[2], 3.0 * kr[1]);
    if a.abs() > 1e-300 {
        let disc = b * b - 4.0 * a * c;
        if disc >= 0.0 {
            at.extend([(-b + disc.sqrt()) / (2.0 * a), (-b - disc.sqrt()) / (2.0 * a)]);
        }
    } else if b.abs() > 1e-300 {
        at.push(-c / b);
    }
    let (s, least) = at.into_iter().filter(|s| (0.0..=1.0).contains(s)).map(|s| (s, g(s))).fold((0.0, f64::INFINITY), |m, x| if x.1 < m.1 { x } else { m });
    if least > 0.0 {
        Ok(())
    } else {
        Err((least, s.sqrt()))
    }
}

/// A `WarpRectilinear`'s three planes and centre, or why it is not applied.
fn parse_warp(body: &[u8]) -> Result<([PlaneWarp; 3], [f64; 2]), String> {
    let n = be_u32(body, 0).ok_or("its parameters are shorter than they should be")? as usize;
    if n != 1 && n != 3 {
        return Err(format!("it has {n} coefficient sets; a three-colour image takes 1 or 3"));
    }
    let v = doubles(body, 4, 6 * n + 2)?;
    let plane = |i: usize| PlaneWarp { radial: [v[6 * i], v[6 * i + 1], v[6 * i + 2], v[6 * i + 3]], tangential: [v[6 * i + 4], v[6 * i + 5]] };
    let planes = if n == 1 { [plane(0); 3] } else { [plane(0), plane(1), plane(2)] };
    for (k, p) in planes.iter().enumerate().take(n) {
        if let Err((slope, r)) = radial_increasing(p.radial) {
            let which = if n == 1 { "its".to_string() } else { format!("plane {}'s", k + 1) };
            return Err(format!("{which} radial function does not increase on 0..1: w′ = {slope:.4} at r = {r:.3}"));
        }
    }
    Ok((planes, [v[6 * n], v[6 * n + 1]]))
}

/// A `FixVignetteRadial`'s gain and centre, or why it is not applied.
fn parse_vignette(body: &[u8]) -> Result<([f64; 5], [f64; 2]), String> {
    let v = doubles(body, 0, 7)?;
    Ok(([v[0], v[1], v[2], v[3], v[4]], [v[5], v[6]]))
}

/// The lens frame of a normalized centre `ĉ` on `image`: the centre in the
/// oriented frame, the radius, the axes; `None` for an image too small to
/// have a radius.
fn lens_frame(hat: [f64; 2], image: &LensImage) -> Option<([f64; 2], f64, [f64; 4])> {
    let (wa, ha) = (image.active_width as f64, image.active_height as f64);
    let c = [0.5 + hat[0] * (wa - 1.0), 0.5 + hat[1] * (ha - 1.0)];
    let mx = (0.5 - c[0]).abs().max((wa - 0.5 - c[0]).abs());
    let my = (0.5 - c[1]).abs().max((ha - 0.5 - c[1]).abs());
    let m = mx.hypot(my);
    if !(m > 0.0 && m.is_finite()) {
        return None;
    }
    let in_plane = [c[0] - image.from_active.1 as f64, c[1] - image.from_active.0 as f64];
    let centre = orient_point(image.orientation, image.width as f64, image.height as f64, in_plane);
    Some((centre, m, orientation_axes(image.orientation)))
}

/// A `GainMap`'s parameters, as the file gives them.
#[derive(Clone, Debug, PartialEq)]
struct GainMapOp {
    /// Top, Left, Bottom, Right, in the active area's pixels.
    area: [u32; 4],
    plane: u32,
    planes: u32,
    /// RowPitch, ColPitch.
    pitch: [u32; 2],
    /// MapPointsH and MapPointsV: columns and rows.
    points: [u32; 2],
    /// MapSpacingH and MapSpacingV, relative to the active area's width
    /// and height.
    spacing: [f64; 2],
    /// MapOriginH and MapOriginV, the same way.
    origin: [f64; 2],
    map_planes: u32,
    /// Row by row, point by point, map plane by map plane.
    gains: Vec<f32>,
}

impl GainMapOp {
    fn is_ones(&self) -> bool {
        self.gains.iter().all(|&g| g == 1.0)
    }

    fn same_grid(&self, other: &GainMapOp) -> bool {
        self.points == other.points && self.spacing == other.spacing && self.origin == other.origin
    }
}

/// A `GainMap`, or why it cannot be read. Its sizes are checked before
/// anything is allocated from them.
fn parse_gain_map(body: &[u8]) -> Result<GainMapOp, String> {
    let short = || "its parameters are shorter than they should be".to_string();
    let long = |i: usize| be_u32(body, 4 * i).ok_or_else(short);
    let area = [long(0)?, long(1)?, long(2)?, long(3)?];
    let (plane, planes, pitch) = (long(4)?, long(5)?, [long(6)?, long(7)?]);
    let (rows, cols) = (long(8)?, long(9)?);
    let d = doubles(body, 40, 4)?;
    let map_planes = be_u32(body, 72).ok_or_else(short)?;
    let [top, left, bottom, right] = area;
    if bottom <= top || right <= left {
        return Err(format!("its area, rows {top}..{bottom} and columns {left}..{right}, is empty"));
    }
    if planes == 0 || pitch[0] == 0 || pitch[1] == 0 {
        return Err("it modifies no planes, or has a pitch of 0".into());
    }
    if !(1..=MAX_GAIN_MAP_SIDE).contains(&cols) || !(1..=MAX_GAIN_MAP_SIDE).contains(&rows) || cols * rows > MAX_GAIN_MAP_POINTS {
        return Err(format!("its {cols} × {rows} points are more than this reader takes (at most {MAX_GAIN_MAP_SIDE} a side, {MAX_GAIN_MAP_POINTS} in all)"));
    }
    if !(1..=3).contains(&map_planes) {
        return Err(format!("it has {map_planes} map planes; a colour image has at most 3"));
    }
    let (spacing, origin) = ([d[1], d[0]], [d[3], d[2]]);
    if (cols > 1 && !(spacing[0] > 0.0)) || (rows > 1 && !(spacing[1] > 0.0)) {
        return Err("its map spacing is not positive".into());
    }
    let n = cols as usize * rows as usize * map_planes as usize;
    if body.len() < GAIN_MAP_HEADER + 4 * n {
        return Err(short());
    }
    let gains: Vec<f32> = body[GAIN_MAP_HEADER..GAIN_MAP_HEADER + 4 * n].chunks_exact(4).map(|b| f32::from_be_bytes([b[0], b[1], b[2], b[3]])).collect();
    if !gains.iter().all(|g| g.is_finite() && *g >= 0.0) {
        return Err("a gain is negative or not a number".into());
    }
    Ok(GainMapOp { area, plane, planes, pitch, points: [cols, rows], spacing, origin, map_planes, gains })
}

/// Whether a map's area covers the decoded frame: every row and column of
/// it at the map's pitch (with a pitch of 2, every one of its Bayer phase).
fn covers_frame(op: &GainMapOp, image: &LensImage) -> Result<(), String> {
    let (fy, fx) = (image.from_active.0 as u64, image.from_active.1 as u64);
    let (w, h) = (image.width as u64, image.height as u64);
    let [top, left, bottom, right] = op.area.map(u64::from);
    let [rp, cp] = op.pitch.map(u64::from);
    if top < fy + rp && left < fx + cp && bottom + rp > fy + h && right + cp > fx + w {
        Ok(())
    } else {
        Err(format!("it covers rows {top}..{bottom} and columns {left}..{right} of the active area, not all of the {w} × {h} frame at ({fx}, {fy})"))
    }
}

/// A pitch-1 map's red, green and blue gain at each point, on an image of
/// `image_planes` planes: on three-colour data each plane of
/// `Plane..Plane + Planes` takes its map plane, the last map plane serving
/// those past it (the specification's rule), and the others 1; on a
/// one-plane mosaic the one map plane is every colour's gain.
fn rgb_gains(op: &GainMapOp, image_planes: u32) -> Result<Vec<f32>, String> {
    if op.pitch != [1, 1] {
        return Err(format!("its pitch is {} × {}; only 1 × 1 is applied here, or 2 × 2 Bayer phases on a mosaic", op.pitch[0], op.pitch[1]));
    }
    let end = u64::from(op.plane) + u64::from(op.planes);
    if end > u64::from(image_planes) {
        return Err(format!("it modifies planes {}..{end} of an image of {image_planes}", op.plane));
    }
    let mp = op.map_planes as usize;
    let mut out = Vec::with_capacity(op.gains.len() / mp * 3);
    for point in op.gains.chunks_exact(mp) {
        for k in 0..3u32 {
            let g = if image_planes == 1 {
                point[0]
            } else if (op.plane..op.plane + op.planes).contains(&k) {
                point[((k - op.plane) as usize).min(mp - 1)]
            } else {
                1.0
            };
            out.push(g);
        }
    }
    Ok(out)
}

/// Four Bayer-phase maps (pitch 2 × 2 on a mosaic, the phase their Top and
/// Left modulo 2) as one red, green and blue map: each phase's colour from
/// the pattern at the active area's top-left, red and blue their phase's
/// gain, green the mean of its two. `Err` says why the set is not applied.
fn fold_phases(set: &[&GainMapOp], cfa: [u8; 4]) -> Result<Vec<f32>, String> {
    let phase = |op: &GainMapOp| ((op.area[0] & 1) * 2 + (op.area[1] & 1)) as usize;
    let mut by_phase: [Option<&GainMapOp>; 4] = [None; 4];
    for op in set {
        if by_phase[phase(op)].replace(op).is_some() {
            return Err("two of them are for one Bayer phase".into());
        }
    }
    let Some(found) = by_phase.iter().copied().collect::<Option<Vec<_>>>() else {
        return Err(format!("only {} of the four Bayer phases have one", set.len()));
    };
    if !found.iter().all(|op| op.same_grid(found[0])) {
        return Err("their grids differ".into());
    }
    let count = |c: u8| cfa.iter().filter(|&&x| x == c).count();
    if (count(0), count(1), count(2)) != (1, 2, 1) {
        return Err("the colour filter is not one red, two greens and one blue".into());
    }
    let of = |c: u8| -> Vec<&GainMapOp> { (0..4).filter(|&p| cfa[p] == c).map(|p| found[p]).collect() };
    let (red, green, blue) = (of(0)[0], of(1), of(2)[0]);
    let points = red.points[0] as usize * red.points[1] as usize;
    let at = |op: &GainMapOp, i: usize| op.gains[i * op.map_planes as usize];
    Ok((0..points).flat_map(|i| [at(red, i), (at(green[0], i) + at(green[1], i)) * 0.5, at(blue, i)]).collect())
}

/// A gain map on its way into the description: its grid in the active
/// area's relative coordinates, red, green and blue gains a point, and
/// where it came from.
struct MapCandidate {
    list: u8,
    optional: bool,
    cols: u32,
    rows: u32,
    origin: [f64; 2],
    spacing: [f64; 2],
    after_warp: bool,
    gains: Vec<f32>,
}

impl MapCandidate {
    fn of(op: &GainMapOp, list: u8, optional: bool, after_warp: bool, gains: Vec<f32>) -> MapCandidate {
        MapCandidate { list, optional, cols: op.points[0], rows: op.points[1], origin: op.origin, spacing: op.spacing, after_warp, gains }
    }

    fn same_grid(&self, other: &MapCandidate) -> bool {
        self.cols == other.cols && self.rows == other.rows && self.origin == other.origin && self.spacing == other.spacing
    }
}

/// A map's grid moved onto the oriented frame: the relative coordinates of
/// the active area, pixel-centred (pixel `x` of a `W`-wide area at
/// `(x + 0.5) / W`, so a relative `u` is the position `u·W`), into the
/// decode's plane (less the default crop's origin), then through the EXIF
/// orientation, which reorders the grid so that it still runs left to
/// right and top to bottom (a transposing orientation swaps its columns
/// and rows). A single point's spacing is never used and is set to 1.
fn orient_map(c: &MapCandidate, image: &LensImage) -> LensGainMap {
    let (wa, ha) = (image.active_width as f64, image.active_height as f64);
    let (fy, fx) = (image.from_active.0 as f64, image.from_active.1 as f64);
    let sx = if c.cols > 1 { c.spacing[0] * wa } else { 1.0 };
    let sy = if c.rows > 1 { c.spacing[1] * ha } else { 1.0 };
    let at = |i: u32, j: u32| [c.origin[0] * wa + f64::from(i) * sx - fx, c.origin[1] * ha + f64::from(j) * sy - fy];
    let o = image.orientation;
    // The stored frame to the oriented one, linear part, row-major.
    let a = orientation_axes(o);
    let turn = [a[0], a[2], a[1], a[3]];
    let transposed = turn[0] == 0.0;
    let (cols, rows, spacing) = if transposed { (c.rows, c.cols, [sy, sx]) } else { (c.cols, c.rows, [sx, sy]) };
    // The stored point of the oriented grid's point (i, j).
    let stored = |i: u32, j: u32| -> (u32, u32) {
        if transposed {
            (if turn[2] < 0.0 { c.cols - 1 - j } else { j }, if turn[1] < 0.0 { c.rows - 1 - i } else { i })
        } else {
            (if turn[0] < 0.0 { c.cols - 1 - i } else { i }, if turn[3] < 0.0 { c.rows - 1 - j } else { j })
        }
    };
    let (i0, j0) = stored(0, 0);
    let origin = orient_point(o, image.width as f64, image.height as f64, at(i0, j0));
    let mut gains = Vec::with_capacity(c.gains.len());
    for j in 0..rows {
        for i in 0..cols {
            let (si, sj) = stored(i, j);
            let k = (sj as usize * c.cols as usize + si as usize) * 3;
            gains.extend_from_slice(&c.gains[k..k + 3]);
        }
    }
    LensGainMap { cols, rows, origin, spacing, after_warp: c.after_warp, gains }
}

/// Read the lens opcodes of a file: `list2` its `OpcodeList2` when the
/// rest of that list is applied ([`read_opcode_list2`] succeeded), `list3`
/// its `OpcodeList3`. Never fails: what cannot be applied is a sentence.
pub fn read_lens_opcodes(list2: Option<&[u8]>, list3: Option<&[u8]>, image: &LensImage) -> LensOpcodes {
    let mut out = LensOpcodes::default();
    let mut warp: Option<([PlaneWarp; 3], [f64; 2])> = None;
    let mut vignette: Option<Vignette> = None;
    let mut maps: Vec<MapCandidate> = Vec::new();
    let say = |list: u8, name: &str, optional: bool, why: &str| (!optional).then(|| format!("OpcodeList{list}: {name} is not applied ({why})"));

    // A vignette and gain maps in OpcodeList2, when nothing applied follows
    // them there.
    if let Some(Ok(ops)) = list2.map(parse_list) {
        let planes = if image.cfa.is_some() { 1 } else { 3 };
        let mut phases: Vec<(GainMapOp, bool)> = Vec::new();
        for (i, op) in ops.iter().enumerate() {
            if (op.id != FIX_VIGNETTE_RADIAL && op.id != GAIN_MAP) || op.version > NEWEST_VERSION {
                continue;
            }
            let name = opcode_name(op.id);
            let refuse = |why: &str| say(2, &name, op.optional, why);
            let later_polynomial = ops[i + 1..].iter().any(|o| o.id == MAP_POLYNOMIAL);
            let sentence = if later_polynomial {
                refuse("a MapPolynomial follows it, and the lens stage comes after the polynomials")
            } else if op.id == GAIN_MAP {
                match parse_gain_map(op.body) {
                    Err(why) => refuse(&why),
                    Ok(m) if planes == 1 && m.pitch == [2, 2] && m.plane == 0 && m.planes == 1 => {
                        phases.push((m, op.optional));
                        None
                    }
                    Ok(m) if m.is_ones() => None,
                    Ok(m) => match covers_frame(&m, image).and_then(|_| rgb_gains(&m, planes)) {
                        Ok(gains) => {
                            maps.push(MapCandidate::of(&m, 2, op.optional, false, gains));
                            None
                        }
                        Err(why) => refuse(&why),
                    },
                }
            } else if vignette.is_some() {
                refuse("a second one")
            } else {
                match parse_vignette(op.body) {
                    Ok((gain, centre)) => {
                        vignette = Some(Vignette { list: 2, falloff: LensFalloff { gain, after_warp: false }, centre });
                        None
                    }
                    Err(why) => refuse(&why),
                }
            };
            out.not_applied.extend(sentence);
        }
        // The Bayer phases fold into one map, or none of them is applied.
        let optional = phases.iter().all(|p| p.1);
        let set: Vec<&GainMapOp> = phases.iter().map(|p| &p.0).collect();
        if !set.is_empty() && !set.iter().all(|m| m.is_ones()) {
            let folded = set.iter().try_for_each(|m| covers_frame(m, image)).and_then(|_| fold_phases(&set, image.cfa.unwrap_or([0, 1, 1, 2])));
            match folded {
                Ok(gains) => maps.push(MapCandidate::of(set[0], 2, optional, false, gains)),
                Err(why) if !optional => out.not_applied.push(format!("OpcodeList2: the Bayer-phase GainMaps are not applied ({why})")),
                Err(_) => {}
            }
        }
    }

    if let Some(raw) = list3 {
        match parse_list(raw) {
            Err(why) => out.not_applied.push(format!("OpcodeList3: not read ({why})")),
            Ok(ops) => {
                for op in &ops {
                    let name = opcode_name(op.id);
                    let mut refuse = |why: Option<String>| {
                        if !op.optional {
                            out.not_applied.push(match why {
                                Some(why) => format!("OpcodeList3: {name} is not applied ({why})"),
                                None => format!("OpcodeList3: {name} is not applied"),
                            });
                        }
                    };
                    if op.version > NEWEST_VERSION {
                        refuse(Some(format!("it is from DNG version {:#x}, newer than this reader", op.version)));
                        continue;
                    }
                    match op.id {
                        WARP_RECTILINEAR if warp.is_some() => refuse(Some("a second warp".into())),
                        WARP_RECTILINEAR => match parse_warp(op.body) {
                            Ok(w) => warp = Some(w),
                            Err(why) => refuse(Some(why)),
                        },
                        FIX_VIGNETTE_RADIAL if vignette.is_some() => refuse(Some("a second one".into())),
                        FIX_VIGNETTE_RADIAL => match parse_vignette(op.body) {
                            Ok((gain, centre)) => vignette = Some(Vignette { list: 3, falloff: LensFalloff { gain, after_warp: warp.is_some() }, centre }),
                            Err(why) => refuse(Some(why)),
                        },
                        GAIN_MAP => match parse_gain_map(op.body) {
                            Ok(m) if m.is_ones() => {}
                            Ok(m) => match covers_frame(&m, image).and_then(|_| rgb_gains(&m, 3)) {
                                Ok(gains) => maps.push(MapCandidate::of(&m, 3, op.optional, warp.is_some(), gains)),
                                Err(why) => refuse(Some(why)),
                            },
                            Err(why) => refuse(Some(why)),
                        },
                        _ => refuse(None),
                    }
                }
            }
        }
    }

    // One lens frame: a vignette with another centre than the warp's is
    // not applied.
    if let (Some((_, wc)), Some(v)) = (&warp, &vignette) {
        if (wc[0] - v.centre[0]).abs() > 1e-9 || (wc[1] - v.centre[1]).abs() > 1e-9 {
            out.not_applied.push(format!("OpcodeList{}: FixVignetteRadial is not applied (its centre is not the warp's)", v.list));
            vignette = None;
        }
    }
    // One gain map, on one side of the warp: maps on the same side with
    // the same grid multiply into one; any other is not applied.
    let mut gain_map: Option<MapCandidate> = None;
    for m in maps {
        match &mut gain_map {
            None => gain_map = Some(m),
            Some(first) if first.after_warp == m.after_warp && first.same_grid(&m) => {
                for (g, h) in first.gains.iter_mut().zip(&m.gains) {
                    *g *= h;
                }
                first.optional &= m.optional;
            }
            Some(first) => {
                let why = if first.after_warp != m.after_warp { "another gain map is on the other side of the warp" } else { "another gain map has another grid" };
                out.not_applied.extend(say(m.list, "GainMap", m.optional, why));
            }
        }
    }
    let gain_map = gain_map.filter(|m| !m.gains.iter().all(|&g| g == 1.0));

    // The lens frame is the warp's or the vignette's; a gain map alone
    // takes the active area's centre.
    let hat = warp.as_ref().map(|w| w.1).or(vignette.as_ref().map(|v| v.centre)).or(gain_map.as_ref().map(|_| [0.5, 0.5]));
    let Some(hat) = hat else { return out };
    let Some((centre, radius, axes)) = lens_frame(hat, image) else {
        out.not_applied.push("the lens opcodes are not applied (the image is too small to have a radius)".into());
        return out;
    };
    let planes = warp.map(|w| w.0);
    let falloff = vignette.map(|v| v.falloff);
    let gain_map = gain_map.map(|m| orient_map(&m, image));
    out.debug_log.push(format!(
        "[DNG lens] centre {:.2},{:.2} (normalized {:.4},{:.4}), radius {radius:.2}, orientation {}; warp {}; fall-off {}; gain map {}",
        centre[0],
        centre[1],
        hat[0],
        hat[1],
        image.orientation,
        planes.map_or("none".to_string(), |p| format!("{:?}", p.map(|q| q.radial))),
        falloff.map_or("none".to_string(), |f| format!("{:?}{}", f.gain, if f.after_warp { " after the warp" } else { "" })),
        gain_map.as_ref().map_or("none".to_string(), |m| {
            let (lo, hi) = m.gains.iter().fold((f32::INFINITY, f32::NEG_INFINITY), |(lo, hi), &g| (lo.min(g), hi.max(g)));
            format!("{} × {} points, gains {lo:.3}..{hi:.3}{}", m.cols, m.rows, if m.after_warp { ", after the warp" } else { "" })
        }),
    ));
    let corrects = LensCorrects::of(planes.as_ref(), falloff.as_ref(), gain_map.as_ref());
    out.lens = Some(LensDescription { centre, radius, axes, corrects, warp: planes, falloff, gain_map, curves: None, opens_in_use: true });
    out
}

impl LinearMaps {
    pub fn is_empty(&self) -> bool {
        self.polynomials.is_empty()
    }

    /// A linear reference value of sample plane `plane` through every
    /// polynomial that covers it, in order, clipped to 0..1 after each.
    #[inline]
    pub fn apply(&self, plane: usize, mut x: f64) -> f64 {
        for p in &self.polynomials {
            if plane >= p.plane && plane < p.plane + p.planes {
                x = p.coefficients.iter().rev().fold(0.0, |acc, &c| acc * x + c).clamp(0.0, 1.0);
            }
        }
        x
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn opcode(id: u32, flags: u32, params: &[u8]) -> Vec<u8> {
        let mut v = Vec::new();
        for x in [id, 0x0103_0000, flags, params.len() as u32] {
            v.extend(x.to_be_bytes());
        }
        v.extend_from_slice(params);
        v
    }

    fn polynomial(area: [u32; 4], plane: u32, planes: u32, pitch: [u32; 2], coeffs: &[f64]) -> Vec<u8> {
        let mut v = Vec::new();
        for x in [area[0], area[1], area[2], area[3], plane, planes, pitch[0], pitch[1], coeffs.len() as u32 - 1] {
            v.extend(x.to_be_bytes());
        }
        for c in coeffs {
            v.extend(c.to_be_bytes());
        }
        v
    }

    fn list(ops: &[Vec<u8>]) -> Vec<u8> {
        let mut v = (ops.len() as u32).to_be_bytes().to_vec();
        for o in ops {
            v.extend_from_slice(o);
        }
        v
    }

    #[test]
    fn whole_image_polynomials_are_read_and_applied_per_plane() {
        let cube = [0.0, 0.0625, 0.0, 0.9375];
        let raw = list(&[
            opcode(8, 0, &polynomial([0, 0, 40, 60], 0, 1, [1, 1], &cube)),
            opcode(8, 0, &polynomial([0, 0, 40, 60], 1, 2, [1, 1], &[0.1, 0.5])),
        ]);
        let maps = read_opcode_list2(&raw, 60, 40, 3).unwrap();
        assert_eq!(maps.polynomials.len(), 2);
        assert_eq!(maps.apply(0, 1.0), 1.0);
        assert!((maps.apply(0, 0.5) - (0.03125 + 0.9375 * 0.125)).abs() < 1e-12);
        assert!((maps.apply(2, 0.5) - 0.35).abs() < 1e-12);
        // Clipped to 0..1 after each.
        let big = read_opcode_list2(&list(&[opcode(8, 0, &polynomial([0, 0, 40, 60], 0, 3, [1, 1], &[0.5, 2.0]))]), 60, 40, 3).unwrap();
        assert_eq!(big.apply(1, 0.6), 1.0);
    }

    #[test]
    fn what_cannot_be_applied_whole_is_refused_and_optional_opcodes_are_skipped() {
        let poly = |area: [u32; 4], plane, planes, pitch| polynomial(area, plane, planes, pitch, &[0.0, 1.0]);
        assert!(read_opcode_list2(&list(&[opcode(9, 0, &[0; 8])]), 10, 10, 3).unwrap_err().contains("opcode 9"));
        assert!(read_opcode_list2(&list(&[opcode(9, 1, &[0; 8])]), 10, 10, 3).unwrap().is_empty());
        assert!(read_opcode_list2(&list(&[opcode(8, 0, &poly([0, 0, 5, 10], 0, 1, [1, 1]))]), 10, 10, 3).is_err(), "part of the image");
        assert!(read_opcode_list2(&list(&[opcode(8, 0, &poly([0, 0, 10, 10], 0, 1, [2, 1]))]), 10, 10, 3).is_err(), "pitch");
        assert!(read_opcode_list2(&list(&[opcode(8, 0, &poly([0, 0, 10, 10], 2, 2, [1, 1]))]), 10, 10, 3).is_err(), "planes");
        assert!(read_opcode_list2(&list(&[opcode(8, 0, &polynomial([0, 0, 10, 10], 0, 1, [1, 1], &[0.0; 10]))]), 10, 10, 3).unwrap_err().contains("degree"));
        assert!(read_opcode_list2(&list(&[opcode(8, 0, &polynomial([0, 0, 10, 10], 0, 1, [1, 1], &[f64::NAN, 1.0]))]), 10, 10, 3).is_err());
        assert!(read_opcode_list2(&u32::MAX.to_be_bytes(), 10, 10, 3).is_err());
        // Every truncation is refused, never a panic.
        let good = list(&[opcode(8, 0, &poly([0, 0, 10, 10], 0, 3, [1, 1]))]);
        assert!(read_opcode_list2(&good, 10, 10, 3).is_ok());
        for cut in 0..good.len() {
            assert!(read_opcode_list2(&good[..cut], 10, 10, 3).is_err(), "cut at {cut}");
        }
    }

    fn doubles_be(v: &[f64]) -> Vec<u8> {
        v.iter().flat_map(|x| x.to_be_bytes()).collect()
    }

    /// WarpRectilinear's parameters: N sets of kr0..kr3, kt0, kt1, then ĉ.
    fn warp_params(sets: &[[f64; 6]], centre: [f64; 2]) -> Vec<u8> {
        let mut v = (sets.len() as u32).to_be_bytes().to_vec();
        for set in sets {
            v.extend(doubles_be(set));
        }
        v.extend(doubles_be(&centre));
        v
    }

    fn vignette_params(k: [f64; 5], centre: [f64; 2]) -> Vec<u8> {
        let mut v = doubles_be(&k);
        v.extend(doubles_be(&centre));
        v
    }

    const SETS: [[f64; 6]; 3] = [
        [0.9996, -0.0479, -0.0982, 0.0555, 0.0004, -0.0002],
        [0.9993, -0.0472, -0.0986, 0.0553, 0.0003, -0.0001],
        [0.9992, -0.0460, -0.0994, 0.0553, 0.0002, -0.0003],
    ];

    fn image(orientation: u16) -> LensImage {
        LensImage { active_width: 640, active_height: 440, from_active: (12, 6), width: 620, height: 410, orientation, cfa: None }
    }

    fn plane_of(set: [f64; 6]) -> PlaneWarp {
        PlaneWarp { radial: [set[0], set[1], set[2], set[3]], tangential: [set[4], set[5]] }
    }

    #[test]
    fn three_plane_and_one_plane_warps_are_read() {
        let three = read_lens_opcodes(None, Some(&list(&[opcode(1, 0, &warp_params(&SETS, [0.5, 0.5]))])), &image(1));
        assert!(three.not_applied.is_empty(), "{:?}", three.not_applied);
        let lens = three.lens.unwrap();
        assert_eq!(lens.warp, Some(SETS.map(plane_of)));
        assert_eq!(lens.corrects, LensCorrects { distortion: true, fringes: true, falloff: false });
        assert_eq!(lens.falloff, None);
        // The centre: the active area's (320, 220) less the crop's origin;
        // the radius to its farthest pixel centre.
        assert_eq!(lens.centre, [314.0, 208.0]);
        assert!((lens.radius - (319.5f64).hypot(219.5)).abs() < 1e-9);
        assert_eq!(lens.axes, [1.0, 0.0, 0.0, 1.0]);
        let one = read_lens_opcodes(None, Some(&list(&[opcode(1, 0, &warp_params(&SETS[1..2], [0.25, 0.75]))])), &image(1)).lens.unwrap();
        assert_eq!(one.warp, Some([plane_of(SETS[1]); 3]));
        assert_eq!(one.corrects, LensCorrects { distortion: true, fringes: false, falloff: false });
        assert_eq!(one.centre, [0.5 + 0.25 * 639.0 - 6.0, 0.5 + 0.75 * 439.0 - 12.0]);
        // N must be 1 or 3.
        let two = read_lens_opcodes(None, Some(&list(&[opcode(1, 0, &warp_params(&SETS[..2], [0.5, 0.5]))])), &image(1));
        assert!(two.lens.is_none());
        assert!(two.not_applied[0].starts_with("OpcodeList3: WarpRectilinear is not applied (it has 2 coefficient sets"), "{:?}", two.not_applied);
    }

    #[test]
    fn a_vignette_before_or_after_the_warp_and_from_opcode_list2() {
        let k = [0.31, -0.12, 0.05, 0.0, 0.001];
        let warp = opcode(1, 0, &warp_params(&SETS, [0.5, 0.5]));
        let vig = opcode(3, 0, &vignette_params(k, [0.5, 0.5]));
        let after = read_lens_opcodes(None, Some(&list(&[warp.clone(), vig.clone()])), &image(1)).lens.unwrap();
        assert_eq!(after.falloff, Some(LensFalloff { gain: k, after_warp: true }));
        assert!(after.corrects.falloff);
        let before = read_lens_opcodes(None, Some(&list(&[vig.clone(), warp.clone()])), &image(1)).lens.unwrap();
        assert_eq!(before.falloff, Some(LensFalloff { gain: k, after_warp: false }));
        // A vignette alone, in OpcodeList2.
        let alone = read_lens_opcodes(Some(&list(&[vig.clone()])), None, &image(1));
        assert!(alone.not_applied.is_empty());
        let alone = alone.lens.unwrap();
        assert_eq!((alone.warp, alone.falloff), (None, Some(LensFalloff { gain: k, after_warp: false })));
        assert_eq!(alone.corrects, LensCorrects { distortion: false, fringes: false, falloff: true });
        // OpcodeList2's with OpcodeList3's warp.
        let both = read_lens_opcodes(Some(&list(&[vig.clone()])), Some(&list(&[warp.clone()])), &image(1)).lens.unwrap();
        assert_eq!(both.falloff, Some(LensFalloff { gain: k, after_warp: false }));
        assert!(both.warp.is_some());
        // Not before a MapPolynomial, which the lens stage comes after.
        let poly = opcode(8, 0, &polynomial([0, 0, 440, 640], 0, 3, [1, 1], &[0.0, 1.0]));
        let r = read_lens_opcodes(Some(&list(&[vig.clone(), poly.clone()])), None, &image(1));
        assert!(r.lens.is_none() && r.not_applied[0].starts_with("OpcodeList2: FixVignetteRadial is not applied (a MapPolynomial follows it"), "{:?}", r.not_applied);
        assert!(read_lens_opcodes(Some(&list(&[poly, vig.clone()])), None, &image(1)).lens.is_some());
        // OpcodeList2's reader passes it over.
        assert!(read_opcode_list2(&list(&[vig.clone()]), 640, 440, 3).unwrap().is_empty());
        // A vignette about another centre than the warp's is not applied.
        let off = opcode(3, 0, &vignette_params(k, [0.52, 0.5]));
        let r = read_lens_opcodes(None, Some(&list(&[warp.clone(), off])), &image(1));
        assert_eq!(r.not_applied, ["OpcodeList3: FixVignetteRadial is not applied (its centre is not the warp's)"]);
        assert!(r.lens.unwrap().falloff.is_none());
        // Two of a kind.
        let r = read_lens_opcodes(None, Some(&list(&[warp.clone(), vig.clone(), warp.clone(), vig.clone()])), &image(1));
        assert_eq!(r.not_applied, ["OpcodeList3: WarpRectilinear is not applied (a second warp)", "OpcodeList3: FixVignetteRadial is not applied (a second one)"]);
    }

    #[test]
    fn what_the_lens_reader_does_not_apply_is_said_and_optional_opcodes_are_skipped() {
        let warp = opcode(1, 0, &warp_params(&SETS, [0.5, 0.5]));
        // A required GainMap that cannot be read and a WarpFisheye are
        // named; optional ones are not.
        let r = read_lens_opcodes(None, Some(&list(&[opcode(9, 0, &[0; 8]), warp.clone(), opcode(2, 0, &[0; 8]), opcode(77, 1, &[1, 2, 3])])), &image(1));
        assert_eq!(r.not_applied, ["OpcodeList3: GainMap is not applied (its parameters are shorter than they should be)", "OpcodeList3: WarpFisheye is not applied"]);
        assert!(r.lens.unwrap().warp.is_some());
        let r = read_lens_opcodes(None, Some(&list(&[opcode(9, 1, &[0; 8]), opcode(77, 0, &[])])), &image(1));
        assert_eq!(r.not_applied, ["OpcodeList3: opcode 77 is not applied"]);
        assert!(r.lens.is_none());
        // A newer version than this reader's is not applied.
        let mut newer = warp.clone();
        newer[4..8].copy_from_slice(&0x0200_0000u32.to_be_bytes());
        let r = read_lens_opcodes(None, Some(&list(&[newer])), &image(1));
        assert!(r.lens.is_none() && r.not_applied[0].contains("newer than this reader"), "{:?}", r.not_applied);
        // An optional WarpRectilinear2 then a WarpRectilinear: the baseline
        // is applied (the skip rule is for readers that apply the first).
        let r = read_lens_opcodes(None, Some(&list(&[opcode(14, 1, &[0; 40]), warp.clone()])), &image(1));
        assert!(r.not_applied.is_empty(), "{:?}", r.not_applied);
        assert_eq!(r.lens.unwrap().warp, Some(SETS.map(plane_of)));
        // A required one is named.
        let r = read_lens_opcodes(None, Some(&list(&[opcode(14, 0, &[0; 40]), warp.clone()])), &image(1));
        assert_eq!(r.not_applied, ["OpcodeList3: WarpRectilinear2 is not applied"]);
        // A warp whose radial function turns back is refused, per plane.
        let mut bad = SETS;
        bad[2] = [1.0, -0.6, 0.0, 0.0, 0.0, 0.0];
        let r = read_lens_opcodes(None, Some(&list(&[opcode(1, 0, &warp_params(&bad, [0.5, 0.5]))])), &image(1));
        assert!(r.lens.is_none());
        assert!(r.not_applied[0].starts_with("OpcodeList3: WarpRectilinear is not applied (plane 3's radial function does not increase on 0..1"), "{:?}", r.not_applied);
        // A coefficient that is not a number.
        let mut nan = SETS;
        nan[0][3] = f64::NAN;
        assert!(read_lens_opcodes(None, Some(&list(&[opcode(1, 0, &warp_params(&nan, [0.5, 0.5]))])), &image(1)).not_applied[0].contains("not a number"));
    }

    #[test]
    fn truncated_lens_lists_are_refused_never_a_panic() {
        let good = list(&[opcode(1, 0, &warp_params(&SETS, [0.5, 0.5])), opcode(3, 0, &vignette_params([0.1, 0.0, 0.0, 0.0, 0.0], [0.5, 0.5]))]);
        assert!(read_lens_opcodes(None, Some(&good), &image(1)).not_applied.is_empty());
        for cut in 0..good.len() {
            let r = read_lens_opcodes(Some(&good[..cut]), Some(&good[..cut]), &image(1));
            assert!(r.lens.is_none(), "cut at {cut}");
            assert_eq!(r.not_applied, ["OpcodeList3: not read (the opcode list is shorter than it says)"], "cut at {cut}");
        }
        // A parameter area shorter than its opcode needs, inside a whole list.
        let short = list(&[opcode(1, 0, &warp_params(&SETS, [0.5, 0.5])[..100])]);
        assert!(read_lens_opcodes(None, Some(&short), &image(1)).not_applied[0].contains("shorter than they should be"));
        assert!(read_lens_opcodes(None, Some(&u32::MAX.to_be_bytes()), &image(1)).not_applied[0].contains("more than"));
    }

    #[test]
    fn the_radial_constraint_finds_the_least_slope() {
        assert!(radial_increasing([1.0, 0.0, 0.0, 0.0]).is_ok());
        assert!(radial_increasing([0.9996, -0.0479, -0.0982, 0.0555]).is_ok());
        // w′(1) = 1 − 3·0.4 < 0.
        let (slope, r) = radial_increasing([1.0, -0.4, 0.0, 0.0]).unwrap_err();
        assert!((slope + 0.2).abs() < 1e-12 && (r - 1.0).abs() < 1e-12);
        // A dip inside 0..1 and back up: w′ = 1 − 6s + 7.5s², least at
        // s = 0.4, where it is −0.2; positive at both ends.
        let (slope, r) = radial_increasing([1.0, -2.0, 1.5, 0.0]).unwrap_err();
        assert!((slope + 0.2).abs() < 1e-12 && (r - 0.4f64.sqrt()).abs() < 1e-12, "{slope} {r}");
        // The same shape, shallower, stays positive: w′ = 1 − 6s + 10.5s².
        assert!(radial_increasing([1.0, -2.0, 2.1, 0.0]).is_ok());
        assert!(radial_increasing([0.0, 0.0, 0.0, 0.0]).is_err());
    }

    /// The warp of a point through the description and the lens pass (f32)
    /// against the specification's formulas computed here in f64 on the
    /// active area, tangential terms included, for every orientation: a
    /// point's corrected position in the oriented frame is the oriented
    /// image of its position in the stored frame.
    #[test]
    fn the_warp_is_the_specifications_in_every_orientation() {
        use crate::lens::{resolve, sample_positions, LensSettings};
        let mut sets = SETS;
        sets[0][4] = 0.004;
        sets[1][5] = -0.003;
        sets[2][4] = -0.002;
        sets[2][5] = 0.0025;
        let hat = [0.46, 0.53];
        let raw = list(&[opcode(1, 0, &warp_params(&sets, hat))]);
        let base = image(1);
        let (wa, ha) = (base.active_width as f64, base.active_height as f64);
        let (w, h) = (base.width as f64, base.height as f64);
        let (oy, ox) = (base.from_active.0 as f64, base.from_active.1 as f64);
        // The specification, on the active area's pixel coordinates (pixel
        // indices, the top-left pixel at 0 and the bottom-right at W − 1).
        let spec = |plane: usize, s: [f64; 2]| -> [f64; 2] {
            let (x, y) = (s[0] - 0.5 + ox, s[1] - 0.5 + oy);
            let (x0, y0, x1, y1) = (0.0, 0.0, wa - 1.0, ha - 1.0);
            let cx = x0 + hat[0] * (x1 - x0);
            let cy = y0 + hat[1] * (y1 - y0);
            let mx = (x0 - cx).abs().max((x1 - cx).abs());
            let my = (y0 - cy).abs().max((y1 - cy).abs());
            let m = (mx * mx + my * my).sqrt();
            let (dx, dy) = ((x - cx) / m, (y - cy) / m);
            let r2 = dx * dx + dy * dy;
            let k = sets[plane];
            let f = k[0] + k[1] * r2 + k[2] * r2 * r2 + k[3] * r2 * r2 * r2;
            let (dxr, dyr) = (f * dx, f * dy);
            let dxt = k[4] * (2.0 * dx * dy) + k[5] * (r2 + 2.0 * dx * dx);
            let dyt = k[5] * (2.0 * dx * dy) + k[4] * (r2 + 2.0 * dy * dy);
            let (xs, ys) = (cx + m * (dxr + dxt), cy + m * (dyr + dyt));
            [xs + 0.5 - ox, ys + 0.5 - oy]
        };
        for o in 1..=8u16 {
            let lens = read_lens_opcodes(None, Some(&raw), &LensImage { orientation: o, ..base }).lens.unwrap();
            let (oriented_w, oriented_h) = if o >= 5 { (h, w) } else { (w, h) };
            // The lens frame at full size: Δ = axes · (p − centre) / radius.
            let (a, c, r) = (lens.axes, lens.centre, lens.radius);
            let settings = LensSettings {
                to_source: [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0],
                to_lens: [a[0] / r, a[1] / r, -(a[0] * c[0] + a[1] * c[1]) / r, a[2] / r, a[3] / r, -(a[2] * c[0] + a[3] * c[1]) / r],
                from_lens: [r * a[0], r * a[2], c[0], r * a[1], r * a[3], c[1]],
                source_size: [oriented_w, oriented_h],
                warp: lens.warp,
                falloff: None,
                gain_map: None,
                curves: None,
                distortion: 0.0,
                vignetting: 0.0,
                fringes: 0.0,
                encoded: false,
            };
            let pass = resolve(&settings).unwrap();
            let mut worst = 0.0f64;
            for j in 0..=10 {
                for i in 0..=10 {
                    let s = [w * i as f64 / 10.0, h * j as f64 / 10.0];
                    let p = orient_point(o, w, h, s);
                    let got = sample_positions(&pass, [p[0] as f32, p[1] as f32]).unwrap();
                    for k in 0..3 {
                        let want = orient_point(o, w, h, spec(k, s));
                        let d = (f64::from(got.q[k][0]) - want[0]).hypot(f64::from(got.q[k][1]) - want[1]);
                        worst = worst.max(d);
                        assert!(d < 2e-3, "orientation {o}, stored point {s:?}, plane {k}: {:?} against {want:?}", got.q[k]);
                    }
                }
            }
            // The test moves points: the warp is far from the identity here.
            let moved = orient_point(o, w, h, spec(1, [0.0, 0.0]));
            assert!(moved[0].min(moved[1]).min(oriented_w - moved[0]).min(oriented_h - moved[1]) > 5.0, "orientation {o}: {moved:?}");
            assert!(worst < 2e-3);
        }
    }


    // ---- Gain maps.

    /// GainMap's parameters: the area, planes, pitch, `points` as
    /// (columns, rows), `spacing` and `origin` as (horizontal, vertical),
    /// MapPlanes, then the gains row by row.
    #[allow(clippy::too_many_arguments)]
    fn gain_map_params(area: [u32; 4], plane: u32, planes: u32, pitch: [u32; 2], points: [u32; 2], spacing: [f64; 2], origin: [f64; 2], map_planes: u32, gains: &[f32]) -> Vec<u8> {
        let mut v = Vec::new();
        for x in [area[0], area[1], area[2], area[3], plane, planes, pitch[0], pitch[1], points[1], points[0]] {
            v.extend(x.to_be_bytes());
        }
        v.extend(doubles_be(&[spacing[1], spacing[0], origin[1], origin[0]]));
        v.extend(map_planes.to_be_bytes());
        for g in gains {
            v.extend(g.to_be_bytes());
        }
        v
    }

    /// The active area of `image`, as a GainMap's area.
    const WHOLE: [u32; 4] = [0, 0, 440, 640];

    /// Distinct gains for a `cols × rows` map of `planes` planes.
    fn ramp(cols: u32, rows: u32, planes: u32) -> Vec<f32> {
        (0..rows * cols * planes).map(|n| 1.0 + 0.004 * (n / planes) as f32 + 0.1 * (n % planes) as f32).collect()
    }

    /// A 5 × 4 three-plane map over the active area at pitch 1.
    fn rgb_map(gains: &[f32]) -> Vec<u8> {
        opcode(9, 0, &gain_map_params(WHOLE, 0, 3, [1, 1], [5, 4], [0.25, 1.0 / 3.0], [0.0, 0.0], 3, gains))
    }

    /// The gain of the description's map at an oriented frame position.
    fn gain_at(map: &crate::lens::LensGainMap, p: [f64; 2]) -> [f32; 3] {
        use crate::lens::{grid_position, sample_gain_map};
        let g = map.to_grid(&[1.0, 0.0, 0.0, 0.0, 1.0, 0.0]).map(|x| x as f32);
        sample_gain_map(&map.gains, [map.cols, map.rows], grid_position(&g, [map.cols, map.rows], [p[0] as f32, p[1] as f32]))
    }

    fn mosaic(orientation: u16, cfa: [u8; 4]) -> LensImage {
        LensImage { cfa: Some(cfa), ..image(orientation) }
    }

    #[test]
    fn a_three_plane_map_before_and_after_the_warp() {
        let gains = ramp(5, 4, 3);
        let warp = opcode(1, 0, &warp_params(&SETS, [0.5, 0.5]));
        for (ops, after) in [(vec![rgb_map(&gains), warp.clone()], false), (vec![warp.clone(), rgb_map(&gains)], true)] {
            let r = read_lens_opcodes(None, Some(&list(&ops)), &image(1));
            assert!(r.not_applied.is_empty(), "{:?}", r.not_applied);
            let lens = r.lens.unwrap();
            let m = lens.gain_map.clone().unwrap();
            assert_eq!((m.cols, m.rows, m.after_warp), (5, 4, after));
            // Relative 0 is the active area's edge; the frame starts 6
            // columns and 12 rows into it.
            assert_eq!(m.origin, [-6.0, -12.0]);
            assert!((m.spacing[0] - 160.0).abs() < 1e-9 && (m.spacing[1] - 440.0 / 3.0).abs() < 1e-9);
            assert_eq!(m.gains, gains);
            assert!(lens.corrects.falloff && lens.corrects.distortion);
            assert!(lens.warp.is_some());
            let json = serde_json::to_string(&lens).unwrap();
            assert!(json.contains(&format!("\"gainMap\":{{\"cols\":5,\"rows\":4,\"origin\":[-6.0,-12.0],\"spacing\":[160.0,{}],\"afterWarp\":{after},\"gains\":[1.0,1.1,1.2,1.004,", 440.0f64 / 3.0)), "{json}");
        }
        // A map alone: the lens frame is the active area's centre.
        let r = read_lens_opcodes(None, Some(&list(&[rgb_map(&gains)])), &image(1));
        let lens = r.lens.unwrap();
        assert!(lens.warp.is_none() && lens.falloff.is_none() && !lens.gain_map.as_ref().unwrap().after_warp);
        assert_eq!(lens.centre, [320.0 - 6.0, 220.0 - 12.0]);
        assert_eq!(lens.corrects, LensCorrects { distortion: false, fringes: false, falloff: true });
        // No gain map, no field.
        let plain = read_lens_opcodes(None, Some(&list(&[warp])), &image(1)).lens.unwrap();
        assert!(serde_json::to_string(&plain).unwrap().contains("\"gainMap\":null"));
    }

    #[test]
    fn fewer_map_planes_than_planes_serve_the_rest_with_the_last() {
        let gains: Vec<f32> = (0..20).flat_map(|i| [1.5 + i as f32 * 0.01, 1.25]).collect();
        let op = opcode(9, 0, &gain_map_params(WHOLE, 0, 3, [1, 1], [5, 4], [0.25, 1.0 / 3.0], [0.0, 0.0], 2, &gains));
        let m = read_lens_opcodes(None, Some(&list(&[op])), &image(1)).lens.unwrap().gain_map.unwrap();
        assert_eq!(&m.gains[..6], &[1.5, 1.25, 1.25, 1.51, 1.25, 1.25]);
        // A map of one plane alone leaves the others at 1; Plane 1, Planes 2
        // with one map plane gives green and blue its gain.
        let op = opcode(9, 0, &gain_map_params(WHOLE, 1, 2, [1, 1], [1, 1], [0.0, 0.0], [0.5, 0.5], 1, &[1.3]));
        let m = read_lens_opcodes(None, Some(&list(&[op])), &image(1)).lens.unwrap().gain_map.unwrap();
        assert_eq!(m.gains, [1.0, 1.3, 1.3]);
        // Past the image's three planes is not applied.
        let op = opcode(9, 0, &gain_map_params(WHOLE, 2, 2, [1, 1], [1, 1], [0.0, 0.0], [0.5, 0.5], 1, &[1.3]));
        let r = read_lens_opcodes(None, Some(&list(&[op])), &image(1));
        assert!(r.lens.is_none() && r.not_applied[0].starts_with("OpcodeList3: GainMap is not applied (it modifies planes 2..4"), "{:?}", r.not_applied);
    }

    #[test]
    fn a_one_point_map_is_one_gain_everywhere() {
        let op = opcode(9, 0, &gain_map_params(WHOLE, 0, 3, [1, 1], [1, 1], [0.0, 0.0], [0.5, 0.5], 3, &[1.2, 1.0, 0.9]));
        let m = read_lens_opcodes(None, Some(&list(&[op])), &image(6)).lens.unwrap().gain_map.unwrap();
        assert_eq!((m.cols, m.rows, m.spacing), (1, 1, [1.0, 1.0]));
        for p in [[0.0, 0.0], [205.0, 310.0], [410.0, 620.0], [-50.0, 900.0]] {
            assert_eq!(gain_at(&m, p), [1.2, 1.0, 0.9]);
        }
        // On a mosaic in OpcodeList2, pitch 1 and one plane: every colour's
        // gain, as the Samsung-style constant per colour is not (that is
        // per phase, below).
        let op = opcode(9, 0, &gain_map_params(WHOLE, 0, 1, [1, 1], [1, 1], [0.0, 0.0], [0.5, 0.5], 1, &[1.4]));
        let r = read_lens_opcodes(Some(&list(&[op])), None, &mosaic(1, [0, 1, 1, 2]));
        assert!(r.not_applied.is_empty(), "{:?}", r.not_applied);
        assert_eq!(r.lens.unwrap().gain_map.unwrap().gains, [1.4, 1.4, 1.4]);
    }

    /// Four maps at pitch 2, one a Bayer phase, through each of the four
    /// patterns: red and blue are their phase's, green the mean of two.
    #[test]
    fn bayer_phase_maps_fold_into_one_colour_map() {
        let phase_gain = |phase: usize, point: usize| 1.0 + 0.1 * (phase + 1) as f32 + 0.01 * point as f32;
        let phase_op = |top: u32, left: u32, optional: u32| {
            let phase = (top * 2 + left) as usize;
            let gains: Vec<f32> = (0..6).map(|p| phase_gain(phase, p)).collect();
            opcode(9, optional, &gain_map_params([top, left, 440, 640], 0, 1, [2, 2], [3, 2], [0.5, 1.0], [0.0, 0.0], 1, &gains))
        };
        let all: Vec<Vec<u8>> = [(0, 0), (0, 1), (1, 0), (1, 1)].iter().map(|&(t, l)| phase_op(t, l, 0)).collect();
        for cfa in [[0u8, 1, 1, 2], [1, 0, 2, 1], [1, 2, 0, 1], [2, 1, 1, 0]] {
            let r = read_lens_opcodes(Some(&list(&all)), None, &mosaic(1, cfa));
            assert!(r.not_applied.is_empty(), "{cfa:?}: {:?}", r.not_applied);
            let m = r.lens.unwrap().gain_map.unwrap();
            assert_eq!((m.cols, m.rows, m.after_warp), (3, 2, false));
            let of = |c: u8| (0..4).filter(|&p| cfa[p] == c).collect::<Vec<_>>();
            for point in 0..6 {
                let want = [phase_gain(of(0)[0], point), (phase_gain(of(1)[0], point) + phase_gain(of(1)[1], point)) * 0.5, phase_gain(of(2)[0], point)];
                assert_eq!(&m.gains[point * 3..point * 3 + 3], &want, "{cfa:?} point {point}");
            }
        }
        // An incomplete set is not applied, with one sentence; an optional
        // incomplete set is passed over.
        let r = read_lens_opcodes(Some(&list(&all[..3])), None, &mosaic(1, [0, 1, 1, 2]));
        assert!(r.lens.is_none());
        assert_eq!(r.not_applied, ["OpcodeList2: the Bayer-phase GainMaps are not applied (only 3 of the four Bayer phases have one)"]);
        let optional: Vec<Vec<u8>> = [(0, 0), (1, 1)].iter().map(|&(t, l)| phase_op(t, l, 1)).collect();
        let r = read_lens_opcodes(Some(&list(&optional)), None, &mosaic(1, [0, 1, 1, 2]));
        assert!(r.lens.is_none() && r.not_applied.is_empty(), "{:?}", r.not_applied);
        // Differing grids.
        let mut other = all.clone();
        other[3] = opcode(9, 0, &gain_map_params([1, 1, 440, 640], 0, 1, [2, 2], [3, 2], [0.5, 1.0], [0.01, 0.0], 1, &[1.2; 6]));
        let r = read_lens_opcodes(Some(&list(&other)), None, &mosaic(1, [0, 1, 1, 2]));
        assert_eq!(r.not_applied, ["OpcodeList2: the Bayer-phase GainMaps are not applied (their grids differ)"]);
        // Four maps of all ones are nothing.
        let ones: Vec<Vec<u8>> = [(0, 0), (0, 1), (1, 0), (1, 1)].iter().map(|&(t, l)| opcode(9, 0, &gain_map_params([t, l, 440, 640], 0, 1, [2, 2], [1, 1], [0.0, 0.0], [0.5, 0.5], 1, &[1.0]))).collect();
        let r = read_lens_opcodes(Some(&list(&ones)), None, &mosaic(1, [0, 1, 1, 2]));
        assert!(r.lens.is_none() && r.not_applied.is_empty());
        // Constant per colour, one point each (as some phones write).
        let constant: Vec<Vec<u8>> = [(0, 0, 1.5f32), (0, 1, 1.0), (1, 0, 1.0), (1, 1, 1.8)].iter().map(|&(t, l, g)| opcode(9, 0, &gain_map_params([t, l, 440, 640], 0, 1, [2, 2], [1, 1], [0.0, 0.0], [0.5, 0.5], 1, &[g]))).collect();
        let m = read_lens_opcodes(Some(&list(&constant)), None, &mosaic(1, [0, 1, 1, 2])).lens.unwrap().gain_map.unwrap();
        assert_eq!(m.gains, [1.5, 1.0, 1.8]);
    }

    #[test]
    fn a_map_that_does_not_cover_the_frame_is_not_applied() {
        // The frame is rows 12..422 and columns 6..626 of the active area.
        for area in [[13, 0, 440, 640], [0, 7, 440, 640], [0, 0, 421, 640], [0, 0, 440, 625]] {
            let op = opcode(9, 0, &gain_map_params(area, 0, 3, [1, 1], [1, 1], [0.0, 0.0], [0.5, 0.5], 1, &[1.3]));
            let r = read_lens_opcodes(None, Some(&list(&[op])), &image(1));
            assert!(r.lens.is_none(), "{area:?}");
            assert!(r.not_applied[0].starts_with(&format!("OpcodeList3: GainMap is not applied (it covers rows {}..{} and columns {}..{} of the active area, not all of the 620 × 410 frame at (6, 12))", area[0], area[2], area[1], area[3])), "{:?}", r.not_applied);
        }
        // Exactly the frame is enough.
        let op = opcode(9, 0, &gain_map_params([12, 6, 422, 626], 0, 3, [1, 1], [1, 1], [0.0, 0.0], [0.5, 0.5], 1, &[1.3]));
        assert!(read_lens_opcodes(None, Some(&list(&[op])), &image(1)).lens.is_some());
        // A map of all ones is dropped without a word, whatever its area.
        let ones = opcode(9, 0, &gain_map_params([13, 8, 100, 100], 0, 3, [1, 1], [2, 2], [1.0, 1.0], [0.0, 0.0], 1, &[1.0; 4]));
        let r = read_lens_opcodes(None, Some(&list(&[opcode(1, 0, &warp_params(&[[1.0, 0.0, 0.0, 0.0, 0.0, 0.0]], [0.5, 0.5])), ones])), &image(1));
        assert!(r.not_applied.is_empty(), "{:?}", r.not_applied);
        let lens = r.lens.unwrap();
        assert!(lens.gain_map.is_none());
        assert_eq!(lens.corrects, LensCorrects::default());
    }

    #[test]
    fn maps_on_one_side_multiply_and_a_second_side_is_refused() {
        let a = ramp(5, 4, 3);
        let b: Vec<f32> = (0..60).map(|i| 1.0 + 0.002 * i as f32).collect();
        let warp = opcode(1, 0, &warp_params(&SETS, [0.5, 0.5]));
        let m = read_lens_opcodes(None, Some(&list(&[rgb_map(&a), rgb_map(&b), warp.clone()])), &image(1)).lens.unwrap().gain_map.unwrap();
        assert_eq!(m.gains, a.iter().zip(&b).map(|(x, y)| x * y).collect::<Vec<f32>>());
        let r = read_lens_opcodes(None, Some(&list(&[rgb_map(&a), warp.clone(), rgb_map(&b)])), &image(1));
        assert_eq!(r.not_applied, ["OpcodeList3: GainMap is not applied (another gain map is on the other side of the warp)"]);
        assert_eq!(r.lens.unwrap().gain_map.unwrap().gains, a);
        let other = opcode(9, 0, &gain_map_params(WHOLE, 0, 3, [1, 1], [2, 2], [1.0, 1.0], [0.0, 0.0], 1, &[1.1; 4]));
        let r = read_lens_opcodes(None, Some(&list(&[rgb_map(&a), other])), &image(1));
        assert_eq!(r.not_applied, ["OpcodeList3: GainMap is not applied (another gain map has another grid)"]);
        // OpcodeList2's map is before OpcodeList3's warp.
        let list2 = list(&[opcode(9, 0, &gain_map_params(WHOLE, 0, 3, [1, 1], [5, 4], [0.25, 1.0 / 3.0], [0.0, 0.0], 3, &a))]);
        let m = read_lens_opcodes(Some(&list2), Some(&list(&[warp])), &image(1)).lens.unwrap().gain_map.unwrap();
        assert!(!m.after_warp);
    }

    #[test]
    fn empty_lists_and_lists_of_nothing_say_nothing() {
        let none = list(&[]);
        assert_eq!(none, [0, 0, 0, 0]);
        let r = read_lens_opcodes(Some(&none), Some(&none), &image(1));
        assert!(r.lens.is_none() && r.not_applied.is_empty());
        assert!(read_opcode_list2(&none, 10, 10, 1).unwrap().is_empty());
    }

    /// OpcodeList2's polynomials are applied as before beside its gain
    /// maps, which go to the lens; a map before a polynomial is not applied.
    #[test]
    fn a_list_of_polynomials_and_gain_maps() {
        let poly = opcode(8, 0, &polynomial([0, 0, 440, 640], 0, 1, [1, 1], &[0.0, 0.0625, 0.0, 0.9375]));
        let map = opcode(9, 0, &gain_map_params(WHOLE, 0, 1, [1, 1], [2, 2], [1.0, 1.0], [0.0, 0.0], 1, &[1.1, 1.2, 1.3, 1.4]));
        let raw = list(&[poly.clone(), map.clone()]);
        let maps = read_opcode_list2(&raw, 640, 440, 1).unwrap();
        assert_eq!(maps.polynomials.len(), 1);
        let r = read_lens_opcodes(Some(&raw), None, &mosaic(1, [0, 1, 1, 2]));
        assert!(r.not_applied.is_empty(), "{:?}", r.not_applied);
        assert_eq!(r.lens.unwrap().gain_map.unwrap().gains, [1.1, 1.1, 1.1, 1.2, 1.2, 1.2, 1.3, 1.3, 1.3, 1.4, 1.4, 1.4]);
        let raw = list(&[map, poly]);
        assert_eq!(read_opcode_list2(&raw, 640, 440, 1).unwrap().polynomials.len(), 1);
        let r = read_lens_opcodes(Some(&raw), None, &mosaic(1, [0, 1, 1, 2]));
        assert!(r.lens.is_none());
        assert_eq!(r.not_applied, ["OpcodeList2: GainMap is not applied (a MapPolynomial follows it, and the lens stage comes after the polynomials)"]);
        // A required GainMap that cannot be read refuses the list.
        assert!(read_opcode_list2(&list(&[opcode(9, 0, &[0; 20])]), 640, 440, 1).unwrap_err().contains("GainMap"));
    }

    #[test]
    fn truncated_and_oversized_gain_maps_are_refused_never_a_panic() {
        let good = list(&[rgb_map(&ramp(5, 4, 3))]);
        assert!(read_lens_opcodes(None, Some(&good), &image(1)).not_applied.is_empty());
        for cut in 0..good.len() {
            let r = read_lens_opcodes(None, Some(&good[..cut]), &image(1));
            assert!(r.lens.is_none(), "cut at {cut}");
            assert_eq!(r.not_applied, ["OpcodeList3: not read (the opcode list is shorter than it says)"], "cut at {cut}");
        }
        // Inside a whole list: the parameters cut short.
        let params = gain_map_params(WHOLE, 0, 3, [1, 1], [5, 4], [0.25, 1.0 / 3.0], [0.0, 0.0], 3, &ramp(5, 4, 3));
        for cut in [0, 40, 75, 76, params.len() - 1] {
            let r = read_lens_opcodes(None, Some(&list(&[opcode(9, 0, &params[..cut])])), &image(1));
            assert_eq!(r.not_applied, ["OpcodeList3: GainMap is not applied (its parameters are shorter than they should be)"], "cut at {cut}");
        }
        // A grid far larger than its bytes is refused before anything is
        // allocated from it.
        for points in [[1 << 30, 4], [1024, 1024], [0, 3]] {
            let r = read_lens_opcodes(None, Some(&list(&[opcode(9, 0, &gain_map_params(WHOLE, 0, 3, [1, 1], points, [0.001, 0.001], [0.0, 0.0], 3, &[]))])), &image(1));
            assert!(r.not_applied[0].contains("more than this reader takes"), "{points:?}: {:?}", r.not_applied);
        }
        let negative = opcode(9, 0, &gain_map_params(WHOLE, 0, 3, [1, 1], [1, 1], [0.0, 0.0], [0.5, 0.5], 1, &[-1.0]));
        assert!(read_lens_opcodes(None, Some(&list(&[negative])), &image(1)).not_applied[0].contains("negative"));
        let flat = opcode(9, 0, &gain_map_params(WHOLE, 0, 3, [1, 1], [3, 3], [0.0, 0.5], [0.0, 0.0], 1, &[1.1; 9]));
        assert!(read_lens_opcodes(None, Some(&list(&[flat])), &image(1)).not_applied[0].contains("spacing"));
        let pitch = opcode(9, 0, &gain_map_params(WHOLE, 0, 3, [2, 2], [1, 1], [0.0, 0.0], [0.5, 0.5], 1, &[1.1]));
        assert!(read_lens_opcodes(None, Some(&list(&[pitch])), &image(1)).not_applied[0].contains("pitch is 2 × 2"));
    }

    /// A gain at a known stored grid point lands where `orient_point` puts
    /// that point, in every orientation, and the grid between agrees.
    #[test]
    fn the_gain_map_follows_the_orientation() {
        let gains = ramp(5, 4, 3);
        let op = opcode(9, 0, &gain_map_params(WHOLE, 0, 3, [1, 1], [5, 4], [0.23, 0.31], [0.04, -0.05], 3, &gains));
        let base = image(1);
        let (w, h) = (base.width as f64, base.height as f64);
        // Grid point (i, j) in the decode's plane, from the specification:
        // relative coordinates of the active area, pixel-centred.
        let stored = |i: f64, j: f64| [(0.04 + i * 0.23) * 640.0 - 6.0, (-0.05 + j * 0.31) * 440.0 - 12.0];
        let point = |i: usize, j: usize| [gains[(j * 5 + i) * 3], gains[(j * 5 + i) * 3 + 1], gains[(j * 5 + i) * 3 + 2]];
        for o in 1..=8u16 {
            let m = read_lens_opcodes(None, Some(&list(std::slice::from_ref(&op))), &LensImage { orientation: o, ..base }).lens.unwrap().gain_map.unwrap();
            assert_eq!((m.cols, m.rows), if o >= 5 { (4, 5) } else { (5, 4) }, "orientation {o}");
            assert!(m.spacing[0] > 0.0 && m.spacing[1] > 0.0);
            for j in 0..4 {
                for i in 0..5 {
                    let got = gain_at(&m, orient_point(o, w, h, stored(i as f64, j as f64)));
                    let want = point(i, j);
                    assert!((0..3).all(|k| (got[k] - want[k]).abs() < 1e-5), "orientation {o}, point {i},{j}: {got:?} against {want:?}");
                }
            }
            // Halfway between points (1, 2) and (2, 3): the mean of the four.
            let got = gain_at(&m, orient_point(o, w, h, stored(1.5, 2.5)));
            for k in 0..3 {
                let want = (point(1, 2)[k] + point(2, 2)[k] + point(1, 3)[k] + point(2, 3)[k]) / 4.0;
                assert!((got[k] - want).abs() < 1e-5, "orientation {o}: {got:?}");
            }
        }
    }
}
