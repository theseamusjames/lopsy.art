//! The photo module on a real GPU, with no browser:
//! `cargo test -p lopsy-engine --features native --test photo`.
//!
//! A photo layer is made from a kept copy of its framed image
//! (`lopsy_engine::photo`): turned, through the lens pass, and back to the
//! framed image bit for bit, with nothing kept then; a second turn starts
//! from the kept copy, not from the first turn's pixels. Also the layer
//! commands' refusals (`update_layer` of a layer the document does not
//! hold, a layer order that names one).
//!
//! A machine with no GPU adapter skips them: every test returns early with
//! a note on stderr, unless `LOPSY_REQUIRE_GPU=1` (`support/gpu.rs`).

#[path = "support/gpu.rs"]
mod gpu;

use std::cell::RefCell;
use std::future::Future;
use std::task::{Context, Poll, Waker};

use lopsy_core::frame_geometry::{geometry_to_source, rotated_bounds};
use lopsy_engine::engine::EngineInner;
use lopsy_engine::gpu::context::GpuContext;
use lopsy_engine::gpu::read::Read;
use lopsy_engine::gpu::shader::ShaderPrograms;
use lopsy_engine::photo::{self, Resample};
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
            gpu::no_adapter("a photo test", &reason.to_string());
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

fn picture(w: u32, h: u32) -> Vec<f32> {
    (0..w * h)
        .flat_map(|i| {
            let (x, y) = (i % w, i / w);
            let block = if (x / 7 + y / 5) % 2 == 0 { 0.125 } else { 0.75 };
            [block, x as f32 / w as f32, y as f32 / h as f32, 1.0]
        })
        .collect()
}

fn layer_floats(engine: &EngineInner, id: &str) -> (Vec<f32>, (u32, u32)) {
    let texture = engine.layer_textures[id];
    let (w, h) = engine.texture_pool.get_size(texture).expect("size");
    (now(engine.gpu().read_rgba_f32(texture, 0, 0, w, h)), (w, h))
}

fn textures_in_use(engine: &EngineInner) -> usize {
    engine.texture_pool.live_entry_count() - engine.texture_pool.free_entry_count()
}

/// An engine with a `w` by `h` photo layer `p` holding [`picture`].
fn photo_engine(w: u32, h: u32) -> Option<(EngineInner, Vec<f32>)> {
    let mut engine = engine(w, h)?;
    commands::layer::add_layer(&mut engine, &layer_json("p", 0, 0, w, h)).expect("layer");
    commands::layer::set_layer_order(&mut engine, r#"["p"]"#).expect("order");
    let pixels = picture(w, h);
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "p", w, h, 0, 0, w, h, &pixels).expect("upload");
    let (stored, _) = layer_floats(&engine, "p");
    Some((engine, stored))
}

fn turn(angle: f64) -> Resample<'static> {
    Resample { angle, has_perspective: false, lens: None, limit: 16384 }
}

#[test]
fn a_turn_grows_the_layer_and_comes_back_bit_for_bit() {
    let (w, h) = (48, 32);
    let Some((mut engine, framed)) = photo_engine(w, h) else { return };
    let before = textures_in_use(&engine);
    let rect = photo::resample(&mut engine, "p", &turn(12.0)).expect("turn");
    let b = rotated_bounds(f64::from(w), f64::from(h), 12.0);
    // The layer grows to hold the turned bounds (`float_growth` may give it more).
    let [x, y, lw, lh] = rect;
    assert!(x as i64 <= b.x && y as i64 <= b.y && (x + lw) as i64 >= b.x + b.width && (y + lh) as i64 >= b.y + b.height, "{rect:?} holds {b:?}");
    assert!(engine.photos.is_resampled("p"));
    assert_eq!(textures_in_use(&engine), before + 1, "the kept copy");
    let (turned, size) = layer_floats(&engine, "p");
    assert_eq!(size, (lw as u32, lh as u32));
    assert_ne!(turned.len(), framed.len());

    // Straighten back to 0: the framed image, exactly, and nothing kept.
    assert_eq!(photo::resample(&mut engine, "p", &turn(0.0)).expect("back"), [0, 0, w as i32, h as i32]);
    assert!(!engine.photos.is_resampled("p"));
    assert_eq!(layer_floats(&engine, "p"), (framed.clone(), (w, h)));
    assert_eq!(textures_in_use(&engine), before, "the kept copy is released at 0°");
    // And at 0° with nothing kept there is nothing to do.
    assert_eq!(photo::resample(&mut engine, "p", &turn(0.0)).expect("again"), [0, 0, w as i32, h as i32]);
    assert_eq!(engine.layer_transform.len(), 0, "no transform session is left open");
    assert_no_gpu_errors();
}

