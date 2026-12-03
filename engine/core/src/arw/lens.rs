//! A Sony ARW's lens tables, as radial curves for the lens pass
//! (`crate::lens::LensCurves`), as a RAF's are (`crate::raf::lens`).
//!
//! **What the file holds.** The raw IFD (the SubIFD with the sensor data)
//! may carry three tables and a switch for each. The names and types are
//! those ExifTool's tag documentation gives (`int16s` throughout); what the
//! numbers mean is not published by Sony, and the conventions below were
//! reasoned from that documentation and the shape of the values, then
//! measured on real files against the camera's own embedded picture
//! (`tests/arw_lens.rs`):
//!
//! | tag | what | values |
//! |---|---|---|
//! | 0x7031 | vignetting switch | 256 off, 257 and 272 automatic, 511 no table |
//! | 0x7032 | vignetting table | 17: a count `n`, then `n` values |
//! | 0x7034 | fringe switch | 0 off, 1 automatic, 255 no table |
//! | 0x7035 | fringe table | 33: a count `2n`, then `n` red values and `n` blue |
//! | 0x7036 | distortion switch | 0 off, 1 and 17 automatic, 255 no table |
//! | 0x7037 | distortion table | 17: a count `n`, then `n` values |
//!
//! The values past the count are padding (zeros). The files seen write
//! `n` = 11 (an APS-C body of 2014) and 16. The distortion and fringe
//! switches record what the camera did to its own JPEG; their tables
//! describe the lens either way and are read whatever the switch says,
//! except where it says there is no table. The switch decides what the
//! photo opens with (below). Vignetting is different: with
//! the camera's vignetting correction on, the raw data already has it (on
//! every file measured, the uncorrected render's fall-off is the camera
//! JPEG's within 0.08 EV, and the table would add 0.6 to 1 EV more at
//! radius 0.85), so the vignetting table can apply only where its switch
//! says the correction was off (256); it is not offered at all yet (below).
//!
//! **Knots.** A table's `n` values sit at evenly spaced radii from the
//! frame's centre (knot 0) to knot `n − 1` at [`SonyModel::radius_unit`]
//! times the frame's half-diagonal (1: the corner); a table is linear in
//! the radius between knots and holds its last value past the last knot.
//!
//! **What the tables say**, `u` a destination radius:
//! - Distortion `D`: the green plane's source is
//!   `c · (1 + D(k·u) · distortion_unit) · Δ`, `c` the scale that keeps the
//!   frame filled (`crate::lens::fill_scale`). Negative values pull the
//!   frame's edges in from the sensor: barrel distortion corrected.
//!   `k` is where the table is read ([`table_reach`]): `c` itself where the
//!   frame is drawn smaller to stay filled (`c > 1`, a barrel lens whose
//!   table is 0 at the centre: the table is then a function of the radius
//!   before that scale), and 1 otherwise (a pincushion lens, and a table
//!   that carries its own scale at the centre, as the fixed-lens bodies'
//!   do, whose `c` is 1).
//!
//!   Measured on 29 files of 26 bodies whose camera corrected its own
//!   JPEG, as the corrected render's distance from that JPEG in full-size
//!   pixels, each file's mean: a median of 0.50 over the files, 25 of them
//!   within 2.5 (uncorrected, up to 78). Read at `u` instead, three barrel
//!   zooms are 1.7 to 8 out where they are 0.9 to 1.3 here; read at `c·u`
//!   whatever `c` is, four pincushion lenses are 2.4 to 8 out where they
//!   are 0.4 to 1.6; with the last knot at 0.975 or 1.025 of the
//!   half-diagonal the median is 1.1 and 1.6. Four files stay 3.8 to 7.3
//!   out under every reading tried (two bodies whose JPEG is about 4 and 5
//!   out whatever the table, a compact zoom and a full-frame body):
//!   something the tables do not say.
//! - Fringes `R`, `B`: the red and blue planes' scale against green's at
//!   the green plane's sensor radius `ρ = u · scale_G(u)`,
//!   `scale_R = scale_G · (1 + R(ρ) · fringe_unit)`, the same for blue.
//! - Vignetting `V`, at the sensor radius: the gain is
//!   `2^(V · vignetting_unit)` (the table in fractions of a stop). Not
//!   measured, and a camera's JPEG cannot measure it: where the switch is
//!   off the JPEG keeps the lens's fall-off as the raw data does. So the
//!   table is read and checked but not offered
//!   ([`SonyModel::applies_vignetting`], off in [`SONY`]) until a flat
//!   field has measured its unit.
//!
//! **What the photo opens with.** The file says what the camera did, and
//! the photo opens the same way, so it does not change shape against the
//! camera's own picture: a distortion or fringe table whose switch says the
//! camera's correction was off (0) is offered but not in use until the
//! photographer turns the photo's lens data on
//! (`LensDescription::opening` holds what is in use, with the curves of
//! those tables alone). Any other switch value, and a table with no switch
//! beside it, opens in use. The vignetting table, were it offered, would
//! open not in use: it applies only where the camera had the correction
//! off. On the 47 files measured, 30 open with distortion and fringes in
//! use, 10 with fringes alone and 2 with nothing.
//!
//! Anything else (a missing or damaged table, a count out of range, a
//! value past the limits below, curves the lens pass refuses) offers no
//! lens data for that table and says why in one line of the decode's log;
//! the file opens either way.

use crate::container::tiff::IfdEntry;
use crate::lens::{check_curves, fill_scale, LensCorrects, LensCurves, LensDescription, LensOpening, CURVE_SAMPLES};

/// The vignetting switch and table, in the raw IFD.
pub const VIGNETTING_SWITCH_TAG: u16 = 0x7031;
pub const VIGNETTING_TAG: u16 = 0x7032;
/// The fringe switch and table.
pub const FRINGE_SWITCH_TAG: u16 = 0x7034;
pub const FRINGE_TAG: u16 = 0x7035;
/// The distortion switch and table.
pub const DISTORTION_SWITCH_TAG: u16 = 0x7036;
pub const DISTORTION_TAG: u16 = 0x7037;

