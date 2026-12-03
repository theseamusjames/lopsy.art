//! Render tests for the wgpu backend on a real GPU, with no browser:
//! `cargo test -p lopsy-engine --features native`.
//!
//! They cover what the two graphics APIs do differently and the backend
//! has to make the same: which texel is (0, 0), a viewport that leaves its
//! target, a clear under a scissor, the blend equations, readback of a
//! rect that leaves its texture. Each draws through the same pass layer
//! the engine uses and reads the result back.
//!
//! A machine with no GPU adapter (a CI runner without a software Vulkan)
//! skips them: every test returns early with a note on stderr, unless
//! `LOPSY_REQUIRE_GPU=1`, which fails them (`support/gpu.rs`). The binary
//! says at exit how many tests ran on a GPU.

#[path = "support/gpu.rs"]
mod gpu;

use std::cell::RefCell;
use std::future::Future;
use std::task::{Context, Poll, Waker};

use lopsy_core::geometry::Rect;
use lopsy_engine::engine::EngineInner;
use lopsy_engine::gpu::context::GpuContext;
use lopsy_engine::gpu::params::core::BlitRegionParams;
use lopsy_engine::gpu::pass::{Blend, Scissor, Target};
use lopsy_engine::gpu::read::Read;
use lopsy_engine::gpu::shader::ShaderPrograms;
use lopsy_engine::gpu::texture_pool::TextureHandle;
use lopsy_engine::imaging::adjustments::{self, ImageAdjustmentState, OverWhite};
use lopsy_engine::{commands, document::compositor, host, task};

thread_local! {
    /// Everything the engine logged as an error on this thread: GPU
    /// validation errors arrive here through the device's uncaptured-error
    /// handler. Each test runs on its own thread and drives its engine only
    /// from it, and a native device reports an error from inside the call
    /// that caused it, so one test's errors never reach another's log. A
    /// `RefCell` cannot be poisoned by a failed assertion, as a shared
    /// `Mutex` was, taking every later test down with it.
    static ERRORS: RefCell<Vec<String>> = const { RefCell::new(Vec::new()) };
}

fn record(level: host::LogLevel, message: &str) {
    if level == host::LogLevel::Error {
        ERRORS.with_borrow_mut(|errors| errors.push(message.to_string()));
    }
}

/// Run a future whose every wait is on the GPU, which a native device
/// answers when polled.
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
    // With `--test-threads=1` the tests share one thread, so a new engine
    // starts with an empty log.
    ERRORS.with_borrow_mut(Vec::clear);
    let ctx = match block_on(GpuContext::headless()) {
        Ok(ctx) => ctx,
        Err(reason) => {
            gpu::no_adapter("a render test", &reason.to_string());
            return None;
        }
    };
    gpu::on_gpu();
    let shaders = ShaderPrograms::compile_all(&ctx).expect("shaders compile");
    let mut engine = EngineInner::new(ctx, shaders).expect("engine starts");
    engine.set_document_size(width, height).expect("document size");
    Some(engine)
}

/// A native read is answered by the time it is first polled.
fn now<T: 'static>(read: Read<T>) -> T {
    block_on(read).expect("readback")
}

/// Fails the test if the GPU reported a validation error.
fn assert_no_gpu_errors() {
    let errors = ERRORS.with_borrow(Vec::clone);
    assert!(errors.is_empty(), "the engine logged errors: {errors:#?}");
}

/// A texture holding `texels`, sampled nearest so a 1:1 draw is exact.
fn texture(engine: &mut EngineInner, width: u32, height: u32, texels: &[[u8; 4]]) -> TextureHandle {
    assert_eq!(texels.len(), (width * height) as usize);
    let handle = engine.texture_pool.acquire(width, height).expect("texture");
    engine.texture_pool.set_nearest_filter(handle);
    engine.texture_pool.upload_rgba(handle, 0, 0, width, height, texels.as_flattened()).expect("upload");
    handle
}

/// A `width` by `height` texture whose texel (x, y) is `[x * 10, y * 10, 200, 255]`.
fn coordinates(engine: &mut EngineInner, width: u32, height: u32) -> TextureHandle {
    let texels: Vec<[u8; 4]> =
        (0..height).flat_map(|y| (0..width).map(move |x| [x as u8 * 10, y as u8 * 10, 200, 255])).collect();
    texture(engine, width, height, &texels)
}

fn solid(engine: &mut EngineInner, width: u32, height: u32, color: [u8; 4]) -> TextureHandle {
    texture(engine, width, height, &vec![color; (width * height) as usize])
}

/// The whole of a texture as rows of texels, texel (0, 0) first.
fn texels(engine: &EngineInner, handle: TextureHandle) -> Vec<Vec<[u8; 4]>> {
    let (width, height) = engine.texture_pool.get_size(handle).expect("size");
    let bytes = now(engine.gpu().read_rgba(handle, 0, 0, width, height));
    bytes
        .chunks_exact(width as usize * 4)
        .map(|row| row.chunks_exact(4).map(|t| [t[0], t[1], t[2], t[3]]).collect())
        .collect()
}

const CLEAR: [u8; 4] = [0, 0, 0, 0];
const RED: [u8; 4] = [255, 0, 0, 255];
const GREEN: [u8; 4] = [0, 255, 0, 255];
const BLUE: [u8; 4] = [0, 0, 255, 255];
const WHITE: [u8; 4] = [255, 255, 255, 255];

fn layer_json(id: &str, x: i32, y: i32, width: u32, height: u32, opacity: f32) -> String {
    format!(
        r#"{{"id":"{id}","name":"{id}","layer_type":"Raster","visible":true,"locked":false,
            "opacity":{opacity},"blend_mode":"Normal","x":{x},"y":{y},"width":{width},"height":{height},
            "clip_to_below":false,"mask":null}}"#
    )
}

#[test]
fn eight_bit_pixels_read_back_as_uploaded_with_texel_zero_first() {
    let Some(mut engine) = engine(4, 4) else { return };
    let source = coordinates(&mut engine, 5, 3);
    let read = texels(&engine, source);
    assert_eq!(read[0][0], [0, 0, 200, 255]);
    assert_eq!(read[0][4], [40, 0, 200, 255]);
    assert_eq!(read[2][1], [10, 20, 200, 255]);
    assert_no_gpu_errors();
}

#[test]
fn a_read_that_leaves_the_texture_is_zero_outside_it() {
    let Some(mut engine) = engine(4, 4) else { return };
    let source = solid(&mut engine, 2, 2, RED);
    // 4x4 around the texture, as the eyedropper samples around a corner.
    let bytes = now(engine.gpu().read_rgba(source, -1, -1, 4, 4));
    let rows: Vec<Vec<[u8; 4]>> =
        bytes.chunks_exact(16).map(|row| row.chunks_exact(4).map(|t| [t[0], t[1], t[2], t[3]]).collect()).collect();
    assert_eq!(rows[0], [CLEAR; 4]);
    assert_eq!(rows[1], [CLEAR, RED, RED, CLEAR]);
    assert_eq!(rows[2], [CLEAR, RED, RED, CLEAR]);
    assert_eq!(rows[3], [CLEAR; 4]);
    assert_no_gpu_errors();
}

#[test]
fn a_pass_draws_texel_for_texel_with_uv_zero_at_texel_zero() {
    let Some(mut engine) = engine(4, 4) else { return };
    let source = coordinates(&mut engine, 4, 3);
    let target = engine.texture_pool.acquire(4, 3).unwrap();
    assert!(engine.pass(&engine.shaders.blit, ()).texture("u_tex", source).draw(Target::Texture(target)));
    assert_eq!(texels(&engine, target), texels(&engine, source));
    assert_no_gpu_errors();
}

#[test]
fn a_viewport_inside_the_target_leaves_the_rest_alone() {
    let Some(mut engine) = engine(4, 4) else { return };
    let source = solid(&mut engine, 2, 2, GREEN);
    let target = solid(&mut engine, 4, 4, BLUE);
    assert!(engine.pass(&engine.shaders.blit, ()).texture("u_tex", source).viewport(1, 2, 2, 2).draw(Target::Texture(target)));
    let read = texels(&engine, target);
    assert_eq!(read[0], [BLUE; 4]);
    assert_eq!(read[1], [BLUE; 4]);
    assert_eq!(read[2], [BLUE, GREEN, GREEN, BLUE]);
    assert_eq!(read[3], [BLUE, GREEN, GREEN, BLUE]);
    assert_no_gpu_errors();
}

#[test]
fn a_viewport_that_leaves_the_target_is_clipped_not_rejected() {
    let Some(mut engine) = engine(4, 4) else { return };
    let source = coordinates(&mut engine, 4, 4);
    let target = solid(&mut engine, 4, 4, BLUE);
    // The source placed two texels left and one down: WebGL clips the
    // viewport to the target, WebGPU would refuse it.
    assert!(engine.pass(&engine.shaders.blit, ()).texture("u_tex", source).viewport(-2, 1, 4, 4).draw(Target::Texture(target)));
    let read = texels(&engine, target);
    assert_eq!(read[0], [BLUE; 4], "row 0 is above the viewport");
    for y in 1..4usize {
        for x in 0..4usize {
            let expected = if x < 2 { [(x as u8 + 2) * 10, (y as u8 - 1) * 10, 200, 255] } else { BLUE };
            assert_eq!(read[y][x], expected, "texel ({x}, {y})");
        }
    }
    assert_no_gpu_errors();
}

#[test]
fn a_clear_under_a_scissor_clears_only_the_scissor() {
    let Some(mut engine) = engine(4, 4) else { return };
    let source = solid(&mut engine, 4, 4, GREEN);
    let target = solid(&mut engine, 4, 4, BLUE);
    // Clear to red and draw green, both limited to the 2x1 rect: nothing
    // red survives the draw and nothing outside the rect is touched.
    let _ = engine
        .pass(&engine.shaders.blit, ())
        .texture("u_tex", source)
        .scissor(Scissor::Rect(Rect::new(1, 2, 2, 1)))
        .clear([1.0, 0.0, 0.0, 1.0])
        .draw(Target::Texture(target));
    let read = texels(&engine, target);
    assert_eq!(read[1], [BLUE; 4]);
    assert_eq!(read[2], [BLUE, GREEN, GREEN, BLUE]);
    assert_eq!(read[3], [BLUE; 4]);

    // With the viewport elsewhere the draw misses the scissor and the
    // clear, which a viewport does not limit, is what shows.
    let _ = engine
        .pass(&engine.shaders.blit, ())
        .texture("u_tex", source)
        .viewport(0, 0, 1, 1)
        .scissor(Scissor::Rect(Rect::new(1, 2, 2, 1)))
        .clear([1.0, 0.0, 0.0, 1.0])
        .draw(Target::Texture(target));
    assert_eq!(texels(&engine, target)[2], [BLUE, RED, RED, BLUE]);
    assert_no_gpu_errors();
}

#[test]
fn a_whole_clear_and_a_rect_clear() {
    let Some(mut engine) = engine(4, 4) else { return };
    let target = solid(&mut engine, 3, 3, BLUE);
    assert!(engine.gpu().clear(target, [0.0, 1.0, 0.0, 1.0]));
    assert_eq!(texels(&engine, target), vec![vec![GREEN; 3]; 3]);
    // A rect that hangs off the texture clears the part inside it.
    assert!(engine.gpu().clear_rect(target, Rect::new(2, 1, 5, 1), [1.0, 0.0, 0.0, 1.0]));
    let read = texels(&engine, target);
    assert_eq!(read[0], [GREEN; 3]);
    assert_eq!(read[1], [GREEN, GREEN, RED]);
    assert_eq!(read[2], [GREEN; 3]);
    assert_no_gpu_errors();
}

#[test]
fn a_region_is_copied_to_the_origin_of_another_texture() {
    let Some(mut engine) = engine(4, 4) else { return };
    let source = coordinates(&mut engine, 4, 4);
    let fbo = engine.fbo_pool.create().unwrap();
    engine.fbo_pool.attach_texture(fbo, engine.texture_pool.get(source).unwrap());
    let target = solid(&mut engine, 2, 2, BLUE);
    assert!(engine.gpu().copy_region(fbo, Rect::new(1, 2, 2, 2), target));
    let read = texels(&engine, target);
    assert_eq!(read[0], [[10, 20, 200, 255], [20, 20, 200, 255]]);
    assert_eq!(read[1], [[10, 30, 200, 255], [20, 30, 200, 255]]);
    assert_no_gpu_errors();
}

#[test]
fn the_blend_modes_use_the_webgl_equations() {
    let Some(mut engine) = engine(4, 4) else { return };
    // Premultiplied half-opaque red over opaque blue.
    let source = solid(&mut engine, 2, 2, [128, 0, 0, 128]);

    let over = solid(&mut engine, 2, 2, BLUE);
    assert!(engine.pass(&engine.shaders.blit, ()).texture("u_tex", source).blend(Blend::PremulOver).draw(Target::Texture(over)));
    let [r, g, b, a] = texels(&engine, over)[0][0];
    assert!((r as i32 - 128).abs() <= 1 && g == 0 && (b as i32 - 127).abs() <= 1 && a == 255, "over: {:?}", [r, g, b, a]);

    let max = solid(&mut engine, 2, 2, [64, 200, 0, 64]);
    assert!(engine.pass(&engine.shaders.blit, ()).texture("u_tex", source).blend(Blend::Max).draw(Target::Texture(max)));
    assert_eq!(texels(&engine, max)[0][0], [128, 200, 0, 128]);

    // Straight colour laid over by its alpha, the target's alpha kept.
    let keep = solid(&mut engine, 2, 2, [0, 0, 255, 200]);
    let straight = solid(&mut engine, 2, 2, [255, 0, 0, 128]);
    assert!(engine.pass(&engine.shaders.blit, ()).texture("u_tex", straight).blend(Blend::OverKeepAlpha).draw(Target::Texture(keep)));
    let [r, _, b, a] = texels(&engine, keep)[0][0];
    assert!((r as i32 - 128).abs() <= 1 && (b as i32 - 127).abs() <= 1 && a == 200, "keep alpha: {:?}", [r, b, a]);
    assert_no_gpu_errors();
}

#[test]
fn uniforms_changed_between_draws_reach_the_draw_they_were_set_for() {
    let Some(mut engine) = engine(4, 4) else { return };
    let source = coordinates(&mut engine, 4, 1);
    let target = solid(&mut engine, 4, 1, BLUE);
    // Each draw fills one texel with a different source texel: the first
    // samples the source's last texel, the last its first.
    let pick = |x: u32| BlitRegionParams { scale: [0.0, 0.0], offset: [(x as f32 + 0.5) / 4.0, 0.5] };
    let mut pass = engine
        .pass(&engine.shaders.blit_region, pick(0))
        .texture("u_tex", source)
        .begin(Target::Texture(target))
        .expect("pass begins");
    for x in 0..4u32 {
        pass.set(&pick(3 - x));
        pass.draw_in(Rect::new(x as i32, 0, 1, 1));
    }
    pass.end();
    let read = texels(&engine, target);
    assert_eq!(read[0], [[30, 0, 200, 255], [20, 0, 200, 255], [10, 0, 200, 255], [0, 0, 200, 255]]);
    assert_no_gpu_errors();
}

#[test]
fn more_draws_than_the_uniform_arena_holds_still_all_land() {
    let Some(mut engine) = engine(4, 4) else { return };
    let source = coordinates(&mut engine, 4, 1);
    let target = solid(&mut engine, 4, 1, BLUE);
    let pick = |x: u32| BlitRegionParams { scale: [0.0, 0.0], offset: [(x as f32 + 0.5) / 4.0, 0.5] };
    let mut pass = engine
        .pass(&engine.shaders.blit_region, pick(0))
        .texture("u_tex", source)
        .begin(Target::Texture(target))
        .expect("pass begins");
    // 5,000 draws with a uniform change each: the arena holds about 4,000
    // before the pass has to submit and carry on.
    for i in 0..5000u32 {
        let x = i % 4;
        pass.set(&pick(x));
        pass.draw_in(Rect::new(x as i32, 0, 1, 1));
    }
    pass.end();
    assert_eq!(texels(&engine, target), texels(&engine, source));
    assert_no_gpu_errors();
}

#[test]
fn single_byte_data_goes_up_and_comes_back_through_eight_bit_targets() {
    let Some(mut engine) = engine(4, 4) else { return };
    let bytes: Vec<u8> = (0..15u8).map(|i| i * 17).collect();
    let mask = engine.upload_mask_texture(&bytes, 5, 3).expect("mask texture");
    assert_eq!(now(engine.read_texture_r8(mask, 5, 3)), bytes);
    let rgba = now(engine.read_texture_rgba8(mask, 5, 3));
    assert_eq!(rgba.len(), 5 * 3 * 4);
    assert_eq!(rgba[4 * 7], bytes[7]);
    assert_no_gpu_errors();
}

#[test]
fn the_background_colour_fills_an_empty_document() {
    let Some(mut engine) = engine(6, 4) else { return };
    engine.set_background_color(1.0, 0.0, 0.0, 1.0).expect("background");
    assert!(engine.set_background_color(f32::NAN, 0.0, 0.0, 1.0).is_err(), "a NaN is refused");
    let pixels = now(compositor::composite_for_export(&mut engine));
    assert_eq!(pixels.len(), 6 * 4 * 4);
    assert!(pixels.chunks_exact(4).all(|p| p == RED));
    assert_no_gpu_errors();
}

#[test]
fn a_layer_composites_at_its_position_and_opacity() {
    let Some(mut engine) = engine(6, 4) else { return };
    engine.set_background_color(1.0, 1.0, 1.0, 1.0).expect("background");
    commands::layer::add_layer(&mut engine, &layer_json("ink", 1, 2, 3, 1, 0.5)).expect("layer");
    commands::layer::upload_layer_pixels(&mut engine, "ink", &[BLUE; 3].concat(), 3, 1, 0, 0).expect("pixels");
    let pixels = now(compositor::composite_for_export(&mut engine));
    let at = |x: usize, y: usize| -> [u8; 4] { pixels[(y * 6 + x) * 4..][..4].try_into().unwrap() };
    assert_eq!(at(0, 2), WHITE);
    assert_eq!(at(4, 2), WHITE);
    assert_eq!(at(1, 1), WHITE, "the layer is on row 2, counted from the top");
    for x in 1..4 {
        let [r, g, b, a] = at(x, 2);
        assert!((r as i32 - 128).abs() <= 1 && (g as i32 - 128).abs() <= 1 && b == 255 && a == 255, "({x}, 2): {:?}", [r, g, b, a]);
    }
    assert_no_gpu_errors();
}

#[test]
fn a_filter_a_thumbnail_and_content_bounds_agree_on_one_layer() {
    let Some(mut engine) = engine(8, 8) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, 8, 8, 1.0)).expect("layer");
    // An opaque 3x2 block at (2, 5) in an otherwise empty layer.
    let mut pixels = vec![CLEAR; 64];
    for y in 5..7 {
        for x in 2..5 {
            pixels[y * 8 + x] = [200, 100, 0, 255];
        }
    }
    commands::layer::upload_layer_pixels(&mut engine, "art", pixels.as_flattened(), 8, 8, 0, 0).expect("pixels");

    let bounds = task::run_now(&mut engine, |cx| commands::layer::get_layer_content_bounds(cx, "art".to_string()));
    assert_eq!(bounds, [2, 5, 3, 2]);

    commands::filter::adjust::filter_invert(&mut engine, "art");
    let inverted = now(commands::layer::read_layer_pixels(&engine, "art"));
    assert_eq!(inverted[(5 * 8 + 2) * 4..][..4], [55, 155, 255, 255]);

    let thumbnail = now(commands::layer::read_layer_thumbnail(&engine, "art", 4));
    assert_eq!(thumbnail[..8], [4, 0, 0, 0, 4, 0, 0, 0]);
    assert_eq!(thumbnail.len(), 8 + 4 * 4 * 4);
    assert_no_gpu_errors();
}

/// 80% grey with one stop of exposure is 1.6. Float textures hold that, but
/// a read clips it, so each case takes the stop off again and reads that.
fn exposed_then_unexposed(engine: &mut EngineInner, over_white: OverWhite, adj: ImageAdjustmentState) -> [u8; 4] {
    let grey = solid(engine, 2, 2, [204, 204, 204, 255]);
    let bright = engine.texture_pool.acquire(2, 2).unwrap();
    let back = engine.texture_pool.acquire(2, 2).unwrap();
    let up = ImageAdjustmentState { exposure: 1.0, ..adj };
    let down = ImageAdjustmentState { exposure: -1.0, ..Default::default() };
    assert!(adjustments::pass(engine.imaging(), grey, &up, 0.0, 0, over_white).draw(Target::Texture(bright)));
    assert!(adjustments::pass(engine.imaging(), bright, &down, 0.0, 0, OverWhite::Clipped).draw(Target::Texture(back)));
    texels(engine, back)[0][0]
}

#[test]
fn adjustments_keep_what_goes_over_white_only_when_asked() {
    let Some(mut engine) = engine(4, 4) else { return };
    let plain = ImageAdjustmentState::default;

    // Clipped at white, then halved: 50% grey.
    assert_eq!(exposed_then_unexposed(&mut engine, OverWhite::Clipped, plain()), [128, 128, 128, 255]);
    // Kept at 1.6, then halved: the 80% grey it started as.
    assert_eq!(exposed_then_unexposed(&mut engine, OverWhite::Kept, plain()), [204, 204, 204, 255]);
    // An adjustment that rebuilds the colour clips even when asked to keep:
    // inverted white is black, and the excess is not added to it.
    let inverted = ImageAdjustmentState { invert: true, ..plain() };
    assert_eq!(exposed_then_unexposed(&mut engine, OverWhite::Kept, inverted), [0, 0, 0, 255]);
    assert_no_gpu_errors();
}

#[test]
fn bloom_keeps_the_layer_and_adds_a_glow() {
    let Some(mut engine) = engine(16, 16) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, 16, 16, 1.0)).expect("layer");
    // A white square on a dark, opaque ground.
    let mut pixels = vec![[20u8, 20, 30, 255]; 256];
    for y in 6..10 {
        for x in 6..10 {
            pixels[y * 16 + x] = WHITE;
        }
    }
    commands::layer::upload_layer_pixels(&mut engine, "art", pixels.as_flattened(), 16, 16, 0, 0).expect("pixels");
    commands::filter::stylize::filter_bloom(&mut engine, "art", 0.5, 0.5, 3, 1.0);
    let bloomed = now(commands::layer::read_layer_pixels(&engine, "art"));
    let at = |x: usize, y: usize| -> [u8; 4] { bloomed[(y * 16 + x) * 4..][..4].try_into().unwrap() };
    assert_eq!(at(7, 7), WHITE, "the bright square stays");
    assert_eq!(at(0, 0)[3], 255, "the ground stays opaque");
    assert!(at(5, 7)[0] > 20, "light spills onto the ground beside the square: {:?}", at(5, 7));
    assert_no_gpu_errors();
}

/// A 16×16 layer of linear camera RGB: smooth ramps, saturated colours and
/// values over white, as `rawRenderLinearBand` produces.
fn linear_camera_rgb(size: u32) -> Vec<f32> {
    (0..size * size)
        .flat_map(|i| {
            let (x, y) = ((i % size) as f32 / (size - 1) as f32, (i / size) as f32 / (size - 1) as f32);
            [x * 1.6, (x * y).sqrt() * 0.9, (1.0 - y) * 0.7 + 0.002, 1.0]
        })
        .collect()
}

/// The develop pass over the composite against
/// `lopsy_core::raw::stage::develop_reference` on the layer's half
/// floats. Returns the largest difference, in 16-bit steps, on channels
/// both clip to 0..1.
fn develop_on_the_gpu_vs_reference(settings: &lopsy_core::raw::settings::RawDevelopSettings) -> Option<u32> {
    let size = 16u32;
    let mut engine = engine(size, size)?;
    commands::layer::add_layer(&mut engine, &layer_json("raw", 0, 0, size, size, 1.0)).expect("layer");
    let linear = linear_camera_rgb(size);
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "raw", size, size, 0, 0, size, size, &linear)
        .expect("pixels");
    commands::develop::set_raw_develop_json_whole(&mut engine, &serde_json::to_string(settings).unwrap()).expect("develop");
    let gpu = now(compositor::composite_for_export_u16(&mut engine));
    let expected = lopsy_core::raw::stage::develop_reference(&as_halves(&linear), settings);
    let worst = gpu
        .iter()
        .zip(&expected)
        .map(|(&g, &e)| (g as i64 - (e.clamp(0.0, 1.0) * 65535.0).round() as i64).unsigned_abs() as u32)
        .max()
        .unwrap();
    assert_no_gpu_errors();
    Some(worst)
}

fn develop_settings() -> lopsy_core::raw::settings::RawDevelopSettings {
    use lopsy_core::raf::{base_curves, develop};
    lopsy_core::raw::settings::RawDevelopSettings {
        wb_ratio: [1.0, 1.0, 1.0],
        // A neutralized X-Trans cam→sRGB matrix (rows sum to 1).
        cam_to_rgb: [1.71, -0.62, -0.09, -0.21, 1.48, -0.27, 0.04, -0.47, 1.43],
        exposure_ev: develop::baseline_exposure_ev(),
        saturation: 1.2,
        highlight_desaturation: true,
        base_curve: Some(base_curves::curve_lut(base_curves::curve_for_film_mode(None)).to_vec()),
        look: None,
        clip_levels: None,
        noise: None,
    }
}

/// `develop_settings` with each film look (`lopsy_core::raf::film_looks`):
/// its curve, saturation and look.
fn look_settings() -> Vec<(String, lopsy_core::raw::settings::RawDevelopSettings)> {
    lopsy_core::raf::film_looks::LOOKS
        .iter()
        .map(|f| {
            let sim = lopsy_core::raf::film_looks::simulation(Some(f.modes[0]));
            let s = lopsy_core::raw::settings::RawDevelopSettings {
                base_curve: Some(sim.curve),
                saturation: sim.saturation,
                look: sim.look,
                ..develop_settings()
            };
            (format!("{:#x}", f.modes[0]), s)
        })
        .collect()
}

#[test]
fn the_raw_develop_stage_matches_its_cpu_reference() {
    // The layer and the composite are half floats. The reference reads the
    // layer's half floats, as the GPU does; the composite's rounding is
    // left, about 1/2048 of relative error into a gamma-encoded output.
    let Some(worst) = develop_on_the_gpu_vs_reference(&develop_settings()) else { return };
    eprintln!("raw develop, defaults: worst {worst} of 65535");
    assert!(worst <= 160, "worst difference {worst} 16-bit steps");

    let warm = lopsy_core::raw::settings::RawDevelopSettings {
        wb_ratio: [1.15, 1.0, 0.82],
        exposure_ev: develop_settings().exposure_ev - 0.7,
        base_curve: None,
        highlight_desaturation: false,
        ..develop_settings()
    };
    let worst = develop_on_the_gpu_vs_reference(&warm).unwrap();
    eprintln!("raw develop, warm and darker, no curve: worst {worst} of 65535");
    assert!(worst <= 160, "worst difference {worst} 16-bit steps");

    // Each film look, rendered to sRGB through it (the fallback without the
    // working space), and one without its curve.
    for (name, s) in look_settings() {
        let worst = develop_on_the_gpu_vs_reference(&s).unwrap();
        eprintln!("raw develop, film look {name}: worst {worst} of 65535");
        assert!(worst <= 160, "film look {name}: worst difference {worst} 16-bit steps");
    }
    let (_, s) = &look_settings()[0];
    let no_curve = lopsy_core::raw::settings::RawDevelopSettings { base_curve: None, ..s.clone() };
    let worst = develop_on_the_gpu_vs_reference(&no_curve).unwrap();
    eprintln!("raw develop, film look without a curve: worst {worst} of 65535");
    assert!(worst <= 160, "film look without a curve: worst difference {worst} 16-bit steps");
}

#[test]
fn without_a_raw_develop_stage_the_composite_is_unchanged() {
    let Some(mut engine) = engine(6, 4) else { return };
    engine.set_background_color(1.0, 1.0, 1.0, 1.0).expect("background");
    commands::layer::add_layer(&mut engine, &layer_json("ink", 1, 2, 3, 1, 0.5)).expect("layer");
    commands::layer::upload_layer_pixels(&mut engine, "ink", &[BLUE; 3].concat(), 3, 1, 0, 0).expect("pixels");
    let before = now(compositor::composite_for_export(&mut engine));
    commands::develop::set_raw_develop_json_whole(&mut engine, &serde_json::to_string(&develop_settings()).unwrap())
        .expect("develop");
    assert!(engine.needs_recomposite);
    let developed = now(compositor::composite_for_export(&mut engine));
    assert_ne!(before, developed);
    commands::develop::clear_raw_develop(&mut engine);
    assert!(engine.develop.raw.is_none() && engine.needs_recomposite);
    assert_eq!(now(compositor::composite_for_export(&mut engine)), before);
    assert_no_gpu_errors();
}

#[test]
fn the_color_mixer_matches_its_cpu_reference_and_clears() {
    let Some(mut engine) = engine(4, 1) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, 4, 1, 1.0)).expect("layer");
    let texels = [[200u8, 60, 40, 255], [60, 160, 70, 255], [50, 80, 200, 255], [128, 128, 128, 255]];
    commands::layer::upload_layer_pixels(&mut engine, "art", texels.as_flattened(), 4, 1, 0, 0).expect("pixels");
    let before = now(compositor::composite_for_export(&mut engine));
    let values: [f32; 24] = std::array::from_fn(|k| [40.0, -60.0, 20.0, 80.0, -30.0, 50.0][k % 6]);
    commands::develop::set_image_color_mixer(&mut engine, &values).expect("mixer");
    let mixed = now(compositor::composite_for_export(&mut engine));
    let input: Vec<f32> = texels.as_flattened().iter().map(|&v| v as f32 / 255.0).collect();
    let expected = lopsy_core::color_mixer::color_mixer_reference(&input, &values);
    for (g, e) in mixed.iter().zip(&expected) {
        assert!((*g as f32 - e * 255.0).abs() <= 1.5, "{mixed:?} vs {expected:?}");
    }
    commands::develop::clear_image_color_mixer(&mut engine);
    assert_eq!(now(compositor::composite_for_export(&mut engine)), before);
    assert_no_gpu_errors();
}

#[test]
fn the_detail_stages_change_the_composite_and_clear_back() {
    let Some(mut engine) = engine(64, 32) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, 64, 32, 1.0)).expect("layer");
    let texels: Vec<[u8; 4]> = (0..64 * 32).map(|i| if i % 64 < 32 { [60, 70, 90, 255] } else { [190, 170, 150, 255] }).collect();
    commands::layer::upload_layer_pixels(&mut engine, "art", texels.as_flattened(), 64, 32, 0, 0).expect("pixels");
    let before = now(compositor::composite_for_export(&mut engine));
    commands::develop::set_image_detail(&mut engine, &[100.0, 1.0, 0.0, 50.0, 50.0, 0.0, 1.0]).expect("detail");
    commands::develop::set_image_local_contrast(&mut engine, &[50.0, 50.0, 40.0, 1.0]).expect("local contrast");
    let after = now(compositor::composite_for_export(&mut engine));
    assert_ne!(before, after);
    commands::develop::clear_image_detail(&mut engine);
    commands::develop::clear_image_local_contrast(&mut engine);
    assert_eq!(now(compositor::composite_for_export(&mut engine)), before);
    assert_no_gpu_errors();
}

