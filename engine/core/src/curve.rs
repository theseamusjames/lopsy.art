//! Curves through a user's points, sampled into the tables the look pass
//! reads (`look::parse_all_curves`'s layout): the four point curves
//! (master, red, green, blue) and the four colour curves (hue by hue,
//! saturation by hue, lightness by hue, saturation by lightness).
//!
//! A point curve runs from x = 0 to x = 1 through points sorted by x, with
//! y in 0..1; the identity is (0, 0)–(1, 1). Between points it is a
//! monotone cubic Hermite (Fritsch–Carlson), so it never overshoots them.
//! A hue-keyed colour curve is periodic: its points are x in 0..1 (hue /
//! 360) with no ends, and the curve wraps from the last point round to the
//! first. Saturation by lightness runs from its point at 0 to its point at
//! 1, as a point curve does. A colour curve's table is then smoothed over a
//! little more than a degree of hue (`SMOOTH_RADIUS`), so no step of it
//! shows as a band. 0.5 is a colour curve's "no change".
//!
//! Photonamous' editors draw the same curves (`apps/photonamous/src/engine/curves.ts`,
//! `color-curves.ts`); `develop-layouts.test.ts` checks that both sample
//! them alike through the `curveTables` export.

use serde::Deserialize;

/// Entries in each table.
pub const TABLE_ENTRIES: usize = crate::look::CURVE_ENTRIES;
/// A colour curve's "no change".
pub const NEUTRAL_Y: f64 = 0.5;
/// Each pass of a colour curve table's box smoothing reaches this many
/// entries either way; three passes make it Gaussian-like (σ ≈ 1.4° of hue).
pub const SMOOTH_RADIUS: usize = 16;
const SMOOTH_PASSES: usize = 3;
/// Most points a curve may have.
pub const MAX_POINTS: usize = 64;

/// One point of a curve: input `x` and output `y`, both in 0..1.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct CurvePoint {
    pub x: f64,
    pub y: f64,
}

/// The colour curves, in the look pass's order.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ColorCurve {
    HueByHue,
    SaturationByHue,
    LightnessByHue,
    SaturationByLightness,
}

impl ColorCurve {
    pub const ALL: [ColorCurve; 4] = [ColorCurve::HueByHue, ColorCurve::SaturationByHue, ColorCurve::LightnessByHue, ColorCurve::SaturationByLightness];

    /// Whether it is keyed on hue, and so wraps round at 360°.
    pub fn is_hue_keyed(self) -> bool {
        self != ColorCurve::SaturationByLightness
    }
}

fn clamp01(v: f64) -> f64 {
    v.clamp(0.0, 1.0)
}

fn check(points: &[CurvePoint]) -> Result<(), String> {
    if points.len() > MAX_POINTS {
        return Err(format!("A curve has at most {MAX_POINTS} points, got {}", points.len()));
    }
    if !points.iter().all(|p| p.x.is_finite() && p.y.is_finite()) {
        return Err("Curve points must be finite".to_string());
    }
    Ok(())
}

/// The points clamped to 0..1, sorted by x, one per x (the last given
/// wins), with ends at x = 0 and x = 1 (each at its neighbour's height).
pub fn normalize_points(points: &[CurvePoint]) -> Vec<CurvePoint> {
    let mut clamped: Vec<CurvePoint> = points.iter().map(|p| CurvePoint { x: clamp01(p.x), y: clamp01(p.y) }).collect();
    // Stable, so of equal x the later stays later and wins below.
    clamped.sort_by(|a, b| a.x.total_cmp(&b.x));
    let mut out: Vec<CurvePoint> = Vec::with_capacity(clamped.len() + 2);
    for p in clamped {
        match out.last_mut() {
            Some(last) if last.x == p.x => *last = p,
            _ => out.push(p),
        }
    }
    if out.first().is_none_or(|p| p.x > 0.0) {
        let y = out.first().map_or(0.0, |p| p.y);
        out.insert(0, CurvePoint { x: 0.0, y });
    }
    let last = out[out.len() - 1];
    if last.x < 1.0 {
        out.push(CurvePoint { x: 1.0, y: last.y });
    }
    out
}

/// Whether the curve is the identity: exactly (0, 0) and (1, 1).
pub fn is_identity(points: &[CurvePoint]) -> bool {
    points.len() == 2 && points[0] == CurvePoint { x: 0.0, y: 0.0 } && points[1] == CurvePoint { x: 1.0, y: 1.0 }
}

