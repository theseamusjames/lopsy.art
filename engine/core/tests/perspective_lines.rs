//! Automatic perspective's line detection (`lopsy_core::perspective_lines`)
//! on synthetic photographs: a facade of windows photographed by a pinhole
//! camera turned by a known pitch, roll and yaw, rendered with 4 × 4
//! supersampling. The vanishing point of the facade's verticals and of its
//! horizontals is known exactly from the camera, and the detection must
//! find it closely enough that the correction it gives is within a slider
//! step of the truth.

use lopsy_core::perspective_lines::{detect, lean_of, lean_places, Family, FAMILY_LEN, RESULT_LEN};

/// The 35 mm half-diagonal, mm (perspective.ts `FOCAL_UNIT`).
const FOCAL_UNIT: f64 = 21.633307652783937;
/// The tilt, in 1/half-diagonal, of one slider step (perspective.ts `G_MAX / 100`).
const SLIDER_STEP: f64 = 0.004;

struct Camera {
    width: usize,
    height: usize,
    /// 35 mm-equivalent focal length, mm.
    focal: f64,
    /// Degrees: up, clockwise on screen, to the right.
    pitch: f64,
    roll: f64,
    yaw: f64,
}

type M3 = [[f64; 3]; 3];

fn mul(a: M3, b: M3) -> M3 {
    let mut m = [[0.0; 3]; 3];
    for r in 0..3 {
        for c in 0..3 {
            m[r][c] = (0..3).map(|k| a[r][k] * b[k][c]).sum();
        }
    }
    m
}

fn apply(m: M3, v: [f64; 3]) -> [f64; 3] {
    [0, 1, 2].map(|r| m[r][0] * v[0] + m[r][1] * v[1] + m[r][2] * v[2])
}

fn transpose(m: M3) -> M3 {
    [0, 1, 2].map(|r| [m[0][r], m[1][r], m[2][r]])
}

impl Camera {
    fn r_half(&self) -> f64 {
        (self.width as f64).hypot(self.height as f64) / 2.0
    }

    fn f_px(&self) -> f64 {
        self.focal / FOCAL_UNIT * self.r_half()
    }

    /// Camera to world (x right, y down, z forward): yaw, then pitch, then roll.
    fn rotation(&self) -> M3 {
        let (p, r, y) = (self.pitch.to_radians(), self.roll.to_radians(), self.yaw.to_radians());
        let pitch = [[1.0, 0.0, 0.0], [0.0, p.cos(), -p.sin()], [0.0, p.sin(), p.cos()]];
        // A camera rolled clockwise shows the world turned anticlockwise.
        let roll = [[r.cos(), -r.sin(), 0.0], [r.sin(), r.cos(), 0.0], [0.0, 0.0, 1.0]];
        let yaw = [[y.cos(), 0.0, y.sin()], [0.0, 1.0, 0.0], [-y.sin(), 0.0, y.cos()]];
        mul(yaw, mul(pitch, roll))
    }

    /// Where a world direction vanishes, centred and normalized, homogeneous.
    fn vanishing(&self, world: [f64; 3]) -> [f64; 3] {
        let c = apply(transpose(self.rotation()), world);
        let k = self.f_px() / self.r_half();
        [k * c[0], k * c[1], c[2]]
    }

    /// The facade (plane z = 10, windows in a grid) as RGBA, opaque.
    fn render(&self, scale: f32) -> Vec<f32> {
        let (w, h) = (self.width, self.height);
        let rot = self.rotation();
        let f = self.f_px();
        let mut out = vec![0f32; w * h * 4];
        let mut seed = 12345u32;
        for py in 0..h {
            for px in 0..w {
                let mut sum = 0.0;
                for sy in 0..4 {
                    for sx in 0..4 {
                        let x = px as f64 + (sx as f64 + 0.5) / 4.0 - w as f64 / 2.0;
                        let y = py as f64 + (sy as f64 + 0.5) / 4.0 - h as f64 / 2.0;
                        let d = apply(rot, [x / f, y / f, 1.0]);
                        sum += if d[2] > 1e-6 { facade(10.0 * d[0] / d[2], 10.0 * d[1] / d[2]) } else { 0.9 };
                    }
                }
                seed ^= seed << 13;
                seed ^= seed >> 17;
                seed ^= seed << 5;
                let noise = (seed as f64 / u32::MAX as f64 - 0.5) * 0.02;
                let v = ((sum / 16.0 + noise) as f32 * scale).max(0.0);
                let i = (py * w + px) * 4;
                out[i..i + 4].copy_from_slice(&[v, v, v, 1.0]);
            }
        }
        out
    }
}

