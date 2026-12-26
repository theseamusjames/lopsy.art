//! What merging a stroke does to the colours already on its layer, on a real
//! GPU: `cargo test -p lopsy-engine --features native --test stroke_merge`.
//!
//! A stroke is drawn on a texture of its own and laid over the layer when it
//! ends (`composite.wgsl`), over all of it, stroke after stroke. What rounds
//! down there by a step does so hundreds of times in a drawing.
//!
//! A machine with no GPU adapter skips these (`support/gpu.rs`).

#[path = "support/gpu.rs"]
mod gpu;

use std::future::Future;
use std::task::{Context, Poll, Waker};

use lopsy_engine::commands::{layer, paint};
use lopsy_engine::engine::EngineInner;
use lopsy_engine::gpu::context::GpuContext;
use lopsy_engine::gpu::shader::ShaderPrograms;
use lopsy_engine::host;

const W: u32 = 200;
const H: u32 = 120;
const LAYER: &str = "art";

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

/// An engine with an empty layer whose left edge is at `x`.
fn engine(x: i32) -> Option<EngineInner> {
    host::install(host::Host { log: |_, message| eprintln!("{message}"), now_ms: || 0.0, gpu_lost: |_, _, _| {} });
    let ctx = match block_on(GpuContext::headless()) {
        Ok(ctx) => ctx,
        Err(reason) => {
            gpu::no_adapter("a brush test", &reason.to_string());
            return None;
        }
    };
    gpu::on_gpu();
    let shaders = ShaderPrograms::compile_all(&ctx).expect("shaders compile");
    let mut engine = EngineInner::new(ctx, shaders).expect("engine starts");
    engine.set_document_size(W, H).expect("document size");
    let desc = format!(
        r#"{{"id":"{LAYER}","name":"art","layer_type":"Raster","visible":true,"locked":false,"opacity":1,"blend_mode":"Normal",
            "x":{x},"y":0,"width":{W},"height":{H},"clip_to_below":false,"mask":null}}"#
    );
    layer::add_layer(&mut engine, &desc).expect("layer");
    layer::upload_layer_pixels_f32_rect(&mut engine, LAYER, W, H, 0, 0, W, H, &vec![0.0; (W * H * 4) as usize]).expect("pixels");
    Some(engine)
}

fn layer_pixels(engine: &EngineInner) -> Vec<f32> {
    block_on(engine.gpu().read_rgba_f32(engine.layer_textures[LAYER], 0, 0, W, H)).expect("pixels")
}

/// A stroke of one dab of 50 pixels at `x`, in one red.
fn dot(engine: &mut EngineInner, x: f64, hardness: f32, opacity: f32) {
    paint::begin_stroke(engine, LAYER).unwrap();
    paint::apply_brush_dab(engine, LAYER, x, 60.0, 50.0, hardness, RED[0], RED[1], RED[2], 1.0, opacity, 1.0, 0.0, 0.0, 0.0);
    paint::end_stroke(engine, LAYER);
}

const RED: [f32; 3] = [0.886, 0.384, 0.169];

#[test]
fn strokes_elsewhere_and_strokes_of_its_own_colour_leave_a_colour_as_it_is() {
    let Some(mut e) = engine(0) else { return };
    // Every alpha there is.
    dot(&mut e, 40.0, 0.0, 1.0);
    let before = layer_pixels(&e);
    for _ in 0..60 {
        dot(&mut e, 160.0, 1.0, 0.5);
    }
    let after = layer_pixels(&e);
    for y in 0..H as usize {
        let row = y * W as usize * 4..(y * W as usize + 80) * 4;
        assert!(before[row.clone()] == after[row], "row {y} has changed though nothing was painted there");
    }
    let middle = (60 * W as usize + 160) * 4;
    assert!((after[middle] - RED[0]).abs() < 0.002, "sixty times over itself it is {}", after[middle]);
}

#[test]
fn faint_strokes_over_a_colour_of_their_own_do_not_darken_it() {
    let Some(mut e) = engine(0) else { return };
    dot(&mut e, 100.0, 1.0, 0.9);
    for _ in 0..200 {
        // Its rim is fainter than a thousandth, which was merged as black.
        dot(&mut e, 100.0, 0.0, 0.02);
    }
    let worst = layer_pixels(&e)
        .chunks_exact(4)
        .filter(|t| t[3] > 0.2)
        .flat_map(|t| [RED[0] - t[0], RED[1] - t[1], RED[2] - t[2]])
        .fold(0.0, f32::max);
    assert!(worst < 0.03, "a channel has lost {worst}");
}
