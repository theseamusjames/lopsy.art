//! The export frame on a real GPU, with no browser:
//! `cargo test -p lopsy-engine --features native --test frame`.
//!
//! An export frame (`commands::develop::set_export_frame`,
//! `lopsy_core::frame`) puts a photo on a canvas with a background, a
//! border and optionally a film edge. These read a document's exports
//! without a frame and with one, and compare the framed read with the CPU
//! reference applied to the unframed one: the 16-bit read, the 8-bit and
//! HDR reads at a reduced size, in sRGB and with the working space. They
//! also check that the photo's own pixels pass through bit for bit, that a
//! frame for a picture of another size is refused, that clearing it gives
//! the unframed read back, and that the pool gets every texture back.
//!
//! The frame over the canvas (`develop::frame::draw_over_screen`) is the
//! same shader's other mode and needs a canvas, which a headless engine
//! has not: Photonamous' `e2e/export-frame.spec.ts` compares a canvas-drawn
//! export with these reads in the browser.
//!
//! A machine with no GPU adapter skips them: every test returns early with
//! a note on stderr, unless `LOPSY_REQUIRE_GPU=1` (`support/gpu.rs`).

#[path = "support/gpu.rs"]
mod gpu;

use std::cell::RefCell;
use std::future::Future;
use std::task::{Context, Poll, Waker};

use lopsy_core::frame::{self, Frame};
use lopsy_core::half::{f16_to_f32, f32_to_f16};
use lopsy_core::output::OutputTarget;
use lopsy_engine::engine::EngineInner;
use lopsy_engine::gpu::context::GpuContext;
use lopsy_engine::gpu::read::Read;
use lopsy_engine::gpu::shader::ShaderPrograms;
use lopsy_engine::{commands, document::compositor, host};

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

fn now<T: 'static>(read: Read<T>) -> T {
    block_on(read).expect("readback")
}

fn assert_no_gpu_errors() {
    let errors = ERRORS.with_borrow(Vec::clone);
    assert!(errors.is_empty(), "the engine logged errors: {errors:#?}");
}

fn textures_in_use(engine: &EngineInner) -> usize {
    engine.texture_pool.live_entry_count() - engine.texture_pool.free_entry_count()
}

/// A `w`×`h` picture with something at every edge: blocks, ramps both
/// ways, noise per pixel, and a bright band down the left side and a dark
/// one down the right, for a film edge's light to differ between.
fn picture(w: u32, h: u32) -> Vec<f32> {
    let noise = |x: u32, y: u32, k: u32| lopsy_core::finish::hash(x, y, k) - 0.5;
    (0..w * h)
        .flat_map(|i| {
            let (x, y) = (i % w, i / w);
            let (fx, fy) = (x as f32 / (w - 1) as f32, y as f32 / (h - 1) as f32);
            if x < w / 8 {
                return [0.95, 0.93, 0.9, 1.0];
            }
            if x >= w - w / 8 {
                return [0.03, 0.04, 0.05, 1.0];
            }
            let block = if (x / 8 + y / 8) % 2 == 0 { 0.25 } else { 0.7 };
            let r = 0.5 * block + 0.4 * fx + 0.08 * noise(x, y, 1);
            let g = 0.6 * block + 0.3 * fy + 0.08 * noise(x, y, 2);
            let b = 0.35 + 0.5 * (1.0 - fx) * fy - 0.2 * block + 0.08 * noise(x, y, 3);
            [r.clamp(0.0, 1.0), g.clamp(0.0, 1.0), b.clamp(0.0, 1.0), 1.0]
        })
        .collect()
}

/// An engine whose document is `picture(w, h)`, or `None` with no GPU.
fn engine_with_picture(w: u32, h: u32) -> Option<EngineInner> {
    host::install(host::Host { log: record, now_ms: || 0.0, gpu_lost: |_, _, _| {} });
    ERRORS.with_borrow_mut(Vec::clear);
    let ctx = match block_on(GpuContext::headless()) {
        Ok(ctx) => ctx,
        Err(reason) => {
            gpu::no_adapter("a frame test", &reason.to_string());
            return None;
        }
    };
    gpu::on_gpu();
    let shaders = ShaderPrograms::compile_all(&ctx).expect("shaders compile");
    let mut engine = EngineInner::new(ctx, shaders).expect("engine starts");
    engine.set_document_size(w, h).expect("document size");
    let layer = format!(
        r#"{{"id":"art","name":"art","layer_type":"Raster","visible":true,"locked":false,
            "opacity":1,"blend_mode":"Normal","x":0,"y":0,"width":{w},"height":{h},
            "clip_to_below":false,"mask":null}}"#
    );
    commands::layer::add_layer(&mut engine, &layer).expect("layer");
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "art", w, h, 0, 0, w, h, &picture(w, h)).expect("pixels");
    Some(engine)
}

