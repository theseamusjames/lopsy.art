//! The export photo pass on a real GPU, with no browser:
//! `cargo test -p lopsy-engine --features native --test export_photo`.
//!
//! An export's photo can be sharpened for its output and watermarked
//! (`commands::develop::set_export_sharpen`, `set_export_watermark_pixels`;
//! `develop::export_photo`, `lopsy_core::output_sharpen`,
//! `lopsy_core::watermark`). These read a document's exports without the
//! pass and with it, and compare the pass's read with the CPU reference
//! applied to the plain one: sharpening alone, the mark alone, both, both
//! in a frame (whose border and background must be the frame's alone), the
//! HDR read (linear, encoded for the arithmetic) and the sized reads. They
//! also check that with nothing set every export is byte-identical to one
//! made before anything was set, that what is out of range is refused, and
//! that the pool gets every texture back.
//!
//! The pass on the canvas (`develop::export_photo::present`) needs a
//! canvas, which a headless engine has not; its placement arithmetic is
//! unit-tested (`place_on_screen`), and the browser's e2e tests compare a
//! canvas-drawn preview with these reads.
//!
//! A machine with no GPU adapter skips them: every test returns early with
//! a note on stderr.

use std::cell::RefCell;
use std::future::Future;
use std::task::{Context, Poll, Waker};

use lopsy_core::frame::{self, Frame};
use lopsy_core::half::{f16_to_f32, f32_to_f16};
use lopsy_core::output_sharpen::{Encoding, OutputSharpen};
use lopsy_core::watermark::{export_photo_reference, Mark, MarkImage, Place};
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

/// A `w`×`h` picture with edges for the sharpening to find: blocks, ramps,
/// fine noise per pixel and a bright band down the left side, all opaque.
fn picture(w: u32, h: u32) -> Vec<f32> {
    let noise = |x: u32, y: u32, k: u32| lopsy_core::finish::hash(x, y, k) - 0.5;
    (0..w * h)
        .flat_map(|i| {
            let (x, y) = (i % w, i / w);
            let (fx, fy) = (x as f32 / (w - 1) as f32, y as f32 / (h - 1) as f32);
            if x < w / 10 {
                return [0.95, 0.93, 0.9, 1.0];
            }
            let block = if (x / 6 + y / 5) % 2 == 0 { 0.2 } else { 0.75 };
            let r = 0.5 * block + 0.35 * fx + 0.1 * noise(x, y, 1);
            let g = 0.6 * block + 0.3 * fy + 0.1 * noise(x, y, 2);
            let b = 0.3 + 0.4 * (1.0 - fx) * fy - 0.15 * block + 0.1 * noise(x, y, 3);
            [r.clamp(0.0, 1.0), g.clamp(0.0, 1.0), b.clamp(0.0, 1.0), 1.0]
        })
        .collect()
}

