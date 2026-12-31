//! Gaussian Blur, Box Blur, Unsharp Mask and Bloom against CPU references on
//! a real GPU, with no browser: `cargo test -p lopsy-engine --features native --test blur`.
//!
//! The blur shaders sample at most 63 texels a side, and the radius sliders
//! go to 5000. These check the pixels on both sides of that limit: against
//! a true average or the exact Gaussian kernel, on detail one to three
//! texels wide, across a transparent edge and at the picture's border.
//!
//! A machine with no GPU adapter skips them: every test returns early with
//! a note on stderr, unless `LOPSY_REQUIRE_GPU=1` (`support/gpu.rs`).

#[path = "support/gpu.rs"]
mod gpu;

use std::cell::RefCell;
use std::future::Future;
use std::task::{Context, Poll, Waker};

use lopsy_core::filters::blur::gaussian_kernel;
use lopsy_engine::engine::EngineInner;
use lopsy_engine::gpu::context::GpuContext;
use lopsy_engine::gpu::read::Read;
use lopsy_engine::gpu::shader::ShaderPrograms;
use lopsy_engine::{commands, host};

thread_local! {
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

fn engine(width: u32, height: u32) -> Option<EngineInner> {
    host::install(host::Host { log: record, now_ms: || 0.0, gpu_lost: |_, _, _| {} });
    ERRORS.with_borrow_mut(Vec::clear);
    let ctx = match block_on(GpuContext::headless()) {
        Ok(ctx) => ctx,
        Err(reason) => {
            gpu::no_adapter("a blur test", &reason.to_string());
            return None;
        }
    };
    gpu::on_gpu();
    let shaders = ShaderPrograms::compile_all(&ctx).expect("shaders compile");
    let mut engine = EngineInner::new(ctx, shaders).expect("engine starts");
    engine.set_document_size(width, height).expect("document size");
    Some(engine)
}

fn now<T: 'static>(read: Read<T>) -> T {
    block_on(read).expect("readback")
}

/// Straight RGBA in 0..1, row by row.
#[derive(Clone)]
struct Picture {
    w: usize,
    h: usize,
    px: Vec<[f64; 4]>,
}

impl Picture {
    fn new(w: usize, h: usize, at: impl Fn(usize, usize) -> [f64; 4]) -> Self {
        Self { w, h, px: (0..w * h).map(|i| at(i % w, i / w)).collect() }
    }

    fn at(&self, x: usize, y: usize) -> [f64; 4] {
        self.px[y * self.w + x]
    }

    fn premultiplied(&self) -> Self {
        let px = self.px.iter().map(|&[r, g, b, a]| [r * a, g * a, b * a, a]).collect();
        Self { px, ..*self }
    }

    fn straight(&self) -> Self {
        let px = self.px.iter().map(|&[r, g, b, a]| if a > 0.0 { [r / a, g / a, b / a, a] } else { [0.0; 4] }).collect();
        Self { px, ..*self }
    }

    fn transposed(&self) -> Self {
        Self::new(self.h, self.w, |x, y| self.at(y, x))
    }

    /// What `filter` leaves of a layer that holds this picture and fills
    /// the document. `None` with no GPU.
    fn filtered(&self, filter: impl Fn(&mut EngineInner, &str)) -> Option<Self> {
        let (w, h) = (self.w as u32, self.h as u32);
        let mut engine = engine(w, h)?;
        let layer = format!(
            r#"{{"id":"art","name":"art","layer_type":"Raster","visible":true,"locked":false,
                "opacity":1,"blend_mode":"Normal","x":0,"y":0,"width":{w},"height":{h},
                "clip_to_below":false,"mask":null}}"#
        );
        commands::layer::add_layer(&mut engine, &layer).expect("layer");
        let bytes: Vec<u8> = self.px.iter().flatten().map(|v| (v * 255.0).round() as u8).collect();
        commands::layer::upload_layer_pixels(&mut engine, "art", &bytes, w, h, 0, 0).expect("pixels");
        filter(&mut engine, "art");
        let floats = now(engine.gpu().read_rgba_f32(engine.layer_textures["art"], 0, 0, w, h));
        let errors = ERRORS.with_borrow(Vec::clone);
        assert!(errors.is_empty(), "the engine logged errors: {errors:#?}");
        let px = floats.chunks_exact(4).map(|p| [p[0], p[1], p[2], p[3]].map(f64::from)).collect();
        Some(Self { px, ..*self })
    }
}