/// A wall of windows 0.5 wide and 0.8 tall on a 1 × 1.4 grid, with sky above it.
fn facade(x: f64, y: f64) -> f64 {
    if y < -9.0 {
        return 0.9;
    }
    let cx = x - x.floor();
    let cy = y / 1.4 - (y / 1.4).floor();
    if (0.25..0.75).contains(&cx) && (0.2..0.77).contains(&cy) {
        0.15
    } else {
        0.6
    }
}

struct FamilyResult {
    point: [f64; 3],
    count: f64,
    support: f64,
    spread: f64,
    direction: [f64; 2],
    leans: [f64; 2],
    sigmas: [f64; 2],
    lines: f64,
}

fn family(out: &[f32], slot: usize) -> Option<FamilyResult> {
    let at = 1 + slot * FAMILY_LEN;
    let v: Vec<f64> = out[at..at + FAMILY_LEN].iter().map(|&x| x as f64).collect();
    if v[0] != 1.0 {
        return None;
    }
    Some(FamilyResult {
        point: [v[1], v[2], v[3]],
        count: v[4],
        support: v[5],
        spread: v[7],
        direction: [v[8], v[9]],
        leans: [v[10], v[11]],
        sigmas: [v[12], v[13]],
        lines: v[14],
    })
}

/// The keystone a vanishing point asks for, along its own direction: w / |(x, y)|, in 1/half-diagonal (perspective.ts' g).
fn keystone(p: [f64; 3]) -> f64 {
    p[2].abs() / p[0].hypot(p[1])
}

/// The angle of a vanishing point's direction from the centre, degrees, folded to −90..90 about `axis` (90 upright, 0 level).
fn lean(p: [f64; 3], axis: f64) -> f64 {
    let s = if p[2] < 0.0 { -1.0 } else { 1.0 };
    let mut deg = (s * p[1]).atan2(s * p[0]).to_degrees() - axis;
    while deg > 90.0 {
        deg -= 180.0;
    }
    while deg < -90.0 {
        deg += 180.0;
    }
    deg
}

fn run(camera: &Camera, scale: f32, linear: bool) -> Vec<f32> {
    let out = detect(&camera.render(scale), camera.width, camera.height, linear);
    assert_eq!(out.len(), RESULT_LEN);
    out
}

#[test]
fn a_facade_shot_looking_up_gives_its_keystone_within_a_slider_step() {
    for pitch in [6.0, 12.0, 20.0] {
        let camera = Camera { width: 720, height: 480, focal: 24.0, pitch, roll: 0.0, yaw: 0.0 };
        let out = run(&camera, 1.0, false);
        let truth = camera.vanishing([0.0, 1.0, 0.0]);
        let v = family(&out, 0).expect("the verticals");
        assert!(v.count >= 6.0 && v.spread > 0.3, "pitch {pitch}: {} segments over {}", v.count, v.spread);
        let (found, want) = (keystone(v.point), keystone(truth));
        assert!((found - want).abs() < SLIDER_STEP, "pitch {pitch}: keystone {found} for {want}");
        assert!((lean(v.point, 90.0) - lean(truth, 90.0)).abs() < 0.1, "pitch {pitch}: {:?} for {truth:?}", v.point);
        // They converge upward: the point is above the centre.
        assert!(v.point[1] < 0.0);
        // The facade is square to the camera across: its horizontals stay parallel and level.
        let h = family(&out, 1).expect("the horizontals");
        assert!(keystone(h.point) < SLIDER_STEP, "pitch {pitch}: horizontals {:?}", h.point);
        assert!(lean(h.point, 0.0).abs() < 0.1, "pitch {pitch}: horizontals {:?}", h.point);
    }
}

