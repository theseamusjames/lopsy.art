//! A photo's frame geometry as numbers, with no pixels and no GPU: the
//! perspective (keystone) and Straighten that make the layer a photo editor
//! shows, the homography the lens pass resamples with (`toSource`), the
//! rectangle of the frame that stays filled afterwards, and the crop the
//! document is. The one copy: Photonamous' TypeScript calls these through
//! the host (`engine/hosts/wasm/src/api/photo.rs`), and the engine's photo
//! module (`engine/src/photo/`) uses them to make the layer.
//!
//! The spaces, as in `lens`: S, the oriented photo, where a recipe stores
//! the values (as it stores the crop), so a later Rotate or Flip turns the
//! picture with its correction; F, framed, S after Rotate and Flip; Q,
//! squared, F after perspective, in the same pixel box; T, Q turned by
//! Straighten's angle about the box's centre (degrees, clockwise on
//! screen, y down), what the layer holds. Positions are continuous pixel
//! coordinates (pixel i's centre is i + 0.5).
//!
//! The model. In F, a position p is taken about the box's centre c and over
//! its half-diagonal R (a quarter turn keeps both): u = (p − c) / R. The
//! stored values give a tilt gS = (G_MAX / 100) · (−horizontal, vertical),
//! and in F g = A · gS, A the framing's linear part on centred coordinates
//! (a signed permutation, so it moves g as it moves a point). Then
//!
//! ```text
//!   F → Q:  u' = M u / (1 + g·u),   M = I + (s − 1) ĝ ĝᵀ,
//!   Q → F:  w = M⁻¹ u',  u = w / (1 − g·w),   M⁻¹ = I + (1/s − 1) ĝ ĝᵀ,
//! ```
//!
//! with s = sqrt(1 + f² |g|²) and f = focal / FOCAL_UNIT, the 35 mm
//! equivalent focal length in half-diagonals: the picture a camera of that
//! focal length would have taken turned back by a tilt whose tangent is
//! f·|g| about the axis across g, the centre kept in place and the scale
//! across the tilt kept. The line g·u = −1 is the horizon the tilt sends to
//! infinity; the frame's corners are at |u| = 1 and |g| ≤ G_MAX·√2 < 1, so
//! the whole frame stays on the near side of it.
//!
//! Positive Vertical widens the top of the picture; positive Horizontal
//! widens the right.
//!
//! The arithmetic follows the order the TypeScript it replaced used, so the
//! numbers are the same to the last bit where the platform's trigonometry
//! is (wasm's `libm` and V8's are both fdlibm).

/// Millimetres: the focal length a perspective without one is taken at.
pub const DEFAULT_FOCAL: f64 = 28.0;
pub const FOCAL_MIN: f64 = 14.0;
pub const FOCAL_MAX: f64 = 200.0;
/// The tilt, in 1/half-diagonal, that a slider at 100 asks for.
pub const G_MAX: f64 = 0.4;
/// Smallest crop side, as a share of the image side.
pub const MIN_CROP: f64 = 0.02;
/// Pixels each end of the kept rectangle's shorter side gives up inside the
/// corrected picture ([`inner_rect`]).
pub const INNER_INSET: f64 = 2.0;

/// Millimetres: the half-diagonal of the 35 mm frame, which a focal length
/// is measured against.
pub fn focal_unit() -> f64 {
    36f64.hypot(24.0) / 2.0
}

/// Row-major 3 × 3, as `lens::LensSettings::to_source`.
pub type Homography = [f64; 9];

const IDENTITY: Homography = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];

/// A rectangle as shares of the frame (0..1 each way), framed-normalized.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct NormRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

pub const FULL_RECT: NormRect = NormRect { x: 0.0, y: 0.0, width: 1.0, height: 1.0 };

/// A rectangle in whole pixels; `x` and `y` may be negative (a turned
/// picture reaches past the frame's box).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PixelRect {
    pub x: i64,
    pub y: i64,
    pub width: i64,
    pub height: i64,
}

impl PixelRect {
    /// The smallest rectangle holding both.
    pub fn union(&self, other: &PixelRect) -> PixelRect {
        let x = self.x.min(other.x);
        let y = self.y.min(other.y);
        PixelRect {
            x,
            y,
            width: (self.x + self.width).max(other.x + other.width) - x,
            height: (self.y + self.height).max(other.y + other.height) - y,
        }
    }
}

/// Rotate and Flip: quarter turns clockwise (0, 90, 180 or 270), then a
/// mirror across.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Framing {
    pub rotate: u16,
    pub flip_h: bool,
}

/// A recipe's perspective values: on S when stored.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Perspective {
    /// −100..100: positive widens the top.
    pub vertical: f64,
    /// −100..100: positive widens the right.
    pub horizontal: f64,
    /// 35 mm-equivalent focal length, mm.
    pub focal: f64,
}

