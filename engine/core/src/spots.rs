//! Spot fixes: the CPU reference of the develop chain's spot stage
//! (`engine/src/develop/spots.rs`, `develop/spot.wgsl`; change them
//! together), and the automatic choice of a spot's source.
//!
//! **A spot** is a shape (a circle, or a brushed stroke of one radius) in
//! whole-document pixels, a source offset (whole pixels), an opacity and a
//! feather (0..1, a share of the radius), and a mode. Its coverage at a
//! pixel's centre `p`, with `d` the distance from `p` to the shape's centre
//! (a circle) or its stroke (a brushed shape), radius `r`:
//!
//! ```text
//! e0    = max(0, min(r·(1 − feather), r − 1))     (at least a one-pixel edge)
//! alpha = opacity · (1 − smoothstep(e0, r, d))
//! ```
//!
//! **Clone** puts `I(p + o)` there: the image before any spot, `o` away.
//! **Heal** puts `I(p + o) + D(p)`, where `D` carries the difference between
//! the place and its source at the shape's surroundings into it smoothly:
//! the boundary samples `b_k` lie on a ring `RING · r + RING_GAP` pixels
//! out from the shape (64 on a circle; on a brushed shape, up to 128 of the
//! points of that distance round its stroke), each at a pixel's centre, and
//!
//! ```text
//! D(p) = Σ w_k · (I(b_k) − I(b_k + o)) / Σ w_k,   w_k = 1 / (|p − b_k|² + 0.25)
//! ```
//!
//! On a circle these weights are its Poisson kernel's, so `D` is the
//! harmonic (membrane) interpolation of the ring's differences: the
//! seamless clone of Pérez et al. with the source's own gradients, solved
//! in closed form. On a brushed shape, which has no closed form, the same
//! weights (Shepard's) are faded to 0 at `WINDOW` ring radii, `w_k ·= (1 −
//! |p − b_k| / window)²`, so a long stroke is healed from the surroundings
//! near each part of it and a tile need not read the whole stroke's ring. Every read is one pixel, clamped to the whole picture.
//! The spots lay over the image in order, each `mix(current, value,
//! alpha)` with the value read from the image before any spot, so a
//! spot's source never takes another spot's fix and a tile reads only
//! pixels within reach of what it keeps (`reach`).
//!
//! **Wire format** ([`parse_spots`]): a run of spots, each `[kind, mode,
//! opacity, feather, dx, dy, radius, n]` then `n × [x, y]`: kind 0 a
//! circle (n = 1, its centre), 1 a brushed shape (its stroke's points);
//! mode 0 clone, 1 heal.

use crate::tile::Region;

/// The most spots the stage takes.
pub const MAX_SPOTS: usize = 200;
/// Floats before a spot's points.
pub const HEADER: usize = 8;
/// The most points a brushed spot takes; it is simplified to `GPU_POINTS`.
pub const MAX_POINTS: usize = 400;
/// The points a brushed spot's stroke is drawn with (the shader's array).
pub const GPU_POINTS: usize = 64;
/// Boundary samples a heal reads at most (the shader's array): a brushed shape's.
pub const SAMPLES: usize = 128;
/// A circle's boundary samples.
pub const CIRCLE_SAMPLES: usize = 64;
/// How far a brushed shape's heal reads its boundary samples, in ring radii: each
/// sample's weight fades to 0 there, so a pixel never reads further, however long the stroke.
pub const WINDOW: f32 = 4.0;
/// How far out the boundary ring is: `RING · r + RING_GAP` pixels from the shape.
pub const RING: f32 = 1.25;
pub const RING_GAP: f32 = 2.0;
/// The narrowest and widest radius, in pixels.
pub const MIN_RADIUS: f32 = 0.5;
pub const MAX_RADIUS: f32 = 16384.0;
/// The largest magnitude of a coordinate or an offset, in pixels.
pub const COORDINATE_LIMIT: f32 = 1.0e7;

/// Clone copies the source; heal carries the surroundings' difference into it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SpotMode {
    Clone,
    Heal,
}

/// One spot, in whole-document pixels.
#[derive(Clone, Debug, PartialEq)]
pub struct Spot {
    pub mode: SpotMode,
    pub opacity: f32,
    pub feather: f32,
    /// The source's offset, whole pixels.
    pub offset: [i32; 2],
    pub radius: f32,
    /// A circle's centre (one point), or a brushed shape's stroke, at most `GPU_POINTS`.
    pub points: Vec<[f32; 2]>,
    /// Whether it is a circle.
    pub is_circle: bool,
}

