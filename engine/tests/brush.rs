//! What a brush stroke does with its paper, on a real GPU:
//! `cargo test -p lopsy-engine --features native --test brush`.
//!
//! A texture that is the paper's lies still under every stroke
//! (`brush_gpu::grain_place`), and wet edges move a stroke's paint to its rim
//! (`paint/stroke_finish_gpu.rs`). Both are off until a host asks for them, and
//! what a stroke is then is checked to the bit.
//!
//! A machine with no GPU adapter skips them (`support/gpu.rs`).

#[path = "support/gpu.rs"]
mod gpu;

use std::future::Future;
use std::task::{Context, Poll, Waker};

use lopsy_engine::commands::{layer, paint};
use lopsy_engine::document::compositor;
use lopsy_engine::document::paint::brush_gpu::{HeightBlend, MarkStyle};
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

/// Dabs of 40 pixels from `from` to `to` along the middle, in the layer's texels.
fn dabs(engine: &mut EngineInner, from: i32, to: i32) {
    let points: Vec<f64> = (from.min(to)..=from.max(to)).flat_map(|x| [f64::from(x), 60.0]).collect();
    let points = if from > to { points.chunks(2).rev().flatten().copied().collect() } else { points };
    paint::apply_brush_dab_batch(engine, LAYER, &points, 40.0, 1.0, 0.2, 0.4, 0.8, 1.0, 0.5, 1.0, 0.0, 0.0, 0.0);
}

fn stroke(engine: &mut EngineInner, from: i32, to: i32) {
    paint::begin_stroke(engine, LAYER).unwrap();
    dabs(engine, from, to);
    paint::end_stroke(engine, LAYER);
}

fn layer_pixels(engine: &EngineInner) -> Vec<f32> {
    block_on(engine.gpu().read_rgba_f32(engine.layer_textures[LAYER], 0, 0, W, H)).expect("pixels")
}

fn alpha(pixels: &[f32], x: i32, y: i32) -> f32 {
    pixels[((y * W as i32 + x) * 4 + 3) as usize]
}

/// A grain in which no two places are alike.
fn with_grain(engine: &mut EngineInner) {
    let grain: Vec<u8> = (0..64 * 64_u32).map(|i| (i.wrapping_mul(2_654_435_761) >> 24) as u8).collect();
    paint::upload_brush_texture(engine, &grain, 64, 64).unwrap();
    paint::set_brush_texture_state(engine, true, 1.0, 0);
}

fn picture(engine: &mut EngineInner) -> Vec<u16> {
    block_on(compositor::composite_for_export_u16(engine)).expect("pixels")
}

fn textures_in_use(engine: &EngineInner) -> usize {
    engine.texture_pool.live_entry_count() - engine.texture_pool.free_entry_count()
}

#[test]
fn a_papers_grain_is_the_same_wherever_a_stroke_starts() {
    let grain_of = |is_of_paper: bool, layer_x: i32, from: i32, to: i32| {
        let mut e = engine(layer_x)?;
        with_grain(&mut e);
        paint::set_brush_paper_state(&mut e, is_of_paper, 0.0);
        paint::begin_stroke(&mut e, LAYER).unwrap();
        // Which grows a layer to the document, and may move its edge.
        let left = e.layer_stack.iter().find(|l| l.id == LAYER).unwrap().x;
        dabs(&mut e, from - left, to - left);
        paint::end_stroke(&mut e, LAYER);
        let texture = e.layer_textures[LAYER];
        let (w, h) = e.texture_pool.get_size(texture).unwrap();
        let pixels = block_on(e.gpu().read_rgba_f32(texture, 0, 0, w, h)).expect("pixels");
        // The same places of the document, well inside every stroke.
        Some((50..70).flat_map(|y| (90..110).map(move |x| (x, y))).map(|(x, y)| pixels[((y * w as i32 + x - left) * 4 + 3) as usize]).collect::<Vec<_>>())
    };
    let Some(one) = grain_of(true, 0, 40, 160) else { return };
    assert!(one.iter().any(|a| *a > 0.4) && one.iter().any(|a| *a < 0.1), "there is a grain");
    let close = |a: &[f32], b: &[f32]| a.iter().zip(b).all(|(a, b)| (a - b).abs() < 0.01);
    assert!(close(&one, &grain_of(true, 0, 133, 57).unwrap()), "from the other side");
    assert!(close(&one, &grain_of(true, 13, 47, 150).unwrap()), "on a layer that lies elsewhere");
    let anew = grain_of(false, 0, 40, 160).unwrap();
    assert!(!close(&anew, &grain_of(false, 0, 133, 57).unwrap()), "without it each stroke has its own");
}

#[test]
fn a_wet_stroke_is_darker_at_its_rim_and_no_wider() {
    let Some(mut plain) = engine(0) else { return };
    stroke(&mut plain, 50, 150);
    let mut wet = engine(0).unwrap();
    paint::set_brush_paper_state(&mut wet, false, 1.0);
    stroke(&mut wet, 50, 150);
    let (dry, wet) = (layer_pixels(&plain), layer_pixels(&wet));
    // The stroke reaches from 40 to 80 downwards.
    let (middle, rim) = (alpha(&wet, 100, 60), alpha(&wet, 100, 41));
    assert!(middle < alpha(&dry, 100, 60) * 0.8 && rim > alpha(&dry, 100, 41) * 1.3, "middle {middle}, rim {rim}");
    for (i, (d, w)) in dry.chunks_exact(4).zip(wet.chunks_exact(4)).enumerate() {
        assert_eq!(d[3] == 0.0, w[3] == 0.0, "texel {i}: painted where it was not, or the other way");
        // The colour stays: only how much of it there is changes.
        assert!(w[3] < 0.02 || (w[2] - 0.8).abs() < 0.01, "texel {i} is {w:?}");
    }
}

