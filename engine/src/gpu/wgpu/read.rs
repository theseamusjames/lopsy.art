//! Reading a texture back on wgpu: copy it to a buffer, map the buffer,
//! and hand over the bytes once the map has completed.
//!
//! In the browser a map completes after the page has gone round its event
//! loop, so the future is pending until then and the host has to be told
//! what it is waiting for ([`take_waiting_on`]). Outside the browser the
//! device can be made to wait, and the future is ready on its first poll.

use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, Mutex, OnceLock};
use std::task::{Context, Poll};

use lopsy_core::half::f16_to_f32;

use super::context::GpuContext;

/// A row of a texture-to-buffer copy starts on a multiple of this.
const ROW_ALIGNMENT: u32 = 256;

/// The most one readback buffer holds. A read of more is copied out in
/// bands of rows, one buffer each: a device rejects a buffer over its
/// `max_buffer_size` (256 MiB unless more is asked for, less than a 40
/// megapixel layer at 8 bytes a texel), and in the browser a mapped buffer
/// is copied into the wasm memory whole before it can be read.
///
/// Every band's buffer is made, and its copy submitted, when the read
/// starts, and they all exist until each has been mapped and converted in
/// turn: the GPU holds the whole read at once (8 bytes a texel), on
/// purpose. The copy is taken now, so what the texture holds afterwards
/// (the next frame's render) cannot reach it, and the read does not have
/// to hold the texture. A caller that wants less at once reads less: the
/// exports read in strips (`develop::assembly`).
const BAND_BYTES: u64 = 64 << 20;

/// Set by the map callback: whether the buffer mapped.
type Arrival = Arc<Mutex<Option<Result<(), String>>>>;

#[cfg(target_arch = "wasm32")]
thread_local! {
    /// The promise of the read the last pending poll was waiting for.
    static WAITING_ON: std::cell::RefCell<Option<js_sys::Promise>> = const { std::cell::RefCell::new(None) };
}

/// The promise that resolves when the read a task is waiting for has
/// arrived: after a task's poll returns pending, the host awaits this and
/// polls again.
#[cfg(target_arch = "wasm32")]
pub fn take_waiting_on() -> Option<js_sys::Promise> {
    WAITING_ON.with(|waiting| waiting.borrow_mut().take())
}

/// Every wgpu read answers later already, so this only runs `start`. The
/// WebGL backend's counterpart defers the reads `start` begins.
pub fn deferred<R>(start: impl FnOnce() -> R) -> R {
    start()
}

/// Waits for a buffer to map.
struct Mapped {
    arrival: Arrival,
    #[cfg(target_arch = "wasm32")]
    arrived: js_sys::Promise,
    #[cfg(not(target_arch = "wasm32"))]
    device: wgpu::Device,
}

impl Future for Mapped {
    type Output = Result<(), String>;

    fn poll(self: Pin<&mut Self>, _cx: &mut Context<'_>) -> Poll<Self::Output> {
        // Outside the browser nothing completes a map until the device is
        // polled, and it can simply be told to wait.
        #[cfg(not(target_arch = "wasm32"))]
        let _ = self.device.poll(wgpu::PollType::wait_indefinitely());

        if let Some(result) = self.arrival.lock().ok().and_then(|mut slot| slot.take()) {
            return Poll::Ready(result);
        }
        #[cfg(target_arch = "wasm32")]
        WAITING_ON.with(|waiting| *waiting.borrow_mut() = Some(self.arrived.clone()));
        Poll::Pending
    }
}

/// Start the map of `buffer` and return the future of its completion.
fn map(ctx: &GpuContext, buffer: &wgpu::Buffer) -> Mapped {
    let arrival: Arrival = Arc::new(Mutex::new(None));
    let slot = Arc::clone(&arrival);
    let deliver = move |result: Result<(), wgpu::BufferAsyncError>| {
        if let Ok(mut slot) = slot.lock() {
            *slot = Some(result.map_err(|e| format!("Readback failed: {e}")));
        }
    };

    #[cfg(target_arch = "wasm32")]
    {
        let _ = ctx;
        let mut resolve = None;
        let arrived = js_sys::Promise::new(&mut |resolve_fn, _reject| resolve = Some(resolve_fn));
        buffer.map_async(wgpu::MapMode::Read, .., move |result| {
            deliver(result);
            if let Some(resolve) = resolve {
                let _ = resolve.call0(&wasm_bindgen::JsValue::UNDEFINED);
            }
        });
        Mapped { arrival, arrived }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        buffer.map_async(wgpu::MapMode::Read, .., deliver);
        Mapped { arrival, device: ctx.device.clone() }
    }
}