/// An engine whose document is `picture(w, h)`, with the working space
/// when `ws`, or `None` with no GPU.
fn engine_with_picture(w: u32, h: u32, ws: bool) -> Option<EngineInner> {
    host::install(host::Host { log: record, now_ms: || 0.0, gpu_lost: |_, _, _| {} });
    ERRORS.with_borrow_mut(Vec::clear);
    let ctx = match block_on(GpuContext::headless()) {
        Ok(ctx) => ctx,
        Err(reason) => {
            eprintln!("skipped: no GPU for an export photo test ({reason})");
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
    if ws {
        commands::develop::set_develop_working_space(&mut engine, true, 0).expect("working space");
    }
    Some(engine)
}

/// A `w`×`h` mark: coloured strokes with antialiased edges on transparent,
/// straight alpha, as a canvas's text would be.
fn mark_bytes(w: u32, h: u32) -> Vec<u8> {
    (0..w * h)
        .flat_map(|i| {
            let (x, y) = (i % w, i / w);
            let stroke = (x / 3 + y / 2) % 4;
            let alpha = match stroke {
                0 => 255,
                1 => 140,
                2 => 30,
                _ => 0,
            };
            [(40 + x * 9 % 200) as u8, 230, (y * 17 % 256) as u8, alpha]
        })
        .collect()
}

/// The mark's pixels as the GPU holds them: each byte over 255 in a half float.
fn mark_texels(bytes: &[u8]) -> Vec<f32> {
    bytes.iter().map(|&b| f16_to_f32(f32_to_f16(f32::from(b) / 255.0))).collect()
}

/// The photo as the pass reads it: the export picture's texels in the
/// composite after a plain export read (`size` from the top left).
fn photo_texels(engine: &EngineInner, size: (u32, u32)) -> Vec<f32> {
    now(engine.gpu().read_rgba_f32(engine.composite_texture, 0, 0, size.0, size.1))
}

/// The spacing of half floats at `v`: a step of the 10-bit mantissa.
fn half_step(v: f32) -> f32 {
    let v = v.abs().max(6.1e-5);
    f32::from_bits(f16_to_f32(f32_to_f16(v)).to_bits() & 0xff80_0000) / 1024.0
}

/// A 16-bit read against `expected`. The pass writes half floats, which a
/// GPU may round to the nearest or toward zero (`tests/render.rs`
/// `HalfRounding`), and the u16 read rounds that, so each value is measured
/// against whichever of the two halves it is nearer, in 16-bit steps: the
/// mean must be within the read's half step. A few values may also land
/// one half-float step off, never more: the shader's f32 arithmetic (a GPU
/// may fuse a multiply and an add) differs from the CPU's by an ulp now and
/// then, and the values it starts from are halves already, so a result an
/// ulp below one, stored toward zero, is the half below. Anything worse is
/// a real disagreement (a wrong tap, weight, place or encoding moves values
/// by hundreds of steps).
fn compare_u16(what: &str, gpu: &[u16], expected: &[f32], width: u32) {
    assert_eq!(gpu.len(), expected.len(), "{what}: sizes");
    let nearest = |v: f32| f16_to_f32(f32_to_f16(v));
    let toward_zero = |v: f32| f32::from_bits(v.to_bits() & !0x1fff);
    let mut sum = 0.0f64;
    let (mut worst, mut at, mut beyond) = (0.0f32, 0usize, 0usize);
    for (i, (&g, &e)) in gpu.iter().zip(expected).enumerate() {
        let off = |stored: f32| (f32::from(g) - stored.clamp(0.0, 1.0) * 65535.0).abs();
        let d = off(nearest(e)).min(off(toward_zero(e)));
        sum += f64::from(d);
        if d > 0.5 {
            beyond += 1;
            assert!(d <= 0.5 + half_step(e) * 65535.0, "{what}: value {i} at ({}, {}) channel {} is {d:.1} steps off: GPU {g} against {:.1}", (i / 4) as u32 % width, (i / 4) as u32 / width, i % 4, e * 65535.0);
        }
        if d > worst {
            (worst, at) = (d, i);
        }
    }
    let mean = (sum / gpu.len() as f64) as f32;
    eprintln!("{what}: mean {mean:.4} steps, worst {worst:.1} at value {at}, {beyond} of {} past half a step", gpu.len());
    assert!(mean <= 0.5, "{what}: off by {mean:.3} 16-bit steps on average");
    // A handful in a picture, not a pattern.
    assert!(beyond * 500 <= gpu.len(), "{what}: {beyond} values past half a step");
}

/// A float read against `expected`, in half-float steps at each value. The
/// read holds the halves the pass wrote, which a GPU rounds to the nearest
/// or toward zero, so each value is measured against whichever of the two
/// it is nearer. Some are a step off, never more: every pixel the pass
/// touches is encoded and decoded through `pow`, which a GPU computes to a
/// few ulps rather than IEEE's half ulp, and the values it starts from are
/// halves already, so a result an ulp below one, stored toward zero, is the
/// half below. The encode and decode alone (an invisible mark over the
/// whole photo) show it on several per cent of the values; a wrong
/// encoding, tap or place moves them by many steps (the test that encodes
/// the other way shows how many).
fn compare_f32(what: &str, gpu: &[f32], expected: &[f32]) -> usize {
    assert_eq!(gpu.len(), expected.len(), "{what}: sizes");
    let nearest = |v: f32| f16_to_f32(f32_to_f16(v));
    let toward_zero = |v: f32| f32::from_bits(v.to_bits() & !0x1fff);
    let mut sum = 0.0f64;
    let (mut worst, mut at, mut off) = (0.0f32, 0usize, 0usize);
    for (i, (&g, &e)) in gpu.iter().zip(expected).enumerate() {
        let d = (g - nearest(e)).abs().min((g - toward_zero(e)).abs()) / half_step(e);
        sum += f64::from(d);
        if d > 0.0 {
            off += 1;
        }
        if d > worst {
            (worst, at) = (d, i);
        }
    }
    let mean = (sum / gpu.len() as f64) as f32;
    eprintln!("{what}: mean {mean:.4} half steps, {off} of {} not exact, worst {worst:.2} at value {at} (GPU {} against {})", gpu.len(), gpu[at], expected[at]);
    assert!(worst <= 1.0, "{what}: value {at} is {worst:.2} half-float steps off: GPU {} against {}", gpu[at], expected[at]);
    assert!(mean <= 0.15, "{what}: a step off on {off} of {} values", gpu.len());
    off
}

const SHARPEN: (f32, f32, f32) = (0.9, 0.9, 0.12);

fn sharpen() -> OutputSharpen {
    OutputSharpen::new(SHARPEN.0, SHARPEN.1, SHARPEN.2).unwrap()
}

fn set_sharpen(engine: &mut EngineInner) {
    commands::develop::set_export_sharpen(engine, SHARPEN.0, SHARPEN.1, SHARPEN.2).expect("sharpen");
}

/// The 16-bit read with what `set` sets, against the reference with
/// `sharpen` and the mark `mark` (bytes, placement) on the plain read's
/// texels. Clearing gives the plain read back and every texture.
fn compare_16_bit(what: &str, ws: bool, with_sharpen: bool, mark: Option<(&[u8], Mark)>) {
    let (w, h) = (96u32, 64u32);
    let Some(mut engine) = engine_with_picture(w, h, ws) else { return };
    let before = textures_in_use(&engine);
    let plain = now(compositor::composite_for_export_u16(&mut engine));
    let texels = photo_texels(&engine, (w, h));
    if with_sharpen {
        set_sharpen(&mut engine);
    }
    if let Some((bytes, m)) = mark {
        commands::develop::set_export_watermark_pixels(&mut engine, bytes, m.width, m.height, m.x, m.y, m.opacity).expect("mark");
    }
    let passed = now(compositor::composite_for_export_u16(&mut engine));
    let pixels = mark.map(|(bytes, _)| mark_texels(bytes));
    let image = mark.zip(pixels.as_deref()).map(|((_, m), pixels)| MarkImage { mark: m, pixels });
    let s = sharpen();
    let expected = export_photo_reference(&texels, w, h, Place::photo([0, 0, w as i32, h as i32]), with_sharpen.then_some(&s), image.as_ref(), Encoding::Display);
    compare_u16(what, &passed, &expected, w);
    assert_ne!(passed, plain, "{what}: the pass changes the picture");

    commands::develop::clear_export_sharpen(&mut engine);
    commands::develop::clear_export_watermark(&mut engine);
    assert!(engine.export_photo.is_none());
    assert_eq!(now(compositor::composite_for_export_u16(&mut engine)), plain, "{what}: the read after both are cleared");
    assert_eq!(textures_in_use(&engine), before, "{what}: textures in use after the reads");
    assert_no_gpu_errors();
}

#[test]
fn sharpening_alone_matches_its_cpu_reference() {
    compare_16_bit("sharpening, sRGB-encoded document", false, true, None);
    compare_16_bit("sharpening, working space rendered for sRGB", true, true, None);
}

#[test]
fn the_mark_alone_matches_its_cpu_reference() {
    // Hanging off the top left, and off the bottom right.
    let bytes = mark_bytes(40, 24);
    compare_16_bit("mark off the top left", false, false, Some((&bytes, Mark::new(-5, -4, 40, 24, 0.7).unwrap())));
    compare_16_bit("mark off the bottom right", true, false, Some((&bytes, Mark::new(70, 50, 40, 24, 1.0).unwrap())));
}

#[test]
fn sharpening_and_the_mark_together_match_the_cpu_reference() {
    let bytes = mark_bytes(40, 24);
    compare_16_bit("sharpening and a mark", false, true, Some((&bytes, Mark::new(30, 20, 40, 24, 0.85).unwrap())));
    compare_16_bit("sharpening and a mark, working space", true, true, Some((&bytes, Mark::new(30, 20, 40, 24, 0.85).unwrap())));
}

/// A plain frame for a `pw`×`ph` photo: a 9-pixel border with square
/// corners on a canvas 6 pixels wider each side (and one more right and
/// below).
fn frame_values(pw: u32, ph: u32) -> [f32; frame::VALUES_LEN] {
    let (pw, ph) = (pw as f32, ph as f32);
    [pw + 31.0, ph + 31.0, 15.0, 15.0, pw, ph, 6.0, 6.0, pw + 18.0, ph + 18.0, 0.0, 0.0, 0.92, 0.88, 0.8, 0.15, 0.3, 0.45, 0.0, 5.0]
}

#[test]
fn in_a_frame_the_pass_stays_inside_the_photos_rectangle() {
    let (w, h) = (96u32, 64u32);
    let Some(mut engine) = engine_with_picture(w, h, false) else { return };
    let before = textures_in_use(&engine);
    let _ = now(compositor::composite_for_export_u16(&mut engine));
    let texels = photo_texels(&engine, (w, h));
    let v = frame_values(w, h);
    let f = Frame::from_values(&v).unwrap();
    let (cw, ch) = f.canvas_size();
    commands::develop::set_export_frame(&mut engine, &v).expect("frame");
    let framed_only = now(compositor::composite_for_export_u16(&mut engine));

    // The mark hangs off the photo's left edge, over where the border is.
    let bytes = mark_bytes(40, 24);
    let m = Mark::new(-12, 10, 40, 24, 1.0).unwrap();
    set_sharpen(&mut engine);
    commands::develop::set_export_watermark_pixels(&mut engine, &bytes, m.width, m.height, m.x, m.y, m.opacity).expect("mark");
    assert_eq!(compositor::export_u16_size(&engine), (cw, ch), "the pass keeps the read's size");
    let framed = now(compositor::composite_for_export_u16(&mut engine));
    assert_eq!(framed.len(), (cw * ch * 4) as usize);

    let pixels = mark_texels(&bytes);
    let s = sharpen();
    let image = MarkImage { mark: m, pixels: &pixels };
    let photo = export_photo_reference(&texels, w, h, Place::photo([0, 0, w as i32, h as i32]), Some(&s), Some(&image), Encoding::Display);
    let expected = frame::frame_reference(&photo, &f, &f.colours());
    compare_u16("sharpening and a mark in a frame", &framed, &expected, cw);

    // Outside the photo's rectangle and its one antialiased pixel, the
    // border and background are the frame's own, bit for bit.
    let (px, py) = (f.photo[0] as i64, f.photo[1] as i64);
    let mut compared = 0;
    for y in 0..ch as i64 {
        for x in 0..cw as i64 {
            let near = x >= px - 1 && x <= px + w as i64 && y >= py - 1 && y <= py + h as i64;
            if near {
                continue;
            }
            let i = ((y as u32 * cw + x as u32) * 4) as usize;
            assert_eq!(framed[i..i + 4], framed_only[i..i + 4], "the frame's pixel ({x}, {y})");
            compared += 1;
        }
    }
    assert!(compared > 0);
    commands::develop::clear_export_frame(&mut engine);
    commands::develop::clear_export_sharpen(&mut engine);
    commands::develop::clear_export_watermark(&mut engine);
    assert_eq!(textures_in_use(&engine), before, "textures in use after the reads");
    assert_no_gpu_errors();
}

#[test]
fn the_hdr_read_is_sharpened_and_marked_in_its_encoding() {
    let (w, h) = (96u32, 64u32);
    let Some(mut engine) = engine_with_picture(w, h, true) else { return };
    commands::develop::set_develop_tone(&mut engine, &[1.2, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]).expect("tone");
    let before = textures_in_use(&engine);
    let plain = now(compositor::composite_for_export_hdr_f32(&mut engine, 4.0));
    assert!(plain.iter().any(|&v| v > 1.0), "the picture has highlights above white");
    // The encode and decode alone: a mark that covers the photo at no
    // opacity touches every pixel and changes nothing but by them.
    let clear = vec![0u8; (w * h * 4) as usize];
    commands::develop::set_export_watermark_pixels(&mut engine, &clear, w, h, 0, 0, 0.0).expect("clear mark");
    let round_trip = now(compositor::composite_for_export_hdr_f32(&mut engine, 4.0));
    let clear_texels = mark_texels(&clear);
    let clear_image = MarkImage { mark: Mark::new(0, 0, w, h, 0.0).unwrap(), pixels: &clear_texels };
    let round_trip_off = compare_f32("HDR read, the encode and decode alone", &round_trip, &export_photo_reference(&plain, w, h, Place::photo([0, 0, w as i32, h as i32]), None, Some(&clear_image), Encoding::Linear));

    let bytes = mark_bytes(40, 24);
    let m = Mark::new(30, 20, 40, 24, 0.8).unwrap();
    set_sharpen(&mut engine);
    commands::develop::set_export_watermark_pixels(&mut engine, &bytes, m.width, m.height, m.x, m.y, m.opacity).expect("mark");
    let passed = now(compositor::composite_for_export_hdr_f32(&mut engine, 4.0));
    let pixels = mark_texels(&bytes);
    let s = sharpen();
    let image = MarkImage { mark: m, pixels: &pixels };
    let expected = export_photo_reference(&plain, w, h, Place::photo([0, 0, w as i32, h as i32]), Some(&s), Some(&image), Encoding::Linear);
    let off = compare_f32("HDR read, linear", &passed, &expected);
    eprintln!("a step off: {round_trip_off} values with the encode and decode alone, {off} with the pass");
    // Encoded the other way, the answer is far off: the encoding matters.
    let wrong = export_photo_reference(&plain, w, h, Place::photo([0, 0, w as i32, h as i32]), Some(&s), Some(&image), Encoding::Display);
    let far = passed.iter().zip(&wrong).filter(|(g, e)| (*g - *e).abs() > 8.0 * half_step(**e)).count();
    assert!(far > passed.len() / 20, "the HDR read is sharpened encoded, not on linear values ({far} values apart)");
    commands::develop::clear_export_sharpen(&mut engine);
    commands::develop::clear_export_watermark(&mut engine);
    assert_eq!(textures_in_use(&engine), before);
    assert_no_gpu_errors();
}

#[test]
fn the_sized_reads_are_sharpened_and_marked_at_their_size() {
    let (w, h) = (192u32, 128u32);
    let (sw, sh) = (96u32, 64u32);
    let Some(mut engine) = engine_with_picture(w, h, true) else { return };
    let before = textures_in_use(&engine);
    let plain_hdr = now(compositor::composite_for_export_hdr_f32_sized(&mut engine, 4.0, sw, sh));
    let plain_8 = now(compositor::composite_for_export_sized(&mut engine, sw, sh));
    let bytes = mark_bytes(40, 24);
    let m = Mark::new(60, 44, 40, 24, 0.9).unwrap();
    set_sharpen(&mut engine);
    commands::develop::set_export_watermark_pixels(&mut engine, &bytes, m.width, m.height, m.x, m.y, m.opacity).expect("mark");
    let pixels = mark_texels(&bytes);
    let s = sharpen();
    let image = MarkImage { mark: m, pixels: &pixels };
    let place = Place::photo([0, 0, sw as i32, sh as i32]);

    let hdr = now(compositor::composite_for_export_hdr_f32_sized(&mut engine, 4.0, sw, sh));
    assert_eq!(hdr.len(), (sw * sh * 4) as usize);
    let _ = compare_f32("HDR read at a smaller size", &hdr, &export_photo_reference(&plain_hdr, sw, sh, place, Some(&s), Some(&image), Encoding::Linear));

    // The 8-bit read: the reference runs on the plain read's bytes, which
    // are the GPU's texels rounded to 8 bits, so it sees each tap up to
    // half a step off. Through the luma difference and the amount (0.9)
    // that moves a result by at most about 1.4 steps; with the read's own
    // rounding, 2.
    let eight = now(compositor::composite_for_export_sized(&mut engine, sw, sh));
    let photo: Vec<f32> = plain_8.iter().map(|&b| f32::from(b) / 255.0).collect();
    let expected = export_photo_reference(&photo, sw, sh, place, Some(&s), Some(&image), Encoding::Display);
    let worst = eight.iter().zip(&expected).map(|(&g, &e)| (f32::from(g) - e.clamp(0.0, 1.0) * 255.0).abs()).fold(0.0f32, f32::max);
    eprintln!("8-bit read at a smaller size: worst {worst:.2} steps");
    assert!(worst <= 2.0, "the 8-bit sized read is {worst:.2} steps off");
    assert_ne!(eight, plain_8);

    commands::develop::clear_export_sharpen(&mut engine);
    commands::develop::clear_export_watermark(&mut engine);
    assert_eq!(textures_in_use(&engine), before, "textures in use after the reads");
    assert_no_gpu_errors();
}

/// Every export read a file can come from.
fn all_reads(engine: &mut EngineInner) -> (Vec<u8>, Vec<u16>, Vec<f32>, Vec<u8>, Vec<f32>, Vec<u8>) {
    (
        now(compositor::composite_for_export(engine)),
        now(compositor::composite_for_export_u16(engine)),
        now(compositor::composite_for_export_hdr_f32(engine, 4.0)),
        now(compositor::composite_for_export_sized(engine, 48, 32)),
        now(compositor::composite_for_export_hdr_f32_sized(engine, 4.0, 48, 32)),
        now(compositor::composite_for_export_rect(engine, lopsy_core::geometry::Rect::new(10, 8, 30, 20))),
    )
}

#[test]
fn with_nothing_set_every_export_is_as_it_was() {
    let (w, h) = (96u32, 64u32);
    let Some(mut engine) = engine_with_picture(w, h, true) else { return };
    let never = all_reads(&mut engine);
    let before = textures_in_use(&engine);
    let bytes = mark_bytes(40, 24);
    set_sharpen(&mut engine);
    commands::develop::set_export_watermark_pixels(&mut engine, &bytes, 40, 24, 5, 5, 1.0).expect("mark");
    assert_eq!(textures_in_use(&engine), before + 1, "the mark's texture is the engine's");
    let set = all_reads(&mut engine);
    assert_ne!(set.0, never.0);
    assert_ne!(set.1, never.1);
    assert_ne!(set.2, never.2);
    // Each cleared on its own: the other still draws.
    commands::develop::clear_export_watermark(&mut engine);
    assert_eq!(textures_in_use(&engine), before, "clearing the mark frees its texture");
    assert!(engine.export_photo.is_some_and(|p| p.mark.is_none() && p.sharpen.is_some()));
    assert_ne!(now(compositor::composite_for_export_u16(&mut engine)), never.1);
    commands::develop::clear_export_sharpen(&mut engine);
    assert!(engine.export_photo.is_none(), "nothing set is no export photo");
    assert_eq!(all_reads(&mut engine), never, "every export, byte for byte");
    // A reset clears it and frees the mark too.
    commands::develop::set_export_watermark_pixels(&mut engine, &bytes, 40, 24, 5, 5, 1.0).expect("mark");
    engine.clear_all_layers();
    assert!(engine.export_photo.is_none());
    assert_eq!(textures_in_use(&engine) + 1, before, "the reset frees the mark's texture (and the layer's)");
    assert_no_gpu_errors();
}

#[test]
fn what_is_out_of_range_is_refused_and_a_new_mark_replaces_the_old() {
    let Some(mut engine) = engine_with_picture(32, 24, false) else { return };
    let before = textures_in_use(&engine);
    for (a, s, l) in [(4.5, 1.0, 0.1), (1.0, 0.1, 0.1), (1.0, 1.0, 0.0), (f32::NAN, 1.0, 0.1)] {
        assert!(commands::develop::set_export_sharpen(&mut engine, a, s, l).is_err(), "{a} {s} {l}");
    }
    assert!(engine.export_photo.is_none(), "a refused setting sets nothing");
    let bytes = mark_bytes(8, 6);
    assert!(commands::develop::set_export_watermark_pixels(&mut engine, &bytes[..40], 8, 6, 0, 0, 1.0).is_err(), "too few bytes");
    assert!(commands::develop::set_export_watermark_pixels(&mut engine, &bytes, 8, 6, 0, 0, 1.5).is_err(), "opacity past 1");
    let max = engine.texture_pool.max_size();
    let wide = vec![255u8; (max as usize + 1) * 4];
    let refused = commands::develop::set_export_watermark_pixels(&mut engine, &wide, max + 1, 1, 0, 0, 1.0);
    assert!(refused.is_err_and(|e| e.contains("larger than this device")), "a mark wider than the GPU's textures");
    assert!(engine.export_photo.is_none());
    assert_eq!(textures_in_use(&engine), before, "nothing refused holds a texture");

    commands::develop::set_export_watermark_pixels(&mut engine, &bytes, 8, 6, 0, 0, 1.0).expect("mark");
    let first = engine.export_photo.and_then(|p| p.mark).unwrap();
    commands::develop::set_export_watermark_pixels(&mut engine, &bytes, 8, 6, 3, 2, 0.5).expect("a new mark");
    let second = engine.export_photo.and_then(|p| p.mark).unwrap();
    assert_eq!((second.placement.x, second.placement.y, second.placement.opacity), (3, 2, 0.5));
    assert_eq!(textures_in_use(&engine), before + 1, "the old mark's texture is freed");
    let _ = first;
    // A refused replacement keeps the mark there was.
    assert!(commands::develop::set_export_watermark_pixels(&mut engine, &bytes, 8, 6, 0, 0, -1.0).is_err());
    assert_eq!(engine.export_photo.and_then(|p| p.mark), Some(second));
    commands::develop::clear_export_watermark(&mut engine);
    assert_eq!(textures_in_use(&engine), before);

    // A Lab document's composite is encoded CIELAB: refused with a sentence.
    set_sharpen(&mut engine);
    engine.set_document_color_mode(1);
    let refused = block_on(compositor::composite_for_export(&mut engine));
    assert!(refused.is_err_and(|e| e.contains("Lab")));
    assert_no_gpu_errors();
}

/// The 16-bit read and the encode apart (`commands::export::read_export_u16`,
/// `export_u16_size`, `encode_tiff_16`, `encode_png_16`), as Photonamous
/// encodes in a worker, against the joined export's file: the same bytes,
/// with the frame, sharpening and a mark set and without, with the working
/// space and without, for every colour space code and an unknown one.
#[test]
fn the_read_and_the_encode_apart_give_the_joined_export_s_files() {
    let (w, h) = (48u32, 32u32);
    for ws in [false, true] {
        let Some(mut engine) = engine_with_picture(w, h, ws) else { return };
        let bytes = mark_bytes(20, 12);
        for dressed in [false, true] {
            if dressed {
                commands::develop::set_export_frame(&mut engine, &frame_values(w, h)).expect("frame");
                set_sharpen(&mut engine);
                commands::develop::set_export_watermark_pixels(&mut engine, &bytes, 20, 12, 4, 3, 0.8).expect("mark");
            }
            // An unknown code is refused by the read, the encoders and the joined exports alike.
            assert!(block_on(commands::export::read_export_u16(&mut engine, 9)).is_err(), "the read refuses code 9");
            assert!(block_on(compositor::export_tiff_16(&mut engine, 9)).is_err(), "the TIFF refuses code 9");
            assert!(block_on(compositor::export_png_16(&mut engine, 9)).is_err(), "the PNG refuses code 9");
            assert!(commands::export::encode_tiff_16(&[0; 4], 1, 1, 9).is_err(), "the TIFF encoder refuses code 9");
            for code in [0u8, 1, 2, 3, 4] {
                let what = format!("working space {ws}, framed and marked {dressed}, code {code}");
                let (sw, sh) = commands::export::export_u16_size(&engine);
                let pixels = now(commands::export::read_export_u16(&mut engine, code));
                assert_eq!(pixels.len(), (sw * sh * 4) as usize, "{what}: the read is the size's");
                let tiff = commands::export::encode_tiff_16(&pixels, sw, sh, code).expect("TIFF");
                let png = commands::export::encode_png_16(&pixels, sw, sh, code).expect("PNG");
                assert!(tiff == now(compositor::export_tiff_16(&mut engine, code)), "{what}: the TIFF");
                assert!(png == now(compositor::export_png_16(&mut engine, code)), "{what}: the PNG");
            }
            if dressed {
                assert_ne!(commands::export::export_u16_size(&engine), (w, h), "the frame sizes the read");
                commands::develop::clear_export_frame(&mut engine);
                commands::develop::clear_export_sharpen(&mut engine);
                commands::develop::clear_export_watermark(&mut engine);
            }
        }
        assert_no_gpu_errors();
    }
}

/// The converting exports in the same two halves
/// (`commands::export::encode_tiff_16_to`, `encode_png_16_to`), as
/// Photonamous encodes a Display P3 or Rec. 2020 file in a worker on an
/// engine without the working space: the read, then the convert and encode,
/// against `export_tiff_16_to` and `export_png_16_to`'s files, with the
/// frame, sharpening and a mark set and without.
#[test]
fn without_the_working_space_the_read_and_the_converting_encode_give_the_converting_export_s_files() {
    let (w, h) = (48u32, 32u32);
    let Some(mut engine) = engine_with_picture(w, h, false) else { return };
    let bytes = mark_bytes(20, 12);
    for dressed in [false, true] {
        if dressed {
            commands::develop::set_export_frame(&mut engine, &frame_values(w, h)).expect("frame");
            set_sharpen(&mut engine);
            commands::develop::set_export_watermark_pixels(&mut engine, &bytes, 20, 12, 4, 3, 0.8).expect("mark");
        }
        let (sw, sh) = commands::export::export_u16_size(&engine);
        // The picture's numbers are sRGB; the read is the composite's whatever code it is given.
        let pixels = now(commands::export::read_export_u16(&mut engine, 0));
        for code in [1u8, 2] {
            assert!(pixels == now(commands::export::read_export_u16(&mut engine, code)), "framed and marked {dressed}: the read does not depend on code {code}");
        }
        for file in [0u8, 1, 2] {
            let what = format!("framed and marked {dressed}, sRGB to code {file}");
            let tiff = commands::export::encode_tiff_16_to(pixels.clone(), sw, sh, 0, file).expect("TIFF");
            let png = commands::export::encode_png_16_to(pixels.clone(), sw, sh, 0, file).expect("PNG");
            assert!(tiff == now(commands::export::export_tiff_16_to(&mut engine, 0, file)), "{what}: the TIFF");
            assert!(png == now(commands::export::export_png_16_to(&mut engine, 0, file)), "{what}: the PNG");
            // Converted, the file is not the unconverted export's under the same tag.
            if file != 0 {
                assert!(png != now(compositor::export_png_16(&mut engine, file)), "{what}: the PNG is converted");
            }
        }
        if dressed {
            commands::develop::clear_export_frame(&mut engine);
            commands::develop::clear_export_sharpen(&mut engine);
            commands::develop::clear_export_watermark(&mut engine);
        }
    }
    assert_no_gpu_errors();
}