/// The spots in `values` (the wire format), each clamped to its ranges and
/// a brushed shape simplified to `GPU_POINTS`. Fails, changing nothing,
/// on a malformed run: an unknown kind or mode, a count that does not
/// fit, a number that is not finite, or more than `MAX_SPOTS`.
pub fn parse_spots(values: &[f32]) -> Result<Vec<Spot>, String> {
    let mut out = Vec::new();
    let mut at = 0;
    while at < values.len() {
        if out.len() >= MAX_SPOTS {
            return Err(format!("At most {MAX_SPOTS} spots"));
        }
        let head = values.get(at..at + HEADER).ok_or("A spot's header is cut short")?;
        if head.iter().any(|v| !v.is_finite()) {
            return Err("A spot's values must be finite".to_string());
        }
        let kind = head[0];
        let is_circle = if kind == 0.0 {
            true
        } else if kind == 1.0 {
            false
        } else {
            return Err(format!("Unknown spot kind {kind}"));
        };
        let mode = if head[1] == 0.0 {
            SpotMode::Clone
        } else if head[1] == 1.0 {
            SpotMode::Heal
        } else {
            return Err(format!("Unknown spot mode {}", head[1]));
        };
        let n = head[7];
        if n < 1.0 || n.fract() != 0.0 || n > MAX_POINTS as f32 || (is_circle && n != 1.0) {
            return Err(format!("A spot cannot hold {n} points"));
        }
        let n = n as usize;
        let raw = values.get(at + HEADER..at + HEADER + 2 * n).ok_or("A spot's points are cut short")?;
        if raw.iter().any(|v| !v.is_finite()) {
            return Err("A spot's points must be finite".to_string());
        }
        let limit = |v: f32| v.clamp(-COORDINATE_LIMIT, COORDINATE_LIMIT);
        let points: Vec<[f32; 2]> = raw.chunks_exact(2).map(|p| [limit(p[0]), limit(p[1])]).collect();
        let radius = head[6].clamp(MIN_RADIUS, MAX_RADIUS);
        out.push(Spot {
            mode,
            opacity: head[2].clamp(0.0, 1.0),
            feather: head[3].clamp(0.0, 1.0),
            offset: [limit(head[4]).round() as i32, limit(head[5]).round() as i32],
            radius,
            points: if is_circle { points } else { simplify(&points, radius) },
            is_circle,
        });
        at += HEADER + 2 * n;
    }
    Ok(out)
}

/// A stroke kept to points at least a quarter radius apart (its ends
/// always kept), then to `GPU_POINTS` spread evenly along the list.
pub fn simplify(points: &[[f32; 2]], radius: f32) -> Vec<[f32; 2]> {
    let step = (radius * 0.25).max(0.5);
    let mut kept: Vec<[f32; 2]> = Vec::with_capacity(points.len());
    for (i, &p) in points.iter().enumerate() {
        let is_last = i + 1 == points.len();
        match kept.last() {
            Some(&q) if !is_last && dist(p, q) < step => {}
            _ => kept.push(p),
        }
    }
    if kept.len() <= GPU_POINTS {
        return kept;
    }
    let last = kept.len() - 1;
    (0..GPU_POINTS).map(|i| kept[i * last / (GPU_POINTS - 1)]).collect()
}

fn dist(a: [f32; 2], b: [f32; 2]) -> f32 {
    ((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1])).sqrt()
}

fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// The distance from `p` to the segment `a` → `b` (`develop/spot.wgsl`'s `segmentDistance`).
pub fn segment_distance(a: [f32; 2], b: [f32; 2], p: [f32; 2]) -> f32 {
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let len2 = dx * dx + dy * dy;
    let (qx, qy) = (p[0] - a[0], p[1] - a[1]);
    let t = if len2 > 0.0 { ((qx * dx + qy * dy) / len2).clamp(0.0, 1.0) } else { 0.0 };
    let (ex, ey) = (qx - t * dx, qy - t * dy);
    (ex * ex + ey * ey).sqrt()
}

impl Spot {
    /// The distance from `p` to the shape's centre line: its centre, or its stroke.
    pub fn distance(&self, p: [f32; 2]) -> f32 {
        let first = self.points[0];
        if self.points.len() == 1 {
            return segment_distance(first, first, p);
        }
        self.points.windows(2).map(|w| segment_distance(w[0], w[1], p)).fold(f32::INFINITY, f32::min)
    }