/// `blur_row` over every row, then over every column, of the premultiplied
/// picture.
fn separable(picture: &Picture, blur_row: impl Fn(&[[f64; 4]]) -> Vec<[f64; 4]>) -> Picture {
    let rows = |p: &Picture| Picture { px: p.px.chunks_exact(p.w).flat_map(&blur_row).collect(), ..*p };
    rows(&rows(&picture.premultiplied()).transposed()).transposed().straight()
}

/// The average of the `2 * radius + 1` texels round each, the border's
/// texel repeated outside the picture.
fn true_box_blur(picture: &Picture, radius: usize) -> Picture {
    separable(picture, |row| {
        let mut sums = vec![[0.0f64; 4]];
        for i in 0..row.len() + 2 * radius {
            let texel = row[i.saturating_sub(radius).min(row.len() - 1)];
            let last = sums[i];
            sums.push(std::array::from_fn(|c| last[c] + texel[c]));
        }
        let width = 2 * radius + 1;
        (0..row.len()).map(|x| std::array::from_fn(|c| (sums[x + width][c] - sums[x][c]) / width as f64)).collect()
    })
}

/// The exact Gaussian of any radius, the border's texel repeated outside.
fn true_gaussian_blur(picture: &Picture, radius: usize) -> Picture {
    let kernel = gaussian_kernel(radius as u32);
    separable(picture, |row| {
        (0..row.len())
            .map(|x| {
                let mut sum = [0.0f64; 4];
                for (k, &weight) in kernel.iter().enumerate() {
                    let texel = row[(x + k).saturating_sub(radius).min(row.len() - 1)];
                    for c in 0..4 {
                        sum[c] += texel[c] * f64::from(weight);
                    }
                }
                sum
            })
            .collect()
    })
}

fn true_unsharp_mask(picture: &Picture, radius: usize, amount: f64) -> Picture {
    let blurred = true_gaussian_blur(picture, radius);
    Picture::new(picture.w, picture.h, |x, y| {
        let (p, b) = (picture.at(x, y), blurred.at(x, y));
        std::array::from_fn(|c| if c == 3 { p[3] } else { (p[c] + (p[c] - b[c]) * amount).clamp(0.0, 1.0) })
    })
}

/// `filters/bloom_threshold.wgsl`, a Gaussian and `filters/bloom_combine.wgsl`.
fn true_bloom(picture: &Picture, threshold: f64, soft_knee: f64, radius: usize, intensity: f64) -> Picture {
    let bright = Picture::new(picture.w, picture.h, |x, y| {
        let [r, g, b, a] = picture.at(x, y);
        let brightness = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        let knee = threshold * soft_knee;
        let soft = ((brightness - (threshold - knee)) / (2.0 * knee + 0.0001)).clamp(0.0, 1.0).powi(2);
        [r, g, b, a * if brightness >= threshold { 1.0 } else { soft }]
    });
    let glow = true_gaussian_blur(&bright, radius);
    Picture::new(picture.w, picture.h, |x, y| {
        let (p, g) = (picture.at(x, y), glow.at(x, y));
        let cover = (g[3] * intensity).clamp(0.0, 1.0);
        let light: [f64; 3] = std::array::from_fn(|c| p[c] * p[3] + g[c] * g[3] * intensity);
        let a = light.iter().fold(p[3] + cover * (1.0 - p[3]), |a, &v| a.max(v)).min(1.0);
        if a > 0.0 { [light[0].min(a) / a, light[1].min(a) / a, light[2].min(a) / a, a] } else { [0.0; 4] }
    })
}

/// The mean and the largest difference of two pictures, premultiplied, in
/// steps of an 8-bit channel.
fn difference(a: &Picture, b: &Picture) -> (f64, f64) {
    let (a, b) = (a.premultiplied(), b.premultiplied());
    let off = a.px.iter().flatten().zip(b.px.iter().flatten()).map(|(a, b)| (a - b).abs() * 255.0);
    let (sum, worst) = off.fold((0.0, 0.0f64), |(sum, worst), d| (sum + d, worst.max(d)));
    (sum / (a.px.len() * 4) as f64, worst)
}

fn assert_close(what: &str, gpu: &Picture, expected: &Picture, mean: f64, worst: f64) {
    let (m, w) = difference(gpu, expected);
    eprintln!("{what}: mean {m:.3}, worst {w:.2} of 255");
    assert!(m <= mean && w <= worst, "{what}: mean {m:.3} (at most {mean}), worst {w:.2} (at most {worst}) of 255");
}