#[test]
fn areas_change_exports_but_their_overlay_never_does() {
    let Some(mut engine) = engine(16, 8) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, 16, 8, 1.0)).expect("layer");
    commands::layer::upload_layer_pixels(&mut engine, "art", &[[100u8, 110, 120, 255]; 128].concat(), 16, 8, 0, 0).expect("pixels");
    let plain = now(compositor::composite_for_export(&mut engine));
    let mut area = [0.0f32; 16];
    area[2] = 1.0;
    area[5] = 16.0;
    area[9] = 1.0;
    commands::develop::set_image_areas(&mut engine, &area).expect("areas");
    let applied = now(compositor::composite_for_export(&mut engine));
    assert_ne!(applied, plain);
    commands::develop::set_image_area_overlay(&mut engine, 0);
    assert_eq!(now(compositor::composite_for_export(&mut engine)), applied);
    commands::develop::clear_image_areas(&mut engine);
    assert_eq!(now(compositor::composite_for_export(&mut engine)), plain);
    assert_no_gpu_errors();
}

#[test]
fn an_areas_layer_grades_inside_its_mask_as_its_reference_says() {
    let Some(mut engine) = engine(16, 8) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, 16, 8, 1.0)).expect("layer");
    commands::layer::upload_layer_pixels(&mut engine, "art", &[[100u8, 110, 120, 255]; 128].concat(), 16, 8, 0, 0).expect("pixels");
    let plain = now(compositor::composite_for_export(&mut engine));
    // A linear mask with none of the built-in adjustments: all of its effect at x = 0, none from x = 12.
    let mut area = [0.0f32; 16];
    area[2] = 1.0;
    area[5] = 12.0;
    commands::develop::set_image_areas(&mut engine, &area).expect("areas");
    assert_eq!(now(compositor::composite_for_export(&mut engine)), plain, "an area with nothing set changes nothing");

    // Its layer: a warm global tint, as `compileColorGrade` packs one.
    let mut grade = [0.0f32; 18];
    grade[12] = 0.2;
    grade[14] = -0.2;
    grade[16] = 1.0;
    grade[17] = 0.25;
    commands::develop::set_image_area_color_grading(&mut engine, 0, &grade).expect("grade");
    let graded = now(compositor::composite_for_export(&mut engine));
    let texel = |image: &[u8], x: usize| image[4 * x..4 * x + 4].to_vec();
    assert_ne!(texel(&graded, 0), texel(&plain, 0), "graded where the mask is full");
    assert_eq!(texel(&graded, 13), texel(&plain, 13), "untouched past the mask");

    // The same grade through a mask that covers everything is the layer itself: the reference lays it over
    // the plain image with the first mask as its opacity.
    let mut everywhere = area;
    everywhere[3] = 1000.0;
    everywhere[5] = 2000.0;
    commands::develop::set_image_areas(&mut engine, &everywhere).expect("areas");
    let layer = now(compositor::composite_for_export(&mut engine));
    let floats = |image: &[u8]| image.iter().map(|&v| f32::from(v) / 255.0).collect::<Vec<f32>>();
    let (parsed, _) = lopsy_core::areas::parse_areas(&area).expect("parse");
    let expected = lopsy_core::areas::area_layer_reference(&floats(&plain), &floats(&layer), 16, 8, &parsed[0]);
    for (i, (&got, want)) in graded.iter().zip(expected).enumerate() {
        assert!((f32::from(got) / 255.0 - want).abs() <= 2.0 / 255.0, "byte {i}: {got} against {want}");
    }

    // A layer for a place no area has draws nothing, and clearing them puts the photo back.
    commands::develop::set_image_areas(&mut engine, &area).expect("areas");
    commands::develop::set_image_area_color_grading(&mut engine, 3, &grade).expect("grade");
    assert_eq!(now(compositor::composite_for_export(&mut engine)), graded);
    assert!(commands::develop::set_image_area_color_grading(&mut engine, 8, &grade).is_err());
    commands::develop::clear_image_area_layers(&mut engine);
    assert_eq!(now(compositor::composite_for_export(&mut engine)), plain);
    assert_no_gpu_errors();
}

#[test]
fn an_areas_layer_runs_every_stage_it_was_given_and_leaves_the_documents_settings_alone() {
    let Some(mut engine) = engine(64, 32) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, 64, 32, 1.0)).expect("layer");
    // Stripes, so local contrast, sharpening and noise reduction have something to work on.
    let texels: Vec<[u8; 4]> = (0..64 * 32).map(|i| if (i % 64) / 4 % 2 == 0 { [70, 90, 120, 255] } else { [170, 150, 110, 255] }).collect();
    commands::layer::upload_layer_pixels(&mut engine, "art", texels.as_flattened(), 64, 32, 0, 0).expect("pixels");
    // The document's own colour by hue stays on throughout: a layer must not disturb it.
    let mut mixer = [0.0f32; 24];
    mixer[1] = 40.0;
    commands::develop::set_image_color_mixer(&mut engine, &mixer).expect("mixer");
    // A mask over the left half: all of its effect up to x = 16, none from x = 48.
    let mut area = [0.0f32; 16];
    area[2] = 1.0;
    area[3] = 16.0;
    area[5] = 48.0;
    commands::develop::set_image_areas(&mut engine, &area).expect("areas");
    let plain = now(compositor::composite_for_export(&mut engine));
    let column = |image: &[u8], x: usize| image[4 * x..4 * x + 4].to_vec();

    // Each stage alone changes the image under the mask and nothing past it; taken off, the image is back.
    let lut: Vec<u8> = (0..256u32).flat_map(|i| [(255 - i) as u8; 4]).collect();
    let mut area_mixer = [0.0f32; 24];
    area_mixer[16] = -80.0;
    let stages: [(&str, &dyn Fn(&mut EngineInner)); 6] = [
        ("tone", &|e| commands::develop::set_image_area_tone(e, 0, 60.0, -40.0, 50.0).expect("tone")),
        ("curves", &|e| commands::develop::set_image_area_curves_lut(e, 0, &lut).expect("curves")),
        ("colour by hue", &|e| commands::develop::set_image_area_color_mixer(e, 0, &area_mixer).expect("mixer")),
        ("detail", &|e| commands::develop::set_image_area_detail(e, 0, &[120.0, 1.0, 0.0, 60.0, 60.0, 50.0, 1.0]).expect("detail")),
        ("local contrast", &|e| commands::develop::set_image_area_local_contrast(e, 0, &[60.0, 60.0, 30.0, 1.0]).expect("local contrast")),
        ("finish", &|e| commands::develop::set_image_area_finish(e, 0, &[-60.0, 50.0, 0.0, 50.0, 40.0, 25.0, 50.0, 7.0, 1.0]).expect("finish")),
    ];
    for (name, set) in stages {
        set(&mut engine);
        let layered = now(compositor::composite_for_export(&mut engine));
        assert_ne!(layered, plain, "{name} changes the image");
        for x in 48..64 {
            assert_eq!(column(&layered, x), column(&plain, x), "{name} stays inside the mask (column {x})");
        }
        assert_eq!(now(compositor::composite_for_export(&mut engine)), layered, "{name} draws the same twice");
        commands::develop::clear_image_area_layer(&mut engine, 0);
        assert_eq!(now(compositor::composite_for_export(&mut engine)), plain, "{name} taken off puts the image back");
    }

    // All of them at once, then the document's settings are as they were set.
    for (_, set) in stages {
        set(&mut engine);
    }
    assert_ne!(now(compositor::composite_for_export(&mut engine)), plain);
    assert_eq!(engine.develop.color_mixer, Some(mixer));
    assert!(engine.develop.detail.is_none() && engine.develop.local_contrast.is_none() && engine.develop.finish.is_none());
    assert!(!engine.adjustments.has_curves && engine.adjustments.curves_texture.is_none());
    commands::develop::clear_image_areas(&mut engine);
    assert!(engine.develop.area_layers.is_empty());
    assert_no_gpu_errors();
}

#[test]
fn screen_only_views_never_reach_exports() {
    let Some(mut engine) = engine(8, 4) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, 8, 4, 1.0)).expect("layer");
    let texels: Vec<[u8; 4]> = (0..32).map(|i| if i % 8 < 4 { [0, 0, 0, 255] } else { WHITE }).collect();
    commands::layer::upload_layer_pixels(&mut engine, "art", texels.as_flattened(), 8, 4, 0, 0).expect("pixels");
    commands::develop::set_image_detail(&mut engine, &[100.0, 1.0, 20.0, 0.0, 0.0, 0.0, 1.0]).expect("detail");
    let before = now(compositor::composite_for_export(&mut engine));
    let before_png = now(compositor::export_png_16(&mut engine, 0));
    let shown = now(commands::develop::read_develop_histogram(&mut engine));
    commands::develop::set_clipping_warning(&mut engine, true, true);
    commands::develop::set_image_detail_mask_view(&mut engine, true);
    commands::develop::set_gamut_warning(&mut engine, Some(lopsy_core::output::OutputTarget::Srgb));
    assert_ne!(now(commands::develop::read_develop_histogram(&mut engine)), shown, "the live frame shows them");
    assert_eq!(now(compositor::composite_for_export(&mut engine)), before);
    assert_eq!(now(compositor::export_png_16(&mut engine, 0)), before_png);
    assert_no_gpu_errors();
}

#[test]
fn the_develop_histogram_counts_the_displayed_pixels() {
    let Some(mut engine) = engine(8, 4) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, 8, 4, 1.0)).expect("layer");
    // Left half red, right half mid grey.
    let pixels: Vec<[u8; 4]> = (0..32).map(|i| if i % 8 < 4 { RED } else { [128, 128, 128, 255] }).collect();
    commands::layer::upload_layer_pixels(&mut engine, "art", pixels.as_flattened(), 8, 4, 0, 0).expect("pixels");
    let h = now(commands::develop::read_develop_histogram(&mut engine));
    assert_eq!(h.len(), 1024);
    assert_eq!((h[255], h[128]), (16, 16), "red channel");
    assert_eq!((h[256], h[256 + 128]), (16, 16), "green channel");
    assert_eq!((h[768 + 54], h[768 + 128]), (16, 16), "luminance");
    assert_no_gpu_errors();
}

// ---------------------------------------------------------------------------
// The develop stages against their CPU references
// ---------------------------------------------------------------------------
//
// Each test below develops one picture through one stage on the GPU and
// through the stage's reference in `lopsy-core`, and compares them in
// 16-bit steps (1/65535).
//
// Every texture is half float, which keeps 11 significant bits: one unit
// in the last place (ulp) is 32 steps for a value in 0.5..1, 16 in
// 0.25..0.5, and so on. The stage's output is stored that way, and so is
// every blur a stage makes, pass by pass, before the combining shader
// reads it. How a GPU rounds when it stores is its own: the Apple GPU these
// were written on rounds toward zero (the comparison below says which
// fits), others to nearest. Fed blurs that are not
// rounded, the reference is off by a bias of up to an ulp per store, which
// the combining shaders multiply by their gain. So the CPU side here
// stores its blurs and its result as the GPU does, both ways, and the
// comparison takes the rounding that fits better. What is left is the
// rounding of values that sit on either side of an ulp boundary after the
// two sides' f32 maths, and the GPU's own `exp`, `pow` and bilinear
// weights; the mean difference is then about a step.

/// How a value is rounded when it is stored in a half-float texture.
#[derive(Clone, Copy, Debug)]
enum HalfRounding {
    Nearest,
    TowardZero,
}

impl HalfRounding {
    fn store(self, values: &mut [f32]) {
        use lopsy_core::half::{f16_to_f32, f32_to_f16};
        for v in values {
            *v = match self {
                Self::Nearest => f16_to_f32(f32_to_f16(*v)),
                // Dropping the 13 low mantissa bits of an f32 is a half's
                // rounding toward zero wherever the half is normal (above
                // 6.1e-5); below that it keeps a little more than a half
                // would, far under a 16-bit step.
                Self::TowardZero => f32::from_bits(v.to_bits() & !0x1fff),
            };
        }
    }
}

/// A `w`×`h` picture that gives every stage something to do: 8-pixel
/// blocks with hard edges in both directions, ramps across and down, a
/// fine texture, per-pixel noise, and a grey ramp from 0 to 1 along the
/// top rows. Opaque, straight RGBA f32.
fn develop_test_picture(w: u32, h: u32) -> Vec<f32> {
    let noise = |x: u32, y: u32, k: u32| lopsy_core::finish::hash(x, y, k) - 0.5;
    (0..w * h)
        .flat_map(|i| {
            let (x, y) = (i % w, i / w);
            let (fx, fy) = (x as f32 / (w - 1) as f32, y as f32 / (h - 1) as f32);
            if y < 4 {
                return [fx, fx, fx, 1.0];
            }
            let block = if (x / 8 + y / 8) % 2 == 0 { 0.25 } else { 0.7 };
            let texture = (x as f32 * 0.9).sin() * (y as f32 * 0.7).cos();
            let r = 0.5 * block + 0.4 * fx + 0.05 * texture + 0.08 * noise(x, y, 1);
            let g = 0.6 * block + 0.3 * fy + 0.08 * texture + 0.08 * noise(x, y, 2);
            let b = 0.35 + 0.5 * (1.0 - fx) * fy - 0.2 * block + 0.1 * texture + 0.08 * noise(x, y, 3);
            [r.clamp(0.0, 1.0), g.clamp(0.0, 1.0), b.clamp(0.0, 1.0), 1.0]
        })
        .collect()
}

/// The size of every stage comparison's document: big enough for the
/// pyramid blurs to have several texels each way.
const STAGE_W: u32 = 96;
const STAGE_H: u32 = 64;

/// The composite a stage reads and what the stage made of it.
struct StageRun {
    /// The composite before the stage. The 16-bit read is within half a
    /// step of each half-float texel, so the nearest half to it is that
    /// texel wherever halves are more than a step apart (above 1/32).
    input: Vec<f32>,
    /// The 16-bit export with the stage on.
    output: Vec<u16>,
}

/// `develop_test_picture` as a document, exported at 16 bits before and
/// after `set` turns a stage on. `None` with no GPU.
fn run_stage(set: &dyn Fn(&mut EngineInner)) -> Option<StageRun> {
    let (w, h) = (STAGE_W, STAGE_H);
    let mut engine = engine(w, h)?;
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, w, h, 1.0)).expect("layer");
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "art", w, h, 0, 0, w, h, &develop_test_picture(w, h))
        .expect("pixels");
    let mut input: Vec<f32> =
        now(compositor::composite_for_export_u16(&mut engine)).iter().map(|&v| f32::from(v) / 65535.0).collect();
    HalfRounding::Nearest.store(&mut input);
    set(&mut engine);
    let output = now(compositor::composite_for_export_u16(&mut engine));
    assert_no_gpu_errors();
    assert_eq!(engine.texture_pool.misuse_count(), 0, "a texture handle was used after its release");
    Some(StageRun { input, output })
}

/// Differences between `gpu` and `expected` in 16-bit steps, colour
/// channels only (every stage keeps alpha), with `expected` clipped to
/// 0..1 as the 16-bit read clips.
fn step_differences(gpu: &[u16], expected: &[f32]) -> Vec<(usize, f32)> {
    assert_eq!(gpu.len(), expected.len());
    gpu.iter()
        .zip(expected)
        .enumerate()
        .filter(|(i, _)| i % 4 != 3)
        .map(|(i, (&g, &e))| (i, (f32::from(g) - e.clamp(0.0, 1.0) * 65535.0).abs()))
        .collect()
}

/// Most a stage may be off on average, in 16-bit steps, once the reference
/// rounds as the GPU does: about a step is the half-float rounding of
/// values that straddle an ulp boundary. A formula that is wrong moves far
/// more pixels than that, by far more.
const MEAN_TOLERANCE: f32 = 4.0;

/// Compares a stage's output with `reference`, which makes the expected
/// image with its blurs stored at `HalfRounding`; the expected image is
/// stored the same way, as the stage's output is. Fails if the mean
/// difference is over `MEAN_TOLERANCE` or any value is more than
/// `tolerance` steps, plus `allowance(i)` for value `i`, off; the message
/// names the pixel.
fn assert_matches_reference(
    what: &str,
    run: &StageRun,
    reference: &dyn Fn(HalfRounding) -> Vec<f32>,
    tolerance: f32,
    allowance: &dyn Fn(usize, HalfRounding) -> f32,
) {
    let (rounding, expected, diffs) = [HalfRounding::Nearest, HalfRounding::TowardZero]
        .into_iter()
        .map(|rounding| {
            let mut expected = reference(rounding);
            rounding.store(&mut expected);
            let diffs = step_differences(&run.output, &expected);
            (rounding, expected, diffs)
        })
        .min_by(|a, b| {
            let mean = |d: &[(usize, f32)]| d.iter().map(|(_, v)| v).sum::<f32>();
            mean(&a.2).total_cmp(&mean(&b.2))
        })
        .unwrap();
    let mean = diffs.iter().map(|(_, d)| d).sum::<f32>() / diffs.len() as f32;
    let (i, worst) = diffs
        .iter()
        .map(|&(i, d)| (i, d - allowance(i, rounding)))
        .max_by(|a, b| a.1.total_cmp(&b.1))
        .unwrap();
    let (x, y, channel) = ((i / 4) as u32 % STAGE_W, (i / 4) as u32 / STAGE_W, i % 4);
    eprintln!("{what}: rounding {rounding:?}, mean {mean:.2} steps, worst {worst:.1} beyond its allowance at ({x}, {y}) channel {channel}");
    assert!(mean <= MEAN_TOLERANCE, "{what}: off by {mean:.2} 16-bit steps on average (rounding {rounding:?})");
    assert!(
        worst <= tolerance,
        "{what}: {worst:.1} 16-bit steps beyond its allowance at ({x}, {y}) channel {channel}: GPU {} against reference {:.1} (rounding {rounding:?})",
        run.output[i],
        expected[i].clamp(0.0, 1.0) * 65535.0,
    );
}

const NO_ALLOWANCE: &dyn Fn(usize, HalfRounding) -> f32 = &|_, _| 0.0;

/// What `develop::detail`'s blur leaves in the texture a combining shader
/// samples, on the CPU: the two passes of a Gaussian of `sigma` working
/// pixels, or, above `PYRAMID_SIGMA`, `thumbnail_box.wgsl`'s box downscale
/// by `ceil(σ / 2)`, the Gaussian of what is left of σ, and the shader's
/// bilinear read at each pixel's centre. Each texture it fills is stored
/// with `rounding`. Returns the image at full size.
/// Sharpening's blur as the engine makes it (`develop::detail`, its
/// `Keep::Luma`): each pixel's luminance, blurred and stored as a half
/// float after each pass, in every colour channel, so the references'
/// `luma` of it is the blurred luminance (the weights add up to 1).
fn engine_luma_blur(img: &[f32], w: usize, h: usize, sigma: f32, rounding: HalfRounding) -> Vec<f32> {
    use lopsy_core::detail;
    assert!(sigma <= detail::PYRAMID_SIGMA, "sharpening never blurs through the pyramid");
    let luma: Vec<f32> = img
        .chunks_exact(4)
        .flat_map(|p| {
            let y = detail::LUMA[0] * p[0] + detail::LUMA[1] * p[1] + detail::LUMA[2] * p[2];
            [y, y, y, 1.0]
        })
        .collect();
    engine_blur(&luma, w, h, sigma, rounding)
}

fn engine_blur(img: &[f32], w: usize, h: usize, sigma: f32, rounding: HalfRounding) -> Vec<f32> {
    use lopsy_core::detail;
    let gaussian = |img: &[f32], w: usize, h: usize, sigma: f32| {
        let mut across = detail::blur_axis(img, w, h, true, sigma);
        rounding.store(&mut across);
        let mut down = detail::blur_axis(&across, w, h, false, sigma);
        rounding.store(&mut down);
        down
    };
    if sigma <= detail::PYRAMID_SIGMA {
        return gaussian(img, w, h, sigma);
    }
    let factor = (sigma / 2.0).ceil().max(2.0) as usize;
    let (lw, lh) = (w.div_ceil(factor).max(1), h.div_ceil(factor).max(1));
    // A clamped, bilinear read of `img` (`iw`×`ih`) at texel coordinates
    // (`qx`, `qy`), texel centres on integers.
    let bilinear = |img: &[f32], iw: usize, ih: usize, qx: f32, qy: f32, c: usize| {
        let at = |x: i32, y: i32| img[(y.clamp(0, ih as i32 - 1) as usize * iw + x.clamp(0, iw as i32 - 1) as usize) * 4 + c];
        let (x0, y0) = (qx.floor(), qy.floor());
        let (fx, fy) = (qx - x0, qy - y0);
        let (x0, y0) = (x0 as i32, y0 as i32);
        let top = at(x0, y0) + fx * (at(x0 + 1, y0) - at(x0, y0));
        let bottom = at(x0, y0 + 1) + fx * (at(x0 + 1, y0 + 1) - at(x0, y0 + 1));
        top + fy * (bottom - top)
    };
    // The box downscale: each output texel averages 2×2 bilinear taps
    // spread over its footprint. The picture is opaque, so the shader's
    // premultiplied and straight averages are the same.
    let footprint = (w as f32 / lw as f32, h as f32 / lh as f32);
    let taps = ((footprint.0 * 0.5).ceil().clamp(1.0, 64.0) as usize, (footprint.1 * 0.5).ceil().clamp(1.0, 64.0) as usize);
    let step = (footprint.0 / taps.0 as f32, footprint.1 / taps.1 as f32);
    let mut low = vec![0.0f32; lw * lh * 4];
    for oy in 0..lh {
        for ox in 0..lw {
            for c in 0..4 {
                let mut sum = 0.0;
                for j in 0..taps.1 {
                    for i in 0..taps.0 {
                        let qx = ox as f32 * footprint.0 + (i as f32 + 0.5) * step.0 - 0.5;
                        let qy = oy as f32 * footprint.1 + (j as f32 + 0.5) * step.1 - 0.5;
                        sum += bilinear(img, w, h, qx, qy, c);
                    }
                }
                low[(oy * lw + ox) * 4 + c] = sum / (taps.0 * taps.1) as f32;
            }
        }
    }
    rounding.store(&mut low);
    let low = gaussian(&low, lw, lh, sigma / factor as f32);
    // The combining shader's linear, clamped read at uv = (x + 0.5) / w.
    let mut out = vec![0.0f32; w * h * 4];
    for y in 0..h {
        for x in 0..w {
            let qx = (x as f32 + 0.5) / w as f32 * lw as f32 - 0.5;
            let qy = (y as f32 + 0.5) / h as f32 * lh as f32 - 0.5;
            for c in 0..4 {
                out[(y * w + x) * 4 + c] = bilinear(&low, lw, lh, qx, qy, c);
            }
        }
    }
    out
}

#[test]
fn noise_reduction_matches_its_cpu_reference() {
    use lopsy_core::detail::{self, DetailSettings};
    let (w, h) = (STAGE_W as usize, STAGE_H as usize);
    // At full resolution the colour blur (σ 6) goes through the box
    // downscale; at half resolution (σ 3) it is a plain Gaussian.
    for (name, values) in [
        ("noise reduction, full size", [0.0, 1.0, 0.0, 70.0, 80.0, 30.0, 1.0]),
        ("noise reduction, half size", [0.0, 1.0, 0.0, 40.0, 100.0, 0.0, 0.5]),
        // Each slider at its end: luminance at 150 widens the range with the mix whole.
        ("noise reduction at its ends", [0.0, 1.0, 0.0, 150.0, 100.0, 100.0, 1.0]),
    ] {
        let Some(run) = run_stage(&|e| commands::develop::set_image_detail(e, &values).expect("detail")) else { return };
        let s = DetailSettings::from_values(&values).unwrap();
        let reference = |rounding| {
            let chroma = engine_blur(&run.input, w, h, detail::NR_CHROMA_SIGMA * s.pixel_scale, rounding);
            detail::noise_reduce_reference(&run.input, &chroma, w, h, &s)
        };
        // An ulp of the output (32) for a value that straddles a boundary,
        // and one more for the colour blur's: the edge guard
        // `exp(-((yb - yc) / 0.08)²)` has a slope of up to 11, and the
        // chroma it swaps in is up to the colour amount times the blur.
        assert_matches_reference(name, &run, &reference, 64.0, NO_ALLOWANCE);
    }
}

#[test]
fn haze_and_local_contrast_match_their_cpu_reference() {
    use lopsy_core::detail::{self, LocalContrastSettings};
    let (w, h) = (STAGE_W as usize, STAGE_H as usize);
    // Both directions of each control. The large blur (σ 50 or 25) always
    // goes through the box downscale; the small one (σ 3 or 1.5) never.
    for (name, values) in [
        ("local contrast and dehaze, full size", [60.0, 50.0, 40.0, 1.0]),
        ("local contrast and added haze, half size", [-50.0, -40.0, -60.0, 0.5]),
        // The new ends: both details at 150, haze added at −150.
        ("details at their top and haze at its bottom", [150.0, 150.0, -150.0, 1.0]),
    ] {
        let Some(run) = run_stage(&|e| commands::develop::set_image_local_contrast(e, &values).expect("local contrast")) else { return };
        let s = LocalContrastSettings::from_values(&values).unwrap();
        let reference = |rounding| {
            let small = engine_blur(&run.input, w, h, detail::LC_SMALL_SIGMA * s.pixel_scale, rounding);
            let large = engine_blur(&run.input, w, h, detail::LC_LARGE_SIGMA * s.pixel_scale, rounding);
            detail::local_contrast_reference(&run.input, &small, &large, w, h, &s)
        };
        // Where an ulp of either blur flips (32 steps for a blur in
        // 0.5..1), the large and small details' gains (up to 1.5 · amount
        // / 100 each) and dehazing's 1 / (1 − k) (up to 1.5 at 40) carry it
        // into the luminance, and the result scales the pixel by y2 / y.
        // A dark pixel beside light ones, as in the rows under the grey
        // ramp, takes the most: about three ulps of the blur, measured.
        // Four are allowed, since another GPU's bilinear weights differ.
        assert_matches_reference(name, &run, &reference, 128.0, NO_ALLOWANCE);
    }
}

#[test]
fn sharpening_matches_its_cpu_reference() {
    use lopsy_core::detail::{self, DetailSettings};
    let (w, h) = (STAGE_W as usize, STAGE_H as usize);
    for (name, values) in [
        ("sharpening, no edge mask", [120.0, 1.2, 0.0, 0.0, 0.0, 0.0, 1.0]),
        ("sharpening, edge mask", [150.0, 2.0, 40.0, 0.0, 0.0, 0.0, 1.0]),
        ("sharpening, edge mask at its top", [150.0, 1.0, 150.0, 0.0, 0.0, 0.0, 1.0]),
    ] {
        let Some(run) = run_stage(&|e| commands::develop::set_image_detail(e, &values).expect("detail")) else { return };
        let s = DetailSettings::from_values(&values).unwrap();
        let blurs = [HalfRounding::Nearest, HalfRounding::TowardZero].map(|r| engine_luma_blur(&run.input, w, h, s.sharpen_sigma(), r));
        let blurred = |rounding| match rounding {
            HalfRounding::Nearest => &blurs[0],
            HalfRounding::TowardZero => &blurs[1],
        };
        let reference = |rounding| detail::sharpen_reference(&run.input, blurred(rounding), w, h, &s);
        let luma = |img: &[f32], x: i32, y: i32| {
            let i = (y.clamp(0, h as i32 - 1) as usize * w + x.clamp(0, w as i32 - 1) as usize) * 4;
            detail::LUMA[0] * img[i] + detail::LUMA[1] * img[i + 1] + detail::LUMA[2] * img[i + 2]
        };
        // An ulp of the output (32) for a value that straddles a boundary,
        // and the unsharp mask adds `amount` (1.5 at most) times an ulp of
        // the blur where one flips: 80 in all.
        //
        // Where the edge mask is on its ramp, an ulp of the blur (4.9e-4)
        // that flips moves the gradient the mask is measured on by up to
        // √2 times that, and the smoothstep's slope (up to 1.5 / (0.025 ·
        // edges / 100)) turns it into a change of the mask that no
        // tolerance of a few ulps covers. That part is allowed per pixel:
        // the mask on either side of the reference's gradient.
        let allowance = |i: usize, rounding| {
            if s.edges <= 0.0 {
                return 0.0;
            }
            let blurred = blurred(rounding);
            let (x, y) = ((i / 4 % w) as i32, (i / 4 / w) as i32);
            let gx = 0.5 * (luma(blurred, x + 1, y) - luma(blurred, x - 1, y));
            let gy = 0.5 * (luma(blurred, x, y + 1) - luma(blurred, x, y - 1));
            let mag = (gx * gx + gy * gy).sqrt();
            let mask = detail::edge_mask(s.edges, mag);
            let moved = (detail::edge_mask(s.edges, mag + 7e-4) - mask)
                .abs()
                .max((detail::edge_mask(s.edges, (mag - 7e-4).max(0.0)) - mask).abs());
            s.amount / 100.0 * moved * (luma(&run.input, x, y) - luma(blurred, x, y)).abs() * 65535.0
        };
        assert_matches_reference(name, &run, &reference, 80.0, &allowance);
    }
}

#[test]
fn the_built_in_area_adjustments_match_their_cpu_reference() {
    let (w, h) = (STAGE_W as usize, STAGE_H as usize);
    // A linear area with every adjustment raised, and an inverted, rotated
    // radial one with every adjustment lowered, over the first.
    // A third, at the sliders' new ends, which this pass holds to ±100.
    let mut values = [0.0f32; 48];
    values[..16].copy_from_slice(&[0.0, 0.0, 0.9, 10.0, 5.0, 80.0, 50.0, 0.0, 0.0, 1.2, 40.0, 50.0, 40.0, 60.0, -30.0, 50.0]);
    values[16..32].copy_from_slice(&[1.0, 1.0, 0.8, 50.0, 30.0, 30.0, 18.0, 0.6, 0.5, -0.8, -50.0, -60.0, -40.0, -50.0, 40.0, -70.0]);
    values[32..].copy_from_slice(&[0.0, 0.0, 0.5, 60.0, 0.0, 20.0, 40.0, 0.0, 0.0, 0.3, -150.0, 150.0, -150.0, 150.0, -150.0, 150.0]);
    let Some(run) = run_stage(&|e| commands::develop::set_image_areas(e, &values).expect("areas")) else { return };
    let (areas, _) = lopsy_core::areas::parse_areas(&values).expect("parse");
    let reference = |_| lopsy_core::areas::areas_reference(&run.input, w, h, &areas);
    // No blur: an ulp of the output for a value that straddles a boundary,
    // which the GPU's `pow` and `exp2` can push it across.
    assert_matches_reference("areas", &run, &reference, 40.0, NO_ALLOWANCE);
}

