//! A review harness for noise reduction: real RAW files through the real
//! develop chain on a native GPU, written out as PNG pictures and a table of
//! measurements for a person to look at. It asserts nothing about pixel
//! values, only that every render succeeded and the engine logged no
//! errors.
//!
//! ```text
//! cd engine
//! LOPSY_NOISE_REVIEW=/path/to/plan.txt cargo test --release -p lopsy-engine --features native --test noise_review -- --nocapture
//! ```
//!
//! Without `LOPSY_NOISE_REVIEW` the test notes that and passes. It needs
//! `--features native` (`required-features` in `Cargo.toml`), as the other
//! GPU tests do.
//!
//! # The plan
//!
//! Plain text, one directive per line; `#` starts a comment and blank lines
//! are ignored. The whole plan is read before anything renders, so the order
//! of `out`, `variant` and `file` does not matter, except that a region
//! belongs to the `file` above it.
//!
//! ```text
//! out <directory>                         # where pictures and the table go (created if missing)
//! variant <name> <7 detail values>        # set_image_detail's values: amount radius edges nrLuminance nrColor nrDetail pixelScale
//! file <label> <iso> <path to a RAW file> # starts a file; the label names its outputs (never the file's own name)
//! overview                                # the whole frame, binned to a long edge >= 1600, develop defaults, no detail settings
//! crop <name> <cx> <cy> [size]            # a size×size crop (default 512) centred at the fractions (cx, cy) of the oriented frame, at full size
//! flat <name> <cx> <cy> [size]            # a crop (default 128) also measured as a flat area
//! texture <name> <cx> <cy> [size]         # a crop (default 128) also measured as texture
//! ```
//!
//! The variant `off` always exists and comes first: no detail settings at
//! all (`clear_image_detail`). A variant's seventh value is replaced by the
//! real pixel scale, 1.0 for these full-size crops. Every variant applies to
//! every region of every file.
//!
//! # A crop
//!
//! The crop's rectangle grown by `MARGIN` pixels on every side (clipped to
//! the frame) is rendered from the plane band by band at the frame's own
//! size (`lopsy_core::raw::plan_window_bands`, `render_linear_band`), so the
//! neighbourhood stages read real pixels at the crop's edges. Each variant
//! develops that window on a fresh engine with the file's develop defaults
//! and the working space on, read as `composite_for_export_u16` renders it
//! (16-bit sRGB, as Photonamous renders an sRGB file), and the crop is cut
//! out of it. The window is developed as a document of its own, not as a
//! tile of the whole frame (`set_document_region` is not used): with only
//! detail settings nothing in the chain depends on where the window is.
//!
//! # What it writes in `out`
//!
//! - `<label>_iso<iso>_<region>_<variant>.png`: each region at each variant,
//!   16-bit sRGB.
//! - `<label>_iso<iso>_<region>_sheet.png`: every variant of a region left
//!   to right in plan order (`off` first), with a `GUTTER`-pixel mid-grey
//!   gutter between them, to compare at 100 %.
//! - `<label>_iso<iso>_overview.png`: the binned whole frame, nothing drawn
//!   on it; each region's pixel rectangle is printed instead.
//! - `measurements.tsv`: for every `flat` and `texture` region and every
//!   variant, measured on the encoded output as floats 0..1:
//!   - `mean_luma`: mean Rec. 709 luma of the encoded values;
//!   - `luma_noise`: standard deviation of luma minus its 5×5 mean
//!     (edge-clamped), ×1000;
//!   - `luma_blotch`: standard deviation of the 8×8 block means of luma
//!     after removing their least-squares plane, ×1000;
//!   - `chroma_noise`, `chroma_blotch`: the same for chroma (R − luma,
//!     B − luma), the root of the sum of both components' squares;
//!   - `detail`: mean absolute 4-neighbour Laplacian of luma, ×1000.
//!
//! Nothing it writes names a sample file or its path: the label stands in.