/// The tilt in F: g in 1/half-diagonal, and the stretch s along it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Tilt {
    pub gx: f64,
    pub gy: f64,
    pub s: f64,
}

/// `Math.round`'s rounding: to the nearest whole number, halves up.
fn js_round(v: f64) -> f64 {
    let f = v.floor();
    if v - f >= 0.5 {
        f + 1.0
    } else {
        f
    }
}

fn slider(v: f64) -> f64 {
    if v.is_finite() {
        v.clamp(-100.0, 100.0)
    } else {
        0.0
    }
}

fn focal_of(v: f64) -> f64 {
    if v.is_finite() {
        v.clamp(FOCAL_MIN, FOCAL_MAX)
    } else {
        DEFAULT_FOCAL
    }
}

/// Negation that gives 0, not −0, so a value that does not move stays equal to itself.
fn neg(v: f64) -> f64 {
    if v == 0.0 {
        0.0
    } else {
        -v
    }
}

/// A centred vector from S into F: the quarter turns clockwise, then the
/// mirror. Only swaps and negations, so the numbers stay exact.
fn frame_vector(framing: Framing, x: f64, y: f64) -> (f64, f64) {
    let v = match framing.rotate {
        90 => (neg(y), x),
        180 => (neg(x), neg(y)),
        270 => (y, neg(x)),
        _ => (x, y),
    };
    if framing.flip_h {
        (neg(v.0), v.1)
    } else {
        v
    }
}

/// The tilt in F for stored values and a framing, the values kept to their
/// ranges (a value that is not a number reads as its default); `None` when
/// the perspective is the identity.
pub fn tilt_of(p: Perspective, framing: Framing) -> Option<Tilt> {
    let vertical = slider(p.vertical);
    let horizontal = slider(p.horizontal);
    if vertical == 0.0 && horizontal == 0.0 {
        return None;
    }
    let (x, y) = frame_vector(framing, neg(horizontal), vertical);
    let gx = (G_MAX / 100.0) * x;
    let gy = (G_MAX / 100.0) * y;
    let f = focal_of(p.focal) / focal_unit();
    Some(Tilt { gx, gy, s: (1.0 + f * f * (gx * gx + gy * gy)).sqrt() })
}

/// `a` after `b`.
fn multiply(a: &Homography, b: &Homography) -> Homography {
    let [a0, a1, a2, a3, a4, a5, a6, a7, a8] = *a;
    let [b0, b1, b2, b3, b4, b5, b6, b7, b8] = *b;
    [
        a0 * b0 + a1 * b3 + a2 * b6,
        a0 * b1 + a1 * b4 + a2 * b7,
        a0 * b2 + a1 * b5 + a2 * b8,
        a3 * b0 + a4 * b3 + a5 * b6,
        a3 * b1 + a4 * b4 + a5 * b7,
        a3 * b2 + a4 * b5 + a5 * b8,
        a6 * b0 + a7 * b3 + a8 * b6,
        a6 * b1 + a7 * b4 + a8 * b7,
        a6 * b2 + a7 * b5 + a8 * b8,
    ]
}

/// Scaled so the last entry is 1: w is then 1 at the destination's origin.
fn normalized(m: &Homography) -> Homography {
    m.map(|v| v / m[8])
}