#[test]
fn finish_matches_its_cpu_reference() {
    use lopsy_core::finish::{self, FinishSettings};
    let (w, h) = (STAGE_W as usize, STAGE_H as usize);
    for (name, values) in [
        // A darkening, rounded vignette and coarse grain, as in an export.
        ("finish, full size", [-60.0, 40.0, 50.0, 60.0, 50.0, 60.0, 40.0, 7.0, 1.0]),
        // A lightening, rectangular vignette and the working image's grain.
        ("finish, working size", [50.0, 20.0, -70.0, 30.0, 80.0, 20.0, 70.0, 11.0, 0.4]),
        // Grain's amount and size at their new top.
        ("finish, grain at its top", [-100.0, 0.0, 100.0, 100.0, 150.0, 150.0, 100.0, 3.0, 1.0]),
        // A photo larger than the frame grain is sized on: larger cells.
        ("finish, a larger frame", [0.0, 50.0, 0.0, 50.0, 70.0, 25.0, 50.0, 5.0, 1.3]),
    ] {
        let Some(run) = run_stage(&|e| commands::develop::set_image_finish(e, &values).expect("finish")) else { return };
        let s = FinishSettings::from_values(&values).unwrap();
        let reference = |_| finish::finish_reference(&run.input, w, h, &s);
        // No blur, and the grain's hash is exact integer arithmetic on
        // both sides: an ulp of the output for a value that straddles a
        // boundary, which the vignette's `pow` can push it across.
        assert_matches_reference(name, &run, &reference, 40.0, NO_ALLOWANCE);
    }
}

/// Makes the stage document the rectangle at (40, 24) of a 300×200
/// picture, its layer moved there so the composite is as before.
fn in_a_region(engine: &mut EngineInner) {
    commands::develop::set_document_region(engine, 40, 24, 300, 200).expect("region");
    commands::layer::update_layer(engine, &layer_json("art", 40, 24, STAGE_W, STAGE_H, 1.0)).expect("layer");
}

#[test]
fn finish_and_areas_on_a_region_match_their_cpu_reference() {
    use lopsy_core::{areas, finish};
    let (w, h) = (STAGE_W as usize, STAGE_H as usize);
    // The whole picture's vignette and grain, at each pixel's place in it.
    let values = [-60.0, 40.0, 50.0, 60.0, 50.0, 60.0, 40.0, 7.0, 1.0];
    let Some(run) = run_stage(&|e| {
        in_a_region(e);
        commands::develop::set_image_finish(e, &values).expect("finish")
    }) else {
        return;
    };
    let s = finish::FinishSettings::from_values(&values).unwrap();
    let region = lopsy_core::tile::Region::new(40, 24, 300, 200, STAGE_W, STAGE_H).ok();
    let reference = |_| finish::finish_reference_at(&run.input, w, h, &s, region);
    // As `finish_matches_its_cpu_reference`.
    assert_matches_reference("finish on a region", &run, &reference, 40.0, NO_ALLOWANCE);

    // A linear and an inverted, rotated radial area across the region's
    // edge, in the whole picture's pixels.
    let mut values = [0.0f32; 32];
    values[..16].copy_from_slice(&[0.0, 0.0, 0.9, 30.0, 10.0, 130.0, 90.0, 0.0, 0.0, 1.2, 40.0, 50.0, 40.0, 60.0, -30.0, 50.0]);
    values[16..].copy_from_slice(&[1.0, 1.0, 0.8, 90.0, 60.0, 40.0, 25.0, 0.6, 0.5, -0.8, -50.0, -60.0, -40.0, -50.0, 40.0, -70.0]);
    let Some(run) = run_stage(&|e| {
        in_a_region(e);
        commands::develop::set_image_areas(e, &values).expect("areas")
    }) else {
        return;
    };
    let (parsed, _) = areas::parse_areas(&values).expect("parse");
    let reference = |_| areas::areas_reference_at(&run.input, w, h, &parsed, region);
    // As `the_built_in_area_adjustments_match_their_cpu_reference`.
    assert_matches_reference("areas on a region", &run, &reference, 40.0, NO_ALLOWANCE);
}

#[test]
fn undo_snapshots_of_a_large_layer_restore_bit_for_bit() {
    // Big enough that an interpolated UV strays off the texel centre: a
    // filtered copy then mixed in a sliver of the neighbour, and antialiased
    // edges came back a step off (#1741).
    let (width, height) = (1500u32, 2100u32);
    let Some(mut engine) = engine(width, height) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, width, height, 1.0)).expect("layer");
    let pixels: Vec<u8> = (0..height)
        .flat_map(|y| (0..width).map(move |x| (x, y)))
        .flat_map(|(x, y)| [(x % 251) as u8, (y % 241) as u8, ((x * 7 + y * 3) % 256) as u8, ((x ^ y) % 256) as u8])
        .collect();
    commands::layer::upload_layer_pixels(&mut engine, "art", &pixels, width, height, 0, 0).expect("pixels");
    let read = |engine: &EngineInner| now(lopsy_engine::document::layer_manager::read_pixels_u16(engine, "art"));
    let original = read(&engine);

    let mut current = commands::layer::snapshot_layer_gpu(&mut engine, "art");
    for trip in 0..4 {
        commands::layer::restore_from_gpu_snapshot(&mut engine, "art", current).expect("restore");
        let next = commands::layer::snapshot_layer_gpu(&mut engine, "art");
        commands::layer::release_gpu_snapshot(&mut engine, current);
        current = next;
        let restored = read(&engine);
        assert_eq!(restored.len(), original.len());
        let differing = original.iter().zip(&restored).filter(|(a, b)| a != b).count();
        assert_eq!(differing, 0, "trip {trip}: {differing} half-float values changed");
    }
    assert_no_gpu_errors();
}

// ---------------------------------------------------------------------------
// The working space: its conversions, the tone and output steps, and what
// the chain does with them on
// ---------------------------------------------------------------------------
//
// Each step is drawn from one float texture into another and read back as
// 32-bit floats, so nothing is clamped on the way: the comparison sees the
// step's own output. Both textures are half float, so the reference is fed
// the input as the texture holds it and allowed a few units in the last
// place of the result.

use lopsy_core::output::{OutputSettings, OutputTarget};
use lopsy_core::working_space::{Gamut, SourceEncoding};

/// `rgba` (straight RGBA f32, `width` wide) as a float texture.
fn float_texture(engine: &mut EngineInner, width: u32, rgba: &[f32]) -> TextureHandle {
    let height = (rgba.len() / 4) as u32 / width;
    let handle = engine.texture_pool.acquire(width, height).expect("texture");
    engine.texture_pool.upload_rgba_f32(handle, 0, 0, width, height, rgba).expect("upload");
    handle
}

/// The whole of a texture as f32 RGBA.
fn floats(engine: &EngineInner, handle: TextureHandle) -> Vec<f32> {
    let (w, h) = engine.texture_pool.get_size(handle).expect("size");
    now(engine.gpu().read_rgba_f32(handle, 0, 0, w, h))
}

/// Values as a half-float texture holds them.
fn as_halves(values: &[f32]) -> Vec<f32> {
    let mut v = values.to_vec();
    HalfRounding::Nearest.store(&mut v);
    v
}

/// Every value of `gpu` within `ulps` half-float units in the last place of
/// `expected` (relative, with a floor for values near 0), or the message
/// names the first that is not.
fn assert_within_halves(what: &str, gpu: &[f32], expected: &[f32], ulps: f32) {
    assert_eq!(gpu.len(), expected.len(), "{what}");
    let mut worst = 0.0f32;
    for (i, (&g, &e)) in gpu.iter().zip(expected).enumerate() {
        let ulp = e.abs().max(1.0 / 64.0) / 1024.0;
        let off = (g - e).abs() / ulp;
        worst = worst.max(off);
        assert!(off <= ulps, "{what}: value {i} (pixel {}, channel {}) is {g}, the reference {e}: {off:.1} ulps", i / 4, i % 4);
    }
    eprintln!("{what}: worst {worst:.2} half-float ulps");
}

/// Scene or rendered values that test every branch: a grey ramp past white,
/// saturated colours inside and far outside sRGB, negatives, and alpha.
fn working_space_picture() -> Vec<f32> {
    let mut px = Vec::new();
    for i in 0..32 {
        let v = i as f32 / 31.0 * 4.0;
        px.extend_from_slice(&[v, v, v, 1.0]);
    }
    let colours: [[f32; 3]; 16] = [
        [0.4, 0.3, 0.25], [0.8, 0.1, 0.05], [0.05, 0.6, 0.1], [0.1, 0.15, 0.9],
        [0.0, 0.5, 0.0], [0.6, 0.0, 0.6], [1.6, 0.9, 0.2], [3.0, 2.5, 0.1],
        [0.02, 0.01, 0.4], [-0.05, 0.3, 0.2], [0.9, -0.1, -0.02], [0.18, 0.18, 0.18],
        [0.0, 0.0, 0.0], [5.0, 0.2, 0.2], [0.001, 0.002, 0.0005], [0.7, 0.7, 1.4],
    ];
    for (k, c) in colours.iter().enumerate() {
        px.extend_from_slice(&[c[0], c[1], c[2], if k % 3 == 0 { 0.5 } else { 1.0 }]);
    }
    px
}

#[test]
fn the_working_space_conversions_match_their_cpu_reference() {
    use lopsy_engine::develop::working_space::{self as ws, Conversion};
    use lopsy_core::working_space as cpu;
    let Some(mut engine) = engine(4, 4) else { return };
    let encoded: Vec<f32> = (0..48).flat_map(|i| {
        let t = i as f32 / 47.0;
        [t, (1.0 - t) * 0.8, (t * 7.0).fract(), if i % 5 == 0 { 0.25 } else { 1.0 }]
    }).collect();
    let rendered = working_space_picture();
    let program = engine.shaders.working_space().expect("compiles");
    let cases: [(&str, Conversion, &[f32], Vec<f32>); 4] = [
        ("input step, sRGB", Conversion::Input(SourceEncoding::Srgb), &encoded, cpu::input_reference(&as_halves(&encoded), SourceEncoding::Srgb)),
        ("input step, Display P3", Conversion::Input(SourceEncoding::DisplayP3), &encoded, cpu::input_reference(&as_halves(&encoded), SourceEncoding::DisplayP3)),
        ("to the display encoding", Conversion::ToDisplay, &rendered, cpu::to_display_reference(&as_halves(&rendered))),
        ("from the display encoding", Conversion::FromDisplay, &encoded, cpu::from_display_reference(&as_halves(&encoded))),
    ];
    for (what, conversion, input, expected) in cases {
        let src = float_texture(&mut engine, 16, input);
        let dst = engine.texture_pool.acquire(16, (input.len() / 64) as u32).expect("texture");
        assert!(ws::pass(&engine, &program, src, conversion).draw(Target::Texture(dst)));
        assert_within_halves(what, &floats(&engine, dst), &as_halves(&expected), 3.0);
    }
    assert_no_gpu_errors();
}

#[test]
fn the_tone_step_matches_its_cpu_reference() {
    let Some(mut engine) = engine(4, 4) else { return };
    let program = engine.shaders.tone().expect("compiles");
    // A curve and every control on, then no curve: luminance unclamped.
    // Then each film look, and one without its curve.
    let mut settings = vec![
        develop_settings(),
        lopsy_core::raw::settings::RawDevelopSettings { base_curve: None, saturation: 0.7, highlight_desaturation: false, ..develop_settings() },
    ];
    settings.extend(look_settings().into_iter().map(|(_, s)| s));
    settings.push(lopsy_core::raw::settings::RawDevelopSettings { base_curve: None, ..look_settings()[2].1.clone() });
    for (n, s) in settings.iter().enumerate() {
        commands::develop::set_raw_develop_json_whole(&mut engine, &serde_json::to_string(s).unwrap()).expect("develop");
        let scene = working_space_picture();
        let src = float_texture(&mut engine, 16, &scene);
        let dst = engine.texture_pool.acquire(16, 3).expect("texture");
        let state = engine.develop.raw.as_ref().expect("state");
        let pass = lopsy_engine::develop::tone::pass(&engine, &program, src, state);
        assert!(pass.draw(Target::Texture(dst)));
        let expected = lopsy_core::tone::tone_reference(&as_halves(&scene), &lopsy_core::raw::stage::tone_settings(s));
        assert_within_halves(&format!("tone, settings {n}"), &floats(&engine, dst), &as_halves(&expected), 4.0);
    }
    assert_no_gpu_errors();
}

#[test]
fn the_profile_amount_in_the_tone_step_matches_its_cpu_reference() {
    let Some(mut engine) = engine(4, 4) else { return };
    let program = engine.shaders.tone().expect("compiles");
    // A curve alone, then a film look with its curve.
    for (s, amount) in [develop_settings(), look_settings()[0].1.clone()].into_iter().flat_map(|s| [0.0f32, 0.5, 1.5, 2.0].map(|a| (s.clone(), a))) {
        let mut json: serde_json::Value = serde_json::to_value(&s).unwrap();
        json["profileAmount"] = serde_json::json!(amount);
        commands::develop::set_raw_develop_json_whole(&mut engine, &json.to_string()).expect("develop");
        let scene = working_space_picture();
        let src = float_texture(&mut engine, 16, &scene);
        let dst = engine.texture_pool.acquire(16, 3).expect("texture");
        let state = engine.develop.raw.as_ref().expect("state");
        let pass = lopsy_engine::develop::tone::pass(&engine, &program, src, state);
        assert!(pass.draw(Target::Texture(dst)));
        let tone = lopsy_core::tone::ToneSettings { amount, ..lopsy_core::raw::stage::tone_settings(&s) };
        let expected = lopsy_core::tone::tone_reference(&as_halves(&scene), &tone);
        let what = format!("tone at amount {amount}, film look {}", s.look.is_some());
        assert_within_halves(&what, &floats(&engine, dst), &as_halves(&expected), 4.0);
    }
    assert_no_gpu_errors();
}

#[test]
fn a_camera_profiles_tables_in_the_tone_pass_match_their_cpu_reference() {
    use lopsy_core::dcp::test_writer::{Value, Writer};
    let Some(mut engine) = engine(16, 3) else { return };
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    let s = develop_settings();
    commands::develop::set_raw_develop_json_whole(&mut engine, &serde_json::to_string(&s).unwrap()).expect("develop");
    // A map that halves saturation by hue and a look table that turns hue by value.
    let map: Vec<f32> = (0..12 * 3).flat_map(|i| [0.0, if i % 12 < 6 { 0.5 } else { 1.2 }, 1.0]).collect();
    let look: Vec<f32> = (0..6 * 2 * 4).flat_map(|i| [(i / 12) as f32 * 10.0, 1.0, 0.9]).collect();
    let bytes = Writer::new()
        .tag(50708, Value::Ascii("Test Camera".into()))
        .tag(50721, Value::SRational(vec![0.8, -0.2, -0.05, -0.4, 1.2, 0.15, -0.05, 0.15, 0.6]))
        .tag(50778, Value::Short(21))
        .tag(50937, Value::Long(vec![12, 3, 1]))
        .tag(50938, Value::Float(map))
        .tag(50981, Value::Long(vec![6, 2, 4]))
        .tag(50982, Value::Float(look))
        .tag(51108, Value::Long(vec![1]))
        .bytes();
    commands::develop::set_develop_camera_profile(&mut engine, &bytes).expect("profile");
    let scene = working_space_picture();
    let got = gpu_tone(&mut engine, &scene, true);
    let tables = engine.develop.camera_profile.as_ref().expect("profile").tables.clone();
    let mapped = lopsy_core::dcp::table_reference(&as_halves(&scene), tables.hue_sat.as_ref().unwrap());
    let tone = lopsy_core::tone::ToneSettings { look_table: tables.look.as_ref(), ..lopsy_core::raw::stage::tone_settings(&s) };
    let expected = lopsy_core::tone::tone_reference(&mapped, &tone);
    let plain = cpu_tone(&engine, &scene, Some(&s));
    assert!(expected.iter().zip(&plain).any(|(a, b)| (a - b).abs() > 0.01), "the tables change the picture");
    assert_within_halves("tone pass with a camera profile's tables", &got, &as_halves(&expected), 6.0);
    // Cleared, the pass is as it was.
    commands::develop::clear_develop_camera_profile(&mut engine);
    assert_within_halves("tone pass without the tables", &gpu_tone(&mut engine, &scene, true), &as_halves(&plain), 4.0);
    assert_no_gpu_errors();
}

#[test]
fn a_hue_saturation_map_with_value_divisions_is_read_before_the_exposure() {
    use lopsy_core::dcp::test_writer::{Value, Writer};
    let Some(mut engine) = engine(16, 3) else { return };
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    commands::develop::set_raw_develop_json_whole(&mut engine, &serde_json::to_string(&develop_settings()).unwrap()).expect("develop");
    // Saturation halved in the darker value division, raised in the
    // brighter (scales a half float holds exactly).
    let map: Vec<f32> = (0..6 * 2 * 2).flat_map(|i| [0.0, if i < 12 { 0.5 } else { 1.25 }, 1.0]).collect();
    let bytes = Writer::new()
        .tag(50708, Value::Ascii("Test Camera".into()))
        .tag(50721, Value::SRational(vec![0.8, -0.2, -0.05, -0.4, 1.2, 0.15, -0.05, 0.15, 0.6]))
        .tag(50778, Value::Short(21))
        .tag(50937, Value::Long(vec![6, 2, 2]))
        .tag(50938, Value::Float(map))
        .bytes();
    commands::develop::set_develop_camera_profile(&mut engine, &bytes).expect("profile");
    let scene = working_space_picture();
    for ev in [0.0f32, 1.5] {
        let s = lopsy_core::raw::settings::RawDevelopSettings { exposure_ev: ev, ..develop_settings() };
        commands::develop::set_raw_develop_json_whole(&mut engine, &serde_json::to_string(&s).unwrap()).expect("develop");
        let got = gpu_tone(&mut engine, &scene, true);
        let map = engine.develop.camera_profile.as_ref().expect("profile").tables.hue_sat.clone().expect("map");
        let tone = lopsy_core::raw::stage::tone_settings(&s);
        let expected = lopsy_core::tone::tone_reference(&lopsy_core::dcp::table_reference_at(&as_halves(&scene), &map, (-ev).exp2()), &tone);
        assert_within_halves(&format!("map at {ev} EV"), &got, &as_halves(&expected), 6.0);
        if ev != 0.0 {
            let after = lopsy_core::tone::tone_reference(&lopsy_core::dcp::table_reference(&as_halves(&scene), &map), &tone);
            assert!(expected.iter().zip(&after).any(|(a, b)| (a - b).abs() > 0.01), "reading after the exposure would differ");
        }
    }
    assert_no_gpu_errors();
}

/// The output step drawn on the GPU over `rendered` (16 wide).
fn gpu_output(engine: &mut EngineInner, rendered: &[f32], settings: &OutputSettings) -> Vec<f32> {
    let program = engine.shaders.output().expect("compiles");
    let src = float_texture(engine, 16, rendered);
    let dst = engine.texture_pool.acquire(16, (rendered.len() / 64) as u32).expect("texture");
    assert!(lopsy_engine::develop::output::pass(engine, &program, src, settings).draw(Target::Texture(dst)));
    floats(engine, dst)
}

#[test]
fn the_output_step_matches_its_cpu_reference_for_every_target() {
    let Some(mut engine) = engine(4, 4) else { return };
    let rendered = working_space_picture();
    for target in [OutputTarget::Srgb, OutputTarget::DisplayP3, OutputTarget::Rec2020, OutputTarget::AdobeRgb, OutputTarget::Romm] {
        for (source, dither) in [(Gamut::Rec2020, false), (Gamut::Srgb, false), (Gamut::Rec2020, true)] {
            let s = OutputSettings::sdr(target, source, dither);
            let got = gpu_output(&mut engine, &rendered, &s);
            let expected = lopsy_core::output::output_reference(&as_halves(&rendered), 16, &s);
            assert_within_halves(&format!("output to {target:?} from {source:?}, dither {dither}"), &got, &as_halves(&expected), 4.0);
        }
    }
    assert_no_gpu_errors();
}

#[test]
fn a_wide_gamut_colour_keeps_more_saturation_in_p3_than_in_srgb_and_never_clips_hard() {
    use lopsy_core::working_space::{apply, conversion, srgb_decode};
    let Some(mut engine) = engine(4, 4) else { return };
    // From grey to Rec. 2020's green primary at the same luminance (0.25).
    let w = lopsy_core::working_space::luma(Gamut::Rec2020);
    let green = [0.0, 0.25 / w[1], 0.0];
    let steps = 64;
    let ramp: Vec<f32> = (0..steps)
        .flat_map(|i| {
            let t = i as f32 / (steps - 1) as f32;
            [0.25 + t * (green[0] - 0.25), 0.25 + t * (green[1] - 0.25), 0.25 + t * (green[2] - 0.25), 1.0]
        })
        .collect();
    let mut saturation = Vec::new();
    for target in [OutputTarget::Srgb, OutputTarget::DisplayP3] {
        let got = gpu_output(&mut engine, &ramp, &OutputSettings::sdr(target, Gamut::Rec2020, false));
        let linear: Vec<[f32; 3]> = got.chunks(4).map(|p| [srgb_decode(p[0]), srgb_decode(p[1]), srgb_decode(p[2])]).collect();
        // No channel is pinned at an end, and each moves one way along the
        // ramp: red and blue down, green up.
        for (i, pair) in linear.windows(2).enumerate() {
            let (a, b) = (pair[0], pair[1]);
            assert!(b[0] <= a[0] + 1e-4 && b[2] <= a[2] + 1e-4 && b[1] >= a[1] - 1e-4, "{target:?}: step {i} turns back: {a:?} -> {b:?}");
            assert!(b.iter().all(|&v| v > 0.0 && v < 1.0), "{target:?}: step {i} reaches an end: {b:?}");
        }
        // Its slope never collapses from one step to the next, as it does
        // where a channel is clipped.
        let chroma: Vec<f32> = linear.iter().map(|c| c[1] - c[0].min(c[2])).collect();
        let slopes: Vec<f32> = chroma.windows(2).map(|p| p[1] - p[0]).collect();
        for (i, s) in slopes.windows(2).enumerate() {
            assert!(s[1] > 0.0 && s[1] > 0.5 * s[0], "{target:?}: chroma slope drops from {} to {} at step {i}", s[0], s[1]);
        }
        // The most saturated end, in Rec. 2020: how far from its grey.
        let last = apply(&conversion(target.gamut(), Gamut::Rec2020), linear[steps - 1]);
        let y = w[0] * last[0] + w[1] * last[1] + w[2] * last[2];
        saturation.push((last[1] - y) / y);
    }
    eprintln!("Rec. 2020 green: saturation {:.3} in sRGB, {:.3} in Display P3", saturation[0], saturation[1]);
    assert!(saturation[1] > saturation[0] * 1.2, "{saturation:?}");
    assert_no_gpu_errors();
}

#[test]
fn a_grey_ramp_comes_out_grey_through_every_target() {
    let Some(mut engine) = engine(32, 4) else { return };
    let ramp: Vec<f32> = (0..64).flat_map(|i| { let v = i as f32 / 63.0 * 2.0; [v, v, v, 1.0] }).collect();
    for target in [OutputTarget::Srgb, OutputTarget::DisplayP3, OutputTarget::Rec2020, OutputTarget::AdobeRgb, OutputTarget::Romm] {
        let got = gpu_output(&mut engine, &ramp, &OutputSettings::sdr(target, Gamut::Rec2020, false));
        for (i, p) in got.chunks(4).enumerate() {
            let steps = [p[0], p[1], p[2]].map(|v| (v * 65535.0).round() as i32);
            assert!(steps.iter().max().unwrap() - steps.iter().min().unwrap() <= 1, "{target:?}: grey {i} came out {steps:?}");
        }
    }
    // And through the whole chain into each 16-bit export.
    commands::layer::add_layer(&mut engine, &layer_json("grey", 0, 0, 32, 4, 1.0)).expect("layer");
    let pixels: Vec<u8> = (0..128).flat_map(|i| { let v = (i % 32 * 8) as u8; [v, v, v, 255] }).collect();
    commands::layer::upload_layer_pixels(&mut engine, "grey", &pixels, 32, 4, 0, 0).expect("pixels");
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    for target in [OutputTarget::Srgb, OutputTarget::DisplayP3, OutputTarget::Rec2020, OutputTarget::AdobeRgb, OutputTarget::Romm] {
        let out = now(compositor::composite_for_export_u16_to(&mut engine, target));
        for p in out.chunks(4) {
            let (lo, hi) = (p[0].min(p[1]).min(p[2]), p[0].max(p[1]).max(p[2]));
            assert!(hi - lo <= 1, "{target:?}: {p:?}");
        }
    }
    assert_no_gpu_errors();
}

/// How far rendered `c` is past the gamut warning's limits for `proof`
/// (positive: marked), and how far its largest channel is above the floor:
/// a pixel within rounding of either edge may fall either way on the GPU.
fn gamut_warning_edges(c: [f32; 3], proof: Gamut) -> (f32, f32) {
    use lopsy_core::output::{GAMUT_WARNING_FLOOR, GAMUT_WARNING_MARGIN};
    use lopsy_core::working_space::{apply, conversion, luma};
    let w = luma(Gamut::Rec2020);
    let y = w[0] * c[0] + w[1] * c[1] + w[2] * c[2];
    let c = if y > 1.0 { c.map(|v| v / y) } else { c };
    let t = apply(&conversion(Gamut::Rec2020, proof), c);
    let top = t[0].max(t[1]).max(t[2]);
    let limit = 1.0 + GAMUT_WARNING_MARGIN;
    let d = t.iter().map(|&v| (top - v) / top).fold(f32::MIN, f32::max);
    ((top - limit).max(d - limit), top - GAMUT_WARNING_FLOOR)
}

#[test]
fn the_gamut_warning_matches_its_cpu_reference() {
    use lopsy_core::output::{gamut_warning_reference, GAMUT_WARNING_GREY};
    use lopsy_core::working_space::{apply, conversion};
    let Some(mut engine) = engine(4, 4) else { return };
    let program = engine.shaders.gamut_warning().expect("compiles");
    // Ramps from a grey across each proof's boundary and past it: Rec.
    // 2020's green and blue, Display P3's green and red, an orange whose
    // largest channel goes over white, a warm highlight above white; then
    // the same green ramp near black, and every branch of the output tests.
    let from = |g: Gamut, c: [f32; 3]| apply(&conversion(g, Gamut::Rec2020), c);
    let ends = [
        [0.0, 0.37, 0.0],
        [0.0, 0.0, 1.2],
        from(Gamut::DisplayP3, [0.0, 0.6, 0.0]),
        from(Gamut::DisplayP3, [0.9, 0.0, 0.0]),
        from(Gamut::Srgb, [1.4, 0.5, 0.1]),
        [3.2, 2.9, 2.6],
        [0.0, 2e-4, 0.0],
    ];
    let mut rendered = Vec::new();
    for (k, end) in ends.iter().enumerate() {
        let base = if k == 6 { 1e-4 } else { 0.25 };
        for i in 0..32 {
            let t = i as f32 / 31.0 * 1.25;
            let c = end.map(|e| base + t * (e - base));
            rendered.extend_from_slice(&[c[0], c[1], c[2], if i % 5 == 0 { 0.5 } else { 1.0 }]);
        }
    }
    rendered.extend(working_space_picture());
    let rows = (rendered.len() / 64) as u32;
    let input = as_halves(&rendered);
    let src = float_texture(&mut engine, 16, &rendered);
    for proof in [Gamut::Srgb, Gamut::DisplayP3] {
        let dst = engine.texture_pool.acquire(16, rows).expect("texture");
        let params = lopsy_engine::develop::output::gamut_warning_params(proof);
        assert!(engine.pass(&program, params).texture("u_tex", src).draw(Target::Texture(dst)));
        let got = floats(&engine, dst);
        engine.texture_pool.release(dst);
        let expected = gamut_warning_reference(&input, proof);
        let (mut marked, mut edges) = (0, 0);
        for (i, (g, (e, px))) in got.chunks(4).zip(expected.chunks(4).zip(input.chunks(4))).enumerate() {
            assert_eq!(g[3], px[3], "{proof:?}: pixel {i} keeps its alpha");
            // The GPU either passed the pixel through as read or wrote the
            // grey, stored to within a half-float ulp.
            let gpu_marks = g != px;
            if gpu_marks {
                assert!(g[..3].iter().all(|&v| (v - GAMUT_WARNING_GREY).abs() <= GAMUT_WARNING_GREY / 1024.0), "{proof:?}: pixel {i} is {g:?}");
            }
            let cpu_marks = e != px;
            let (past, above_floor) = gamut_warning_edges([px[0], px[1], px[2]], proof);
            if past.abs() < 1e-5 || above_floor.abs() < 1e-9 {
                edges += 1;
                continue;
            }
            assert_eq!(gpu_marks, cpu_marks, "{proof:?}: pixel {i} {px:?} ({past} past the limit)");
            marked += usize::from(cpu_marks);
        }
        let n = got.len() / 4;
        eprintln!("gamut warning for {proof:?}: {marked} of {n} marked, {edges} on an edge");
        assert!(marked > 20 && marked < n - 20, "{proof:?}: the picture crosses the boundary ({marked} of {n})");
    }
    assert_no_gpu_errors();
}

#[test]
fn the_gamut_warning_marks_the_live_frame_for_its_proof_and_never_an_export() {
    let Some(mut engine) = engine(8, 4) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, 8, 4, 1.0)).expect("layer");
    // A Display P3 photo: its green primary on the left, a muted colour
    // inside sRGB on the right.
    let muted = [200u8, 120, 80, 255];
    let texels: Vec<[u8; 4]> = (0..32).map(|i| if i % 8 < 4 { [0, 255, 0, 255] } else { muted }).collect();
    let linear = lopsy_core::working_space::input_reference(&muted.map(|v| f32::from(v) / 255.0), SourceEncoding::DisplayP3);
    assert!(!lopsy_core::output::out_of_gamut([linear[0], linear[1], linear[2]], Gamut::Srgb), "the muted colour is inside sRGB");
    commands::layer::upload_layer_pixels(&mut engine, "art", texels.as_flattened(), 8, 4, 0, 0).expect("pixels");
    commands::develop::set_develop_working_space(&mut engine, true, 1).expect("working space");
    let exports = |engine: &mut EngineInner| {
        (
            now(compositor::composite_for_export(engine)),
            now(compositor::composite_for_export_u16_to(engine, OutputTarget::Srgb)),
            now(compositor::export_png_16(engine, 0)),
        )
    };
    let frame = |engine: &mut EngineInner| {
        engine.needs_recomposite = true;
        compositor::render(engine);
        now(engine.gpu().read_rgba(engine.composite_texture, 0, 0, 8, 4))
    };
    let before = exports(&mut engine);
    let histogram = now(commands::develop::read_develop_histogram(&mut engine));
    for p3_screen in [false, true] {
        engine.set_screen_output(p3_screen, false);
        commands::develop::set_gamut_warning(&mut engine, None);
        let shown = frame(&mut engine);
        commands::develop::set_gamut_warning(&mut engine, Some(OutputTarget::Srgb));
        let warned = frame(&mut engine);
        for (i, (w, s)) in warned.chunks(4).zip(shown.chunks(4)).enumerate() {
            if i % 8 < 4 {
                // Middle grey, encoded 0.5, on either screen.
                assert!(w[0] == w[1] && w[1] == w[2] && (127..=128).contains(&w[0]) && w[3] == 255, "P3 screen {p3_screen}: pixel {i} is {w:?}");
            } else {
                assert_eq!(w, s, "P3 screen {p3_screen}: pixel {i} is inside sRGB and untouched");
            }
        }
        // Display P3 holds the whole photo; Rec. 2020 is the working space.
        commands::develop::set_gamut_warning(&mut engine, Some(OutputTarget::DisplayP3));
        assert_eq!(frame(&mut engine), shown, "P3 screen {p3_screen}: nothing outside Display P3");
        commands::develop::set_gamut_warning(&mut engine, commands::develop::gamut_warning_proof(2));
        assert_eq!(engine.develop.gamut_warning, None, "Rec. 2020 is off");
        commands::develop::set_gamut_warning(&mut engine, commands::develop::gamut_warning_proof(4));
        assert_eq!(engine.develop.gamut_warning, None, "ROMM RGB holds Rec. 2020: off");
        commands::develop::set_gamut_warning(&mut engine, Some(OutputTarget::Srgb));
        assert_eq!(exports(&mut engine), before, "P3 screen {p3_screen}: exports never show it");
        assert_eq!(now(commands::develop::read_develop_histogram(&mut engine)), histogram, "nor do the statistics");
    }
    for (code, proof) in [(-1, None), (0, Some(OutputTarget::Srgb)), (1, Some(OutputTarget::DisplayP3)), (3, Some(OutputTarget::AdobeRgb)), (4, Some(OutputTarget::Romm)), (5, None), (256, None)] {
        assert_eq!(commands::develop::gamut_warning_proof(code), proof, "code {code}");
    }
    // Without the working space it does nothing.
    commands::develop::set_develop_working_space(&mut engine, false, 0).expect("off");
    let warned = frame(&mut engine);
    commands::develop::set_gamut_warning(&mut engine, None);
    assert_eq!(frame(&mut engine), warned);
    // A new document starts with it off.
    commands::develop::set_gamut_warning(&mut engine, Some(OutputTarget::Srgb));
    engine.clear_all_layers();
    assert_eq!(engine.develop.gamut_warning, None);
    assert_no_gpu_errors();
}