#[test]
fn a_wet_stroke_looks_the_same_before_and_after_it_ends_and_leaves_no_texture_behind() {
    let Some(mut e) = engine(0) else { return };
    // Whatever is made once is made.
    stroke(&mut e, 90, 110);
    let _ = picture(&mut e);
    let before = textures_in_use(&e);
    paint::set_brush_paper_state(&mut e, false, 0.8);
    paint::begin_stroke(&mut e, LAYER).unwrap();
    dabs(&mut e, 50, 100);
    let _ = compositor::composite(&mut e);
    // The brush changes hands before the stroke is merged: it stays what it was.
    dabs(&mut e, 100, 150);
    paint::set_brush_paper_state(&mut e, false, 0.0);
    let _ = compositor::composite(&mut e);
    let (w, h) = (e.doc_width, e.doc_height);
    let live = block_on(e.gpu().read_rgba_f32(e.composite_texture, 0, 0, w, h)).unwrap();
    paint::end_stroke(&mut e, LAYER);
    let _ = compositor::composite(&mut e);
    let ended = block_on(e.gpu().read_rgba_f32(e.composite_texture, 0, 0, w, h)).unwrap();
    let worst = live.iter().zip(&ended).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
    assert!(worst < 0.004, "it changes by {worst} when it ends");
    assert_eq!(textures_in_use(&e), before);
    assert_eq!(e.texture_pool.misuse_count(), 0);
}

#[test]
fn a_wet_stroke_shown_piece_by_piece_is_the_one_shown_at_once() {
    let drawn = |is_shown: bool| {
        let mut e = engine(0)?;
        paint::set_brush_paper_state(&mut e, false, 1.0);
        paint::begin_stroke(&mut e, LAYER).unwrap();
        // It widens, too, and with it the rim.
        for (i, x) in (30..=170).step_by(4).enumerate() {
            let dab = numbers([f64::from(x), 60.0, 20.0 + i as f64, 1.0, 0.5], 0.0, 0.0);
            paint::apply_brush_dab_run(&mut e, LAYER, &dab, [0.2, 0.4, 0.8, 1.0], 0.0, 0.0, 0.0);
            if is_shown {
                let _ = compositor::composite(&mut e);
            }
        }
        paint::end_stroke(&mut e, LAYER);
        Some(layer_pixels(&e))
    };
    let Some(at_once) = drawn(false) else { return };
    assert!(at_once == drawn(true).unwrap());
}

/// A stroke of 40 pixels that goes `by` degrees, clockwise from the right, through
/// the middle, and how thick its paint lies.
fn thick(e: &mut EngineInner, marks: MarkStyle, by: f64) {
    paint::set_brush_marks(e, marks);
    paint::begin_stroke(e, LAYER).unwrap();
    let (sin, cos) = by.to_radians().sin_cos();
    let dabs: Vec<f64> = (-35..=35).flat_map(|i| {
        let along = f64::from(i);
        let mut dab = numbers([100.0 + along * cos, 60.0 + along * sin, 40.0, 1.0, 0.9], 0.0, 0.0);
        (dab[7], dab[8]) = (along + 35.0, by.to_radians());
        dab
    }).collect();
    paint::apply_brush_dab_run(e, LAYER, &dabs, [0.2, 0.4, 0.8, 1.0], 0.0, 0.0, 0.0);
}

#[test]
fn thick_paint_is_lit_from_the_upper_left_whichever_way_it_was_laid() {
    let Some(mut e) = engine(0) else { return };
    let knife = MarkStyle { body: 1.0, push: 1.0, ..MarkStyle::default() };
    for by in [0.0, 90.0, 180.0, 270.0] {
        paint::begin_stroke(&mut e, LAYER).unwrap();
        paint::end_stroke(&mut e, LAYER);
        thick(&mut e, knife, by);
        paint::end_stroke(&mut e, LAYER);
        let pixels = layer_pixels(&e);
        // Red where it is all paint; its own is 0.2.
        let red = |x: i32, y: i32| pixels[((y * W as i32 + x) * 4) as usize];
        // Just inside the rim of the side to the upper left, and of the other.
        let (near, far) = if by % 180.0 == 0.0 { ((100, 41), (100, 78)) } else { ((81, 60), (118, 60)) };
        assert!(red(near.0, near.1) > 0.25 && red(far.0, far.1) < 0.17, "{by}: {} {}", red(near.0, near.1), red(far.0, far.1));
        assert!((red(100, 60) - 0.2).abs() < 0.03, "the middle is nearly flat: {}", red(100, 60));
        layer::upload_layer_pixels_f32_rect(&mut e, LAYER, W, H, 0, 0, W, H, &vec![0.0; (W * H * 4) as usize]).unwrap();
    }
}

#[test]
fn light_on_paint_covers_no_more_and_no_less_and_is_the_same_before_the_stroke_ends() {
    let Some(mut e) = engine(0) else { return };
    // Whatever is made once is made.
    stroke(&mut e, 5, 6);
    let _ = compositor::composite(&mut e);
    layer::upload_layer_pixels_f32_rect(&mut e, LAYER, W, H, 0, 0, W, H, &vec![0.0; (W * H * 4) as usize]).unwrap();
    let before = textures_in_use(&e);
    let all = MarkStyle { body: 0.7, push: 0.2, ..MarkStyle::default() };
    thick(&mut e, all, 0.0);
    let shown = |e: &mut EngineInner| {
        let _ = compositor::composite(e);
        block_on(e.gpu().read_rgba_f32(e.composite_texture, 0, 0, W, H)).unwrap()
    };
    let live = shown(&mut e);
    paint::end_stroke(&mut e, LAYER);
    let ended = shown(&mut e);
    let worst = live.iter().zip(&ended).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
    assert!(worst < 0.004, "it changes by {worst} when it ends");
    assert_eq!(textures_in_use(&e), before, "a texture is left in use");
    let lit = layer_pixels(&e);
    let mut flat = engine(0).unwrap();
    thick(&mut flat, MarkStyle::default(), 0.0);
    paint::end_stroke(&mut flat, LAYER);
    let flat = layer_pixels(&flat);
    assert!(lit.chunks_exact(4).zip(flat.chunks_exact(4)).all(|(a, b)| a[3] == b[3]));
    // Furrows: lighter and darker than the ink, which it is on the whole.
    let inside: Vec<f32> = (46..74).flat_map(|y| (75..125).map(move |x| (y * W as i32 + x) * 4)).map(|i| lit[i as usize]).collect();
    let (least, most) = inside.iter().fold((1.0_f32, 0.0_f32), |(a, b), v| (a.min(*v), b.max(*v)));
    let mean = inside.iter().sum::<f32>() / inside.len() as f32;
    assert!(least < 0.18 && most > 0.24 && (mean - 0.2).abs() < 0.03, "{least} to {most}, {mean}");
}

