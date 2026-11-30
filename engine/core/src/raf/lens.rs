//! A RAF's lens tables, as radial curves for the lens pass
//! (`crate::lens::LensCurves`).
//!
//! The CFA TIFF's 0xF000 sub-IFD may hold three arrays of signed rationals:
//! the distortion table (0xF00B), the fringe table (0xF00F) and the
//! fall-off table (0xF010). Their layout and what they mean were derived
//! internally from publicly available sources; every constant below is
//! measured, not documented.
//!
//! **Layout.** Each array is a leading value (not used: its meaning is not
//! established), the knots (radii), then the values; the fringe array's
//! values are the red plane's, then the blue plane's. Three layouts are
//! accepted, and only when the knots written in the file are the expected
//! ones (within [`KNOT_TOLERANCE`]) and all three arrays have the same one:
//!
//! | | distortion and fall-off | fringes | knots |
//! |---|---|---|---|
//! | A | 1 + 9 + 9 values | 1 + 9 + 9 + 9 + 1 (the last not used) | √(k/8), k = 1..9 |
//! | B | 1 + 8 + 8 | 1 + 8 + 8 + 8 | √(k/8), k = 1..8 |
//! | C | 1 + 11 + 11 | 1 + 10 + 10 + 10 | k/10: k = 0..10, the fringes' k = 1..10 |
//!
//! Anything else (another count, other knots, a value that is not a number
//! or out of the limits below) offers no lens data and says why in one line
//! of the decode's log.
//!
//! **Reading a table.** Radius is in units of the frame's half-diagonal,
//! about the frame's centre. A table at radius `x` is linear in `x²`
//! between knots and is read at `min(x, 1)`: nothing past the frame's
//! corner was measured, and one body writes an unusable value there, so the
//! knots past radius 1 (layout A's last) are dropped. Below a first knot
//! greater than 0, distortion runs linearly in `x²` from 0 at the centre,
//! fall-off from 100, and the fringes hold the first knot's value.
//!
//! **What the tables say**, `u` a destination radius:
//! - Distortion `D` (percent), read at `RADIUS_UNIT · u`: the green plane's
//!   source is `c · (1 + D/100) · Δ`, `c` the scale that keeps the frame
//!   filled ([`fill_scale`]).
//! - Fringes `R`, `B`: the red and blue planes' scale against green's at
//!   the green plane's sensor radius `ρ = u · scale_G(u)`,
//!   `scale_R = scale_G · (1 + R(ρ))`, the same for blue.
//! - Fall-off `V` (percent of the centre's light) at the sensor radius: the
//!   gain is `100 / V`.
//!
//! **Withheld fringes.** On an X-Trans frame of 6000 × 4000 the fringe
//! table is left out: this decoder does not yet tell red from blue reliably
//! on that sensor, so the table cannot be put on the right planes there.
//! Distortion and fall-off still apply.

use crate::dng::tiff::IfdEntry;
use crate::lens::{check_curves, LensCorrects, LensCurves, LensDescription, CURVE_SAMPLES};

/// The distortion table's tag in the CFA TIFF's 0xF000 sub-IFD.
pub const DISTORTION_TAG: u16 = 0xF00B;
/// The fringe table's tag.
pub const FRINGE_TAG: u16 = 0xF00F;
/// The fall-off table's tag.
pub const FALLOFF_TAG: u16 = 0xF010;

/// How much larger the distortion table's radius unit is than the frame's
/// half-diagonal: the table is read at `RADIUS_UNIT · u`. One measured
/// constant for every body.
pub const RADIUS_UNIT: f64 = 0.98;
/// How far a knot written in the file may be from the expected one.
pub const KNOT_TOLERANCE: f64 = 2e-3;
/// The radius between the curves' samples: 64 samples reach r = 1.05.
pub const CURVE_STEP: f64 = 1.0 / 60.0;
/// Points sampled along each edge of the frame for the fill scale.
const EDGE_POINTS: u32 = 256;

/// The largest distortion a table may hold, percent either way.
const MAX_DISTORTION: f64 = 30.0;
/// The range of fall-off a table may hold, percent of the centre's light.
const FALLOFF_RANGE: (f64, f64) = (10.0, 101.0);
/// The largest relative scale between planes a fringe table may hold.
const MAX_FRINGE: f64 = 0.01;