use std::fmt::Write as _;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::task::{Context, Poll, Waker};
use std::time::Instant;

use lopsy_core::color::ColorSpace;
use lopsy_core::raw::settings::RawDevelopSettings;
use lopsy_core::raw::{self, RawFormatId};
use lopsy_engine::engine::EngineInner;
use lopsy_engine::gpu::context::GpuContext;
use lopsy_engine::gpu::shader::ShaderPrograms;
use lopsy_engine::{commands, document::compositor, host};

const PLAN_VAR: &str = "LOPSY_NOISE_REVIEW";
/// Pixels of real neighbourhood rendered round a crop on every side.
const MARGIN: u32 = 160;
/// The most bands a window is rendered in.
const MAX_BANDS: u32 = 4;
/// The overview's long edge is at least this.
const OVERVIEW_LONG_EDGE: u32 = 1600;
/// The grey gutter between a sheet's variants, in pixels.
const GUTTER: u32 = 4;
const GUTTER_GREY: u16 = 32768;
const DEFAULT_CROP_SIZE: u32 = 512;
const DEFAULT_MEASURED_SIZE: u32 = 128;
const BLOCK: usize = 8;

thread_local! {
    /// Errors the engine logged on this thread (see `render.rs`).
    static ERRORS: std::cell::RefCell<Vec<String>> = const { std::cell::RefCell::new(Vec::new()) };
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

// ---------------------------------------------------------------- the plan

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Kind {
    Crop,
    Flat,
    Texture,
}

impl Kind {
    fn as_str(self) -> &'static str {
        match self {
            Kind::Crop => "crop",
            Kind::Flat => "flat",
            Kind::Texture => "texture",
        }
    }
}

#[derive(Debug)]
struct Region {
    kind: Kind,
    name: String,
    cx: f32,
    cy: f32,
    size: u32,
}

#[derive(Debug)]
struct FileEntry {
    label: String,
    iso: u32,
    path: PathBuf,
    overview: bool,
    regions: Vec<Region>,
}

#[derive(Debug)]
struct Variant {
    name: String,
    /// `None` is `off`: no detail settings at all.
    values: Option<[f32; 7]>,
}

#[derive(Debug)]
struct Plan {
    out: PathBuf,
    variants: Vec<Variant>,
    files: Vec<FileEntry>,
}

/// A name used in output file names: letters, digits, `-` and `_` only.
fn check_name(what: &str, name: &str) -> Result<(), String> {
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err(format!("{what} {name:?}: use letters, digits, '-' and '_' only"));
    }
    Ok(())
}

