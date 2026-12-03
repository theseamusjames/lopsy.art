//! The lens pass on a real GPU, with no browser:
//! `cargo test -p lopsy-engine --features native --test lens`.
//!
//! The lens correction resamples the photo's layer through the layer
//! transform the app uses for straighten (`begin_layer_transform`,
//! `prepare_layer_transform_target`, `composite_layer_transform_lens`,
//! `drop_float`), so every test here goes through that flow, border and
//! origins included. They compare the shader with its CPU reference,
//! `lopsy_core::lens::lens_reference`, over a float picture with fine
//! detail and values above 1 and below 0; check that a destination cut
//! into rectangles, each made from only the source window
//! `lens::source_window` gives, assembles to the whole bit for bit; and
//! that with nothing to do the layer's texels come back unchanged. A
//! file's gain map (lens shading) rides along: its gains go up as a small
//! texture of half floats, which the reference reads as the same halves.
//! So do a file's radial curves (a scale per plane and a gain, sampled
//! evenly in radius, as a RAF's tables arrive), in the settings' JSON.
//!
//! A machine with no GPU adapter skips them: every test returns early with
//! a note on stderr.

use std::cell::RefCell;
use std::future::Future;
use std::task::{Context, Poll, Waker};

use lopsy_core::geometry::Rect;
use lopsy_core::lens;
use lopsy_engine::engine::EngineInner;
use lopsy_engine::gpu::context::GpuContext;
use lopsy_engine::gpu::read::Read;
use lopsy_engine::gpu::shader::ShaderPrograms;
use lopsy_engine::{commands, host};

thread_local! {
    /// Everything the engine logged as an error on this thread (see
    /// `tests/render.rs`).
    static ERRORS: RefCell<Vec<String>> = const { RefCell::new(Vec::new()) };
}

fn record(level: host::LogLevel, message: &str) {
    if level == host::LogLevel::Error {
        ERRORS.with_borrow_mut(|errors| errors.push(message.to_string()));
    }
}

fn block_on<F: Future>(future: F) -> F::Output {
    let mut future = std::pin::pin!(future);
    let mut cx = Context::from_waker(Waker::noop());
    loop {
        if let Poll::Ready(value) = future.as_mut().poll(&mut cx) {
            return value;
        }
        std::thread::yield_now();
    }
}

/// An engine with a `width` by `height` document, or `None` where there is
/// no GPU to make one on.
fn engine(width: u32, height: u32) -> Option<EngineInner> {
    host::install(host::Host { log: record, now_ms: || 0.0, gpu_lost: |_, _, _| {} });
    ERRORS.with_borrow_mut(Vec::clear);
    let ctx = match block_on(GpuContext::headless()) {
        Ok(ctx) => ctx,
        Err(reason) => {
            eprintln!("skipped: no GPU for a lens test ({reason})");
            return None;
        }
    };
    let shaders = ShaderPrograms::compile_all(&ctx).expect("shaders compile");
    let mut engine = EngineInner::new(ctx, shaders).expect("engine starts");
    engine.set_document_size(width, height).expect("document size");
    Some(engine)
}

fn now<T: 'static>(read: Read<T>) -> T {
    block_on(read).expect("readback")
}

fn assert_no_gpu_errors() {
    let errors = ERRORS.with_borrow(Vec::clone);
    assert!(errors.is_empty(), "the engine logged errors: {errors:#?}");
}

fn layer_json(id: &str, x: i32, y: i32, width: u32, height: u32) -> String {
    format!(
        r#"{{"id":"{id}","name":"{id}","layer_type":"Raster","visible":true,"locked":false,
            "opacity":1,"blend_mode":"Normal","x":{x},"y":{y},"width":{width},"height":{height},
            "clip_to_below":false,"mask":null}}"#
    )
}

/// `w`×`h` of linear RGB with something for a resample to get wrong: a
/// one-pixel checker and a fine sine texture (detail at the kernel's own
/// scale), hard-edged blocks, ramps across and down, per-pixel noise,
/// highlights above white and a band below black. Opaque.
fn picture(w: u32, h: u32) -> Vec<f32> {
    let noise = |x: u32, y: u32, k: u32| lopsy_core::finish::hash(x, y, k) - 0.5;
    (0..w * h)
        .flat_map(|i| {
            let (x, y) = (i % w, i / w);
            let (fx, fy) = (x as f32 / (w - 1) as f32, y as f32 / (h - 1) as f32);
            let block = if (x / 23 + y / 17) % 2 == 0 { 0.1 } else { 0.45 };
            let checker = if (x + y) % 2 == 0 { 0.06 } else { -0.06 };
            let texture = (x as f32 * 1.7).sin() * (y as f32 * 1.3).cos();
            let glint = if (y / 19) % 5 == 2 && (x / 31) % 4 == 1 { 1.6 } else { 0.0 };
            let below = if (x / 41) % 6 == 3 { -0.08 } else { 0.0 };
            let r = block + 0.3 * fx + checker + 0.05 * texture + 0.03 * noise(x, y, 1) + glint + below;
            let g = 0.8 * block + 0.25 * fy - checker + 0.04 * texture + 0.03 * noise(x, y, 2) + glint;
            let b = 0.05 + 0.3 * (1.0 - fx) * fy + checker + 0.06 * texture + 0.03 * noise(x, y, 3) + 0.8 * glint + below;
            [r, g, b, 1.0]
        })
        .collect()
}

/// `picture` as an 8-bit photo's layer holds it: sRGB-encoded, in 0..1, in
/// steps of 1/255.
fn encoded_picture(w: u32, h: u32) -> Vec<f32> {
    picture(w, h)
        .chunks(4)
        .flat_map(|p| {
            let e = |v: f32| (lopsy_core::working_space::srgb_encode(v.clamp(0.0, 1.0)) * 255.0).round() / 255.0;
            [e(p[0]), e(p[1]), e(p[2]), p[3]]
        })
        .collect()
}

/// Which of a file's radial curves a case carries ([`curves`]).
#[derive(Clone, Copy)]
struct Curves {
    warp: bool,
    fringes: bool,
    gain: bool,
}

/// What a test asks of the lens, in the app's terms: the framed source's
/// size, a straighten angle in degrees, the file's warp, fall-off, gain
/// map (`Some(after_warp)`, [`gain_map`]) and radial curves, and the three
/// sliders.
#[derive(Clone, Copy)]
struct Case {
    name: &'static str,
    size: (u32, u32),
    angle: f64,
    warp: Option<[[f64; 6]; 3]>,
    falloff: Option<([f64; 5], bool)>,
    gain_map: Option<bool>,
    curves: Option<Curves>,
    distortion: f64,
    vignetting: f64,
    fringes: f64,
    encoded: bool,
    /// Perspective: the tilt `g` and `f` of [`perspective_to_framed`].
    perspective: Option<([f64; 2], f64)>,
    /// A `toSource` given as it is, in place of the one the angle and the
    /// perspective make (one the host never makes, for the horizon).
    homography: Option<[f64; 9]>,
}