/// SYNTHETIC ICC profiles the tests write themselves (an invented printer
/// of a known gamut): `engine/core/tests/support/synthetic_icc.rs`.
#[path = "../core/tests/support/synthetic_icc.rs"]
mod synthetic_icc;

#[test]
fn the_print_preview_matches_its_cpu_reference() {
    use lopsy_core::icc::{Intent, Profile};
    use lopsy_core::print_preview::{bake, print_preview_reference, PreviewOptions};
    let Some(mut engine) = engine(4, 4) else { return };
    let program = engine.shaders.print_preview().expect("compiles");
    let profile = Profile::parse(&synthetic_icc::lut_profile(synthetic_icc::Tables::V4, synthetic_icc::Device::Rgb, false)).expect("profile");
    let options = PreviewOptions { intent: Intent::Perceptual, paper_white: true, ink_black: true };
    let table = bake(&profile, &options).expect("bakes");
    let texture = lopsy_engine::develop::print_preview::upload(&mut engine, None, &table).expect("uploads");
    // Ramps from grey to saturated colours, above white and below black, and the working-space test picture.
    let mut rendered = Vec::new();
    for end in [[0.9f32, 0.05, 0.02], [0.0, 0.6, 0.1], [0.05, 0.1, 0.9], [3.0, 2.5, 2.0], [-0.05, 0.02, 0.0]] {
        for i in 0..32 {
            let t = i as f32 / 31.0;
            let c = end.map(|e| 0.2 + t * (e - 0.2));
            rendered.extend_from_slice(&[c[0], c[1], c[2], if i % 5 == 0 { 0.5 } else { 1.0 }]);
        }
    }
    rendered.extend(working_space_picture());
    let rows = (rendered.len() / 64) as u32;
    let input = as_halves(&rendered);
    let src = float_texture(&mut engine, 16, &rendered);
    for warn in [false, true] {
        let dst = engine.texture_pool.acquire(16, rows).expect("texture");
        let params = lopsy_engine::develop::print_preview::params(table.size as i32, warn);
        assert!(engine.pass(&program, params).texture("u_tex", src).texture("u_table", texture).draw(Target::Texture(dst)));
        let got = floats(&engine, dst);
        engine.texture_pool.release(dst);
        let expected = print_preview_reference(&input, &table, warn);
        let (mut worst, mut marked, mut edges) = (0f32, 0, 0);
        for (i, (g, (e, px))) in got.chunks(4).zip(expected.chunks(4).zip(input.chunks(4))).enumerate() {
            assert_eq!(g[3], px[3], "pixel {i} keeps its alpha");
            if warn {
                // The measure near the threshold may fall either side by a rounding.
                let grey = lopsy_core::output::GAMUT_WARNING_GREY;
                let cpu_marks = e[..3] == [grey; 3];
                let gpu_marks = g[..3].iter().all(|&v| (v - grey).abs() <= grey / 1024.0);
                if cpu_marks != gpu_marks {
                    edges += 1;
                    continue;
                }
                marked += usize::from(cpu_marks);
            }
            for k in 0..3 {
                worst = worst.max((g[k] - e[k]).abs() / e[k].abs().max(0.05));
            }
        }
        let n = got.len() / 4;
        eprintln!("print preview, warn {warn}: worst relative difference {worst}, {marked} of {n} marked, {edges} on an edge");
        // Half-float texels and output, trilinear weights in f32 on both sides.
        assert!(worst < 4e-3, "warn {warn}: worst {worst}");
        assert!(edges <= 2, "warn {warn}: {edges} pixels disagree on the gamut");
        if warn {
            assert!(marked > 20 && marked < n - 20, "the picture crosses the printer's gamut ({marked} of {n})");
        }
    }
    assert_no_gpu_errors();
}

#[test]
fn the_print_preview_shows_on_the_live_frame_and_never_in_an_export() {
    let Some(mut engine) = engine(8, 4) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, 8, 4, 1.0)).expect("layer");
    // Saturated red on the left, far outside the invented printer's gamut; a grey on the right, inside.
    let texels: Vec<[u8; 4]> = (0..32).map(|i| if i % 8 < 4 { [255, 0, 0, 255] } else { [128, 128, 128, 255] }).collect();
    commands::layer::upload_layer_pixels(&mut engine, "art", texels.as_flattened(), 8, 4, 0, 0).expect("pixels");
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    let exports = |engine: &mut EngineInner| {
        (
            now(compositor::composite_for_export(engine)),
            now(compositor::composite_for_export_u16_to(engine, OutputTarget::Srgb)),
            now(compositor::export_png_16(engine, 0)),
        )
    };
    let frame = |engine: &mut EngineInner| {
        engine.needs_recomposite = true;
        compositor::render(engine);
        now(engine.gpu().read_rgba(engine.composite_texture, 0, 0, 8, 4))
    };
    let before = exports(&mut engine);
    let histogram = now(commands::develop::read_develop_histogram(&mut engine));
    let shown = frame(&mut engine);
    let profile = synthetic_icc::lut_profile(synthetic_icc::Tables::Lut16, synthetic_icc::Device::Rgb, false);
    let summary = commands::develop::set_print_preview(&mut engine, &profile, 1, false, false).expect("profile");
    assert!(summary.contains("Synthetic small-gamut printer"), "{summary}");
    assert_eq!(frame(&mut engine), shown, "set but not shown");
    commands::develop::show_print_preview(&mut engine, true, false);
    let previewed = frame(&mut engine);
    assert_ne!(previewed[..4], shown[..4], "the red is printed duller");
    commands::develop::show_print_preview(&mut engine, true, true);
    let warned = frame(&mut engine);
    for (i, (w, p)) in warned.chunks(4).zip(previewed.chunks(4)).enumerate() {
        if i % 8 < 4 {
            assert!(w[0] == w[1] && w[1] == w[2] && (127..=128).contains(&w[0]), "pixel {i} is {w:?}");
        } else {
            assert_eq!(w, p, "pixel {i} is inside the printer's gamut");
        }
    }
    assert_eq!(exports(&mut engine), before, "exports never show it");
    assert_eq!(now(commands::develop::read_develop_histogram(&mut engine)), histogram, "nor do the statistics");
    // A profile that cannot be read leaves the preview as it was.
    assert!(commands::develop::set_print_preview(&mut engine, &profile[..200], 1, false, false).is_err());
    assert_eq!(frame(&mut engine), warned);
    // The same profile with another switch is baked from the profile already read.
    assert!(engine.print_profile.as_ref().is_some_and(|(bytes, _)| *bytes == profile), "the profile is kept");
    commands::develop::set_print_preview(&mut engine, &profile, 1, false, false).expect("the same profile again");
    assert_eq!(frame(&mut engine), warned, "baked the same from the kept profile");
    commands::develop::clear_print_preview(&mut engine);
    assert!(engine.print_profile.is_none(), "cleared with the preview");
    assert_eq!(frame(&mut engine), shown, "cleared");
    assert_no_gpu_errors();
}

#[test]
fn an_srgb_photo_shows_no_gamut_warning_under_an_srgb_proof() {
    // Every combination of the ends and a few values near them and in the
    // middle: the primaries, white, the darkest colours.
    let levels = [0u8, 1, 2, 5, 64, 128, 254, 255];
    let Some(mut engine) = engine(32, 16) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, 32, 16, 1.0)).expect("layer");
    let texels: Vec<[u8; 4]> = (0..512).map(|i| [levels[i % 8], levels[i / 8 % 8], levels[i / 64], 255]).collect();
    commands::layer::upload_layer_pixels(&mut engine, "art", texels.as_flattened(), 32, 16, 0, 0).expect("pixels");
    for (source, proof) in [(0u8, OutputTarget::Srgb), (0, OutputTarget::DisplayP3), (1, OutputTarget::DisplayP3)] {
        commands::develop::set_develop_working_space(&mut engine, true, source).expect("working space");
        commands::develop::set_gamut_warning(&mut engine, None);
        compositor::render(&mut engine);
        let shown = now(engine.gpu().read_rgba(engine.composite_texture, 0, 0, 32, 16));
        commands::develop::set_gamut_warning(&mut engine, Some(proof));
        compositor::render(&mut engine);
        let warned = now(engine.gpu().read_rgba(engine.composite_texture, 0, 0, 32, 16));
        let marked: Vec<usize> = (0..512).filter(|&i| warned[i * 4..i * 4 + 4] != shown[i * 4..i * 4 + 4]).collect();
        assert!(marked.is_empty(), "source {source}, proof {proof:?}: marked {:?}", marked.iter().map(|&i| texels[i]).collect::<Vec<_>>());
    }
    assert_no_gpu_errors();
}

#[test]
fn scene_luminance_through_tone_and_output_is_monotonic_with_no_step_at_white() {
    let Some(mut engine) = engine(4, 4) else { return };
    commands::develop::set_raw_develop_json_whole(&mut engine, &serde_json::to_string(&develop_settings()).unwrap()).expect("develop");
    // Scene luminance 0..16, densest around the old clamp at 1, in grey and
    // in a warm colour.
    let n = 256;
    let lum: Vec<f32> = (0..n).map(|i| { let t = i as f32 / (n - 1) as f32; 16.0 * t * t * t }).collect();
    let mut scene = Vec::new();
    for &l in &lum {
        scene.extend_from_slice(&[l, l, l, 1.0]);
    }
    for &l in &lum {
        scene.extend_from_slice(&[1.3 * l, 0.9 * l, 0.6 * l, 1.0]);
    }
    let program = engine.shaders.tone().expect("compiles");
    let src = float_texture(&mut engine, 16, &scene);
    let toned = engine.texture_pool.acquire(16, (scene.len() / 64) as u32).expect("texture");
    let state = engine.develop.raw.as_ref().expect("state");
    let pass = lopsy_engine::develop::tone::pass(&engine, &program, src, state);
    assert!(pass.draw(Target::Texture(toned)));
    let rendered = floats(&engine, toned);
    let shown = gpu_output(&mut engine, &rendered, &OutputSettings::sdr(OutputTarget::Srgb, Gamut::Rec2020, false));
    let w = lopsy_core::working_space::luma(Gamut::Rec2020);
    let y = |p: &[f32]| w[0] * p[0] + w[1] * p[1] + w[2] * p[2];
    for (name, start) in [("grey", 0), ("warm", n)] {
        let r: Vec<f32> = (start..start + n).map(|i| y(&rendered[i * 4..i * 4 + 3])).collect();
        // The output's luminance, decoded: a colour's channels may trade
        // places as it reaches white, its brightness may not fall.
        let ws = lopsy_core::working_space::luma(Gamut::Srgb);
        let s: Vec<f32> = (start..start + n)
            .map(|i| (0..3).map(|c| ws[c] * lopsy_core::working_space::srgb_decode(shown[i * 4 + c])).sum())
            .collect();
        for i in 1..n {
            assert!(r[i] >= r[i - 1], "{name}: rendered luminance falls at scene {}", lum[i]);
            assert!(s[i] >= s[i - 1] - 1e-4, "{name}: output falls at scene {}: {} -> {}", lum[i], s[i - 1], s[i]);
        }
        // Rendered values above white exist (HDR headroom), and below the
        // shoulder's ceiling.
        assert!(r[n - 1] > 1.2 && r[n - 1] < 4.0, "{name}: rendered at 16 is {}", r[n - 1]);
        // No step at the old clamp: the largest change between neighbours
        // around scene 1 is no bigger than the steps either side of it.
        let around: Vec<usize> = (1..n).filter(|&i| (0.8..1.25).contains(&lum[i])).collect();
        let jump = around.iter().map(|&i| r[i] - r[i - 1]).fold(0.0f32, f32::max);
        let below = r[around[0] - 1] - r[around[0] - 2];
        assert!(jump <= 2.0 * below.max(1e-4), "{name}: rendered jumps by {jump} at the old clamp (steps below {below})");
    }
    assert_no_gpu_errors();
}

#[test]
fn the_scene_raw_step_matches_its_cpu_reference() {
    let size = 16u32;
    let Some(mut engine) = engine(size, size) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("raw", 0, 0, size, size, 1.0)).expect("layer");
    let linear = linear_camera_rgb(size);
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "raw", size, size, 0, 0, size, size, &linear).expect("pixels");
    // No curve, saturation or desaturation: the tone step passes scene data through.
    let s = lopsy_core::raw::settings::RawDevelopSettings {
        wb_ratio: [1.1, 1.0, 0.9],
        base_curve: None,
        saturation: 1.0,
        highlight_desaturation: false,
        ..develop_settings()
    };
    commands::develop::set_raw_develop_json_whole(&mut engine, &serde_json::to_string(&s).unwrap()).expect("develop");
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    let got = now(commands::develop::read_rendered_f32(&mut engine));
    let expected = lopsy_core::raw::stage::scene_reference(&as_halves(&linear), &s);
    assert!(expected.iter().any(|&v| v < 0.0) && expected.iter().any(|&v| v > 1.0), "the picture leaves 0..1 in Rec. 2020");
    assert_within_halves("scene RAW step", &got, &as_halves(&expected), 4.0);
    assert_no_gpu_errors();
}

#[test]
fn the_scene_raw_step_with_a_calibration_matches_its_cpu_reference() {
    let size = 16u32;
    let Some(mut engine) = engine(size, size) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("raw", 0, 0, size, size, 1.0)).expect("layer");
    let linear = linear_camera_rgb(size);
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "raw", size, size, 0, 0, size, size, &linear).expect("pixels");
    let s = lopsy_core::raw::settings::RawDevelopSettings { base_curve: None, saturation: 1.0, highlight_desaturation: false, ..develop_settings() };
    let controls: lopsy_core::camera_calibration::ProfileControls = serde_json::from_value(serde_json::json!({
        "calibration": { "redHue": 60, "greenSaturation": -40, "blueHue": -80, "shadowTint": 70 }
    }))
    .unwrap();
    let mut json = serde_json::to_value(&s).unwrap();
    json["calibration"] = serde_json::to_value(controls.calibration).unwrap();
    commands::develop::set_raw_develop_json_whole(&mut engine, &json.to_string()).expect("develop");
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    let got = now(commands::develop::read_rendered_f32(&mut engine));
    let expected = lopsy_core::raw::stage::scene_reference_with(&as_halves(&linear), &s, &controls);
    let plain = lopsy_core::raw::stage::scene_reference(&as_halves(&linear), &s);
    assert!(expected.iter().zip(&plain).any(|(a, b)| (a - b).abs() > 0.01), "the calibration changes the picture");
    assert_within_halves("scene RAW step with a calibration", &got, &as_halves(&expected), 4.0);
    assert_no_gpu_errors();
}

#[test]
fn the_tone_pass_with_the_raw_step_folded_in_matches_the_two_passes() {
    let size = 16u32;
    let Some(mut engine) = engine(size, size) else { return };
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    // A curve, saturation and a calibration whose shadows tint is on.
    let mut json = serde_json::to_value(develop_settings()).unwrap();
    json["calibration"] = serde_json::json!({ "redHue": 60, "blueSaturation": 30, "shadowTint": -50 });
    commands::develop::set_raw_develop_json_whole(&mut engine, &json.to_string()).expect("develop");
    let linear = linear_camera_rgb(size);
    let src = float_texture(&mut engine, size, &linear);
    let scene = engine.texture_pool.acquire(size, size).expect("texture");
    let two = engine.texture_pool.acquire(size, size).expect("texture");
    let one = engine.texture_pool.acquire(size, size).expect("texture");
    let raw_program = engine.shaders.raw_develop().expect("compiles");
    let tone_program = engine.shaders.tone().expect("compiles");
    let state = engine.develop.raw.as_ref().expect("state");
    let pass = lopsy_engine::develop::pass(&engine, &raw_program, src, state);
    assert!(pass.draw(Target::Texture(scene)));
    let pass = lopsy_engine::develop::tone::pass(&engine, &tone_program, scene, state);
    assert!(pass.draw(Target::Texture(two)));
    let pass = lopsy_engine::develop::tone::pass_with_raw_step(&engine, &tone_program, src, state);
    assert!(pass.draw(Target::Texture(one)));
    let (folded, apart) = (floats(&engine, one), floats(&engine, two));
    assert!(apart.iter().zip(&linear).any(|(a, b)| (a - b).abs() > 0.05), "the passes change the picture");
    // Apart, the scene image is stored in half floats between the passes.
    assert_within_halves("tone pass with the RAW step folded in", &folded, &apart, 3.0);
    assert_no_gpu_errors();
}

#[test]
fn an_unedited_photo_comes_back_out_as_it_went_in_alpha_included() {
    let (w, h) = (16u32, 8u32);
    let Some(mut engine) = engine(w, h) else { return };
    engine.set_background_color(0.0, 0.0, 0.0, 0.0).expect("background");
    commands::layer::add_layer(&mut engine, &layer_json("photo", 0, 0, w, h, 1.0)).expect("layer");
    let pixels: Vec<u8> = (0..w * h)
        .flat_map(|i| {
            let alpha = [255u8, 255, 128, 37, 1, 255, 200, 0][i as usize % 8];
            [(i * 37 % 256) as u8, (i * 91 % 256) as u8, if i % 5 == 0 { 255 } else { (i * 13 % 256) as u8 }, alpha]
        })
        .collect();
    commands::layer::upload_layer_pixels(&mut engine, "photo", &pixels, w, h, 0, 0).expect("pixels");
    let before8 = now(compositor::composite_for_export(&mut engine));
    let before16 = now(compositor::composite_for_export_u16(&mut engine));
    for (source, target) in [(0u8, OutputTarget::Srgb), (1, OutputTarget::DisplayP3)] {
        commands::develop::set_develop_working_space(&mut engine, true, source).expect("working space");
        let after16 = now(compositor::composite_for_export_u16_to(&mut engine, target));
        let after8 = (source == 0).then(|| now(compositor::composite_for_export(&mut engine)));
        for i in 0..(w * h) as usize {
            let a = before8[i * 4 + 3];
            let channels = if a == 0 { 3..4 } else { 0..4 };
            for c in channels {
                let k = i * 4 + c;
                let d16 = (i32::from(after16[k]) - i32::from(before16[k])).abs();
                assert!(d16 <= 257, "source {source}, pixel {i} channel {c}: 16-bit {} against {}", after16[k], before16[k]);
                if let Some(after8) = &after8 {
                    let d8 = (i32::from(after8[k]) - i32::from(before8[k])).abs();
                    assert!(d8 <= 1, "pixel {i} channel {c}: 8-bit {} against {} (went in as {})", after8[k], before8[k], pixels[k]);
                }
            }
        }
    }
    assert_no_gpu_errors();
}

#[test]
fn statistics_read_the_srgb_output_whatever_the_screen_is() {
    let Some(mut engine) = engine(8, 4) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, 8, 4, 1.0)).expect("layer");
    let pixels: Vec<[u8; 4]> = (0..32).map(|i| if i % 8 < 4 { [230, 40, 30, 255] } else { [90, 160, 220, 255] }).collect();
    commands::layer::upload_layer_pixels(&mut engine, "art", pixels.as_flattened(), 8, 4, 0, 0).expect("pixels");
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    let read = |engine: &mut EngineInner| {
        let histogram = now(commands::develop::read_develop_histogram(engine));
        let sample = now(commands::drawing::sample_color(engine, 1.0, 1.0, 1));
        let screen = now(engine.gpu().read_rgba(engine.composite_texture, 1, 1, 1, 1));
        (histogram, sample, screen)
    };
    engine.set_screen_output(false, false);
    let (h_srgb, s_srgb, screen_srgb) = read(&mut engine);
    engine.set_screen_output(true, false);
    let (h_p3, s_p3, screen_p3) = read(&mut engine);
    assert_ne!(screen_srgb, screen_p3, "the screen is rendered for its own space");
    assert_eq!(h_srgb, h_p3, "the histogram does not depend on the screen");
    assert_eq!(s_srgb, s_p3, "the readout does not depend on the screen");
    for c in 0..3 {
        assert!((i32::from(s_srgb[c]) - i32::from(pixels[9][c])).abs() <= 1, "{s_srgb:?} against {:?}", pixels[9]);
    }
    // The clipping warning, the area overlay and the mask view stay off the statistics.
    commands::develop::set_clipping_warning(&mut engine, true, true);
    assert_eq!(read(&mut engine).0, h_p3);
    assert_no_gpu_errors();
}

#[test]
fn with_the_working_space_screen_only_views_still_never_reach_exports() {
    let Some(mut engine) = engine(8, 4) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, 8, 4, 1.0)).expect("layer");
    let texels: Vec<[u8; 4]> = (0..32).map(|i| if i % 8 < 4 { [0, 0, 0, 255] } else { WHITE }).collect();
    commands::layer::upload_layer_pixels(&mut engine, "art", texels.as_flattened(), 8, 4, 0, 0).expect("pixels");
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    commands::develop::set_image_detail(&mut engine, &[100.0, 1.0, 20.0, 0.0, 0.0, 0.0, 1.0]).expect("detail");
    let before = now(compositor::composite_for_export(&mut engine));
    let before_png = now(compositor::export_png_16(&mut engine, 2));
    compositor::render(&mut engine);
    let shown = now(engine.gpu().read_rgba(engine.composite_texture, 0, 0, 8, 4));
    commands::develop::set_clipping_warning(&mut engine, true, true);
    compositor::render(&mut engine);
    let warned = now(engine.gpu().read_rgba(engine.composite_texture, 0, 0, 8, 4));
    assert_ne!(warned, shown, "the live frame marks black and white as clipped");
    assert_eq!(&warned[..4], &[0, 0, 255, 255], "black is marked in blue");
    commands::develop::set_image_detail_mask_view(&mut engine, true);
    commands::develop::set_gamut_warning(&mut engine, Some(OutputTarget::Srgb));
    assert_eq!(now(compositor::composite_for_export(&mut engine)), before);
    assert_eq!(now(compositor::export_png_16(&mut engine, 2)), before_png);
    commands::develop::set_develop_working_space(&mut engine, false, 0).expect("off");
    assert!(engine.develop.working_space.is_none());
    assert_no_gpu_errors();
}

// ---------------------------------------------------------------------------
// Tone, colour and curves on linear data: the tone pass's scene part and the
// look pass against their references, and what they must do
// ---------------------------------------------------------------------------

/// A radial area at (`cx`, `cy`) with radii (`rx`, `ry`), feather 0.5, and
/// its seven sliders: exposure, contrast, highlights, shadows,
/// temperature, tint, saturation.
fn radial_area(cx: f32, cy: f32, rx: f32, ry: f32, sliders: [f32; 7]) -> Vec<f32> {
    let mut v = vec![1.0, 0.0, 1.0, cx, cy, rx, ry, 0.0, 0.5];
    v.extend_from_slice(&sliders);
    v
}

/// The tone pass drawn over `scene` (16 wide) for the RAW state when `raw`,
/// or with no profile part.
fn gpu_tone(engine: &mut EngineInner, scene: &[f32], raw: bool) -> Vec<f32> {
    let program = engine.shaders.tone().expect("compiles");
    let src = float_texture(engine, 16, scene);
    let dst = engine.texture_pool.acquire(16, (scene.len() / 64) as u32).expect("texture");
    let state = if raw { engine.develop.raw.as_ref() } else { None };
    let pass = lopsy_engine::develop::tone::pass_for(engine, &program, src, state);
    assert!(pass.draw(Target::Texture(dst)));
    floats(engine, dst)
}

/// The CPU reference of the whole tone pass for the engine's settings.
fn cpu_tone(engine: &EngineInner, scene: &[f32], raw: Option<&lopsy_core::raw::settings::RawDevelopSettings>) -> Vec<f32> {
    let areas = engine.develop.areas.clone();
    let area_tone = lopsy_engine::develop::tone::area_tone(engine);
    let sliders = engine.develop.tone().unwrap_or_default();
    let toned = lopsy_core::scene_tone::scene_tone_reference(scene, 16, scene.len() / 64, &sliders, &areas, &area_tone);
    match raw {
        Some(s) => lopsy_core::tone::tone_reference(&toned, &lopsy_core::raw::stage::tone_settings(s)),
        None => toned,
    }
}

#[test]
fn the_tone_pass_on_scene_data_matches_its_cpu_reference() {
    let Some(mut engine) = engine(16, 3) else { return };
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    let s = develop_settings();
    commands::develop::set_raw_develop_json_whole(&mut engine, &serde_json::to_string(&s).unwrap()).expect("develop");
    let mut areas = radial_area(8.0, 1.5, 5.0, 2.0, [0.7, 40.0, -60.0, 30.0, 50.0, -20.0, 0.0]);
    areas.extend(radial_area(3.0, 0.5, 3.0, 3.0, [-0.5, -30.0, 80.0, -40.0, -30.0, 40.0, 0.0]));
    // A mask at the sliders' new ends, which adds ±150 to the photo's ±150.
    areas.extend(radial_area(12.0, 1.0, 6.0, 3.0, [0.3, 150.0, -150.0, 150.0, 150.0, -150.0, 0.0]));
    commands::develop::set_image_areas(&mut engine, &areas).expect("areas");
    let mut layer = [0.0f32; commands::develop::AREA_LOOK_LEN];
    layer[0] = 60.0;
    layer[1] = -45.0;
    commands::develop::set_develop_area_look(&mut engine, 1, &layer).expect("area look");
    layer[0] = 150.0;
    layer[1] = -150.0;
    commands::develop::set_develop_area_look(&mut engine, 2, &layer).expect("area look");
    let scene = working_space_picture();
    // Every slider, both ends and between, RAW and not.
    // The last three are at the new ends, ±150, which the areas add to.
    let cases: [[f32; 8]; 7] = [
        [0.0, 0.0, 0.0, 35.0, -100.0, 60.0, 20.0, -30.0],
        [0.0, 0.0, 0.0, -100.0, 100.0, -100.0, -100.0, 100.0],
        [1.3, 40.0, -25.0, 100.0, -40.0, 100.0, 100.0, -100.0],
        [-0.8, -100.0, 100.0, 0.0, 0.0, 0.0, 0.0, 0.0],
        [0.0, 0.0, 0.0, 150.0, -150.0, 150.0, 150.0, -150.0],
        [0.5, 150.0, -150.0, -150.0, 150.0, -150.0, -150.0, 150.0],
        [0.0, 0.0, 0.0, 150.0, 150.0, 150.0, -150.0, -150.0],
    ];
    for (n, values) in cases.iter().enumerate() {
        commands::develop::set_develop_tone(&mut engine, values).expect("tone");
        let raw = n % 2 == 0;
        let gpu = gpu_tone(&mut engine, &scene, raw);
        let expected = cpu_tone(&engine, &as_halves(&scene), raw.then_some(&s));
        // The GPU's log2 and exp2 are within a few units in the last place
        // of an f32; half-float output hides most of that, so 4 ulps of a
        // half, as for the profile's part alone.
        assert_within_halves(&format!("tone pass, case {n}"), &gpu, &as_halves(&expected), 4.0);
    }
    assert_no_gpu_errors();
}

#[test]
fn zero_on_every_tone_slider_and_an_area_of_zeros_change_nothing() {
    let Some(mut engine) = engine(16, 3) else { return };
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    let s = develop_settings();
    commands::develop::set_raw_develop_json_whole(&mut engine, &serde_json::to_string(&s).unwrap()).expect("develop");
    let scene = working_space_picture();
    let before = gpu_tone(&mut engine, &scene, true);
    commands::develop::set_develop_tone(&mut engine, &[0.0; 8]).expect("tone");
    commands::develop::set_image_areas(&mut engine, &radial_area(8.0, 1.5, 5.0, 2.0, [0.0; 7])).expect("areas");
    assert!(lopsy_engine::develop::tone::scene_is_active(&engine), "the scene part runs, for the area");
    assert_eq!(gpu_tone(&mut engine, &scene, true), before);
    assert_eq!(gpu_tone(&mut engine, &scene, false), as_halves(&scene), "no profile, no sliders: the identity");
    assert_no_gpu_errors();
}

#[test]
fn a_grey_ramp_stays_grey_through_tone_at_any_slider_values() {
    let Some(mut engine) = engine(16, 4) else { return };
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    commands::develop::set_raw_develop_json_whole(&mut engine, &serde_json::to_string(&develop_settings()).unwrap()).expect("develop");
    let ramp: Vec<f32> = (0..64).flat_map(|i| {
        let v = 8.0 * (i as f32 / 63.0).powi(3);
        [v, v, v, 1.0]
    }).collect();
    for values in [[0.0, 0.0, 0.0, 100.0, -100.0, 100.0, -100.0, 100.0], [2.0, 0.0, 0.0, -100.0, 100.0, -100.0, 100.0, -100.0]] {
        commands::develop::set_develop_tone(&mut engine, &values).expect("tone");
        for raw in [true, false] {
            for p in gpu_tone(&mut engine, &ramp, raw).chunks(4) {
                let ulp = p[1].abs().max(1.0 / 64.0) / 1024.0;
                assert!((p[0] - p[1]).abs() <= ulp && (p[2] - p[1]).abs() <= ulp, "{values:?}, raw {raw}: {p:?}");
            }
        }
    }
    assert_no_gpu_errors();
}