/// A frame's values for a `pw`×`ph` photo: a border of `border` pixels, on
/// a canvas with `margin` more round that (and where there is a margin, one
/// pixel more on the right and at the bottom, so nothing is symmetric).
fn values(pw: u32, ph: u32, border: u32, margin: u32, radii: (f32, f32), film: f32) -> [f32; frame::VALUES_LEN] {
    let (b, m) = (border as f32, margin as f32);
    let (pw, ph) = (pw as f32, ph as f32);
    let (x, y) = (m + b, m + b);
    let extra = if margin > 0 { 1.0 } else { 0.0 };
    [
        pw + 2.0 * (m + b) + extra,
        ph + 2.0 * (m + b) + extra,
        x,
        y,
        pw,
        ph,
        x - b,
        y - b,
        pw + 2.0 * b,
        ph + 2.0 * b,
        radii.0,
        radii.1,
        0.92,
        0.88,
        0.8,
        if film > 0.0 { 0.04 } else { 0.15 },
        if film > 0.0 { 0.04 } else { 0.3 },
        if film > 0.0 { 0.05 } else { 0.45 },
        film,
        5.0,
    ]
}

fn as_f32(pixels: &[u16]) -> Vec<f32> {
    pixels.iter().map(|&v| f32::from(v) / 65535.0).collect()
}

/// Compares a framed 16-bit read with `expected`: the mean and the worst
/// difference in 16-bit steps, and where the worst is. The framed picture
/// is stored in half floats, and a GPU may round a value it computes to
/// the nearest half or toward zero (`tests/render.rs` `HalfRounding`),
/// while the photo's own texels, already halves, are copied as they are:
/// so each value is measured against whichever of the two it is nearer.
fn difference(gpu: &[u16], expected: &[f32]) -> (f32, f32, usize) {
    assert_eq!(gpu.len(), expected.len());
    let nearest = |v: f32| f16_to_f32(f32_to_f16(v));
    let toward_zero = |v: f32| f32::from_bits(v.to_bits() & !0x1fff);
    let mut sum = 0.0f64;
    let (mut worst, mut at) = (0.0f32, 0usize);
    for (i, (&g, &e)) in gpu.iter().zip(expected).enumerate() {
        let off = |stored: f32| (f32::from(g) - stored.clamp(0.0, 1.0) * 65535.0).abs();
        let d = off(nearest(e)).min(off(toward_zero(e)));
        sum += f64::from(d);
        if d > worst {
            (worst, at) = (d, i);
        }
    }
    ((sum / gpu.len() as f64) as f32, worst, at)
}

/// The canvas pixel of value `i` in a `width`-wide RGBA picture.
fn place(i: usize, width: u32) -> (u32, u32, usize) {
    ((i / 4) as u32 % width, (i / 4) as u32 / width, i % 4)
}