impl Case {
    fn new(name: &'static str, size: (u32, u32)) -> Self {
        Self { name, size, angle: 0.0, warp: None, falloff: None, gain_map: None, curves: None, distortion: 0.0, vignetting: 0.0, fringes: 0.0, encoded: false, perspective: None, homography: None }
    }

    /// `toSource`: the inverse straighten rotation about the framed image's
    /// centre (T → Q), then the perspective undone (Q → F) when there is
    /// one, row-major and scaled so its last entry is 1, as the app's
    /// builder makes it.
    fn to_source(&self) -> [f64; 9] {
        if let Some(m) = self.homography {
            return m;
        }
        let (w, h) = (self.size.0 as f64, self.size.1 as f64);
        let (cx, cy) = (w / 2.0, h / 2.0);
        let (s, c) = (-self.angle.to_radians()).sin_cos();
        let turn = [c, -s, cx - c * cx + s * cy, s, c, cy - s * cx - c * cy, 0.0, 0.0, 1.0];
        match self.perspective {
            None => turn,
            Some((g, f)) => {
                let m = multiply(&perspective_to_framed(w, h, g, f), &turn);
                m.map(|v| v / m[8])
            }
        }
    }

    /// The turned bounds the layer grows to: the framed image turned by the
    /// angle, rounded out to whole pixels, as `rotatedBounds` makes them.
    fn target(&self) -> Rect {
        let (w, h) = (self.size.0 as f64, self.size.1 as f64);
        let (s, c) = self.angle.to_radians().sin_cos();
        let (tw, th) = ((w * c.abs() + h * s.abs()).ceil(), (w * s.abs() + h * c.abs()).ceil());
        let (x, y) = (((w - tw) / 2.0).floor(), ((h - th) / 2.0).floor());
        Rect::new(x as i32, y as i32, tw as u32, th as u32)
    }