/// A wash with a rim, of brush `key`, 40 pixels high along `y`, that begins at `from`
/// and ends at `to` milliseconds.
fn wash(e: &mut EngineInner, key: u32, y: f64, from: f64, to: f64) {
    paint::set_brush_marks(e, MarkStyle { is_wash: true, ..MarkStyle::default() });
    paint::set_brush_paper_state(e, true, 0.8);
    paint::set_wash_clock(e, key, from);
    paint::begin_stroke(e, LAYER).unwrap();
    let dabs: Vec<f64> = (40..=160).flat_map(|x| numbers([f64::from(x), y, 40.0, 1.0, 0.5], 0.0, 0.0)).collect();
    paint::apply_brush_dab_run(e, LAYER, &dabs, [0.2, 0.4, 0.8, 1.0], 0.0, 0.0, 0.0);
    paint::set_wash_clock(e, key, to);
}

#[test]
fn strokes_of_a_wash_merge_while_it_is_wet_and_glaze_when_it_is_dry() {
    let after = |key: u32, from: f64, between: fn(&mut EngineInner)| {
        let mut e = engine(0)?;
        wash(&mut e, 7, 45.0, 0.0, 1000.0);
        paint::end_stroke(&mut e, LAYER);
        let first = layer_pixels(&e);
        between(&mut e);
        wash(&mut e, key, 70.0, from, from + 500.0);
        paint::end_stroke(&mut e, LAYER);
        Some((first, layer_pixels(&e)))
    };
    // As an editor does before every stroke.
    let nothing = |e: &mut EngineInner| paint::end_stroke(e, LAYER);
    let Some((first, wet)) = after(7, 4900.0, nothing) else { return };
    let middle = alpha(&first, 100, 45);
    assert!(alpha(&first, 100, 63) > middle * 1.2, "the first has a rim where the second will go");
    // From the middle of one to that of the other, over both rims and the overlap.
    for y in 45..=70 {
        assert!((alpha(&wet, 100, y) - middle).abs() < 0.01, "{y}: {} for {middle}", alpha(&wet, 100, y));
    }
    assert!(alpha(&wet, 100, 27) > middle * 1.2 && alpha(&wet, 100, 88) > middle * 1.2, "the rim is round both");
    let glazed = |found: Option<(Vec<f32>, Vec<f32>)>| alpha(&found.unwrap().1, 100, 58) > middle * 1.4;
    assert!(glazed(after(7, 5100.0, nothing)), "it has dried");
    assert!(glazed(after(8, 1200.0, nothing)), "another brush or colour");
    assert!(glazed(after(7, 1200.0, |e| e.mark_layer_dirty(LAYER))), "something else changed the layer");
    assert!(glazed(after(7, 1200.0, |e| stroke(e, 5, 6))), "another stroke came between");
}

#[test]
fn a_wash_that_goes_on_looks_the_same_when_it_ends_and_lets_go_of_its_textures() {
    let Some(mut e) = engine(0) else { return };
    let shown = |e: &mut EngineInner| {
        let _ = compositor::composite(e);
        block_on(e.gpu().read_rgba_f32(e.composite_texture, 0, 0, W, H)).unwrap()
    };
    stroke(&mut e, 5, 6);
    shown(&mut e);
    let before = textures_in_use(&e);
    for (i, y) in [45.0, 60.0, 75.0].into_iter().enumerate() {
        let from = 1000.0 * i as f64;
        wash(&mut e, 7, y, from, from + 500.0);
        let live = shown(&mut e);
        paint::end_stroke(&mut e, LAYER);
        let worst = live.iter().zip(&shown(&mut e)).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
        assert!(worst < 0.004, "it changes by {worst} when stroke {i} ends");
    }
    lopsy_engine::document::paint::wash_gpu::dry(&mut e);
    assert_eq!(textures_in_use(&e), before);
    assert_eq!(e.texture_pool.misuse_count(), 0);
}

#[test]
fn a_brush_that_asks_for_neither_paints_what_it_did() {
    let Some(mut never) = engine(0) else { return };
    with_grain(&mut never);
    stroke(&mut never, 40, 160);
    let mut off = engine(0).unwrap();
    with_grain(&mut off);
    paint::set_brush_paper_state(&mut off, true, 1.0);
    paint::set_brush_paper_state(&mut off, false, f32::NAN);
    stroke(&mut off, 40, 160);
    assert!(layer_pixels(&never) == layer_pixels(&off));
}

/// A dab as a run has it: place, size, hardness and opacity, then the rest.
fn numbers([x, y, size, hardness, opacity]: [f64; 5], angle: f64, dryness: f64) -> [f64; paint::DAB_NUMBERS] {
    [x, y, size, hardness, opacity, angle, dryness, x, 0.0, 40.0, 0.0, 0.0]
}

