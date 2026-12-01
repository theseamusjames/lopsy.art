//! Brush strokes as exact coverage: the CPU reference of the GPU raster in
//! `engine/src/develop/strokes.rs` (`develop/stroke_segments.wgsl`); change
//! them together. Nothing here knows what the strokes are for: a mask's
//! brush folds them into its value, and spot removal reuses them as they are.
//!
//! **A stroke** is a run of points, each `[x, y, radius]` in pixels of the
//! picture the strokes were drawn on (whole-document pixels for a tile),
//! with a feather (0..1), a flow (0..1) and whether it erases. A pixel is
//! evaluated at its centre, (x + 0.5, y + 0.5).
//!
//! **Coverage** of segment (a, ra) → (b, rb) at point p, resolution
//! independent apart from a one-pixel antialiased edge:
//!
//! ```text
//! t   = clamp(dot(p − a, b − a) / |b − a|², 0, 1)     (t = 0 when a == b: a dot)
//! d   = |p − (a + t·(b − a))|;  r = max(ra + t·(rb − ra), 0.5)
//! f   = max(feather, min(1, 1.5 / r))                 (at least ~1.5 px of edge)
//! cov = 1 − smoothstep(1 − f, 1, d / r)
//! ```
//!
//! A stroke lays down `flow · max over its segments of cov` (a one-point
//! stroke is the dot at that point): within one stroke coverage does not
//! build up, so there is no dab pattern. Strokes fold in order, `c`
//! starting at 0: one that adds gives `c + (1 − c) · s`, one that erases
//! `c · (1 − s)`. Going over a place in another stroke builds it up.
//!
//! **Following edges.** A stroke that follows edges lays itself down only
//! on what looks like the picture under the brush's centre. For each
//! segment, at the point `c = a + t·(b − a)` that measures the pixel, the
//! segment's coverage is multiplied by how alike the two places are:
//!
//! ```text
//! d   = |lab(pixel) − lab(c)|          (OkLab, each the mean of the 3 × 3 texels
//!                                       of the reference round the texel holding it)
//! cov = cov · (1 − smoothstep(EDGE_TOLERANCE, EDGE_TOLERANCE + EDGE_SOFT, d))
//! ```
//!
//! and the stroke lays down `flow ·` the largest of those. The texel holding
//! a point is its whole-picture pixel, `floor(x), floor(y)`. `lab` is the
//! caller's: a mask measures it on its reference (`crate::mask`,
//! [`crate::mask::ReferencePicture`]), the photo before any edit, so no
//! slider moves the stroke. What it reads lies within the brush's radius
//! and two pixels of the pixel ([`edge_reach`]). A caller with no picture
//! ([`fold`]) draws such a stroke as one that does not follow edges.
//!
//! **Wire format** ([`parse`]): a run of strokes, each
//! `[n points, feather, flow, flags]` then `n × [x, y, radius]`; the flags
//! are 1 to erase plus 2 to follow edges (0 to 3; before edges, `erase 0|1`).

/// Floats before a stroke's points.
pub const HEADER: usize = 4;
/// Floats per point: x, y, radius.
pub const POINT_STRIDE: usize = 3;
/// Most points one stroke holds.
pub const MAX_POINTS: usize = 400;
/// The narrowest radius coverage is measured with, in pixels.
pub const MIN_RADIUS: f32 = 0.5;
/// The softest edge every stroke has, in pixels: `f ≥ EDGE_PIXELS / r`.
pub const EDGE_PIXELS: f32 = 1.5;
/// Largest magnitude a coordinate or radius is clamped to, in pixels, so
/// every bound converts to an integer exactly.
pub const COORDINATE_LIMIT: f32 = 1.0e7;
/// The flag that makes a stroke erase.
pub const FLAG_ERASE: f32 = 1.0;
/// The flag that makes a stroke follow edges.
pub const FLAG_EDGES: f32 = 2.0;
/// How far apart (OkLab distance) the pixel and the brush's centre may be
/// and still take the whole of the stroke...
pub const EDGE_TOLERANCE: f32 = 0.04;
/// ...and over how much more the stroke fades out: past
/// `EDGE_TOLERANCE + EDGE_SOFT` it lays down nothing.
pub const EDGE_SOFT: f32 = 0.06;