/// A homography applied to a point; `None` where w ≤ 0, a point behind the horizon.
pub fn apply_homography(m: &Homography, x: f64, y: f64) -> Option<(f64, f64)> {
    let w = m[6] * x + m[7] * y + m[8];
    if !(w > 0.0) {
        return None;
    }
    Some(((m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w))
}

/// The centred, normalized model taken to pixels: N⁻¹ · m · N, N the pixel → u map.
fn in_pixels(m: &Homography, width: f64, height: f64) -> Homography {
    let r = width.hypot(height) / 2.0;
    let cx = width / 2.0;
    let cy = height / 2.0;
    let to_unit: Homography = [1.0 / r, 0.0, -cx / r, 0.0, 1.0 / r, -cy / r, 0.0, 0.0, 1.0];
    let from_unit: Homography = [r, 0.0, cx, 0.0, r, cy, 0.0, 0.0, 1.0];
    multiply(&from_unit, &multiply(m, &to_unit))
}

/// I + (k − 1) ĝ ĝᵀ as [m00, m01, m11] (it is symmetric).
fn stretch(tilt: Tilt, k: f64) -> [f64; 3] {
    let len = tilt.gx.hypot(tilt.gy);
    let x = tilt.gx / len;
    let y = tilt.gy / len;
    [1.0 + (k - 1.0) * x * x, (k - 1.0) * x * y, 1.0 + (k - 1.0) * y * y]
}

/// F pixels to Q pixels: the correction as it moves the picture.
pub fn perspective_forward(tilt: Option<Tilt>, width: f64, height: f64) -> Homography {
    let Some(tilt) = tilt else { return IDENTITY };
    let [a, b, d] = stretch(tilt, tilt.s);
    in_pixels(&[a, b, 0.0, b, d, 0.0, tilt.gx, tilt.gy, 1.0], width, height)
}

/// Q pixels to F pixels: where a corrected pixel comes from.
pub fn perspective_inverse(tilt: Option<Tilt>, width: f64, height: f64) -> Homography {
    let Some(tilt) = tilt else { return IDENTITY };
    let [a, b, d] = stretch(tilt, 1.0 / tilt.s);
    // −gᵀ M⁻¹ is −gᵀ / s, since g is M's own direction.
    in_pixels(&[a, b, 0.0, b, d, 0.0, -tilt.gx / tilt.s, -tilt.gy / tilt.s, 1.0], width, height)
}

/// Straighten as the layer is turned (`inverse_rotation(angle)` about the
/// framed image's centre, source = centre + M · (destination − centre)), as
/// a row-major homography: T pixels to Q pixels, the identity at 0°.
pub fn straighten_to_source(angle: f64, width: f64, height: f64) -> Homography {
    if angle == 0.0 {
        return IDENTITY;
    }
    let t = (angle * std::f64::consts::PI) / 180.0;
    let c = t.cos();
    let s = t.sin();
    let cx = width / 2.0;
    let cy = height / 2.0;
    [c, s, cx - c * cx - s * cy, -s, c, cy + s * cx - c * cy, 0.0, 0.0, 1.0]
}

/// Its inverse: Q pixels to T pixels, the turn by `angle` clockwise about the centre.
fn straighten_from_source(angle: f64, width: f64, height: f64) -> Homography {
    if angle == 0.0 {
        return IDENTITY;
    }
    let t = (angle * std::f64::consts::PI) / 180.0;
    let c = t.cos();
    let s = t.sin();
    let cx = width / 2.0;
    let cy = height / 2.0;
    [c, -s, cx - c * cx + s * cy, s, c, cy - s * cx - c * cy, 0.0, 0.0, 1.0]
}

/// T pixels to F pixels, the lens pass's `toSource`: the turn undone, then
/// the perspective. With no tilt it is Straighten's turn alone. With one it
/// is scaled so the last entry is 1; w is positive over the whole box (see
/// the module's header), so that scale never flips a sign, and the lens
/// pass's w > 0 at the origin holds.
pub fn geometry_to_source(tilt: Option<Tilt>, angle: f64, width: f64, height: f64) -> Homography {
    if tilt.is_none() {
        return straighten_to_source(angle, width, height);
    }
    normalized(&multiply(&perspective_inverse(tilt, width, height), &straighten_to_source(angle, width, height)))
}

/// F pixels to T pixels, the inverse of [`geometry_to_source`]: for drawing what follows the picture.
pub fn geometry_from_source(tilt: Option<Tilt>, angle: f64, width: f64, height: f64) -> Homography {
    if tilt.is_none() {
        return straighten_from_source(angle, width, height);
    }
    normalized(&multiply(&straighten_from_source(angle, width, height), &perspective_forward(tilt, width, height)))
}

/// The inverse of a turn by `angle` (clockwise on screen, y down), as the
/// column-major 3 × 3 the affine layer transform takes.
pub fn inverse_rotation(angle: f64) -> [f32; 9] {
    let t = (angle * std::f64::consts::PI) / 180.0;
    let c = t.cos() as f32;
    let s = t.sin() as f32;
    [c, -s, 0.0, s, c, 0.0, 0.0, 0.0, 1.0]
}

/// The pixel rect a `width`×`height` image covers once turned by `angle`
/// about its centre.
pub fn rotated_bounds(width: f64, height: f64, angle: f64) -> PixelRect {
    let t = (angle.abs() * std::f64::consts::PI) / 180.0;
    // Rounded first, so cos(90°) is 0 and not 6e-17.
    let tidy = |v: f64| js_round(v * 1e6) / 1e6;
    let w = tidy(width * t.cos() + height * t.sin());
    let h = tidy(width * t.sin() + height * t.cos());
    let x = (width / 2.0 - w / 2.0).floor();
    let y = (height / 2.0 - h / 2.0).floor();
    PixelRect {
        x: x as i64,
        y: y as i64,
        width: ((width / 2.0 + w / 2.0).ceil() - x) as i64,
        height: ((height / 2.0 + h / 2.0).ceil() - y) as i64,
    }
}

/// The largest rectangle of the frame's own aspect, centred, that fits
/// inside a `width`×`height` image turned by `angle` about its centre: the
/// share of each side it keeps (1 at 0°).
pub fn inscribed_scale(width: f64, height: f64, angle: f64) -> f64 {
    let t = (angle.abs() * std::f64::consts::PI) / 180.0;
    if t == 0.0 || width <= 0.0 || height <= 0.0 {
        return 1.0;
    }
    let c = t.cos();
    let s = t.sin();
    (width / (width * c + height * s)).min(height / (width * s + height * c))
}

/// `base` kept inside `inner`; `inner` itself when what is left is under
/// MIN_CROP on a side.
fn kept_inside(base: NormRect, inner: NormRect) -> NormRect {
    let x0 = base.x.max(inner.x);
    let y0 = base.y.max(inner.y);
    let x1 = (base.x + base.width).min(inner.x + inner.width);
    let y1 = (base.y + base.height).min(inner.y + inner.height);
    if x1 - x0 < MIN_CROP || y1 - y0 < MIN_CROP {
        return inner;
    }
    NormRect { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/// The crop shown for a straightened photo, framed-normalized: the user's
/// crop (or the whole frame) kept inside the largest upright rectangle the
/// turned image fills.
pub fn straightened_crop(rect: Option<NormRect>, angle: f64, width: f64, height: f64) -> Option<NormRect> {
    let k = inscribed_scale(width, height, angle);
    if k >= 1.0 {
        return rect;
    }
    let inner = NormRect { x: (1.0 - k) / 2.0, y: (1.0 - k) / 2.0, width: k, height: k };
    Some(kept_inside(rect.unwrap_or(FULL_RECT), inner))
}

/// Whether a crop leaves the whole image.
pub fn is_full_crop(rect: Option<NormRect>) -> bool {
    let Some(rect) = rect else { return true };
    let e = 1e-6;
    rect.x <= e && rect.y <= e && rect.width >= 1.0 - e && rect.height >= 1.0 - e
}

/// Whole pixels of a framed-space crop on a `width`×`height` image.
pub fn crop_pixels(rect: NormRect, width: f64, height: f64) -> PixelRect {
    let x = (width - 1.0).min(0f64.max(js_round(rect.x * width)));
    let y = (height - 1.0).min(0f64.max(js_round(rect.y * height)));
    let right = width.min((x + 1.0).max(js_round((rect.x + rect.width) * width)));
    let bottom = height.min((y + 1.0).max(js_round((rect.y + rect.height) * height)));
    PixelRect { x: x as i64, y: y as i64, width: (right - x) as i64, height: (bottom - y) as i64 }
}

// ---- the frame afterwards ----------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

/// Sutherland–Hodgman against the box [0, width] × [0, height]; a crossing
/// lands exactly on the box's edge.
fn clip_to_box(polygon: &[Point], width: f64, height: f64) -> Vec<Point> {
    // (is the x axis, at, side)
    let sides = [(true, 0.0, 1.0), (true, width, -1.0), (false, 0.0, 1.0), (false, height, -1.0)];
    let mut out: Vec<Point> = polygon.to_vec();
    for (is_x, at, side) in sides {
        let input = std::mem::take(&mut out);
        let coord = |p: &Point| if is_x { p.x } else { p.y };
        for (i, p) in input.iter().enumerate() {
            let q = input[(i + 1) % input.len()];
            let dp = side * (coord(p) - at);
            let dq = side * (coord(&q) - at);
            if dp >= 0.0 {
                out.push(*p);
            }
            if (dp >= 0.0) != (dq >= 0.0) {
                let t = dp / (dp - dq);
                let mut cross = Point { x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y) };
                if is_x {
                    cross.x = at;
                } else {
                    cross.y = at;
                }
                out.push(cross);
            }
        }
        if out.is_empty() {
            break;
        }
    }
    out
}

/// The part of the frame the corrected picture covers, in pixels of a
/// `width`×`height` frame: the frame's corners taken from F to T, a convex
/// quadrilateral, clipped to the box. Empty when nothing is left.
pub fn picture_outline(tilt: Option<Tilt>, angle: f64, width: f64, height: f64) -> Vec<Point> {
    if !(width > 0.0 && height > 0.0) {
        return Vec::new();
    }
    let m = geometry_from_source(tilt, angle, width, height);
    let mut corners = Vec::with_capacity(4);
    for (x, y) in [(0.0, 0.0), (width, 0.0), (width, height), (0.0, height)] {
        let Some((px, py)) = apply_homography(&m, x, y) else { return Vec::new() };
        corners.push(Point { x: px, y: py });
    }
    clip_to_box(&corners, width, height)
}

/// One constraint of the rectangle's linear program: a · (centre x, centre y, k) ≥ d.
#[derive(Clone, Copy)]
struct Constraint {
    a: [f64; 3],
    d: f64,
}

/// The constraints that keep a rectangle centred at (x, y) with sides
/// (k·width, k·height) inside a convex polygon: for each edge, with n its
/// unit inward normal, the corner deepest against it stays on the inner
/// side. The box's own sides are added so the program is bounded whatever
/// the polygon.
fn rect_constraints(polygon: &[Point], width: f64, height: f64) -> Vec<Constraint> {
    let half = |nx: f64, ny: f64| -(nx.abs() * width + ny.abs() * height) / 2.0;
    let mut out = vec![
        Constraint { a: [1.0, 0.0, half(1.0, 0.0)], d: 0.0 },
        Constraint { a: [-1.0, 0.0, half(1.0, 0.0)], d: -width },
        Constraint { a: [0.0, 1.0, half(0.0, 1.0)], d: 0.0 },
        Constraint { a: [0.0, -1.0, half(0.0, 1.0)], d: -height },
    ];
    let mut area = 0.0;
    for (i, p) in polygon.iter().enumerate() {
        let q = polygon[(i + 1) % polygon.len()];
        area += p.x * q.y - q.x * p.y;
    }
    let orient = if area > 0.0 {
        1.0
    } else if area < 0.0 {
        -1.0
    } else {
        0.0
    };
    for (i, p) in polygon.iter().enumerate() {
        let q = polygon[(i + 1) % polygon.len()];
        let len = (q.x - p.x).hypot(q.y - p.y);
        if len < 1e-9 * width.max(height) {
            continue;
        }
        let nx = (orient * -(q.y - p.y)) / len;
        let ny = (orient * (q.x - p.x)) / len;
        out.push(Constraint { a: [nx, ny, half(nx, ny)], d: nx * p.x + ny * p.y });
    }
    out
}

fn det3(r0: [f64; 3], r1: [f64; 3], r2: [f64; 3]) -> f64 {
    let [a, b, c] = r0;
    let [d, e, f] = r1;
    let [g, h, i] = r2;
    a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
}

fn norm3(v: [f64; 3]) -> f64 {
    // As `Math.hypot(a, b, c)`.
    (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt()
}

/// Where three constraints meet, by Cramer's rule; `None` when they do not meet in one point.
fn meet(p: Constraint, q: Constraint, r: Constraint) -> Option<[f64; 3]> {
    let det = det3(p.a, q.a, r.a);
    let scale = norm3(p.a) * norm3(q.a) * norm3(r.a);
    if !(det.abs() > 1e-12 * scale) {
        return None;
    }
    let column = |c: Constraint, k: usize| {
        let mut row = c.a;
        row[k] = c.d;
        row
    };
    let solve = |k: usize| det3(column(p, k), column(q, k), column(r, k)) / det;
    Some([solve(0), solve(1), solve(2)])
}

/// The largest rectangle of the frame's own pixel aspect inside a convex
/// polygon (pixels of a `width`×`height` frame), framed-normalized, or
/// `None` when the polygon holds none. A linear program in (centre x,
/// centre y, k) of a dozen constraints at most, solved exactly by trying
/// where every three of them meet and keeping the largest k that breaks
/// none. When the best is not one point (the rectangle could slide), the
/// mean of the best corners is taken: inside by convexity, and the same
/// answer mirrored for a mirrored polygon.
pub fn largest_rect_in(polygon: &[Point], width: f64, height: f64) -> Option<NormRect> {
    if polygon.len() < 3 || !(width > 0.0 && height > 0.0) {
        return None;
    }
    let constraints = rect_constraints(polygon, width, height);
    let scale = width.max(height);
    let mut vertices: Vec<[f64; 3]> = Vec::new();
    for i in 0..constraints.len() {
        for j in i + 1..constraints.len() {
            for l in j + 1..constraints.len() {
                let Some(v) = meet(constraints[i], constraints[j], constraints[l]) else { continue };
                let is_feasible = constraints.iter().all(|c| c.a[0] * v[0] + c.a[1] * v[1] + c.a[2] * v[2] >= c.d - 1e-9 * scale);
                if is_feasible {
                    vertices.push(v);
                }
            }
        }
    }
    let best = vertices.iter().map(|v| v[2]).fold(f64::NEG_INFINITY, f64::max);
    if !(best > 0.0) {
        return None;
    }
    let mut ties: Vec<[f64; 3]> = Vec::new();
    for v in &vertices {
        if v[2] < best - 1e-9 {
            continue;
        }
        // The same corner is found by every three of the constraints through it: count it once.
        let is_seen = ties.iter().any(|t| (t[0] - v[0]).abs() < 1e-6 * scale && (t[1] - v[1]).abs() < 1e-6 * scale);
        if !is_seen {
            ties.push(*v);
        }
    }
    let n = ties.len() as f64;
    let mean = |k: usize| ties.iter().fold(0.0, |sum, v| sum + v[k]) / n;
    let k = mean(2);
    Some(NormRect { x: mean(0) / width - k / 2.0, y: mean(1) / height - k / 2.0, width: k, height: k })
}

/// A centred rectangle of MIN_CROP a side: what is kept when the geometry leaves nothing usable.
const DEGENERATE: NormRect = NormRect { x: (1.0 - MIN_CROP) / 2.0, y: (1.0 - MIN_CROP) / 2.0, width: MIN_CROP, height: MIN_CROP };

/// The largest rectangle of the frame's aspect that the corrected picture
/// fills, framed-normalized, made smaller so that each side gives up at
/// least `INNER_INSET` pixels of a `width`×`height` frame: after
/// [`crop_pixels`] rounds its edges (half a pixel either way), every kept
/// pixel still maps inside the source over its whole square, not only at
/// its centre (the lens pass reads a reduced pixel at several places within
/// its square). The shorter side gives up exactly that many pixels at each
/// end and the longer the same share, so the aspect stays the frame's.
pub fn inner_rect(tilt: Tilt, angle: f64, width: f64, height: f64) -> NormRect {
    let Some(largest) = largest_rect_in(&picture_outline(Some(tilt), angle, width, height), width, height) else {
        return DEGENERATE;
    };
    let k = largest.width - (2.0 * INNER_INSET) / width.min(height);
    if !(k >= MIN_CROP) {
        return DEGENERATE;
    }
    let cx = largest.x + largest.width / 2.0;
    let cy = largest.y + largest.height / 2.0;
    NormRect { x: cx - k / 2.0, y: cy - k / 2.0, width: k, height: k }
}

/// The crop shown for a photo with this geometry, framed-normalized: the
/// user's crop, or the whole frame, kept inside what the turned and
/// corrected picture fills ([`straightened_crop`] with no tilt,
/// [`inner_rect`] with one); `None` for the whole frame untouched.
pub fn geometry_crop(rect: Option<NormRect>, tilt: Option<Tilt>, angle: f64, width: f64, height: f64) -> Option<NormRect> {
    let Some(tilt) = tilt else { return straightened_crop(rect, angle, width, height) };
    Some(kept_inside(rect.unwrap_or(FULL_RECT), inner_rect(tilt, angle, width, height)))
}

/// The document a framed `width`×`height` image makes, in its pixels: the
/// geometry's crop ([`geometry_crop`]) in whole pixels, or the whole frame.
pub fn geometry_crop_pixels(rect: Option<NormRect>, tilt: Option<Tilt>, angle: f64, width: f64, height: f64) -> PixelRect {
    match geometry_crop(rect, tilt, angle, width, height) {
        Some(crop) if !is_full_crop(Some(crop)) => crop_pixels(crop, width, height),
        _ => PixelRect { x: 0, y: 0, width: width as i64, height: height as i64 },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const W: f64 = 600.0;
    const H: f64 = 400.0;

    fn tilt(vertical: f64, horizontal: f64) -> Tilt {
        tilt_of(Perspective { vertical, horizontal, focal: DEFAULT_FOCAL }, Framing::default()).unwrap()
    }

    fn close(a: f64, b: f64, eps: f64) -> bool {
        (a - b).abs() <= eps
    }

    #[test]
    fn the_identity_at_zero() {
        assert_eq!(tilt_of(Perspective { vertical: 0.0, horizontal: 0.0, focal: 50.0 }, Framing::default()), None);
        assert_eq!(geometry_to_source(None, 0.0, W, H), IDENTITY);
        assert_eq!(geometry_crop(None, None, 0.0, W, H), None);
        assert_eq!(geometry_crop_pixels(None, None, 0.0, W, H), PixelRect { x: 0, y: 0, width: 600, height: 400 });
    }

    #[test]
    fn values_are_kept_to_their_ranges() {
        let a = tilt_of(Perspective { vertical: 250.0, horizontal: f64::NAN, focal: 1.0 }, Framing::default()).unwrap();
        let b = tilt_of(Perspective { vertical: 100.0, horizontal: 0.0, focal: FOCAL_MIN }, Framing::default()).unwrap();
        assert_eq!(a, b);
        assert!(close(a.gy, G_MAX, 1e-15) && a.gx == 0.0);
    }

    #[test]
    fn the_framing_moves_the_tilt_with_the_picture() {
        let p = Perspective { vertical: 30.0, horizontal: 10.0, focal: 35.0 };
        let none = tilt_of(p, Framing::default()).unwrap();
        let quarter = tilt_of(p, Framing { rotate: 90, flip_h: false }).unwrap();
        assert_eq!((quarter.gx, quarter.gy), (neg(none.gy), none.gx));
        let flipped = tilt_of(p, Framing { rotate: 0, flip_h: true }).unwrap();
        assert_eq!((flipped.gx, flipped.gy), (neg(none.gx), none.gy));
        assert_eq!(quarter.s, none.s);
    }

    #[test]
    fn to_and_from_source_undo_each_other() {
        for (t, angle) in [(None, 7.5), (Some(tilt(40.0, -25.0)), 0.0), (Some(tilt(-60.0, 30.0)), -12.0)] {
            let to = geometry_to_source(t, angle, W, H);
            let from = geometry_from_source(t, angle, W, H);
            for (x, y) in [(0.0, 0.0), (W, 0.0), (123.0, 321.0), (W / 2.0, H / 2.0)] {
                let (fx, fy) = apply_homography(&from, x, y).unwrap();
                let (bx, by) = apply_homography(&to, fx, fy).unwrap();
                assert!(close(bx, x, 1e-9) && close(by, y, 1e-9), "{t:?} {angle}: ({x}, {y}) → ({bx}, {by})");
            }
        }
    }

    #[test]
    fn the_centre_stays_put_and_the_turn_follows_the_perspective() {
        let t = tilt(50.0, 0.0);
        let (cx, cy) = apply_homography(&perspective_forward(Some(t), W, H), W / 2.0, H / 2.0).unwrap();
        assert!(close(cx, W / 2.0, 1e-9) && close(cy, H / 2.0, 1e-9));
        // A positive Vertical widens the top: a point near the top left goes further left.
        let (x, _) = apply_homography(&perspective_forward(Some(t), W, H), 50.0, 10.0).unwrap();
        assert!(x < 50.0);
        // Straighten alone is the turn about the centre that the lens pass undoes.
        let m = geometry_to_source(None, 90.0, 100.0, 100.0);
        let (x, y) = apply_homography(&m, 100.0, 50.0).unwrap();
        assert!(close(x, 50.0, 1e-9) && close(y, 0.0, 1e-9), "({x}, {y})");
    }

    #[test]
    fn rounds_as_math_round_does() {
        assert_eq!(js_round(2.5), 3.0);
        assert_eq!(js_round(-2.5), -2.0);
        assert_eq!(js_round(0.49999999999999994), 0.0);
        assert_eq!(crop_pixels(NormRect { x: 0.25, y: 0.5, width: 0.5, height: 0.25 }, 10.0, 4.0), PixelRect { x: 3, y: 2, width: 5, height: 1 });
        // At least one pixel, inside the image.
        assert_eq!(crop_pixels(NormRect { x: 0.999, y: 0.0, width: 0.0001, height: 1.0 }, 10.0, 4.0), PixelRect { x: 9, y: 0, width: 1, height: 4 });
    }

    #[test]
    fn turned_bounds_and_the_inscribed_rectangle() {
        assert_eq!(rotated_bounds(100.0, 50.0, 0.0), PixelRect { x: 0, y: 0, width: 100, height: 50 });
        assert_eq!(rotated_bounds(100.0, 50.0, 90.0), PixelRect { x: 25, y: -25, width: 50, height: 100 });
        assert_eq!(inscribed_scale(W, H, 0.0), 1.0);
        let k = inscribed_scale(W, H, 10.0);
        assert!(k < 1.0 && k > 0.7);
        let crop = straightened_crop(None, 10.0, W, H).unwrap();
        assert!(close(crop.width, k, 1e-15) && close(crop.x, (1.0 - k) / 2.0, 1e-15));
        // A user crop is kept inside it.
        let user = NormRect { x: 0.0, y: 0.0, width: 0.5, height: 0.5 };
        let kept = straightened_crop(Some(user), 10.0, W, H).unwrap();
        assert!(close(kept.x, crop.x, 1e-15) && close(kept.x + kept.width, 0.5, 1e-15));
    }

    #[test]
    fn the_inner_rectangle_has_the_frame_aspect_and_stays_in_the_picture() {
        for (t, angle) in [(tilt(60.0, 0.0), 0.0), (tilt(-40.0, 35.0), 6.0), (tilt(0.0, 100.0), -20.0)] {
            let r = inner_rect(t, angle, W, H);
            assert!(close(r.width, r.height, 1e-15), "{r:?}");
            let to = geometry_to_source(Some(t), angle, W, H);
            let px = crop_pixels(r, W, H);
            for (x, y) in [(px.x, px.y), (px.x + px.width, px.y), (px.x, px.y + px.height), (px.x + px.width, px.y + px.height)] {
                let (sx, sy) = apply_homography(&to, x as f64, y as f64).unwrap();
                assert!((-1e-6..=W + 1e-6).contains(&sx) && (-1e-6..=H + 1e-6).contains(&sy), "{t:?} {angle}: ({x}, {y}) → ({sx}, {sy})");
            }
        }
    }

    #[test]
    fn a_vertical_correction_is_centred_across() {
        let r = inner_rect(tilt(70.0, 0.0), 0.0, W, H);
        assert!(close(r.x + r.width / 2.0, 0.5, 1e-9), "{r:?}");
    }

    #[test]
    fn mirrored_values_mirror_the_rectangle() {
        let a = inner_rect(tilt(30.0, 40.0), 0.0, W, H);
        let b = inner_rect(tilt(30.0, -40.0), 0.0, W, H);
        assert!(close(a.x, 1.0 - b.x - b.width, 1e-9) && close(a.y, b.y, 1e-9), "{a:?} {b:?}");
    }

    #[test]
    fn nothing_usable_falls_back_to_a_small_centred_rectangle() {
        assert_eq!(inner_rect(tilt(50.0, 0.0), 0.0, 2.0, 2.0), DEGENERATE);
        assert_eq!(inner_rect(tilt(50.0, 0.0), 0.0, 0.0, 100.0), DEGENERATE);
        assert_eq!(largest_rect_in(&[], 100.0, 100.0), None);
    }

    #[test]
    fn the_crop_with_a_perspective() {
        let t = tilt(50.0, 0.0);
        let inner = inner_rect(t, 0.0, W, H);
        assert_eq!(geometry_crop(None, Some(t), 0.0, W, H), Some(kept_inside(FULL_RECT, inner)));
        let whole = geometry_crop(None, Some(t), 0.0, W, H).unwrap();
        assert!(close(whole.width, inner.width, 1e-12) && close(whole.y, inner.y, 1e-12));
        let user = NormRect { x: 0.0, y: 0.5, width: 1.0, height: 0.5 };
        let kept = geometry_crop(Some(user), Some(t), 0.0, W, H).unwrap();
        assert!(close(kept.y, 0.5, 1e-15) && close(kept.x, inner.x, 1e-15));
        let px = geometry_crop_pixels(Some(user), Some(t), 0.0, W, H);
        assert_eq!(px, crop_pixels(kept, W, H));
    }

    // Ported from Photonamous' crop.test.ts when the maths moved here.

    #[test]
    fn the_inscribed_rectangle_fits_inside_the_turned_image() {
        let (w, h) = (640.0, 480.0);
        assert!(inscribed_scale(w, h, -10.0) < inscribed_scale(w, h, 5.0));
        for deg in [3.0f64, 12.0, 30.0, -20.0] {
            let k = inscribed_scale(w, h, deg);
            let t = deg.to_radians();
            for (sx, sy) in [(1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0)] {
                let (x, y) = (sx * k * w / 2.0, sy * k * h / 2.0);
                let xr = x * t.cos() + y * t.sin();
                let yr = -x * t.sin() + y * t.cos();
                assert!(xr.abs() <= w / 2.0 + 1e-6 && yr.abs() <= h / 2.0 + 1e-6, "{deg}°");
            }
        }
        // A user crop inside the inscribed frame keeps what it can.
        let k = inscribed_scale(w, h, 10.0);
        let user = straightened_crop(Some(NormRect { x: 0.0, y: 0.4, width: 0.5, height: 0.2 }), 10.0, w, h).unwrap();
        assert!(close(user.x, (1.0 - k) / 2.0, 1e-12) && close(user.y, 0.4, 1e-12));
        assert_eq!(inverse_rotation(0.0).map(|v| v + 0.0), [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0]);
    }

    #[test]
    fn the_applied_crop_in_pixels() {
        let size = |r: Option<NormRect>, angle: f64, w: f64, h: f64| {
            let px = geometry_crop_pixels(r, None, angle, w, h);
            (px.width, px.height)
        };
        assert_eq!(size(Some(NormRect { x: 0.25, y: 0.25, width: 0.25, height: 0.25 }), 0.0, 7728.0, 5152.0), (1932, 1288));
        assert_eq!(size(None, 0.0, 7728.0, 5152.0), (7728, 5152));
        let k = inscribed_scale(6000.0, 4000.0, 10.0);
        let (whole, _) = size(None, 10.0, 6000.0, 4000.0);
        assert_eq!(whole, (js_round((1.0 + k) / 2.0 * 6000.0) - js_round((1.0 - k) / 2.0 * 6000.0)) as i64);
        // A small crop in the middle is inside the inscribed frame: kept as it is.
        assert_eq!(size(Some(NormRect { x: 0.4, y: 0.4, width: 0.2, height: 0.2 }), 10.0, 6000.0, 4000.0), (1200, 800));
    }
}