fn parse_plan(text: &str) -> Result<Plan, String> {
    let mut out = None;
    let mut variants = vec![Variant { name: "off".into(), values: None }];
    let mut files: Vec<FileEntry> = Vec::new();
    for (number, raw_line) in text.lines().enumerate() {
        let line = raw_line.split('#').next().unwrap_or("").trim();
        if line.is_empty() {
            continue;
        }
        let at = |e: String| format!("plan line {}: {e}", number + 1);
        let mut words = line.split_whitespace();
        let directive = words.next().unwrap_or_default();
        let number_of = |w: Option<&str>, what: &str| -> Result<f32, String> {
            w.and_then(|w| w.parse::<f32>().ok()).filter(|v| v.is_finite()).ok_or_else(|| format!("{directive}: {what} must be a number"))
        };
        match directive {
            "out" => {
                let rest = line["out".len()..].trim();
                if rest.is_empty() {
                    return Err(at("out needs a directory".into()));
                }
                out = Some(PathBuf::from(rest));
            }
            "variant" => {
                let name = words.next().ok_or_else(|| at("variant needs a name".into()))?;
                check_name("variant", name).map_err(at)?;
                if variants.iter().any(|v| v.name == name) {
                    return Err(at(format!("variant {name:?} is already defined ('off' always is)")));
                }
                let values: Vec<&str> = words.collect();
                if values.len() != 7 {
                    return Err(at(format!("variant {name} needs 7 detail values, has {}", values.len())));
                }
                let mut v = [0.0f32; 7];
                for (slot, w) in v.iter_mut().zip(&values) {
                    *slot = number_of(Some(w), "a detail value").map_err(at)?;
                }
                variants.push(Variant { name: name.into(), values: Some(v) });
            }
            "file" => {
                let mut parts = line.splitn(4, char::is_whitespace).filter(|p| !p.is_empty());
                parts.next();
                let label = parts.next().ok_or_else(|| at("file needs a label".into()))?;
                check_name("label", label).map_err(at)?;
                let iso = parts.next().and_then(|w| w.parse::<u32>().ok()).ok_or_else(|| at("file needs an ISO (a whole number)".into()))?;
                let path = parts.next().map(str::trim).filter(|p| !p.is_empty()).ok_or_else(|| at("file needs a path".into()))?;
                if files.iter().any(|f| f.label == label) {
                    return Err(at(format!("label {label:?} is used twice")));
                }
                files.push(FileEntry { label: label.into(), iso, path: PathBuf::from(path), overview: false, regions: Vec::new() });
            }
            "overview" => {
                let file = files.last_mut().ok_or_else(|| at("overview before any file".into()))?;
                file.overview = true;
            }
            "crop" | "flat" | "texture" => {
                let kind = match directive {
                    "crop" => Kind::Crop,
                    "flat" => Kind::Flat,
                    _ => Kind::Texture,
                };
                let name = words.next().ok_or_else(|| at(format!("{directive} needs a name")))?;
                check_name(directive, name).map_err(at)?;
                if name == "overview" {
                    return Err(at("a region cannot be called 'overview'".into()));
                }
                let cx = number_of(words.next(), "cx").map_err(at)?;
                let cy = number_of(words.next(), "cy").map_err(at)?;
                if !(0.0..=1.0).contains(&cx) || !(0.0..=1.0).contains(&cy) {
                    return Err(at(format!("{directive} {name}: cx and cy are fractions of the frame, 0..1")));
                }
                let default = if kind == Kind::Crop { DEFAULT_CROP_SIZE } else { DEFAULT_MEASURED_SIZE };
                let size = match words.next() {
                    Some(w) => w.parse::<u32>().ok().filter(|s| *s > 0).ok_or_else(|| at(format!("{directive} {name}: size must be a positive whole number")))?,
                    None => default,
                };
                if let Some(extra) = words.next() {
                    return Err(at(format!("{directive} {name}: unexpected {extra:?}")));
                }
                let file = files.last_mut().ok_or_else(|| at(format!("{directive} before any file")))?;
                if file.regions.iter().any(|r| r.name == name) {
                    return Err(at(format!("region {name:?} is used twice in this file")));
                }
                file.regions.push(Region { kind, name: name.into(), cx, cy, size });
            }
            other => return Err(at(format!("unknown directive {other:?}"))),
        }
    }
    let out = out.ok_or("the plan has no 'out' directory")?;
    if files.is_empty() {
        return Err("the plan has no 'file'".into());
    }
    Ok(Plan { out, variants, files })
}

// ------------------------------------------------------------- rendering

/// A rectangle of the oriented frame: x, y, width, height.
type Rect = (u32, u32, u32, u32);

/// The crop's rectangle: `size`×`size` centred at (`cx`, `cy`) of the
/// frame, moved inside it.
fn crop_rect(region: &Region, width: u32, height: u32) -> Result<Rect, String> {
    let s = region.size;
    if s > width || s > height {
        return Err(format!("{} {}: {s}×{s} does not fit the {width}×{height} frame", region.kind.as_str(), region.name));
    }
    let place = |c: f32, whole: u32| ((c * whole as f32 - s as f32 / 2.0).round().max(0.0) as u32).min(whole - s);
    Ok((place(region.cx, width), place(region.cy, height), s, s))
}

