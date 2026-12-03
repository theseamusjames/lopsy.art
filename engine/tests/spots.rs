//! Spot fixes on a real GPU, with no browser:
//! `cargo test -p lopsy-engine --features native --test spots`.
//!
//! The spot stage (`develop::spots`, `develop/spot.wgsl`) against its CPU
//! reference (`lopsy_core::spots::spots_reference`) on a 16-bit export of
//! a picture with nothing else in the chain: clone and heal circles and a
//! brushed heal, overlapping, one running off the picture. Also: no spot
//! changes nothing, clearing them gives the plain read back, the automatic
//! source keeps clear of a different neighbour, and the pool gets every
//! texture back. Tiles are `tests/tiles.rs`'s.
//!
//! A machine with no GPU adapter skips them: every test returns early with
//! a note on stderr.

use std::cell::RefCell;
use std::future::Future;
use std::task::{Context, Poll, Waker};

use lopsy_core::spots;
use lopsy_engine::engine::EngineInner;
use lopsy_engine::gpu::context::GpuContext;
use lopsy_engine::gpu::read::Read;
use lopsy_engine::gpu::shader::ShaderPrograms;
use lopsy_engine::{commands, document::compositor, host};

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

fn now<T: 'static>(read: Read<T>) -> T {
    block_on(read).expect("readback")
}

fn textures_in_use(engine: &EngineInner) -> usize {
    engine.texture_pool.live_entry_count() - engine.texture_pool.free_entry_count()
}

/// Blocks, ramps and per-pixel noise, with a bright right third.
fn picture(w: u32, h: u32) -> Vec<f32> {
    let noise = |x: u32, y: u32, k: u32| lopsy_core::finish::hash(x, y, k) - 0.5;
    (0..w * h)
        .flat_map(|i| {
            let (x, y) = (i % w, i / w);
            let (fx, fy) = (x as f32 / (w - 1) as f32, y as f32 / (h - 1) as f32);
            if x >= 2 * w / 3 {
                return [0.92, 0.9, 0.88, 1.0];
            }
            let block = if (x / 6 + y / 6) % 2 == 0 { 0.3 } else { 0.6 };
            let r = 0.4 * block + 0.4 * fx + 0.1 * noise(x, y, 1);
            let g = 0.5 * block + 0.3 * fy + 0.1 * noise(x, y, 2);
            let b = 0.3 + 0.4 * fy * (1.0 - fx) + 0.1 * noise(x, y, 3);
            [r.clamp(0.0, 1.0), g.clamp(0.0, 1.0), b.clamp(0.0, 1.0), 1.0]
        })
        .collect()
}

