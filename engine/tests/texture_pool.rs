//! The texture pool's bound on free textures, on a real GPU with no
//! browser: `cargo test -p lopsy-engine --features native --test texture_pool`.
//!
//! A document whose size changes at every step (Straighten, Perspective)
//! releases textures of sizes never asked for again; the pool must not keep
//! them all, and must still reuse the sizes in rotation without creating
//! textures (`gpu::pool_policy`). A machine with no GPU adapter skips them.

use std::future::Future;
use std::task::{Context, Poll, Waker};

use lopsy_engine::engine::EngineInner;
use lopsy_engine::gpu::context::GpuContext;
use lopsy_engine::gpu::shader::ShaderPrograms;
use lopsy_engine::host;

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
    host::install(host::Host { log: |_, _| {}, now_ms: || 0.0, gpu_lost: |_, _, _| {} });
    let ctx = match block_on(GpuContext::headless()) {
        Ok(ctx) => ctx,
        Err(reason) => {
            eprintln!("skipped: no GPU for a texture pool test ({reason})");
            return None;
        }
    };
    let shaders = ShaderPrograms::compile_all(&ctx).expect("shaders compile");
    let mut engine = EngineInner::new(ctx, shaders).expect("engine starts");
    engine.set_document_size(width, height).expect("document size");
    Some(engine)
}

fn read(engine: &EngineInner, texture: lopsy_engine::gpu::texture_pool::TextureHandle, w: u32, h: u32) -> Vec<f32> {
    block_on(engine.gpu().read_rgba_f32(texture, 0, 0, w, h)).expect("readback")
}

/// A reused texture is transparent however it is first touched, though on
/// wgpu its clear waits for the first pass that draws into it: read, upload
/// into part of it, or draw into part of it.
#[test]
fn a_reused_texture_is_transparent_however_it_is_first_touched() {
    let Some(mut engine) = engine(8, 8) else { return };
    let (w, h) = (8u32, 4u32);
    let filled = |engine: &mut EngineInner| {
        let texture = engine.texture_pool.acquire(w, h).expect("acquire");
        assert!(engine.gpu().clear(texture, [1.0, 0.5, 0.25, 1.0]));
        let gpu_texture = engine.texture_pool.get(texture).cloned().expect("texture");
        engine.texture_pool.release(texture);
        gpu_texture
    };
    let first = filled(&mut engine);
    let again = engine.texture_pool.acquire(w, h).expect("acquire");
    assert_eq!(engine.texture_pool.get(again), Some(&first), "the free texture is reused");
    assert!(read(&engine, again, w, h).iter().all(|&v| v == 0.0), "read first");
    engine.texture_pool.release(again);

    let _ = filled(&mut engine);
    let again = engine.texture_pool.acquire(w, h).expect("acquire");
    engine.texture_pool.upload_rgba_f32(again, 0, 0, 1, 1, &[1.0; 4]).expect("upload");
    let texels = read(&engine, again, w, h);
    assert_eq!(&texels[..4], &[1.0; 4], "the uploaded texel");
    assert!(texels[4..].iter().all(|&v| v == 0.0), "the rest, after an upload into part of it");
    engine.texture_pool.release(again);

    let _ = filled(&mut engine);
    let again = engine.texture_pool.acquire(w, h).expect("acquire");
    assert!(engine.gpu().clear_rect(again, lopsy_core::geometry::Rect::new(0, 0, 1, 1), [1.0; 4]));
    let texels = read(&engine, again, w, h);
    assert_eq!(&texels[..4], &[1.0; 4], "the cleared texel");
    assert!(texels[4..].iter().all(|&v| v == 0.0), "the rest, after a pass into part of it");
    engine.texture_pool.release(again);
}

#[test]
fn a_stream_of_distinct_sizes_is_not_kept() {
    let Some(mut engine) = engine(64, 64) else { return };
    let pool = &mut engine.texture_pool;
    let held = [pool.acquire(2048, 1300).expect("acquire"), pool.acquire(1024, 1024).expect("acquire")];
    let start = pool.live_entry_count();
    let free_at_start = pool.free_entry_count();
    let mut most = start;
    for i in 0..60 {
        let handle = pool.acquire(2048, 1300 + i).expect("acquire");
        most = most.max(pool.live_entry_count());
        pool.release(handle);
    }
    // Each is about 2.7 million texels, so the floor of about 8.4 million
    // keeps three of them free; with what is held in use (3.7 million) under
    // the floor, the floor is the bound. Without it, all 60 stayed.
    assert!(most <= start + 4, "{most} textures at most, from {start}");
    let probe = pool.acquire(16, 16).expect("acquire");
    let free = pool.free_entry_count();
    assert!(free <= free_at_start + 3, "{free} free after the stream, {free_at_start} before it");
    pool.release(probe);
    for handle in held {
        pool.release(handle);
    }
}