#[test]
fn highlights_down_recovers_three_stops_above_white_through_the_raw_curve() {
    let Some(mut engine) = engine(16, 4) else { return };
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    commands::develop::set_raw_develop_json_whole(&mut engine, &serde_json::to_string(&develop_settings()).unwrap()).expect("develop");
    // Scene luminance 0 to 8, three stops above white, grey.
    let ramp: Vec<f32> = (0..64).flat_map(|i| {
        let v = 8.0 * i as f32 / 63.0;
        [v, v, v, 1.0]
    }).collect();
    let srgb = OutputSettings::sdr(OutputTarget::Srgb, Gamut::Rec2020, false);
    let out = |engine: &mut EngineInner, highlights: f32| {
        commands::develop::set_develop_tone(engine, &[0.0, 0.0, 0.0, 0.0, highlights, 0.0, 0.0, 0.0]).expect("tone");
        let rendered = gpu_tone(engine, &ramp, true);
        gpu_output(engine, &rendered, &srgb).chunks(4).map(|p| p[1]).collect::<Vec<f32>>()
    };
    let flat = out(&mut engine, 0.0);
    let recovered = out(&mut engine, -100.0);
    // The pixels that were above white: scene 1 to 8.
    let above: Vec<usize> = (0..64).filter(|&i| 8.0 * i as f32 / 63.0 > 1.0).collect();
    assert!(flat[63] > 0.999, "Highlights 0 reaches white: {}", flat[63]);
    let step = 1.0 / 65535.0;
    for pair in above.windows(2) {
        let (a, b) = (recovered[pair[0]], recovered[pair[1]]);
        assert!(b > a + step, "scene pixels {} and {}: {a} then {b}, not distinct", pair[0], pair[1]);
    }
    assert!(recovered[63] < 0.99, "the top of the ramp comes back below white: {}", recovered[63]);
    eprintln!("Highlights -100: scene 1 -> {}, scene 8 -> {}", recovered[above[0]], recovered[63]);
    assert_no_gpu_errors();
}

#[test]
fn a_mask_with_exposure_plus_one_doubles_its_centre_and_leaves_outside_alone() {
    let Some(mut engine) = engine(16, 3) else { return };
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    commands::develop::set_image_areas(&mut engine, &radial_area(3.5, 1.5, 2.0, 2.0, [1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0])).expect("areas");
    let flat: Vec<f32> = (0..48).flat_map(|_| [0.1f32, 0.25, 0.4, 1.0]).collect();
    let out = gpu_tone(&mut engine, &flat, false);
    let centre = (16 + 3) * 4;
    let flat_h = as_halves(&flat);
    for c in 0..3 {
        assert_eq!(out[centre + c], 2.0 * flat_h[centre + c], "channel {c} at the centre");
    }
    for x in 7..16 {
        for y in 0..3 {
            let i = (y * 16 + x) * 4;
            assert_eq!(out[i..i + 4], flat_h[i..i + 4], "pixel ({x}, {y}) is outside the mask");
        }
    }
    assert_no_gpu_errors();
}

/// The look pass drawn over `rendered` (16 wide) with the document's settings.
fn gpu_look(engine: &mut EngineInner, rendered: &[f32]) -> Vec<f32> {
    let program = engine.shaders.look().expect("compiles");
    let src = float_texture(engine, 16, rendered);
    let dst = engine.texture_pool.acquire(16, (rendered.len() / 64) as u32).expect("texture");
    let run = lopsy_engine::develop::look::document_run(engine);
    let pass = lopsy_engine::develop::look::pass(engine, &program, src, &run);
    assert!(pass.draw(Target::Texture(dst)));
    floats(engine, dst)
}

/// A curve table through (0, lift), (0.5, mid) and (1, top), straight between.
fn curve_table(lift: f32, mid: f32, top: f32) -> Vec<f32> {
    let n = lopsy_core::look::CURVE_ENTRIES;
    (0..n).map(|i| {
        let x = i as f32 / (n - 1) as f32;
        if x < 0.5 { lift + (mid - lift) * x * 2.0 } else { mid + (top - mid) * (x - 0.5) * 2.0 }
    }).collect()
}

#[test]
fn the_look_pass_matches_its_cpu_reference() {
    let Some(mut engine) = engine(16, 3) else { return };
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    commands::develop::set_image_areas(&mut engine, &radial_area(8.0, 1.5, 5.0, 2.0, [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -70.0])).expect("areas");
    let mut layer = [0.0f32; commands::develop::AREA_LOOK_LEN];
    layer[2] = 80.0;
    commands::develop::set_develop_area_look(&mut engine, 0, &layer).expect("area look");
    let mut look = vec![35.0f32, -20.0];
    look.extend((0..24).map(|k| [40.0, -60.0, 30.0, 0.0][k % 4] * if k % 3 == 0 { 1.0 } else { -0.5 }));
    // Lopsy's grade layout: warm shadows, cool highlights, balance and width.
    look.extend_from_slice(&[0.08, 0.0, -0.08, 0.05, 0.0, 0.0, 0.0, 0.0, -0.05, 0.0, 0.06, -0.03, 0.0, 0.0, 0.0, 0.0, 1.2, 0.2]);
    let rendered = working_space_picture();
    let identity = curve_table(0.0, 0.5, 1.0);
    let mut curves = curve_table(0.05, 0.55, 0.95);
    curves.extend(curve_table(0.0, 0.6, 1.0));
    curves.extend(identity.iter().copied());
    curves.extend(curve_table(0.1, 0.4, 1.0));
    // Saturation, Vibrance and Color by hue at their new ends: 150 up,
    // −100 for the chroma scales, ±150 for hue and luminance.
    let mut wide = vec![150.0f32, 150.0];
    wide.extend((0..24).map(|k| match k % 6 {
        0 => 150.0,
        1 => 150.0,
        2 => -150.0,
        3 => -150.0,
        4 => -100.0,
        _ => 150.0,
    }));
    wide.extend_from_slice(&look[26..]);
    let cases = [(look.clone(), None), (vec![0.0; 44], Some(&curves)), (look, Some(&curves)), (wide, None)];
    for (n, (look, curves)) in cases.into_iter().enumerate() {
        commands::develop::set_develop_look(&mut engine, &look).expect("look");
        match curves {
            Some(c) => commands::develop::set_develop_curves(&mut engine, c).expect("curves"),
            None => commands::develop::clear_develop_curves(&mut engine),
        }
        let gpu = gpu_look(&mut engine, &rendered);
        // The CPU reads the f32 tables: the shader takes the ends from them
        // (point_curves_keep_their_slope_above_white), and inside 0..1 the
        // texture's half floats are under a half-float unit from them.
        let all_identity = identity.repeat(4);
        let tables = lopsy_core::look::parse_curves(curves.map_or(&all_identity[..], |c| &c[..])).unwrap();
        let tables = [0, 1, 2, 3].map(|k| if curves.is_some() && k != 2 { tables[k].clone() } else { None });
        let areas = engine.develop.areas.clone();
        let inputs = lopsy_core::look::LookInputs {
            settings: engine.develop.look().unwrap_or_default(),
            curves: &tables,
            color_curves: &[None, None, None, None],
            areas: &areas,
            area_vibrance: &[80.0],
        };
        let expected = lopsy_core::look::look_reference(&as_halves(&rendered), 16, 3, &inputs);
        // The cube roots, the hue's atan2 and the matrices are a few f32
        // units in the last place apart; after the trip into OkLab and back
        // that stays under a half-float unit, so 4 of them.
        assert_within_halves(&format!("look pass, case {n}"), &gpu, &as_halves(&expected), 4.0);
    }
    assert_no_gpu_errors();
}

/// Values above white (and below black) follow each point curve's end
/// slope as the f32 table gives it, not as two half-float neighbours in the
/// texture give it: the ramp runs to 4.0 linear, about 1.7 encoded, where a
/// slope off by a half-float step of the last entries moved the result by
/// a tenth (1.8 in the 2 December review).
#[test]
fn point_curves_keep_their_slope_above_white() {
    let Some(mut engine) = engine(16, 3) else { return };
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    commands::develop::set_develop_look(&mut engine, &[0.0; 44]).expect("look");
    let rendered = working_space_picture();
    let mut curves = curve_table(0.05, 0.55, 0.95);
    curves.extend(curve_table(0.0, 0.6, 1.0));
    curves.extend(curve_table(0.02, 0.45, 0.97));
    curves.extend(curve_table(0.1, 0.4, 1.0));
    commands::develop::set_develop_curves(&mut engine, &curves).expect("curves");
    let gpu = gpu_look(&mut engine, &rendered);
    // The reference reads the f32 tables: inside 0..1 the texture's half
    // floats are under a half-float unit from them.
    let tables = lopsy_core::look::parse_curves(&curves).unwrap();
    let inputs = lopsy_core::look::LookInputs {
        settings: engine.develop.look().unwrap_or_default(),
        curves: &tables,
        color_curves: &[None, None, None, None],
        areas: &[],
        area_vibrance: &[],
    };
    let expected = lopsy_core::look::look_reference(&as_halves(&rendered), 16, 3, &inputs);
    assert_within_halves("point curves past the ends", &gpu, &as_halves(&expected), 4.0);
    assert_no_gpu_errors();
}

/// Black and white with a mix (both bases, a mix that changes sharply
/// from band to band, with a grade and curves after it and an area whose
/// Saturation it ignores) against `lopsy_core::look::look_reference`.
#[test]
fn black_and_white_mix_matches_the_reference() {
    let Some(mut engine) = engine(16, 3) else { return };
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    commands::develop::set_image_areas(&mut engine, &radial_area(8.0, 1.5, 5.0, 2.0, [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 70.0])).expect("areas");
    let rendered = working_space_picture();
    let mut look = vec![30.0f32, 50.0];
    look.extend((0..24).map(|k| if k % 3 == 2 { 60.0 } else { 0.0 }));
    look.extend_from_slice(&[0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.04, 0.0, -0.04, 0.0, 1.0, 0.2]);
    commands::develop::set_develop_look(&mut engine, &look).expect("look");
    let mut curves = curve_table(0.05, 0.55, 0.95);
    curves.extend(curve_table(0.0, 0.5, 1.0).repeat(3));
    commands::develop::set_develop_curves(&mut engine, &curves).expect("curves");
    let mix = [100.0f32, -100.0, 70.0, -40.0, 100.0, -100.0, 30.0, -60.0];
    for base in [0.0f32, 1.0] {
        let mut values = vec![base];
        values.extend_from_slice(&mix);
        commands::develop::set_develop_monochrome(&mut engine, &values).expect("monochrome");
        let gpu = gpu_look(&mut engine, &rendered);
        let tables = lopsy_core::look::parse_curves(&curves).unwrap();
        let tables = [0, 1, 2, 3].map(|k| if k == 0 { tables[k].clone() } else { None });
        let no_colour: [Option<Vec<f32>>; 4] = Default::default();
        let areas = engine.develop.areas.clone();
        let inputs = lopsy_core::look::LookInputs {
            settings: lopsy_engine::develop::look::document_run(&engine).settings,
            curves: &tables,
            color_curves: &no_colour,
            areas: &areas,
            area_vibrance: &[],
        };
        assert!(inputs.settings.mono.is_some());
        let expected = lopsy_core::look::look_reference(&as_halves(&rendered), 16, 3, &inputs);
        // The look pass's own trip into OkLab (cube roots, atan2) and the
        // mix's exp2: as for the colour step, 4 half-float units.
        assert_within_halves(&format!("black and white, base {base}"), &gpu, &as_halves(&expected), 4.0);
    }
    commands::develop::clear_develop_monochrome(&mut engine);
    assert!(lopsy_engine::develop::look::document_run(&engine).settings.mono.is_none());
}

/// A colour curve's table: `f(x)` at entry `i`, x = i / 4096 for a hue
/// curve (periodic) and i / 4095 for saturation by lightness.
fn color_table(periodic: bool, f: impl Fn(f32) -> f32) -> Vec<f32> {
    let n = lopsy_core::look::CURVE_ENTRIES;
    let d = if periodic { n } else { n - 1 } as f32;
    (0..n).map(|i| f(i as f32 / d)).collect()
}

/// The colour curves (hue by hue, saturation by hue, lightness by hue,
/// saturation by lightness) on the GPU against `color_curves_pixel`, each
/// alone and all four together, after point curves and with the look's
/// colour step, through the half-float tables.
#[test]
fn the_colour_curves_match_their_cpu_reference() {
    use lopsy_core::look::{parse_all_curves, CURVE_ENTRIES};
    let Some(mut engine) = engine(16, 3) else { return };
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    let rendered = working_space_picture();
    let identity = curve_table(0.0, 0.5, 1.0);
    let neutral = vec![0.5f32; CURVE_ENTRIES];
    // Smooth bumps that wrap the seam, as the app's tables do.
    let wave = |phase: f32, amp: f32| color_table(true, move |x| 0.5 + amp * (std::f32::consts::TAU * (x + phase)).sin());
    let colour = [wave(0.1, 0.4), wave(0.6, 0.45), wave(0.3, 0.3), color_table(false, |x| 0.25 + 0.6 * x)];
    let mut cases: Vec<(Vec<f32>, Vec<f32>)> = (0..4)
        .map(|k| {
            let mut v = identity.repeat(4);
            for (j, t) in colour.iter().enumerate() {
                v.extend(if j == k { t } else { &neutral });
            }
            (vec![0.0; 44], v)
        })
        .collect();
    let mut all = curve_table(0.05, 0.55, 0.95);
    all.extend(identity.repeat(3));
    colour.iter().for_each(|t| all.extend(t));
    let mut look = vec![20.0f32, 10.0];
    look.extend((0..24).map(|k| if k % 3 == 0 { 30.0 } else { 0.0 }));
    look.extend_from_slice(&[0.0; 16]);
    look.extend_from_slice(&[1.0, 0.2]);
    cases.push((look, all));
    for (n, (look, curves)) in cases.into_iter().enumerate() {
        commands::develop::set_develop_look(&mut engine, &look).expect("look");
        commands::develop::set_develop_curves(&mut engine, &curves).expect("curves");
        let gpu = gpu_look(&mut engine, &rendered);
        // Which tables are on is decided on the values as set, as the
        // engine decides it; the entries are what the texture holds. An
        // identity table stored as half floats is no longer one entry for
        // entry, and the reference must not apply it where the shader does
        // not. The point curves are the f32 tables, whose ends the shader
        // takes as uniforms.
        let (point_on, color_on) = parse_all_curves(&curves).unwrap();
        let stored = as_halves(&curves);
        let table = |from: &[f32], k: usize, on: bool| on.then(|| from[k * CURVE_ENTRIES..(k + 1) * CURVE_ENTRIES].to_vec());
        let point: [Option<Vec<f32>>; 4] = std::array::from_fn(|k| table(&curves, k, point_on[k].is_some()));
        let color: [Option<Vec<f32>>; 4] = std::array::from_fn(|k| table(&stored, 4 + k, color_on[k].is_some()));
        let inputs = lopsy_core::look::LookInputs {
            settings: engine.develop.look().unwrap_or_default(),
            curves: &point,
            color_curves: &color,
            areas: &[],
            area_vibrance: &[],
        };
        let expected = lopsy_core::look::look_reference(&as_halves(&rendered), 16, 3, &inputs);
        // Two trips through OkLab, the hue's atan2 and the tables'
        // interpolation: a few f32 units apart, under a few half-float ones.
        assert_within_halves(&format!("colour curves, case {n}"), &gpu, &as_halves(&expected), 6.0);
    }
    // The short layout still sets the point curves alone, colour curves off.
    commands::develop::set_develop_curves(&mut engine, &curve_table(0.05, 0.55, 0.95).repeat(4)).expect("curves");
    assert_eq!(engine.develop.curves().expect("on").on, [true, true, true, true, false, false, false, false]);
    // Neutral everywhere is nothing to draw.
    let mut none = identity.repeat(4);
    none.extend(neutral.repeat(4));
    commands::develop::set_develop_look(&mut engine, &[0.0; 44]).expect("look");
    commands::develop::set_develop_curves(&mut engine, &none).expect("curves");
    assert!(engine.develop.curves().is_none() && !compositor::look_draws(&engine));
    assert_no_gpu_errors();
}

#[test]
fn saturation_down_gives_equal_channels_and_zero_looks_change_nothing() {
    let Some(mut engine) = engine(16, 3) else { return };
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    let rendered = working_space_picture();
    commands::develop::set_develop_look(&mut engine, &[0.0; 44]).expect("look");
    let identity = curve_table(0.0, 0.5, 1.0).repeat(4);
    commands::develop::set_develop_curves(&mut engine, &identity).expect("curves");
    assert!(!compositor::look_draws(&engine), "nothing to draw");
    // An area makes the colour step run with values of 0 at its pixels.
    commands::develop::set_image_areas(&mut engine, &radial_area(8.0, 1.5, 5.0, 2.0, [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1e-6])).expect("areas");
    let same = gpu_look(&mut engine, &rendered);
    let halves = as_halves(&rendered);
    for (i, (g, e)) in same.iter().zip(&halves).enumerate() {
        assert!((g - e).abs() <= e.abs().max(1.0 / 64.0) / 1024.0, "value {i}: {g} against {e}");
    }
    // Saturation −100 for the photo, and an area of −100 on a photo at 0:
    // both exactly grey.
    let mut grey = [0.0f32; 44];
    grey[1] = -100.0;
    commands::develop::clear_image_areas(&mut engine);
    commands::develop::set_develop_look(&mut engine, &grey).expect("look");
    for p in gpu_look(&mut engine, &rendered).chunks(4) {
        assert!(p[0] == p[1] && p[1] == p[2], "{p:?}");
    }
    commands::develop::set_develop_look(&mut engine, &[0.0; 44]).expect("look");
    commands::develop::set_image_areas(&mut engine, &radial_area(8.0, 1.5, 50.0, 50.0, [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -100.0])).expect("areas");
    for p in gpu_look(&mut engine, &rendered).chunks(4) {
        assert!(p[0] == p[1] && p[1] == p[2], "{p:?}");
    }
    assert_no_gpu_errors();
}

#[test]
fn with_the_working_space_lopsys_adjustments_do_nothing_and_the_new_stages_do() {
    let Some(mut engine) = engine(8, 4) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, 8, 4, 1.0)).expect("layer");
    let texels: Vec<[u8; 4]> = (0..32).map(|i| [(i * 8) as u8, 120, 60, 255]).collect();
    commands::layer::upload_layer_pixels(&mut engine, "art", texels.as_flattened(), 8, 4, 0, 0).expect("pixels");
    let plain = now(compositor::composite_for_export_u16(&mut engine));
    commands::adjustment::set_image_contrast(&mut engine, 60.0).expect("contrast");
    commands::develop::set_image_color_mixer(&mut engine, &[50.0; 24]).expect("mixer");
    assert_ne!(now(compositor::composite_for_export_u16(&mut engine)), plain, "Lopsy's adjustments act without the working space");
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    let with_old = now(compositor::composite_for_export_u16(&mut engine));
    commands::adjustment::clear_image_adjustments(&mut engine);
    commands::develop::clear_image_color_mixer(&mut engine);
    assert_eq!(now(compositor::composite_for_export_u16(&mut engine)), with_old, "they do nothing with it");
    commands::develop::set_develop_tone(&mut engine, &[0.0, 0.0, 0.0, 60.0, 0.0, 0.0, 0.0, 0.0]).expect("tone");
    assert_ne!(now(compositor::composite_for_export_u16(&mut engine)), with_old, "the new contrast does");
    assert_no_gpu_errors();
}

#[test]
fn an_areas_layer_look_shows_through_its_mask_only_with_the_working_space() {
    let Some(mut engine) = engine(32, 8) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, 32, 8, 1.0)).expect("layer");
    let texels: Vec<[u8; 4]> = (0..32 * 8).map(|i| [(i % 32 * 7) as u8, 110, 90, 255]).collect();
    commands::layer::upload_layer_pixels(&mut engine, "art", texels.as_flattened(), 32, 8, 0, 0).expect("pixels");
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    // A hard-edged radial area over x < 10 (centre 4, radius 6).
    let mut area = radial_area(4.0, 4.0, 6.0, 20.0, [0.0; 7]);
    area[8] = 0.0;
    commands::develop::set_image_areas(&mut engine, &area).expect("areas");
    let before = now(compositor::composite_for_export_u16(&mut engine));
    let mut layer = [0.0f32; commands::develop::AREA_LOOK_LEN];
    // Color by hue on every band, and a warm global grade.
    for k in 0..8 {
        layer[3 + k * 3 + 1] = 60.0;
    }
    layer[27 + 12] = 0.1;
    layer[27 + 16] = 1.0;
    layer[27 + 17] = 0.2;
    commands::develop::set_develop_area_look(&mut engine, 0, &layer).expect("area look");
    let after = now(compositor::composite_for_export_u16(&mut engine));
    let px = |v: &[u16], x: usize, y: usize| v[(y * 32 + x) * 4..(y * 32 + x) * 4 + 4].to_vec();
    for y in 0..8 {
        assert_ne!(px(&after, 3, y), px(&before, 3, y), "inside the area at row {y}");
        for x in 11..32 {
            assert_eq!(px(&after, x, y), px(&before, x, y), "outside the area at ({x}, {y})");
        }
    }
    // The old area-layer calls change nothing with the working space.
    commands::develop::clear_image_area_layer(&mut engine, 0);
    commands::develop::set_image_area_tone(&mut engine, 0, 50.0, -50.0, 50.0).expect("old area tone");
    assert_eq!(now(compositor::composite_for_export_u16(&mut engine)), before);
    assert_no_gpu_errors();
}

#[test]
fn scene_statistics_are_read_before_tone_with_the_exposure_applied() {
    let Some(mut engine) = engine(64, 32) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, 64, 32, 1.0)).expect("layer");
    // Left half middle grey (sRGB 118 is linear 0.181), right half 2 stops
    // darker (sRGB 63 is 0.0497, about −1.86 stops).
    let texels: Vec<[u8; 4]> = (0..64 * 32).map(|i| if i % 64 < 32 { [118, 118, 118, 255] } else { [63, 63, 63, 255] }).collect();
    commands::layer::upload_layer_pixels(&mut engine, "art", texels.as_flattened(), 64, 32, 0, 0).expect("pixels");
    assert!(block_on(commands::develop::read_scene_statistics(&mut engine)).is_err(), "no working space, no statistics");
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    let plain = now(commands::develop::read_scene_statistics(&mut engine));
    assert_eq!(plain.len(), lopsy_core::scene_stats::SCENE_STATS_LEN);
    assert_eq!(plain[0], 1.0);
    let grey = (0.181_f32 / 0.18).log2();
    assert!((plain[7] - grey).abs() < 0.02 && (plain[1] + 1.86).abs() < 0.03, "{plain:?}");
    // The tone sliders act after the read; the exposure is added.
    commands::develop::set_develop_tone(&mut engine, &[1.0, 0.0, 0.0, 80.0, -100.0, 50.0, 0.0, 0.0]).expect("tone");
    let brighter = now(commands::develop::read_scene_statistics(&mut engine));
    for k in 1..8 {
        assert!((brighter[k] - plain[k] - 1.0).abs() < 1e-5, "{plain:?} {brighter:?}");
    }
    assert!(engine.develop.scene_capture.is_none());
    let tone = lopsy_core::scene_stats::auto_tone_scene(&brighter, &lopsy_core::develop_stats::ToneSettings { exposure: 1.0, ..Default::default() });
    assert!((tone.exposure - (1.0 - brighter[4])).abs() < 0.051, "the median goes to middle grey: {tone:?}");
    assert_no_gpu_errors();
}

#[test]
fn the_scene_neutral_is_read_before_every_edit() {
    let Some(mut engine) = engine(64, 32) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, 64, 32, 1.0)).expect("layer");
    // Greys under a warm light (sRGB 150, 128, 100: linear 0.305, 0.216,
    // 0.127), beside a saturated blue no light could make.
    let texels: Vec<[u8; 4]> = (0..64 * 32).map(|i| if i % 64 < 40 { [150, 128, 100, 255] } else { [20, 40, 200, 255] }).collect();
    commands::layer::upload_layer_pixels(&mut engine, "art", texels.as_flattened(), 64, 32, 0, 0).expect("pixels");
    assert!(block_on(commands::develop::read_scene_neutral(&mut engine)).is_err(), "no working space, no measurement");
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    let plain = now(commands::develop::read_scene_neutral(&mut engine));
    assert_eq!(plain.len(), lopsy_core::scene_white::SCENE_NEUTRAL_LEN);
    let expected = lopsy_core::working_space::input_reference(&[150.0 / 255.0, 128.0 / 255.0, 100.0 / 255.0, 1.0], lopsy_core::working_space::SourceEncoding::Srgb);
    let (r, b) = (expected[0] / expected[1], expected[2] / expected[1]);
    assert!(plain[0] > 0.99 && (plain[2] - r).abs() < 0.01 && plain[3] == 1.0 && (plain[4] - b).abs() < 0.01, "{plain:?}, warm grey {r} 1 {b}");
    // The sliders, white balance among them, and haze act after the read.
    commands::develop::set_develop_tone(&mut engine, &[1.0, -60.0, 20.0, 40.0, 0.0, 0.0, 0.0, 0.0]).expect("tone");
    let edited = now(commands::develop::read_scene_neutral(&mut engine));
    for k in 0..5 {
        assert!((edited[k] - plain[k]).abs() < 1e-5, "{plain:?} {edited:?}");
    }
    assert!(engine.develop.neutral_capture.is_none() && engine.develop.scene_capture.is_none());
    // Its answer, applied, makes the warm grey neutral on screen.
    let [t, m] = lopsy_core::scene_white::temperature_tint_for([plain[2], plain[3], plain[4]]);
    commands::develop::set_develop_tone(&mut engine, &[0.0, t, m, 0.0, 0.0, 0.0, 0.0, 0.0]).expect("tone");
    let out = now(compositor::composite_for_export_u16(&mut engine));
    let px = &out[..3];
    let spread = f32::from(*px.iter().max().unwrap()) / f32::from((*px.iter().min().unwrap()).max(1));
    assert!(spread < 1.03, "balanced: {px:?}");
    assert_no_gpu_errors();
}

// ---------------------------------------------------------------------------
// Local contrast and haze in linear light (`lopsy_core::linear_detail`):
// each pass against its reference, and what it must do
// ---------------------------------------------------------------------------

/// `develop_test_picture` as linear light: squared, so the shadows hold
/// fine detail far below middle grey, and brighter toward the right, so
/// some values are above white.
fn linear_test_picture(w: u32, h: u32) -> Vec<f32> {
    develop_test_picture(w, h)
        .chunks_exact(4)
        .enumerate()
        .flat_map(|(i, p)| {
            let k = 1.0 + 1.5 * (i as u32 % w) as f32 / (w - 1) as f32;
            [k * p[0] * p[0], k * p[1] * p[1], k * p[2] * p[2], p[3]]
        })
        .collect()
}

/// `picture` (`STAGE_W` wide) put in the composite as it is, `apply` run
/// over it, and the composite read back as f32. Returns the input as the
/// texture held it, and the result. `None` with no GPU.
fn run_on_composite(
    picture: &[f32],
    set: &dyn Fn(&mut EngineInner),
    apply: fn(&mut EngineInner) -> Result<(), String>,
) -> Option<(Vec<f32>, Vec<f32>)> {
    let (w, h) = (STAGE_W, STAGE_H);
    let mut engine = engine(w, h)?;
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    set(&mut engine);
    engine.texture_pool.upload_rgba_f32(engine.composite_texture, 0, 0, w, h, picture).expect("upload");
    let input = floats(&engine, engine.composite_texture);
    apply(&mut engine).expect("the stage");
    let output = floats(&engine, engine.composite_texture);
    assert_no_gpu_errors();
    assert_eq!(engine.texture_pool.misuse_count(), 0, "a texture handle was used after its release");
    Some((input, output))
}

/// Compares `gpu` with `reference(rounding)` stored the same way, in
/// half-float units in the last place of the expected value (with a floor
/// near 0), for the rounding that fits better. Fails if the mean is over
/// `mean_ulps` or any value is over `worst_ulps`.
fn assert_matches_in_halves(what: &str, gpu: &[f32], reference: &dyn Fn(HalfRounding) -> Vec<f32>, mean_ulps: f32, worst_ulps: f32) {
    let (rounding, expected, offs) = [HalfRounding::Nearest, HalfRounding::TowardZero]
        .into_iter()
        .map(|rounding| {
            let mut expected = reference(rounding);
            rounding.store(&mut expected);
            let offs: Vec<f32> = gpu
                .iter()
                .zip(&expected)
                .map(|(&g, &e)| (g - e).abs() / (e.abs().max(1.0 / 64.0) / 1024.0))
                .collect();
            (rounding, expected, offs)
        })
        .min_by(|a, b| a.2.iter().sum::<f32>().total_cmp(&b.2.iter().sum::<f32>()))
        .unwrap();
    let mean = offs.iter().sum::<f32>() / offs.len() as f32;
    let (i, worst) = offs.iter().copied().enumerate().max_by(|a, b| a.1.total_cmp(&b.1)).unwrap();
    eprintln!("{what}: rounding {rounding:?}, mean {mean:.2} ulps, worst {worst:.1} at value {i}");
    assert!(mean <= mean_ulps, "{what}: off by {mean:.2} half-float ulps on average (rounding {rounding:?})");
    assert!(worst <= worst_ulps, "{what}: value {i} is {}, the reference {}: {worst:.1} ulps (rounding {rounding:?})", gpu[i], expected[i]);
}

#[test]
fn linear_local_contrast_matches_its_cpu_reference() {
    use lopsy_core::detail::{self, LocalContrastSettings};
    use lopsy_core::linear_detail::{self as ld, Statistic};
    let (w, h) = (STAGE_W as usize, STAGE_H as usize);
    let picture = linear_test_picture(STAGE_W, STAGE_H);
    let luma = lopsy_core::working_space::luma(Gamut::Rec2020);
    // Both directions of each, at full size (the large blur through the
    // box downscale, the small one not) and at half size.
    for (name, values) in [
        ("details up, full size", [60.0, 50.0, 0.0, 1.0]),
        ("details down, half size", [-50.0, -80.0, 0.0, 0.5]),
        ("details at their top", [150.0, 150.0, 0.0, 1.0]),
        ("details at their bottom", [-100.0, -100.0, 0.0, 1.0]),
    ] {
        let set = |e: &mut EngineInner| commands::develop::set_image_local_contrast(e, &values).expect("local contrast");
        let Some((input, gpu)) = run_on_composite(&picture, &set, lopsy_engine::develop::detail::apply_local_contrast_linear) else { return };
        let s = LocalContrastSettings::from_values(&values).unwrap();
        let reference = |rounding: HalfRounding| {
            let mut stats = ld::statistics(&input, luma, Statistic::LogMoments);
            rounding.store(&mut stats);
            let small = engine_blur(&stats, w, h, detail::LC_SMALL_SIGMA * s.pixel_scale, rounding);
            let large = engine_blur(&stats, w, h, detail::LC_LARGE_SIGMA * s.pixel_scale, rounding);
            ld::local_contrast_log_reference(&input, &small, &large, luma, &s)
        };
        // The CPU stores the statistics, each blur pass and the result as
        // halves, both ways a GPU may round, so what is left is a value
        // whose f32 maths lands on either side of a half's rounding
        // boundary: one ulp, rarely. Measured on this GPU: a mean of 0.02
        // ulps and a worst of 1. Two are allowed for a GPU whose log2,
        // exp2 or bilinear weights differ a little; a wrong formula is off
        // by many ulps nearly everywhere.
        assert_matches_in_halves(name, &gpu, &reference, 0.25, 2.0);
    }
}