fn engine_with_picture(w: u32, h: u32) -> Option<EngineInner> {
    host::install(host::Host { log: record, now_ms: || 0.0, gpu_lost: |_, _, _| {} });
    ERRORS.with_borrow_mut(Vec::clear);
    let ctx = match block_on(GpuContext::headless()) {
        Ok(ctx) => ctx,
        Err(reason) => {
            eprintln!("skipped: no GPU for a spot test ({reason})");
            return None;
        }
    };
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

fn as_f32(px: &[u16]) -> Vec<f32> {
    px.iter().map(|&v| f32::from(v) / 65535.0).collect()
}

/// Mean and largest difference in 16-bit steps.
fn difference(a: &[u16], b: &[f32]) -> (f32, f32) {
    let mut sum = 0.0;
    let mut worst = 0.0f32;
    for (x, y) in a.iter().zip(b) {
        let d = (f32::from(*x) - (y.clamp(0.0, 1.0) * 65535.0)).abs();
        sum += d;
        worst = worst.max(d);
    }
    (sum / a.len() as f32, worst)
}

const W: u32 = 160;
const H: u32 = 120;

/// A healed circle, a cloned one over it, a brushed heal, and a circle half off the picture's top.
const SPOTS: [f32; 46] = [
    0.0, 1.0, 1.0, 0.4, 22.0, 14.0, 12.0, 1.0, 50.0, 50.0, //
    0.0, 0.0, 0.7, 0.2, -30.0, 5.0, 8.0, 1.0, 58.0, 55.0, //
    1.0, 1.0, 1.0, 0.5, 0.0, 25.0, 5.0, 4.0, 20.0, 80.0, 40.0, 85.0, 60.0, 82.0, 80.0, 90.0, //
    0.0, 1.0, 1.0, 0.3, 0.0, 20.0, 10.0, 1.0, 100.0, 2.0,
];

#[test]
fn the_shader_matches_the_reference() {
    let Some(mut engine) = engine_with_picture(W, H) else { return };
    let before = textures_in_use(&engine);
    let plain = now(compositor::composite_for_export_u16(&mut engine));
    commands::spots::set_develop_spots(&mut engine, &SPOTS).expect("spots");
    let fixed = now(compositor::composite_for_export_u16(&mut engine));
    let mut expected = as_f32(&plain);
    spots::spots_reference(&mut expected, W as usize, H as usize, None, &spots::parse_spots(&SPOTS).unwrap());
    let (mean, worst) = difference(&fixed, &expected);
    eprintln!("spots: mean {mean:.3} steps, worst {worst:.1}");
    // The composite is half float: a step of the read is far finer than its rounding, and a heal sums 64 differences.
    assert!(mean <= 2.0, "off by {mean:.3} 16-bit steps on average");
    assert!(worst <= 96.0, "off by {worst:.1} 16-bit steps somewhere");
    assert_ne!(fixed, plain, "the spots change the picture");
    commands::spots::clear_develop_spots(&mut engine);
    assert_eq!(now(compositor::composite_for_export_u16(&mut engine)), plain, "no spot is the plain read");
    assert_eq!(textures_in_use(&engine), before, "every texture comes back");
    assert!(ERRORS.with_borrow(Vec::is_empty), "the engine logged errors");
}

#[test]
fn the_source_found_stays_off_the_bright_third() {
    let Some(mut engine) = engine_with_picture(W, H) else { return };
    // A spot near the bright third's edge: the best source keeps to the textured side.
    let spot = [0.0, 1.0, 1.0, 0.4, 0.0, 0.0, 6.0, 1.0, 80.0, 60.0];
    let found = now(commands::spots::find_spot_source(&mut engine, &spot));
    assert_eq!(found.len(), 2, "a source is found");
    let parsed = &spots::parse_spots(&spot).unwrap()[0];
    assert!(80.0 + found[0] + parsed.ring_radius() < (2 * W / 3) as f32, "the source {found:?} stays left of the bright third");
    let far = [0.0, 1.0, 1.0, 0.4, 0.0, 0.0, 70.0, 1.0, 80.0, 60.0];
    assert!(now(commands::spots::find_spot_source(&mut engine, &far)).is_empty(), "no place fits a spot this large");
}

/// The pickers read a one-photo document's layer instead of compositing it
/// (review 4.9): the same answers as from the composite, and the frame
/// waiting to be shown is left as it is.
#[test]
fn the_pickers_read_a_one_photo_document_from_its_layer() {
    let Some(mut engine) = engine_with_picture(W, H) else { return };
    let read = |engine: &mut EngineInner| {
        let wb = now(commands::develop::sample_neutral_white_balance(engine, 40.0, 30.0, 6.0));
        let reference = now(commands::develop::sample_mask_reference(engine, 40.0, 30.0, 6.0));
        (wb, reference)
    };
    assert!(compositor::render_picture(&mut engine), "a picture waits to be shown");
    let from_layer = read(&mut engine);
    assert!(compositor::show_picture(&mut engine), "the pickers left the picture alone");
    // A hidden second layer changes nothing shown, but the pickers then
    // composite the document to read it.
    let hidden = format!(
        r#"{{"id":"hidden","name":"hidden","layer_type":"Raster","visible":false,"locked":false,
            "opacity":1,"blend_mode":"Normal","x":0,"y":0,"width":{W},"height":{H},
            "clip_to_below":false,"mask":null}}"#
    );
    commands::layer::add_layer(&mut engine, &hidden).expect("layer");
    assert_eq!(read(&mut engine), from_layer, "the same answers from the composite");
}

/// A read that composites the layers again (the spot source's, the
/// pickers') replaces a picture `render_picture` left waiting, so
/// `show_picture` must not show what the read left in the composite.
#[test]
fn a_read_that_composites_ends_a_waiting_picture() {
    let Some(mut engine) = engine_with_picture(W, H) else { return };
    assert!(compositor::render_picture(&mut engine), "a picture waits to be shown");
    let spot = [0.0, 1.0, 1.0, 0.4, 0.0, 0.0, 6.0, 1.0, 80.0, 60.0];
    let _ = now(commands::spots::find_spot_source(&mut engine, &spot));
    assert!(!compositor::show_picture(&mut engine), "the read replaced the picture");
    engine.needs_recomposite = true;
    assert!(compositor::render_picture(&mut engine));
    let _ = now(compositor::composite_for_export_u16(&mut engine));
    assert!(!compositor::show_picture(&mut engine), "an export replaced the picture");
}