/// The crop grown by `MARGIN` on every side, clipped to the frame.
fn window_for(crop: Rect, width: u32, height: u32) -> Rect {
    let (x, y, w, h) = crop;
    let x0 = x.saturating_sub(MARGIN);
    let y0 = y.saturating_sub(MARGIN);
    let x1 = (x + w + MARGIN).min(width);
    let y1 = (y + h + MARGIN).min(height);
    (x0, y0, x1 - x0, y1 - y0)
}

/// Linear camera RGB of `window` at the frame's own size, RGBA f32, put
/// together from the planned bands, each clipped to the window.
fn render_window(prepared: &raw::PreparedRaw, window: Rect) -> Result<Vec<f32>, String> {
    let (wx, wy, ww, wh) = window;
    let d = &prepared.description;
    let row = (d.plane_width * d.samples_per_pixel) as usize;
    let plane = prepared.plane();
    let mut out = vec![f32::NAN; (ww * wh * 4) as usize];
    let bands = raw::plan_window_bands(prepared.format, &prepared.params_json, wx, wy, ww, wh, MAX_BANDS)?;
    for b in &bands {
        let src = &plane[b.src_y0 as usize * row..b.src_y1 as usize * row];
        let px = raw::render_linear_band(prepared.format, src, &prepared.params_json, *b)?;
        for y in px.y.max(wy)..(px.y + px.height).min(wy + wh) {
            for x in px.x.max(wx)..(px.x + px.width).min(wx + ww) {
                let from = (((y - px.y) * px.width + x - px.x) * 4) as usize;
                let at = (((y - wy) * ww + x - wx) * 4) as usize;
                out[at..at + 4].copy_from_slice(&px.pixels[from..from + 4]);
            }
        }
    }
    assert!(out.iter().all(|v| !v.is_nan()), "the window's bands left texels of a {ww}×{wh} window unwritten");
    Ok(out)
}

fn new_engine(width: u32, height: u32) -> Result<EngineInner, String> {
    host::install(host::Host { log: record, now_ms: || 0.0, gpu_lost: |_, _, _| {} });
    ERRORS.with_borrow_mut(Vec::clear);
    let ctx = block_on(GpuContext::headless()).map_err(|reason| format!("no GPU ({reason})"))?;
    let shaders = ShaderPrograms::compile_all(&ctx)?;
    let mut engine = EngineInner::new(ctx, shaders)?;
    engine.set_document_size(width, height)?;
    Ok(engine)
}

/// Develop `linear` (RGBA f32, `width`×`height`) with the file's defaults,
/// the working space on and `detail` (none for `off`), read as 16-bit sRGB.
fn develop(width: u32, height: u32, linear: &[f32], defaults: &RawDevelopSettings, detail: Option<[f32; 7]>, what: &str) -> Vec<u16> {
    let mut engine = new_engine(width, height).unwrap_or_else(|e| panic!("{what}: {e}"));
    let layer = format!(
        r#"{{"id":"photo","name":"photo","layer_type":"Raster","visible":true,"locked":false,
            "opacity":1,"blend_mode":"Normal","x":0,"y":0,"width":{width},"height":{height},
            "clip_to_below":false,"mask":null}}"#,
    );
    commands::layer::add_layer(&mut engine, &layer).unwrap_or_else(|e| panic!("{what}: layer: {e}"));
    commands::layer::upload_layer_pixels_f32_rect(&mut engine, "photo", width, height, 0, 0, width, height, linear)
        .unwrap_or_else(|e| panic!("{what}: pixels: {e}"));
    let raw_json = serde_json::to_string(defaults).expect("settings JSON");
    commands::develop::set_raw_develop_json_whole(&mut engine, &raw_json).unwrap_or_else(|e| panic!("{what}: raw develop: {e}"));
    commands::develop::set_develop_working_space(&mut engine, true, 0).unwrap_or_else(|e| panic!("{what}: working space: {e}"));
    match detail {
        Some(values) => commands::develop::set_image_detail(&mut engine, &values).unwrap_or_else(|e| panic!("{what}: detail: {e}")),
        None => commands::develop::clear_image_detail(&mut engine),
    }
    let pixels = block_on(compositor::composite_for_export_u16(&mut engine)).unwrap_or_else(|e| panic!("{what}: export: {e}"));
    let errors = ERRORS.with_borrow(Vec::clone);
    assert!(errors.is_empty(), "{what}: the engine logged errors: {errors:#?}");
    assert_eq!(pixels.len(), (width * height * 4) as usize, "{what}: export size");
    pixels
}