fn noise(x: usize, y: usize, k: u32) -> f64 {
    f64::from(lopsy_core::finish::hash(x as u32, y as u32, k))
}

/// Opaque. Each channel has detail of its own size, with hard blocks behind
/// it: one-texel stripes, blocks two texels wide, stripes three apart. The
/// lower half has noise instead.
fn detailed(w: usize, h: usize) -> Picture {
    Picture::new(w, h, |x, y| {
        let block = if (x / 90 + y / 70) % 2 == 0 { 0.1 } else { 0.5 };
        let fine = if y < h / 2 {
            [(x + y) % 2, (x / 2 + y / 2) % 2, usize::from(x % 3 == 0 || y % 3 == 0)].map(|v| v as f64)
        } else {
            [1, 2, 3].map(|k| noise(x, y, k))
        };
        [block + 0.5 * fine[0], block + 0.5 * fine[1], block + 0.5 * fine[2], 1.0].map(|v| (v * 255.0).round() / 255.0)
    })
}

/// [`detailed`], cut out: opaque left of a slanted edge, half covered in a
/// band beside it, then clear, with black under it.
fn cut_out(w: usize, h: usize) -> Picture {
    let picture = detailed(w, h);
    Picture::new(w, h, |x, y| {
        let edge = w / 2 + y / 4;
        let [r, g, b, _] = picture.at(x, y);
        match x {
            _ if x < edge => [r, g, b, 1.0],
            _ if x < edge + 20 => [r, g, b, 128.0 / 255.0],
            _ => [0.0; 4],
        }
    })
}

/// Bloom's input: bright squares of one to twelve texels on a dark ground,
/// opaque or, right of the middle, clear. No brightness is near a threshold
/// of a half, where a rounding would decide whether a texel glows.
fn lights(w: usize, h: usize) -> Picture {
    Picture::new(w, h, |x, y| {
        let size = [1, 2, 12][(x / 40 + y / 40) % 3];
        if x % 40 < size && y % 40 < size {
            [1.0, 240.0 / 255.0, 200.0 / 255.0, 1.0]
        } else if x < w / 2 {
            [20.0 / 255.0, 20.0 / 255.0, 30.0 / 255.0, 1.0]
        } else {
            [0.0; 4]
        }
    })
}

fn gaussian_blurred(picture: &Picture, radius: u32) -> Option<Picture> {
    picture.filtered(|engine, layer| commands::filter::blur::filter_gaussian_blur(engine, layer, radius))
}

fn box_blurred(picture: &Picture, radius: u32) -> Option<Picture> {
    picture.filtered(|engine, layer| commands::filter::blur::filter_box_blur(engine, layer, radius))
}

fn unsharp_masked(picture: &Picture, radius: u32, amount: f32) -> Option<Picture> {
    picture.filtered(|engine, layer| commands::filter::blur::filter_unsharp_mask(engine, layer, radius, amount, 0))
}

fn bloomed(picture: &Picture, radius: u32) -> Option<Picture> {
    picture.filtered(|engine, layer| commands::filter::stylize::filter_bloom(engine, layer, 0.5, 0.5, radius, 1.0))
}

#[test]
fn gaussian_blur_is_the_exact_kernel_at_every_radius() {
    // Up to 63 every texel is a tap. Above it the worst texels are where a
    // tap straddles the picture's border and reads the border's own texel
    // alone. The mean is the half-float rounding of up to four passes, an
    // eighth of a step each. The largest radius reaches past the picture.
    for (radius, worst) in [(5, 0.6), (63, 0.6), (64, 3.0), (65, 3.0), (100, 3.0), (190, 3.0), (191, 3.0), (400, 3.0)] {
        for (name, picture) in [("detail", detailed(420, 300)), ("cut out", cut_out(420, 300))] {
            let Some(gpu) = gaussian_blurred(&picture, radius) else { return };
            let expected = true_gaussian_blur(&picture, radius as usize);
            assert_close(&format!("gaussian {radius}, {name}"), &gpu, &expected, 0.5, worst);
        }
    }
}