    /// Where the soft edge starts, pixels from the centre line.
    pub fn inner_edge(&self) -> f32 {
        (self.radius * (1.0 - self.feather)).min(self.radius - 1.0).max(0.0)
    }

    /// The share of the fix at `p`: opacity times the feathered shape.
    pub fn alpha(&self, p: [f32; 2]) -> f32 {
        self.opacity * (1.0 - smoothstep(self.inner_edge(), self.radius, self.distance(p)))
    }

    /// The ring's distance from the centre line.
    pub fn ring_radius(&self) -> f32 {
        self.radius * RING + RING_GAP
    }

    /// The pixels its fix covers, `[x0, y0, x1, y1)` in whole pixels.
    pub fn bounds(&self) -> [i64; 4] {
        self.points_bounds(self.radius + 1.0)
    }

    fn points_bounds(&self, pad: f32) -> [i64; 4] {
        let (mut x0, mut y0, mut x1, mut y1) = (f32::INFINITY, f32::INFINITY, f32::NEG_INFINITY, f32::NEG_INFINITY);
        for p in &self.points {
            x0 = x0.min(p[0]);
            y0 = y0.min(p[1]);
            x1 = x1.max(p[0]);
            y1 = y1.max(p[1]);
        }
        [(x0 - pad).floor() as i64, (y0 - pad).floor() as i64, (x1 + pad).ceil() as i64 + 1, (y1 + pad).ceil() as i64 + 1]
    }

    /// The boundary samples a heal reads, each at the centre of a whole
    /// picture's pixel (`whole` its size): a circle's ring, or the points of
    /// the ring round a brushed stroke, at most `SAMPLES`.
    pub fn samples(&self, whole: (u32, u32)) -> Vec<[f32; 2]> {
        let rb = self.ring_radius();
        let ring = |c: [f32; 2], count: usize| -> Vec<[f32; 2]> {
            (0..count)
                .map(|k| {
                    let a = std::f32::consts::TAU * k as f32 / count as f32;
                    [c[0] + rb * a.cos(), c[1] + rb * a.sin()]
                })
                .collect()
        };
        let mut candidates = if self.points.len() == 1 {
            ring(self.points[0], CIRCLE_SAMPLES)
        } else {
            let outer: Vec<[f32; 2]> =
                self.points.iter().flat_map(|&c| ring(c, 16)).filter(|&q| self.distance(q) >= rb * 0.999).collect();
            if outer.is_empty() { ring(self.points[0], CIRCLE_SAMPLES) } else { outer }
        };
        if candidates.len() > SAMPLES {
            let n = candidates.len();
            candidates = (0..SAMPLES).map(|i| candidates[i * n / SAMPLES]).collect();
        }
        let centre = |v: f32, side: u32| (v.floor() + 0.5).clamp(0.5, side as f32 - 0.5);
        candidates.into_iter().map(|q| [centre(q[0], whole.0), centre(q[1], whole.1)]).collect()
    }

    /// How far a brushed shape's heal reads its boundary samples from a
    /// pixel (`WINDOW` ring radii); 0 for a circle, whose heal reads its
    /// whole ring (the Poisson kernel's weights, not cut off).
    pub fn window(&self) -> f32 {
        if self.is_circle { 0.0 } else { WINDOW * self.ring_radius() }
    }

    /// How far from what a tile keeps it reads, in pixels: a circle's ring's
    /// extent, or a brushed shape's window, and its offset.
    pub fn reach(&self) -> u32 {
        let extent = if self.is_circle {
            let b = self.points_bounds(self.ring_radius() + 1.0);
            (b[2] - b[0]).max(b[3] - b[1])
        } else {
            self.window().ceil() as i64 + 1
        };
        let offset = i64::from(self.offset[0].unsigned_abs().max(self.offset[1].unsigned_abs()));
        (extent + offset + 2).clamp(0, i64::from(u32::MAX)) as u32
    }
}

/// The pixels within which a tile can differ from the whole picture with these spots.
pub fn reach(spots: &[Spot]) -> u32 {
    spots.iter().map(Spot::reach).max().unwrap_or(0)
}