/// One stroke.
#[derive(Clone, Debug, PartialEq)]
pub struct Stroke {
    /// `[x, y, radius]`, at least one.
    pub points: Vec<[f32; 3]>,
    pub feather: f32,
    pub flow: f32,
    pub erase: bool,
    /// Whether it follows edges (the module's "Following edges").
    pub edges: bool,
}

fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Coverage of the segment `a` → `b` (each `[x, y, radius]`) with
/// `feather` at point (`x`, `y`), before flow.
pub fn segment_coverage(a: [f32; 3], b: [f32; 3], feather: f32, x: f32, y: f32) -> f32 {
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let len2 = dx * dx + dy * dy;
    let (qx, qy) = (x - a[0], y - a[1]);
    let t = if len2 > 0.0 { ((qx * dx + qy * dy) / len2).clamp(0.0, 1.0) } else { 0.0 };
    let (ex, ey) = (qx - t * dx, qy - t * dy);
    let d = (ex * ex + ey * ey).sqrt();
    let r = (a[2] + t * (b[2] - a[2])).max(MIN_RADIUS);
    let f = feather.max((EDGE_PIXELS / r).min(1.0));
    1.0 - smoothstep(1.0 - f, 1.0, d / r)
}

/// The point of segment `a` → `b` that measures (`x`, `y`): its brush's
/// centre there, `a + t·(b − a)` with `segment_coverage`'s `t`.
pub fn segment_centre(a: [f32; 3], b: [f32; 3], x: f32, y: f32) -> [f32; 2] {
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let len2 = dx * dx + dy * dy;
    let t = if len2 > 0.0 { (((x - a[0]) * dx + (y - a[1]) * dy) / len2).clamp(0.0, 1.0) } else { 0.0 };
    [a[0] + t * dx, a[1] + t * dy]
}

/// How alike two reference colours are for a stroke that follows edges:
/// 1 within [`EDGE_TOLERANCE`], 0 past it and [`EDGE_SOFT`].
pub fn edge_likeness(p: [f32; 3], c: [f32; 3]) -> f32 {
    let d = ((p[0] - c[0]).powi(2) + (p[1] - c[1]).powi(2) + (p[2] - c[2]).powi(2)).sqrt();
    1.0 - smoothstep(EDGE_TOLERANCE, EDGE_TOLERANCE + EDGE_SOFT, d)
}

/// What a caller gives a stroke that follows edges: the reference's OkLab
/// at a whole-picture pixel (the mean of the 3 × 3 texels round it).
pub type EdgeLab<'a> = &'a dyn Fn(i64, i64) -> [f32; 3];

/// What `stroke` lays down at point (`x`, `y`): flow times its largest
/// segment coverage there.
pub fn coverage(stroke: &Stroke, x: f32, y: f32) -> f32 {
    coverage_following(stroke, x, y, None)
}

/// [`coverage`], with a stroke that follows edges measured on `lab`; with
/// none, it is drawn as one that does not.
pub fn coverage_following(stroke: &Stroke, x: f32, y: f32, lab: Option<EdgeLab>) -> f32 {
    let p = &stroke.points;
    let segments: Vec<([f32; 3], [f32; 3])> = match p.len() {
        0 => Vec::new(),
        1 => vec![(p[0], p[0])],
        _ => p.windows(2).map(|s| (s[0], s[1])).collect(),
    };
    let lab = lab.filter(|_| stroke.edges);
    let mut most = 0.0f32;
    let mut here: Option<[f32; 3]> = None;
    for (a, b) in segments {
        let cov = segment_coverage(a, b, stroke.feather, x, y);
        // A segment that covers no more than the most so far cannot add to it.
        if cov <= most {
            continue;
        }
        most = match lab {
            None => cov,
            Some(lab) => {
                let at = *here.get_or_insert_with(|| lab(x.floor() as i64, y.floor() as i64));
                let c = segment_centre(a, b, x, y);
                most.max(cov * edge_likeness(at, lab(c[0].floor() as i64, c[1].floor() as i64)))
            }
        };
    }
    stroke.flow * most
}