/// The part of a wanted rect that lies inside a texture.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Inside {
    /// Where it starts in the texture.
    x: u32,
    y: u32,
    w: u32,
    h: u32,
    /// Where it starts in the wanted rect.
    dx: u32,
    dy: u32,
}

/// Clip the `w` by `h` rect at `(x, y)` to a texture `tw` by `th`. WebGL
/// reads zeros where a rect leaves the texture; WebGPU rejects the copy.
fn inside(x: i32, y: i32, w: u32, h: u32, tw: u32, th: u32) -> Option<Inside> {
    let x0 = x.max(0) as i64;
    let y0 = y.max(0) as i64;
    let x1 = (x as i64 + w as i64).min(tw as i64);
    let y1 = (y as i64 + h as i64).min(th as i64);
    (x1 > x0 && y1 > y0).then(|| Inside {
        x: x0 as u32,
        y: y0 as u32,
        w: (x1 - x0) as u32,
        h: (y1 - y0) as u32,
        dx: (x0 - x as i64) as u32,
        dy: (y0 - y as i64) as u32,
    })
}

/// Split `rows` rows of `padded_row` bytes into bands of at most
/// `band_bytes` each, as `(first row, row count)`. A band is never less
/// than one row.
fn bands(rows: u32, padded_row: u32, band_bytes: u64) -> impl Iterator<Item = (u32, u32)> {
    let per_band = (band_bytes / u64::from(padded_row.max(1))).clamp(1, u64::from(u32::MAX)) as u32;
    (0..rows).step_by(per_band as usize).map(move |first| (first, per_band.min(rows - first)))
}

/// Copy the `w` by `h` texels of `texture` at `(x, y)` out of the GPU. The
/// future's bytes are `w * h` texels of `bytes_per_texel`, row after row
/// with no padding, and zero where the rect lies outside the texture. The
/// copy is taken now: what the texture holds later does not change it.
pub(in crate::gpu) fn read_texels(
    ctx: &GpuContext,
    texture: &wgpu::Texture,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    bytes_per_texel: u32,
) -> impl Future<Output = Result<Vec<u8>, String>> + 'static {
    let band_bytes = BAND_BYTES.min(ctx.device.limits().max_buffer_size);
    read_texels_in_bands(ctx, texture, x, y, w, h, bytes_per_texel, band_bytes)
}

/// The `w` by `h` half-float RGBA texels of `texture` at `(x, y)` as 8-bit
/// values, clamped to 0..1 and rounded as the WebGL backend converts the
/// floats it reads, laid out as [`read_texels`] lays them out. Each band is
/// converted as it is mapped, as [`read_halves_as_f32`] does.
pub(in crate::gpu) fn read_halves_as_u8(
    ctx: &GpuContext,
    texture: &wgpu::Texture,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
) -> impl Future<Output = Result<Vec<u8>, String>> + 'static {
    let band_bytes = BAND_BYTES.min(ctx.device.limits().max_buffer_size);
    read_converted_in_bands(ctx, texture, x, y, w, h, 8, 4, band_bytes, halves_into_u8)
}

/// As [`read_halves_as_u8`], as 16-bit values, clamped and rounded likewise.
pub(in crate::gpu) fn read_halves_as_u16(
    ctx: &GpuContext,
    texture: &wgpu::Texture,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
) -> impl Future<Output = Result<Vec<u16>, String>> + 'static {
    let band_bytes = BAND_BYTES.min(ctx.device.limits().max_buffer_size);
    read_converted_in_bands(ctx, texture, x, y, w, h, 8, 4, band_bytes, halves_into_u16)
}

/// The `w` by `h` half-float RGBA texels of `texture` at `(x, y)` as 32-bit
/// floats, unclamped, as [`read_texels`] lays them out. Each band is
/// converted as it is mapped, so the result is the only full-size buffer
/// on the CPU: no copy of the half floats is held beside it.
pub(in crate::gpu) fn read_halves_as_f32(
    ctx: &GpuContext,
    texture: &wgpu::Texture,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
) -> impl Future<Output = Result<Vec<f32>, String>> + 'static {
    let band_bytes = BAND_BYTES.min(ctx.device.limits().max_buffer_size);
    // Eight bytes a texel in, four floats out.
    read_converted_in_bands(ctx, texture, x, y, w, h, 8, 4, band_bytes, halves_into_f32)
}