#[test]
fn a_camera_turned_on_its_axis_gives_the_turn_and_no_keystone() {
    for roll in [-4.0, 2.5] {
        let camera = Camera { width: 640, height: 480, focal: 35.0, pitch: 0.0, roll, yaw: 0.0 };
        let out = run(&camera, 1.0, false);
        let v = family(&out, 0).expect("the verticals");
        assert!(keystone(v.point) < SLIDER_STEP, "roll {roll}: {:?}", v.point);
        let truth = camera.vanishing([0.0, 1.0, 0.0]);
        assert!((lean(v.point, 90.0) - lean(truth, 90.0)).abs() < 0.1, "roll {roll}: {:?} for {truth:?}", v.point);
        assert!((lean(truth, 90.0).abs() - roll.abs()).abs() < 1e-9);
        let along = v.direction[1].atan2(v.direction[0]).to_degrees();
        let folded = if along < 0.0 { along + 180.0 } else { along };
        assert!((folded - 90.0 - lean(truth, 90.0)).abs() < 0.2, "roll {roll}: direction {:?}", v.direction);
    }
}

#[test]
fn a_facade_seen_at_an_angle_gives_its_horizontals_meeting_to_the_side() {
    let camera = Camera { width: 720, height: 480, focal: 28.0, pitch: 0.0, roll: 0.0, yaw: 25.0 };
    let out = run(&camera, 1.0, false);
    let truth = camera.vanishing([1.0, 0.0, 0.0]);
    let h = family(&out, 1).expect("the horizontals");
    let (fx, wx) = (h.point[0] / h.point[2], truth[0] / truth[2]);
    assert!(((1.0 / fx) - (1.0 / wx)).abs() < SLIDER_STEP, "{:?} for {truth:?}", h.point);
    assert!((h.point[1] / h.point[2]).abs() < 0.02, "{:?}", h.point);
    // And its verticals stay upright.
    let v = family(&out, 0).expect("the verticals");
    assert!(keystone(v.point) < SLIDER_STEP && lean(v.point, 90.0).abs() < 0.1, "{:?}", v.point);
}

#[test]
fn a_dark_linear_layer_finds_the_same_lines() {
    let camera = Camera { width: 720, height: 480, focal: 24.0, pitch: 12.0, roll: 0.0, yaw: 0.0 };
    // Linear values a fifth of the encoded ones' scale, squared as a linear layer holds them.
    let encoded = camera.render(1.0);
    let linear: Vec<f32> = encoded.chunks_exact(4).flat_map(|p| [p[0].powf(2.2) * 0.2, p[1].powf(2.2) * 0.2, p[2].powf(2.2) * 0.2, 1.0]).collect();
    let out = detect(&linear, camera.width, camera.height, true);
    let v = family(&out, 0).expect("the verticals");
    let want = keystone(camera.vanishing([0.0, 1.0, 0.0]));
    assert!((keystone(v.point) - want).abs() < SLIDER_STEP, "{} for {want}", keystone(v.point));
}

#[test]
fn a_picture_without_straight_lines_gives_no_family() {
    let (w, h) = (400usize, 300usize);
    let mut rgba = vec![0f32; w * h * 4];
    for y in 0..h {
        for x in 0..w {
            // Soft round blobs: edges everywhere, none of them straight.
            let (fx, fy) = (x as f32 / 37.0, y as f32 / 29.0);
            let v = 0.5 + 0.3 * (fx.sin() * fy.cos() + (fx * 0.7 + fy * 1.3).sin() * 0.5);
            let i = (y * w + x) * 4;
            rgba[i..i + 4].copy_from_slice(&[v, v, v, 1.0]);
        }
    }
    let out = detect(&rgba, w, h, false);
    assert!(family(&out, 0).is_none() && family(&out, 1).is_none(), "{out:?}");
}