/// The strokes folded in order at point (`x`, `y`), from 0; a stroke that
/// follows edges is drawn as one that does not ([`fold_following`]).
pub fn fold(strokes: &[Stroke], x: f32, y: f32) -> f32 {
    fold_following(strokes, x, y, None)
}

/// [`fold`], with the strokes that follow edges measured on `lab`.
pub fn fold_following(strokes: &[Stroke], x: f32, y: f32, lab: Option<EdgeLab>) -> f32 {
    strokes.iter().fold(0.0, |c, s| {
        let v = coverage_following(s, x, y, lab);
        if s.erase { c * (1.0 - v) } else { c + (1.0 - c) * v }
    })
}

/// How far from a pixel a stroke that follows edges reads the reference,
/// in pixels: its widest radius, one pixel for the centre's texel and one
/// for the 3 × 3 mean round it; 0 for one that does not.
pub fn edge_reach(stroke: &Stroke) -> u32 {
    if !stroke.edges {
        return 0;
    }
    let r = stroke.points.iter().map(|p| p[2].max(MIN_RADIUS)).fold(0.0f32, f32::max);
    r.ceil() as u32 + 2
}

/// Bounds of `points` (`[x, y, radius]`): `[x0, y0, x1, y1]`, the whole
/// pixels outside which every segment through them has no coverage at any
/// pixel centre, so a raster may leave those pixels out exactly.
pub fn bounds(points: &[[f32; 3]]) -> [i64; 4] {
    let mut b = [i64::MAX, i64::MAX, i64::MIN, i64::MIN];
    for p in points {
        // Coverage is 0 from d = r on, and r along a segment lies between
        // its ends' radii; one pixel more covers the centre's half pixel.
        let r = p[2].max(MIN_RADIUS);
        b[0] = b[0].min((p[0] - r).floor() as i64 - 1);
        b[1] = b[1].min((p[1] - r).floor() as i64 - 1);
        b[2] = b[2].max((p[0] + r).ceil() as i64 + 1);
        b[3] = b[3].max((p[1] + r).ceil() as i64 + 1);
    }
    b
}