#[test]
fn a_second_turn_starts_from_the_kept_copy() {
    let (w, h) = (40, 30);
    let Some((mut engine, _)) = photo_engine(w, h) else { return };
    photo::resample(&mut engine, "p", &turn(20.0)).expect("first");
    let twice = photo::resample(&mut engine, "p", &turn(-7.5)).expect("second");
    let after_two = layer_floats(&engine, "p");

    let Some((mut fresh, _)) = photo_engine(w, h) else { return };
    let once = photo::resample(&mut fresh, "p", &turn(-7.5)).expect("once");
    assert_eq!(twice, once);
    assert_eq!(after_two, layer_floats(&fresh, "p"), "the same pixels as one turn from the framed image");
    assert_no_gpu_errors();
}

#[test]
fn the_lens_pass_at_zero_writes_the_framed_rectangle() {
    let (w, h) = (32, 24);
    let Some((mut engine, framed)) = photo_engine(w, h) else { return };
    let to_source = geometry_to_source(None, 0.0, f64::from(w), f64::from(h));
    let settings = format!(
        r#"{{"toSource":{to_source:?},"toLens":[0.05,0,-0.8,0,0.05,-0.6],"fromLens":[20,0,16,0,20,12],"sourceSize":[{w},{h}],
            "warp":null,"falloff":null,"distortion":0,"vignetting":0,"fringes":0,"encoded":true}}"#
    );
    let how = Resample { angle: 0.0, has_perspective: false, lens: Some((&settings, &[])), limit: 16384 };
    assert_eq!(photo::resample(&mut engine, "p", &how).expect("lens"), [0, 0, w as i32, h as i32]);
    assert!(engine.photos.is_resampled("p"), "a lens pass keeps the framed image");
    photo::restore(&mut engine, "p").expect("restore");
    assert_eq!(layer_floats(&engine, "p"), (framed, (w, h)));
    assert!(!engine.photos.is_resampled("p"));
    assert_no_gpu_errors();
}

#[test]
fn removing_the_layer_releases_its_kept_copy() {
    let Some((mut engine, _)) = photo_engine(20, 20) else { return };
    let before = textures_in_use(&engine);
    photo::resample(&mut engine, "p", &turn(30.0)).expect("turn");
    commands::layer::remove_layer(&mut engine, "p");
    assert!(!engine.photos.is_resampled("p"));
    assert_eq!(textures_in_use(&engine), before - 1, "the layer's texture and its kept copy are both back");
    assert!(photo::resample(&mut engine, "p", &turn(5.0)).is_err(), "a layer the document does not hold");
    assert_no_gpu_errors();
}

#[test]
fn layer_commands_refuse_a_layer_the_document_does_not_hold() {
    let Some((mut engine, _)) = photo_engine(8, 8) else { return };
    assert!(commands::layer::update_layer(&mut engine, &layer_json("nobody", 0, 0, 8, 8)).is_err());
    assert!(engine.layer_stack.iter().all(|l| l.id != "nobody"), "nothing is added");
    commands::layer::add_layer(&mut engine, &layer_json("q", 0, 0, 8, 8)).expect("second layer");
    commands::layer::set_layer_order(&mut engine, r#"["q","p"]"#).expect("order");
    assert!(commands::layer::set_layer_order(&mut engine, r#"["p","nobody"]"#).is_err());
    assert!(commands::layer::set_layer_order(&mut engine, r#"["p","p"]"#).is_err());
    let order: Vec<&str> = engine.layer_stack.iter().map(|l| l.id.as_str()).collect();
    assert_eq!(order, ["q", "p"], "a refused order changes nothing");
    assert_no_gpu_errors();
}