/// A switch's value that says the camera has no table for the lens.
const VIGNETTING_NO_TABLE: i32 = 511;
const NO_TABLE: i32 = 255;
/// The vignetting switch's value that says the camera left the vignetting
/// in the raw data: the only one under which the vignetting table is
/// applied.
const VIGNETTING_OFF: i16 = 256;
/// The distortion and fringe switches' value that says the camera's own
/// correction was off: the photo then opens with that table not in use.
const DISTORTION_OFF: i16 = 0;
const FRINGE_OFF: i16 = 0;

/// The fewest and most knots a table may have.
pub const MIN_KNOTS: usize = 2;
pub const MAX_KNOTS: usize = 16;

/// The radius between the curves' samples: 64 samples reach r = 1.05.
pub const CURVE_STEP: f64 = 1.0 / 60.0;

/// The largest distortion a table may hold, either way, as a fraction of
/// the radius.
const MAX_DISTORTION: f64 = 0.3;
/// The largest relative scale between planes a fringe table may hold.
const MAX_FRINGE: f64 = 0.01;
/// The range of vignetting gain a table may hold, stops.
const VIGNETTING_RANGE: (f64, f64) = (-0.5, 4.0);

/// How the tables' numbers are read: the conventions in the module docs.
/// One set ([`SONY`]); the struct lets a measurement try others.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SonyModel {
    /// A distortion value's fraction of the radius.
    pub distortion_unit: f64,
    /// A fringe value's relative scale.
    pub fringe_unit: f64,
    /// A vignetting value's stops.
    pub vignetting_unit: f64,
    /// The last knot's radius, frame half-diagonals.
    pub radius_unit: f64,
    /// Whether the vignetting table is offered where the camera left the
    /// vignetting in the raw data. A measurement of the unit turns it on.
    pub applies_vignetting: bool,
}

/// The conventions read from the documentation and measured on real files
/// (see the module docs and `tests/arw_lens.rs`): the distortion unit
/// (2⁻¹⁴, and its sign) and the radius by block matching against the
/// camera's corrected JPEG, the fringe unit (2⁻²¹) by the red and blue
/// planes' offsets against green on the mosaic, which the table removes
/// (over 42 files the measured offset is 0.94 of the table's at the
/// median, and the mean offset falls from 0.67 to 0.16 pixels for red and
/// from 0.33 to 0.18 for blue); the vignetting unit (2⁻¹³ stops) is not
/// measured, so the vignetting table is not offered.
pub const SONY: SonyModel = SonyModel { distortion_unit: 1.0 / 16384.0, fringe_unit: 1.0 / 2_097_152.0, vignetting_unit: 1.0 / 8192.0, radius_unit: 1.0, applies_vignetting: false };

/// The three tables and their switches as the raw IFD holds them, each
/// `None` when absent or not 16-bit integers.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct LensTables {
    pub vignetting: Option<Vec<i16>>,
    pub fringes: Option<Vec<i16>>,
    pub distortion: Option<Vec<i16>>,
    pub vignetting_switch: Option<i16>,
    pub fringe_switch: Option<i16>,
    pub distortion_switch: Option<i16>,
}

/// A tag's values as signed 16-bit integers (the documented type; an
/// unsigned short is read as the same bits).
fn int16s(entries: &[IfdEntry], tag: u16) -> Option<Vec<i16>> {
    let e = entries.iter().find(|e| e.tag == tag)?;
    match e.typ {
        3 | 8 => Some(e.raw_bytes.chunks_exact(2).take(e.count as usize).map(|b| i16::from_le_bytes([b[0], b[1]])).collect()),
        _ => None,
    }
}

impl LensTables {
    /// The tables of the raw IFD's entries.
    pub fn from_ifd(entries: &[IfdEntry]) -> LensTables {
        let one = |tag: u16| int16s(entries, tag).and_then(|v| v.first().copied());
        LensTables {
            vignetting: int16s(entries, VIGNETTING_TAG),
            fringes: int16s(entries, FRINGE_TAG),
            distortion: int16s(entries, DISTORTION_TAG),
            vignetting_switch: one(VIGNETTING_SWITCH_TAG),
            fringe_switch: one(FRINGE_SWITCH_TAG),
            distortion_switch: one(DISTORTION_SWITCH_TAG),
        }
    }

    /// Whether the file carries any table.
    pub fn any(&self) -> bool {
        self.vignetting.is_some() || self.fringes.is_some() || self.distortion.is_some()
    }
}

/// One table: values at knots evenly spaced from radius 0 to `last`.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Table {
    values: Vec<f64>,
    last: f64,
}

impl Table {
    /// The table at radius `x`: linear between knots, the first value at
    /// the centre and the last past the last knot.
    pub(crate) fn at(&self, x: f64) -> f64 {
        let n = self.values.len();
        let k = (x.max(0.0) / self.last * (n - 1) as f64).min((n - 1) as f64);
        let i = (k.floor() as usize).min(n - 2);
        let t = k - i as f64;
        self.values[i] + (self.values[i + 1] - self.values[i]) * t
    }

    fn range(&self) -> (f64, f64) {
        self.values.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), &v| (lo.min(v), hi.max(v)))
    }
}

/// A table of `values` (count first) holding `planes` planes of knots:
/// each plane's values scaled by `unit`, or why not.
fn read(values: &[i16], planes: usize, unit: f64, last: f64) -> Result<Vec<Table>, String> {
    let Some((&count, rest)) = values.split_first() else { return Err("it is empty".into()) };
    let count = usize::try_from(count).map_err(|_| format!("its count {count} is negative"))?;
    if count % planes != 0 {
        return Err(format!("its count {count} is not {planes} planes of knots"));
    }
    let n = count / planes;
    if !(MIN_KNOTS..=MAX_KNOTS).contains(&n) {
        return Err(format!("it has {n} knots, not {MIN_KNOTS} to {MAX_KNOTS}"));
    }
    if rest.len() < count {
        return Err(format!("it holds {} values, fewer than its count {count}", rest.len()));
    }
    Ok(rest[..count].chunks_exact(n).map(|plane| Table { values: plane.iter().map(|&v| f64::from(v) * unit).collect(), last }).collect())
}