/// A document's pixels, RGBA, as the stage reads them: the image before
/// any spot, read one pixel at a time at whole-picture positions clamped
/// to the whole picture and then to the document.
struct Reader<'a> {
    pixels: &'a [f32],
    width: usize,
    height: usize,
    origin: (i64, i64),
    whole: (i64, i64),
}

impl Reader<'_> {
    fn get(&self, x: f32, y: f32) -> [f32; 4] {
        let wx = (x.floor() as i64).clamp(0, self.whole.0 - 1);
        let wy = (y.floor() as i64).clamp(0, self.whole.1 - 1);
        let lx = (wx - self.origin.0).clamp(0, self.width as i64 - 1) as usize;
        let ly = (wy - self.origin.1).clamp(0, self.height as i64 - 1) as usize;
        let i = (ly * self.width + lx) * 4;
        [self.pixels[i], self.pixels[i + 1], self.pixels[i + 2], self.pixels[i + 3]]
    }
}

/// The value spot `spot` puts at whole point `p` (before its alpha): the
/// source, and for a heal the boundary's difference carried in. `samples`
/// are `spot.samples(whole)`.
fn spot_value(spot: &Spot, samples: &[[f32; 2]], read: &Reader, p: [f32; 2]) -> [f32; 3] {
    let (ox, oy) = (spot.offset[0] as f32, spot.offset[1] as f32);
    let s = read.get(p[0] + ox, p[1] + oy);
    let mut value = [s[0], s[1], s[2]];
    if spot.mode == SpotMode::Heal {
        let mut num = [0.0f32; 3];
        let mut den = 0.0f32;
        let window = spot.window();
        for b in samples {
            let (dx, dy) = (p[0] - b[0], p[1] - b[1]);
            let d2 = dx * dx + dy * dy;
            let mut w = 1.0 / (d2 + 0.25);
            if window > 0.0 {
                let fade = (1.0 - d2.sqrt() / window).max(0.0);
                w *= fade * fade;
                if w <= 0.0 {
                    continue;
                }
            }
            let t = read.get(b[0], b[1]);
            let u = read.get(b[0] + ox, b[1] + oy);
            for c in 0..3 {
                num[c] += w * (t[c] - u[c]);
            }
            den += w;
        }
        if den > 0.0 {
            for c in 0..3 {
                value[c] += num[c] / den;
            }
        }
    }
    value
}

/// The spot stage on a document's RGBA pixels (`width`×`height`, a tile of
/// a larger picture when `region` says so) in place: each spot in order,
/// `mix(current, value, alpha)` in RGB, alpha kept, with every value read
/// from the pixels as they were before the first spot.
pub fn spots_reference(pixels: &mut [f32], width: usize, height: usize, region: Option<Region>, spots: &[Spot]) {
    if spots.is_empty() || width == 0 || height == 0 {
        return;
    }
    let before = pixels.to_vec();
    let (whole, origin) = match region {
        Some(r) => ((r.whole_width, r.whole_height), (i64::from(r.x), i64::from(r.y))),
        None => ((width as u32, height as u32), (0, 0)),
    };
    let read = Reader { pixels: &before, width, height, origin, whole: (i64::from(whole.0), i64::from(whole.1)) };
    for spot in spots {
        let samples = spot.samples(whole);
        let b = spot.bounds();
        let x0 = (b[0] - origin.0).clamp(0, width as i64) as usize;
        let x1 = (b[2] - origin.0).clamp(0, width as i64) as usize;
        let y0 = (b[1] - origin.1).clamp(0, height as i64) as usize;
        let y1 = (b[3] - origin.1).clamp(0, height as i64) as usize;
        for y in y0..y1 {
            for x in x0..x1 {
                let (px, py) = crate::tile::whole_point(region, x, y);
                let p = [px, py];
                let a = spot.alpha(p);
                if a <= 0.0 {
                    continue;
                }
                let v = spot_value(spot, &samples, &read, p);
                let i = (y * width + x) * 4;
                for c in 0..3 {
                    pixels[i + c] = v[c] * a + pixels[i + c] * (1.0 - a);
                }
            }
        }
    }
}

// ---- The automatic source ------------------------------------------------

/// A picture to choose a source in: RGB per pixel, already in the units
/// the comparison uses, covering the whole-document pixels from
/// (`x0`, `y0`), `scale` of its pixels to one whole pixel (1 at full size,
/// less for a reduced copy).
pub struct SearchImage<'a> {
    pub rgb: &'a [f32],
    pub width: usize,
    pub height: usize,
    pub x0: f32,
    pub y0: f32,
    pub scale: f32,
}