/// Parse a run of strokes in the wire format, clamping feather and flow to
/// 0..1, radii to 0 and up, and coordinates to ±[`COORDINATE_LIMIT`]. A
/// value that is not finite, a point count that is not a whole number from
/// 1 to [`MAX_POINTS`], flags other than 0 to 3, or a run that does
/// not end exactly at its last stroke is an error.
pub fn parse(values: &[f32]) -> Result<Vec<Stroke>, String> {
    if !values.iter().all(|v| v.is_finite()) {
        return Err("Stroke values must be finite".to_string());
    }
    let limit = |v: f32| v.clamp(-COORDINATE_LIMIT, COORDINATE_LIMIT);
    let mut strokes = Vec::new();
    let mut at = 0;
    while at < values.len() {
        let header = values.get(at..at + HEADER).ok_or_else(|| format!("Stroke {} is cut short in its header", strokes.len()))?;
        let n = header[0];
        if n.fract() != 0.0 || !(1.0..=MAX_POINTS as f32).contains(&n) {
            return Err(format!("A stroke has 1 to {MAX_POINTS} points, stroke {} has {n}", strokes.len()));
        }
        let flags = header[3];
        if flags.fract() != 0.0 || !(0.0..=FLAG_ERASE + FLAG_EDGES).contains(&flags) {
            return Err(format!("A stroke's flags are 0 to 3 (1 erases, 2 follows edges), stroke {} has {flags}", strokes.len()));
        }
        let (erase, edges) = (flags as u32 & 1 != 0, flags as u32 & 2 != 0);
        let n = n as usize;
        let body = values
            .get(at + HEADER..at + HEADER + n * POINT_STRIDE)
            .ok_or_else(|| format!("Stroke {} is cut short in its points", strokes.len()))?;
        let points = body.chunks_exact(POINT_STRIDE).map(|p| [limit(p[0]), limit(p[1]), p[2].clamp(0.0, COORDINATE_LIMIT)]).collect();
        strokes.push(Stroke { points, feather: header[1].clamp(0.0, 1.0), flow: header[2].clamp(0.0, 1.0), erase, edges });
        at += HEADER + n * POINT_STRIDE;
    }
    Ok(strokes)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stroke(points: &[[f32; 3]], feather: f32, flow: f32, erase: bool) -> Stroke {
        Stroke { points: points.to_vec(), feather, flow, erase, edges: false }
    }

    #[test]
    fn a_dot_is_full_inside_falls_over_its_feather_and_is_empty_past_its_radius() {
        let dot = stroke(&[[10.0, 10.0, 4.0]], 0.5, 1.0, false);
        assert_eq!(coverage(&dot, 10.0, 10.0), 1.0);
        assert_eq!(coverage(&dot, 11.9, 10.0), 1.0, "inside 1 − feather of the radius");
        let half = coverage(&dot, 13.0, 10.0);
        assert!((half - 0.5).abs() < 1e-6, "midway through the feather: {half}");
        assert_eq!(coverage(&dot, 14.0, 10.0), 0.0);
        assert_eq!(coverage(&dot, 10.0, 15.0), 0.0);
        // Flow scales it.
        let light = stroke(&[[10.0, 10.0, 4.0]], 0.5, 0.25, false);
        assert_eq!(coverage(&light, 10.0, 10.0), 0.25);
    }

    #[test]
    fn a_hard_stroke_keeps_an_edge_of_about_a_pixel_and_a_tiny_one_stays_round() {
        // feather 0, r = 30: f = 1.5 / 30 = 0.05, so the edge is 1.5 px wide.
        let hard = stroke(&[[0.0, 0.0, 30.0]], 0.0, 1.0, false);
        assert_eq!(coverage(&hard, 28.4, 0.0), 1.0);
        assert!(coverage(&hard, 29.25, 0.0) > 0.0 && coverage(&hard, 29.25, 0.0) < 1.0);
        assert_eq!(coverage(&hard, 30.0, 0.0), 0.0);
        // A radius under half a pixel is measured as half a pixel, all edge.
        let tiny = stroke(&[[0.0, 0.0, 0.1]], 0.0, 1.0, false);
        assert_eq!(coverage(&tiny, 0.0, 0.0), 1.0);
        assert_eq!(coverage(&tiny, 0.5, 0.0), 0.0);
    }

    #[test]
    fn a_segment_covers_its_length_and_rounds_its_ends() {
        let line = stroke(&[[0.0, 0.0, 3.0], [20.0, 0.0, 3.0]], 0.0, 1.0, false);
        for x in [0.0, 5.0, 10.0, 19.0, 20.0] {
            assert_eq!(coverage(&line, x, 1.0), 1.0, "along the segment at x = {x}");
        }
        assert_eq!(coverage(&line, 10.0, 4.0), 0.0, "past the side");
        // r = 3: the edge is 1.5 / 3 of the radius, from 1.5 px out to 3.
        assert_eq!(coverage(&line, 21.0, 0.0), 1.0, "the round cap");
        assert!(coverage(&line, 22.0, 0.0) > 0.0 && coverage(&line, 22.0, 0.0) < 1.0);
        assert_eq!(coverage(&line, 23.0, 0.0), 0.0);
        // The same place in two segments of one stroke does not build up.
        let back = stroke(&[[0.0, 0.0, 3.0], [20.0, 0.0, 3.0], [0.0, 0.0, 3.0]], 0.0, 0.5, false);
        assert_eq!(coverage(&back, 10.0, 0.0), 0.5);
    }

    #[test]
    fn a_tapered_segment_narrows_along_its_length() {
        let taper = stroke(&[[0.0, 0.0, 10.0], [40.0, 0.0, 2.0]], 0.0, 1.0, false);
        // At x = 20 the radius is 6.
        assert_eq!(coverage(&taper, 20.0, 4.0), 1.0);
        assert_eq!(coverage(&taper, 20.0, 7.0), 0.0);
        // Near the thin end, 3 px off the line is outside.
        assert_eq!(coverage(&taper, 38.0, 3.0), 0.0);
        assert_eq!(coverage(&taper, 2.0, 8.0), 1.0);
    }

    #[test]
    fn strokes_fold_in_order_and_an_erase_takes_away_what_came_before_it() {
        let add = stroke(&[[0.0, 0.0, 5.0]], 0.0, 0.5, false);
        let erase = stroke(&[[0.0, 0.0, 5.0]], 0.0, 0.5, true);
        assert_eq!(fold(&[add.clone()], 0.0, 0.0), 0.5);
        assert_eq!(fold(&[add.clone(), add.clone()], 0.0, 0.0), 0.75, "another stroke builds up");
        assert_eq!(fold(&[add.clone(), add.clone(), erase.clone()], 0.0, 0.0), 0.375);
        assert_eq!(fold(&[erase.clone(), add.clone()], 0.0, 0.0), 0.5, "an erase over nothing leaves nothing to take");
        assert_eq!(fold(&[add, erase], 9.0, 0.0), 0.0, "outside both");
    }

    #[test]
    fn bounds_hold_every_covered_pixel_centre() {
        let s = stroke(&[[5.3, 7.1, 2.4], [30.0, 12.0, 6.0]], 0.3, 1.0, false);
        let b = bounds(&s.points);
        for y in -20..40 {
            for x in -20..60 {
                let inside = (x as i64) >= b[0] && (x as i64) < b[2] && (y as i64) >= b[1] && (y as i64) < b[3];
                if !inside {
                    assert_eq!(coverage(&s, x as f32 + 0.5, y as f32 + 0.5), 0.0, "pixel ({x}, {y}) is outside the bounds");
                }
            }
        }
    }

    #[test]
    fn a_stroke_that_follows_edges_stays_on_the_side_its_centre_is_on() {
        // Two tones, the edge between x = 49 and x = 50; a stroke along x = 45.
        let (dark, light) = ([0.3, 0.0, 0.0], [0.8, 0.01, -0.05]);
        let lab = |x: i64, _y: i64| if x < 50 { dark } else { light };
        let mut along = stroke(&[[45.0, 0.0, 10.0], [45.0, 100.0, 10.0]], 0.0, 1.0, false);
        assert_eq!(coverage(&along, 52.5, 40.5), 1.0, "without edges it crosses");
        along.edges = true;
        assert_eq!(coverage_following(&along, 48.5, 40.5, Some(&lab)), 1.0);
        assert_eq!(coverage_following(&along, 52.5, 40.5, Some(&lab)), 0.0, "it stops at the edge");
        assert_eq!(coverage(&along, 52.5, 40.5), 1.0, "with no picture it is drawn as one that does not follow");
        // A stroke across the edge lays itself down on both sides: its centre is on each.
        let mut across = stroke(&[[20.0, 20.0, 10.0], [80.0, 20.0, 10.0]], 0.0, 1.0, false);
        across.edges = true;
        assert_eq!(coverage_following(&across, 30.5, 25.5, Some(&lab)), 1.0);
        assert_eq!(coverage_following(&across, 70.5, 25.5, Some(&lab)), 1.0);
        // A dot on the dark side, its edge reaching past x = 50.
        let mut dot = stroke(&[[47.0, 50.0, 6.0]], 0.0, 0.5, false);
        dot.edges = true;
        assert_eq!(coverage_following(&dot, 46.5, 50.5, Some(&lab)), 0.5, "flow still scales it");
        assert_eq!(coverage_following(&dot, 51.5, 50.5, Some(&lab)), 0.0);
        // Folded with an erase that follows edges: it takes away only its own side.
        let mut fill = stroke(&[[40.0, 50.0, 20.0]], 0.0, 1.0, false);
        let mut wipe = stroke(&[[52.0, 50.0, 20.0]], 0.0, 1.0, true);
        wipe.edges = true;
        assert_eq!(fold_following(&[fill.clone(), wipe.clone()], 45.5, 50.5, Some(&lab)), 1.0, "the dark side keeps it");
        assert_eq!(fold_following(&[fill.clone(), wipe.clone()], 55.5, 50.5, Some(&lab)), 0.0);
        fill.edges = true;
        assert_eq!(edge_reach(&fill), 22, "its radius and two pixels");
        assert_eq!(edge_reach(&stroke(&[[0.0, 0.0, 30.0]], 0.0, 1.0, false)), 0);
    }

    #[test]
    fn likeness_falls_over_the_soft_band_past_the_tolerance() {
        let a = [0.5, 0.0, 0.0];
        assert_eq!(edge_likeness(a, a), 1.0);
        assert_eq!(edge_likeness(a, [0.5 + EDGE_TOLERANCE * 0.99, 0.0, 0.0]), 1.0);
        let mid = edge_likeness(a, [0.5, 0.0, EDGE_TOLERANCE + EDGE_SOFT / 2.0]);
        assert!((mid - 0.5).abs() < 1e-4, "{mid}");
        assert_eq!(edge_likeness(a, [0.5 + EDGE_TOLERANCE + EDGE_SOFT, 0.0, 0.0]), 0.0);
        assert_eq!(segment_centre([0.0, 0.0, 1.0], [10.0, 0.0, 1.0], 4.0, 3.0), [4.0, 0.0]);
        assert_eq!(segment_centre([0.0, 0.0, 1.0], [10.0, 0.0, 1.0], -4.0, 3.0), [0.0, 0.0]);
        assert_eq!(segment_centre([2.0, 3.0, 1.0], [2.0, 3.0, 1.0], 9.0, 9.0), [2.0, 3.0]);
    }

    #[test]
    fn the_wire_format_parses_clamps_and_refuses_what_is_malformed() {
        let run = [2.0, 1.5, -0.5, 0.0, 1.0, 2.0, 3.0, 4.0, 5.0, -6.0, 1.0, 0.2, 0.8, 1.0, 9.0, 9.0, 1.0];
        let s = parse(&run).unwrap();
        assert_eq!(s.len(), 2);
        assert_eq!(s[0].points, vec![[1.0, 2.0, 3.0], [4.0, 5.0, 0.0]]);
        assert_eq!((s[0].feather, s[0].flow, s[0].erase), (1.0, 0.0, false));
        assert_eq!((s[1].points.len(), s[1].feather, s[1].flow, s[1].erase), (1, 0.2, 0.8, true));
        assert!(parse(&[]).unwrap().is_empty());
        assert!(parse(&[0.0, 0.0, 1.0, 0.0]).is_err(), "no points");
        assert!(parse(&[1.5, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0]).is_err(), "a fraction of a point");
        assert!(parse(&[401.0, 0.0, 1.0, 0.0]).is_err(), "past the cap");
        assert!(parse(&[1.0, 0.0, 1.0, 0.5, 0.0, 0.0, 1.0]).is_err(), "the flags are whole");
        assert!(parse(&[1.0, 0.0, 1.0, 4.0, 0.0, 0.0, 1.0]).is_err(), "the flags are 0 to 3");
        assert!(parse(&[1.0, 0.0, 1.0, -1.0, 0.0, 0.0, 1.0]).is_err());
        let flagged = parse(&[1.0, 0.0, 1.0, 2.0, 0.0, 0.0, 1.0, 1.0, 0.0, 1.0, 3.0, 0.0, 0.0, 1.0]).unwrap();
        assert_eq!((flagged[0].erase, flagged[0].edges), (false, true));
        assert_eq!((flagged[1].erase, flagged[1].edges), (true, true));
        assert_eq!((s[0].edges, s[1].edges), (false, false), "before edges: 0 and 1 follow none");
        assert!(parse(&[2.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0]).is_err(), "cut short");
        assert!(parse(&[1.0, 0.0, 1.0, 0.0, 0.0, 0.0]).is_err(), "cut short in a point");
        assert!(parse(&[1.0, 0.0, 1.0]).is_err(), "cut short in the header");
        assert!(parse(&[1.0, 0.0, 1.0, 0.0, f32::NAN, 0.0, 1.0]).is_err());
        let far = parse(&[1.0, 0.0, 1.0, 0.0, 1e9, -1e9, 1e9]).unwrap();
        assert_eq!(far[0].points[0], [COORDINATE_LIMIT, -COORDINATE_LIMIT, COORDINATE_LIMIT]);
    }
}