/// [`read_texels`] with no buffer larger than `band_bytes`, or than one
/// row where a row is more.
#[allow(clippy::too_many_arguments)]
fn read_texels_in_bands(
    ctx: &GpuContext,
    texture: &wgpu::Texture,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    bytes_per_texel: u32,
    band_bytes: u64,
) -> impl Future<Output = Result<Vec<u8>, String>> + 'static {
    let copy_bytes: fn(&[u8], &mut [u8]) = |src, dst| dst.copy_from_slice(src);
    read_converted_in_bands(ctx, texture, x, y, w, h, bytes_per_texel, bytes_per_texel as usize, band_bytes, copy_bytes)
}

/// The banded read under [`read_texels`] and [`read_halves_as_f32`]: each
/// texel of `bytes_per_texel` bytes becomes `values_per_texel` values of
/// `T`, a row at a time through `convert` (a row of bytes into its row of
/// values), straight from the mapped band into the result.
#[allow(clippy::too_many_arguments)]
fn read_converted_in_bands<T: Copy + Default + 'static>(
    ctx: &GpuContext,
    texture: &wgpu::Texture,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    bytes_per_texel: u32,
    values_per_texel: usize,
    band_bytes: u64,
    convert: fn(&[u8], &mut [T]),
) -> impl Future<Output = Result<Vec<T>, String>> + 'static {
    let len = w as usize * h as usize * values_per_texel;
    let copy = inside(x, y, w, h, texture.width(), texture.height()).map(|area| {
        let padded_row = (area.w * bytes_per_texel).next_multiple_of(ROW_ALIGNMENT);
        let mut encoder = ctx.device.create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
        let buffers: Vec<(u32, u32, wgpu::Buffer)> = bands(area.h, padded_row, band_bytes)
            .map(|(first_row, rows)| {
                let buffer = ctx.device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("readback"),
                    size: u64::from(padded_row) * u64::from(rows),
                    usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                    mapped_at_creation: false,
                });
                encoder.copy_texture_to_buffer(
                    wgpu::TexelCopyTextureInfo {
                        texture,
                        mip_level: 0,
                        origin: wgpu::Origin3d { x: area.x, y: area.y + first_row, z: 0 },
                        aspect: wgpu::TextureAspect::All,
                    },
                    wgpu::TexelCopyBufferInfo {
                        buffer: &buffer,
                        layout: wgpu::TexelCopyBufferLayout {
                            offset: 0,
                            bytes_per_row: Some(padded_row),
                            rows_per_image: None,
                        },
                    },
                    wgpu::Extent3d { width: area.w, height: rows, depth_or_array_layers: 1 },
                );
                (first_row, rows, buffer)
            })
            .collect();
        ctx.queue.submit([encoder.finish()]);
        let read_bands: Vec<_> = buffers
            .into_iter()
            .map(|(first_row, rows, buffer)| {
                let mapped = map(ctx, &buffer);
                (first_row, rows, buffer, mapped)
            })
            .collect();
        (area, padded_row as usize, read_bands)
    });

    async move {
        let mut texels = vec![T::default(); len];
        let Some((area, padded_row, read_bands)) = copy else {
            return Ok(texels);
        };
        let row_bytes = area.w as usize * bytes_per_texel as usize;
        let row_values = area.w as usize * values_per_texel;
        for (first_row, rows, buffer, mapped) in read_bands {
            mapped.await?;
            {
                let view = buffer.get_mapped_range(..).map_err(|e| format!("Readback failed: {e}"))?;
                for row in 0..rows as usize {
                    let from = row * padded_row;
                    let to = ((area.dy as usize + first_row as usize + row) * w as usize + area.dx as usize) * values_per_texel;
                    convert(&view[from..from + row_bytes], &mut texels[to..to + row_values]);
                }
            }
            buffer.unmap();
            buffer.destroy();
        }
        Ok(texels)
    }
}