#[test]
fn linear_haze_matches_its_cpu_reference() {
    use lopsy_core::detail::LocalContrastSettings;
    use lopsy_core::linear_detail::{self as ld, Statistic};
    let (w, h) = (STAGE_W as usize, STAGE_H as usize);
    // Scene data with negatives, above-white values and a veil.
    let picture: Vec<f32> = linear_test_picture(STAGE_W, STAGE_H)
        .chunks_exact(4)
        .enumerate()
        .flat_map(|(i, p)| {
            let veil = 0.08 * (i % w) as f32 / w as f32;
            let neg = if i % 97 == 0 { -0.03 } else { 0.0 };
            [p[0] + veil + neg, p[1] + veil, p[2] + veil, p[3]]
        })
        .collect();
    let luma = lopsy_core::working_space::luma(Gamut::Rec2020);
    for (name, values) in [
        ("dehaze, full size", [0.0, 0.0, 70.0, 1.0]),
        ("added haze, half size", [0.0, 0.0, -60.0, 0.5]),
        ("dehaze at its top", [0.0, 0.0, 100.0, 1.0]),
        ("added haze at its bottom", [0.0, 0.0, -150.0, 1.0]),
    ] {
        let set = |e: &mut EngineInner| commands::develop::set_image_local_contrast(e, &values).expect("haze");
        let Some((input, gpu)) = run_on_composite(&picture, &set, lopsy_engine::develop::detail::apply_haze) else { return };
        let s = LocalContrastSettings::from_values(&values).unwrap();
        let reference = |rounding: HalfRounding| {
            let mut stats = ld::statistics(&input, luma, Statistic::Veil);
            rounding.store(&mut stats);
            let veil = engine_blur(&stats, w, h, ld::HAZE_SIGMA * s.pixel_scale, rounding);
            ld::haze_reference(&input, &veil, s.haze)
        };
        // As for local contrast: the statistics, the veil's blur passes and
        // the result are stored as halves both ways, so one ulp is a value
        // on a rounding boundary. Measured: a mean of 0.05 ulps, a worst
        // of 1; two allowed for another GPU's exp and bilinear weights.
        assert_matches_in_halves(name, &gpu, &reference, 0.25, 2.0);
        if values[2] > 0.0 {
            assert!(gpu.iter().zip(&input).all(|(g, i)| *g >= 0.0 || *i < 0.0), "dehazing makes no negatives");
        }
    }
}

/// A grey picture `w` wide and 2 × `half` high: bright above (`bright`,
/// linear), dark below (`dark`), both with a fine texture of ±`texture`
/// stops along each row (period 8, so a row's mean of log luminance is its
/// level's), as sRGB-encoded values.
fn step_edge(w: u32, half: u32, dark: f32, bright: f32, texture: f32) -> Vec<f32> {
    (0..w * half * 2)
        .flat_map(|i| {
            let (x, y) = (i % w, i / w);
            let level = if y < half { bright } else { dark };
            let v = level * (texture * (std::f32::consts::TAU * x as f32 / 8.0).sin()).exp2();
            let e = lopsy_core::working_space::srgb_encode(v);
            [e, e, e, 1.0]
        })
        .collect()
}

/// Per row: the mean of log2 luminance and its spread (standard deviation),
/// of a 16-bit sRGB grey export.
fn row_stats(pixels: &[u16], w: usize) -> Vec<(f32, f32)> {
    pixels
        .chunks_exact(w * 4)
        .map(|row| {
            let l: Vec<f32> =
                row.chunks_exact(4).map(|p| lopsy_core::working_space::srgb_decode(f32::from(p[1]) / 65535.0).max(1e-6).log2()).collect();
            let mean = l.iter().sum::<f32>() / w as f32;
            let var = l.iter().map(|v| (v - mean) * (v - mean)).sum::<f32>() / w as f32;
            (mean, var.sqrt())
        })
        .collect()
}

#[test]
fn large_details_plus_50_boosts_texture_at_a_strong_edge_with_a_small_halo_and_less_than_before() {
    // A dark horizon (0.02, 4.6 stops under the sky at 0.5) with texture of
    // ±0.15 stops on both sides, at a quarter of full size, so the large
    // blur's σ is 12.5 pixels and each side is 5 of them.
    let (w, half) = (64u32, 64u32);
    let Some(mut engine) = engine(w, 2 * half) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("edge", 0, 0, w, 2 * half, 1.0)).expect("layer");
    let picture = step_edge(w, half, 0.02, 0.5, 0.15);
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "edge", w, 2 * half, 0, 0, w, 2 * half, &picture).expect("pixels");
    let lc = [50.0, 0.0, 0.0, 0.25];
    let measure = |engine: &mut EngineInner| {
        let before = row_stats(&now(compositor::composite_for_export_u16(engine)), w as usize);
        commands::develop::set_image_local_contrast(engine, &lc).expect("local contrast");
        let after = row_stats(&now(compositor::composite_for_export_u16(engine)), w as usize);
        commands::develop::clear_image_local_contrast(engine);
        // The halo: how far a row's mean moves, the texture averaged out.
        let halo = before.iter().zip(&after).map(|(b, a)| (a.0 - b.0).abs()).fold(0.0f32, f32::max);
        // The texture's gain, away from the edge on each side.
        let gain = |rows: std::ops::Range<usize>| rows.clone().map(|y| after[y].1 / before[y].1).sum::<f32>() / rows.len() as f32;
        (halo, gain(4..20), gain(108..124))
    };
    let (old_halo, old_bright, old_dark) = measure(&mut engine);
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    let (new_halo, new_bright, new_dark) = measure(&mut engine);
    eprintln!(
        "Large details +50 at a 4.6-stop edge: halo {old_halo:.3} stops on encoded values, {new_halo:.3} in linear light; \
         texture x{old_bright:.2} / x{old_dark:.2} before, x{new_bright:.2} / x{new_dark:.2} now (bright / dark side)"
    );
    assert!(new_bright > 1.3 && new_dark > 1.3, "texture gains contrast on both sides: x{new_bright} and x{new_dark}");
    // The Wiener filter's bound for a step of S stops is about
    // a · 2ε / S (`lopsy_core::linear_detail`): 0.75 · 0.5 / 4.6 = 0.08
    // stops here, at the edge itself, and less beside it.
    assert!(new_halo < 0.1, "the halo stays under 0.1 stops: {new_halo}");
    assert!(old_halo > 2.0 * new_halo, "the old method's halo ({old_halo}) is bigger than the new one's ({new_halo})");
    assert_no_gpu_errors();
}

#[test]
fn zero_large_and_small_details_change_nothing_with_the_working_space() {
    let (w, h) = (32u32, 16u32);
    let Some(mut engine) = engine(w, h) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, w, h, 1.0)).expect("layer");
    let picture = develop_test_picture(w, h);
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "art", w, h, 0, 0, w, h, &picture).expect("pixels");
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    let plain = now(compositor::composite_for_export_u16(&mut engine));
    commands::develop::set_image_local_contrast(&mut engine, &[0.0, 0.0, 0.0, 1.0]).expect("zeros");
    assert_eq!(now(compositor::composite_for_export_u16(&mut engine)), plain);
    commands::develop::set_image_local_contrast(&mut engine, &[30.0, 0.0, 0.0, 1.0]).expect("large");
    assert_ne!(now(compositor::composite_for_export_u16(&mut engine)), plain);
    assert_no_gpu_errors();
}

#[test]
fn haze_runs_on_scene_data_before_tone_zero_changes_nothing_and_removing_it_lowers_a_veil() {
    let (w, h) = (48u32, 32u32);
    let Some(mut engine) = engine(w, h) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, w, h, 1.0)).expect("layer");
    // A picture with a uniform veil of 0.12 (linear) added to every channel.
    let picture: Vec<f32> = linear_test_picture(w, h)
        .chunks_exact(4)
        .flat_map(|p| [0.12 + 0.5 * p[0], 0.12 + 0.5 * p[1], 0.12 + 0.5 * p[2], 1.0].map(lopsy_core::working_space::srgb_encode))
        .collect();
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "art", w, h, 0, 0, w, h, &picture).expect("pixels");
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    let plain = now(commands::develop::read_rendered_f32(&mut engine));
    commands::develop::set_image_local_contrast(&mut engine, &[0.0, 0.0, 0.0, 1.0]).expect("zeros");
    assert_eq!(now(commands::develop::read_rendered_f32(&mut engine)), plain, "zero is the identity");
    commands::develop::set_image_local_contrast(&mut engine, &[0.0, 0.0, 80.0, 1.0]).expect("haze");
    let cleaned = now(commands::develop::read_rendered_f32(&mut engine));
    let darkest = |o: &[f32]| o.chunks_exact(4).map(|p| p[0].min(p[1]).min(p[2])).sum::<f32>() / (w * h) as f32;
    eprintln!("darkest channel: {} with the veil, {} dehazed", darkest(&plain), darkest(&cleaned));
    assert!(darkest(&cleaned) < darkest(&plain) - 0.03, "the veil comes down");
    assert!(cleaned.iter().all(|&v| v >= 0.0), "no negatives");
    commands::develop::set_image_local_contrast(&mut engine, &[0.0, 0.0, -80.0, 1.0]).expect("added haze");
    let hazier = now(commands::develop::read_rendered_f32(&mut engine));
    assert!(darkest(&hazier) > darkest(&plain) + 0.01 && hazier.iter().all(|&v| v >= 0.0));
    // Before tone: the scene statistics, read before the tone pass, see it.
    commands::develop::set_image_local_contrast(&mut engine, &[0.0, 0.0, 0.0, 1.0]).expect("zeros");
    let stats_plain = now(commands::develop::read_scene_statistics(&mut engine));
    commands::develop::set_image_local_contrast(&mut engine, &[0.0, 0.0, 80.0, 1.0]).expect("haze");
    let stats_cleaned = now(commands::develop::read_scene_statistics(&mut engine));
    assert!(stats_cleaned[1] < stats_plain[1] - 0.1, "the darkest percentile falls: {stats_plain:?} -> {stats_cleaned:?}");
    assert_no_gpu_errors();
}

#[test]
fn an_areas_layer_local_contrast_is_the_linear_stage_through_its_mask() {
    let (w, h) = (32u32, 16u32);
    let Some(mut engine) = engine(w, h) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, w, h, 1.0)).expect("layer");
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "art", w, h, 0, 0, w, h, &develop_test_picture(w, h)).expect("pixels");
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    // A hard-edged radial area over the whole picture, then one over x < 10.
    let mut everywhere = radial_area(16.0, 8.0, 100.0, 100.0, [0.0; 7]);
    everywhere[8] = 0.0;
    commands::develop::set_image_areas(&mut engine, &everywhere).expect("areas");
    let before = now(commands::develop::read_rendered_f32(&mut engine));
    let lc = [60.0, 40.0, 0.0, 1.0];
    commands::develop::set_image_area_local_contrast(&mut engine, 0, &lc).expect("area local contrast");
    let through_area = now(commands::develop::read_rendered_f32(&mut engine));
    commands::develop::clear_image_area_layers(&mut engine);
    commands::develop::set_image_local_contrast(&mut engine, &lc).expect("local contrast");
    let document = now(commands::develop::read_rendered_f32(&mut engine));
    assert_ne!(document, before);
    // The area's mask is 1 everywhere: the layer's mix of the same stage.
    let worst = through_area.iter().zip(&document).map(|(a, b)| (a - b).abs() / b.abs().max(1.0 / 64.0) * 1024.0).fold(0.0f32, f32::max);
    assert!(worst <= 2.0, "the area's stage is the document's: {worst} half ulps apart");
    commands::develop::clear_image_local_contrast(&mut engine);
    let mut left = radial_area(4.0, 8.0, 6.0, 40.0, [0.0; 7]);
    left[8] = 0.0;
    commands::develop::set_image_areas(&mut engine, &left).expect("areas");
    commands::develop::set_image_area_local_contrast(&mut engine, 0, &lc).expect("area local contrast");
    let masked = now(commands::develop::read_rendered_f32(&mut engine));
    let px = |v: &[f32], x: u32, y: u32| v[((y * w + x) * 4) as usize..((y * w + x) * 4 + 4) as usize].to_vec();
    for y in 0..h {
        assert_ne!(px(&masked, 3, y), px(&before, 3, y), "inside the area at row {y}");
        for x in 11..w {
            assert_eq!(px(&masked, x, y), px(&before, x, y), "outside the area at ({x}, {y})");
        }
    }
    assert_no_gpu_errors();
}

/// A RAW photo's settings with a high-ISO X-Trans noise profile.
fn noisy_raw_settings() -> lopsy_core::raw::settings::RawDevelopSettings {
    use lopsy_core::noise_profile::{NoiseProfile, NoiseSource};
    lopsy_core::raw::settings::RawDevelopSettings {
        noise: Some(NoiseProfile { a: [3.0e-4, 1.6e-4, 2.9e-4], b: [6.0e-6, 3.0e-6, 5.5e-6], source: NoiseSource::XTrans }),
        ..develop_settings()
    }
}

/// Scene data for noise reduction: the linear test picture with a fine
/// noise of its own, values above white toward the right, and a dark
/// corner pushed below 0 in some channels, as a colour outside sRGB is.
fn scene_noise_picture() -> Vec<f32> {
    let w = STAGE_W as usize;
    linear_test_picture(STAGE_W, STAGE_H)
        .chunks_exact(4)
        .enumerate()
        .flat_map(|(i, p)| {
            let (x, y) = ((i % w) as u32, (i / w) as u32);
            let grain = |k: u32| 0.02 * (lopsy_core::finish::hash(x, y, k + 10) - 0.5);
            let dark = x < 24 && y > 40;
            let push = if dark { [-0.06, 0.0, -0.03] } else { [0.0; 3] };
            [p[0] + grain(1) + push[0], p[1] + grain(2) + push[1], p[2] + grain(3) + push[2], p[3]]
        })
        .collect()
}

/// The largest of a pixel's |Y|, |C1| and |C2| (`lopsy_core::denoise::ycc`),
/// at least 1/64: what sets the precision of the half-float level textures
/// the noise reduction carries the pixel in.
fn ycc_scale(p: &[f32]) -> f32 {
    let c = lopsy_core::denoise::ycc([p[0], p[1], p[2]], lopsy_core::working_space::luma(Gamut::Rec2020));
    c.iter().fold(1.0f32 / 64.0, |m, v| m.max(v.abs()))
}

/// `assert_matches_in_halves` for the noise reduction, in half-float units
/// of each pixel's `ycc_scale` rather than of each value: its levels hold
/// Y, C1 and C2 at half precision, so a dark channel of a saturated pixel
/// carries the precision of its chroma, not its own.
fn assert_matches_in_ycc_halves(what: &str, gpu: &[f32], reference: &dyn Fn(HalfRounding) -> Vec<f32>, mean_ulps: f32, worst_ulps: f32) {
    let (rounding, expected, offs) = [HalfRounding::Nearest, HalfRounding::TowardZero]
        .into_iter()
        .map(|rounding| {
            let mut expected = reference(rounding);
            rounding.store(&mut expected);
            let offs: Vec<f32> = gpu
                .chunks_exact(4)
                .zip(expected.chunks_exact(4))
                .flat_map(|(g, e)| {
                    let ulp = ycc_scale(e) / 1024.0;
                    (0..4).map(move |c| (g[c] - e[c]).abs() / if c == 3 { e[3].abs().max(1.0 / 64.0) / 1024.0 } else { ulp })
                })
                .collect();
            (rounding, expected, offs)
        })
        .min_by(|a, b| a.2.iter().sum::<f32>().total_cmp(&b.2.iter().sum::<f32>()))
        .unwrap();
    let mean = offs.iter().sum::<f32>() / offs.len() as f32;
    let (i, worst) = offs.iter().copied().enumerate().max_by(|a, b| a.1.total_cmp(&b.1)).unwrap();
    let over = |k: f32| offs.iter().filter(|&&o| o > k).count();
    eprintln!("{what}: rounding {rounding:?}, mean {mean:.3} ulps, worst {worst:.2} at value {i}; over 1 ulp: {}, over 2: {}", over(1.0), over(2.0));
    assert!(mean <= mean_ulps, "{what}: off by {mean:.3} half-float ulps on average (rounding {rounding:?})");
    assert!(worst <= worst_ulps, "{what}: value {i} is {}, the reference {}: {worst:.2} ulps (rounding {rounding:?})", gpu[i], expected[i]);
}

#[test]
fn noise_reduction_with_the_working_space_matches_its_cpu_reference() {
    use lopsy_core::denoise;
    use lopsy_core::detail::DetailSettings;
    let (w, h) = (STAGE_W as usize, STAGE_H as usize);
    let picture = scene_noise_picture();
    // A RAW photo with a profile and a camera matrix at full size (five
    // levels), a photo that is not RAW (the nominal profile in working
    // RGB), and the RAW photo at half size (four levels of white noise),
    // with every slider somewhere along it.
    let cases: [(&str, bool, [f32; 7]); 4] = [
        ("RAW, full size", true, [0.0, 1.0, 0.0, 70.0, 40.0, 30.0, 1.0]),
        ("not RAW, full size", false, [0.0, 1.0, 0.0, 100.0, 100.0, 0.0, 1.0]),
        ("RAW, half size", true, [0.0, 1.0, 0.0, 150.0, 25.0, 60.0, 0.5]),
        ("not RAW, colour only, half size", false, [0.0, 1.0, 0.0, 0.0, 5.0, 0.0, 0.5]),
    ];
    for (name, raw, values) in cases {
        let set = |e: &mut EngineInner| {
            if raw {
                commands::develop::set_raw_develop(e, noisy_raw_settings()).expect("raw develop");
            }
            commands::develop::set_image_detail(e, &values).expect("detail");
        };
        let Some((input, gpu)) = run_on_composite(&picture, &set, lopsy_engine::develop::denoise::apply) else { return };
        let s = DetailSettings::from_values(&values).unwrap();
        let settings = noisy_raw_settings();
        let model = denoise::document_model(raw.then_some(&settings), s.pixel_scale);
        assert_eq!(model.levels.len(), if s.pixel_scale < 1.0 { 4 } else { 5 }, "{name}");
        let reference = |rounding: HalfRounding| denoise::denoise_reference_stored(&input, w, h, &s, &model, &mut |v| rounding.store(v));
        assert!(gpu.iter().zip(&input).any(|(g, i)| g != i), "{name}: the stage draws");
        // The CPU stores the guide and every level's output as halves, both
        // ways a GPU may round, and computes each pass from them as the
        // shaders do, so what is left is a value whose f32 maths (the GPU's
        // exp, a fused multiply-add) lands on the other side of a half's
        // rounding boundary in an intermediate. That moves the image compared
        // by one half ulp at one pixel, which moves its neighbours' weights a
        // little at the levels after. Measured in units of each pixel's YCC
        // scale (the precision the levels carry it at) on this GPU: a mean of
        // about 0.01 ulps and a worst of 2.4, at about 70 of 24576 values
        // over 1; 4 are allowed for another GPU's exp. A wrong formula is off
        // by many ulps nearly everywhere.
        assert_matches_in_ycc_halves(name, &gpu, &reference, 0.1, 4.0);
        assert!(gpu.iter().any(|&v| v < -0.02), "{name}: negative values come out as they are");
    }
}

/// Rendered linear Rec. 2020 for sharpening and finish: the linear test
/// picture with a band of a saturated Rec. 2020 green across it, outside
/// sRGB (its red and blue are below 0 in the display encoding), and a
/// block of it beside a light one, so sharpening has an edge there.
fn wide_gamut_picture() -> Vec<f32> {
    let w = STAGE_W as usize;
    let mut px = linear_test_picture(STAGE_W, STAGE_H);
    for (i, p) in px.chunks_exact_mut(4).enumerate() {
        let (x, y) = (i % w, i / w);
        if (36..60).contains(&y) && x < 64 {
            let k = if x < 32 { 1.0 } else { 0.3 };
            p[..3].copy_from_slice(&[0.02 * k, 0.55 * k, 0.03 * k]);
        }
    }
    px
}

/// With the working space, sharpening and finish take the rendered
/// composite and work in the display encoding inside their own passes:
/// sharpening's from a copy of its own, blurred there, the result decoded
/// back with negatives kept, so a colour outside sRGB comes through (1.18
/// and 4.14 of the 2 December review).
#[test]
fn sharpening_and_finish_with_the_working_space_match_their_cpu_reference() {
    use lopsy_core::detail::{self, DetailSettings};
    use lopsy_core::finish::{self, FinishSettings};
    use lopsy_core::working_space::to_display_reference;
    let (w, h) = (STAGE_W as usize, STAGE_H as usize);
    let picture = wide_gamut_picture();
    for (name, values) in [
        ("sharpening, working space", [120.0, 1.2, 0.0, 0.0, 0.0, 0.0, 1.0]),
        ("sharpening at its top, working space", [150.0, 3.0, 0.0, 0.0, 0.0, 0.0, 1.0]),
    ] {
        let set = |e: &mut EngineInner| commands::develop::set_image_detail(e, &values).expect("detail");
        let Some((input, gpu)) = run_on_composite(&picture, &set, lopsy_engine::develop::detail::apply_sharpening) else { return };
        assert!(to_display_reference(&input).iter().any(|&v| v < -0.01), "{name}: the picture has colours outside sRGB");
        let s = DetailSettings::from_values(&values).unwrap();
        let reference = |rounding: HalfRounding| {
            // The display copy is a half-float texture, and so is its
            // blurred luminance.
            let mut display = to_display_reference(&input);
            rounding.store(&mut display);
            let blurred = engine_luma_blur(&display, w, h, s.sharpen_sigma(), rounding);
            detail::sharpen_working_reference(&display, &blurred, w, h, &s)
        };
        // The copy into the encoding and the blur are stored as halves both
        // ways a GPU may round, sharpening adds up to 1.5 times a blur's
        // unit where one flips, and the decode's pow is a few f32 units off
        // the CPU's. In units of each pixel's YCC scale: the matrix back to
        // Rec. 2020 makes a small channel of a saturated pixel out of large
        // encoded ones, so it carries their precision, not its own.
        // Measured on this GPU: a mean of 0.03 and a worst of 6.5 at amount
        // 150 (the flipped blur unit times 1.5, then the decode's slope); 8
        // are allowed. A clamp or a wrong space is off by many everywhere.
        assert_matches_in_ycc_halves(name, &gpu, &reference, 0.1, 8.0);
        // Inside the flat green, nothing to sharpen: the colour outside
        // sRGB comes back as it went in, to the precision of the half-float
        // copy in the encoding (clamped there, its red would be far off).
        let i = (48 * w + 16) * 4;
        let ulp = ycc_scale(&input[i..i + 4]) / 1024.0;
        assert!((0..3).all(|c| (gpu[i + c] - input[i + c]).abs() <= 4.0 * ulp), "{name}: {:?} -> {:?}", &input[i..i + 3], &gpu[i..i + 3]);
    }
    for (name, values) in [
        ("finish, working space", [-60.0, 40.0, 50.0, 60.0, 50.0, 60.0, 40.0, 7.0, 1.0]),
        ("finish, lightening and grain at its top, working space", [50.0, 20.0, -70.0, 30.0, 150.0, 150.0, 70.0, 11.0, 0.4]),
    ] {
        let set = |e: &mut EngineInner| commands::develop::set_image_finish(e, &values).expect("finish");
        let Some((input, gpu)) = run_on_composite(&picture, &set, compositor::apply_finish) else { return };
        let s = FinishSettings::from_values(&values).unwrap();
        let reference = |_| finish::finish_working_reference_at(&input, w, h, &s, None);
        // No blur: the encoding's and the vignette's pow are a few f32
        // units off the CPU's. In YCC units, as sharpening's.
        assert_matches_in_ycc_halves(name, &gpu, &reference, 0.1, 4.0);
    }
}

/// Scene linear Rec. 2020 with what defringe looks for: a bright sky over a
/// dark branch whose edge has a purple rim below it and a green one above
/// (axial aberration), a flat purple patch away from any edge, and a purple
/// object right against the sky, on a little texture.
fn fringe_picture(w: u32, h: u32) -> Vec<f32> {
    let edge = h as f32 * 0.4;
    (0..w * h)
        .flat_map(|i| {
            let (x, y) = ((i % w) as f32, (i / w) as f32);
            let t = 0.01 * lopsy_core::finish::hash(x as u32, y as u32, 7);
            let d = y - edge;
            let plane = |sigma: f32| 0.03 + 0.97 * (1.0 - 1.0 / (1.0 + (-d / sigma).exp()));
            let mut c = [plane(1.6), plane(0.6), plane(2.5)];
            if x < 20.0 && y > edge + 10.0 {
                c = [0.20, 0.03, 0.30];
            }
            if x > w as f32 - 24.0 && d > 0.0 && d < 12.0 {
                c = [0.25, 0.04, 0.36];
            }
            [c[0] + t, c[1] + t, c[2] + t, 1.0]
        })
        .collect()
}

#[test]
fn defringe_matches_its_cpu_reference() {
    use lopsy_core::defringe::{self, DefringeSettings};
    let (w, h) = (STAGE_W as usize, STAGE_H as usize);
    let picture = fringe_picture(STAGE_W, STAGE_H);
    let cases: [(&str, [f32; 7]); 3] = [
        ("both bands, full size", [100.0, 310.0, 60.0, 100.0, 150.0, 50.0, 1.0]),
        ("purple, wide, half size", [60.0, 300.0, 100.0, 0.0, 150.0, 50.0, 0.5]),
        ("green only, narrow", [0.0, 310.0, 60.0, 80.0, 160.0, 20.0, 1.0]),
    ];
    for (name, values) in cases {
        let set = |e: &mut EngineInner| commands::develop::set_develop_defringe(e, &values).expect("defringe");
        let Some((input, gpu)) = run_on_composite(&picture, &set, lopsy_engine::develop::defringe::apply) else { return };
        let s = DefringeSettings::from_values(&values).unwrap();
        let reference = |rounding: HalfRounding| defringe::defringe_reference_stored(&input, w, h, &s, &mut |v| rounding.store(v));
        assert!(gpu.iter().zip(&input).any(|(g, i)| g != i), "{name}: the stage draws");
        // The windows are stored as halves both ways a GPU may round, so a
        // contrast or share on a smoothstep's slope can move by a half ulp;
        // the correction's OkLab round trip (pow for the cube root) adds a
        // few f32 ulps. A wrong formula is off by many half ulps.
        assert_matches_in_halves(name, &gpu, &reference, 0.1, 8.0);
    }
}

#[test]
fn the_linear_stages_go_with_the_working_space_and_a_clear_resets_the_develop_state() {
    let (w, h) = (STAGE_W, STAGE_H);
    let Some(mut engine) = engine(w, h) else { return };
    let tone = [1.0, 0.0, 0.0, 20.0, 0.0, 0.0, 0.0, 0.0];
    let identity: Vec<f32> = (0..8 * 4096).map(|i| if i < 4 * 4096 { (i % 4096) as f32 / 4095.0 } else { 0.5 }).collect();
    let mut bent = identity.clone();
    bent[100] = 0.5;
    // Without it, the linear stages are refused: the 8-bit chain's state and theirs are never set at once.
    assert!(commands::develop::set_develop_tone(&mut engine, &tone).is_err());
    assert!(commands::develop::set_develop_curves(&mut engine, &bent).is_err());
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    commands::develop::set_develop_tone(&mut engine, &tone).expect("tone");
    commands::develop::set_develop_curves(&mut engine, &bent).expect("curves");
    commands::develop::set_image_areas(&mut engine, &[0.0; 16]).expect("an area");
    commands::develop::set_image_area_overlay(&mut engine, 0);
    assert!(engine.develop.tone().is_some() && engine.develop.curves().is_some());
    assert_eq!(engine.develop.area_overlay, Some(0));
    // On again keeps them; off drops them with their textures.
    commands::develop::set_develop_working_space(&mut engine, true, 1).expect("again");
    assert!(engine.develop.tone().is_some() && engine.develop.curves().is_some());
    commands::develop::set_develop_working_space(&mut engine, false, 0).expect("off");
    assert!(engine.develop.tone().is_none() && engine.develop.curves().is_none());
    // A clear resets the rest at once.
    commands::develop::set_image_area_overlay(&mut engine, -1);
    assert_eq!(engine.develop.area_overlay, None);
    engine.clear_all_layers();
    assert!(engine.develop.areas.is_empty() && engine.develop.working_space.is_none() && engine.develop.raw.is_none());
    assert_no_gpu_errors();
}