/// Monotone Hermite tangents (Fritsch–Carlson), one per point.
pub fn tangents(points: &[CurvePoint]) -> Vec<f64> {
    let n = points.len();
    if n < 2 {
        return vec![0.0];
    }
    let slopes: Vec<f64> = points
        .windows(2)
        .map(|w| {
            let dx = w[1].x - w[0].x;
            if dx == 0.0 { 0.0 } else { (w[1].y - w[0].y) / dx }
        })
        .collect();
    let mut t = vec![0.0; n];
    t[0] = slopes[0];
    t[n - 1] = slopes[n - 2];
    for i in 1..n - 1 {
        let (s0, s1) = (slopes[i - 1], slopes[i]);
        t[i] = if s0 * s1 <= 0.0 { 0.0 } else { (s0 + s1) / 2.0 };
    }
    for i in 0..n - 1 {
        let sk = slopes[i];
        if sk == 0.0 {
            t[i] = 0.0;
            t[i + 1] = 0.0;
            continue;
        }
        let a = t[i] / sk;
        let b = t[i + 1] / sk;
        let h = a * a + b * b;
        if h > 9.0 {
            let k = 3.0 / h.sqrt();
            t[i] = k * a * sk;
            t[i + 1] = k * b * sk;
        }
    }
    t
}

fn hermite(p0: CurvePoint, p1: CurvePoint, m0: f64, m1: f64, x: f64) -> f64 {
    let h = p1.x - p0.x;
    if h <= 0.0 {
        return p1.y;
    }
    let s = (x - p0.x) / h;
    let s2 = s * s;
    let s3 = s2 * s;
    (2.0 * s3 - 3.0 * s2 + 1.0) * p0.y + (s3 - 2.0 * s2 + s) * h * m0 + (-2.0 * s3 + 3.0 * s2) * p1.y + (s3 - s2) * h * m1
}

/// A point curve sampled at i / 4095 for i in 0..4095. The identity is
/// exactly i / 4095, which the look pass recognises and skips.
pub fn point_curve_table(points: &[CurvePoint]) -> Result<Vec<f32>, String> {
    check(points)?;
    let last = (TABLE_ENTRIES - 1) as f64;
    let pts = normalize_points(points);
    if is_identity(&pts) {
        return Ok((0..TABLE_ENTRIES).map(|i| (i as f64 / last) as f32).collect());
    }
    let t = tangents(&pts);
    let mut seg = 0;
    Ok((0..TABLE_ENTRIES)
        .map(|i| {
            let x = i as f64 / last;
            while seg < pts.len() - 2 && pts[seg + 1].x < x {
                seg += 1;
            }
            clamp01(hermite(pts[seg], pts[seg + 1], t[seg], t[seg + 1], x)) as f32
        })
        .collect())
}