#[test]
fn gaussian_blur_is_a_third_of_its_radius_strong() {
    // How far a blurred step edge spreads: the standard deviation of its
    // slope is the blur's sigma.
    let step = Picture::new(1200, 4, |x, _| if x < 600 { [0.0, 0.0, 0.0, 1.0] } else { [1.0; 4] });
    for radius in [62, 63, 64, 65, 100, 200, 400] {
        let Some(gpu) = gaussian_blurred(&step, radius) else { return };
        let slope = |x: usize| gpu.at(x + 1, 2)[0] - gpu.at(x, 2)[0];
        let variance: f64 = (0..1199).map(|x| (x as f64 - 599.0).powi(2) * slope(x)).sum();
        let (sigma, expected) = (variance.sqrt(), f64::from(radius) / 3.0);
        eprintln!("gaussian {radius}: sigma {sigma:.2}, a third of the radius is {expected:.2}");
        assert!((sigma / expected - 1.0).abs() < 0.02, "radius {radius}: sigma {sigma:.2}, not {expected:.2}");
    }
}

#[test]
fn gaussian_blur_averages_fine_stripes_away() {
    for period in [2, 3, 4, 7] {
        let white = period / 2;
        let stripes = Picture::new(900, 4, |x, _| if x % period < white { [1.0; 4] } else { [0.0, 0.0, 0.0, 1.0] });
        for radius in [63, 64, 65, 100, 126, 127, 189, 200, 300, 400] {
            let Some(gpu) = gaussian_blurred(&stripes, radius) else { return };
            let average = white as f64 / period as f64;
            // Away from the border, whose repeated texel is not the average.
            let off = (400..500).map(|x| (gpu.at(x, 2)[0] - average).abs() * 255.0).fold(0.0, f64::max);
            assert!(off <= 1.0, "stripes {period} apart, radius {radius}: {off:.2} of 255 from their average");
        }
    }
}

#[test]
fn gaussian_blur_keeps_a_colour_beside_clear_texels_and_at_the_border() {
    let red = [230.0 / 255.0, 40.0 / 255.0, 20.0 / 255.0, 1.0];
    let half = Picture::new(420, 60, |x, _| if x < 210 { red } else { [0.0; 4] });
    let flat = Picture::new(420, 60, |_, _| red);
    for radius in [63, 64, 100, 400] {
        let (Some(gpu), Some(whole)) = (gaussian_blurred(&half, radius), gaussian_blurred(&flat, radius)) else { return };
        for (name, picture) in [("half clear", &gpu), ("opaque", &whole)] {
            // Fainter texels are too few steps of a half float to have a colour.
            for (i, px) in picture.px.iter().enumerate().filter(|(_, px)| px[3] > 0.02) {
                let off = (0..3).map(|c| (px[c] - red[c]).abs() * 255.0).fold(0.0, f64::max);
                assert!(off <= 1.0, "radius {radius}, {name}: {px:?} at x = {}", i % 420);
            }
        }
        assert!(whole.px.iter().all(|px| px[3] > 0.999), "radius {radius}: the border of an opaque picture fades");
        assert!(gpu.at(180, 30)[3] < 0.95 && gpu.at(240, 30)[3] > 0.05, "radius {radius}: the edge is not blurred");
    }
}

#[test]
fn gaussian_blur_is_mixed_through_a_soft_selection_once() {
    // The selection fades in from x = 110 to x = 310, and stops short of
    // the last rows.
    let (w, h) = (420, 300);
    let selected = |x: usize, y: usize| if y < 280 { ((x as f64 - 110.0) / 200.0 * 255.0).clamp(0.0, 255.0).round() } else { 0.0 };
    let mask: Vec<u8> = (0..w * h).map(|i| selected(i % w, i / w) as u8).collect();
    let picture = cut_out(w, h);
    for (radius, worst) in [(63, 0.6), (64, 3.0), (100, 3.0), (400, 3.0)] {
        let blurred = picture.filtered(|engine, layer| {
            commands::selection::set_selection_mask(engine, &mask, w as u32, h as u32);
            commands::filter::blur::filter_gaussian_blur(engine, layer, radius);
        });
        let Some(gpu) = blurred else { return };
        let whole = true_gaussian_blur(&picture, radius as usize);
        let expected = Picture::new(w, h, |x, y| {
            let (p, b, m) = (picture.at(x, y), whole.at(x, y), selected(x, y) / 255.0);
            std::array::from_fn(|c| p[c] + (b[c] - p[c]) * m)
        });
        assert_close(&format!("gaussian {radius}, soft selection"), &gpu, &expected, 0.5, worst);
    }
}