#[test]
fn develop_params_are_set_whole_compared_with_what_is_held_and_render_as_the_setters_did() {
    use lopsy_core::develop_params::DevelopParams;
    let (w, h) = (STAGE_W, STAGE_H);
    let Some(mut engine) = engine(w, h) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, w, h, 1.0)).expect("layer");
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "art", w, h, 0, 0, w, h, &fringe_picture(w, h)).expect("pixels");
    let json = r#"{"tone":[0.5,10,0,20,0,0,0,0],"detail":[40,1,25,0,0,0,1],
        "curves":{"luminance":[{"x":0,"y":0},{"x":0.4,"y":0.55},{"x":1,"y":1}],"red":[{"x":0,"y":0},{"x":1,"y":1}],
        "green":[{"x":0,"y":0},{"x":1,"y":1}],"blue":[{"x":0,"y":0},{"x":1,"y":1}],"hueByHue":[{"x":0.2,"y":0.6},{"x":0.7,"y":0.45}]}}"#;
    let params = DevelopParams::parse(json).expect("params");
    // Without the working space the linear stages are refused, and nothing is set.
    assert!(commands::develop::set_develop_params(&mut engine, params.clone()).is_err());
    assert!(engine.develop.detail.is_none());
    // The stages both chains run are taken without it (the 8-bit fallback).
    let plain = DevelopParams::parse(r#"{"detail":[40,1,25,0,0,0,1],"finish":[-35,50,20,50,30,40,50,7,1]}"#).expect("plain");
    assert!(commands::develop::set_develop_params(&mut engine, plain.clone()).expect("without the working space"));
    assert!(engine.develop.detail.is_some() && engine.develop.finish.is_some());
    assert!(!commands::develop::set_develop_params(&mut engine, plain).expect("again"));
    assert!(commands::develop::set_develop_params(&mut engine, DevelopParams::default()).expect("off"));
    assert!(engine.develop.detail.is_none() && engine.develop.finish.is_none());
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    assert!(commands::develop::set_develop_params(&mut engine, params.clone()).expect("set"));
    let texture = engine.develop.curves().expect("curves").texture;
    let whole = now(compositor::composite_for_export_u16(&mut engine));
    // The same again changes nothing: no curves sampled or uploaded.
    assert!(!commands::develop::set_develop_params(&mut engine, params.clone()).expect("again"));
    assert_eq!(engine.develop.curves().map(|c| c.texture), Some(texture));
    // A refused stage leaves every stage as it was.
    assert!(DevelopParams::parse(r#"{"tone":[1,0,0,0,0,0,0,0],"detail":[1]}"#).is_err());
    // The setters' way, with the tables the engine sampled: the same picture.
    let tables = params.curves.as_ref().unwrap().tables().unwrap();
    commands::develop::set_develop_params(&mut engine, DevelopParams::default()).expect("off");
    assert!(engine.develop.tone().is_none() && engine.develop.curves().is_none() && engine.develop.detail.is_none());
    commands::develop::set_develop_tone(&mut engine, &[0.5, 10.0, 0.0, 20.0, 0.0, 0.0, 0.0, 0.0]).expect("tone");
    commands::develop::set_image_detail(&mut engine, &[40.0, 1.0, 25.0, 0.0, 0.0, 0.0, 1.0]).expect("detail");
    commands::develop::set_develop_curves(&mut engine, &tables).expect("curves");
    assert_eq!(now(compositor::composite_for_export_u16(&mut engine)), whole);
    // Curves set by tables are not taken for the same points: set whole again, they are sampled anew.
    assert!(commands::develop::set_develop_params(&mut engine, params).expect("whole"));
    assert_eq!(now(compositor::composite_for_export_u16(&mut engine)), whole);
    assert_no_gpu_errors();
}

#[test]
fn defringe_runs_before_tone_and_only_with_the_working_space() {
    let (w, h) = (STAGE_W, STAGE_H);
    let Some(mut engine) = engine(w, h) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, w, h, 1.0)).expect("layer");
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "art", w, h, 0, 0, w, h, &fringe_picture(w, h)).expect("pixels");
    let values = [100.0, 310.0, 60.0, 100.0, 150.0, 50.0, 1.0];
    // Without the working space it is refused, and changes nothing.
    let plain = now(compositor::composite_for_export_u16(&mut engine));
    assert!(commands::develop::set_develop_defringe(&mut engine, &values).is_err(), "no working space, no defringe");
    assert_eq!(now(compositor::composite_for_export_u16(&mut engine)), plain);
    commands::develop::clear_develop_defringe(&mut engine);
    // The layer is read as sRGB: the sky's edge is then stronger still, and
    // the purples stay purple.
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    // Defringe moves a fringe's colour at its own lightness, so the scene
    // statistics (luminance percentiles) need not see it: at this size none
    // of their seven ranks falls on one of the 1146 pixels it changes, and
    // they read the same with it. Auto's black and white mix reads the same
    // scene capture by its colours, which it does change.
    let without = now(commands::develop::read_auto_monochrome_mix(&mut engine));
    let none = now(compositor::composite_for_export_u16(&mut engine));
    commands::develop::set_develop_defringe(&mut engine, &values).expect("defringe");
    assert_ne!(now(compositor::composite_for_export_u16(&mut engine)), none, "it draws");
    assert_ne!(now(commands::develop::read_auto_monochrome_mix(&mut engine)), without, "the scene capture is taken after it");
    // Both amounts at 0: nothing runs, byte for byte.
    commands::develop::set_develop_defringe(&mut engine, &[0.0, 310.0, 60.0, 0.0, 150.0, 50.0, 1.0]).expect("zeros");
    assert!(engine.develop.defringe().is_none());
    assert_eq!(now(compositor::composite_for_export_u16(&mut engine)), none);
    assert_no_gpu_errors();
}

#[test]
fn noise_reduction_with_the_working_space_runs_before_tone_keeps_colours_outside_srgb_and_is_off_at_zero() {
    let (w, h) = (16u32, 8u32);
    let Some(mut engine) = engine(w, h) else { return };
    commands::layer::add_layer(&mut engine, &layer_json("art", 0, 0, w, h, 1.0)).expect("layer");
    commands::develop::set_develop_working_space(&mut engine, true, 1).expect("working space, Display P3");
    // A flat Display P3 green, outside sRGB: its red is below 0 in sRGB.
    let green: Vec<f32> = (0..w * h).flat_map(|_| [0.1f32, 0.8, 0.1, 1.0]).collect();
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "art", w, h, 0, 0, w, h, &green).expect("pixels");
    let plain = now(commands::develop::read_rendered_f32(&mut engine));
    commands::develop::set_image_detail(&mut engine, &[0.0, 1.0, 0.0, 80.0, 100.0, 50.0, 1.0]).expect("detail");
    let reduced = now(commands::develop::read_rendered_f32(&mut engine));
    // Within a half-float unit of the pixel's YCC scale, the precision the
    // levels hold its chroma at (its blue is a few hundredths, its chroma
    // nearly half), and one of the value itself, which the composite stores
    // after the stage adds what may be a tiny change.
    for (a, b) in plain.chunks_exact(4).zip(reduced.chunks_exact(4)) {
        let scale = ycc_scale(a);
        assert!(a.iter().zip(b).all(|(x, y)| (x - y).abs() <= (scale + x.abs()) / 1024.0), "a flat colour outside sRGB comes through: {a:?} -> {b:?}");
    }
    // It runs before the tone pass: the scene statistics see it.
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "art", w, h, 0, 0, w, h, &develop_test_picture(w, h)).expect("pixels");
    let with_nr = now(commands::develop::read_scene_statistics(&mut engine));
    commands::develop::clear_image_detail(&mut engine);
    let without = now(commands::develop::read_scene_statistics(&mut engine));
    assert_ne!(with_nr, without, "the scene statistics are taken after noise reduction");
    // Both sliders at 0 (keep detail set): nothing runs, byte for byte.
    let none = now(compositor::composite_for_export_u16(&mut engine));
    commands::develop::set_image_detail(&mut engine, &[0.0, 1.0, 0.0, 0.0, 0.0, 60.0, 1.0]).expect("zeros");
    assert_eq!(now(compositor::composite_for_export_u16(&mut engine)), none);
    commands::develop::set_image_detail(&mut engine, &[0.0, 1.0, 0.0, 0.0, 30.0, 60.0, 1.0]).expect("colour");
    assert_ne!(now(compositor::composite_for_export_u16(&mut engine)), none);
    assert_no_gpu_errors();
}

/// Textures the pool has lent out and not had back.
fn textures_in_use(engine: &EngineInner) -> usize {
    engine.texture_pool.live_entry_count() - engine.texture_pool.free_entry_count()
}

/// Curves of the wrong length or with a NaN are an error that leaves the
/// curves in effect, for the photo and for an area, and no texture is
/// lost from the pool.
#[test]
fn values_that_are_not_curves_leave_the_old_curves_in_place() {
    let Some(mut engine) = engine(16, 3) else { return };
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    let curves = curve_table(0.05, 0.55, 0.95).repeat(4);
    let baseline = textures_in_use(&engine);
    commands::develop::set_develop_curves(&mut engine, &curves).expect("curves");
    commands::develop::set_develop_area_curves(&mut engine, 0, &curves).expect("area curves");
    let before = textures_in_use(&engine);
    let photo = engine.develop.curves().expect("curves on").texture;
    let area = |e: &EngineInner| e.develop.area_layers[0].as_ref().and_then(|a| a.look_curves).map(|c| c.texture);
    let area_texture = area(&engine).expect("area curves on");
    let mut nan = curves.clone();
    nan[7] = f32::NAN;
    for bad in [&curves[..100], &nan[..]] {
        assert!(commands::develop::set_develop_curves(&mut engine, bad).is_err());
        assert!(commands::develop::set_develop_area_curves(&mut engine, 0, bad).is_err());
    }
    assert_eq!(textures_in_use(&engine), before, "no texture leaked");
    assert_eq!(engine.develop.curves().map(|c| c.texture), Some(photo), "the photo's curves stay");
    assert_eq!(area(&engine), Some(area_texture), "the area's curves stay");
    assert!(engine.texture_pool.get(photo).is_some() && engine.texture_pool.get(area_texture).is_some());
    // Turning both off gives both textures back: none was dropped held.
    commands::develop::clear_develop_curves(&mut engine);
    let identity = curve_table(0.0, 0.5, 1.0).repeat(4);
    commands::develop::set_develop_area_curves(&mut engine, 0, &identity).expect("area curves off");
    assert_eq!(textures_in_use(&engine), baseline, "every curves texture went back to the pool");
    assert_no_gpu_errors();
}

/// A grade with a balance exponent of 0 and a crossover width of 0 (or
/// below) draws finite values on the GPU, as the CPU reference does: both
/// are raised to `lopsy_core::look::MIN_GRADE_SHAPE` when parsed, for the
/// photo's look and an area's.
#[test]
fn a_zero_grade_exponent_or_width_draws_finite_values() {
    let Some(mut engine) = engine(16, 3) else { return };
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    let rendered = working_space_picture();
    let min = lopsy_core::look::MIN_GRADE_SHAPE;
    for (e, w) in [(0.0f32, 0.0f32), (-2.0, 0.2), (1.0, -0.3)] {
        let mut look = vec![0.0f32; 44];
        look[26] = 0.1; // shadows red
        look[36] = -0.05; // global red
        look[42] = e;
        look[43] = w;
        commands::develop::set_develop_look(&mut engine, &look).expect("look");
        let gpu = gpu_look(&mut engine, &rendered);
        assert!(gpu.iter().all(|v| v.is_finite()), "exponent {e}, width {w}: {gpu:?}");
        let g = engine.develop.look().and_then(|l| l.grading).expect("a grade");
        assert_eq!((g[16], g[17]), (e.max(min), w.max(min)));
        let mut area = vec![0.0f32; commands::develop::AREA_LOOK_LEN];
        let n = area.len();
        area[n - 18] = 0.1;
        area[n - 2] = e;
        area[n - 1] = w;
        commands::develop::set_develop_area_look(&mut engine, 0, &area).expect("area look");
        let ag = engine.develop.area_layers[0].as_ref().and_then(|a| a.look.as_ref()).and_then(|l| l.settings.grading).expect("an area grade");
        assert_eq!((ag[16], ag[17]), (e.max(min), w.max(min)));
    }
    assert_no_gpu_errors();
}

// ---------------------------------------------------------------------------
// Composed masks (`develop::masks`, `lopsy_core::mask`)
// ---------------------------------------------------------------------------
//
// The built mask texture is compared with `lopsy_core::mask` at every
// pixel. The GPU stores what it builds as half floats: each stroke's
// coverage (the atlas's alpha), each fold of a brush and the mask itself.
// The CPU side stores the same values at the same points, both ways a GPU
// may round them (its blend unit may truncate), and the test takes the
// rounding that matches; what is left is the GPU's own f32 maths (a square
// root, a division, a cube root through `pow`): at most a couple of
// half-float steps at the value.

use lopsy_core::mask::{self as cmask, strokes::Stroke};

/// The spacing of half floats at `v` (subnormal spacing below 2^-14).
fn half_step(v: f32) -> f32 {
    let a = v.abs().max(1.0 / 16384.0);
    2.0f32.powi(a.log2().floor() as i32 - 10)
}

/// `v` stored in a half-float texture with `rounding`.
fn stored(v: f32, rounding: HalfRounding) -> f32 {
    let mut x = [v];
    rounding.store(&mut x);
    x[0]
}

/// A brush as the GPU folds it: each stroke's coverage and each fold stored
/// as a half float with `rounding`.
fn brush_as_stored(strokes: &[Stroke], x: f32, y: f32, rounding: HalfRounding) -> f32 {
    strokes.iter().fold(0.0, |c, s| {
        let v = stored(cmask::strokes::coverage(s, x, y), rounding);
        stored(if s.erase { c * (1.0 - v) } else { v + c * (1.0 - v) }, rounding)
    })
}

/// `expected` for each way of rounding: the one `gpu` is nearest, which
/// [`assert_mask_matches`] then holds to.
fn rounded_as_gpu(gpu: &[f32], expected: impl Fn(HalfRounding) -> Vec<f32>) -> Vec<f32> {
    let worst = |e: &[f32]| gpu.iter().zip(e).map(|(g, e)| (g - e).abs() / half_step(*e)).fold(0.0f32, f32::max);
    let [a, b] = [HalfRounding::Nearest, HalfRounding::TowardZero].map(&expected);
    if worst(&a) <= worst(&b) { a } else { b }
}

/// One component's 12 floats.
fn component(kind: f32, op: f32, values: &[f32]) -> Vec<f32> {
    let mut c = vec![0.0; cmask::COMPONENT_STRIDE];
    c[0] = kind;
    c[1] = op;
    c[2..2 + values.len()].copy_from_slice(values);
    c
}

/// One stroke in the wire format.
fn wire_stroke(points: &[[f32; 3]], feather: f32, flow: f32, erase: bool) -> Vec<f32> {
    let mut v = vec![points.len() as f32, feather, flow, if erase { 1.0 } else { 0.0 }];
    v.extend(points.iter().flatten());
    v
}

/// Strokes over a 64 × 48 document: a soft wavy line, a hard tapered one
/// across it, a dot, an erase through the middle and a light stroke over
/// part of the erase.
fn test_strokes() -> Vec<f32> {
    let wave: Vec<[f32; 3]> = (0..40).map(|i| [2.0 + i as f32 * 1.5, 20.0 + 8.0 * (i as f32 * 0.3).sin(), 5.0]).collect();
    let mut run = wire_stroke(&wave, 0.6, 0.8, false);
    run.extend(wire_stroke(&[[10.0, 4.0, 9.0], [40.0, 40.0, 1.0]], 0.0, 1.0, false));
    run.extend(wire_stroke(&[[50.0, 10.0, 6.0]], 0.3, 0.6, false));
    run.extend(wire_stroke(&[[0.0, 22.0, 3.0], [64.0, 26.0, 3.0]], 0.5, 0.9, true));
    run.extend(wire_stroke(&[[30.0, 30.0, 7.0], [45.0, 22.0, 7.0]], 0.8, 0.35, false));
    run
}

/// A 64 × 48 picture of linear camera RGB: hues across, brightness down,
/// with a dark and a saturated band.
fn range_picture(w: u32, h: u32) -> Vec<f32> {
    (0..w * h)
        .flat_map(|i| {
            let (x, y) = (i % w, i / w);
            let hue = x as f32 / w as f32 * std::f32::consts::TAU;
            let level = 0.02 + 1.2 * (y as f32 / (h - 1) as f32).powi(2);
            let chroma = if y % 12 < 4 { 0.9 } else { 0.4 };
            let c = |k: f32| level * (1.0 + chroma * (hue + k).cos()).max(0.0) / (1.0 + chroma);
            [c(0.0), c(-2.1), c(2.1), 1.0]
        })
        .collect()
}

/// An engine whose document is `range_picture`, developed as a RAW photo
/// with the working space, the reference given in `setRawDevelop`'s JSON.
fn mask_engine(w: u32, h: u32) -> Option<EngineInner> {
    let mut engine = engine(w, h)?;
    commands::layer::add_layer(&mut engine, &layer_json("raw", 0, 0, w, h, 1.0)).expect("layer");
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "raw", w, h, 0, 0, w, h, &range_picture(w, h)).expect("pixels");
    let mut json: serde_json::Value = serde_json::to_value(develop_settings()).unwrap();
    json["referenceCamToRgb"] = serde_json::json!([1.6, -0.5, -0.1, -0.2, 1.4, -0.2, 0.0, -0.4, 1.4]);
    json["referenceExposureEv"] = serde_json::json!(0.6);
    commands::develop::set_raw_develop_json_whole(&mut engine, &json.to_string()).expect("develop");
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    Some(engine)
}

/// A composed area's 16 floats with exposure `ev`.
fn composed_area(ev: f32) -> Vec<f32> {
    let mut v = vec![0.0; lopsy_core::areas::STRIDE];
    v[0] = 2.0;
    v[2] = 1.0;
    v[9] = ev;
    v
}

/// Area `index`'s built mask, one value a pixel, after an export ran the chain.
fn built_mask(engine: &mut EngineInner, index: usize) -> Vec<f32> {
    now(compositor::composite_for_export_u16(engine));
    let texture = engine.develop.masks.texture(index / 4).expect("a mask texture");
    floats(engine, texture).chunks_exact(4).map(|p| p[index % 4]).collect()
}

/// The stage-1 composite, as the build reads it.
fn stage_one(engine: &mut EngineInner) -> Vec<f32> {
    compositor::composite_layers_only(engine).expect("layers");
    floats(engine, engine.composite_texture)
}

/// Every pixel of `gpu` within `steps` half-float steps of `expected` plus
/// `slack`, or the message names the first that is not.
fn assert_mask_matches(what: &str, gpu: &[f32], expected: &[f32], w: usize, steps: f32, slack: f32) {
    assert_eq!(gpu.len(), expected.len(), "{what}");
    let mut worst = 0.0f32;
    for (i, (&g, &e)) in gpu.iter().zip(expected).enumerate() {
        let off = (g - e).abs();
        worst = worst.max(off / half_step(e));
        assert!(off <= steps * half_step(e) + slack, "{what}: pixel ({}, {}) is {g}, the reference {e}", i % w, i / w);
    }
    eprintln!("{what}: worst {worst:.2} half-float steps");
}

#[test]
fn a_built_brush_mask_matches_its_cpu_reference() {
    let (w, h) = (64u32, 48u32);
    let Some(mut engine) = mask_engine(w, h) else { return };
    // In mask_b, channel 1: area 5.
    let mut areas = Vec::new();
    for i in 0..6 {
        areas.extend(if i == 5 { composed_area(0.5) } else { radial_area(10.0, 10.0, 5.0, 5.0, [0.0; 7]) });
    }
    commands::develop::set_image_areas(&mut engine, &areas).expect("areas");
    let run = test_strokes();
    let strokes = cmask::strokes::parse(&run).unwrap();
    commands::develop::set_image_area_mask(&mut engine, 5, &component(2.0, 0.0, &[0.0, strokes.len() as f32]), &run).expect("mask");
    let gpu = built_mask(&mut engine, 5);
    assert!(engine.develop.masks.texture(0).is_none(), "no composed area in 0..3, so no mask_a");
    let expected = rounded_as_gpu(&gpu, |r| {
        (0..w * h).map(|i| brush_as_stored(&strokes, (i % w) as f32 + 0.5, (i / w) as f32 + 0.5, r)).collect()
    });
    assert!(expected.iter().any(|&v| v > 0.9) && expected.iter().any(|&v| v > 0.0 && v < 0.5), "the strokes cover a range of values");
    // The coverage maths in f32 on both sides: a square root and a
    // division, within a couple of f32 units, under half a half step; a
    // value that lands on a rounding boundary may still go the other way:
    // 2 steps.
    assert_mask_matches("brush", &gpu, &expected, w as usize, 2.0, 0.0);
    assert_no_gpu_errors();
}

#[test]
fn built_range_masks_match_their_cpu_reference_alone_and_combined() {
    let (w, h) = (64u32, 48u32);
    let Some(mut engine) = mask_engine(w, h) else { return };
    let mut areas = composed_area(0.5);
    areas.extend(composed_area(-0.3));
    areas.extend(composed_area(0.2));
    commands::develop::set_image_areas(&mut engine, &areas).expect("areas");
    let red = cmask::reference(lopsy_core::working_space::apply(
        &lopsy_core::working_space::conversion(lopsy_core::working_space::Gamut::Srgb, lopsy_core::working_space::Gamut::Rec2020),
        [0.6, 0.1, 0.05],
    ));
    let brightness = component(3.0, 0.0, &[0.45, 0.8, 0.12]);
    let colour = component(4.0, 0.0, &[red[1], red[2], 0.08, 0.1]);
    let run = test_strokes();
    let strokes = cmask::strokes::parse(&run).unwrap();
    // Brush, then intersect a brightness range, then subtract a linear gradient.
    let combined = [
        component(2.0, 0.0, &[0.0, strokes.len() as f32]),
        component(3.0, 2.0, &[0.3, 1.0, 0.2]),
        component(0.0, 1.0, &[60.0, 0.0, 30.0, 0.0]),
    ]
    .concat();
    commands::develop::set_image_area_mask(&mut engine, 0, &brightness, &[]).expect("brightness");
    commands::develop::set_image_area_mask(&mut engine, 1, &colour, &[]).expect("colour");
    commands::develop::set_image_area_mask(&mut engine, 2, &combined, &run).expect("combined");
    let gpu: Vec<Vec<f32>> = (0..3).map(|i| built_mask(&mut engine, i)).collect();
    let decode = lopsy_engine::develop::masks::reference_decode(&engine);
    assert!(decode.gain > 1.5 && decode.matrix[0] != 0.0, "the JSON's reference: 0.6 EV, its own matrix");
    let composite = stage_one(&mut engine);
    let lab: Vec<[f32; 3]> = composite.chunks_exact(4).map(|p| cmask::reference(decode.apply([p[0], p[1], p[2]]))).collect();
    let b = rounded_as_gpu(&gpu[0], |r| lab.iter().map(|l| stored(cmask::brightness_value(0.45, 0.8, 0.12, l[0]), r)).collect());
    let c = rounded_as_gpu(&gpu[1], |r| lab.iter().map(|l| stored(cmask::color_value(red[1], red[2], 0.08, 0.1, [l[1], l[2]]), r)).collect());
    let all = rounded_as_gpu(&gpu[2], |r| {
        (0..(w * h) as usize)
            .map(|i| {
                let (x, y) = ((i as u32 % w) as f32 + 0.5, (i as u32 / w) as f32 + 0.5);
                let m = brush_as_stored(&strokes, x, y, r);
                let m = cmask::combine(cmask::Op::Intersect, m, cmask::brightness_value(0.3, 1.0, 0.2, lab[i][0]));
                stored(cmask::combine(cmask::Op::Subtract, m, lopsy_core::areas::linear_value([60.0, 0.0], [30.0, 0.0], x, y)), r)
            })
            .collect()
    });
    for (name, values) in [("brightness", &b), ("colour", &c)] {
        assert!(values.iter().any(|&v| v == 1.0) && values.iter().any(|&v| v == 0.0), "{name} selects some pixels and not others");
    }
    // The reference's cube root is `pow` on the GPU, a few f32 units off,
    // and a range's edge multiplies that by up to 1.5 / softness (12.5 at
    // the narrowest edge here): 2e-5 on top of the stored value's 2 steps.
    assert_mask_matches("brightness", &gpu[0], &b, w as usize, 2.0, 2e-5);
    assert_mask_matches("colour", &gpu[1], &c, w as usize, 2.0, 2e-5);
    assert_mask_matches("brush ∩ brightness − linear", &gpu[2], &all, w as usize, 2.0, 2e-5);
    assert_no_gpu_errors();
}

/// A brush painted a stroke at a time, as a pointer drag sends it (the last
/// stroke growing, then a new one), rasters only what each step appended
/// (`develop::masks`, `raster_brushes`) and builds what the same strokes
/// built at once do.
#[test]
fn a_brush_painted_stroke_by_stroke_matches_its_cpu_reference_at_every_step() {
    let (w, h) = (64u32, 48u32);
    let Some(mut engine) = mask_engine(w, h) else { return };
    let mut areas = Vec::new();
    for i in 0..6 {
        areas.extend(if i == 5 { composed_area(0.5) } else { radial_area(10.0, 10.0, 5.0, 5.0, [0.0; 7]) });
    }
    commands::develop::set_image_areas(&mut engine, &areas).expect("areas");
    let wave: Vec<[f32; 3]> = (0..40).map(|i| [2.0 + i as f32 * 1.5, 20.0 + 8.0 * (i as f32 * 0.3).sin(), 5.0]).collect();
    let line = wire_stroke(&[[10.0, 4.0, 9.0], [40.0, 40.0, 1.0]], 0.0, 1.0, false);
    let dot = wire_stroke(&[[50.0, 10.0, 6.0]], 0.3, 0.6, false);
    let erase_start = wire_stroke(&[[0.0, 22.0, 3.0]], 0.5, 0.9, true);
    let erase = wire_stroke(&[[0.0, 22.0, 3.0], [64.0, 26.0, 3.0]], 0.5, 0.9, true);
    let light = wire_stroke(&[[30.0, 30.0, 7.0], [45.0, 22.0, 7.0]], 0.8, 0.35, false);
    let (wave_start, wave) = (wire_stroke(&wave[..10], 0.6, 0.8, false), wire_stroke(&wave, 0.6, 0.8, false));
    let steps: [Vec<&[f32]>; 6] = [
        vec![&wave_start],
        vec![&wave, &line],
        vec![&wave, &line, &dot],
        vec![&wave, &line, &dot, &erase_start],
        vec![&wave, &line, &dot, &erase],
        vec![&wave, &line, &dot, &erase, &light],
    ];
    for (step, wires) in steps.iter().enumerate() {
        let run = wires.concat();
        let strokes = cmask::strokes::parse(&run).unwrap();
        commands::develop::set_image_area_mask(&mut engine, 5, &component(2.0, 0.0, &[0.0, strokes.len() as f32]), &run).expect("mask");
        let gpu = built_mask(&mut engine, 5);
        let expected = rounded_as_gpu(&gpu, |r| {
            (0..w * h).map(|i| brush_as_stored(&strokes, (i % w) as f32 + 0.5, (i / w) as f32 + 0.5, r)).collect()
        });
        assert_mask_matches(&format!("brush, step {step}"), &gpu, &expected, w as usize, 2.0, 0.0);
    }
    assert_eq!(engine.texture_pool.misuse_count(), 0);
    assert_no_gpu_errors();
}

#[test]
fn smoothed_ranges_and_strokes_that_follow_edges_match_their_cpu_reference() {
    let (w, h) = (64u32, 48u32);
    let Some(mut engine) = mask_engine(w, h) else { return };
    let mut areas = composed_area(0.5);
    areas.extend(composed_area(-0.3));
    areas.extend(composed_area(0.2));
    commands::develop::set_image_areas(&mut engine, &areas).expect("areas");
    // A brightness range smoothed over 2.5 px; a colour range over 1.2 px
    // intersected with it (two slots); a brush whose strokes follow edges.
    let brightness = component(3.0, 0.0, &[0.45, 0.8, 0.06, 0.0, 0.0, 0.0, 2.5, 0.08]);
    let both = [brightness.clone(), component(4.0, 2.0, &[0.05, 0.02, 0.06, 0.05, 0.0, 0.0, 1.2, 0.15])].concat();
    let mut run = vec![3.0, 0.2, 1.0, 2.0, 8.0, 10.0, 9.0, 30.0, 18.0, 9.0, 56.0, 12.0, 9.0];
    run.extend([1.0, 0.0, 0.8, 3.0, 30.0, 30.0, 12.0]);
    let brush = component(2.0, 0.0, &[0.0, 2.0]);
    commands::develop::set_image_area_mask(&mut engine, 0, &brightness, &[]).expect("brightness");
    commands::develop::set_image_area_mask(&mut engine, 1, &both, &[]).expect("both");
    commands::develop::set_image_area_mask(&mut engine, 2, &brush, &run).expect("brush");
    assert_eq!(lopsy_engine::develop::masks::reach(&engine), 14, "the erasing stroke's radius 12 and two pixels");
    let gpu: Vec<Vec<f32>> = (0..3).map(|i| built_mask(&mut engine, i)).collect();
    let decode = lopsy_engine::develop::masks::reference_decode(&engine);
    let composite = stage_one(&mut engine);
    let picture = cmask::ReferencePicture::from_rgba(&composite, w as usize, h as usize, (0, 0), &decode);
    let expected = |components: &[f32], strokes: &[f32]| cmask::parse(components, strokes).unwrap().render(&picture);
    let (b, c, s) = (expected(&brightness, &[]), expected(&both, &[]), expected(&brush, &run));
    assert!(b.iter().any(|&v| v > 0.9) && b.iter().any(|&v| v < 0.1), "the range takes some pixels and not others");
    assert!(s.iter().any(|&v| v == 1.0) && s.iter().any(|&v| v == 0.0), "the brush stops somewhere under its radius");
    // The GPU keeps the guide (a and b plus 0.5) and the first pass in half
    // floats: a weight's distance is off by up to 5e-4 and a first pass by
    // half a step, which the second pass averages; 0.004 covers both. A
    // stroke's likeness falls over 0.06 of distance, so the guide's 5e-4
    // moves a pixel on that slope by up to 0.0125; most are 0 or 1.
    assert_mask_matches("smoothed brightness", &gpu[0], &b, w as usize, 2.0, 0.004);
    assert_mask_matches("smoothed brightness ∩ smoothed colour", &gpu[1], &c, w as usize, 2.0, 0.006);
    assert_mask_matches("strokes that follow edges", &gpu[2], &s, w as usize, 2.0, 0.0125);
    // Nothing is held once no mask reads a neighbourhood.
    commands::develop::set_image_area_mask(&mut engine, 0, &component(3.0, 0.0, &[0.45, 0.8, 0.06]), &[]).expect("unsmoothed");
    commands::develop::clear_image_area_mask(&mut engine, 1);
    commands::develop::clear_image_area_mask(&mut engine, 2);
    assert_eq!(lopsy_engine::develop::masks::reach(&engine), 0);
    let _ = built_mask(&mut engine, 0);
    assert_no_gpu_errors();
}

/// An engine whose document is `range_picture` as an sRGB photo that is
/// not RAW, with the working space: no profile curve after the tone sliders.
fn plain_engine(w: u32, h: u32) -> Option<EngineInner> {
    let mut engine = engine(w, h)?;
    commands::layer::add_layer(&mut engine, &layer_json("photo", 0, 0, w, h, 1.0)).expect("layer");
    let picture: Vec<f32> = range_picture(w, h).iter().map(|v| v.min(1.0)).collect();
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "photo", w, h, 0, 0, w, h, &picture).expect("pixels");
    commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    Some(engine)
}

/// The live frame's rendered image (linear Rec. 2020 before the output
/// step) of `make`'s engine with `areas` and, for a composed area at
/// `index`, `mask`.
fn rendered_with(
    make: fn(u32, u32) -> Option<EngineInner>,
    areas: &[f32],
    mask: Option<(u32, Vec<f32>)>,
    set: &dyn Fn(&mut EngineInner),
) -> Option<Vec<f32>> {
    let mut engine = make(64, 48)?;
    commands::develop::set_image_areas(&mut engine, areas).expect("areas");
    if let Some((index, components)) = mask {
        commands::develop::set_image_area_mask(&mut engine, index, &components, &[]).expect("mask");
    }
    set(&mut engine);
    let out = now(commands::develop::read_rendered_f32(&mut engine));
    assert_no_gpu_errors();
    Some(out)
}

/// The 16-bit export of `make`'s engine with `areas` and, for a composed
/// area at `index`, `mask`.
fn export_with(
    make: fn(u32, u32) -> Option<EngineInner>,
    areas: &[f32],
    mask: Option<(u32, Vec<f32>)>,
    set: &dyn Fn(&mut EngineInner),
) -> Option<Vec<u16>> {
    let mut engine = make(64, 48)?;
    commands::develop::set_image_areas(&mut engine, areas).expect("areas");
    if let Some((index, components)) = mask {
        commands::develop::set_image_area_mask(&mut engine, index, &components, &[]).expect("mask");
    }
    set(&mut engine);
    let out = now(compositor::composite_for_export_u16(&mut engine));
    assert_no_gpu_errors();
    Some(out)
}