/// The point curve at `x`, as `point_curve_table` samples it.
fn point_curve_at(pts: &[CurvePoint], t: &[f64], x: f64) -> f64 {
    let xi = clamp01(x);
    let (mut lo, mut hi) = (0, pts.len() - 1);
    while hi - lo > 1 {
        let mid = (lo + hi) / 2;
        if pts[mid].x <= xi {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    clamp01(hermite(pts[lo], pts[hi], t[lo], t[hi], xi))
}

/// Whether a colour curve changes nothing: no points, or all at 0.5.
pub fn is_neutral(points: &[CurvePoint]) -> bool {
    points.iter().all(|p| p.y == NEUTRAL_Y)
}

/// Where entry `i` of a colour curve's table sits: `i / 4096` round the hue
/// circle, `i / 4095` along lightness.
fn table_x(curve: ColorCurve, i: usize) -> f64 {
    if curve.is_hue_keyed() {
        i as f64 / TABLE_ENTRIES as f64
    } else {
        i as f64 / (TABLE_ENTRIES - 1) as f64
    }
}

/// Box-smooths `values` in place `passes` times with `radius` entries either
/// way: round the circle when `periodic`, else continued past each end by its
/// point reflection (2·end − mirror), which keeps the ends and a straight run
/// into them as they are.
fn smooth_table(values: &mut [f32], radius: usize, periodic: bool, passes: usize) {
    let n = values.len();
    if radius == 0 || n == 0 {
        return;
    }
    let (n_i, r) = (n as i64, radius as i64);
    let width = (2 * radius + 1) as f64;
    let mut out = vec![0.0f64; n];
    for _ in 0..passes {
        let raw = |v: &[f32], i: i64| f64::from(v[i.clamp(0, n_i - 1) as usize]);
        let at = |v: &[f32], i: i64| {
            if periodic {
                f64::from(v[i.rem_euclid(n_i) as usize])
            } else if i < 0 {
                2.0 * raw(v, 0) - raw(v, -i)
            } else if i >= n_i {
                2.0 * raw(v, n_i - 1) - raw(v, 2 * (n_i - 1) - i)
            } else {
                raw(v, i)
            }
        };
        let mut sum = 0.0;
        for k in -r..=r {
            sum += at(values, k);
        }
        for i in 0..n_i {
            out[i as usize] = sum / width;
            sum += at(values, i + r + 1) - at(values, i - r);
        }
        for (v, o) in values.iter_mut().zip(&out) {
            *v = *o as f32;
        }
    }
}

/// Why a colour curve's points cannot be sampled: not finite, too many, or
/// for a hue-keyed curve, an x outside 0..1 (1 excluded) or out of order.
fn check_color(curve: ColorCurve, points: &[CurvePoint]) -> Result<(), String> {
    check(points)?;
    let in_order = points.iter().all(|p| (0.0..1.0).contains(&p.x)) && points.windows(2).all(|w| w[0].x < w[1].x);
    if curve.is_hue_keyed() && !in_order {
        return Err("A hue curve's points need x in 0..1, increasing".to_string());
    }
    Ok(())
}

/// One colour curve's table: exactly 0.5 everywhere for a neutral curve
/// (which the look pass skips), otherwise the curve sampled and smoothed. A
/// hue-keyed curve's points must have x in 0..1 (1 excluded), increasing.
pub fn color_curve_table(curve: ColorCurve, points: &[CurvePoint]) -> Result<Vec<f32>, String> {
    check_color(curve, points)?;
    let mut table = vec![NEUTRAL_Y as f32; TABLE_ENTRIES];
    if points.is_empty() || is_neutral(points) {
        return Ok(table);
    }
    if curve.is_hue_keyed() {
        // The last point a turn before the first, the first a turn after the last.
        let (first, last) = (points[0], points[points.len() - 1]);
        let mut ring = Vec::with_capacity(points.len() + 2);
        ring.push(CurvePoint { x: last.x - 1.0, y: last.y });
        ring.extend_from_slice(points);
        ring.push(CurvePoint { x: first.x + 1.0, y: first.y });
        let t = tangents(&ring);
        let mut seg = 0;
        for (i, v) in table.iter_mut().enumerate() {
            if points.len() == 1 {
                *v = first.y as f32;
                continue;
            }
            let x = table_x(curve, i);
            while seg < ring.len() - 2 && ring[seg + 1].x <= x {
                seg += 1;
            }
            *v = clamp01(hermite(ring[seg], ring[seg + 1], t[seg], t[seg + 1], x)) as f32;
        }
    } else {
        let pts = normalize_points(points);
        let t = tangents(&pts);
        for (i, v) in table.iter_mut().enumerate() {
            *v = point_curve_at(&pts, &t, table_x(curve, i)) as f32;
        }
    }
    smooth_table(&mut table, SMOOTH_RADIUS, curve.is_hue_keyed(), SMOOTH_PASSES);
    for v in &mut table {
        *v = v.clamp(0.0, 1.0);
    }
    Ok(table)
}

/// The curves of a recipe as the host sends them (`DevelopParams::curves`).
#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Curves {
    pub luminance: Vec<CurvePoint>,
    pub red: Vec<CurvePoint>,
    pub green: Vec<CurvePoint>,
    pub blue: Vec<CurvePoint>,
    #[serde(default)]
    pub hue_by_hue: Vec<CurvePoint>,
    #[serde(default)]
    pub saturation_by_hue: Vec<CurvePoint>,
    #[serde(default)]
    pub lightness_by_hue: Vec<CurvePoint>,
    #[serde(default)]
    pub saturation_by_lightness: Vec<CurvePoint>,
}

impl Curves {
    fn color(&self, curve: ColorCurve) -> &[CurvePoint] {
        match curve {
            ColorCurve::HueByHue => &self.hue_by_hue,
            ColorCurve::SaturationByHue => &self.saturation_by_hue,
            ColorCurve::LightnessByHue => &self.lightness_by_hue,
            ColorCurve::SaturationByLightness => &self.saturation_by_lightness,
        }
    }

    /// Whether the curves change nothing: each point curve the identity and
    /// each colour curve neutral.
    pub fn is_identity(&self) -> bool {
        [&self.luminance, &self.red, &self.green, &self.blue].iter().all(|p| is_identity(&normalize_points(p))) && self.are_colors_neutral()
    }

    /// Why the curves cannot be sampled, without sampling them: what
    /// `tables` would refuse.
    pub fn check(&self) -> Result<(), String> {
        for points in [&self.luminance, &self.red, &self.green, &self.blue] {
            check(points)?;
        }
        ColorCurve::ALL.iter().try_for_each(|&c| check_color(c, self.color(c)))
    }

    /// Whether every colour curve is neutral.
    pub fn are_colors_neutral(&self) -> bool {
        ColorCurve::ALL.iter().all(|&c| is_neutral(self.color(c)))
    }

    /// The tables in `look::parse_all_curves`' layout: the four point
    /// curves' 4 × 4096, and the colour curves' 4 × 4096 after them when
    /// one is bent.
    pub fn tables(&self) -> Result<Vec<f32>, String> {
        let colors = !self.are_colors_neutral();
        let mut out = Vec::with_capacity(if colors { 8 } else { 4 } * TABLE_ENTRIES);
        for points in [&self.luminance, &self.red, &self.green, &self.blue] {
            out.extend(point_curve_table(points)?);
        }
        if colors {
            for curve in ColorCurve::ALL {
                out.extend(color_curve_table(curve, self.color(curve))?);
            }
        }
        Ok(out)
    }

    /// A key of every point's bits: two curves with the same key make the
    /// same tables (`CurvesState::key`).
    pub fn key(&self) -> u64 {
        use std::hash::{Hash, Hasher};
        let mut h = std::collections::hash_map::DefaultHasher::new();
        for points in [&self.luminance, &self.red, &self.green, &self.blue, &self.hue_by_hue, &self.saturation_by_hue, &self.lightness_by_hue, &self.saturation_by_lightness] {
            points.len().hash(&mut h);
            for p in points {
                p.x.to_bits().hash(&mut h);
                p.y.to_bits().hash(&mut h);
            }
        }
        h.finish()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(x: f64, y: f64) -> CurvePoint {
        CurvePoint { x, y }
    }

    #[test]
    fn the_identity_is_exactly_i_over_4095() {
        let t = point_curve_table(&[p(0.0, 0.0), p(1.0, 1.0)]).unwrap();
        assert_eq!(t.len(), TABLE_ENTRIES);
        assert!(t.iter().enumerate().all(|(i, &v)| v == (i as f64 / 4095.0) as f32));
        // No points at all is flat at 0, as the editors take it.
        assert!(point_curve_table(&[]).unwrap().iter().all(|&v| v == 0.0));
    }

    #[test]
    fn a_point_curve_passes_through_its_points_and_never_overshoots() {
        let points = [p(0.0, 0.0), p(0.25, 0.4), p(0.5, 0.45), p(1.0, 1.0)];
        let t = point_curve_table(&points).unwrap();
        let at = |x: f64| t[(x * 4095.0).round() as usize];
        assert!((at(0.25) - 0.4).abs() < 1e-3);
        assert!(t.windows(2).all(|w| w[1] >= w[0]), "monotone points give a monotone table");
        assert!(t.iter().all(|&v| (0.0..=1.0).contains(&v)));
    }

    #[test]
    fn normalising_sorts_dedupes_and_adds_the_ends() {
        let n = normalize_points(&[p(0.7, 0.9), p(0.3, 0.2), p(0.3, 0.25), p(2.0, -1.0)]);
        assert_eq!(n, vec![p(0.0, 0.25), p(0.3, 0.25), p(0.7, 0.9), p(1.0, 0.0)]);
    }

    #[test]
    fn a_neutral_colour_curve_is_exactly_one_half_and_a_hue_curve_wraps() {
        assert!(color_curve_table(ColorCurve::HueByHue, &[]).unwrap().iter().all(|&v| v == 0.5));
        let t = color_curve_table(ColorCurve::HueByHue, &[p(0.1, 0.8), p(0.6, 0.3)]).unwrap();
        // No seam at 0 / 360.
        let step = (t[1] - t[0]).abs();
        assert!((t[0] - t[TABLE_ENTRIES - 1]).abs() < 1.5 * step);
        assert!(color_curve_table(ColorCurve::HueByHue, &[p(0.6, 0.3), p(0.1, 0.8)]).is_err());
        assert!(color_curve_table(ColorCurve::SaturationByHue, &[p(1.0, 0.3)]).is_err());
    }

    #[test]
    fn tables_carry_the_colour_curves_only_when_one_is_bent() {
        let mut curves = Curves { luminance: vec![p(0.0, 0.0), p(1.0, 1.0)], red: vec![], green: vec![], blue: vec![], ..Curves::default() };
        assert_eq!(curves.tables().unwrap().len(), 4 * TABLE_ENTRIES);
        let flat = curves.key();
        curves.saturation_by_lightness = vec![p(0.0, 0.5), p(1.0, 0.7)];
        assert_eq!(curves.tables().unwrap().len(), 8 * TABLE_ENTRIES);
        assert_ne!(curves.key(), flat);
        assert!(point_curve_table(&[p(f64::NAN, 0.0)]).is_err());
    }
}