/// The three arrays as the file holds them, each `None` when absent.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct LensTables {
    pub distortion: Option<Vec<f64>>,
    pub fringes: Option<Vec<f64>>,
    pub falloff: Option<Vec<f64>>,
}

impl LensTables {
    /// The tables of the 0xF000 sub-IFD's entries.
    pub fn from_ifd(entries: &[IfdEntry]) -> LensTables {
        let get = |tag: u16| entries.iter().find(|e| e.tag == tag).map(IfdEntry::as_rational_vec);
        LensTables { distortion: get(DISTORTION_TAG), fringes: get(FRINGE_TAG), falloff: get(FALLOFF_TAG) }
    }
}

/// One accepted layout.
struct Layout {
    name: char,
    /// Knots of the distortion and fall-off arrays.
    knots: Vec<f64>,
    /// Knots of the fringe array.
    fringe_knots: Vec<f64>,
    /// Values after the fringe array's red and blue ones (not used).
    fringe_trailing: usize,
}

impl Layout {
    fn count(&self) -> usize {
        1 + 2 * self.knots.len()
    }

    fn fringe_count(&self) -> usize {
        1 + 3 * self.fringe_knots.len() + self.fringe_trailing
    }
}

fn layouts() -> [Layout; 3] {
    let root_eighths = |n: u32| -> Vec<f64> { (1..=n).map(|k| (f64::from(k) / 8.0).sqrt()).collect() };
    let tenths = |from: u32| -> Vec<f64> { (from..=10).map(|k| f64::from(k) / 10.0).collect() };
    [
        Layout { name: 'A', knots: root_eighths(9), fringe_knots: root_eighths(9), fringe_trailing: 1 },
        Layout { name: 'B', knots: root_eighths(8), fringe_knots: root_eighths(8), fringe_trailing: 0 },
        Layout { name: 'C', knots: tenths(0), fringe_knots: tenths(1), fringe_trailing: 0 },
    ]
}

/// One table: knots (the expected ones, out to radius 1), their values,
/// and what it runs from at the centre below a first knot above 0 (`None`:
/// it holds the first value).
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Table {
    knots: Vec<f64>,
    values: Vec<f64>,
    centre: Option<f64>,
}

impl Table {
    /// The table at radius `x`, read at `min(x, 1)`: linear in `x²`
    /// between knots, the last value past the last knot.
    pub(crate) fn at(&self, x: f64) -> f64 {
        let x = x.clamp(0.0, 1.0);
        let (k, v) = (&self.knots, &self.values);
        if x <= k[0] {
            return match self.centre {
                Some(c) if k[0] > 0.0 => c + (v[0] - c) * (x * x) / (k[0] * k[0]),
                _ => v[0],
            };
        }
        let j = k.iter().rposition(|&knot| knot <= x).unwrap_or(0);
        if j + 1 >= k.len() {
            return v[j];
        }
        let t = (x * x - k[j] * k[j]) / (k[j + 1] * k[j + 1] - k[j] * k[j]);
        v[j] + (v[j + 1] - v[j]) * t
    }

    fn any(&self, f: impl Fn(f64) -> bool) -> bool {
        self.values.iter().any(|&v| f(v))
    }
}

/// The tables of one accepted layout.
pub(crate) struct Parsed {
    layout: char,
    pub(crate) distortion: Table,
    pub(crate) red: Table,
    pub(crate) blue: Table,
    pub(crate) falloff: Table,
}

/// The knots out to radius 1, and the values they keep.
fn inside(knots: &[f64], values: &[f64]) -> (Vec<f64>, Vec<f64>) {
    knots.iter().zip(values).filter(|(&k, _)| k <= 1.0 + 1e-12).map(|(&k, &v)| (k, v)).unzip()
}