impl SearchImage<'_> {
    /// The mean over a box of `2k + 1` pixels a side round whole point `p`, clamped to the image.
    fn get(&self, p: [f32; 2], k: i64) -> [f32; 3] {
        let cx = ((p[0] - self.x0) * self.scale).floor() as i64;
        let cy = ((p[1] - self.y0) * self.scale).floor() as i64;
        let mut sum = [0.0f32; 3];
        let mut n = 0.0;
        for y in cy - k..=cy + k {
            for x in cx - k..=cx + k {
                let xi = x.clamp(0, self.width as i64 - 1) as usize;
                let yi = y.clamp(0, self.height as i64 - 1) as usize;
                let i = (yi * self.width + xi) * 3;
                for c in 0..3 {
                    sum[c] += self.rgb[i + c];
                }
                n += 1.0;
            }
        }
        sum.map(|s| s / n)
    }
}

/// The offsets tried for `spot`: 24 directions at distances from just
/// clear of the shape to several radii away, nearest first.
pub fn candidate_offsets(spot: &Spot) -> Vec<[f32; 2]> {
    let r = spot.radius;
    let b = spot.points_bounds(0.0);
    let extent = ((b[2] - b[0]).max(b[3] - b[1])) as f32;
    let mut out = Vec::new();
    for factor in [2.3f32, 3.2, 4.5, 6.5] {
        let d = factor * r + if spot.is_circle { 0.0 } else { extent * 0.5 };
        for k in 0..24 {
            let a = std::f32::consts::TAU * k as f32 / 24.0;
            out.push([(d * a.cos()).round(), (d * a.sin()).round()]);
        }
    }
    out
}

/// Points inside the shape, for judging what a source would bring: the
/// centre line's points and rings at a third and two thirds of the radius.
fn interior_points(spot: &Spot) -> Vec<[f32; 2]> {
    let mut out = Vec::new();
    for &c in &spot.points {
        out.push(c);
        for (frac, count) in [(0.35f32, 6), (0.7, 10)] {
            for k in 0..count {
                let a = std::f32::consts::TAU * k as f32 / count as f32;
                out.push([c[0] + spot.radius * frac * a.cos(), c[1] + spot.radius * frac * a.sin()]);
            }
        }
    }
    out
}

/// The best source offset for `spot` (its own offset ignored) in a
/// `whole`-sized picture: of `candidate_offsets`, those whose source ring
/// stays inside the picture and whose shape stays clear of the spot's own,
/// the one whose surroundings best match the spot's (the mean squared
/// difference over the ring), with what its inside would bring compared
/// with those surroundings counting half, and a little more for distance.
/// `None` when no candidate fits.
pub fn find_source(image: &SearchImage, spot: &Spot, whole: (u32, u32)) -> Option<[i32; 2]> {
    let rb = spot.ring_radius();
    let ring = spot.samples((u32::MAX / 2, u32::MAX / 2));
    let inside = interior_points(spot);
    let k = ((spot.radius * image.scale / 12.0).round() as i64).clamp(0, 3);
    let target: Vec<[f32; 3]> = ring.iter().map(|&p| image.get(p, k)).collect();
    let n = target.len().max(1) as f32;
    let mean = target.iter().fold([0.0f32; 3], |acc, v| [acc[0] + v[0] / n, acc[1] + v[1] / n, acc[2] + v[2] / n]);
    let bounds = spot.points_bounds(rb + 1.0);
    let mut best: Option<([i32; 2], f32)> = None;
    let nearest = candidate_offsets(spot).first().map_or(1.0, |o| (o[0] * o[0] + o[1] * o[1]).sqrt().max(1.0));
    for o in candidate_offsets(spot) {
        let (ox, oy) = (o[0] as i64, o[1] as i64);
        let inside_picture = bounds[0] + ox >= 0 && bounds[1] + oy >= 0 && bounds[2] + ox <= i64::from(whole.0) && bounds[3] + oy <= i64::from(whole.1);
        if !inside_picture {
            continue;
        }
        let clear = spot.points.iter().all(|&p| spot.distance([p[0] + o[0], p[1] + o[1]]) >= 2.0 * spot.radius);
        if !clear {
            continue;
        }
        let mut ring_err = 0.0f32;
        for (p, t) in ring.iter().zip(&target) {
            let s = image.get([p[0] + o[0], p[1] + o[1]], k);
            ring_err += (0..3).map(|c| (s[c] - t[c]) * (s[c] - t[c])).sum::<f32>();
        }
        ring_err /= n;
        let mut inside_err = 0.0f32;
        for p in &inside {
            let s = image.get([p[0] + o[0], p[1] + o[1]], k);
            inside_err += (0..3).map(|c| (s[c] - mean[c]) * (s[c] - mean[c])).sum::<f32>();
        }
        inside_err /= inside.len().max(1) as f32;
        let distance = (o[0] * o[0] + o[1] * o[1]).sqrt();
        let score = (ring_err + 0.5 * inside_err + 1e-6) * (1.0 + 0.15 * (distance / nearest - 1.0));
        if best.is_none_or(|(_, s)| score < s) {
            best = Some(([o[0] as i32, o[1] as i32], score));
        }
    }
    best.map(|(o, _)| o)
}