    /// `LensSettings` as JSON. The lens frame is the framed image's centre
    /// and half-diagonal, its axes the image's (what the app uses without
    /// file data, and what a file's model reduces to unframed).
    fn json(&self) -> String {
        let (w, h) = (self.size.0 as f64, self.size.1 as f64);
        let (cx, cy) = (w / 2.0, h / 2.0);
        let r = (cx * cx + cy * cy).sqrt();
        let warp = match self.warp {
            None => "null".to_string(),
            Some(planes) => {
                let plane = |p: [f64; 6]| {
                    format!(r#"{{"radial":[{},{},{},{}],"tangential":[{},{}]}}"#, p[0], p[1], p[2], p[3], p[4], p[5])
                };
                format!("[{},{},{}]", plane(planes[0]), plane(planes[1]), plane(planes[2]))
            }
        };
        let falloff = match self.falloff {
            None => "null".to_string(),
            Some((k, after)) => format!(r#"{{"gain":[{},{},{},{},{}],"afterWarp":{after}}}"#, k[0], k[1], k[2], k[3], k[4]),
        };
        let gain_map = match self.map() {
            None => "null".to_string(),
            Some(map) => {
                // The framed image is the oriented frame at full size here.
                let g = map.to_grid(&[1.0, 0.0, 0.0, 0.0, 1.0, 0.0]);
                format!(r#"{{"toGrid":[{}],"size":[{},{}],"afterWarp":{}}}"#, g.map(|v| v.to_string()).join(","), map.cols, map.rows, map.after_warp)
            }
        };
        // Left out without curves, as the app leaves it out.
        let curves = self.curves.map_or(String::new(), |c| format!(r#","curves":{}"#, serde_json::to_string(&curves(c)).expect("curves")));
        let m = self.to_source();
        format!(
            r#"{{"toSource":[{}],"toLens":[{},0,{},0,{},{}],"fromLens":[{r},0,{cx},0,{r},{cy}],"sourceSize":[{w},{h}],
               "warp":{warp},"falloff":{falloff},"gainMap":{gain_map}{curves},"distortion":{},"vignetting":{},"fringes":{},"encoded":{}}}"#,
            m.map(|v| v.to_string()).join(","),
            1.0 / r,
            -cx / r,
            1.0 / r,
            -cy / r,
            self.distortion,
            self.vignetting,
            self.fringes,
            self.encoded,
        )
    }

    fn settings(&self) -> lens::LensSettings {
        serde_json::from_str(&self.json()).expect("settings")
    }

    fn source(&self) -> Vec<f32> {
        if self.encoded { encoded_picture(self.size.0, self.size.1) } else { picture(self.size.0, self.size.1) }
    }

    fn map(&self) -> Option<lens::LensGainMap> {
        self.gain_map.map(|after| gain_map(self.size, after))
    }

    /// The gains the engine is given: none without a map.
    fn gains(&self) -> Vec<f32> {
        self.map().map_or(Vec::new(), |m| m.gains)
    }
}

fn multiply(a: &[f64; 9], b: &[f64; 9]) -> [f64; 9] {
    std::array::from_fn(|i| (0..3).map(|k| a[i / 3 * 3 + k] * b[k * 3 + i % 3]).sum())
}

/// Q → F, the perspective undone, as the host models it (the engine is
/// given only the homography; this is the tests' copy of the model). On a
/// `w × h` framed image, `c` its centre and `R` its half-diagonal,
/// `u = (p − c) / R`; the tilt `g` (each part at most 0.4) and `f` (0.65 to
/// 9.3) give the stretch `s = √(1 + f²|g|²)` along `ĝ`, and Q → F is
/// `w = M⁻¹u'`, `u = w / (1 − g·w)`, `M⁻¹ = I + (1/s − 1) ĝĝᵀ`: in `u` the
/// 3 × 3 `[[M⁻¹, 0], [−g/s, 1]]`. Row-major, in pixels.
fn perspective_to_framed(w: f64, h: f64, g: [f64; 2], f: f64) -> [f64; 9] {
    let (cx, cy, r) = (w / 2.0, h / 2.0, w.hypot(h) / 2.0);
    let n = g[0].hypot(g[1]);
    let s = (1.0 + f * f * n * n).sqrt();
    let (ex, ey, k) = (g[0] / n, g[1] / n, 1.0 / s - 1.0);
    let in_u = [1.0 + k * ex * ex, k * ex * ey, 0.0, k * ex * ey, 1.0 + k * ey * ey, 0.0, -g[0] / s, -g[1] / s, 1.0];
    let to_u = [1.0 / r, 0.0, -cx / r, 0.0, 1.0 / r, -cy / r, 0.0, 0.0, 1.0];
    let from_u = [r, 0.0, cx, 0.0, r, cy, 0.0, 0.0, 1.0];
    multiply(&from_u, &multiply(&in_u, &to_u))
}

/// A gain map like a phone's lens shading over a `size` frame: 9 × 6
/// points reaching a little past the frame's top-left and short of its
/// bottom-right, brighter towards the corners, by more in red and blue
/// than in green, and a little off-centre.
fn gain_map(size: (u32, u32), after_warp: bool) -> lens::LensGainMap {
    let (cols, rows) = (9u32, 6u32);
    let (w, h) = (size.0 as f64, size.1 as f64);
    let spacing = [(w + 2.0) / 8.0, (h - 1.0) / 5.0];
    let gains = (0..rows)
        .flat_map(|j| (0..cols).map(move |i| (i, j)))
        .flat_map(|(i, j)| {
            let (u, v) = (i as f32 / 8.0 - 0.45, j as f32 / 5.0 - 0.52);
            let r2 = u * u + v * v;
            [1.0 + 1.6 * r2 + 0.03 * u, 1.0 + 1.1 * r2, 1.0 + 1.9 * r2 - 0.04 * v]
        })
        .collect();
    lens::LensGainMap { cols, rows, origin: [-4.0, -3.0], spacing, after_warp, gains }
}

/// Radial curves like a camera's tables give (sampled at 1/60 of the lens
/// radius, past the frame's corner): a green scale that corrects barrel
/// distortion and fills the frame, with a ripple no low-order polynomial
/// has; the red plane a little out and the blue a little in (`fringes`);
/// a gain that brightens the corners by about two thirds of a stop.
fn curves(c: Curves) -> lens::LensCurves {
    let step = 1.0 / 60.0;
    let r = |i: usize| i as f64 * step;
    let green: Vec<f64> = (0..lens::CURVE_SAMPLES).map(|i| 0.982 * (1.0 + 0.03 * r(i) * r(i) - 0.004 * r(i).powi(4) + 0.0015 * (6.0 * r(i)).sin())).collect();
    let part = |e: f64| -> Vec<f64> { green.iter().enumerate().map(|(i, g)| if c.fringes { g * (1.0 + e * r(i) * r(i)) } else { *g }).collect() };
    lens::LensCurves {
        step,
        warp: c.warp.then(|| [part(0.0024), green.clone(), part(-0.0018)]),
        gain: c.gain.then(|| (0..lens::CURVE_SAMPLES).map(|i| 1.0 + 0.42 * r(i) * r(i) + 0.15 * r(i).powi(4)).collect()),
    }
}

/// The gains as the GPU holds them: divided by the texel scale, stored as
/// half floats (the upload rounds to nearest), multiplied back.
fn as_halves(gains: &[f32]) -> Vec<f32> {
    use lopsy_core::half::{f16_to_f32, f32_to_f16};
    gains.iter().map(|&g| f16_to_f32(f32_to_f16(g / lens::GAIN_TEXEL_SCALE)) * lens::GAIN_TEXEL_SCALE).collect()
}

/// A lens like a camera file's: barrel corrected, each plane a little
/// apart (lateral colour), small tangential terms.
const FILE_WARP: [[f64; 6]; 3] = [
    [1.0, -0.031, 0.006, -0.001, 0.0004, -0.0003],
    [1.0, -0.028, 0.005, -0.0008, 0.0004, -0.0003],
    [1.0, -0.025, 0.004, -0.0006, 0.0004, -0.0003],
];

/// The same lens with every plane at green's: no fringes.
const FILE_WARP_ONE_PLANE: [[f64; 6]; 3] = [FILE_WARP[1], FILE_WARP[1], FILE_WARP[1]];

/// A fall-off like a wide lens's at full aperture.
const FALLOFF: [f64; 5] = [0.35, 0.12, -0.04, 0.01, 0.002];

/// The source picture as the layer holds it, read back after the upload:
/// what both the shader and the reference read.
fn upload(engine: &mut EngineInner, id: &str, pixels: &[f32], size: (u32, u32), at: (i32, i32)) -> Vec<f32> {
    let (w, h) = size;
    commands::layer::add_layer(engine, &layer_json(id, at.0, at.1, w, h)).expect("layer");
    commands::layer::upload_layer_pixels_f32_rect(engine, id, w, h, 0, 0, w, h, pixels).expect("pixels");
    let texture = engine.layer_textures[id];
    now(engine.gpu().read_rgba_f32(texture, 0, 0, w, h))
}

/// Layer `id` resampled into `target` (in T's pixels) through the lens,
/// as the app does it; returns the target's texels. `source_origin` is
/// the framed source pixel of the layer's texel (0, 0).
fn resample(engine: &mut EngineInner, id: &str, size: (u32, u32), json: &str, gains: &[f32], source_origin: (i32, i32), target: Rect) -> Vec<f32> {
    let content = commands::layer::begin_layer_transform(engine, id, 0, 0, size.0, size.1).expect("begin");
    assert_eq!(content.len(), 4, "the layer is lifted");
    commands::layer::prepare_layer_transform_target(engine, id, target.x, target.y, target.width, target.height).expect("target");
    let drawn = commands::layer::composite_layer_transform_lens(engine, json, source_origin.0, source_origin.1, gains);
    commands::layer::drop_float(engine);
    drawn.expect("lens");
    let bounds = commands::layer::get_layer_engine_bounds(engine, id).expect("bounds");
    let (lx, ly, lw, lh) = (bounds[0], bounds[1], bounds[2] as u32, bounds[3] as u32);
    let texture = engine.layer_textures[id];
    let all = now(engine.gpu().read_rgba_f32(texture, 0, 0, lw, lh));
    crop(&all, lw, Rect::new(target.x - lx, target.y - ly, target.width, target.height))
}

fn crop(pixels: &[f32], width: u32, rect: Rect) -> Vec<f32> {
    (rect.y..rect.y + rect.height as i32)
        .flat_map(|y| {
            let at = ((y as u32 * width + rect.x as u32) * 4) as usize;
            pixels[at..at + rect.width as usize * 4].to_vec()
        })
        .collect()
}

// ---------------------------------------------------------------------------
// The shader against its reference
// ---------------------------------------------------------------------------
//
// The layer is half float: a value keeps 11 significant bits, so one unit
// in the last place is 32 16-bit steps (1/65535) for a value in 0.5..1, 64
// in 1..2, 4 at 0.1. The reference computes in f32 from the same half
// texels as the shader and its result is stored as the GPU stores (to
// nearest, or toward zero on the Apple GPU these were written on; the
// comparison takes whichever fits). What is left is the GPU's own f32
// arithmetic (fused multiply-adds, `pow` in the sRGB curve, the division
// in the homography) moving a value across a half's rounding boundary: at
// most one ulp of the value, on a few values in a hundred. On the Apple GPU
// the mean over every value is 0.02 steps or less and the largest
// difference one ulp (64 steps, on a value above 1); a wrong formula moves
// most values by many steps, which no mean of half a step hides.

#[derive(Clone, Copy, Debug)]
enum HalfRounding {
    Nearest,
    TowardZero,
}

impl HalfRounding {
    fn store(self, v: f32) -> f32 {
        use lopsy_core::half::{f16_to_f32, f32_to_f16};
        match self {
            Self::Nearest => f16_to_f32(f32_to_f16(v)),
            Self::TowardZero => f32::from_bits(v.to_bits() & !0x1fff),
        }
    }
}

/// One unit in the last place of a half at `v`, in 16-bit steps.
fn half_ulp_steps(v: f32) -> f32 {
    let a = v.abs().max(6.1e-5);
    2f32.powi(a.log2().floor() as i32 - 10) * 65535.0
}

/// Most the shader may be off on average, in 16-bit steps: some 20 times
/// what it measures, for GPUs that fuse more of the arithmetic.
const MEAN_TOLERANCE: f32 = 0.5;

/// The shader's result for `case` against the reference's: the mean
/// difference in 16-bit steps over every value, and every value within
/// one half ulp of itself (plus a step).
fn assert_matches_reference(case: &Case) {
    let size = case.size;
    let Some(mut engine) = engine(size.0, size.1) else { return };
    let source = upload(&mut engine, "photo", &case.source(), size, (0, 0));
    let target = case.target();
    let gpu = resample(&mut engine, "photo", size, &case.json(), &case.gains(), (0, 0), target);
    assert_no_gpu_errors();

    let pass = lens::resolve(&case.settings()).expect("resolve");
    let reference = lens::lens_reference(&source, size.0, size.1, [0, 0], &pass, &as_halves(&case.gains()), [target.x, target.y, target.width as i32, target.height as i32]);
    assert_eq!(gpu.len(), reference.len());

    let (rounding, mean, diffs) = [HalfRounding::Nearest, HalfRounding::TowardZero]
        .into_iter()
        .map(|rounding| {
            let diffs: Vec<f32> = gpu.iter().zip(&reference).map(|(g, r)| (g - rounding.store(*r)).abs() * 65535.0).collect();
            let mean = diffs.iter().map(|&d| f64::from(d)).sum::<f64>() / diffs.len() as f64;
            (rounding, mean as f32, diffs)
        })
        .min_by(|a, b| a.1.total_cmp(&b.1))
        .expect("two roundings");
    let max = diffs.iter().copied().fold(0.0f32, f32::max);
    eprintln!("{}: mean {mean:.3} steps, max {max:.1} steps (stored {rounding:?})", case.name);
    assert!(mean <= MEAN_TOLERANCE, "{}: mean difference {mean} 16-bit steps", case.name);
    let (at, over) = diffs
        .iter()
        .enumerate()
        .map(|(i, d)| (i, d - half_ulp_steps(rounding.store(reference[i])) - 1.0))
        .max_by(|a, b| a.1.total_cmp(&b.1))
        .expect("values");
    let pixel = (at / 4) as u32;
    assert!(
        over <= 0.0,
        "{}: value {} of pixel ({}, {}) of the target is {} steps past one half ulp: gpu {}, reference {}",
        case.name,
        at % 4,
        target.x + (pixel % target.width) as i32,
        target.y + (pixel / target.width) as i32,
        over,
        gpu[at],
        reference[at],
    );
}

const REFERENCE_SIZE: (u32, u32) = (160, 112);

#[test]
fn geometry_off_with_a_gain_matches_the_reference() {
    let mut case = Case::new("fall-off and vignetting, no geometry", REFERENCE_SIZE);
    case.falloff = Some((FALLOFF, false));
    case.vignetting = 40.0;
    assert_matches_reference(&case);
    case.name = "darkening vignetting, no geometry";
    case.falloff = None;
    case.vignetting = -60.0;
    assert_matches_reference(&case);
}

#[test]
fn the_files_warp_with_three_planes_matches_the_reference() {
    let mut case = Case::new("the file's warp, three planes", REFERENCE_SIZE);
    case.warp = Some(FILE_WARP);
    assert_matches_reference(&case);
}

#[test]
fn manual_distortion_both_ways_matches_the_reference() {
    for (name, d) in [("manual distortion +", 70.0), ("manual distortion −", -70.0)] {
        let mut case = Case::new(name, REFERENCE_SIZE);
        case.distortion = d;
        case.fringes = 60.0;
        assert_matches_reference(&case);
    }
}

#[test]
fn straighten_and_the_warp_in_one_resample_match_the_reference() {
    let mut case = Case::new("straighten 4.5° with the file's warp", REFERENCE_SIZE);
    case.angle = 4.5;
    case.warp = Some(FILE_WARP);
    assert_matches_reference(&case);
    case.name = "straighten −2° alone";
    case.angle = -2.0;
    case.warp = None;
    case.vignetting = 10.0;
    assert_matches_reference(&case);
}

#[test]
fn fall_off_before_and_after_the_warp_matches_the_reference() {
    for (name, after) in [("fall-off before the warp", false), ("fall-off after the warp", true)] {
        let mut case = Case::new(name, REFERENCE_SIZE);
        case.warp = Some(FILE_WARP);
        case.falloff = Some((FALLOFF, after));
        assert_matches_reference(&case);
    }
}

#[test]
fn an_encoded_layer_matches_the_reference() {
    let mut case = Case::new("encoded, warp and fall-off", REFERENCE_SIZE);
    case.encoded = true;
    case.warp = Some(FILE_WARP);
    case.falloff = Some((FALLOFF, false));
    case.vignetting = -30.0;
    assert_matches_reference(&case);
}

#[test]
fn a_gain_map_with_no_geometry_matches_the_reference() {
    let mut case = Case::new("gain map, no geometry", REFERENCE_SIZE);
    case.gain_map = Some(false);
    assert_matches_reference(&case);
    case.name = "gain map, fall-off and vignetting, no geometry";
    case.falloff = Some((FALLOFF, false));
    case.vignetting = -20.0;
    assert_matches_reference(&case);
}

#[test]
fn a_gain_map_before_and_after_the_warp_matches_the_reference() {
    for (name, after) in [("gain map before the warp, fringes", false), ("gain map after the warp, fringes", true)] {
        let mut case = Case::new(name, REFERENCE_SIZE);
        case.warp = Some(FILE_WARP);
        case.gain_map = Some(after);
        assert_matches_reference(&case);
    }
    let mut case = Case::new("gain map before the warp, one plane, straightened 3°", REFERENCE_SIZE);
    case.warp = Some(FILE_WARP_ONE_PLANE);
    case.gain_map = Some(false);
    case.angle = 3.0;
    assert_matches_reference(&case);
}

#[test]
fn an_encoded_layer_with_a_gain_map_matches_the_reference() {
    let mut case = Case::new("encoded, warp and gain map", REFERENCE_SIZE);
    case.encoded = true;
    case.warp = Some(FILE_WARP);
    case.gain_map = Some(true);
    assert_matches_reference(&case);
}

#[test]
fn a_warp_curve_with_three_planes_matches_the_reference() {
    let mut case = Case::new("warp curve, three planes", REFERENCE_SIZE);
    case.curves = Some(Curves { warp: true, fringes: true, gain: false });
    assert_matches_reference(&case);
    case.name = "warp curve, one plane";
    case.curves = Some(Curves { warp: true, fringes: false, gain: false });
    assert_matches_reference(&case);
}

#[test]
fn a_warp_curve_and_straighten_in_one_resample_match_the_reference() {
    let mut case = Case::new("straighten 3.5° with a warp curve, three planes", REFERENCE_SIZE);
    case.angle = 3.5;
    case.curves = Some(Curves { warp: true, fringes: true, gain: false });
    assert_matches_reference(&case);
}

#[test]
fn a_gain_curve_matches_the_reference() {
    let mut case = Case::new("gain curve, no geometry", REFERENCE_SIZE);
    case.curves = Some(Curves { warp: false, fringes: false, gain: true });
    assert_matches_reference(&case);
    case.name = "gain curve, encoded";
    case.encoded = true;
    assert_matches_reference(&case);
    case.name = "warp and gain curves, encoded";
    case.curves = Some(Curves { warp: true, fringes: true, gain: true });
    assert_matches_reference(&case);
}

#[test]
fn curves_with_the_sliders_match_the_reference() {
    let mut case = Case::new("curves with distortion, fringes and vignetting", REFERENCE_SIZE);
    case.curves = Some(Curves { warp: true, fringes: true, gain: true });
    case.distortion = 40.0;
    case.fringes = -50.0;
    case.vignetting = -30.0;
    assert_matches_reference(&case);
    case.name = "curves with the sliders, straightened −2.5°";
    case.angle = -2.5;
    assert_matches_reference(&case);
}

// ---------------------------------------------------------------------------
// Perspective: a projective toSource
// ---------------------------------------------------------------------------
//
// The host puts the perspective in `toSource` beside Straighten's turn and
// calls the pass with an otherwise identity lens when only perspective is
// in use. The same tolerance as above: the homography's division is the
// one piece of arithmetic that differs, and it moves a position by far
// less than a texel.

/// The tilts: vertical only, horizontal only, both, at the strongest (each
/// part 0.4) and at both ends of `f`, with and without a turn.
const TILTS: [(&str, [f64; 2], f64, f64); 10] = [
    ("perspective, vertical 0.4, f 0.65", [0.0, 0.4], 0.65, 0.0),
    ("perspective, vertical −0.4, f 9.3", [0.0, -0.4], 9.3, 0.0),
    ("perspective, horizontal 0.4, f 0.65", [0.4, 0.0], 0.65, 0.0),
    ("perspective, horizontal −0.4, f 9.3", [-0.4, 0.0], 9.3, 0.0),
    ("perspective, both 0.4, f 0.65", [0.4, 0.4], 0.65, 0.0),
    ("perspective, both 0.4, f 9.3", [0.4, 0.4], 9.3, 0.0),
    ("perspective, both, f 1.2, turned 4°", [-0.25, 0.3], 1.2, 4.0),
    ("perspective, both 0.4, f 0.65, turned −6°", [0.4, -0.4], 0.65, -6.0),
    ("perspective, both 0.4, f 9.3, turned 7.5°", [-0.4, -0.4], 9.3, 7.5),
    ("perspective, vertical 0.4, f 0.65, turned 2°", [0.0, 0.4], 0.65, 2.0),
];

#[test]
fn perspective_alone_matches_the_reference() {
    for (name, g, f, angle) in TILTS {
        let mut case = Case::new(name, REFERENCE_SIZE);
        case.perspective = Some((g, f));
        case.angle = angle;
        let pass = lens::resolve(&case.settings()).expect("resolve");
        assert!(!pass.geometry && pass.same_planes && !pass.gain, "{name}: perspective alone is one read at pf, no gain");
        assert_matches_reference(&case);
    }
}

#[test]
fn perspective_with_the_files_warp_and_a_gain_matches_the_reference() {
    let mut case = Case::new("perspective, the file's warp, fall-off and a gain map before the warp, turned 2.5°", REFERENCE_SIZE);
    case.perspective = Some(([0.3, -0.2], 1.0));
    case.angle = 2.5;
    case.warp = Some(FILE_WARP);
    case.falloff = Some((FALLOFF, false));
    case.gain_map = Some(false);
    assert_matches_reference(&case);
    case.name = "strong perspective, the file's warp, fall-off and a gain map after the warp, vignetting, turned −3°";
    case.perspective = Some(([-0.4, 0.4], 0.65));
    case.angle = -3.0;
    case.falloff = Some((FALLOFF, true));
    case.gain_map = Some(true);
    case.vignetting = 25.0;
    assert_matches_reference(&case);
    case.name = "strong perspective, f 9.3, manual distortion and fringes";
    case.perspective = Some(([0.4, 0.4], 9.3));
    case.angle = 0.0;
    case.warp = None;
    case.falloff = None;
    case.gain_map = None;
    case.vignetting = 0.0;
    case.distortion = -60.0;
    case.fringes = 70.0;
    assert_matches_reference(&case);
}

/// Perspective with a file's radial curves: every position the prefilter
/// takes goes through the curves (the warp curve's scale per plane, the
/// gain curve at each plane's sensor radius).
#[test]
fn perspective_with_radial_curves_matches_the_reference() {
    let mut case = Case::new("strong perspective, warp and gain curves, three planes", REFERENCE_SIZE);
    case.perspective = Some(([0.4, 0.4], 0.65));
    case.curves = Some(Curves { warp: true, fringes: true, gain: true });
    assert_matches_reference(&case);
    case.name = "perspective, curves with the sliders, turned −3.5°";
    case.perspective = Some(([-0.3, 0.4], 1.5));
    case.angle = -3.5;
    case.distortion = 40.0;
    case.fringes = -50.0;
    case.vignetting = -30.0;
    assert_matches_reference(&case);
    case.name = "perspective, gain curve alone, encoded";
    case.perspective = Some(([0.0, -0.4], 9.3));
    case.angle = 0.0;
    case.distortion = 0.0;
    case.fringes = 0.0;
    case.vignetting = 0.0;
    case.curves = Some(Curves { warp: false, fringes: false, gain: true });
    case.encoded = true;
    assert_matches_reference(&case);
}

/// An encoded layer with perspective alone has no gain, so its values are
/// read, not decoded and encoded again (`pass.gain` false, the shader's
/// early return), and match the reference.
#[test]
fn an_encoded_layer_with_perspective_alone_matches_the_reference() {
    let mut case = Case::new("encoded, perspective alone", REFERENCE_SIZE);
    case.encoded = true;
    case.perspective = Some(([0.35, 0.1], 0.65));
    assert!(!lens::resolve(&case.settings()).expect("resolve").gain);
    assert_matches_reference(&case);
    case.name = "encoded, strong perspective, turned 3°";
    case.perspective = Some(([-0.4, 0.4], 9.3));
    case.angle = 3.0;
    assert!(!lens::resolve(&case.settings()).expect("resolve").gain);
    assert_matches_reference(&case);
}

/// Where a destination pixel's source is outside the framed image, or
/// behind the horizon, the layer is transparent: every value 0. Inside it,
/// the opaque photo stays opaque. Where perspective reduces the picture
/// the pixel is prefiltered from positions across its square, so it is
/// judged by its square: wholly outside (every corner past one edge of the
/// frame), transparent; wholly inside, opaque; across the edge, partly
/// covered where it is reduced. A thousandth of a pixel is left either
/// side of the edge (f32 against f64).
#[test]
fn outside_the_frame_and_behind_the_horizon_is_transparent() {
    let mut strong = Case::new("strong perspective, turned 5°", REFERENCE_SIZE);
    strong.perspective = Some(([0.4, 0.4], 0.65));
    strong.angle = 5.0;
    // Beyond what the host makes: the horizon (w = 0) at y = 70, across the
    // destination, with a little of a turn and a stretch in it. (Its x
    // offset is not a round 2: with 2, one of pixel (19, 31)'s positions
    // reads exactly texel 45's centre across, where the 2 × 2 clamp of the
    // read is discontinuous, and the GPU, a last bit off, lands on the
    // other side.)
    let mut horizon = Case::new("the horizon across the destination", REFERENCE_SIZE);
    horizon.homography = Some([1.1, 0.05, 2.013, -0.04, 1.0, 1.0, 0.0, -1.0 / 70.0, 1.0]);
    for case in [strong, horizon] {
        assert_matches_reference(&case);
        let size = case.size;
        let Some(mut engine) = engine(size.0, size.1) else { return };
        upload(&mut engine, "photo", &case.source(), size, (0, 0));
        let target = case.target();
        let gpu = resample(&mut engine, "photo", size, &case.json(), &[], (0, 0), target);
        assert_no_gpu_errors();
        let m = case.to_source();
        let (w, h) = (size.0 as f64, size.1 as f64);
        let at_point = |x: f64, y: f64| {
            let z = m[6] * x + m[7] * y + m[8];
            (z > 0.0).then(|| [(m[0] * x + m[1] * y + m[2]) / z, (m[3] * x + m[4] * y + m[5]) / z])
        };
        let (mut clear, mut behind, mut opaque, mut partial) = (0, 0, 0, 0);
        for j in 0..target.height {
            for i in 0..target.width {
                let (x, y) = (f64::from(target.x) + f64::from(i) + 0.5, f64::from(target.y) + f64::from(j) + 0.5);
                let at = ((j * target.width + i) * 4) as usize;
                let value = &gpu[at..at + 4];
                if at_point(x, y).is_none() {
                    assert_eq!(value, [0.0; 4], "{}: ({x}, {y}) is behind the horizon", case.name);
                    behind += 1;
                    continue;
                }
                let corners: Option<Vec<[f64; 2]>> = [(-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)].iter().map(|(dx, dy)| at_point(x + dx, y + dy)).collect();
                let Some(corners) = corners else { continue };
                let past = |f: &dyn Fn(&[f64; 2]) -> bool| corners.iter().all(f);
                let outside = past(&|q| q[0] < -1e-3) || past(&|q| q[1] < -1e-3) || past(&|q| q[0] > w + 1e-3) || past(&|q| q[1] > h + 1e-3);
                let inside = past(&|q| q[0] > 1e-3 && q[1] > 1e-3 && q[0] < w - 1e-3 && q[1] < h - 1e-3);
                if outside {
                    assert_eq!(value, [0.0; 4], "{}: ({x}, {y}) reads only outside the frame", case.name);
                    clear += 1;
                } else if inside {
                    assert_eq!(value[3], 1.0, "{}: ({x}, {y}) reads only inside the frame", case.name);
                    opaque += 1;
                } else if value[3] > 0.0 && value[3] < 1.0 {
                    partial += 1;
                }
            }
        }
        eprintln!("{}: {opaque} opaque, {partial} partly covered, {clear} transparent outside the frame, {behind} behind the horizon", case.name);
        assert!(clear > 0 && opaque > 0, "{}: the frame's edge crosses the destination", case.name);
        if case.homography.is_some() {
            assert!(behind > 0, "{}: the horizon crosses the destination", case.name);
        } else {
            assert!(partial > 0, "{}: the reduced side's edge is antialiased", case.name);
        }
    }
}

/// A reduced pixel across the frame's edge is antialiased, not darkened:
/// over a photo of one colour its alpha is the share of its positions
/// inside and its colour is the photo's, to the half float's precision.
#[test]
fn a_reduced_pixel_across_the_edge_keeps_the_insides_colour() {
    let mut case = Case::new("strong perspective, one colour", REFERENCE_SIZE);
    case.perspective = Some(([0.4, 0.4], 0.65));
    case.angle = -3.0;
    let size = case.size;
    let colour = [0.6f32, 0.3, 1.3];
    let pixels: Vec<f32> = (0..size.0 * size.1).flat_map(|_| [colour[0], colour[1], colour[2], 1.0]).collect();
    let Some(mut engine) = engine(size.0, size.1) else { return };
    let source = upload(&mut engine, "photo", &pixels, size, (0, 0));
    let target = case.target();
    let gpu = resample(&mut engine, "photo", size, &case.json(), &[], (0, 0), target);
    assert_no_gpu_errors();
    let stored = &source[0..3];
    let mut alphas = std::collections::BTreeSet::new();
    for v in gpu.chunks(4).filter(|v| v[3] > 0.0 && v[3] < 1.0) {
        alphas.insert((v[3] * 9.0).round() as i32);
        for k in 0..3 {
            let ulp = half_ulp_steps(stored[k]) / 65535.0;
            assert!((v[k] - stored[k]).abs() <= ulp, "{v:?}: the inside's colour is {stored:?}");
        }
    }
    eprintln!("{}: partly covered pixels with alpha in ninths {alphas:?}", case.name);
    assert!(alphas.len() >= 3, "a range of coverage: {alphas:?}");
}

/// Gains that do not fit the settings are refused with a sentence, and the
/// layer is left as it was.
#[test]
fn gains_that_do_not_fit_the_settings_are_refused() {
    let mut case = Case::new("refused", (40, 30));
    case.gain_map = Some(false);
    let Some(mut engine) = engine(case.size.0, case.size.1) else { return };
    upload(&mut engine, "photo", &case.source(), case.size, (0, 0));
    commands::layer::begin_layer_transform(&mut engine, "photo", 0, 0, 40, 30).expect("begin");
    commands::layer::prepare_layer_transform_target(&mut engine, "photo", 0, 0, 40, 30).expect("target");
    let short = commands::layer::composite_layer_transform_lens(&mut engine, &case.json(), 0, 0, &case.gains()[..10]).unwrap_err();
    assert!(short.contains("needs 162 gains, not 10"), "{short}");
    let missing = commands::layer::composite_layer_transform_lens(&mut engine, &case.json(), 0, 0, &[]).unwrap_err();
    assert!(missing.contains("needs 162 gains, not 0"), "{missing}");
    let extra = commands::layer::composite_layer_transform_lens(&mut engine, &Case::new("plain", (40, 30)).json(), 0, 0, &[1.0; 3]).unwrap_err();
    assert!(extra.contains("no gain map"), "{extra}");
    commands::layer::drop_float(&mut engine);
    assert_no_gpu_errors();
}

// ---------------------------------------------------------------------------
// Tiles
// ---------------------------------------------------------------------------

/// The cuts of `0..len` into `n` uneven parts.
fn cuts(len: u32, parts: &[f64]) -> Vec<i32> {
    let mut at = vec![0];
    at.extend(parts.iter().map(|f| (len as f64 * f).round() as i32));
    at.push(len as i32);
    at
}

/// `target` cut into rectangles: an uneven 4 × 3 grid, so some touch each
/// edge and two lie in the interior, which assembles the whole.
fn rectangles(target: Rect) -> Vec<Rect> {
    let xs = cuts(target.width, &[0.23, 0.51, 0.77]);
    let ys = cuts(target.height, &[0.31, 0.64]);
    let mut out = Vec::new();
    for row in ys.windows(2) {
        for col in xs.windows(2) {
            out.push(Rect::new(target.x + col[0], target.y + row[0], (col[1] - col[0]) as u32, (row[1] - row[0]) as u32));
        }
    }
    out
}

/// `rect` of a `width`-wide picture, or of the target when `rect` is in
/// T's pixels and `origin` the target's.
fn crop_at(pixels: &[f32], width: u32, origin: (i32, i32), rect: Rect) -> Vec<f32> {
    crop(pixels, width, Rect::new(rect.x - origin.0, rect.y - origin.1, rect.width, rect.height))
}

/// `case` resampled whole, then rectangle by rectangle, each from only its
/// source window (clipped to the framed image, uploaded as its own layer,
/// placed elsewhere in the document), and assembled: every bit the same.
fn assert_tiles_equal_the_whole(case: &Case) {
    let size = case.size;
    let pixels = case.source();
    let json = case.json();
    let gains = case.gains();
    let settings = case.settings();
    let target = case.target();

    let Some(mut engine) = engine(size.0, size.1) else { return };
    upload(&mut engine, "whole", &pixels, size, (0, 0));
    let whole = resample(&mut engine, "whole", size, &json, &gains, (0, 0), target);

    let mut assembled = vec![f32::NAN; whole.len()];
    for (i, rect) in rectangles(target).into_iter().enumerate() {
        let [x0, y0, x1, y1] = lens::source_window(&settings, [rect.x, rect.y, rect.width as i32, rect.height as i32]).expect("window");
        let (x0, y0) = (x0.clamp(0, size.0 as i32), y0.clamp(0, size.1 as i32));
        let (x1, y1) = (x1.clamp(0, size.0 as i32), y1.clamp(0, size.1 as i32));
        assert!(x1 > x0 && y1 > y0, "{}: rectangle {i} reads some of the source", case.name);
        let window = Rect::new(x0, y0, (x1 - x0) as u32, (y1 - y0) as u32);
        let part = crop(&pixels, size.0, window);
        // Half the windows sit at their own place, half over their tile:
        // where the layer is must not matter, only the source origin.
        let at = if i % 2 == 0 { (window.x, window.y) } else { (rect.x - 7, rect.y + 3) };
        let id = format!("tile{i}");
        upload(&mut engine, &id, &part, (window.width, window.height), at);
        let tile = resample(&mut engine, &id, (window.width, window.height), &json, &gains, (window.x, window.y), rect);
        commands::layer::remove_layer(&mut engine, &id);
        for row in 0..rect.height {
            let from = (row * rect.width * 4) as usize;
            let to = ((((rect.y - target.y) as u32 + row) * target.width + (rect.x - target.x) as u32) * 4) as usize;
            assembled[to..to + rect.width as usize * 4].copy_from_slice(&tile[from..from + rect.width as usize * 4]);
        }
        let expected = crop_at(&whole, target.width, (target.x, target.y), rect);
        let differ = tile.iter().zip(&expected).filter(|(a, b)| a.to_bits() != b.to_bits()).count();
        if differ > 0 {
            let first = tile.iter().zip(&expected).position(|(a, b)| a.to_bits() != b.to_bits()).expect("one differs");
            let pixel = (first / 4) as u32;
            panic!(
                "{}: rectangle {i} {rect:?} (window {window:?}) differs from the whole in {differ} values; first at ({}, {}) value {}: {} against {}",
                case.name,
                rect.x + (pixel % rect.width) as i32,
                rect.y + (pixel / rect.width) as i32,
                first % 4,
                tile[first],
                expected[first],
            );
        }
    }
    assert_no_gpu_errors();
    let differ = assembled.iter().zip(&whole).filter(|(a, b)| a.to_bits() != b.to_bits()).count();
    eprintln!("{}: {} rectangles assembled, {differ} values differ", case.name, rectangles(target).len());
    assert_eq!(differ, 0, "{}: the assembly differs from the whole", case.name);
}

const TILE_SIZE: (u32, u32) = (512, 384);

#[test]
fn tiles_equal_the_whole_with_the_files_warp_and_fringes() {
    let mut case = Case::new("warp with fringes, fall-off", TILE_SIZE);
    case.warp = Some(FILE_WARP);
    case.falloff = Some((FALLOFF, true));
    assert_tiles_equal_the_whole(&case);
    case.name = "warp with fringes, straightened 3.2°";
    case.angle = 3.2;
    assert_tiles_equal_the_whole(&case);
}

#[test]
fn tiles_equal_the_whole_without_fringes() {
    let mut case = Case::new("one-plane warp, vignetting", TILE_SIZE);
    case.warp = Some(FILE_WARP_ONE_PLANE);
    case.vignetting = 35.0;
    assert_tiles_equal_the_whole(&case);
    case.name = "one-plane warp, straightened −1.7°";
    case.angle = -1.7;
    assert_tiles_equal_the_whole(&case);
}

#[test]
fn tiles_equal_the_whole_with_manual_corrections() {
    let mut case = Case::new("manual distortion and fringes, straightened 6°", TILE_SIZE);
    case.distortion = -55.0;
    case.fringes = 80.0;
    case.vignetting = -25.0;
    case.angle = 6.0;
    assert_tiles_equal_the_whole(&case);
}

#[test]
fn tiles_equal_the_whole_with_a_gain_map() {
    let mut case = Case::new("gain map before the warp, fringes", TILE_SIZE);
    case.warp = Some(FILE_WARP);
    case.gain_map = Some(false);
    assert_tiles_equal_the_whole(&case);
    case.name = "gain map after the warp, fringes, straightened 2.2°";
    case.gain_map = Some(true);
    case.angle = 2.2;
    assert_tiles_equal_the_whole(&case);
    case.name = "gain map alone, encoded";
    case.warp = None;
    case.angle = 0.0;
    case.encoded = true;
    assert_tiles_equal_the_whole(&case);
}

#[test]
fn tiles_equal_the_whole_with_curves() {
    let mut case = Case::new("warp curve with fringes, gain curve", TILE_SIZE);
    case.curves = Some(Curves { warp: true, fringes: true, gain: true });
    assert_tiles_equal_the_whole(&case);
    case.name = "curves, straightened 2.8°, vignetting";
    case.angle = 2.8;
    case.vignetting = 20.0;
    assert_tiles_equal_the_whole(&case);
}

#[test]
fn encoded_tiles_equal_the_whole() {
    let mut case = Case::new("encoded, warp with fringes, fall-off", TILE_SIZE);
    case.encoded = true;
    case.warp = Some(FILE_WARP);
    case.falloff = Some((FALLOFF, false));
    assert_tiles_equal_the_whole(&case);
    case.name = "encoded, straightened 2.5°, vignetting";
    case.warp = None;
    case.falloff = None;
    case.vignetting = 50.0;
    case.angle = 2.5;
    assert_tiles_equal_the_whole(&case);
}

#[test]
fn tiles_equal_the_whole_under_perspective() {
    let mut case = Case::new("strong perspective alone, f 0.65", TILE_SIZE);
    case.perspective = Some(([0.4, 0.4], 0.65));
    assert_tiles_equal_the_whole(&case);
    case.name = "strong perspective alone, f 9.3, turned −4°";
    case.perspective = Some(([-0.4, 0.4], 9.3));
    case.angle = -4.0;
    assert_tiles_equal_the_whole(&case);
    case.name = "perspective alone, encoded, turned 1.5°";
    case.perspective = Some(([0.0, -0.4], 0.65));
    case.angle = 1.5;
    case.encoded = true;
    assert_tiles_equal_the_whole(&case);
}

#[test]
fn tiles_equal_the_whole_under_perspective_with_the_files_warp_and_fringes() {
    let mut case = Case::new("perspective, warp with fringes, fall-off, turned −2.5°", TILE_SIZE);
    case.perspective = Some(([-0.3, 0.4], 1.5));
    case.angle = -2.5;
    case.warp = Some(FILE_WARP);
    case.falloff = Some((FALLOFF, true));
    assert_tiles_equal_the_whole(&case);
    case.name = "strong perspective, warp with fringes, gain map before the warp";
    case.perspective = Some(([0.4, -0.4], 0.65));
    case.angle = 0.0;
    case.falloff = None;
    case.gain_map = Some(false);
    assert_tiles_equal_the_whole(&case);
}

#[test]
fn tiles_equal_the_whole_under_perspective_with_radial_curves() {
    let mut case = Case::new("strong perspective, warp and gain curves, three planes", TILE_SIZE);
    case.perspective = Some(([0.4, -0.4], 0.65));
    case.curves = Some(Curves { warp: true, fringes: true, gain: true });
    assert_tiles_equal_the_whole(&case);
    case.name = "perspective, curves with the file's warp and the sliders, turned 2°";
    case.perspective = Some(([-0.3, 0.4], 1.5));
    case.angle = 2.0;
    case.warp = Some(FILE_WARP);
    case.fringes = 30.0;
    case.vignetting = 20.0;
    assert_tiles_equal_the_whole(&case);
}

// ---------------------------------------------------------------------------
// Nothing to do
// ---------------------------------------------------------------------------

#[test]
fn with_nothing_to_do_the_layer_comes_back_unchanged() {
    for encoded in [false, true] {
        let mut case = Case::new("identity", (97, 61));
        case.encoded = encoded;
        let Some(mut engine) = engine(case.size.0, case.size.1) else { return };
        let source = upload(&mut engine, "photo", &case.source(), case.size, (0, 0));
        let target = Rect::new(0, 0, case.size.0, case.size.1);
        let out = resample(&mut engine, "photo", case.size, &case.json(), &[], (0, 0), target);
        assert_no_gpu_errors();
        let differ = out.iter().zip(&source).filter(|(a, b)| a.to_bits() != b.to_bits()).count();
        assert_eq!(differ, 0, "encoded {encoded}: {differ} values changed");
    }
}