/// `rect` of a `width`-wide RGBA u16 picture.
fn cut(pixels: &[u16], width: u32, rect: Rect) -> Vec<u16> {
    let (x, y, w, h) = rect;
    let mut out = Vec::with_capacity((w * h * 4) as usize);
    for row in y..y + h {
        let at = ((row * width + x) * 4) as usize;
        out.extend_from_slice(&pixels[at..at + (w * 4) as usize]);
    }
    out
}

/// Every picture side by side, left to right, `GUTTER` grey pixels apart.
/// All are `size`×`size`.
fn sheet(pictures: &[Vec<u16>], size: u32) -> (u32, Vec<u16>) {
    let n = pictures.len() as u32;
    let width = n * size + (n - 1) * GUTTER;
    let mut out = vec![GUTTER_GREY; (width * size * 4) as usize];
    for p in out.chunks_exact_mut(4) {
        p[3] = 65535;
    }
    for (i, picture) in pictures.iter().enumerate() {
        let x0 = i as u32 * (size + GUTTER);
        for y in 0..size {
            let from = (y * size * 4) as usize;
            let at = ((y * width + x0) * 4) as usize;
            out[at..at + (size * 4) as usize].copy_from_slice(&picture[from..from + (size * 4) as usize]);
        }
    }
    (width, out)
}

fn write_png(dir: &Path, name: &str, pixels: &[u16], width: u32, height: u32) {
    let bytes = lopsy_core::export::encode_png_16(pixels, width, height, ColorSpace::Srgb).unwrap_or_else(|e| panic!("{name}: {e}"));
    std::fs::write(dir.join(name), bytes).unwrap_or_else(|e| panic!("write {name}: {e}"));
}

// ----------------------------------------------------------- measurements

#[derive(Clone, Copy, Debug)]
struct Measures {
    mean_luma: f64,
    luma_noise: f64,
    luma_blotch: f64,
    chroma_noise: f64,
    chroma_blotch: f64,
    detail: f64,
}

/// One channel of a `w`×`h` image, row by row.
struct Channel<'a> {
    v: &'a [f64],
    w: usize,
    h: usize,
}

impl Channel<'_> {
    fn at(&self, x: isize, y: isize) -> f64 {
        let x = x.clamp(0, self.w as isize - 1) as usize;
        let y = y.clamp(0, self.h as isize - 1) as usize;
        self.v[y * self.w + x]
    }
}

fn std_dev(values: impl Iterator<Item = f64> + Clone) -> f64 {
    let n = values.clone().count().max(1) as f64;
    let mean = values.clone().sum::<f64>() / n;
    (values.map(|v| (v - mean) * (v - mean)).sum::<f64>() / n).sqrt()
}

/// The standard deviation of each value minus the mean of its 5×5
/// neighbourhood (edge-clamped).
fn high_pass_noise(c: &Channel) -> f64 {
    let mut residual = Vec::with_capacity(c.w * c.h);
    for y in 0..c.h as isize {
        for x in 0..c.w as isize {
            let mut sum = 0.0;
            for dy in -2..=2 {
                for dx in -2..=2 {
                    sum += c.at(x + dx, y + dy);
                }
            }
            residual.push(c.at(x, y) - sum / 25.0);
        }
    }
    std_dev(residual.iter().copied())
}