#[test]
fn a_run_of_different_dabs_is_what_each_alone_would_paint() {
    let run = [[30.0, 60.0, 6.0, 0.5, 0.3], [50.0, 60.0, 30.0, 1.0, 0.9], [70.0, 50.0, 9.5, 0.0, 0.5], [900.0, 60.0, 9.0, 1.0, 1.0]];
    let Some(mut together) = engine(0) else { return };
    paint::begin_stroke(&mut together, LAYER).unwrap();
    paint::apply_brush_dab_run(&mut together, LAYER, &run.iter().flat_map(|d| numbers(*d, 0.0, 0.0)).collect::<Vec<_>>(), [0.2, 0.4, 0.8, 1.0], 0.0, 0.0, 0.0);
    // One that is no number is passed over.
    paint::apply_brush_dab_run(&mut together, LAYER, &[f64::NAN; paint::DAB_NUMBERS], [0.2, 0.4, 0.8, 1.0], 0.0, 0.0, 0.0);
    paint::end_stroke(&mut together, LAYER);
    let mut alone = engine(0).unwrap();
    paint::begin_stroke(&mut alone, LAYER).unwrap();
    for [x, y, size, hardness, opacity] in run {
        paint::apply_brush_dab(&mut alone, LAYER, x, y, size as f32, hardness as f32, 0.2, 0.4, 0.8, 1.0, opacity as f32, 1.0, 0.0, 0.0, 0.0);
    }
    paint::end_stroke(&mut alone, LAYER);
    assert!(layer_pixels(&together) == layer_pixels(&alone));
    assert!(alpha(&layer_pixels(&together), 50, 60) > 0.89);
}

#[test]
fn each_dab_of_a_run_turns_the_tip_by_its_own_angle() {
    let Some(mut e) = engine(0) else { return };
    // A bar along the tip's middle row.
    let bar: Vec<u8> = (0..32 * 32).map(|i| if (12..20).contains(&(i / 32)) { 255 } else { 0 }).collect();
    paint::upload_brush_tip(&mut e, &bar, 32, 32).unwrap();
    paint::set_brush_tip_state(&mut e, true, 0.0, false);
    paint::begin_stroke(&mut e, LAYER).unwrap();
    let quarter = std::f64::consts::FRAC_PI_2;
    paint::apply_brush_dab_run(&mut e, LAYER, &[numbers([40.0, 60.0, 40.0, 1.0, 1.0], 0.0, 0.0), numbers([120.0, 60.0, 40.0, 1.0, 1.0], quarter, 0.0)].concat(), [0.0, 0.0, 0.0, 1.0], 0.0, 0.0, 0.0);
    paint::end_stroke(&mut e, LAYER);
    let pixels = layer_pixels(&e);
    assert!(alpha(&pixels, 55, 60) > 0.9 && alpha(&pixels, 40, 75) == 0.0, "it lies");
    assert!(alpha(&pixels, 135, 60) == 0.0 && alpha(&pixels, 120, 75) > 0.9, "it stands");
}

/// A grain with as much of each of its heights.
fn with_even_grain(engine: &mut EngineInner, blend: HeightBlend) {
    // Bunched in its brightest quarter: heights count by their order.
    let grain: Vec<u8> = (0..64 * 64_u32).map(|i| 192 + (i.wrapping_mul(2_654_435_761) >> 26) as u8).collect();
    paint::upload_brush_texture(engine, &grain, 64, 64).unwrap();
    paint::set_brush_texture_state(engine, true, 1.0, 3);
    paint::set_brush_height_blend(engine, blend);
    paint::set_brush_paper_state(engine, true, 0.0);
}

#[test]
fn a_height_is_covered_from_its_peaks_down_at_the_brushs_own_opacity() {
    // The middle of a dab of `opacity` with a brush of `strength`: how much is
    // painted, and how strongly where it is most.
    let painted = |opacity: f32, strength: f32, fill: f32| {
        let mut e = engine(0)?;
        with_even_grain(&mut e, HeightBlend { fill, ..HeightBlend::default() });
        paint::set_brush_strength(&mut e, strength);
        paint::begin_stroke(&mut e, LAYER).unwrap();
        paint::apply_brush_dab(&mut e, LAYER, 100.0, 60.0, 90.0, 1.0, 0.2, 0.4, 0.8, 1.0, opacity, 1.0, 0.0, 0.0, 0.0);
        paint::end_stroke(&mut e, LAYER);
        let pixels = layer_pixels(&e);
        let inside: Vec<f32> = (40..80).flat_map(|y| (80..120).map(move |x| (x, y))).map(|(x, y)| alpha(&pixels, x, y)).collect();
        let share = inside.iter().filter(|a| **a > strength / 2.0).count() as f32 / inside.len() as f32;
        Some((share, inside.iter().copied().fold(0.0, f32::max)))
    };
    let Some((light, peak)) = painted(0.15, 0.6, 1.0) else { return };
    assert!((0.1..0.3).contains(&light) && peak > 0.55, "a light touch: {light} of it at {peak}");
    let (half, peak) = painted(0.3, 0.6, 1.0).unwrap();
    assert!((0.4..0.6).contains(&half) && (0.59..0.61).contains(&peak), "{half} of it at {peak}");
    assert!(painted(0.6, 0.6, 1.0).unwrap().0 > 0.999, "pressed fully it is filled");
    let (kept, peak) = painted(0.6, 0.6, 0.7).unwrap();
    assert!((0.65..0.85).contains(&kept) && peak > 0.59, "unless it is not to be: {kept} at {peak}");
    assert_eq!(painted(0.0, 0.6, 1.0).unwrap().1, 0.0);
}

/// The alphas in the middle of `strokes` dabs of 0.3 at a strength of 0.6, one
/// over the other, each a stroke of its own.
fn passes(blend: HeightBlend, strokes: u32) -> Option<Vec<f32>> {
    let mut e = engine(0)?;
    with_even_grain(&mut e, blend);
    paint::set_brush_strength(&mut e, 0.6);
    for _ in 0..strokes {
        paint::begin_stroke(&mut e, LAYER).unwrap();
        paint::apply_brush_dab(&mut e, LAYER, 100.0, 60.0, 90.0, 1.0, 0.2, 0.4, 0.8, 1.0, 0.3, 1.0, 0.0, 0.0, 0.0);
        paint::end_stroke(&mut e, LAYER);
    }
    let pixels = layer_pixels(&e);
    Some((40..80).flat_map(|y| (80..120).map(move |x| (x, y))).map(|(x, y)| alpha(&pixels, x, y)).collect())
}