/// The framed 16-bit read against the reference on the unframed one.
fn compare_u16(what: &str, w: u32, h: u32, v: &[f32; frame::VALUES_LEN], worst_allowed: f32) {
    let Some(mut engine) = engine_with_picture(w, h) else { return };
    let before = textures_in_use(&engine);
    let unframed = now(compositor::composite_for_export_u16(&mut engine));
    commands::develop::set_export_frame(&mut engine, v).expect("frame");
    let framed = now(compositor::composite_for_export_u16(&mut engine));
    let f = Frame::from_values(v).unwrap();
    let (cw, ch) = f.canvas_size();
    assert_eq!(compositor::export_u16_size(&engine), (cw, ch));
    assert_eq!(framed.len(), (cw * ch * 4) as usize, "{what}: the framed read is the canvas's size");
    let expected = frame::frame_reference(&as_f32(&unframed), &f, &f.colours());
    let (mean, worst, at) = difference(&framed, &expected);
    let (x, y, channel) = place(at, cw);
    eprintln!("{what}: mean {mean:.3} steps, worst {worst:.1} at ({x}, {y}) channel {channel}");
    // Half a step is the 16-bit read of a half float; a wrong rectangle,
    // radius or colour moves whole pixels by thousands.
    assert!(mean <= 0.5, "{what}: off by {mean:.3} 16-bit steps on average");
    assert!(worst <= worst_allowed, "{what}: {worst:.1} steps off at ({x}, {y}) channel {channel}: GPU {} against {:.1}", framed[at], expected[at] * 65535.0);

    // Away from its edge, the photo's pixels are the unframed read's, bit for bit.
    let (ox, oy) = (f.photo[0] as u32, f.photo[1] as u32);
    let keep = (0.1 * w.min(h) as f32).ceil() as u32;
    for y in keep..h - keep {
        for x in keep..w - keep {
            let (i, j) = (((y * w + x) * 4) as usize, (((y + oy) * cw + x + ox) * 4) as usize);
            assert_eq!(framed[j..j + 4], unframed[i..i + 4], "{what}: the photo's pixel ({x}, {y})");
        }
    }

    // Cleared, the read is the unframed one again, and the pool has its textures back.
    commands::develop::clear_export_frame(&mut engine);
    assert_eq!(now(compositor::composite_for_export_u16(&mut engine)), unframed, "{what}: the read after the frame is cleared");
    assert_eq!(textures_in_use(&engine), before, "{what}: textures in use after the reads");
    assert_no_gpu_errors();
}

#[test]
fn a_plain_frame_matches_its_cpu_reference() {
    // Rounded outside and inside, on a background.
    compare_u16("rounded border on a canvas", 96, 64, &values(96, 64, 10, 12, (9.0, 6.0), 0.0), 2.0);
    // Square corners, no margin: the border reaches the canvas's edge.
    compare_u16("square border", 96, 64, &values(96, 64, 7, 0, (0.0, 0.0), 0.0), 2.0);
    // No border: the photo's rounded corners on the background.
    let mut v = values(96, 64, 0, 20, (12.0, 12.0), 0.0);
    v[15..18].copy_from_slice(&[0.92, 0.88, 0.8]);
    compare_u16("rounded photo on a background", 96, 64, &v, 2.0);
}

#[test]
fn a_film_edge_matches_its_cpu_reference() {
    // Large enough that the edge's softness, wander and light are several
    // pixels wide. Both sides do the same arithmetic on a pixel's own
    // position, so they differ only by how each rounds the noise and the
    // edge's curve: at most one half-float step of a value above a half
    // (32 steps).
    compare_u16("film edge", 600, 400, &values(600, 400, 40, 10, (0.0, 0.0), 1.0), 40.0);
}

#[test]
fn a_frame_is_drawn_in_the_files_encoding() {
    let (w, h) = (96u32, 64u32);
    let Some(mut engine) = engine_with_picture(w, h) else { return };
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    let v = values(w, h, 10, 12, (0.0, 0.0), 0.0);
    let f = Frame::from_values(&v).unwrap();
    let (cw, _) = f.canvas_size();
    commands::develop::set_export_frame(&mut engine, &v).expect("frame");
    let value = |pixels: &[f32], x: u32, y: u32| -> [f32; 3] {
        let i = ((y * cw + x) * 4) as usize;
        [pixels[i], pixels[i + 1], pixels[i + 2]]
    };
    let near = |a: [f32; 3], b: [f32; 3], tolerance: f32| a.iter().zip(b).all(|(x, y)| (x - y).abs() <= tolerance);
    // A background pixel at the canvas's corner, a border pixel left of the photo.
    let (bx, by) = (f.photo[0] as u32 - 5, f.photo[1] as u32 + 20);
    for target in [OutputTarget::Srgb, OutputTarget::DisplayP3, OutputTarget::Rec2020, OutputTarget::AdobeRgb, OutputTarget::Romm] {
        let read = as_f32(&now(compositor::composite_for_export_u16_to(&mut engine, target)));
        let colours = f.colours_for(target);
        assert!(near(value(&read, 1, 1), colours.background, 1e-3), "{target:?} background {:?} against {:?}", value(&read, 1, 1), colours.background);
        assert!(near(value(&read, bx, by), colours.border, 1e-3), "{target:?} border {:?} against {:?}", value(&read, bx, by), colours.border);
    }
    // An HDR file's picture is linear, white at 1.
    let hdr = now(compositor::composite_for_export_hdr_f32(&mut engine, 4.0));
    let colours = f.colours_for(OutputTarget::LinearRec2020);
    assert!(near(value(&hdr, 1, 1), colours.background, 1e-3), "HDR background {:?} against {:?}", value(&hdr, 1, 1), colours.background);
    assert!(near(value(&hdr, bx, by), colours.border, 1e-3), "HDR border {:?} against {:?}", value(&hdr, bx, by), colours.border);
    assert!(colours.border[2] < 0.2, "a colour is darker in linear light than encoded (0.45): {:?}", colours.border);
    assert_no_gpu_errors();
}