/// Check the three arrays against the layouts and read them. An error is
/// what the log says.
pub(crate) fn parse(tables: &LensTables) -> Result<Parsed, String> {
    let (Some(d), Some(f), Some(v)) = (&tables.distortion, &tables.fringes, &tables.falloff) else {
        return Err(if *tables == LensTables::default() {
            "the file carries no lens tables".into()
        } else {
            "the file carries some lens tables but not all three".into()
        });
    };
    let layouts = layouts();
    let Some(layout) = layouts.iter().find(|l| l.count() == d.len()) else {
        return Err(format!("a distortion table of {} values is not a layout this decoder knows", d.len()));
    };
    if v.len() != layout.count() || f.len() != layout.fringe_count() {
        return Err(format!(
            "the tables do not share a layout: distortion {} values (layout {}), fall-off {}, fringes {} (want {} and {})",
            d.len(),
            layout.name,
            v.len(),
            f.len(),
            layout.count(),
            layout.fringe_count()
        ));
    }
    if !d.iter().chain(f).chain(v).all(|x| x.is_finite()) {
        return Err("a lens table holds a value that is not a number".into());
    }
    let n = layout.knots.len();
    let m = layout.fringe_knots.len();
    let knots_match = |written: &[f64], want: &[f64]| written.iter().zip(want).all(|(a, b)| (a - b).abs() <= KNOT_TOLERANCE);
    for (name, written, want) in [("distortion", &d[1..=n], &layout.knots), ("fall-off", &v[1..=n], &layout.knots), ("fringe", &f[1..=m], &layout.fringe_knots)] {
        if !knots_match(written, want) {
            return Err(format!("the {name} table's knots are not layout {}'s", layout.name));
        }
    }
    let (dk, dv) = inside(&layout.knots, &d[1 + n..1 + 2 * n]);
    let (vk, vv) = inside(&layout.knots, &v[1 + n..1 + 2 * n]);
    let (rk, rv) = inside(&layout.fringe_knots, &f[1 + m..1 + 2 * m]);
    let (_, bv) = inside(&layout.fringe_knots, &f[1 + 2 * m..1 + 3 * m]);
    if let Some(x) = dv.iter().find(|x| x.abs() > MAX_DISTORTION) {
        return Err(format!("the distortion table holds {x} %, past ±{MAX_DISTORTION} %"));
    }
    if let Some(x) = vv.iter().find(|x| !(FALLOFF_RANGE.0..=FALLOFF_RANGE.1).contains(*x)) {
        return Err(format!("the fall-off table holds {x} %, outside {}..{} %", FALLOFF_RANGE.0, FALLOFF_RANGE.1));
    }
    if let Some(x) = rv.iter().chain(&bv).find(|x| x.abs() > MAX_FRINGE) {
        return Err(format!("the fringe table holds {x}, past ±{MAX_FRINGE}"));
    }
    Ok(Parsed {
        layout: layout.name,
        distortion: Table { knots: dk, values: dv, centre: Some(0.0) },
        red: Table { knots: rk.clone(), values: rv, centre: None },
        blue: Table { knots: rk, values: bv, centre: None },
        falloff: Table { knots: vk, values: vv, centre: Some(100.0) },
    })
}

/// The scale `c` that keeps a `width × height` frame filled under the
/// distortion table, as the camera's own picture is:
/// `1 / max(1 + D(RADIUS_UNIT·|p|)/100)` over points `p` along the frame's
/// four edges (`EDGE_POINTS` a side, corners and middles included), `|p|`
/// in half-diagonals.
pub(crate) fn fill_scale(distortion: &Table, width: f64, height: f64) -> f64 {
    let (hw, hh) = (width / 2.0, height / 2.0);
    let half_diagonal = hw.hypot(hh);
    let mut most = f64::NEG_INFINITY;
    for i in 0..=EDGE_POINTS {
        let t = f64::from(i) / f64::from(EDGE_POINTS);
        let (x, y) = (-hw + width * t, -hh + height * t);
        for p in [[x, -hh], [x, hh], [-hw, y], [hw, y]] {
            let u = p[0].hypot(p[1]) / half_diagonal;
            most = most.max(1.0 + distortion.at(RADIUS_UNIT * u) / 100.0);
        }
    }
    1.0 / most
}