#[test]
fn box_blur_is_the_true_average_at_every_radius() {
    // Up to 63 every texel is a tap: only half-float rounding is left.
    // Above it a tap is an average of a few texels, and the outermost one,
    // or one that straddles the picture's border, is not all inside.
    for (radius, worst) in [(5, 0.5), (63, 0.5), (64, 2.0), (65, 2.0), (100, 2.0), (190, 2.0)] {
        for (name, picture) in [("detail", detailed(420, 300)), ("cut out", cut_out(420, 300))] {
            let Some(gpu) = box_blurred(&picture, radius) else { return };
            let expected = true_box_blur(&picture, radius as usize);
            assert_close(&format!("box {radius}, {name}"), &gpu, &expected, 0.3, worst);
        }
    }
}

#[test]
fn box_blur_is_the_true_average_at_radii_as_large_as_the_picture() {
    let picture = cut_out(1700, 500);
    for radius in [700, 5000] {
        let Some(gpu) = box_blurred(&picture, radius) else { return };
        assert_close(&format!("box {radius}"), &gpu, &true_box_blur(&picture, radius as usize), 0.3, 2.0);
    }
}

#[test]
fn box_blur_grows_past_the_taps_of_one_pass() {
    // The width of a blurred step edge is the box's own width.
    let step = Picture::new(700, 4, |x, _| if x < 350 { [0.0, 0.0, 0.0, 1.0] } else { [1.0; 4] });
    for radius in [63, 64, 65, 100, 200] {
        let Some(gpu) = box_blurred(&step, radius) else { return };
        let ramp = (0..700).filter(|&x| (0.001..0.999).contains(&gpu.at(x, 2)[0])).count();
        assert!(ramp.abs_diff(2 * radius as usize) <= 4, "radius {radius}: a ramp of {ramp} texels");
    }
}

#[test]
fn unsharp_mask_matches_its_cpu_reference() {
    // Above 63 the worst texels are beside the border, where a tap that
    // straddles it reads the border's own texel alone.
    let picture = detailed(420, 300);
    for (radius, worst) in [(1, 0.6), (3, 0.6), (31, 0.6), (40, 0.6), (63, 0.6), (64, 3.0), (100, 3.0), (250, 3.0)] {
        let Some(gpu) = unsharp_masked(&picture, radius, 1.0) else { return };
        let expected = true_unsharp_mask(&picture, radius as usize, 1.0);
        assert_close(&format!("unsharp mask {radius}"), &gpu, &expected, 0.1, worst);
    }
}

#[test]
fn unsharp_mask_leaves_flat_colour_alone() {
    let flat = Picture::new(64, 48, |_, _| [180.0 / 255.0, 90.0 / 255.0, 30.0 / 255.0, 1.0]);
    for radius in [3, 40, 63, 64, 400] {
        // Five times the blur's half-float rounding.
        let Some(gpu) = unsharp_masked(&flat, radius, 5.0) else { return };
        assert_close(&format!("flat, unsharp mask {radius}"), &gpu, &flat, 1.0, 1.0);
    }
}

#[test]
fn bloom_matches_its_cpu_reference_to_the_top_of_its_slider() {
    // At 64 the worst texels are beside a light on the border, as with
    // Unsharp Mask.
    let picture = lights(420, 300);
    for (radius, worst) in [(15, 0.6), (63, 0.6), (64, 5.0)] {
        let Some(gpu) = bloomed(&picture, radius) else { return };
        assert_close(&format!("bloom {radius}"), &gpu, &true_bloom(&picture, 0.5, 0.5, radius as usize, 1.0), 0.05, worst);
    }
}

#[test]
fn nothing_jumps_between_radius_63_and_64() {
    // One more texel of radius moves the picture about as far here as it
    // does one radius lower.
    let picture = cut_out(420, 300);
    let filters: [(&str, &dyn Fn(u32) -> Option<Picture>); 4] = [
        ("gaussian blur", &|radius| gaussian_blurred(&picture, radius)),
        ("box blur", &|radius| box_blurred(&picture, radius)),
        ("unsharp mask", &|radius| unsharp_masked(&picture, radius, 1.0)),
        ("bloom", &|radius| bloomed(&picture, radius)),
    ];
    for (name, filter) in filters {
        let (Some(at_62), Some(at_63), Some(at_64)) = (filter(62), filter(63), filter(64)) else { return };
        let (below, _) = difference(&at_62, &at_63);
        let (mean, worst) = difference(&at_63, &at_64);
        eprintln!("{name}: 62 to 63 mean {below:.3}; 63 to 64 mean {mean:.3}, worst {worst:.2}");
        assert!(mean > 0.0, "{name}: 64 is the same picture as 63");
        assert!(mean <= 1.5 * below && worst <= 3.0, "{name}: 63 to 64 moves it by {mean:.3} on average, {worst:.2} at most");
    }
}