#[test]
fn the_edge_of_a_turned_picture_is_not_a_line() {
    // A plain picture turned 8°, transparent outside: its border is the only edge there is.
    let (w, h) = (400usize, 300usize);
    let t = 8f64.to_radians();
    let mut rgba = vec![0f32; w * h * 4];
    for y in 0..h {
        for x in 0..w {
            let (dx, dy) = (x as f64 + 0.5 - w as f64 / 2.0, y as f64 + 0.5 - h as f64 / 2.0);
            let (u, v) = (dx * t.cos() + dy * t.sin(), -dx * t.sin() + dy * t.cos());
            let inside = u.abs() < w as f64 * 0.42 && v.abs() < h as f64 * 0.42;
            let i = (y * w + x) * 4;
            if inside {
                rgba[i..i + 4].copy_from_slice(&[0.8, 0.8, 0.8, 1.0]);
            }
        }
    }
    let out = detect(&rgba, w, h, false);
    assert_eq!(out[0], 0.0, "{out:?}");
}

#[test]
fn too_small_or_short_input_gives_nothing() {
    assert!(detect(&[0.5; 8 * 8 * 4], 8, 8, false).iter().all(|&v| v == 0.0));
    assert!(detect(&[0.5; 4], 100, 100, false).iter().all(|&v| v == 0.0));
}

#[test]
fn the_leans_at_the_edges_are_the_cameras_and_precisely_known() {
    let camera = Camera { width: 720, height: 480, focal: 24.0, pitch: 12.0, roll: 1.5, yaw: 0.0 };
    let out = run(&camera, 1.0, false);
    let v = family(&out, 0).expect("the verticals");
    let truth = camera.vanishing([0.0, 1.0, 0.0]);
    let places = lean_places(Family::Vertical, 720.0, 480.0);
    for k in 0..2 {
        let want = lean_of(truth, places[k], Family::Vertical);
        assert!((v.leans[k] - want).abs() < 0.05, "edge {k}: {} for {want}", v.leans[k]);
        assert!(v.sigmas[k] < 0.05, "edge {k}: sigma {}", v.sigmas[k]);
    }
    // Looking up, the verticals lean in toward the top: the left edge's clockwise, the right edge's anticlockwise.
    assert!(v.leans[0] > 0.0 && v.leans[1] < 0.0);
}

// ---- the evaluation ---------------------------------------------------------
//
// Randomized scenes in three kinds, as Photonamous' Auto would meet them:
// buildings shot with the camera tilted (pitch up or down, a little roll,
// any yaw), buildings already upright (no pitch, no roll), and pictures with
// no structure (foliage, a leaning pole). Each building is a facade of
// windows with a brick-like texture, a sky and a ground, seen through a
// pinhole, with sensor noise, sometimes a blur, and distractors drawn over
// it: poles and people leaning up to 4°, cables at any angle, and trees. The
// decision is the app's rule (apps/photonamous/src/engine/perspective-auto.ts,
// the same constants): use the verticals only when they are measured
// precisely enough, leave a picture whose verticals already lean less than
// the threshold, correct a slight lean in part and a clear one in full.
// What is reported is the lean left at both measuring places once that
// correction is made, against the camera's truth. `PERSPECTIVE_EVAL_VERBOSE`
// prints each scene's numbers, and `PERSPECTIVE_EVAL_DUMP=<folder>` writes
// each scene there as a PNG to look at.

const MIN_COUNT: f64 = 12.0;
const MIN_LINES: f64 = 6.0;
const MIN_SUPPORT: f64 = 1.0;
const MAX_LEAN: f64 = 16.0;
const MIN_SPREAD: f64 = 0.15;
const MAX_SIGMA: f64 = 0.35;
const LEAVE_DEG: f64 = 0.3;
const SIGMA_K: f64 = 2.5;

/// The share of the measured lean the app corrects: None when it declines.
fn decision(v: &FamilyResult) -> Option<f64> {
    let sigma = v.sigmas[0].max(v.sigmas[1]);
    let lean = v.leans[0].abs().max(v.leans[1].abs());
    if v.count < MIN_COUNT || v.lines < MIN_LINES || v.support < MIN_SUPPORT || v.spread < MIN_SPREAD || sigma > MAX_SIGMA || lean > MAX_LEAN {
        return None;
    }
    let threshold = LEAVE_DEG.max(SIGMA_K * sigma);
    Some(((lean - threshold) / threshold).clamp(0.0, 1.0))
}