#[test]
fn the_sized_reads_are_framed_at_their_size() {
    let (w, h) = (192u32, 128u32);
    let (sw, sh) = (96u32, 64u32);
    for working_space in [false, true] {
        let Some(mut engine) = engine_with_picture(w, h) else { return };
        if working_space {
            commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
        }
        let before = textures_in_use(&engine);
        let v = values(sw, sh, 8, 6, (7.0, 5.0), 0.0);
        let f = Frame::from_values(&v).unwrap();
        let (cw, ch) = f.canvas_size();

        // The 8-bit sRGB read: within a step of the reference on the unframed read.
        let unframed = now(compositor::composite_for_export_sized(&mut engine, sw, sh));
        commands::develop::set_export_frame(&mut engine, &v).expect("frame");
        let framed = now(compositor::composite_for_export_sized(&mut engine, sw, sh));
        assert_eq!(framed.len(), (cw * ch * 4) as usize);
        let photo: Vec<f32> = unframed.iter().map(|&b| f32::from(b) / 255.0).collect();
        let expected = frame::frame_reference(&photo, &f, &f.colours());
        let worst = framed.iter().zip(&expected).map(|(&g, &e)| (f32::from(g) - e * 255.0).abs()).fold(0.0f32, f32::max);
        assert!(worst <= 1.0, "working space {working_space}: the framed 8-bit read is {worst:.2} steps off");

        // A read of the document's own size is not the frame's picture.
        let refused = block_on(compositor::composite_for_export(&mut engine));
        assert!(refused.is_err_and(|e| e.contains("96x64")), "a frame is for a picture of its photo's size");

        if working_space {
            commands::develop::clear_export_frame(&mut engine);
            let unframed = now(compositor::composite_for_export_hdr_f32_sized(&mut engine, 4.0, sw, sh));
            commands::develop::set_export_frame(&mut engine, &v).expect("frame");
            let framed = now(compositor::composite_for_export_hdr_f32_sized(&mut engine, 4.0, sw, sh));
            let expected = frame::frame_reference(&unframed, &f, &f.colours_for(OutputTarget::LinearRec2020));
            let worst = framed.iter().zip(&expected).map(|(&g, &e)| (g - e).abs()).fold(0.0f32, f32::max);
            // Half floats: a part in 2048 of a value near 1.
            assert!(worst <= 2e-3, "the framed HDR read is {worst} off");
        }
        commands::develop::clear_export_frame(&mut engine);
        assert_eq!(textures_in_use(&engine), before, "working space {working_space}: textures in use after the reads");
        assert_no_gpu_errors();
    }
}

#[test]
fn a_frame_larger_than_the_gpu_is_refused() {
    let Some(mut engine) = engine_with_picture(16, 16) else { return };
    let max = engine.texture_pool.max_size() as f32;
    if max >= frame::MAX_SIDE {
        return;
    }
    let side = max + 1.0;
    let mut v = values(16, 16, 0, 0, (0.0, 0.0), 0.0);
    v[0] = side;
    v[8] = side;
    let refused = commands::develop::set_export_frame(&mut engine, &v);
    assert!(refused.is_err_and(|e| e.contains("larger than this device")), "a canvas over the GPU's texture limit");
    assert!(engine.export_frame.is_none());
}