fn share_over(alphas: &[f32], least: f32) -> f32 {
    alphas.iter().filter(|a| **a > least).count() as f32 / alphas.len() as f32
}

#[test]
fn strokes_over_each_other_fill_the_paper_only_if_they_are_to_build_up() {
    let plain = HeightBlend::default();
    let Some(once) = passes(plain, 1) else { return };
    let four = passes(plain, 4).unwrap();
    assert!((share_over(&four, 0.3) - share_over(&once, 0.3)).abs() < 0.12, "the same peaks each time");
    let building = HeightBlend { build_up: 1.0, ..plain };
    let first = share_over(&passes(building, 1).unwrap(), 0.3);
    assert!((0.4..0.6).contains(&first), "one stroke covers no more than without: {first}");
    let fourth = share_over(&passes(building, 4).unwrap(), 0.3);
    assert!(fourth > 0.75, "{fourth}");
}

#[test]
fn an_overlaid_grain_fills_as_layers_build_if_it_is_to() {
    // Two pits in every ten texels of a flat field.
    let pits: Vec<u8> = (0..64 * 64_u32).map(|i| if i.wrapping_mul(2_654_435_761) >> 24 < 51 { 0 } else { 180 }).collect();
    // The share left bare after `strokes`, and the mean of the paint.
    let bare = |blend: u32, build_up: f32, marks: MarkStyle, strokes: u32| {
        let mut e = engine(0)?;
        paint::upload_brush_texture(&mut e, &pits, 64, 64).unwrap();
        paint::set_brush_texture_state(&mut e, true, 1.0, blend);
        paint::set_brush_paper_state(&mut e, true, 0.0);
        paint::set_brush_height_blend(&mut e, HeightBlend { build_up, fill: 0.8, ..HeightBlend::default() });
        paint::set_brush_marks(&mut e, marks);
        paint::set_brush_strength(&mut e, 0.5);
        (0..strokes).for_each(|_| stroke(&mut e, 40, 160));
        let pixels = layer_pixels(&e);
        let alphas: Vec<f32> = (50..70).flat_map(|y| (60..140).map(move |x| (x, y))).map(|(x, y)| alpha(&pixels, x, y)).collect();
        Some((1.0 - share_over(&alphas, 0.02), alphas.iter().sum::<f32>() / alphas.len() as f32))
    };
    let own = MarkStyle { has_own_heights: true, ..MarkStyle::default() };
    let Some((once, mean)) = bare(2, 0.0, MarkStyle::default(), 1) else { return };
    assert!((once - 0.2).abs() < 0.03, "{once}");
    assert!(bare(2, 0.0, MarkStyle::default(), 5).unwrap().0 == once, "the same pits stay bare");
    let (_, built_mean) = bare(2, 1.0, MarkStyle::default(), 1).unwrap();
    assert!((built_mean - mean).abs() < 0.04, "one stroke is as much paint: {built_mean} {mean}");
    assert!(bare(2, 1.0, MarkStyle::default(), 5).unwrap().0 < 0.01);
    // As a height its field is all of one level, covered or not as one.
    assert!((bare(3, 0.0, own, 1).unwrap().0 - 0.2).abs() < 0.03);
    assert!(bare(3, 1.0, own, 5).unwrap().0 < 0.03);
}

#[test]
fn haze_lies_in_the_pits_and_softness_widens_the_grains_edge() {
    let plain = HeightBlend::default();
    let Some(bare) = passes(plain, 1) else { return };
    let least = |alphas: &[f32]| alphas.iter().copied().fold(1.0, f32::min);
    assert_eq!(least(&bare), 0.0);
    // A fifth of the paint, of half a coverage.
    let hazy = least(&passes(HeightBlend { haze: 0.2, ..plain }, 1).unwrap());
    assert!((0.055..0.065).contains(&hazy), "{hazy}");
    let between = |alphas: &[f32]| share_over(alphas, 0.06) - share_over(alphas, 0.54);
    let soft = passes(HeightBlend { softness: 0.4, ..plain }, 1).unwrap();
    assert!(between(&soft) > between(&bare) * 2.0, "{} {}", between(&soft), between(&bare));
    let nonsense = HeightBlend { fill: f32::NAN, softness: f32::NAN, haze: f32::NAN, build_up: f32::NAN };
    assert!(passes(nonsense, 1).unwrap() == bare);
}

#[test]
fn strokes_elsewhere_and_strokes_of_its_own_colour_leave_a_colour_as_it_is() {
    let Some(mut e) = engine(0) else { return };
    let dot = |e: &mut EngineInner, x: f64, hardness: f32, opacity: f32| {
        paint::begin_stroke(e, LAYER).unwrap();
        paint::apply_brush_dab(e, LAYER, x, 60.0, 50.0, hardness, 0.886, 0.384, 0.169, 1.0, opacity, 1.0, 0.0, 0.0, 0.0);
        paint::end_stroke(e, LAYER);
    };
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
    assert!((after[middle] - 0.886).abs() < 0.002, "sixty times over itself it is {}", after[middle]);
}

/// A stroke to the right along the middle, as dry all the way as `dryness`,
/// whose dabs differ in size by up to `jitter`.
fn dry_stroke(dryness: f64, jitter: f64) -> Option<Vec<f32>> {
    dry_stroke_of(MarkStyle::default(), dryness, jitter)
}