#[test]
fn the_sizes_in_rotation_are_reused_with_stale_sizes_present() {
    // Six million texels a document texture: the composite and two scratch
    // textures in use (18 million) are what bound the free ones here, above
    // the floor, as in a large photo.
    let (w, h) = (3000, 2000);
    let Some(mut engine) = engine(w, h) else { return };
    let pool = &mut engine.texture_pool;
    // Sizes the document has left behind, two of each.
    for i in 0..20 {
        let a = pool.acquire(w, 1900 + i).expect("acquire");
        let b = pool.acquire(w, 1900 + i).expect("acquire");
        pool.release(a);
        pool.release(b);
    }
    // A frame's temporaries: two at the document's size and one at half,
    // 13.5 million texels free between frames.
    let mut previous = None;
    let mut counts = Vec::new();
    for round in 0..8 {
        let handles = [
            pool.acquire(w, h).expect("acquire"),
            pool.acquire(w, h).expect("acquire"),
            pool.acquire(w / 2, h / 2).expect("acquire"),
        ];
        let textures: Vec<_> = handles.iter().map(|&handle| pool.get(handle).cloned().expect("texture")).collect();
        for handle in handles {
            pool.release(handle);
        }
        counts.push(pool.live_entry_count());
        if round > 0 {
            assert_eq!(previous.as_ref(), Some(&textures), "round {round} created a texture the last round had");
        }
        previous = Some(textures);
    }
    assert!(counts.windows(2).skip(1).all(|pair| pair[0] == pair[1]), "live textures by round: {counts:?}");
}

/// A one- or two-channel texture is its own kind: never handed out for a
/// four-channel one of the same size or the other way round, drawn into
/// like any other, and refused an upload of RGBA rows.
#[test]
fn textures_of_fewer_channels_are_kept_apart_and_drawn_into() {
    use lopsy_engine::gpu::Channels;
    let Some(mut engine) = engine(8, 8) else { return };
    let (w, h) = (8u32, 4u32);
    let one = engine.texture_pool.acquire_channels(w, h, Channels::R).expect("acquire");
    let one_texture = engine.texture_pool.get(one).cloned().expect("texture");
    engine.texture_pool.release(one);
    let four = engine.texture_pool.acquire(w, h).expect("acquire");
    assert_ne!(engine.texture_pool.get(four), Some(&one_texture), "a free one-channel texture is not a four-channel one");
    let again = engine.texture_pool.acquire_channels(w, h, Channels::R).expect("acquire");
    assert_eq!(engine.texture_pool.get(again), Some(&one_texture), "a free one-channel texture is reused for one");
    assert!(engine.texture_pool.upload_rgba_f32(again, 0, 0, 1, 1, &[1.0; 4]).is_err(), "no RGBA upload into one channel");
    assert!(engine.gpu().clear(again, [0.5, 0.25, 0.0, 1.0]), "a pass draws into it");
    let two = engine.texture_pool.acquire_channels(w, h, Channels::Rg).expect("acquire");
    assert!(engine.gpu().clear(two, [0.5, 0.25, 0.0, 1.0]), "and into a two-channel one");
    for handle in [again, two, four] {
        engine.texture_pool.release(handle);
    }
}

/// A handle kept after its release names nothing once its texture has a
/// new owner: the pool answers `None`, a pass that binds it does not draw,
/// a second release changes nothing, and each is counted.
#[test]
fn a_released_handle_is_stale_once_its_texture_is_reused() {
    let Some(mut engine) = engine(8, 8) else { return };
    let (w, h) = (8u32, 4u32);
    let old = engine.texture_pool.acquire(w, h).expect("acquire");
    engine.texture_pool.release(old);
    let new = engine.texture_pool.acquire(w, h).expect("acquire");
    assert_ne!(old, new, "the reused texture's handle is new");
    assert_eq!(engine.texture_pool.misuse_count(), 0);
    assert!(engine.texture_pool.get(old).is_none(), "the old handle names nothing");
    assert!(engine.texture_pool.get(new).is_some(), "the new one names the texture");
    assert!(!engine.gpu().clear(old, [1.0; 4]), "a pass into the old handle does not draw");
    engine.texture_pool.release(old);
    assert!(engine.texture_pool.get(new).is_some(), "releasing the old handle leaves the new owner's texture in use");
    let other = engine.texture_pool.acquire(w, h).expect("acquire");
    assert_ne!(engine.texture_pool.get(other), engine.texture_pool.get(new), "and the pool does not hand it out again");
    assert!(engine.texture_pool.misuse_count() >= 3, "each misuse is counted: {}", engine.texture_pool.misuse_count());
    engine.texture_pool.release(new);
    engine.texture_pool.release(new);
    let before = engine.texture_pool.misuse_count();
    engine.texture_pool.release(new);
    assert_eq!(engine.texture_pool.misuse_count(), before + 1, "a release twice is counted");
    engine.texture_pool.release(other);
}