/// Half-float texel bytes as 8-bit values: clamped to 0..1 and rounded, as
/// the WebGL backend converts the floats it reads.
fn halves_into_u8(bytes: &[u8], values: &mut [u8]) {
    static TABLE: OnceLock<Box<[u8]>> = OnceLock::new();
    let table = TABLE.get_or_init(|| {
        (0..=u16::MAX).map(|half| (f16_to_f32(half).clamp(0.0, 1.0) * 255.0 + 0.5) as u8).collect()
    });
    for (v, b) in values.iter_mut().zip(bytes.chunks_exact(2)) {
        *v = table[usize::from(u16::from_le_bytes([b[0], b[1]]))];
    }
}

/// Half-float texel bytes as 16-bit values, clamped and rounded likewise.
fn halves_into_u16(bytes: &[u8], values: &mut [u16]) {
    static TABLE: OnceLock<Box<[u16]>> = OnceLock::new();
    let table = TABLE.get_or_init(|| {
        (0..=u16::MAX).map(|half| (f16_to_f32(half).clamp(0.0, 1.0) * 65535.0 + 0.5) as u16).collect()
    });
    for (v, b) in values.iter_mut().zip(bytes.chunks_exact(2)) {
        *v = table[usize::from(u16::from_le_bytes([b[0], b[1]]))];
    }
}