/// The tables read, each `None` when the file offers none, with one line
/// for the log about each table that was not read.
pub(crate) struct Parsed {
    pub(crate) distortion: Option<Table>,
    pub(crate) fringes: Option<[Table; 2]>,
    pub(crate) vignetting: Option<Table>,
}

/// Read the tables by `model`. A table that is absent, that its switch says
/// is not there, or that is damaged or absurd is left out, with a line in
/// `log`.
pub(crate) fn parse(tables: &LensTables, model: &SonyModel, log: &mut Vec<String>) -> Parsed {
    let last = model.radius_unit;
    let mut take = |name: &str, values: &Option<Vec<i16>>, switch: Option<i16>, none: i32, planes: usize, unit: f64, limit: &dyn Fn(f64) -> bool| -> Option<Vec<Table>> {
        let values = values.as_ref()?;
        if switch.is_some_and(|s| i32::from(s) == none) {
            log.push(format!("[ARW lens] no {name} correction: the camera says it has no {name} table for this lens"));
            return None;
        }
        let tables = match read(values, planes, unit, last) {
            Ok(t) => t,
            Err(why) => {
                log.push(format!("[ARW lens] no {name} correction: the {name} table is not one this decoder reads ({why})"));
                return None;
            }
        };
        if let Some(v) = tables.iter().flat_map(|t| &t.values).find(|&&v| !(v.is_finite() && limit(v))) {
            log.push(format!("[ARW lens] no {name} correction: the {name} table holds {v}, past its limits"));
            return None;
        }
        Some(tables)
    };
    let distortion = take("distortion", &tables.distortion, tables.distortion_switch, NO_TABLE, 1, model.distortion_unit, &|v| v.abs() <= MAX_DISTORTION);
    let fringes = take("fringe", &tables.fringes, tables.fringe_switch, NO_TABLE, 2, model.fringe_unit, &|v| v.abs() <= MAX_FRINGE);
    // With the camera's vignetting correction on (or the switch missing),
    // the raw data already has it: the table would correct it twice.
    let vignetting = match tables.vignetting_switch {
        _ if tables.vignetting.is_none() => None,
        Some(s) if s == VIGNETTING_OFF || i32::from(s) == VIGNETTING_NO_TABLE => {
            take("vignetting", &tables.vignetting, tables.vignetting_switch, VIGNETTING_NO_TABLE, 1, model.vignetting_unit, &|v| (VIGNETTING_RANGE.0..=VIGNETTING_RANGE.1).contains(&v))
        }
        s => {
            let why = s.map_or("the file does not say whether the camera corrected it".to_string(), |s| format!("the camera's vignetting correction was on (switch {s}), so the raw data already has it"));
            log.push(format!("[ARW lens] no vignetting correction: {why}"));
            None
        }
    };
    Parsed {
        distortion: distortion.and_then(|mut t| t.pop()),
        fringes: fringes.and_then(|t| <[Table; 2]>::try_from(t).ok()),
        vignetting: vignetting.and_then(|mut t| t.pop()),
    }
}

/// The lens model of a cropped frame of `width × height` (before
/// orientation) from its tables, on the oriented frame, by the Sony
/// conventions ([`SONY`]), or `None` with a line in `log` saying why.
pub fn describe(tables: &LensTables, width: u32, height: u32, orientation: u16, log: &mut Vec<String>) -> Option<LensDescription> {
    describe_with(tables, &SONY, width, height, orientation, log)
}

/// Rounds of [`table_reach`]'s iteration: each brings `k` closer by the
/// table's slope (a few percent a half-diagonal), so far fewer would do.
const REACH_ROUNDS: usize = 24;

/// Where a destination radius `u` reads the distortion table, as a
/// multiple `k` of `u` (the module docs say why): the fill scale of the
/// table read there where that is more than 1, else 1. The scale depends
/// on where the table is read, so `k` is found by iteration from 1, which
/// climbs to it (a barrel table falls with the radius, so reading farther
/// out raises the fill scale).
pub(crate) fn table_reach(distortion: &Table, width: f64, height: f64) -> f64 {
    let mut k = 1.0;
    for _ in 0..REACH_ROUNDS {
        k = fill_scale(|u| 1.0 + distortion.at(k * u), width, height).max(1.0);
    }
    k
}

/// The radial curves of the tables given (each as read, or left out) on a
/// frame of `w × h`, with the fill scale and the multiple of the radius at
/// which the distortion table is read (both 1 without one).
fn curves_of(distortion: Option<&Table>, fringes: Option<&[Table; 2]>, vignetting: Option<&Table>, w: f64, h: f64) -> (LensCurves, f64, f64) {
    let k = distortion.map_or(1.0, |t| table_reach(t, w, h));
    let scale_g = |u: f64| distortion.map_or(1.0, |t| 1.0 + t.at(k * u));
    let c = if distortion.is_some() { fill_scale(scale_g, w, h) } else { 1.0 };
    let radius = |i: usize| i as f64 * CURVE_STEP;
    let warp = (distortion.is_some() || fringes.is_some()).then(|| {
        let mut planes = [Vec::with_capacity(CURVE_SAMPLES), Vec::with_capacity(CURVE_SAMPLES), Vec::with_capacity(CURVE_SAMPLES)];
        for i in 0..CURVE_SAMPLES {
            let u = radius(i);
            let green = c * scale_g(u);
            let rho = u * green;
            let (r, b) = fringes.map_or((0.0, 0.0), |[r, b]| (r.at(rho), b.at(rho)));
            planes[0].push(green * (1.0 + r));
            planes[1].push(green);
            planes[2].push(green * (1.0 + b));
        }
        planes
    });
    let gain = vignetting.map(|t| (0..CURVE_SAMPLES).map(|i| t.at(radius(i)).exp2()).collect());
    (LensCurves { step: CURVE_STEP, warp, gain }, c, k)
}