/// The standard deviation of the `BLOCK`×`BLOCK` block means after
/// removing their least-squares plane a + b·x + c·y. NaN when the region
/// holds no whole block.
fn blotch(c: &Channel) -> f64 {
    let (bw, bh) = (c.w / BLOCK, c.h / BLOCK);
    if bw == 0 || bh == 0 {
        return f64::NAN;
    }
    let mut means = Vec::with_capacity(bw * bh);
    for by in 0..bh {
        for bx in 0..bw {
            let mut sum = 0.0;
            for y in by * BLOCK..(by + 1) * BLOCK {
                for x in bx * BLOCK..(bx + 1) * BLOCK {
                    sum += c.v[y * c.w + x];
                }
            }
            means.push(sum / (BLOCK * BLOCK) as f64);
        }
    }
    // On a full grid with centred coordinates, x, y and 1 are orthogonal,
    // so the least-squares plane's terms are independent projections.
    let xc = |bx: usize| bx as f64 - (bw as f64 - 1.0) / 2.0;
    let yc = |by: usize| by as f64 - (bh as f64 - 1.0) / 2.0;
    let a = means.iter().sum::<f64>() / means.len() as f64;
    let (mut sxv, mut sxx, mut syv, mut syy) = (0.0, 0.0, 0.0, 0.0);
    for by in 0..bh {
        for bx in 0..bw {
            let v = means[by * bw + bx] - a;
            sxv += xc(bx) * v;
            sxx += xc(bx) * xc(bx);
            syv += yc(by) * v;
            syy += yc(by) * yc(by);
        }
    }
    let b = if sxx > 0.0 { sxv / sxx } else { 0.0 };
    let cc = if syy > 0.0 { syv / syy } else { 0.0 };
    let residual: Vec<f64> = (0..bh).flat_map(|by| (0..bw).map(move |bx| (bx, by))).map(|(bx, by)| means[by * bw + bx] - a - b * xc(bx) - cc * yc(by)).collect();
    std_dev(residual.iter().copied())
}

/// The mean absolute 4-neighbour Laplacian (edge-clamped).
fn laplacian(c: &Channel) -> f64 {
    let mut sum = 0.0;
    for y in 0..c.h as isize {
        for x in 0..c.w as isize {
            sum += (4.0 * c.at(x, y) - c.at(x - 1, y) - c.at(x + 1, y) - c.at(x, y - 1) - c.at(x, y + 1)).abs();
        }
    }
    sum / (c.w * c.h) as f64
}

/// The measures of a `size`×`size` 16-bit sRGB RGBA picture.
fn measure(pixels: &[u16], size: u32) -> Measures {
    let n = (size * size) as usize;
    let (mut luma, mut cr, mut cb) = (Vec::with_capacity(n), Vec::with_capacity(n), Vec::with_capacity(n));
    for p in pixels.chunks_exact(4) {
        let [r, g, b] = [p[0], p[1], p[2]].map(|v| f64::from(v) / 65535.0);
        let l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        luma.push(l);
        cr.push(r - l);
        cb.push(b - l);
    }
    let s = size as usize;
    let (l, r, b) = (Channel { v: &luma, w: s, h: s }, Channel { v: &cr, w: s, h: s }, Channel { v: &cb, w: s, h: s });
    let pair = |f: fn(&Channel) -> f64| f(&r).hypot(f(&b));
    Measures {
        mean_luma: luma.iter().sum::<f64>() / n as f64,
        luma_noise: high_pass_noise(&l) * 1000.0,
        luma_blotch: blotch(&l) * 1000.0,
        chroma_noise: pair(high_pass_noise) * 1000.0,
        chroma_blotch: pair(blotch) * 1000.0,
        detail: laplacian(&l) * 1000.0,
    }
}