fn dry_stroke_of(marks: MarkStyle, dryness: f64, jitter: f64) -> Option<Vec<f32>> {
    let mut e = engine(0)?;
    paint::set_brush_marks(&mut e, marks);
    paint::begin_stroke(&mut e, LAYER).unwrap();
    let dabs: Vec<f64> = (30..=170).flat_map(|x| numbers([f64::from(x), 60.0, 40.0 - jitter * f64::from(x % 5), 1.0, 0.8], 0.0, dryness)).collect();
    paint::apply_brush_dab_run(&mut e, LAYER, &dabs, [0.2, 0.4, 0.8, 1.0], 0.0, 0.0, 0.0);
    paint::end_stroke(&mut e, LAYER);
    Some(layer_pixels(&e))
}

#[test]
fn a_drying_brush_leaves_gaps_along_its_way_not_a_paler_mark() {
    let inside = |pixels: &[f32]| -> Vec<f32> { (45..75).flat_map(|y| (60..140).map(move |x| (x, y))).map(|(x, y)| alpha(pixels, x, y)).collect() };
    let Some(wet) = dry_stroke(0.0, 0.0) else { return };
    assert!(inside(&wet).iter().all(|a| (a - 0.8).abs() < 0.001));
    let mut last = 1.0;
    for dryness in [0.3, 0.6, 0.85] {
        let pixels = dry_stroke(dryness, 0.0).unwrap();
        let alphas = inside(&pixels);
        let (left, strongest) = (share_over(&alphas, 0.4), alphas.iter().copied().fold(0.0, f32::max));
        assert!(left < last - 0.05 && left > 0.02, "{left} is left at {dryness}");
        assert!(strongest > 0.6, "what is left is as strong: {strongest} at {dryness}");
        last = left;
    }
    assert!(inside(&dry_stroke(1.0, 0.0).unwrap()).iter().all(|a| *a == 0.0));
    // Tracks: neighbours along the stroke are far more alike than across it,
    // also where the dabs differ in size.
    for jitter in [0.0, 1.0] {
        let pixels = dry_stroke(0.6, jitter).unwrap();
        let unlike = |dx: i32, dy: i32| -> f32 {
            (45..71).flat_map(|y| (60..136).map(move |x| (x, y))).map(|(x, y)| (alpha(&pixels, x, y) - alpha(&pixels, x + dx, y + dy)).abs()).sum()
        };
        assert!(unlike(0, 4) > unlike(4, 0) * 2.0, "across {} along {}", unlike(0, 4), unlike(4, 0));
    }
}

#[test]
fn a_dry_stroke_ends_in_the_shape_of_the_tip_where_the_brush_lifts() {
    // How far beyond the last dab, at 170, each hair's track goes.
    let ends = |lifts: f64| -> Option<Vec<i32>> {
        let mut e = engine(0)?;
        paint::begin_stroke(&mut e, LAYER).unwrap();
        let mut dabs: Vec<f64> = (30..=170).flat_map(|x| numbers([f64::from(x), 60.0, 40.0, 1.0, 0.8], 0.0, 0.3)).collect();
        *dabs.last_mut().unwrap() = lifts;
        paint::apply_brush_dab_run(&mut e, LAYER, &dabs, [0.2, 0.4, 0.8, 1.0], 0.0, 0.0, 0.0);
        paint::end_stroke(&mut e, LAYER);
        let pixels = layer_pixels(&e);
        Some((41..79).filter(|y| alpha(&pixels, 165, *y) > 0.6).map(|y| (165..195).rev().find(|x| alpha(&pixels, *x, y) > 0.4).unwrap() - 170).collect())
    };
    let Some(cut) = ends(0.0) else { return };
    assert!(cut.iter().all(|x| (0..=3).contains(x)), "on its way they end on one line: {cut:?}");
    let lifted = ends(1.0).unwrap();
    let (nearest, furthest) = (lifted.iter().min().unwrap(), lifted.iter().max().unwrap());
    assert!(*furthest > 15 && furthest - nearest > 5, "the tip is round: {lifted:?}");
}

#[test]
fn the_last_of_thick_paint_is_paler_finer_and_broken() {
    let paint = MarkStyle { dry_look: 1.0, ..MarkStyle::default() };
    let Some(ink) = dry_stroke(0.6, 0.0) else { return };
    let scratched = dry_stroke_of(paint, 0.6, 0.0).unwrap();
    let inside: Vec<(i32, i32)> = (45..75).flat_map(|y| (60..140).map(move |x| (x, y))).collect();
    let strongest = |p: &[f32]| inside.iter().map(|(x, y)| alpha(p, *x, *y)).fold(0.0, f32::max);
    assert!(strongest(&ink) > 0.75 && (0.4..0.6).contains(&strongest(&scratched)), "{} {}", strongest(&ink), strongest(&scratched));
    // How often a line along the stroke starts anew, for the same paint in all.
    let starts = |p: &[f32]| inside.iter().filter(|(x, y)| alpha(p, *x, *y) < 0.1 && alpha(p, x + 1, *y) >= 0.1).count();
    assert!(starts(&scratched) > starts(&ink) * 2, "{} {}", starts(&ink), starts(&scratched));
    // Nothing of it shows before the paint runs out.
    assert_eq!(dry_stroke(0.0, 0.0), dry_stroke_of(paint, 0.0, 0.0));
    assert_eq!(MarkStyle::from_numbers(&[f64::NAN]), MarkStyle::default());
}