struct Rand(u64);

impl Rand {
    fn next(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as f64 / (1u64 << 53) as f64
    }
    fn range(&mut self, lo: f64, hi: f64) -> f64 {
        lo + (hi - lo) * self.next()
    }
}

/// Smooth value noise on a unit lattice, 0..1.
fn value_noise(x: f64, y: f64, seed: u64) -> f64 {
    let h = |i: i64, j: i64| {
        let mut v = (i as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ (j as u64).wrapping_mul(0xC2B2_AE3D_27D4_EB4F) ^ seed;
        v ^= v >> 33;
        v = v.wrapping_mul(0xFF51_AFD7_ED55_8CCD);
        v ^= v >> 33;
        (v >> 11) as f64 / (1u64 << 53) as f64
    };
    let (i, j) = (x.floor() as i64, y.floor() as i64);
    let (fx, fy) = (x - x.floor(), y - y.floor());
    let (sx, sy) = (fx * fx * (3.0 - 2.0 * fx), fy * fy * (3.0 - 2.0 * fy));
    let a = h(i, j) + (h(i + 1, j) - h(i, j)) * sx;
    let b = h(i, j + 1) + (h(i + 1, j + 1) - h(i, j + 1)) * sx;
    a + (b - a) * sy
}

struct Building {
    half_width: f64,
    top: f64,
    spacing: [f64; 2],
    window: [f64; 2],
    wall: f64,
    glass: f64,
    seed: u64,
}

impl Building {
    fn random(rng: &mut Rand) -> Self {
        let spacing = [rng.range(0.8, 1.8), rng.range(1.0, 2.0)];
        Building {
            half_width: rng.range(5.0, 14.0),
            top: rng.range(4.0, 12.0),
            window: [spacing[0] * rng.range(0.3, 0.7), spacing[1] * rng.range(0.35, 0.7)],
            spacing,
            wall: rng.range(0.4, 0.8),
            glass: rng.range(0.08, 0.3),
            seed: (rng.next() * 1e9) as u64,
        }
    }

    /// The tone a ray from the camera (world direction) meets: the facade at z = 10, the ground at y = 3, or sky.
    fn shade(&self, d: [f64; 3]) -> f64 {
        if d[2] > 1e-6 {
            let t = 10.0 / d[2];
            let (x, y) = (t * d[0], t * d[1]);
            if y < 3.0 && y > -self.top && x.abs() < self.half_width {
                let texture = 0.06 * (value_noise(x * 8.0, y * 16.0, self.seed) - 0.5);
                let (cx, cy) = (x / self.spacing[0] - (x / self.spacing[0]).floor(), y / self.spacing[1] - (y / self.spacing[1]).floor());
                let (wx, wy) = (self.window[0] / self.spacing[0], self.window[1] / self.spacing[1]);
                let inside = (cx - 0.5).abs() < wx / 2.0 && (cy - 0.5).abs() < wy / 2.0;
                return if inside { self.glass + 0.1 * value_noise(x * 2.0, y * 2.0, self.seed + 1) } else { self.wall + texture };
            }
        }
        if d[1] > 1e-6 {
            let t = 3.0 / d[1];
            return 0.35 + 0.1 * value_noise(t * d[0] * 3.0, t * d[2] * 3.0, self.seed + 2);
        }
        0.85 + 0.05 * value_noise(d[0] * 4.0, d[1] * 4.0, self.seed + 3)
    }
}

/// A dark or bright stroke from `a` to `b`, `width` pixels, blended over `lum` with antialiasing.
fn stroke(lum: &mut [f64], w: usize, h: usize, a: [f64; 2], b: [f64; 2], width: f64, tone: f64) {
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let len2 = dx * dx + dy * dy;
    let pad = width + 2.0;
    let (x0, x1) = ((a[0].min(b[0]) - pad).max(0.0) as usize, ((a[0].max(b[0]) + pad).max(0.0) as usize).min(w - 1));
    let (y0, y1) = ((a[1].min(b[1]) - pad).max(0.0) as usize, ((a[1].max(b[1]) + pad).max(0.0) as usize).min(h - 1));
    for y in y0..=y1 {
        for x in x0..=x1 {
            let (px, py) = (x as f64 + 0.5, y as f64 + 0.5);
            let t = (((px - a[0]) * dx + (py - a[1]) * dy) / len2).clamp(0.0, 1.0);
            let d = (px - a[0] - t * dx).hypot(py - a[1] - t * dy);
            let cover = (width / 2.0 + 0.5 - d).clamp(0.0, 1.0);
            let i = y * w + x;
            lum[i] = lum[i] * (1.0 - cover) + tone * cover;
        }
    }
}

/// Distractors over the picture: poles and people leaning up to 4°, cables at any angle, trees.
fn clutter(lum: &mut [f64], w: usize, h: usize, rng: &mut Rand, poles: usize, trees: usize) {
    let (fw, fh) = (w as f64, h as f64);
    for _ in 0..poles {
        let lean = rng.range(-4.0, 4.0).to_radians();
        let foot = [rng.range(0.05, 0.95) * fw, rng.range(0.7, 1.0) * fh];
        let len = rng.range(0.15, 0.6) * fh;
        let top = [foot[0] + len * lean.sin(), foot[1] - len * lean.cos()];
        let (width, tone) = (rng.range(1.5, 4.0), rng.range(0.05, 0.25));
        stroke(lum, w, h, foot, top, width, tone);
    }
    for _ in 0..2 {
        let t = rng.range(0.0, std::f64::consts::PI);
        let c = [rng.range(0.0, fw), rng.range(0.0, fh * 0.5)];
        let len = rng.range(0.2, 0.8) * fw;
        stroke(lum, w, h, [c[0] - len * t.cos(), c[1] - len * t.sin()], [c[0] + len * t.cos(), c[1] + len * t.sin()], 1.2, 0.1);
    }
    for _ in 0..trees {
        let c = [rng.range(0.0, fw), rng.range(0.4, 1.0) * fh];
        let r = rng.range(0.08, 0.25) * fh;
        let seed = (rng.next() * 1e9) as u64;
        for y in 0..h {
            for x in 0..w {
                let (dx, dy) = (x as f64 - c[0], y as f64 - c[1]);
                let wobble = 0.25 * r * (value_noise(dx / 9.0, dy / 9.0, seed) - 0.5);
                if dx.hypot(dy) + wobble < r {
                    lum[y * w + x] = 0.12 + 0.25 * value_noise(x as f64 / 3.0, y as f64 / 3.0, seed + 1);
                }
            }
        }
    }
}

/// The picture as RGBA: noise, sometimes a blur.
fn finish(lum: Vec<f64>, w: usize, h: usize, rng: &mut Rand) -> Vec<f32> {
    let blurred = if rng.next() < 0.4 {
        let mut out = lum.clone();
        for y in 1..h - 1 {
            for x in 1..w - 1 {
                let mut s = 0.0;
                for dy in 0..3 {
                    for dx in 0..3 {
                        s += lum[(y + dy - 1) * w + x + dx - 1];
                    }
                }
                out[y * w + x] = s / 9.0;
            }
        }
        out
    } else {
        lum
    };
    let sigma = rng.range(0.005, 0.03);
    blurred
        .iter()
        .flat_map(|&v| {
            let n = (rng.next() + rng.next() + rng.next() - 1.5) * 2.0 * sigma;
            let t = (v + n).clamp(0.0, 1.0) as f32;
            [t, t, t, 1.0]
        })
        .collect()
}

fn building_scene(rng: &mut Rand, camera: &Camera) -> Vec<f32> {
    let (w, h) = (camera.width, camera.height);
    let building = Building::random(rng);
    let rot = camera.rotation();
    let f = camera.f_px();
    let mut lum = vec![0.0; w * h];
    for py in 0..h {
        for px in 0..w {
            let mut sum = 0.0;
            for s in 0..4 {
                let x = px as f64 + 0.25 + 0.5 * (s % 2) as f64 - w as f64 / 2.0;
                let y = py as f64 + 0.25 + 0.5 * (s / 2) as f64 - h as f64 / 2.0;
                sum += building.shade(apply(rot, [x / f, y / f, 1.0]));
            }
            lum[py * w + px] = sum / 4.0;
        }
    }
    let poles = (rng.next() * 4.0) as usize;
    let trees = (rng.next() * 3.0) as usize;
    clutter(&mut lum, w, h, rng, poles, trees);
    finish(lum, w, h, rng)
}

fn structureless_scene(rng: &mut Rand, w: usize, h: usize) -> Vec<f32> {
    let seed = (rng.next() * 1e9) as u64;
    let scale = rng.range(6.0, 30.0);
    let mut lum: Vec<f64> = (0..w * h)
        .map(|i| {
            let (x, y) = ((i % w) as f64, (i / w) as f64);
            0.2 + 0.5 * value_noise(x / scale, y / scale, seed) + 0.2 * value_noise(x / 3.0, y / 3.0, seed + 1)
        })
        .collect();
    let poles = (rng.next() * 2.0) as usize;
    clutter(&mut lum, w, h, rng, poles, 2);
    finish(lum, w, h, rng)
}

/// With `PERSPECTIVE_EVAL_DUMP` set to a folder, each scene is written there as a PNG to look at.
fn dump(rgba: &[f32], w: usize, h: usize, name: &str) {
    let Some(dir) = std::env::var_os("PERSPECTIVE_EVAL_DUMP") else { return };
    let path = std::path::Path::new(&dir).join(format!("{name}.png"));
    let file = std::fs::File::create(path).expect("a file");
    let mut encoder = png::Encoder::new(std::io::BufWriter::new(file), w as u32, h as u32);
    encoder.set_color(png::ColorType::Grayscale);
    let bytes: Vec<u8> = rgba.chunks_exact(4).map(|p| (p[0].clamp(0.0, 1.0) * 255.0).round() as u8).collect();
    encoder.write_header().and_then(|mut w| w.write_image_data(&bytes)).expect("a PNG");
}

#[derive(Default)]
struct Tally {
    tilted: usize,
    tilted_good: usize,
    tilted_declined: usize,
    tilted_corrected_within_1: usize,
    tilted_corrected: usize,
    tilted_worse: usize,
    upright: usize,
    upright_moved: usize,
    upright_declined: usize,
    plain: usize,
    plain_declined: usize,
    worst_upright_move: f64,
}

fn evaluate(tilted: usize, upright: usize, plain: usize, seed: u64) -> Tally {
    let mut rng = Rand(seed);
    let mut tally = Tally::default();
    let size = |rng: &mut Rand| if rng.next() < 0.75 { (600, 400) } else { (400, 600) };
    for i in 0..tilted + upright {
        let is_tilted = i < tilted;
        let (width, height) = size(&mut rng);
        let pitch = if is_tilted { rng.range(2.0, 20.0) * if rng.next() < 0.75 { 1.0 } else { -1.0 } } else { 0.0 };
        let roll = if is_tilted { rng.range(-3.0, 3.0) } else { 0.0 };
        let camera = Camera { width, height, focal: rng.range(18.0, 50.0), pitch, roll, yaw: rng.range(-35.0, 35.0) };
        let rgba = building_scene(&mut rng, &camera);
        dump(&rgba, width, height, &format!("{seed:x}-{i}"));
        let out = detect(&rgba, width, height, false);
        let places = lean_places(Family::Vertical, width as f64, height as f64);
        let truth = camera.vanishing([0.0, 1.0, 0.0]);
        let true_leans = places.map(|p| lean_of(truth, p, Family::Vertical));
        let v = family(&out, 0);
        let k = v.as_ref().and_then(decision);
        if std::env::var_os("PERSPECTIVE_EVAL_VERBOSE").is_some() {
            match &v {
                Some(f) => eprintln!(
                    "  {} pitch {pitch:.1} roll {roll:.1} yaw {:.1}: true {:.2} {:.2}, found {:.2} {:.2}, sigma {:.2} {:.2}, count {} lines {} support {:.2} share {:.2} spread {:.2} segs {} -> {k:?}",
                    if is_tilted { "tilted" } else { "upright" }, camera.yaw, true_leans[0], true_leans[1], f.leans[0], f.leans[1], f.sigmas[0], f.sigmas[1], f.count, f.lines, f.support, out[7], f.spread, out[0]
                ),
                None => eprintln!("  pitch {pitch:.1}: no fit"),
            }
        }
        if is_tilted {
            tally.tilted += 1;
            let Some(k) = k else {
                tally.tilted_declined += 1;
                continue;
            };
            let v = v.expect("a decision needs a fit");
            let left = [0, 1].map(|e| (true_leans[e] - k * v.leans[e]).abs());
            let before = true_leans[0].abs().max(true_leans[1].abs());
            let after = left[0].max(left[1]);
            if after <= 0.5 {
                tally.tilted_good += 1;
            }
            if k > 0.0 {
                tally.tilted_corrected += 1;
                if after <= 1.0 {
                    tally.tilted_corrected_within_1 += 1;
                }
            }
            if after > before + 0.3 {
                tally.tilted_worse += 1;
            }
        } else {
            tally.upright += 1;
            match (k, v) {
                (Some(k), Some(v)) => {
                    let moved = k * v.leans[0].abs().max(v.leans[1].abs());
                    tally.worst_upright_move = tally.worst_upright_move.max(moved);
                    if moved > 0.3 {
                        tally.upright_moved += 1;
                    }
                }
                _ => tally.upright_declined += 1,
            }
        }
    }
    for i in 0..plain {
        let (width, height) = size(&mut rng);
        let rgba = structureless_scene(&mut rng, width, height);
        dump(&rgba, width, height, &format!("{seed:x}-plain-{i}"));
        let out = detect(&rgba, width, height, false);
        if std::env::var_os("PERSPECTIVE_EVAL_VERBOSE").is_some() {
            if let Some(f) = family(&out, 0) {
                eprintln!(
                    "  plain {i}: found {:.2} {:.2}, sigma {:.2} {:.2}, count {} lines {} support {:.2} share {:.2} spread {:.2} segs {} -> {:?}",
                    f.leans[0], f.leans[1], f.sigmas[0], f.sigmas[1], f.count, f.lines, f.support, out[7], f.spread, out[0], decision(&f)
                );
            }
        }
        tally.plain += 1;
        if family(&out, 0).as_ref().and_then(decision).is_none() {
            tally.plain_declined += 1;
        }
    }
    eprintln!(
        "perspective auto evaluation (seed {seed:#x}):\n  tilted buildings: {}; both verticals within 0.5° after: {}; corrected: {} ({} within 1°); declined: {}; made more than 0.3° worse: {}\n  already upright: {}; moved more than 0.3°: {} (largest move {:.2}°); declined: {}\n  no structure: {}; declined: {}",
        tally.tilted, tally.tilted_good, tally.tilted_corrected, tally.tilted_corrected_within_1, tally.tilted_declined, tally.tilted_worse,
        tally.upright, tally.upright_moved, tally.worst_upright_move, tally.upright_declined, tally.plain, tally.plain_declined,
    );
    tally
}

/// A short run of the evaluation, on every test run: the bars the feature is held to.
#[test]
fn on_randomized_scenes_auto_is_accurate_leaves_upright_pictures_and_declines_plain_ones() {
    let t = evaluate(10, 6, 4, 0x5EED_0001);
    assert!(t.tilted_good * 10 >= t.tilted * 9, "tilted within 0.5°: {} of {}", t.tilted_good, t.tilted);
    assert_eq!(t.tilted_worse, 0);
    assert_eq!(t.upright_moved, 0);
    assert_eq!(t.plain_declined, t.plain);
}

/// The full evaluation (slow; run with `cargo test -p lopsy-core --release --test perspective_lines -- --ignored --nocapture`).
#[test]
#[ignore]
fn evaluation_on_many_randomized_scenes() {
    for seed in [0xA11CE, 0xB0B, 0xC0FFEE] {
        let t = evaluate(60, 30, 20, seed);
        assert!(t.tilted_good * 10 >= t.tilted * 9, "tilted within 0.5°: {} of {}", t.tilted_good, t.tilted);
        assert_eq!(t.tilted_worse, 0);
        assert_eq!(t.upright_moved, 0);
        assert_eq!(t.plain_declined, t.plain);
    }
}