/// What is in use when the photo opens, where the camera's switches say it
/// had on less than `corrects` offers (the module docs): each correction
/// offered and not switched off, with the curves of those alone. `None`
/// when that is all of them.
fn opening_of(tables: &LensTables, corrects: LensCorrects, distortion: Option<&Table>, fringes: Option<&[Table; 2]>, w: f64, h: f64, log: &mut Vec<String>) -> Option<LensOpening> {
    let camera = LensCorrects {
        distortion: corrects.distortion && tables.distortion_switch != Some(DISTORTION_OFF),
        fringes: corrects.fringes && tables.fringe_switch != Some(FRINGE_OFF),
        // Offered only where the camera's own correction was off.
        falloff: false,
    };
    if camera == corrects {
        return None;
    }
    let names = |c: LensCorrects| {
        let parts: Vec<&str> = [(c.distortion, "distortion"), (c.fringes, "fringes"), (c.falloff, "vignetting")].iter().filter(|(on, _)| *on).map(|(_, name)| *name).collect();
        if parts.is_empty() { "nothing".to_string() } else { parts.join(" and ") }
    };
    let off = LensCorrects { distortion: corrects.distortion && !camera.distortion, fringes: corrects.fringes && !camera.fringes, falloff: corrects.falloff };
    let nothing = LensOpening { corrects: LensCorrects::default(), curves: None };
    if camera == LensCorrects::default() {
        log.push(format!("[ARW lens] opens with nothing in use: the camera had {} off", names(off)));
        return Some(nothing);
    }
    let (curves, _, _) = curves_of(distortion.filter(|_| camera.distortion), fringes.filter(|_| camera.fringes), None, w, h);
    if let Err(why) = check_curves(&curves) {
        log.push(format!("[ARW lens] opens with nothing in use: the tables the camera had on give curves the lens pass refuses ({why})"));
        return Some(nothing);
    }
    log.push(format!("[ARW lens] opens with {} in use: the camera had {} off", names(camera), names(off)));
    Some(LensOpening { corrects: camera, curves: Some(curves) })
}