/// RGBA16 pixels as `find_source` compares them: the square root of each
/// channel (0..1), which weighs a difference in the shadows as the eye does.
pub fn search_rgb_from_u16(rgba: &[u16]) -> Vec<f32> {
    rgba.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]].map(|v| (f32::from(v) / 65535.0).sqrt())).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn circle(mode: f32, x: f32, y: f32, r: f32, dx: f32, dy: f32, feather: f32, opacity: f32) -> Vec<f32> {
        vec![0.0, mode, opacity, feather, dx, dy, r, 1.0, x, y]
    }

    /// A gradient picture with a dark blot in it.
    fn picture(w: usize, h: usize) -> Vec<f32> {
        let mut px = vec![0.0f32; w * h * 4];
        for y in 0..h {
            for x in 0..w {
                let i = (y * w + x) * 4;
                let g = 0.2 + 0.6 * x as f32 / w as f32 + 0.1 * ((x * 7 + y * 13) % 5) as f32 / 5.0;
                let blot = ((x as f32 - 20.5).powi(2) + (y as f32 - 20.5).powi(2)).sqrt() < 4.0;
                let v = if blot { 0.02 } else { g };
                px[i..i + 4].copy_from_slice(&[v, v * 0.9, v * 0.8, 1.0]);
            }
        }
        px
    }

    #[test]
    fn parses_circles_and_brushes_and_refuses_what_is_malformed() {
        let mut v = circle(1.0, 10.0, 12.0, 5.0, 14.6, -3.2, 0.5, 2.0);
        v.extend([1.0, 0.0, 0.5, 0.0, 0.0, 0.0, 3.0, 3.0, 0.0, 0.0, 0.1, 0.0, 10.0, 0.0]);
        let spots = parse_spots(&v).unwrap();
        assert_eq!(spots.len(), 2);
        assert_eq!(spots[0].offset, [15, -3]);
        assert_eq!(spots[0].opacity, 1.0);
        assert!(spots[0].is_circle && !spots[1].is_circle);
        // The point closer than a quarter radius to the last kept one is dropped; the end is kept.
        assert_eq!(spots[1].points, vec![[0.0, 0.0], [10.0, 0.0]]);
        assert!(parse_spots(&[0.0, 1.0, 1.0]).is_err());
        assert!(parse_spots(&[2.0, 1.0, 1.0, 0.0, 0.0, 0.0, 3.0, 1.0, 0.0, 0.0]).is_err());
        assert!(parse_spots(&[0.0, 1.0, 1.0, 0.0, 0.0, 0.0, 3.0, 2.0, 0.0, 0.0, 1.0, 1.0]).is_err());
        assert!(parse_spots(&[0.0, 1.0, 1.0, 0.0, f32::NAN, 0.0, 3.0, 1.0, 0.0, 0.0]).is_err());
        assert!(parse_spots(&[]).unwrap().is_empty());
    }

    #[test]
    fn a_long_stroke_is_simplified_to_the_shaders_points() {
        let pts: Vec<[f32; 2]> = (0..400).map(|i| [i as f32 * 3.0, 0.0]).collect();
        let s = simplify(&pts, 2.0);
        assert_eq!(s.len(), GPU_POINTS);
        assert_eq!(s[0], pts[0]);
        assert_eq!(s[GPU_POINTS - 1], pts[399]);
    }

    #[test]
    fn clone_copies_the_source_inside_and_leaves_the_outside() {
        let (w, h) = (48, 40);
        let mut px = picture(w, h);
        let before = px.clone();
        let spots = parse_spots(&circle(0.0, 20.5, 20.5, 6.0, 12.0, 0.0, 0.0, 1.0)).unwrap();
        spots_reference(&mut px, w, h, None, &spots);
        let at = |p: &[f32], x: usize, y: usize| p[(y * w + x) * 4];
        assert_eq!(at(&px, 20, 20), at(&before, 32, 20));
        assert_eq!(at(&px, 2, 2), at(&before, 2, 2));
        assert_eq!(at(&px, 20, 30), at(&before, 20, 30));
    }

    #[test]
    fn heal_removes_the_blot_and_matches_its_surroundings() {
        let (w, h) = (48, 40);
        let mut px = picture(w, h);
        let spots = parse_spots(&circle(1.0, 20.5, 20.5, 6.0, 0.0, 14.0, 0.5, 1.0)).unwrap();
        spots_reference(&mut px, w, h, None, &spots);
        let v = px[(20 * w + 20) * 4];
        // The gradient's value there, give or take its texture.
        let expected = 0.2 + 0.6 * 20.0 / w as f32;
        assert!((v - expected).abs() < 0.08, "healed {v}, about {expected}");
    }

    #[test]
    fn heal_of_a_flat_patch_from_a_brighter_one_takes_the_targets_level() {
        // Source region brighter by 0.3 everywhere: the heal takes its texture, not its level.
        let (w, h) = (60, 30);
        let mut px = vec![0.0f32; w * h * 4];
        for y in 0..h {
            for x in 0..w {
                let v = if x >= 30 { 0.7 } else { 0.4 };
                px[(y * w + x) * 4..(y * w + x) * 4 + 4].copy_from_slice(&[v, v, v, 1.0]);
            }
        }
        let spots = parse_spots(&circle(1.0, 12.5, 15.5, 4.0, 32.0, 0.0, 0.0, 1.0)).unwrap();
        spots_reference(&mut px, w, h, None, &spots);
        assert!((px[(15 * w + 12) * 4] - 0.4).abs() < 1e-5);
    }

    #[test]
    fn a_tile_with_the_spots_reach_equals_the_whole() {
        let (w, h) = (64, 48);
        let mut whole = picture(w, h);
        let mut v = circle(1.0, 20.5, 20.5, 5.0, 18.0, 6.0, 0.4, 0.9);
        v.extend([1.0, 0.0, 1.0, 0.2, -9.0, 0.0, 3.0, 3.0, 40.0, 30.0, 44.0, 33.0, 50.0, 30.0]);
        let spots = parse_spots(&v).unwrap();
        let original = whole.clone();
        spots_reference(&mut whole, w, h, None, &spots);
        // The tile keeps x 16..40, y 10..40, with the reach round it.
        let apron = reach(&spots) as usize;
        let (kx0, ky0, kx1, ky1) = (16usize, 10usize, 40usize, 40usize);
        let (tx0, ty0) = (kx0.saturating_sub(apron), ky0.saturating_sub(apron));
        let (tx1, ty1) = ((kx1 + apron).min(w), (ky1 + apron).min(h));
        let (tw, th) = (tx1 - tx0, ty1 - ty0);
        let mut tile = vec![0.0f32; tw * th * 4];
        for y in 0..th {
            let src = ((y + ty0) * w + tx0) * 4;
            tile[y * tw * 4..(y + 1) * tw * 4].copy_from_slice(&original[src..src + tw * 4]);
        }
        let region = Region::new(tx0 as u32, ty0 as u32, w as u32, h as u32, tw as u32, th as u32).unwrap();
        spots_reference(&mut tile, tw, th, Some(region), &spots);
        for y in ky0..ky1 {
            for x in kx0..kx1 {
                let a = &whole[(y * w + x) * 4..(y * w + x) * 4 + 4];
                let b = &tile[((y - ty0) * tw + (x - tx0)) * 4..((y - ty0) * tw + (x - tx0)) * 4 + 4];
                assert_eq!(a, b, "pixel ({x}, {y})");
            }
        }
    }

    #[test]
    fn a_long_brushed_heal_reads_only_its_window_so_a_tile_shorter_than_it_is_the_wholes() {
        let (w, h) = (160usize, 48usize);
        let mut whole = picture(w, h);
        // A stroke across most of the picture, its source below it.
        let v = [1.0, 1.0, 1.0, 0.3, 0.0, 14.0, 3.0, 3.0, 10.0, 20.0, 80.0, 22.0, 150.0, 18.0];
        let spots = parse_spots(&v).unwrap();
        let apron = reach(&spots) as usize;
        assert!(apron < 60, "the reach {apron} is the window's, not the stroke's");
        let original = whole.clone();
        spots_reference(&mut whole, w, h, None, &spots);
        let (kx0, kx1) = (70usize, 90usize);
        let (tx0, tx1) = (kx0 - apron.min(kx0), (kx1 + apron).min(w));
        let tw = tx1 - tx0;
        let mut tile = vec![0.0f32; tw * h * 4];
        for y in 0..h {
            let src = (y * w + tx0) * 4;
            tile[y * tw * 4..(y + 1) * tw * 4].copy_from_slice(&original[src..src + tw * 4]);
        }
        let region = Region::new(tx0 as u32, 0, w as u32, h as u32, tw as u32, h as u32).unwrap();
        spots_reference(&mut tile, tw, h, Some(region), &spots);
        for y in 0..h {
            for x in kx0..kx1 {
                let a = &whole[(y * w + x) * 4..(y * w + x) * 4 + 4];
                let b = &tile[(y * tw + x - tx0) * 4..(y * tw + x - tx0) * 4 + 4];
                assert_eq!(a, b, "pixel ({x}, {y})");
            }
        }
    }

    #[test]
    fn the_reach_holds_the_ring_and_the_offset() {
        let spots = parse_spots(&circle(1.0, 100.0, 100.0, 10.0, -30.0, 5.0, 0.5, 1.0)).unwrap();
        let ring = 10.0 * RING + RING_GAP;
        assert!(reach(&spots) as f32 >= 2.0 * ring + 30.0);
        assert_eq!(reach(&[]), 0);
    }

    #[test]
    fn samples_sit_at_pixel_centres_inside_the_picture() {
        let spot = &parse_spots(&circle(1.0, 2.0, 50.0, 8.0, 0.0, 0.0, 0.5, 1.0)).unwrap()[0];
        let samples = spot.samples((100, 100));
        assert_eq!(samples.len(), CIRCLE_SAMPLES);
        assert!(samples.iter().all(|s| s[0] >= 0.5 && s[0] <= 99.5 && s[0].fract() == 0.5 && s[1].fract() == 0.5));
        let brushed = &parse_spots(&[1.0, 1.0, 1.0, 0.5, 0.0, 0.0, 4.0, 2.0, 20.0, 20.0, 60.0, 20.0]).unwrap()[0];
        let ring = brushed.samples((100, 100));
        assert!(!ring.is_empty() && ring.len() <= SAMPLES);
        // Every sample is about the ring's distance from the stroke.
        assert!(ring.iter().all(|&s| (brushed.distance(s) - brushed.ring_radius()).abs() < 1.5));
    }

    #[test]
    fn finds_the_source_that_matches_the_surroundings() {
        // Left half flat dark, right half flat bright; a spot in the dark half near the edge.
        let (w, h) = (120usize, 80usize);
        let rgb: Vec<f32> = (0..w * h).flat_map(|i| if i % w < 60 { [0.2f32; 3] } else { [0.9f32; 3] }).collect();
        let image = SearchImage { rgb: &rgb, width: w, height: h, x0: 0.0, y0: 0.0, scale: 1.0 };
        let spot = &parse_spots(&circle(1.0, 40.0, 40.0, 5.0, 0.0, 0.0, 0.5, 1.0)).unwrap()[0];
        let o = find_source(&image, spot, (w as u32, h as u32)).unwrap();
        // The source stays in the dark half, ring and all.
        let ring = spot.ring_radius();
        assert!(40.0 + o[0] as f32 + ring < 60.0, "offset {o:?}");
        assert!((o[0] * o[0] + o[1] * o[1]) as f32 >= (2.0 * 5.0f32).powi(2));
    }

    #[test]
    fn no_source_when_nothing_fits() {
        let rgb = vec![0.5f32; 30 * 30 * 3];
        let image = SearchImage { rgb: &rgb, width: 30, height: 30, x0: 0.0, y0: 0.0, scale: 1.0 };
        let spot = &parse_spots(&circle(1.0, 15.0, 15.0, 10.0, 0.0, 0.0, 0.5, 1.0)).unwrap()[0];
        assert_eq!(find_source(&image, spot, (30, 30)), None);
    }
}