/// The lens model of a decoded frame of `width × height` (before
/// orientation) from its tables, on the oriented frame, or `None` with one
/// line in `log` saying why.
pub fn describe(tables: &LensTables, width: u32, height: u32, orientation: u16, is_xtrans: bool, log: &mut Vec<String>) -> Option<LensDescription> {
    let mut parsed = match parse(tables) {
        Ok(p) => p,
        Err(why) => {
            log.push(format!("[RAF lens] no lens corrections: {why}"));
            return None;
        }
    };
    if is_xtrans && width == 6000 && height == 4000 {
        // This decoder does not yet tell red from blue reliably on this
        // sensor, so the fringe table cannot be put on the right planes.
        parsed.red.values.iter_mut().for_each(|v| *v = 0.0);
        parsed.blue.values.iter_mut().for_each(|v| *v = 0.0);
        log.push("[RAF lens] fringe table withheld: on a 6000 × 4000 X-Trans frame this decoder does not yet tell red from blue reliably".into());
    }
    let p = &parsed;
    let corrects = LensCorrects { distortion: p.distortion.any(|v| v != 0.0), fringes: p.red.any(|v| v != 0.0) || p.blue.any(|v| v != 0.0), falloff: p.falloff.any(|v| v != 100.0) };
    if corrects == LensCorrects::default() {
        log.push(format!("[RAF lens] no lens corrections: the layout {} tables correct nothing", p.layout));
        return None;
    }
    let (w, h) = (f64::from(width), f64::from(height));
    let c = fill_scale(&p.distortion, w, h);
    let radius = |i: usize| i as f64 * CURVE_STEP;
    let warp = (corrects.distortion || corrects.fringes).then(|| {
        let mut planes = [Vec::with_capacity(CURVE_SAMPLES), Vec::with_capacity(CURVE_SAMPLES), Vec::with_capacity(CURVE_SAMPLES)];
        for i in 0..CURVE_SAMPLES {
            let u = radius(i);
            let green = c * (1.0 + p.distortion.at(RADIUS_UNIT * u) / 100.0);
            let rho = u * green;
            planes[0].push(green * (1.0 + p.red.at(rho)));
            planes[1].push(green);
            planes[2].push(green * (1.0 + p.blue.at(rho)));
        }
        planes
    });
    let gain = corrects.falloff.then(|| (0..CURVE_SAMPLES).map(|i| 100.0 / p.falloff.at(radius(i))).collect());
    let curves = LensCurves { step: CURVE_STEP, warp, gain };
    if let Err(why) = check_curves(&curves) {
        log.push(format!("[RAF lens] no lens corrections: the layout {} tables give curves the lens pass refuses ({why})", p.layout));
        return None;
    }
    let range = |t: &Table| t.values.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), &v| (lo.min(v), hi.max(v)));
    let (d, r, b, v) = (range(&p.distortion), range(&p.red), range(&p.blue), range(&p.falloff));
    log.push(format!(
        "[RAF lens] layout {}: distortion {:.3}..{:.3} %, fill scale {c:.5}; fringes red {:.5}..{:.5}, blue {:.5}..{:.5}; fall-off {:.1}..{:.1} %",
        p.layout, d.0, d.1, r.0, r.1, b.0, b.1, v.0, v.1
    ));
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
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lens::{resolve, LensSettings};

    /// An array of `layout`: the leading value, the knots as a file writes
    /// them (to 4 decimals), then `values(knot)` at each; for the fringe
    /// array, red's then blue's, and layout A's trailing value.
    fn array(layout: char, fringe: bool, values: &dyn Fn(f64) -> f64, blue: &dyn Fn(f64) -> f64) -> Vec<f64> {
        let l = layouts().into_iter().find(|l| l.name == layout).unwrap();
        let knots = if fringe { &l.fringe_knots } else { &l.knots };
        let mut out = vec![3.0];
        out.extend(knots.iter().map(|k| (k * 1e4).round() / 1e4));
        out.extend(knots.iter().map(|&k| values(k)));
        if fringe {
            out.extend(knots.iter().map(|&k| blue(k)));
            out.extend(std::iter::repeat_n(0.0, l.fringe_trailing));
        }
        out
    }

    /// Tables of `layout` like a lens's: barrel distortion `−8x²` %,
    /// fringes red `+0.0006x²` and blue `−0.0004x²`, fall-off to 55 % at
    /// the corner.
    fn tables(layout: char) -> LensTables {
        LensTables {
            distortion: Some(array(layout, false, &|x| -8.0 * x * x, &|_| 0.0)),
            fringes: Some(array(layout, true, &|x| 0.0006 * x * x, &|x| -0.0004 * x * x)),
            falloff: Some(array(layout, false, &|x| 100.0 - 45.0 * x * x, &|_| 0.0)),
        }
    }

    fn settings(d: &LensDescription, w: f64, h: f64) -> LensSettings {
        let (c, r) = (d.centre, d.radius);
        LensSettings {
            to_source: [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0],
            to_lens: [1.0 / r, 0.0, -c[0] / r, 0.0, 1.0 / r, -c[1] / r],
            from_lens: [r, 0.0, c[0], 0.0, r, c[1]],
            source_size: [w, h],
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

    #[test]
    fn each_layout_reads_and_its_curves_pass_the_lens_pass() {
        for layout in ['A', 'B', 'C'] {
            let mut log = Vec::new();
            let d = describe(&tables(layout), 6240, 4160, 1, true, &mut log).unwrap_or_else(|| panic!("layout {layout}: {log:?}"));
            assert_eq!(log.len(), 1, "{log:?}");
            assert!(log[0].starts_with(&format!("[RAF lens] layout {layout}:")), "{log:?}");
            assert_eq!(d.corrects, LensCorrects { distortion: true, fringes: true, falloff: true }, "layout {layout}");
            assert_eq!((d.centre, d.radius, d.axes), ([3120.0, 2080.0], 3120.0f64.hypot(2080.0), [1.0, 0.0, 0.0, 1.0]));
            let curves = d.curves.as_ref().unwrap();
            assert_eq!(curves.step, CURVE_STEP);
            let pass = resolve(&settings(&d, 6240.0, 4160.0)).unwrap();
            assert!(pass.geometry && pass.gain && !pass.same_planes, "layout {layout}");
            // Every layout describes the same lens alike.
            let w = curves.warp.as_ref().unwrap();
            let g = curves.gain.as_ref().unwrap();
            let u = 30.0 * CURVE_STEP;
            let c = fill_scale(&parse(&tables(layout)).unwrap().distortion, 6240.0, 4160.0);
            let green = c * (1.0 - 8.0 * (RADIUS_UNIT * u).powi(2) / 100.0);
            assert!((w[1][30] - green).abs() < 1e-12, "layout {layout}: {} against {green}", w[1][30]);
            let rho = u * green;
            assert!((w[0][30] - green * (1.0 + 0.0006 * rho * rho)).abs() < 1e-12);
            assert!((w[2][30] - green * (1.0 - 0.0004 * rho * rho)).abs() < 1e-12);
            assert!((g[30] - 100.0 / (100.0 - 45.0 * u * u)).abs() < 1e-12);
        }
        // Orientation turns the frame, not the radial model.
        let d = describe(&tables('B'), 6240, 4160, 6, true, &mut Vec::new()).unwrap();
        assert_eq!(d.centre, [2080.0, 3120.0]);
    }

    #[test]
    fn a_table_is_linear_in_the_square_of_the_radius() {
        // Layout B's knots are √(k/8): 0.35355…, 0.5, …
        let t = Table { knots: layouts()[1].knots.clone(), values: vec![-1.0, -3.0, -4.0, -4.5, -5.0, -5.5, -6.0, -6.2], centre: Some(0.0) };
        // x = 0.45: x² = 0.2025, between 1/8 and 2/8, t = 0.62.
        assert!((t.at(0.45) - -2.24).abs() < 1e-12, "{}", t.at(0.45));
        // On a knot, its value.
        assert!((t.at(0.5) - -3.0).abs() < 1e-12);
        // Below the first knot, from 0 at the centre: x = 0.25 is half of
        // the first knot's x².
        assert!((t.at(0.25) - -0.5).abs() < 1e-12);
        assert_eq!(t.at(0.0), 0.0);
        // Past radius 1, radius 1's value.
        assert_eq!(t.at(1.0), -6.2);
        assert_eq!(t.at(1.3), -6.2);
        // Fall-off runs from 100; fringes hold their first value.
        let f = Table { values: vec![98.0; 8], centre: Some(100.0), ..t.clone() };
        assert!((f.at(0.25) - 99.0).abs() < 1e-12);
        let r = Table { values: vec![0.002; 8], centre: None, ..t };
        assert_eq!(r.at(0.1), 0.002);
        // Layout C's distortion starts at a knot of 0.
        let c = Table { knots: layouts()[2].knots.clone(), values: (0..=10).map(|k| f64::from(k) * 0.5 + 0.25).collect(), centre: Some(0.0) };
        assert_eq!(c.at(0.0), 0.25);
        // x = 0.15: between 0.1 and 0.2, t = (0.0225 − 0.01) / 0.03.
        assert!((c.at(0.15) - (0.75 + 0.5 * (0.0125 / 0.03))).abs() < 1e-12);
    }

    #[test]
    fn the_fill_scale_keeps_the_frame_filled() {
        let (w, h) = (6000.0f64, 4000.0f64);
        let u_near = 2000.0 / 3000.0f64.hypot(2000.0);
        // Barrel: D = −8x² % is largest at the middle of the long edge, the
        // nearest edge point.
        let barrel = parse(&tables('B')).unwrap().distortion;
        let want = 1.0 / (1.0 + -8.0 * (RADIUS_UNIT * u_near).powi(2) / 100.0);
        assert!((fill_scale(&barrel, w, h) - want).abs() < 1e-12, "{} against {want}", fill_scale(&barrel, w, h));
        // Pincushion: D = +5x² % is largest at the corner.
        let pincushion = parse(&LensTables { distortion: Some(array('B', false, &|x| 5.0 * x * x, &|_| 0.0)), ..tables('B') }).unwrap().distortion;
        let want = 1.0 / (1.0 + 5.0 * RADIUS_UNIT.powi(2) / 100.0);
        assert!((fill_scale(&pincushion, w, h) - want).abs() < 1e-12, "{} against {want}", fill_scale(&pincushion, w, h));
        // Every edge point's source lies inside the frame.
        let d = describe(&tables('A'), 6000, 4000, 1, false, &mut Vec::new()).unwrap();
        let green = &d.curves.as_ref().unwrap().warp.as_ref().unwrap()[1];
        let half = 3000.0f64.hypot(2000.0);
        for (x, y) in [(3000.0, 0.0), (0.0, 2000.0), (3000.0, 2000.0), (1500.0, 2000.0)] {
            let u: f64 = f64::hypot(x, y) / half;
            let i = (u / CURVE_STEP).floor() as usize;
            let t = u / CURVE_STEP - i as f64;
            let s = green[i] + (green[i + 1] - green[i]) * t;
            assert!(x * s <= 3000.0 + 1e-6 && y * s <= 2000.0 + 1e-6, "({x}, {y}) reads from ({}, {})", x * s, y * s);
        }
    }

    #[test]
    fn tables_that_do_nothing_offer_nothing() {
        let mut log = Vec::new();
        let none = LensTables {
            distortion: Some(array('C', false, &|_| 0.0, &|_| 0.0)),
            fringes: Some(array('C', true, &|_| 0.0, &|_| 0.0)),
            falloff: Some(array('C', false, &|_| 100.0, &|_| 0.0)),
        };
        assert!(describe(&none, 6000, 4000, 1, false, &mut log).is_none());
        assert_eq!(log.len(), 1);
        assert!(log[0].contains("correct nothing"), "{log:?}");
        // Fall-off alone: a gain and no warp.
        let falloff = LensTables { falloff: tables('C').falloff, ..none.clone() };
        let d = describe(&falloff, 6000, 4000, 1, false, &mut Vec::new()).unwrap();
        assert_eq!(d.corrects, LensCorrects { distortion: false, fringes: false, falloff: true });
        assert!(d.curves.as_ref().unwrap().warp.is_none() && d.curves.as_ref().unwrap().gain.is_some());
        // Distortion alone: a warp whose planes agree, no gain.
        let distortion = LensTables { distortion: tables('C').distortion, ..none };
        let d = describe(&distortion, 6000, 4000, 1, false, &mut Vec::new()).unwrap();
        let c = d.curves.as_ref().unwrap();
        assert_eq!(d.corrects, LensCorrects { distortion: true, fringes: false, falloff: false });
        assert!(c.gain.is_none());
        let w = c.warp.as_ref().unwrap();
        assert!(w[0] == w[1] && w[2] == w[1]);
    }

    #[test]
    fn the_fringes_are_withheld_on_a_6000_by_4000_x_trans_frame() {
        let mut log = Vec::new();
        let d = describe(&tables('A'), 6000, 4000, 1, true, &mut log).unwrap();
        assert_eq!(d.corrects, LensCorrects { distortion: true, fringes: false, falloff: true });
        let w = d.curves.as_ref().unwrap().warp.as_ref().unwrap();
        assert!(w[0] == w[1] && w[2] == w[1]);
        assert!(log.iter().any(|l| l.contains("fringe table withheld")), "{log:?}");
        // A Bayer frame of that size, or an X-Trans frame of another, keeps them.
        for (w, h, xtrans) in [(6000, 4000, false), (6240, 4160, true), (4000, 6000, true)] {
            let mut log = Vec::new();
            let d = describe(&tables('A'), w, h, 1, xtrans, &mut log).unwrap();
            assert!(d.corrects.fringes, "{w} × {h} X-Trans {xtrans}");
            assert!(!log.iter().any(|l| l.contains("withheld")));
        }
    }

    #[test]
    fn anything_else_is_refused_with_one_line() {
        let refused = |t: &LensTables, says: &str| {
            let mut log = Vec::new();
            assert!(describe(t, 6000, 4000, 1, false, &mut log).is_none(), "{says}");
            assert_eq!(log.len(), 1, "{says}: {log:?}");
            assert!(log[0].starts_with("[RAF lens] no lens corrections: ") && log[0].contains(says), "{says}: {log:?}");
        };
        let good = tables('A');
        refused(&LensTables::default(), "no lens tables");
        refused(&LensTables { fringes: None, ..good.clone() }, "not all three");
        // Another count.
        let mut long = good.clone();
        long.distortion.as_mut().unwrap().push(0.0);
        refused(&long, "20 values is not a layout");
        // Layouts that disagree.
        refused(&LensTables { falloff: tables('B').falloff, ..good.clone() }, "do not share a layout");
        refused(&LensTables { fringes: tables('B').fringes, ..good.clone() }, "do not share a layout");
        // Other knots.
        let mut knots = good.clone();
        knots.falloff.as_mut().unwrap()[3] += 0.01;
        refused(&knots, "fall-off table's knots");
        let mut knots = good.clone();
        knots.fringes.as_mut().unwrap()[1] -= 0.003;
        refused(&knots, "fringe table's knots");
        // Values that are not numbers, or absurd.
        let mut nan = good.clone();
        nan.distortion.as_mut().unwrap()[12] = f64::NAN;
        refused(&nan, "not a number");
        refused(&LensTables { distortion: Some(array('A', false, &|x| -31.0 * x, &|_| 0.0)), ..good.clone() }, "distortion table holds");
        refused(&LensTables { falloff: Some(array('A', false, &|x| 100.0 - 95.0 * x, &|_| 0.0)), ..good.clone() }, "fall-off table holds");
        refused(&LensTables { falloff: Some(array('A', false, &|x| 100.0 + 2.0 * x, &|_| 0.0)), ..good.clone() }, "fall-off table holds");
        refused(&LensTables { fringes: Some(array('A', true, &|x| 0.02 * x, &|_| 0.0)), ..good.clone() }, "fringe table holds");
        // A value past radius 1 is never read, so it is not checked.
        let mut past = good.clone();
        let n = past.distortion.as_ref().unwrap().len();
        past.distortion.as_mut().unwrap()[n - 1] = 1e6;
        assert!(describe(&past, 6000, 4000, 1, false, &mut Vec::new()).is_some());
    }
}