/// [`describe`] by `model`'s conventions.
pub fn describe_with(tables: &LensTables, model: &SonyModel, width: u32, height: u32, orientation: u16, log: &mut Vec<String>) -> Option<LensDescription> {
    if !tables.any() {
        log.push("[ARW lens] no lens corrections: the file carries no lens tables".into());
        return None;
    }
    let p = parse(tables, model, log);
    let distortion = p.distortion.filter(|t| t.values.iter().any(|&v| v != t.values[0]));
    let fringes = p.fringes.filter(|[r, b]| r.values.iter().chain(&b.values).any(|&v| v != 0.0));
    let vignetting = p.vignetting.filter(|t| t.values.iter().any(|&v| v != 0.0));
    let vignetting = match vignetting {
        Some(_) if !model.applies_vignetting => {
            log.push("[ARW lens] no vignetting correction: the vignetting table's unit is not measured, so it is not applied".into());
            None
        }
        v => v,
    };
    let corrects = LensCorrects { distortion: distortion.is_some(), fringes: fringes.is_some(), falloff: vignetting.is_some() };
    if corrects == LensCorrects::default() {
        log.push("[ARW lens] no lens corrections: the tables read correct nothing".into());
        return None;
    }
    let (w, h) = (f64::from(width), f64::from(height));
    let (curves, c, k) = curves_of(distortion.as_ref(), fringes.as_ref(), vignetting.as_ref(), w, h);
    if let Err(why) = check_curves(&curves) {
        log.push(format!("[ARW lens] no lens corrections: the tables give curves the lens pass refuses ({why})"));
        return None;
    }
    let range = |t: Option<&Table>| t.map_or((0.0, 0.0), Table::range);
    let (d, v) = (range(distortion.as_ref()), range(vignetting.as_ref()));
    let (r, b) = fringes.as_ref().map_or(((0.0, 0.0), (0.0, 0.0)), |[r, b]| (r.range(), b.range()));
    log.push(format!(
        "[ARW lens] distortion {:.3}..{:.3} %, fill scale {c:.5}, read at {k:.5} of the radius; fringes red {:.6}..{:.6}, blue {:.6}..{:.6}; vignetting {:.2}..{:.2} stops",
        d.0 * 100.0,
        d.1 * 100.0,
        r.0,
        r.1,
        b.0,
        b.1,
        v.0,
        v.1
    ));
    let opening = opening_of(tables, corrects, distortion.as_ref(), fringes.as_ref(), w, h, log);
    let (ow, oh) = if (5..=8).contains(&orientation) { (h, w) } else { (w, h) };
    Some(LensDescription {
        centre: [ow / 2.0, oh / 2.0],
        radius: ow.hypot(oh) / 2.0,
        axes: [1.0, 0.0, 0.0, 1.0],
        warp: None,
        falloff: None,
        gain_map: None,
        curves: Some(curves),
        corrects,
        opening,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::container::tiff::TiffReader;
    use crate::lens::{lens_reference, resolve, LensSettings};

    /// A little-endian TIFF whose IFD0 holds `entries` (tag, type, values
    /// as 16-bit words), each value list placed after the IFD when it is
    /// longer than four bytes. A test of the parser on bytes laid out as a
    /// TIFF lays them out, not a sample of any camera's.
    fn tiff(entries: &[(u16, u16, Vec<i16>)]) -> Vec<u8> {
        let mut out = b"II*\0".to_vec();
        out.extend(8u32.to_le_bytes());
        let ifd_len = 2 + 12 * entries.len() + 4;
        let mut extra: Vec<u8> = Vec::new();
        out.extend((entries.len() as u16).to_le_bytes());
        for (tag, typ, values) in entries {
            out.extend(tag.to_le_bytes());
            out.extend(typ.to_le_bytes());
            out.extend((values.len() as u32).to_le_bytes());
            let bytes: Vec<u8> = values.iter().flat_map(|v| v.to_le_bytes()).collect();
            if bytes.len() <= 4 {
                let mut inline = bytes.clone();
                inline.resize(4, 0);
                out.extend(inline);
            } else {
                out.extend(((8 + ifd_len + extra.len()) as u32).to_le_bytes());
                extra.extend(bytes);
            }
        }
        out.extend(0u32.to_le_bytes());
        out.extend(extra);
        out
    }

    /// A table as the file writes it: the count, `values`, then zeros to
    /// `len` values in all.
    fn table(values: &[i16], len: usize) -> Vec<i16> {
        let mut v = vec![values.len() as i16];
        v.extend(values);
        v.resize(len.max(v.len()), 0);
        v
    }

    /// `n` knots of `f` at the knots' radii (`k / (n − 1)` of the last).
    fn knots(n: usize, f: impl Fn(f64) -> f64) -> Vec<i16> {
        (0..n).map(|k| f(k as f64 / (n - 1) as f64).round() as i16).collect()
    }

    /// Barrel distortion `−1000·x²` (6 % at the last knot), fringes red
    /// `+400·x` and blue `−300·x`, vignetting `+8192·x²` (a stop at the
    /// last knot), each over `n` knots; the switches as given.
    fn entries(n: usize, vignetting_switch: i16, distortion: Vec<i16>) -> Vec<(u16, u16, Vec<i16>)> {
        let mut fringes = knots(n, |x| 400.0 * x);
        fringes.extend(knots(n, |x| -300.0 * x));
        vec![
            (VIGNETTING_SWITCH_TAG, 8, vec![vignetting_switch]),
            (VIGNETTING_TAG, 8, table(&knots(n, |x| 8192.0 * x * x), 17)),
            (FRINGE_SWITCH_TAG, 8, vec![1]),
            (FRINGE_TAG, 8, table(&fringes, 33)),
            (DISTORTION_SWITCH_TAG, 8, vec![1]),
            (DISTORTION_TAG, 8, distortion),
        ]
    }

    fn barrel(n: usize) -> Vec<i16> {
        table(&knots(n, |x| -1000.0 * x * x), 17)
    }

    /// [`SONY`] with the vignetting table offered, as a measurement of its
    /// unit reads it.
    const WITH_VIGNETTING: SonyModel = SonyModel { applies_vignetting: true, ..SONY };

    fn tables_of(entries: &[(u16, u16, Vec<i16>)]) -> LensTables {
        let bytes = tiff(entries);
        LensTables::from_ifd(&TiffReader::new(&bytes).unwrap().read_ifd(0).unwrap())
    }

    #[test]
    fn the_tags_read_from_a_tiff_ifd() {
        let t = tables_of(&entries(16, 257, barrel(16)));
        assert_eq!((t.vignetting_switch, t.fringe_switch, t.distortion_switch), (Some(257), Some(1), Some(1)));
        let d = t.distortion.as_ref().unwrap();
        assert_eq!((d.len(), d[0], d[16]), (17, 16, -1000));
        assert_eq!(t.fringes.as_ref().unwrap().len(), 33);
        assert_eq!(t.fringes.as_ref().unwrap()[0], 32);
        // An unsigned short is the same bits.
        let mut unsigned = entries(16, 257, barrel(16));
        unsigned[5].1 = 3;
        assert_eq!(tables_of(&unsigned).distortion, t.distortion);
        // Another type is not a table.
        let mut long = entries(16, 257, barrel(16));
        long[5].1 = 9;
        long[5].2.push(0);
        assert_eq!(tables_of(&long).distortion, None);
        assert!(!tables_of(&[]).any());
    }

    /// The fill scale of `f`'s table read at that scale's multiple of the
    /// radius, by the same iteration as the decoder's.
    fn reach(f: &dyn Fn(f64) -> f64, w: f64, h: f64) -> f64 {
        let mut k = 1.0f64;
        for _ in 0..REACH_ROUNDS {
            k = fill_scale(|u| 1.0 + at(k * u, f) / 16384.0, w, h).max(1.0);
        }
        k
    }

    /// `f`'s knots over `n = 16` read at radius `u` as the decoder reads a
    /// table: knots `k / 15` of the half-diagonal, linear between them.
    fn at(u: f64, f: &dyn Fn(f64) -> f64) -> f64 {
        let k = (u * 15.0).min(15.0);
        let i = (k.floor() as usize).min(14);
        let (a, b) = (f(i as f64 / 15.0).round(), f((i + 1) as f64 / 15.0).round());
        a + (b - a) * (k - i as f64)
    }

    #[test]
    fn the_tables_become_curves_by_sonys_conventions() {
        let mut log = Vec::new();
        let d = describe(&tables_of(&entries(16, 257, barrel(16))), 6000, 4000, 1, &mut log).unwrap();
        // The camera's vignetting correction was on: the raw data has it.
        assert_eq!(d.corrects, LensCorrects { distortion: true, fringes: true, falloff: false });
        assert_eq!(d.opening, None, "both switches on: the photo opens with all of it in use");
        assert!(log.iter().any(|l| l.contains("no vignetting correction") && l.contains("switch 257")), "{log:?}");
        assert!(log.last().unwrap().starts_with("[ARW lens] distortion -6.104..0.000 %"), "{log:?}");
        assert_eq!((d.centre, d.radius, d.axes), ([3000.0, 2000.0], 3000.0f64.hypot(2000.0), [1.0, 0.0, 0.0, 1.0]));
        let c = d.curves.as_ref().unwrap();
        assert!(c.gain.is_none());
        assert_eq!(LensCorrects::of_curves(c), d.corrects);
        let w = c.warp.as_ref().unwrap();
        let dist = |x: f64| -1000.0 * x * x;
        // A barrel table that is 0 at the centre is read at the fill
        // scale's multiple of the radius: the scale `c` that is the fill
        // scale of the table read at `c·u`.
        let scale = reach(&dist, 6000.0, 4000.0);
        assert!((fill_scale(|u| 1.0 + at(scale * u, &dist) / 16384.0, 6000.0, 4000.0) - scale).abs() < 1e-12);
        assert!(scale > fill_scale(|u| 1.0 + at(u, &dist) / 16384.0, 6000.0, 4000.0), "read farther out, the fill scale is larger");
        assert!(log.last().unwrap().contains(&format!("fill scale {scale:.5}, read at {scale:.5} of the radius")), "{log:?}");
        for i in [0, 12, 30, 45, 57, 63] {
            let u = i as f64 * CURVE_STEP;
            let green = scale * (1.0 + at(scale * u, &dist) / 16384.0);
            assert!((w[1][i] - green).abs() < 1e-12, "sample {i}: {} against {green}", w[1][i]);
            let rho = u * green;
            let red = green * (1.0 + at(rho, &|x| 400.0 * x) / 2_097_152.0);
            let blue = green * (1.0 + at(rho, &|x| -300.0 * x) / 2_097_152.0);
            assert!((w[0][i] - red).abs() < 1e-12 && (w[2][i] - blue).abs() < 1e-12, "sample {i}");
        }
        // Barrel: the frame's edge reads from nearer the centre than the
        // middle does, and the fill scale keeps the corner inside the frame.
        assert!(w[1][60] < w[1][0] && scale > 1.0);
        assert!(w[1][60] <= 1.0 + 1e-12, "the corner reads outside the frame: {}", w[1][60]);
        // Orientation turns the frame, not the radial model.
        let turned = describe(&tables_of(&entries(16, 257, barrel(16))), 6000, 4000, 8, &mut Vec::new()).unwrap();
        assert_eq!((turned.centre, turned.curves), ([2000.0, 3000.0], d.curves.clone()));
    }

    /// [`entries`] with the fringe and distortion switches as given, each
    /// left out of the file when `None`.
    fn switched(fringe: Option<i16>, distortion: Option<i16>) -> LensTables {
        let mut e = entries(16, 257, barrel(16));
        e[2].2 = vec![fringe.unwrap_or(0)];
        e[4].2 = vec![distortion.unwrap_or(0)];
        e.retain(|(tag, _, _)| !(*tag == FRINGE_SWITCH_TAG && fringe.is_none() || *tag == DISTORTION_SWITCH_TAG && distortion.is_none()));
        tables_of(&e)
    }

    #[test]
    fn a_photo_opens_with_what_the_cameras_switches_had_on() {
        let both = LensCorrects { distortion: true, fringes: true, falloff: false };
        let described = |fringe, distortion, log: &mut Vec<String>| describe(&switched(fringe, distortion), 6000, 4000, 1, log).unwrap();
        let full = described(Some(1), Some(1), &mut Vec::new());
        let full_warp = full.curves.as_ref().unwrap().warp.as_ref().unwrap();

        // Distortion off in the camera: offered, and the photo opens with
        // the fringes alone, on a frame that is not moved.
        let mut log = Vec::new();
        let d = described(Some(1), Some(0), &mut log);
        assert_eq!((d.corrects, &d.curves), (both, &full.curves), "what the file offers does not depend on the switches");
        let o = d.opening.as_ref().unwrap();
        assert_eq!(o.corrects, LensCorrects { distortion: false, fringes: true, falloff: false });
        let c = o.curves.as_ref().unwrap();
        assert_eq!(LensCorrects::of_curves(c), o.corrects);
        assert!(c.gain.is_none() && check_curves(c).is_ok());
        let w = c.warp.as_ref().unwrap();
        for i in [0, 12, 30, 45, 57, 63] {
            let u = i as f64 * CURVE_STEP;
            assert_eq!(w[1][i], 1.0, "sample {i}: green moves without the distortion table");
            let red = 1.0 + at(u, &|x| 400.0 * x) / 2_097_152.0;
            let blue = 1.0 + at(u, &|x| -300.0 * x) / 2_097_152.0;
            assert!((w[0][i] - red).abs() < 1e-12 && (w[2][i] - blue).abs() < 1e-12, "sample {i}");
        }
        assert_eq!(log.last().unwrap(), "[ARW lens] opens with fringes in use: the camera had distortion off");

        // Fringes off in the camera: the distortion alone, every plane the
        // full curves' green.
        let mut log = Vec::new();
        let o = described(Some(0), Some(17), &mut log).opening.unwrap();
        assert_eq!(o.corrects, LensCorrects { distortion: true, fringes: false, falloff: false });
        let w = o.curves.as_ref().unwrap().warp.as_ref().unwrap();
        assert!(w.iter().all(|plane| plane == &full_warp[1]));
        assert_eq!(log.last().unwrap(), "[ARW lens] opens with distortion in use: the camera had fringes off");

        // Both off: nothing in use, everything still offered.
        let mut log = Vec::new();
        let d = described(Some(0), Some(0), &mut log);
        assert_eq!((d.corrects, d.opening), (both, Some(LensOpening { corrects: LensCorrects::default(), curves: None })));
        assert_eq!(log.last().unwrap(), "[ARW lens] opens with nothing in use: the camera had distortion and fringes off");

        // Any other value, and no switch at all: in use.
        for (fringe, distortion) in [(Some(1), Some(17)), (None, None), (Some(1), None), (Some(3), Some(2))] {
            assert_eq!(described(fringe, distortion, &mut Vec::new()).opening, None, "{fringe:?} {distortion:?}");
        }

        // A table the file does not offer is not counted as switched off.
        let mut e = entries(16, 257, barrel(16));
        e[4].2 = vec![0];
        e[5].2 = table(&[40; 16], 17);
        let d = describe(&tables_of(&e), 6000, 4000, 1, &mut Vec::new()).unwrap();
        assert_eq!((d.corrects, d.opening), (LensCorrects { distortion: false, fringes: true, falloff: false }, None));

        // The vignetting table, offered, opens not in use: it applies only
        // where the camera had the correction off.
        let lit = describe_with(&tables_of(&entries(16, 256, barrel(16))), &WITH_VIGNETTING, 6000, 4000, 1, &mut Vec::new()).unwrap();
        assert!(lit.corrects.falloff);
        let o = lit.opening.unwrap();
        assert_eq!(o.corrects, both);
        assert_eq!(o.curves, Some(LensCurves { gain: None, ..lit.curves.unwrap() }));
    }

    #[test]
    fn the_vignetting_table_is_not_offered_while_its_unit_is_unmeasured() {
        // The camera left the vignetting in (256): the table would apply,
        // but Sony's conventions hold it back and the log says why.
        let mut log = Vec::new();
        let d = describe(&tables_of(&entries(16, 256, barrel(16))), 6000, 4000, 1, &mut log).unwrap();
        assert_eq!(d.corrects, LensCorrects { distortion: true, fringes: true, falloff: false });
        assert!(d.curves.as_ref().unwrap().gain.is_none());
        assert!(log.iter().any(|l| l.contains("no vignetting correction") && l.contains("not measured")), "{log:?}");
        // The rest of the description is the one with the table offered.
        let with = describe_with(&tables_of(&entries(16, 256, barrel(16))), &WITH_VIGNETTING, 6000, 4000, 1, &mut Vec::new()).unwrap();
        assert_eq!(with.curves.as_ref().unwrap().warp, d.curves.as_ref().unwrap().warp);
        // A file whose only table is vignetting offers nothing.
        let only = vec![(VIGNETTING_SWITCH_TAG, 8, vec![256]), (VIGNETTING_TAG, 8, table(&knots(16, |x| 8192.0 * x * x), 17))];
        let mut log = Vec::new();
        assert!(describe(&tables_of(&only), 6000, 4000, 1, &mut log).is_none());
        assert!(log.last().unwrap().contains("correct nothing"), "{log:?}");
    }

    #[test]
    fn vignetting_is_applied_only_where_the_camera_left_it_in() {
        let mut log = Vec::new();
        let describe = |t: &LensTables, w, h, o, log: &mut Vec<String>| describe_with(t, &WITH_VIGNETTING, w, h, o, log);
        let d = describe(&tables_of(&entries(16, 256, barrel(16))), 6000, 4000, 1, &mut log).unwrap();
        assert_eq!(d.corrects, LensCorrects { distortion: true, fringes: true, falloff: true });
        let g = d.curves.as_ref().unwrap().gain.as_ref().unwrap();
        // A stop at the last knot (radius 1 = sample 60) and past it.
        assert!((g[60] - 2.0).abs() < 1e-12 && g[63] == g[60] && g[0] == 1.0, "{:?}", &g[55..]);
        // No switch: not known, so not applied; 511: no table.
        let mut none = entries(16, 256, barrel(16));
        none.remove(0);
        assert!(!describe(&tables_of(&none), 6000, 4000, 1, &mut log).unwrap().corrects.falloff);
        assert!(log.iter().any(|l| l.contains("does not say whether")), "{log:?}");
        assert!(!describe(&tables_of(&entries(16, 511, barrel(16))), 6000, 4000, 1, &mut log).unwrap().corrects.falloff);
        assert!(log.iter().any(|l| l.contains("has no vignetting table")), "{log:?}");
    }

    #[test]
    fn a_table_of_fewer_knots_reads_its_count() {
        // Eleven knots, padded with zeros to 17 values (33 for fringes).
        let mut log = Vec::new();
        let d = describe_with(&tables_of(&entries(11, 256, barrel(11))), &WITH_VIGNETTING, 5456, 3632, 1, &mut log).unwrap();
        assert_eq!(d.corrects, LensCorrects { distortion: true, fringes: true, falloff: true }, "{log:?}");
        let g = d.curves.as_ref().unwrap().gain.as_ref().unwrap();
        assert!((g[60] - 2.0).abs() < 1e-12, "the padding was read as knots: {}", g[60]);
    }

    #[test]
    fn anything_else_offers_nothing_for_that_table_and_says_why() {
        let refused = |e: Vec<(u16, u16, Vec<i16>)>, says: &str| -> Option<LensDescription> {
            let mut log = Vec::new();
            let d = describe(&tables_of(&e), 6000, 4000, 1, &mut log);
            assert!(d.as_ref().is_none_or(|d| !d.corrects.distortion), "{says}: distortion still offered");
            assert!(log.iter().any(|l| l.starts_with("[ARW lens] no ") && l.contains(says)), "{says}: {log:?}");
            d
        };
        let with = |distortion: Vec<i16>| entries(16, 257, distortion);
        refused(with(vec![]), "it is empty");
        refused(with(table(&[-5; 1], 17)), "1 knots");
        let mut v = barrel(16);
        v[0] = 17;
        refused(with(v.clone()), "17 knots");
        v[0] = -3;
        refused(with(v), "negative");
        refused(with(barrel(16)[..10].to_vec()), "fewer than its count");
        refused(with(table(&knots(16, |x| -6000.0 * x), 17)), "past its limits");
        let mut off = with(barrel(16));
        off[4].2 = vec![255];
        refused(off, "has no distortion table");
        // The other tables stand on their own: the fringes are still read.
        let d = refused(with(barrel(16)[..10].to_vec()), "fewer than its count").unwrap();
        assert!(d.corrects.fringes && !d.corrects.falloff);
        // An odd fringe count is not two planes.
        let mut odd = with(barrel(16));
        odd[3].2[0] = 31;
        let mut log = Vec::new();
        assert!(!describe(&tables_of(&odd), 6000, 4000, 1, &mut log).unwrap().corrects.fringes);
        assert!(log.iter().any(|l| l.contains("not 2 planes")), "{log:?}");
        // Tables that do nothing offer nothing; no tables, nothing.
        let mut log = Vec::new();
        let flat = vec![(VIGNETTING_SWITCH_TAG, 8, vec![257]), (FRINGE_TAG, 8, table(&[0; 32], 33)), (DISTORTION_TAG, 8, table(&[40; 16], 17))];
        assert!(describe(&tables_of(&flat), 6000, 4000, 1, &mut log).is_none());
        assert!(log.last().unwrap().contains("correct nothing"), "{log:?}");
        let mut log = Vec::new();
        assert!(describe(&LensTables::default(), 6000, 4000, 1, &mut log).is_none());
        assert_eq!(log, ["[ARW lens] no lens corrections: the file carries no lens tables"]);
    }

    /// The lens pass's settings for `d` on its own frame, `w × h`.
    fn settings(d: &LensDescription, w: u32, h: u32) -> LensSettings {
        let (c, r) = (d.centre, d.radius);
        LensSettings {
            to_source: [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0],
            to_lens: [1.0 / r, 0.0, -c[0] / r, 0.0, 1.0 / r, -c[1] / r],
            from_lens: [r, 0.0, c[0], 0.0, r, c[1]],
            source_size: [f64::from(w), f64::from(h)],
            warp: None,
            falloff: None,
            gain_map: None,
            curves: d.curves.clone(),
            distortion: 0.0,
            vignetting: 0.0,
            fringes: 0.0,
            encoded: false,
        }
    }

    /// The source position each plane of the destination rectangle reads,
    /// through the CPU reference: a picture whose value is its own x (or y)
    /// coordinate, which the Catmull-Rom kernel reproduces exactly.
    fn read_positions(d: &LensDescription, w: u32, h: u32, axis: usize, dst: [i32; 4]) -> Vec<f32> {
        let src: Vec<f32> = (0..h).flat_map(|y| (0..w).flat_map(move |x| [[x, y][axis] as f32 + 0.5; 3].into_iter().chain([1.0]))).collect();
        lens_reference(&src, w, h, [0, 0], &resolve(&settings(d, w, h)).unwrap(), &[], dst)
    }

    #[test]
    fn a_known_table_moves_pixels_as_it_says() {
        // A 600 × 400 frame with the barrel table, fringes and vignetting:
        // the CPU reference of the lens pass.
        let (w, h) = (600u32, 400u32);
        // Positions with the camera's vignetting left out (its gain would
        // scale the coordinates), the gain with it in.
        let d = describe(&tables_of(&entries(16, 257, barrel(16))), w, h, 1, &mut Vec::new()).unwrap();
        let lit = describe_with(&tables_of(&entries(16, 256, barrel(16))), &WITH_VIGNETTING, w, h, 1, &mut Vec::new()).unwrap();
        assert_eq!(lit.curves.as_ref().unwrap().warp, d.curves.as_ref().unwrap().warp);
        let c = lit.curves.as_ref().unwrap();
        // Destination pixel (450, 300), half-way out to the corner.
        let (px, py) = (450i32, 300i32);
        let xs = read_positions(&d, w, h, 0, [px, py, 1, 1]);
        let ys = read_positions(&d, w, h, 1, [px, py, 1, 1]);
        let (dx, dy) = (f64::from(px) + 0.5 - 300.0, f64::from(py) + 0.5 - 200.0);
        let u = dx.hypot(dy) / d.radius;
        let curve = |v: &[f64], r: f64| {
            let k = r / c.step;
            let i = k.floor() as usize;
            v[i] + (v[i + 1] - v[i]) * (k - i as f64)
        };
        let warp = c.warp.as_ref().unwrap();
        // The table itself, read by hand: green's scale at u.
        let dist = |x: f64| -1000.0 * x * x;
        let scale = reach(&dist, 600.0, 400.0);
        assert!((curve(&warp[1], u) - scale * (1.0 + at(scale * u, &dist) / 16384.0)).abs() < 1e-4);
        for (plane, k) in [("red", 0usize), ("green", 1), ("blue", 2)] {
            let s = curve(&warp[k], u);
            let (ex, ey) = (300.0 + dx * s, 200.0 + dy * s);
            let (gx, gy) = (f64::from(xs[k]), f64::from(ys[k]));
            assert!((gx - ex).abs() < 2e-3 && (gy - ey).abs() < 2e-3, "{plane} reads ({gx}, {gy}), the table says ({ex}, {ey})");
        }
        // Barrel corrected with the frame kept filled: the pixel reads at a
        // smaller scale about the centre than the centre itself does, red
        // farther out than green and blue nearer in.
        let read_scale = (f64::from(xs[1]) - 300.0) / dx;
        assert!(read_scale < warp[1][0] && read_scale > 1.0, "{read_scale} against the centre's {}", warp[1][0]);
        assert!(xs[0] > xs[1] && xs[2] < xs[1]);
        // The gain: a picture of ones comes out at 2^(V(ρ)/8192) for green,
        // ρ where green reads.
        let ones = vec![1.0f32; (w * h * 4) as usize];
        let out = lens_reference(&ones, w, h, [0, 0], &resolve(&settings(&lit, w, h)).unwrap(), &[], [px, py, 1, 1]);
        let rho = u * curve(&warp[1], u);
        let want = curve(c.gain.as_ref().unwrap(), rho);
        assert!((f64::from(out[1]) - want).abs() < 1e-5 && want > 1.1, "green gain {} against {want}", out[1]);
        // By the middle of the frame only the fill scale moves a pixel.
        let mid = read_positions(&d, w, h, 0, [300, 200, 1, 1]);
        assert!((f64::from(mid[1]) - (300.0 + 0.5 * warp[1][0])).abs() < 1e-3, "{}", mid[1]);
    }
}