#[test]
fn a_composed_radial_renders_as_the_radial_area_through_every_consumer() {
    // The radial's floats, and the same as a composed mask's one component.
    let geometry = [30.0f32, 22.0, 20.0, 12.0, 0.5, 0.6];
    let radial = |sliders: [f32; 7]| {
        let mut v = radial_area(geometry[0], geometry[1], geometry[2], geometry[3], sliders);
        v[7] = geometry[4];
        v[8] = geometry[5];
        v[1] = 1.0; // inverted, at
        v[2] = 0.8; // most of its amount
        v
    };
    let composed = |sliders: [f32; 7]| {
        let mut v = radial(sliders);
        v[0] = 2.0;
        v[3..9].copy_from_slice(&[0.0; 6]);
        v
    };
    let component = component(1.0, 0.0, &geometry);
    let mut layer_look = [0.0f32; commands::develop::AREA_LOOK_LEN];
    for k in 0..8 {
        layer_look[3 + k * 3 + 1] = 50.0;
    }
    layer_look[27 + 12] = 0.1;
    let cases: [(&str, [f32; 7], &dyn Fn(&mut EngineInner)); 3] = [
        // Exposure, contrast and white balance in the tone pass.
        ("tone pass", [1.0, 30.0, 0.0, 0.0, 40.0, 0.0, 0.0], &|_| {}),
        // Saturation in the look pass (and nothing in the tone pass's sliders).
        ("look pass", [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -60.0], &|_| {}),
        // The area's layer: Color by hue and a grade, laid through the mask.
        ("area layer", [0.0; 7], &|e| commands::develop::set_develop_area_look(e, 0, &layer_look).expect("area look")),
    ];
    for (name, sliders, set) in cases {
        let Some(analytic) = rendered_with(plain_engine, &radial(sliders), None, set) else { return };
        let built = rendered_with(plain_engine, &composed(sliders), Some((0, component.clone())), set).expect("an engine");
        // In half-float steps at the pixel's brightest channel: the layer's
        // mix moves a channel by the mask's error times (adjusted − photo),
        // a share of the pixel's brightness, not of that channel's own value
        // (which a hue shift can take near 0).
        let worst = analytic
            .chunks_exact(4)
            .zip(built.chunks_exact(4))
            .map(|(a, b)| {
                let step = half_step(a[..3].iter().chain(&b[..3]).fold(0.0f32, |m, v| m.max(v.abs())));
                (0..4).map(|k| (a[k] - b[k]).abs() / step).fold(0.0f32, f32::max)
            })
            .fold(0.0f32, f32::max);
        let differing = analytic.iter().zip(&built).filter(|(a, b)| a != b).count();
        eprintln!("{name}: {differing} of {} values differ, the largest by {worst:.2} half-float steps", analytic.len());
        // Compared before the output step, whose Rec. 2020 to sRGB matrix
        // cancels channels and would stretch a step tenfold in a saturated
        // colour. The built mask is the radial's value stored as a half
        // float, off by at most a step (2^-11 from 0.5 to 1: the GPU may
        // truncate). On a photo that is not RAW (no profile curve to steepen
        // it) each consumer is linear in the mask (or 2^(m · EV)), so a value
        // moves by at most about ln 2 · 2^-11 of itself, under one half-float
        // step, and may tip over the rounding of the store after the pass it
        // acts in: 2 steps, and only where the mask's rounding moved it.
        assert!(worst <= 2.0, "{name}: the composed radial differs from the analytic one by {worst} half-float steps");
        assert!(differing * 10 < analytic.len(), "{name}: only where the mask's rounding tips a value");
    }
}

#[test]
fn composed_masks_set_and_then_cleared_render_as_if_never_set() {
    let analytic = radial_area(30.0, 22.0, 20.0, 12.0, [0.6, 20.0, -30.0, 25.0, 30.0, -10.0, 15.0]);
    let Some(mut never_engine) = mask_engine(64, 48) else { return };
    commands::develop::set_image_areas(&mut never_engine, &analytic).expect("areas");
    let never = now(compositor::composite_for_export_u16(&mut never_engine));
    now(compositor::composite_for_export_u16(&mut never_engine));
    // What an engine that never had a composed mask holds, in use and free.
    let pool = |e: &EngineInner| (e.texture_pool.live_entry_count(), e.texture_pool.free_entry_count());
    let (never_live, never_free) = pool(&never_engine);
    let holds_no_more = |e: &EngineInner, when: &str| {
        let (live, free) = pool(e);
        assert!(live <= never_live && free <= never_free, "{when}: {live} textures ({free} free), against {never_live} ({never_free} free) never having had masks");
    };
    let mut engine = mask_engine(64, 48).expect("an engine");
    let baseline = textures_in_use(&engine);
    let run = test_strokes();
    let mut both = analytic.clone();
    both.extend(composed_area(1.0));
    commands::develop::set_image_areas(&mut engine, &both).expect("areas");
    let mask = [component(2.0, 0.0, &[0.0, 5.0]), component(3.0, 0.0, &[0.2, 0.9, 0.1])].concat();
    commands::develop::set_image_area_mask(&mut engine, 1, &mask, &run).expect("mask");
    let with = now(compositor::composite_for_export_u16(&mut engine));
    assert_ne!(with, never, "the composed area does something");
    // The composed area goes, its mask stays set: the texture goes back.
    commands::develop::set_image_areas(&mut engine, &analytic).expect("areas");
    assert_eq!(now(compositor::composite_for_export_u16(&mut engine)), never);
    assert!(engine.develop.masks.texture(0).is_none());
    assert_eq!(textures_in_use(&engine), baseline, "the mask textures are given up");
    holds_no_more(&engine, "the composed area gone");
    // Back, then the mask cleared: the area is 0, as one never given a mask.
    commands::develop::set_image_areas(&mut engine, &both).expect("areas");
    commands::develop::clear_image_area_mask(&mut engine, 1);
    let cleared = now(compositor::composite_for_export_u16(&mut engine));
    let mut no_mask = mask_engine(64, 48).expect("an engine");
    commands::develop::set_image_areas(&mut no_mask, &both).expect("areas");
    assert_eq!(cleared, now(compositor::composite_for_export_u16(&mut no_mask)));
    // And every area cleared.
    commands::develop::set_image_area_mask(&mut engine, 1, &mask, &run).expect("mask");
    now(compositor::composite_for_export_u16(&mut engine));
    commands::develop::clear_image_areas(&mut engine);
    assert_eq!(textures_in_use(&engine), baseline);
    holds_no_more(&engine, "every area cleared");
    assert!(engine.develop.masks.get(1).is_none());
    commands::develop::set_image_areas(&mut engine, &analytic).expect("areas");
    assert_eq!(now(compositor::composite_for_export_u16(&mut engine)), never);
    holds_no_more(&engine, "rendered again with no composed area");
    assert_no_gpu_errors();
}

#[test]
fn a_built_mask_is_kept_until_its_mask_changes() {
    let Some(mut engine) = mask_engine(64, 48) else { return };
    let mut areas = composed_area(0.5);
    areas.extend(composed_area(0.5));
    commands::develop::set_image_areas(&mut engine, &areas).expect("areas");
    let run = test_strokes();
    let brush = component(2.0, 0.0, &[0.0, 5.0]);
    commands::develop::set_image_area_mask(&mut engine, 0, &brush, &run).expect("brush");
    commands::develop::set_image_area_mask(&mut engine, 1, &component(3.0, 0.0, &[0.3, 0.9, 0.1]), &[]).expect("range");
    let first = built_mask(&mut engine, 0);
    // Mark the texture: a channel that is rebuilt loses the mark.
    mark_masks(&mut engine);
    commands::develop::set_develop_tone(&mut engine, &[0.4, 10.0, 0.0, 20.0, 0.0, 0.0, 0.0, 0.0]).expect("a slider");
    assert!(is_marked(&built_mask(&mut engine, 0)), "a slider that moves no mask keeps the brush");
    // The same blocks again change nothing; new ones build.
    commands::develop::set_image_area_mask(&mut engine, 0, &brush, &run).expect("brush");
    assert!(is_marked(&built_mask(&mut engine, 0)));
    commands::develop::set_image_area_mask(&mut engine, 0, &component(2.0, 0.0, &[0.0, 4.0]), &run).expect("fewer strokes");
    let fewer = built_mask(&mut engine, 0);
    assert!(fewer.iter().all(|&v| v != 0.25) && fewer != first);
    assert_no_gpu_errors();
}

/// Mark the texture of areas 0..3: a channel built again loses the mark.
fn mark_masks(engine: &mut EngineInner) {
    let texture = engine.develop.masks.texture(0).expect("mask_a");
    assert!(engine.gpu().clear(texture, [0.25; 4]));
}

/// Whether a channel still holds [`mark_masks`]' mark.
fn is_marked(values: &[f32]) -> bool {
    values.iter().all(|&v| v == 0.25)
}

/// Composed areas 0 (a brightness range), 1 (a brush, which reads no
/// pixels) and 2 (a brush intersected with a brightness range, so the
/// rebuild rasters the strokes too).
fn set_range_masks(engine: &mut EngineInner) {
    let mut areas = composed_area(0.5);
    areas.extend(composed_area(0.5));
    areas.extend(composed_area(-0.3));
    commands::develop::set_image_areas(engine, &areas).expect("areas");
    let run = test_strokes();
    commands::develop::set_image_area_mask(engine, 0, &component(3.0, 0.0, &[0.3, 0.9, 0.1]), &[]).expect("range");
    commands::develop::set_image_area_mask(engine, 1, &component(2.0, 0.0, &[0.0, 5.0]), &run).expect("brush");
    let both = [component(2.0, 0.0, &[0.0, 5.0]), component(3.0, 2.0, &[0.2, 0.7, 0.1])].concat();
    commands::develop::set_image_area_mask(engine, 2, &both, &run).expect("brush ∩ range");
}

/// The areas `set_range_masks` sets that have a range.
const RANGED: [usize; 2] = [0, 2];

#[test]
fn a_range_mask_is_kept_while_nothing_stage_one_is_made_of_changes() {
    let Some(mut engine) = mask_engine(64, 48) else { return };
    set_range_masks(&mut engine);
    let built: Vec<Vec<f32>> = (0..3).map(|i| built_mask(&mut engine, i)).collect();
    assert!(RANGED.iter().all(|&i| !is_marked(&built[i]) && built[i].iter().any(|&v| v > 0.5)), "the ranges select something");
    mark_masks(&mut engine);
    let kept = |engine: &mut EngineInner, what: &str| {
        for i in 0..3 {
            assert!(is_marked(&built_mask(engine, i)), "{what}: area {i}'s mask is kept");
        }
    };
    kept(&mut engine, "another export");
    engine.needs_recomposite = true;
    compositor::render(&mut engine);
    kept(&mut engine, "a live frame");
    commands::develop::set_develop_tone(&mut engine, &[0.4, 10.0, 0.0, 20.0, -30.0, 15.0, 0.0, 0.0]).expect("tone");
    kept(&mut engine, "the tone sliders");
    let mut look = vec![0.0f32; 44];
    look[0] = 40.0;
    look[1] = -20.0;
    look[5] = 60.0;
    commands::develop::set_develop_look(&mut engine, &look).expect("look");
    kept(&mut engine, "the colour sliders");
    let mut areas = composed_area(1.5);
    areas.extend(composed_area(-1.0));
    areas.extend(composed_area(0.7));
    commands::develop::set_image_areas(&mut engine, &areas).expect("areas");
    kept(&mut engine, "the masks' own sliders");
    let mut layer_look = [0.0f32; commands::develop::AREA_LOOK_LEN];
    layer_look[0] = 30.0;
    layer_look[3 + 1] = 50.0;
    commands::develop::set_develop_area_look(&mut engine, 0, &layer_look).expect("area look");
    kept(&mut engine, "a mask's layer");
    // The same pixels again are new pixels as far as the engine knows: the
    // ranges are measured again, the same, and the brush is kept.
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "raw", 64, 48, 0, 0, 64, 48, &range_picture(64, 48)).expect("pixels");
    for i in RANGED {
        assert_eq!(built_mask(&mut engine, i), built[i], "area {i} measured again on the same pixels");
    }
    assert!(is_marked(&built_mask(&mut engine, 1)), "a brush reads no pixels");
    assert_no_gpu_errors();
}

/// One change to something stage 1 or the reference decode is made of.
struct StageOneChange {
    what: &'static str,
    make: fn(u32, u32) -> Option<EngineInner>,
    /// Done before the masks are set and first built.
    setup: fn(&mut EngineInner),
    change: fn(&mut EngineInner),
    /// Whether the change leaves the mask texture and the region alone, so
    /// a mask without a range is kept.
    keeps_brush: bool,
}

/// `range_picture` with each channel times `k`.
fn scaled_picture(w: u32, h: u32, k: f32) -> Vec<f32> {
    range_picture(w, h).chunks_exact(4).flat_map(|p| [p[0] * k, p[1] * k, p[2] * k, 1.0]).collect()
}

/// `setRawDevelop`'s JSON for `develop_settings`, with `edit` made to it.
fn set_raw(engine: &mut EngineInner, edit: impl FnOnce(&mut serde_json::Value)) {
    let mut json = serde_json::to_value(develop_settings()).unwrap();
    edit(&mut json);
    commands::develop::set_raw_develop_json_whole(engine, &json.to_string()).expect("develop");
}

/// A layer "over" at (10, 6), 30 × 20, of half-transparent colours.
fn add_over(engine: &mut EngineInner) {
    commands::layer::add_layer(engine, &layer_json("over", 10, 6, 30, 20, 0.8)).expect("layer");
    let pixels: Vec<f32> = scaled_picture(30, 20, 0.5).chunks_exact(4).flat_map(|p| [p[2], p[0], p[1], 0.6]).collect();
    commands::layer::upload_layer_pixels_f32_rect(engine, "over", 30, 20, 0, 0, 30, 20, &pixels).expect("pixels");
}

/// `LensSettings` JSON for the 64 × 48 photo, unturned, with the manual
/// distortion and vignetting sliders (the lens frame its centre and
/// half-diagonal, as the app makes it without file data).
fn lens_json(distortion: f32, vignetting: f32) -> String {
    format!(
        r#"{{"toSource":[1,0,0,0,1,0,0,0,1],"toLens":[0.025,0,-0.8,0,0.025,-0.6],"fromLens":[40,0,32,0,40,24],"sourceSize":[64,48],
           "warp":null,"falloff":null,"gainMap":null,"distortion":{distortion},"vignetting":{vignetting},"fringes":0,"encoded":false}}"#
    )
}

/// The photo's layer re-rendered through the open session: the lens pass
/// with these sliders, into the framed rectangle.
fn composite_lens(engine: &mut EngineInner, distortion: f32, vignetting: f32) {
    commands::layer::prepare_layer_transform_target(engine, "raw", 0, 0, 64, 48).expect("target");
    commands::layer::composite_layer_transform_lens(engine, &lens_json(distortion, vignetting), 0, 0, &[]).expect("lens");
}

/// The photo's layer re-rendered through the open session, turned by
/// `degrees` about its centre, into the framed rectangle.
fn composite_turned(engine: &mut EngineInner, degrees: f32) {
    let (s, c) = (-degrees.to_radians()).sin_cos();
    commands::layer::prepare_layer_transform_target(engine, "raw", 0, 0, 64, 48).expect("target");
    commands::layer::composite_layer_transform_affine(engine, &[c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0], 32.0, 24.0, 32.0, 24.0).expect("turn");
}

/// A whole transform session as Photonamous runs one: begun, the layer
/// re-rendered by `render`, ended.
fn transform_session(engine: &mut EngineInner, render: impl FnOnce(&mut EngineInner)) {
    commands::layer::begin_layer_transform(engine, "raw", 0, 0, 64, 48).expect("begin");
    render(engine);
    commands::layer::drop_float(engine);
}

fn stage_one_changes() -> Vec<StageOneChange> {
    let none: fn(&mut EngineInner) = |_| {};
    let change = |what, change: fn(&mut EngineInner)| StageOneChange { what, make: mask_engine, setup: none, change, keeps_brush: true };
    vec![
        change("new pixels (uploadLayerPixelsF32Rect)", |e| {
            commands::layer::upload_layer_pixels_f32_rect(e, "raw", 64, 48, 0, 0, 64, 48, &scaled_picture(64, 48, 0.6)).expect("pixels");
        }),
        change("new pixels in a band of the layer (uploadLayerPixelsF32Rect)", |e| {
            let band: Vec<f32> = scaled_picture(64, 48, 1.8)[10 * 64 * 4..20 * 64 * 4].to_vec();
            commands::layer::upload_layer_pixels_f32_rect(e, "raw", 64, 48, 0, 10, 64, 10, &band).expect("band");
        }),
        change("new half-float pixels in a band of the layer (uploadLayerPixelsF16Rect)", |e| {
            let band: Vec<u16> = scaled_picture(64, 48, 1.3)[10 * 64 * 4..20 * 64 * 4].iter().map(|&v| lopsy_core::half::f32_to_f16(v)).collect();
            commands::decode::upload_layer_pixels_f16_rect(e, "raw", 64, 48, 0, 10, 64, 10, &band).expect("band");
        }),
        change("new pixels through a window (uploadLayerPixelsF32Window)", |e| {
            let band = scaled_picture(80, 12, 0.4);
            commands::layer::upload_layer_pixels_f32_window(e, "raw", 0, 0, 64, 48, -8, 20, 80, 12, &band).expect("window");
        }),
        change("a compressed blob (uploadLayerPixelsCompressedU16)", |e| {
            add_over(e);
            commands::layer::upload_layer_pixels_f32_rect(e, "over", 64, 48, 0, 0, 64, 48, &scaled_picture(64, 48, 0.3)).expect("pixels");
            let blob = now(commands::layer::read_layer_pixels_lz4_u16(e, "over"));
            commands::layer::remove_layer(e, "over");
            commands::layer::upload_layer_pixels_compressed_u16(e, "raw", &blob).expect("blob");
        }),
        change("a decoded PNG (decodeAndUploadImage)", |e| {
            let pixels: Vec<u16> = scaled_picture(64, 48, 0.7).iter().map(|v| (v.min(1.0) * 65535.0) as u16).collect();
            let png = lopsy_core::export::encode_png_16(&pixels, 64, 48, lopsy_core::color::ColorSpace::Srgb).expect("png");
            assert_eq!(commands::layer::decode_and_upload_image(e, "raw", &png), Ok(vec![64, 48]));
        }),
        change("8-bit pixels (uploadLayerPixels)", |e| {
            let pixels: Vec<u8> = scaled_picture(64, 48, 0.8).iter().map(|v| (v.min(1.0) * 255.0) as u8).collect();
            commands::layer::upload_layer_pixels(e, "raw", &pixels, 64, 48, 0, 0).expect("pixels");
        }),
        change("the layer moved", |e| commands::layer::update_layer(e, &layer_json("raw", 6, -4, 64, 48, 1.0)).expect("move")),
        change("the layer's size", |e| {
            commands::layer::upload_layer_pixels_f32_rect(e, "raw", 40, 30, 0, 0, 40, 30, &range_picture(40, 30)).expect("pixels");
            commands::layer::update_layer(e, &layer_json("raw", 0, 0, 40, 30, 1.0)).expect("size");
        }),
        change("the layer flipped (flipLayer)", |e| commands::layer::flip_layer(e, "raw", true).expect("flip")),
        change("the layer turned (rotateLayer90)", |e| commands::layer::rotate_layer_90(e, "raw", true).expect("turn")),
        change("the layer's opacity", |e| commands::layer::update_layer(e, &layer_json("raw", 0, 0, 64, 48, 0.4)).expect("opacity")),
        change("the layer hidden", |e| {
            let json = layer_json("raw", 0, 0, 64, 48, 1.0).replace(r#""visible":true"#, r#""visible":false"#);
            commands::layer::update_layer(e, &json).expect("hidden");
        }),
        change("a layer mask (uploadLayerMask)", |e| {
            let mask: Vec<u8> = (0..64 * 48).map(|i| ((i % 64) * 4) as u8).collect();
            commands::layer::upload_layer_mask(e, "raw", &mask, 64, 48);
            let json = layer_json("raw", 0, 0, 64, 48, 1.0)
                .replace(r#""mask":null"#, r#""mask":{"enabled":true,"linked":true,"width":64,"height":48}"#);
            commands::layer::update_layer(e, &json).expect("mask on");
        }),
        StageOneChange {
            what: "the layer resampled through the lens pass with other settings",
            setup: |e| transform_session(e, |e| composite_lens(e, 25.0, 0.0)),
            change: |e| transform_session(e, |e| composite_lens(e, -30.0, 40.0)),
            ..change("", none)
        },
        change("the layer straightened", |e| transform_session(e, |e| composite_turned(e, 4.0))),
        change("a layer added", add_over),
        StageOneChange { what: "a layer removed", setup: add_over, change: |e| commands::layer::remove_layer(e, "over"), ..change("", none) },
        StageOneChange {
            what: "the layers reordered",
            setup: add_over,
            change: |e| commands::layer::set_layer_order(e, r#"["over","raw"]"#).expect("order"),
            ..change("", none)
        },
        StageOneChange {
            what: "the background",
            // Moved, so the background shows.
            setup: |e| commands::layer::update_layer(e, &layer_json("raw", 12, 8, 64, 48, 1.0)).expect("move"),
            change: |e| e.set_background_color(0.2, 0.5, 0.9, 1.0).expect("background"),
            ..change("", none)
        },
        StageOneChange { what: "the document resized", change: |e| e.set_document_size(56, 40).expect("size"), keeps_brush: false, ..change("", none) },
        StageOneChange {
            what: "a region set",
            change: |e| commands::develop::set_document_region(e, 8, 4, 128, 96).expect("region"),
            keeps_brush: false,
            ..change("", none)
        },
        StageOneChange {
            what: "a region cleared",
            setup: |e| commands::develop::set_document_region(e, 8, 4, 128, 96).expect("region"),
            change: commands::develop::clear_document_region,
            keeps_brush: false,
            ..change("", none)
        },
        change("referenceCamToRgb", |e| {
            set_raw(e, |j| {
                j["referenceCamToRgb"] = serde_json::json!([1.3, -0.2, -0.1, -0.3, 1.5, -0.2, 0.1, -0.5, 1.4]);
                j["referenceExposureEv"] = serde_json::json!(0.6);
            })
        }),
        change("referenceExposureEv", |e| {
            set_raw(e, |j| {
                j["referenceCamToRgb"] = serde_json::json!([1.6, -0.5, -0.1, -0.2, 1.4, -0.2, 0.0, -0.4, 1.4]);
                j["referenceExposureEv"] = serde_json::json!(-0.4);
            })
        }),
        StageOneChange {
            what: "camToRgb with no reference given",
            setup: |e| set_raw(e, |_| {}),
            change: |e| set_raw(e, |j| j["camToRgb"] = serde_json::json!([1.9, -0.8, -0.1, -0.1, 1.3, -0.2, 0.0, -0.3, 1.3])),
            ..change("", none)
        },
        StageOneChange {
            what: "the source space of a photo that is not RAW",
            make: plain_engine,
            change: |e| commands::develop::set_develop_working_space(e, true, 1).expect("Display P3"),
            ..change("", none)
        },
        StageOneChange {
            what: "the working space off for a photo in Display P3",
            make: plain_engine,
            setup: |e| commands::develop::set_develop_working_space(e, true, 1).expect("Display P3"),
            change: |e| commands::develop::set_develop_working_space(e, false, 0).expect("off"),
            ..change("", none)
        },
    ]
}

#[test]
fn a_range_mask_is_built_again_after_each_change_to_stage_one_as_a_fresh_build_would() {
    for case in stage_one_changes() {
        let Some(mut engine) = (case.make)(64, 48) else { return };
        (case.setup)(&mut engine);
        set_range_masks(&mut engine);
        for i in 0..3 {
            built_mask(&mut engine, i);
        }
        mark_masks(&mut engine);
        (case.change)(&mut engine);
        let rebuilt: Vec<Vec<f32>> = (0..3).map(|i| built_mask(&mut engine, i)).collect();
        let mut fresh = (case.make)(64, 48).expect("an engine");
        (case.setup)(&mut fresh);
        set_range_masks(&mut fresh);
        (case.change)(&mut fresh);
        for i in RANGED {
            assert!(!is_marked(&rebuilt[i]), "{}: area {i}'s range is measured again", case.what);
            assert_eq!(rebuilt[i], built_mask(&mut fresh, i), "{}: area {i} as a fresh engine builds it", case.what);
        }
        assert_eq!(is_marked(&rebuilt[1]), case.keeps_brush, "{}: a brush is kept unless its texture or region went", case.what);
        assert_no_gpu_errors();
    }
}

#[test]
fn a_range_mask_is_kept_while_a_transform_session_is_open_and_measured_again_after_each_render() {
    let Some(mut engine) = mask_engine(64, 48) else { return };
    set_range_masks(&mut engine);
    commands::layer::begin_layer_transform(&mut engine, "raw", 0, 0, 64, 48).expect("begin");
    composite_lens(&mut engine, 25.0, 0.0);
    for i in RANGED {
        built_mask(&mut engine, i);
    }
    mark_masks(&mut engine);
    for i in RANGED {
        assert!(is_marked(&built_mask(&mut engine, i)), "area {i}: kept while the session is open");
    }
    engine.needs_recomposite = true;
    compositor::render(&mut engine);
    assert!(is_marked(&built_mask(&mut engine, 0)), "kept through a live frame in the session");
    // A fresh engine whose layer was rendered once, in a session of its own,
    // as the open session renders it last.
    let fresh = |render: fn(&mut EngineInner)| -> Vec<Vec<f32>> {
        let mut fresh = mask_engine(64, 48).expect("an engine");
        transform_session(&mut fresh, render);
        set_range_masks(&mut fresh);
        RANGED.iter().map(|&i| built_mask(&mut fresh, i)).collect()
    };
    let renders: [(&str, fn(&mut EngineInner)); 2] =
        [("other lens settings", |e| composite_lens(e, -30.0, 40.0)), ("an angle", |e| composite_turned(e, 4.0))];
    let mut last = Vec::new();
    for (what, render) in renders {
        render(&mut engine);
        last = RANGED.iter().map(|&i| built_mask(&mut engine, i)).collect();
        assert!(last.iter().all(|m| !is_marked(m)), "{what}: measured again");
        assert_eq!(last, fresh(render), "{what}: as a fresh build");
        mark_masks(&mut engine);
    }
    // Ending the session writes nothing: the masks are kept, and what they
    // hold is still a fresh build of the layer as it is.
    commands::layer::drop_float(&mut engine);
    assert!(RANGED.iter().all(|&i| is_marked(&built_mask(&mut engine, i))), "kept once the session ends");
    assert_eq!(last, fresh(|e| composite_turned(e, 4.0)));
    assert_no_gpu_errors();
}

#[test]
fn a_range_mask_is_built_on_every_run_while_stage_one_holds_a_stroke_or_a_mask_edit() {
    let Some(mut engine) = mask_engine(64, 48) else { return };
    set_range_masks(&mut engine);
    let built = built_mask(&mut engine, 0);
    let runs = |engine: &mut EngineInner, what: &str| {
        for run in 0..2 {
            mark_masks(engine);
            assert!(!is_marked(&built_mask(engine, 0)), "{what}: built again on run {run}");
            assert!(is_marked(&built_mask(engine, 1)), "{what}: the brush is kept");
        }
    };
    commands::paint::begin_stroke(&mut engine, "raw").expect("stroke");
    runs(&mut engine, "a brush stroke in progress");
    commands::paint::end_stroke(&mut engine, "raw");
    // The stroke's end marks the layer: built once more, then kept.
    mark_masks(&mut engine);
    assert_eq!(built_mask(&mut engine, 0), built, "after the stroke");
    mark_masks(&mut engine);
    assert!(is_marked(&built_mask(&mut engine, 0)), "kept once the stroke is over");
    commands::adjustment::set_mask_edit_layer(&mut engine, "raw");
    runs(&mut engine, "a mask being edited");
    commands::adjustment::clear_mask_edit_layer(&mut engine);
    mark_masks(&mut engine);
    assert_eq!(built_mask(&mut engine, 0), built, "after the mask edit");
    mark_masks(&mut engine);
    assert!(is_marked(&built_mask(&mut engine, 0)), "kept once the mask edit is over");
    assert_no_gpu_errors();
}

#[test]
fn the_mask_picker_averages_the_stage_one_reference() {
    let (w, h) = (64u32, 48u32);
    let Some(mut engine) = mask_engine(w, h) else { return };
    let got = now(commands::develop::sample_mask_reference(&mut engine, 20.7, 30.2, 3.0));
    let decode = lopsy_engine::develop::masks::reference_decode(&engine);
    // The layer as its half-float texture holds it.
    let picture = as_halves(&range_picture(w, h));
    let expected = cmask::mean_reference(&picture, w as usize, (0, 0), (20, 30), 3, &decode);
    assert_eq!(got.len(), 3);
    for c in 0..3 {
        assert!((got[c] - expected[c]).abs() < 1e-6, "{got:?} against {expected:?}");
    }
    // Edits after stage 1 do not move it.
    commands::develop::set_develop_tone(&mut engine, &[2.0, 50.0, 30.0, 0.0, 0.0, 0.0, 0.0, 0.0]).expect("tone");
    assert_eq!(now(commands::develop::sample_mask_reference(&mut engine, 20.7, 30.2, 3.0)), got);
    assert!(block_on(commands::develop::sample_mask_reference(&mut engine, f32::NAN, 0.0, 1.0)).is_err());
    assert_no_gpu_errors();
}

#[test]
fn a_half_float_upload_stores_what_a_float_upload_stores() {
    let (w, h) = (64u32, 48u32);
    let Some(mut engine) = engine(w, h) else { return };
    // Values below zero and past a half's range too: the half upload copies what the float upload converts.
    let floats: Vec<f32> = scaled_picture(w, h, 2.5)
        .iter()
        .enumerate()
        .map(|(i, &v)| if i % 9 == 0 { -v } else if i % 13 == 0 { v * 1e5 } else { v })
        .collect();
    let halves: Vec<u16> = floats.iter().map(|&v| lopsy_core::half::f32_to_f16(v)).collect();
    commands::layer::add_layer(&mut engine, &layer_json("f32", 0, 0, w, h, 1.0)).expect("layer");
    commands::layer::add_layer(&mut engine, &layer_json("f16", 0, 0, w, h, 1.0)).expect("layer");
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "f32", w, h, 0, 0, w, h, &floats).expect("floats");
    // In two bands, as the page sends a picture.
    let row = w as usize * 4;
    commands::decode::upload_layer_pixels_f16_rect(&mut engine, "f16", w, h, 0, 0, w, 20, &halves[..20 * row]).expect("top");
    commands::decode::upload_layer_pixels_f16_rect(&mut engine, "f16", w, h, 0, 20, w, h - 20, &halves[20 * row..]).expect("rest");
    let a = now(commands::layer::read_layer_pixels_lz4_u16(&engine, "f32"));
    let b = now(commands::layer::read_layer_pixels_lz4_u16(&engine, "f16"));
    assert_eq!(a, b);
    assert!(commands::decode::upload_layer_pixels_f16_rect(&mut engine, "f16", w, h, 0, 40, w, 10, &halves[..10 * row]).is_err(), "a rect past the texture's edge");
    assert!(commands::decode::upload_layer_pixels_f16_rect(&mut engine, "f16", w, h, 0, 0, w, 2, &halves[..row]).is_err(), "too few values");
    assert_no_gpu_errors();
}