#[test]
fn a_strokes_own_texture_starts_at_its_middle_unless_it_may_start_anywhere() {
    // White but for its middle, which is where a stroke starts.
    let hole: Vec<u8> = (0..64 * 64).map(|i: i32| if (i % 64 - 32).abs() < 12 && (i / 64 - 32).abs() < 12 { 0 } else { 255 }).collect();
    let starts = |marks: MarkStyle, is_paper: bool| {
        let mut e = engine(0)?;
        paint::upload_brush_texture(&mut e, &hole, 64, 64).unwrap();
        paint::set_brush_texture_state(&mut e, true, 1.0, 0);
        paint::set_brush_paper_state(&mut e, is_paper, 0.0);
        paint::set_brush_marks(&mut e, marks);
        Some((0..12).map(|_| {
            paint::begin_stroke(&mut e, LAYER).unwrap();
            dabs(&mut e, 100, 100);
            let stroke = block_on(e.gpu().read_rgba_f32(e.brush.stroke_textures[LAYER], 0, 0, W, H)).expect("pixels");
            paint::end_stroke(&mut e, LAYER);
            alpha(&stroke, 100, 60)
        }).collect::<Vec<f32>>())
    };
    let anywhere = MarkStyle { is_grain_anywhere: true, ..MarkStyle::default() };
    let Some(middle) = starts(MarkStyle::default(), false) else { return };
    assert!(middle.iter().all(|a| *a == 0.0), "{middle:?}");
    let marked = starts(anywhere, false).unwrap().iter().filter(|a| **a > 0.4).count();
    assert!((7..12).contains(&marked), "a hole of a seventh is met by few: {marked}");
    assert_eq!(starts(anywhere, true), starts(MarkStyle::default(), true), "the paper stays where it is");
}

#[test]
fn each_strokes_ends_are_uneven_in_their_own_way_if_they_are_to_be() {
    // Where each row of eight strokes begins and where it ends.
    let ends = |edge_variation: f32| {
        let mut e = engine(0)?;
        paint::upload_brush_tip(&mut e, &[255; 64 * 64], 64, 64).unwrap();
        paint::set_brush_tip_state(&mut e, true, 0.0, false);
        paint::set_brush_marks(&mut e, MarkStyle { edge_variation, ..MarkStyle::default() });
        Some((0..8).map(|_| {
            paint::begin_stroke(&mut e, LAYER).unwrap();
            dabs(&mut e, 60, 140);
            let stroke = block_on(e.gpu().read_rgba_f32(e.brush.stroke_textures[LAYER], 0, 0, W, H)).expect("pixels");
            paint::end_stroke(&mut e, LAYER);
            (42..78).map(|y| {
                let painted = |x: &i32| alpha(&stroke, *x, y) > 0.2;
                ((0..W as i32).find(painted).unwrap(), (0..W as i32).rev().find(painted).unwrap())
            }).collect::<Vec<_>>()
        }).collect::<Vec<_>>())
    };
    let Some(even) = ends(0.0) else { return };
    assert!(even.iter().flatten().all(|end| *end == even[0][0]), "{:?}", even[0]);
    let uneven = ends(1.0).unwrap();
    for (i, stroke) in uneven.iter().enumerate() {
        assert!(uneven[..i].iter().all(|other| other != stroke), "stroke {i} is like another");
        for of in [|end: &(i32, i32)| end.0, |end: &(i32, i32)| 200 - end.1] {
            let (least, most) = stroke.iter().map(of).fold((999, 0), |(a, b), v| (a.min(v), b.max(v)));
            assert!(most - least >= 3 && least >= of(&even[0][0]) && most < of(&even[0][0]) + 12, "{least} to {most}");
        }
    }
}

#[test]
fn a_streaked_stroke_varies_from_hair_to_hair_and_hardly_along_them() {
    let Some(even) = dry_stroke_of(MarkStyle::default(), 0.0, 0.0) else { return };
    let streaked = dry_stroke_of(MarkStyle { streakiness: 0.6, ..MarkStyle::default() }, 0.0, 0.0).unwrap();
    let unlike = |p: &[f32], dx: i32, dy: i32| -> f32 {
        (45..71).flat_map(|y| (60..136).map(move |x| (x, y))).map(|(x, y)| (alpha(p, x, y) - alpha(p, x + dx, y + dy)).abs()).sum::<f32>() / 26.0 / 76.0
    };
    assert!(unlike(&even, 0, 4) == 0.0);
    assert!(unlike(&streaked, 0, 4) > 0.05 && unlike(&streaked, 0, 4) > unlike(&streaked, 4, 0) * 4.0, "{} {}", unlike(&streaked, 0, 4), unlike(&streaked, 4, 0));
    let alphas: Vec<f32> = (45..75).map(|y| alpha(&streaked, 100, y)).collect();
    let (least, most) = alphas.iter().fold((1.0_f32, 0.0_f32), |(a, b), v| (a.min(*v), b.max(*v)));
    let mean = alphas.iter().sum::<f32>() / alphas.len() as f32;
    assert!(least < 0.74 && most > 0.85 && (mean - 0.8).abs() < 0.1, "{least} to {most}, {mean}");
}

#[test]
fn a_fine_line_is_as_much_paint_as_it_is_wide() {
    // A shallow climb, whose steps would show.
    let line = |marks: MarkStyle, size: f64, has_tip: bool| {
        let mut e = engine(0)?;
        if has_tip {
            paint::upload_brush_tip(&mut e, &[255; 64 * 64], 64, 64).unwrap();
            paint::set_brush_tip_state(&mut e, true, 0.0, false);
        }
        paint::set_brush_marks(&mut e, marks);
        paint::begin_stroke(&mut e, LAYER).unwrap();
        let dabs: Vec<f64> = (0..240).flat_map(|i| numbers([40.0 + f64::from(i) * 0.5, 50.3 + f64::from(i) * 0.04, size, 1.0, 1.0], 0.0, 0.0)).collect();
        paint::apply_brush_dab_run(&mut e, LAYER, &dabs, [0.0, 0.0, 0.0, 1.0], 0.0, 0.0, 0.0);
        paint::end_stroke(&mut e, LAYER);
        let pixels = layer_pixels(&e);
        // The paint in each column.
        Some((60..140).map(|x| (30..80).map(|y| alpha(&pixels, x, y)).sum::<f32>()).collect::<Vec<f32>>())
    };
    let fine = MarkStyle { is_fine: true, ..MarkStyle::default() };
    for has_tip in [false, true] {
        for size in [0.5, 1.0, 1.5, 2.5] {
            let Some(columns) = line(fine, size, has_tip) else { return };
            let mean = columns.iter().sum::<f32>() / columns.len() as f32;
            assert!((mean / size as f32 - 1.0).abs() < 0.3, "{mean} for {size}, tip {has_tip}");
            let uneven = columns.iter().map(|c| (c - mean).abs()).fold(0.0, f32::max) / mean;
            assert!(uneven < 0.3, "{uneven} for {size}, tip {has_tip}");
        }
        // Large ones are the same to the bit.
        assert_eq!(line(fine, 40.0, has_tip), line(MarkStyle::default(), 40.0, has_tip));
    }
    let (half, one) = (line(MarkStyle::default(), 0.5, false).unwrap(), line(MarkStyle::default(), 1.5, false).unwrap());
    assert_eq!(half, one, "without it no line is thinner than a pixel and a half");
}

