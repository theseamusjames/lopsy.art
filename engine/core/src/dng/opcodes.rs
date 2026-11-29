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
//! not linear without it. A `FixVignetteRadial` (opcode 3) is the lens
//! stage's, below, and passed over here.
//!
//! **The lens opcodes** ([`read_lens_opcodes`]): `WarpRectilinear` (1) and
//! `FixVignetteRadial` (3) in `OpcodeList3`, and a `FixVignetteRadial` in
//! `OpcodeList2`, become a `lens::LensDescription` on the oriented frame,
//! which the lens pass applies to the photo's layer (`lens` says how and
//! where). `WarpRectilinear`'s parameters are N (LONG; 1 for every plane,
//! or 3, one a plane) sets of `kr0..kr3, kt0, kt1` (DOUBLE), then the
//! centre `ĉx, ĉy` (DOUBLE), normalized from the top-left pixel to the
//! bottom-right one. `FixVignetteRadial`'s are `k0..k4` and `ĉx, ĉy`
//! (DOUBLE).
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
//! - *Whole or not at all.* Each opcode is applied whole or not at all.
//!   One that this reader does not apply (`WarpFisheye`,
//!   `WarpRectilinear2`, `GainMap`, a second warp or vignette, a vignette
//!   with a centre other than the warp's, a warp whose radial function
//!   fails the specification's constraint `w′(r) > 0` on 0..1 for some
//!   plane, a malformed one, …) is listed as not applied with a sentence;
//!   an optional one is passed over silently, as the specification allows.
//!   The DNG 1.6 skip rule (a warp right after an optional
//!   `WarpRectilinear2` is skipped by a reader that processes the latter)
//!   needs no code: `WarpRectilinear2` is not processed here, so the
//!   baseline warp after it is applied.
//! - *Before or after the warp.* A vignette that follows an applied warp in
//!   `OpcodeList3` is measured on the corrected image (`after_warp`); one
//!   before it, or in `OpcodeList2`, on the sensor's. One in `OpcodeList2`
//!   is taken only when the rest of that list is applied
//!   ([`read_opcode_list2`] succeeded) and no `MapPolynomial` follows it,
//!   since the lens stage comes after the polynomials. The specification
//!   applies it to the mosaic before highlight reconstruction; here it is a
//!   gain in the lens pass, after demosaic, which for a gain this smooth
//!   differs only where a channel is clipped.
//! - *No clipping.* The specification clips values to 0..1 after each
//!   opcode of `OpcodeList2` and `OpcodeList3`. The lens pass does not: the
//!   develop chain keeps reconstructed highlights above 1, and a gain or a
//!   resample of them must not throw that away.

use crate::lens::{orient_point, orientation_axes, LensCorrects, LensDescription, LensFalloff, PlaneWarp};

/// The most opcodes a list may hold here.
const MAX_OPCODES: u32 = 256;
/// The newest opcode version this reader was written to (DNG 1.7).
const NEWEST_VERSION: u32 = 0x0107_0000;
const MAP_POLYNOMIAL: u32 = 8;
const WARP_RECTILINEAR: u32 = 1;
const FIX_VIGNETTE_RADIAL: u32 = 3;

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
/// columns), the plane's size and its EXIF orientation.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LensImage {
    pub active_width: usize,
    pub active_height: usize,
    pub from_active: (usize, usize),
    pub width: usize,
    pub height: usize,
    pub orientation: u16,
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

/// Read the lens opcodes of a file: `list2` its `OpcodeList2` when the
/// rest of that list is applied ([`read_opcode_list2`] succeeded), `list3`
/// its `OpcodeList3`. Never fails: what cannot be applied is a sentence.
pub fn read_lens_opcodes(list2: Option<&[u8]>, list3: Option<&[u8]>, image: &LensImage) -> LensOpcodes {
    let mut out = LensOpcodes::default();
    let mut warp: Option<([PlaneWarp; 3], [f64; 2])> = None;
    let mut vignette: Option<Vignette> = None;

    // A vignette in OpcodeList2, when nothing applied follows it there.
    if let Some(Ok(ops)) = list2.map(parse_list) {
        for (i, op) in ops.iter().enumerate() {
            if op.id != FIX_VIGNETTE_RADIAL || op.version > NEWEST_VERSION {
                continue;
            }
            let refuse = |why: &str| (!op.optional).then(|| format!("OpcodeList2: FixVignetteRadial is not applied ({why})"));
            let later_polynomial = ops[i + 1..].iter().any(|o| o.id == MAP_POLYNOMIAL);
            let sentence = if vignette.is_some() {
                refuse("a second one")
            } else if later_polynomial {
                refuse("a MapPolynomial follows it, and the lens stage comes after the polynomials")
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
    let Some(hat) = warp.as_ref().map(|w| w.1).or(vignette.as_ref().map(|v| v.centre)) else { return out };
    let Some((centre, radius, axes)) = lens_frame(hat, image) else {
        out.not_applied.push("the lens opcodes are not applied (the image is too small to have a radius)".into());
        return out;
    };
    let planes = warp.map(|w| w.0);
    let falloff = vignette.map(|v| v.falloff);
    out.debug_log.push(format!(
        "[DNG lens] centre {:.2},{:.2} (normalized {:.4},{:.4}), radius {radius:.2}, orientation {}; warp {}; fall-off {}",
        centre[0],
        centre[1],
        hat[0],
        hat[1],
        image.orientation,
        planes.map_or("none".to_string(), |p| format!("{:?}", p.map(|q| q.radial))),
        falloff.map_or("none".to_string(), |f| format!("{:?}{}", f.gain, if f.after_warp { " after the warp" } else { "" })),
    ));
    out.lens = Some(LensDescription { centre, radius, axes, corrects: LensCorrects::of(planes.as_ref(), falloff.as_ref()), warp: planes, falloff });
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
        LensImage { active_width: 640, active_height: 440, from_active: (12, 6), width: 620, height: 410, orientation }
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
        // A required GainMap and WarpFisheye are named; optional ones are not.
        let r = read_lens_opcodes(None, Some(&list(&[opcode(9, 0, &[0; 8]), warp.clone(), opcode(2, 0, &[0; 8]), opcode(77, 1, &[1, 2, 3])])), &image(1));
        assert_eq!(r.not_applied, ["OpcodeList3: GainMap is not applied", "OpcodeList3: WarpFisheye is not applied"]);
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

}
