//! The live frame's kept scene image (`develop::scene_cache`) on a real
//! GPU with no browser: `cargo test -p lopsy-engine --features native --test scene_cache`.
//!
//! A frame drawn from the kept image must be the frame drawn without it,
//! bit for bit; a change to what the scene image is made of must not be
//! drawn from it; and a change after the scene stages (sharpening here)
//! must still be drawn from it. A machine with no GPU adapter skips them.

use std::future::Future;
use std::task::{Context, Poll, Waker};

use lopsy_engine::develop::scene_cache;
use lopsy_engine::engine::EngineInner;
use lopsy_engine::gpu::context::GpuContext;
use lopsy_engine::gpu::shader::ShaderPrograms;
use lopsy_engine::{commands, document::compositor, host};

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

const W: u32 = 64;
const H: u32 = 48;

fn picture() -> Vec<f32> {
    (0..W * H)
        .flat_map(|i| {
            let (x, y) = (i % W, i / W);
            let noise = lopsy_core::finish::hash(x, y, 7) - 0.5;
            let v = (x as f32 / W as f32) * 0.6 + 0.2 + 0.08 * noise;
            [v, 0.5 * v + 0.1 * (y as f32 / H as f32), 0.3, 1.0]
        })
        .collect()
}

/// A photo with the working space, noise reduction and haze on.
fn engine() -> Option<EngineInner> {
    host::install(host::Host { log: |_, _| {}, now_ms: || 0.0, gpu_lost: |_, _, _| {} });
    let ctx = match block_on(GpuContext::headless()) {
        Ok(ctx) => ctx,
        Err(reason) => {
            eprintln!("skipped: no GPU for a scene cache test ({reason})");
            return None;
        }
    };
    let shaders = ShaderPrograms::compile_all(&ctx).expect("shaders compile");
    let mut engine = EngineInner::new(ctx, shaders).expect("engine starts");
    engine.set_document_size(W, H).expect("document size");
    let layer = format!(
        r#"{{"id":"art","name":"art","layer_type":"Raster","visible":true,"locked":false,
            "opacity":1,"blend_mode":"Normal","x":0,"y":0,"width":{W},"height":{H},
            "clip_to_below":false,"mask":null}}"#
    );
    commands::layer::add_layer(&mut engine, &layer).expect("layer");
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "art", W, H, 0, 0, W, H, &picture()).expect("pixels");
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    commands::develop::set_image_detail(&mut engine, &[0.0, 1.0, 0.0, 60.0, 40.0, 20.0, 1.0]).expect("detail");
    commands::develop::set_image_local_contrast(&mut engine, &[0.0, 0.0, 30.0, 1.0]).expect("haze");
    Some(engine)
}

fn frame(engine: &mut EngineInner) -> Vec<f32> {
    engine.needs_recomposite = true;
    compositor::render(engine);
    block_on(engine.gpu().read_rgba_f32(engine.composite_texture, 0, 0, W, H)).expect("readback")
}

#[test]
fn a_frame_from_the_kept_scene_image_is_the_frame_without_it() {
    let Some(mut cached) = engine() else { return };
    let first = frame(&mut cached);
    assert!(!scene_cache::is_kept(&cached), "kept only once a key holds for two frames");
    let second = frame(&mut cached);
    assert!(scene_cache::is_kept(&cached), "kept on the second frame with the same key");
    assert_eq!(first, second);

    // Sharpening acts after the scene stages: drawn from the kept image.
    commands::develop::set_image_detail(&mut cached, &[80.0, 1.0, 0.0, 60.0, 40.0, 20.0, 1.0]).expect("detail");
    let sharpened = frame(&mut cached);
    assert!(scene_cache::is_kept(&cached));
    let Some(mut fresh) = engine() else { return };
    commands::develop::set_image_detail(&mut fresh, &[80.0, 1.0, 0.0, 60.0, 40.0, 20.0, 1.0]).expect("detail");
    assert_eq!(sharpened, frame(&mut fresh), "sharpened from the kept image, as without it");
    assert_ne!(sharpened, second, "sharpening drew");

    // Noise reduction is a scene stage: its change is not drawn from it.
    commands::develop::set_image_detail(&mut cached, &[80.0, 1.0, 0.0, 0.0, 0.0, 20.0, 1.0]).expect("detail");
    let unreduced = frame(&mut cached);
    assert!(!scene_cache::is_kept(&cached), "a new key is not kept on its first frame");
    commands::develop::set_image_detail(&mut fresh, &[80.0, 1.0, 0.0, 0.0, 0.0, 20.0, 1.0]).expect("detail");
    assert_eq!(unreduced, frame(&mut fresh), "the new noise setting drawn, not the kept image");

    // New pixels in the layer: not drawn from it either.
    let _ = frame(&mut cached);
    assert!(scene_cache::is_kept(&cached));
    let flat = vec![0.5f32; (W * H * 4) as usize];
    for target in [&mut cached, &mut fresh] {
        commands::layer::upload_layer_pixels_f32_rect(target, "art", W, H, 0, 0, W, H, &flat).expect("pixels");
    }
    assert_eq!(frame(&mut cached), frame(&mut fresh), "new layer pixels drawn");
}

/// A RAW photo whose RAW step is the only thing before the tone pass: the
/// tone pass runs the RAW step itself (`chain::raw_step_folds`), so there is
/// no scene image to keep, and nothing is. A scene stage turned on ends the
/// fold, and the scene image is kept again.
#[test]
fn a_raw_step_folded_into_the_tone_pass_keeps_no_scene_image() {
    use lopsy_engine::develop::chain::raw_step_folds;
    let Some(mut engine) = engine() else { return };
    commands::develop::set_image_detail(&mut engine, &[0.0, 1.0, 0.0, 0.0, 0.0, 20.0, 1.0]).expect("no noise reduction");
    commands::develop::set_image_local_contrast(&mut engine, &[0.0, 0.0, 0.0, 1.0]).expect("no haze");
    let settings = lopsy_core::raw::settings::RawDevelopSettings {
        wb_ratio: [1.2, 1.0, 1.4],
        cam_to_rgb: [1.71, -0.62, -0.09, -0.21, 1.48, -0.27, 0.04, -0.47, 1.43],
        exposure_ev: 0.5,
        saturation: 1.0,
        highlight_desaturation: false,
        base_curve: None,
        look: None,
        clip_levels: None,
        noise: None,
    };
    let json = serde_json::to_string(&settings).expect("settings");
    commands::develop::set_raw_develop_json_whole(&mut engine, &json).expect("RAW develop");
    assert!(raw_step_folds(&engine), "only the RAW step before the tone pass");
    let folded = frame(&mut engine);
    assert_eq!(folded, frame(&mut engine), "the same frame twice");
    assert!(!scene_cache::is_kept(&engine), "nothing kept while the RAW step folds");

    commands::develop::set_image_detail(&mut engine, &[0.0, 1.0, 0.0, 60.0, 40.0, 20.0, 1.0]).expect("noise reduction");
    assert!(!raw_step_folds(&engine), "noise reduction runs between them");
    let _ = frame(&mut engine);
    let _ = frame(&mut engine);
    assert!(scene_cache::is_kept(&engine), "kept again once a scene stage draws");
}