/// Half-float texel bytes as 32-bit floats, unclamped.
fn halves_into_f32(bytes: &[u8], values: &mut [f32]) {
    for (v, b) in values.iter_mut().zip(bytes.chunks_exact(2)) {
        *v = f16_to_f32(u16::from_le_bytes([b[0], b[1]]));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopsy_core::half::f32_to_f16;

    #[test]
    fn a_rect_inside_the_texture_is_copied_whole() {
        assert_eq!(inside(2, 3, 4, 5, 10, 10), Some(Inside { x: 2, y: 3, w: 4, h: 5, dx: 0, dy: 0 }));
    }

    #[test]
    fn a_rect_that_leaves_the_texture_is_clipped_and_placed() {
        // The eyedropper's 5x5 sample centred on texel (1, 0).
        assert_eq!(inside(-1, -2, 5, 5, 10, 10), Some(Inside { x: 0, y: 0, w: 4, h: 3, dx: 1, dy: 2 }));
        assert_eq!(inside(8, 8, 5, 5, 10, 10), Some(Inside { x: 8, y: 8, w: 2, h: 2, dx: 0, dy: 0 }));
        assert_eq!(inside(10, 0, 5, 5, 10, 10), None);
        assert_eq!(inside(-5, 0, 5, 5, 10, 10), None);
        assert_eq!(inside(0, 0, 0, 5, 10, 10), None);
    }

    #[test]
    fn rows_are_split_into_bands_no_larger_than_asked() {
        // The 7928x5352 layer the Magic Wand could not read: one buffer
        // would be 339,787,776 bytes, over the 268,435,456 a device allows.
        let padded_row = (7928u32 * 8).next_multiple_of(ROW_ALIGNMENT);
        let split: Vec<_> = bands(5352, padded_row, BAND_BYTES).collect();
        assert_eq!(split.first(), Some(&(0, 1057)));
        assert_eq!(split.last(), Some(&(5285, 67)));
        assert!(split.iter().all(|&(_, rows)| u64::from(rows) * u64::from(padded_row) <= BAND_BYTES));
        assert!(split.windows(2).all(|pair| pair[0].0 + pair[0].1 == pair[1].0));
        assert_eq!(split.iter().map(|&(_, rows)| rows).sum::<u32>(), 5352);
    }

    #[test]
    fn a_band_is_at_least_a_row_and_a_small_read_is_one_band() {
        assert_eq!(bands(3, 512, 100).collect::<Vec<_>>(), [(0, 1), (1, 1), (2, 1)]);
        assert_eq!(bands(5, 256, 512).collect::<Vec<_>>(), [(0, 2), (2, 2), (4, 1)]);
        assert_eq!(bands(4, 256, BAND_BYTES).collect::<Vec<_>>(), [(0, 4)]);
        assert_eq!(bands(0, 256, BAND_BYTES).count(), 0);
    }

    /// On a real GPU: `cargo test -p lopsy-engine --features native`.
    #[cfg(feature = "native")]
    #[test]
    fn a_read_in_bands_is_the_read_in_one_buffer() {
        fn block_on<F: Future>(future: F) -> F::Output {
            let mut future = std::pin::pin!(future);
            let mut cx = Context::from_waker(std::task::Waker::noop());
            loop {
                if let Poll::Ready(value) = future.as_mut().poll(&mut cx) {
                    return value;
                }
                std::thread::yield_now();
            }
        }
        let ctx = match block_on(GpuContext::headless()) {
            Ok(ctx) => ctx,
            Err(reason) => {
                eprintln!("skipped: no GPU for a readback test ({reason})");
                return;
            }
        };
        let (width, height) = (5u32, 7u32);
        let texture = ctx.device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::COPY_SRC | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        let texels: Vec<u8> =
            (0..height).flat_map(|y| (0..width).flat_map(move |x| [x as u8, y as u8, 200, 255])).collect();
        ctx.queue.write_texture(
            texture.as_image_copy(),
            &texels,
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(width * 4), rows_per_image: None },
            wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        );

        // A row pads to 256 bytes: two rows a band, then the odd one.
        let whole = block_on(read_texels_in_bands(&ctx, &texture, 0, 0, width, height, 4, BAND_BYTES));
        assert_eq!(whole.as_deref(), Ok(texels.as_slice()));
        let banded = block_on(read_texels_in_bands(&ctx, &texture, 0, 0, width, height, 4, 512));
        assert_eq!(banded.as_deref(), Ok(texels.as_slice()));

        // A rect that leaves the texture, split a row at a time.
        let around = block_on(read_texels_in_bands(&ctx, &texture, -1, 5, 3, 4, 4, 1)).expect("readback");
        let row = |y: u8| [[0, 0, 0, 0], [0, y, 200, 255], [1, y, 200, 255]].concat();
        assert_eq!(around, [row(5), row(6), vec![0; 12], vec![0; 12]].concat());

        // Half floats read as f32 a band at a time, with a rect that leaves
        // the texture: the bytes read whole and converted afterwards.
        let halves = ctx.device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::COPY_SRC | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        let values: Vec<f32> = (0..width * height * 4).map(|i| i as f32 * 0.37 - 20.0).collect();
        let bytes: Vec<u8> = values.iter().flat_map(|&v| lopsy_core::half::f32_to_f16(v).to_le_bytes()).collect();
        ctx.queue.write_texture(
            halves.as_image_copy(),
            &bytes,
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(width * 8), rows_per_image: None },
            wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        );
        let whole = block_on(read_texels_in_bands(&ctx, &halves, -1, 2, 4, 6, 8, BAND_BYTES)).expect("readback");
        let mut expected = vec![0f32; whole.len() / 2];
        halves_into_f32(&whole, &mut expected);
        let banded = block_on(read_converted_in_bands(&ctx, &halves, -1, 2, 4, 6, 8, 4, 1, halves_into_f32)).expect("readback");
        assert_eq!(banded, expected);
        assert_eq!(block_on(read_halves_as_f32(&ctx, &halves, -1, 2, 4, 6)).expect("readback"), expected);
        // The 8- and 16-bit reads convert a band at a time too, as the whole bytes would convert.
        let mut eight = vec![0u8; whole.len() / 2];
        halves_into_u8(&whole, &mut eight);
        let banded = block_on(read_converted_in_bands(&ctx, &halves, -1, 2, 4, 6, 8, 4, 1, halves_into_u8)).expect("readback");
        assert_eq!(banded, eight);
        assert_eq!(block_on(read_halves_as_u8(&ctx, &halves, -1, 2, 4, 6)).expect("readback"), eight);
        let mut sixteen = vec![0u16; whole.len() / 2];
        halves_into_u16(&whole, &mut sixteen);
        assert_eq!(block_on(read_halves_as_u16(&ctx, &halves, -1, 2, 4, 6)).expect("readback"), sixteen);
        assert!(expected[4..8].iter().zip(&values[2 * 20..2 * 20 + 4]).all(|(a, b)| (a - b).abs() <= b.abs() / 1024.0 + 1e-3));
    }

    #[test]
    fn halves_convert_as_the_webgl_read_converts_floats() {
        let halves: Vec<u8> = [0.0f32, 1.0, 0.5, 2.0, -1.0, 128.0 / 255.0]
            .iter()
            .flat_map(|&v| f32_to_f16(v).to_le_bytes())
            .collect();
        let mut eight = [0u8; 6];
        halves_into_u8(&halves, &mut eight);
        assert_eq!(eight, [0, 255, 128, 255, 0, 128]);
        let mut sixteen = [0u16; 6];
        halves_into_u16(&halves, &mut sixteen);
        assert_eq!(sixteen[..5], [0, 65535, 32768, 65535, 0]);
    }
}