// ------------------------------------------------------------------ the run

fn seconds(since: Instant) -> f64 {
    since.elapsed().as_secs_f64()
}

/// Every region of one file, at every variant; rows of the table.
fn review_file(plan: &Plan, file: &FileEntry, table: &mut String) {
    let tag = format!("{}_iso{}", file.label, file.iso);
    let started = Instant::now();
    let bytes = std::fs::read(&file.path).unwrap_or_else(|e| panic!("{}: cannot read its file: {e}", file.label));
    let prepared = raw::prepare(&bytes).unwrap_or_else(|e| panic!("{}: does not prepare: {e}", file.label));
    drop(bytes);
    let d = &prepared.description;
    let (width, height) = (d.width, d.height);
    let format: RawFormatId = prepared.format;
    println!("{tag}: {} {width}×{height}, prepared in {:.2} s", format.as_str(), seconds(started));

    let rects: Vec<Rect> = file.regions.iter().map(|r| crop_rect(r, width, height).unwrap_or_else(|e| panic!("{tag}: {e}"))).collect();
    for (region, (x, y, w, h)) in file.regions.iter().zip(&rects) {
        println!("{tag}: {} {}: x {x} y {y}, {w}×{h} (centre {:.3}, {:.3} of the frame)", region.kind.as_str(), region.name, region.cx, region.cy);
    }

    if file.overview {
        let t = Instant::now();
        let (bw, bh, linear) = raw::render_binned_linear(format, prepared.plane(), &prepared.params_json, OVERVIEW_LONG_EDGE)
            .unwrap_or_else(|e| panic!("{tag}: binned view: {e}"));
        let pixels = develop(bw, bh, &linear, &d.develop_defaults, None, &format!("{tag} overview"));
        write_png(&plan.out, &format!("{tag}_overview.png"), &pixels, bw, bh);
        println!("{tag}: overview {bw}×{bh} in {:.2} s", seconds(t));
    }

    for (region, &crop) in file.regions.iter().zip(&rects) {
        let window = window_for(crop, width, height);
        let t = Instant::now();
        let linear = render_window(&prepared, window).unwrap_or_else(|e| panic!("{tag} {}: window: {e}", region.name));
        println!("{tag}: {} window {}×{} rendered from the plane in {:.2} s", region.name, window.2, window.3, seconds(t));
        let inside = (crop.0 - window.0, crop.1 - window.1, crop.2, crop.3);
        let mut pictures = Vec::with_capacity(plan.variants.len());
        for variant in &plan.variants {
            let detail = variant.values.map(|mut v| {
                v[6] = 1.0;
                v
            });
            let what = format!("{tag} {} {}", region.name, variant.name);
            let t = Instant::now();
            let developed = develop(window.2, window.3, &linear, &d.develop_defaults, detail, &what);
            let picture = cut(&developed, window.2, inside);
            println!("{what}: developed in {:.2} s", seconds(t));
            write_png(&plan.out, &format!("{tag}_{}_{}.png", region.name, variant.name), &picture, crop.2, crop.3);
            if region.kind != Kind::Crop {
                let m = measure(&picture, region.size);
                let _ = writeln!(
                    table,
                    "{}\t{}\t{}\t{}\t{}\t{:.4}\t{:.3}\t{:.3}\t{:.3}\t{:.3}\t{:.3}",
                    file.label,
                    file.iso,
                    region.kind.as_str(),
                    region.name,
                    variant.name,
                    m.mean_luma,
                    m.luma_noise,
                    m.luma_blotch,
                    m.chroma_noise,
                    m.chroma_blotch,
                    m.detail
                );
            }
            pictures.push(picture);
        }
        let (sheet_width, sheet_pixels) = sheet(&pictures, region.size);
        write_png(&plan.out, &format!("{tag}_{}_sheet.png", region.name), &sheet_pixels, sheet_width, region.size);
    }
    println!("{tag}: done in {:.2} s", seconds(started));
}