#[test]
fn each_stroke_turns_a_texture_that_is_not_the_papers_its_own_way() {
    let turns = || {
        let mut e = engine(0)?;
        Some((0..40).map(|_| {
            paint::begin_stroke(&mut e, LAYER).unwrap();
            paint::end_stroke(&mut e, LAYER);
            e.brush.stroke_texture_rotation
        }).collect::<Vec<f32>>())
    };
    let Some(first) = turns() else { return };
    let apart = |a: f32, b: f32| { let d = (a - b).abs(); d.min(std::f32::consts::TAU - d) };
    // Of forty at random, few are within a tenth of a radian of the one before.
    assert!(first.windows(2).filter(|p| apart(p[0], p[1]) < 0.1).count() < 6, "{first:?}");
    for quarter in 0..4 {
        let from = quarter as f32 * std::f32::consts::FRAC_PI_2;
        assert!(first.iter().filter(|t| (from..from + std::f32::consts::FRAC_PI_2).contains(*t)).count() > 3, "{first:?}");
    }
    assert_eq!(first, turns().unwrap(), "the same strokes in the same order are the same");
}

#[test]
fn strokes_vary_their_tip_only_if_they_are_to_and_keep_its_sides() {
    // Hairs across a tip that is whole at its two sides.
    let hairs: Vec<u8> = (0..64 * 64).map(|i| if [0, 1, 2, 9, 17, 22, 35, 41, 50, 61, 62, 63].contains(&(i / 64)) { 255 } else { 40 }).collect();
    // The alphas across each of eight strokes.
    let strokes = |variation: f32| {
        let mut e = engine(0)?;
        paint::upload_brush_tip(&mut e, &hairs, 64, 64).unwrap();
        paint::set_brush_tip_state(&mut e, true, 0.0, false);
        paint::set_brush_tip_variation(&mut e, variation);
        Some((0..8).map(|_| {
            paint::begin_stroke(&mut e, LAYER).unwrap();
            paint::apply_brush_dab(&mut e, LAYER, 100.0, 60.0, 64.0, 1.0, 0.2, 0.4, 0.8, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0);
            let stroke = block_on(e.gpu().read_rgba_f32(e.brush.stroke_textures[LAYER], 0, 0, W, H)).expect("pixels");
            paint::end_stroke(&mut e, LAYER);
            (0..H as i32).map(|y| alpha(&stroke, 100, y)).collect::<Vec<f32>>()
        }).collect::<Vec<_>>())
    };
    let Some(same) = strokes(0.0) else { return };
    assert!(same.windows(2).all(|p| p[0] == p[1]));
    let varied = strokes(1.0).unwrap();
    for (i, stroke) in varied.iter().enumerate() {
        assert!(varied[..i].iter().all(|other| other != stroke), "stroke {i} is like another");
        let painted = |s: &[f32]| (s.iter().position(|a| *a > 0.1).unwrap(), s.iter().rposition(|a| *a > 0.1).unwrap());
        assert_eq!(painted(stroke), painted(&same[0]), "as wide as it was");
        let hairs = stroke.windows(2).filter(|p| p[0] <= 0.5 && p[1] > 0.5).count();
        assert!((7..=9).contains(&hairs), "no hair is lost or folded over another: {hairs}");
    }
}

#[test]
fn a_dry_brush_stays_dry_where_it_turns_and_where_its_dabs_shrink() {
    // Round a corner of its own width, or straight while its dabs shrink to a third.
    let left = |turns: bool| {
        let mut e = engine(0)?;
        paint::begin_stroke(&mut e, LAYER).unwrap();
        let dabs: Vec<f64> = (0..=120).flat_map(|i| {
            let t = f64::from(i) / 120.0;
            let (x, y, size, heading) = if turns {
                let a = t * std::f64::consts::PI;
                (100.0 + 24.0 * a.sin(), 60.0 - 24.0 * a.cos(), 40.0, a)
            } else {
                (40.0 + 120.0 * t, 60.0, 48.0 - 32.0 * t, 0.0)
            };
            let mut dab = numbers([x, y, size, 1.0, 1.0], 0.0, 0.7);
            (dab[7], dab[8]) = (75.0 * t, heading);
            dab
        }).collect();
        paint::apply_brush_dab_run(&mut e, LAYER, &dabs, [0.0, 0.0, 0.0, 1.0], 0.0, 0.0, 0.0);
        paint::end_stroke(&mut e, LAYER);
        let pixels = layer_pixels(&e);
        let alphas: Vec<f32> = pixels.chunks_exact(4).map(|t| t[3]).collect();
        let marked = alphas.iter().filter(|a| **a > 0.02).count() as f32;
        let grey = alphas.iter().filter(|a| (0.1..0.9).contains(*a)).count() as f32;
        Some((marked, grey / marked))
    };
    let Some((turned, _)) = left(true) else { return };
    // The ring it goes over has some 5800 texels, of which it is to leave most bare.
    assert!(turned < 3000.0, "{turned} texels are marked in the turn");
    let (straight, grey) = left(false).unwrap();
    assert!(straight < 2200.0 && grey < 0.5, "{straight} marked, {grey} of them grey");
}