#[test]
fn noise_reduction_review() {
    let Ok(plan_path) = std::env::var(PLAN_VAR) else {
        eprintln!("{PLAN_VAR} not set; skipping the noise reduction review (set it to a plan file: see the header of tests/noise_review.rs)");
        return;
    };
    let text = std::fs::read_to_string(&plan_path).unwrap_or_else(|e| panic!("{PLAN_VAR}: cannot read the plan: {e}"));
    let plan = parse_plan(&text).unwrap_or_else(|e| panic!("{PLAN_VAR}: {e}"));
    std::fs::create_dir_all(&plan.out).unwrap_or_else(|e| panic!("out {}: {e}", plan.out.display()));
    let started = Instant::now();
    let mut table = String::from("label\tiso\tkind\tregion\tvariant\tmean_luma\tluma_noise\tluma_blotch\tchroma_noise\tchroma_blotch\tdetail\n");
    for file in &plan.files {
        review_file(&plan, file, &mut table);
    }
    std::fs::write(plan.out.join("measurements.tsv"), &table).expect("write measurements.tsv");
    println!("\n{table}");
    println!("noise review: {} file(s), {} variant(s), written to {} in {:.2} s", plan.files.len(), plan.variants.len(), plan.out.display(), seconds(started));
}

#[test]
fn a_plan_parses_and_the_measures_see_noise() {
    let plan = parse_plan(
        "# a plan\nout /x/y\nvariant nr30 0 1 0 30 30 50 1\nfile a 1000 /p/q r.RAF\noverview\ncrop c 0.5 0.5\nflat sky 0.2 0.1 64 # comment\ntexture t 0.7 0.6\n",
    )
    .expect("parses");
    assert_eq!(plan.variants.iter().map(|v| v.name.as_str()).collect::<Vec<_>>(), ["off", "nr30"]);
    assert_eq!(plan.files[0].path, PathBuf::from("/p/q r.RAF"));
    assert!(plan.files[0].overview);
    let sizes: Vec<u32> = plan.files[0].regions.iter().map(|r| r.size).collect();
    assert_eq!(sizes, [512, 64, 128]);
    assert!(parse_plan("out /x\nvariant off 0 1 0 0 0 0 1\nfile a 1 /p").is_err());
    assert!(parse_plan("out /x\ncrop c 0.5 0.5\n").is_err());

    let rect = crop_rect(&Region { kind: Kind::Crop, name: "c".into(), cx: 1.0, cy: 0.0, size: 100 }, 1000, 600).unwrap();
    assert_eq!(rect, (900, 0, 100, 100));
    assert_eq!(window_for(rect, 1000, 600), (740, 0, 260, 260));

    // A flat grey gradient has no noise, no blotches and little detail; noise added shows in each.
    let size = 64u32;
    let flat: Vec<u16> = (0..size * size).flat_map(|i| {
        let v = 20000 + (i % size) as u16 * 10;
        [v, v, v, 65535]
    }).collect();
    let m = measure(&flat, size);
    assert!(m.luma_blotch < 1e-6 && m.chroma_noise < 1e-9 && m.detail < 0.01, "{m:?}");
    let noisy: Vec<u16> = flat.chunks_exact(4).enumerate().flat_map(|(i, p)| {
        let n = ((i as u32).wrapping_mul(2654435761) >> 22) as u16; // 0..1023
        [p[0] + n, p[1], p[2] + 1023 - n, 65535]
    }).collect();
    let n = measure(&noisy, size);
    // The noise is mostly chroma: R up and B down by the same amount moves luma by 0.14 of it.
    assert!(n.luma_noise > m.luma_noise + 0.3 && n.chroma_noise > 3.0 && n.detail > 1.0, "{n:?}");
}
