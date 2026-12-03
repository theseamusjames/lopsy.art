//! The noise profile (`lopsy_core::noise_profile`) on real files: every RAW
//! file the interface prepares gets a profile, finite and non-negative, and
//! not all zero for a mosaic. One line a file, by index (never its name):
//! the format, the plane's size, `a` and `b` per colour, green's predicted
//! standard deviation at level 0.18, `a_red / a_green` and `a_blue /
//! a_green` beside the clip levels (each colour's white-balance gain, which
//! those ratios should be near), and how long `estimate` alone took.
//!
//! The folders: `LOPSY_RAF_SAMPLES`, `LOPSY_ARW_SAMPLES`,
//! `LOPSY_DNG_SAMPLES`, `LOPSY_DNG_ADOBE_SAMPLES`,
//! `LOPSY_DNG_CAMERA_SAMPLES`, `LOPSY_CR2_SAMPLES`, `LOPSY_NEF_SAMPLES`
//! and `LOPSY_NOISE_SAMPLES` (any RAW files, such as high-ISO ones). Files
//! the interface refuses are skipped with their sentence; with no folder
//! set the test notes that and passes. Full-size files: `--release`.
//!
//! `the_model_predicts_the_demosaiced_noise` checks the profile and the
//! spread table together against the linear render of the first Bayer and
//! the first X-Trans file in `LOPSY_NOISE_SAMPLES`: in the smoothest 64 × 64
//! blocks of the whole frame, each channel's variance about a plane fitted
//! to the block, at the pixel, the guide and level 1, over what the table
//! predicts from the profile at the block's level, its `together` factors
//! included.

#[path = "support/samples.rs"]
mod samples;

use std::path::PathBuf;
use std::time::Instant;

use lopsy_core::noise_profile::{self, NoiseProfile, NoiseSource, B3, BINOMIAL_3, STAGE_GUIDE, STAGE_LEVEL_1, STAGE_PIXEL};
use lopsy_core::raw::{self, PreparedRaw};

const FOLDERS: [&str; 8] = [
    "LOPSY_RAF_SAMPLES",
    "LOPSY_ARW_SAMPLES",
    "LOPSY_DNG_SAMPLES",
    "LOPSY_DNG_ADOBE_SAMPLES",
    "LOPSY_DNG_CAMERA_SAMPLES",
    "LOPSY_CR2_SAMPLES",
    "LOPSY_NEF_SAMPLES",
    "LOPSY_NOISE_SAMPLES",
];

/// Not RAW files, whatever folder they are in.
const SKIPPED_EXTENSIONS: [&str; 9] = ["jpg", "jpeg", "png", "txt", "md", "xmp", "json", "pp3", "tif"];

/// Every file of every folder that is set, in folder order then by path,
/// each with its folder's variable.
fn sample_files() -> Vec<(&'static str, PathBuf)> {
    let mut out: Vec<(&str, PathBuf)> = Vec::new();
    for var in FOLDERS {
        let Some(dir) = samples::var_os(var) else { continue };
        let mut files: Vec<PathBuf> = std::fs::read_dir(dir).map(|r| r.flatten().map(|e| e.path()).collect()).unwrap_or_default();
        files.retain(|p| {
            let hidden = p.file_name().is_some_and(|n| n.to_string_lossy().starts_with('.'));
            let skipped = p.extension().is_some_and(|e| SKIPPED_EXTENSIONS.iter().any(|s| e.eq_ignore_ascii_case(s)));
            p.is_file() && !hidden && !skipped
        });
        files.sort();
        for f in files {
            if !out.iter().any(|(_, p)| *p == f) {
                out.push((var, f));
            }
        }
    }
    out
}

fn note_when_unset() -> bool {
    if FOLDERS.iter().all(|v| std::env::var_os(v).is_none()) {
        println!("None of {} is set: skipped", FOLDERS.join(", "));
        return true;
    }
    false
}

fn profile_of(index: usize, prep: &PreparedRaw) -> NoiseProfile {
    prep.description.develop_defaults.noise.unwrap_or_else(|| panic!("file {index}: no noise profile"))
}

#[test]
fn every_raw_file_gets_a_sound_noise_profile() {
    if note_when_unset() {
        return;
    }
    let mut largest: Option<(usize, u64, f64)> = None;
    println!("{:>3} {:<4} {:>11} {:>7} | {:>29} | {:>29} | {:>8} | {:>11} {:>11} | {:>8}", "#", "fmt", "plane", "source", "a (R, G, B)", "b (R, G, B)", "σG@0.18", "aR/aG gainR", "aB/aG gainB", "estimate");
    for (index, (var, path)) in sample_files().into_iter().enumerate() {
        let data = std::fs::read(&path).unwrap();
        let prep = match raw::prepare(&data) {
            Ok(p) => p,
            Err(e) => {
                println!("{index:>3} ({var}) skipped: {e}");
                continue;
            }
        };
        let d = &prep.description;
        let p = profile_of(index, &prep);
        let numbers = p.a.iter().chain(&p.b);
        assert!(numbers.clone().all(|v| v.is_finite() && *v >= 0.0), "file {index}: {p:?}");
        if d.samples_per_pixel == 1 {
            assert!(numbers.clone().any(|v| *v > 0.0), "file {index}: a mosaic with no noise at all: {p:?}");
        }
        // `estimate` alone, timed; the same numbers as the description's.
        let layout = prep.sample_layout();
        let t0 = Instant::now();
        let again = noise_profile::estimate(prep.plane(), &layout, d.clip_levels);
        let ms = t0.elapsed().as_secs_f64() * 1000.0;
        assert_eq!(again, Some(p), "file {index}: estimate is not repeatable");
        let samples = u64::from(d.plane_width) * u64::from(d.plane_height) * u64::from(d.samples_per_pixel);
        if largest.is_none_or(|(_, n, _)| samples > n) {
            largest = Some((index, samples, ms));
        }
        let sigma = p.sample_variance([0.18; 3])[1].sqrt();
        let clip = d.clip_levels.unwrap_or([f32::NAN; 3]);
        let ratio = |c: usize| if p.a[1] > 0.0 { p.a[c] / p.a[1] } else { f32::NAN };
        println!(
            "{index:>3} {:<4} {:>5}x{:<5} {:>7} | {:.3e} {:.3e} {:.3e} | {:.3e} {:.3e} {:.3e} | {:>8.5} | {:>5.2} {:>5.2} | {:>5.2} {:>5.2} | {ms:>6.1}ms",
            d.format.as_str(),
            d.plane_width,
            d.plane_height,
            format!("{:?}", p.source),
            p.a[0],
            p.a[1],
            p.a[2],
            p.b[0],
            p.b[1],
            p.b[2],
            sigma,
            ratio(0),
            clip[0] / clip[1],
            ratio(2),
            clip[2] / clip[1],
        );
    }
    if let Some((index, samples, ms)) = largest {
        println!("estimate on the largest plane (file {index}, {:.1} M samples): {ms:.1} ms", samples as f64 / 1e6);
    }
}

/// One channel of an RGBA image.
fn channel(rgba: &[f32], c: usize) -> Vec<f32> {
    rgba.chunks_exact(4).map(|p| p[c]).collect()
}

/// One separable pass, taps `spacing` apart, edges clamped.
fn blur(img: &[f32], w: usize, h: usize, taps: &[f64], spacing: usize) -> Vec<f32> {
    let r = (taps.len() / 2) as isize;
    let s = spacing as isize;
    let at = |v: isize, n: usize| v.clamp(0, n as isize - 1) as usize;
    let mut tmp = vec![0.0f32; w * h];
    for y in 0..h {
        for x in 0..w {
            tmp[y * w + x] = taps.iter().enumerate().map(|(t, k)| *k as f32 * img[y * w + at(x as isize + (t as isize - r) * s, w)]).sum();
        }
    }
    let mut out = vec![0.0f32; w * h];
    for y in 0..h {
        for x in 0..w {
            out[y * w + x] = taps.iter().enumerate().map(|(t, k)| *k as f32 * tmp[at(y as isize + (t as isize - r) * s, h) * w + x]).sum();
        }
    }
    out
}

/// The variance of `values` (`n`×`n`, row-major) about the plane fitted to
/// them by least squares.
fn plane_fit_variance(values: &[f64], n: usize) -> f64 {
    let centre = (n as f64 - 1.0) / 2.0;
    let mean = values.iter().sum::<f64>() / values.len() as f64;
    let (mut sx, mut sy, mut sxx) = (0.0, 0.0, 0.0);
    for (i, v) in values.iter().enumerate() {
        let (x, y) = ((i % n) as f64 - centre, (i / n) as f64 - centre);
        sx += (v - mean) * x;
        sy += (v - mean) * y;
        sxx += x * x;
    }
    let (gx, gy) = (sx / sxx, sy / sxx);
    let ss: f64 = values
        .iter()
        .enumerate()
        .map(|(i, v)| {
            let (x, y) = ((i % n) as f64 - centre, (i / n) as f64 - centre);
            (v - mean - gx * x - gy * y).powi(2)
        })
        .sum();
    ss / (values.len() - 3) as f64
}

const BLOCK: usize = 64;
const CELL: usize = 8;

/// Each stage's measured over predicted variance of each channel, in the
/// smoothest 5 % of the 64 × 64 blocks of the whole linear render (the
/// ones whose 8 × 8 cell means vary least about a plane, relative to the
/// noise the profile predicts there: a coarse-scale test, so the pick
/// leaves the fine scales' noise alone).
fn validate(index: usize, prep: &PreparedRaw) {
    let d = &prep.description;
    let profile = profile_of(index, prep);
    let spread = noise_profile::spread(profile.source);
    let band = raw::RawBand { y0: 0, y1: d.plane_height, src_y0: 0, src_y1: d.plane_height };
    let px = raw::render_linear_band(prep.format, prep.plane(), &prep.params_json, band).unwrap();
    let (w, h) = (px.width as usize, px.height as usize);
    let rgb: Vec<Vec<f32>> = (0..3).map(|c| channel(&px.pixels, c)).collect();
    let green = &rgb[1];
    // Per channel, the pixel, the guide and level 1.
    let images: Vec<[Vec<f32>; 3]> = rgb.iter().map(|ch| [ch.clone(), blur(ch, w, h, &BINOMIAL_3, 1), blur(ch, w, h, &B3, 1)]).collect();
    let stages = [STAGE_PIXEL, STAGE_GUIDE, STAGE_LEVEL_1];
    // A channel's variance at a stage, every colour noisy at once.
    let predicted = |stage: usize, ch: usize, sample_variance: [f32; 3]| {
        let (weights, factor) = spread.together_weights(stage);
        let direction: [f32; 3] = std::array::from_fn(|i| if i == ch { weights[i] } else { 0.0 });
        f64::from(spread.variance(stage, direction, sample_variance) * factor)
    };
    let clip = d.clip_levels.unwrap_or([f32::INFINITY; 3]);
    struct Block {
        score: f64,
        ratios: [[f64; 3]; 3],
    }
    let mut blocks = Vec::new();
    // A block's edge from the frame's: past the blurs' reach.
    for by in 0..(h - 8) / BLOCK {
        for bx in 0..(w - 8) / BLOCK {
            let (x0, y0) = (4 + bx * BLOCK, 4 + by * BLOCK);
            let at = |i: usize| (y0 + i / BLOCK) * w + x0 + i % BLOCK;
            let near_clip = (0..3).any(|c| (0..BLOCK * BLOCK).any(|i| rgb[c][at(i)] >= 0.9 * clip[c]));
            if near_clip {
                continue;
            }
            let mean: [f32; 3] = std::array::from_fn(|c| ((0..BLOCK * BLOCK).map(|i| f64::from(rgb[c][at(i)])).sum::<f64>() / (BLOCK * BLOCK) as f64) as f32);
            let sample_variance = profile.sample_variance(mean);
            let predicted_pixel = predicted(STAGE_PIXEL, 1, sample_variance);
            if predicted_pixel <= 0.0 {
                continue;
            }
            let cells_per_side = BLOCK / CELL;
            let cells: Vec<f64> = (0..cells_per_side * cells_per_side)
                .map(|k| {
                    let (cx, cy) = (k % cells_per_side * CELL, k / cells_per_side * CELL);
                    (0..CELL * CELL).map(|i| f64::from(green[(y0 + cy + i / CELL) * w + x0 + cx + i % CELL])).sum::<f64>() / (CELL * CELL) as f64
                })
                .collect();
            let score = plane_fit_variance(&cells, cells_per_side) / predicted_pixel;
            let ratios: [[f64; 3]; 3] = std::array::from_fn(|s| {
                std::array::from_fn(|ch| {
                    let values: Vec<f64> = (0..BLOCK * BLOCK).map(|i| f64::from(images[ch][s][at(i)])).collect();
                    plane_fit_variance(&values, BLOCK) / predicted(stages[s], ch, sample_variance)
                })
            });
            blocks.push(Block { score, ratios });
        }
    }
    blocks.sort_by(|a, b| a.score.total_cmp(&b.score));
    let take = (blocks.len() / 20).max(20).min(blocks.len());
    let picked = &blocks[..take];
    let summary: Vec<String> = ["pixel", "guide", "level 1"]
        .iter()
        .enumerate()
        .map(|(s, name)| {
            let medians: Vec<String> = (0..3)
                .map(|ch| {
                    let mut r: Vec<f64> = picked.iter().map(|b| b.ratios[s][ch]).collect();
                    r.sort_by(f64::total_cmp);
                    format!("{:.3}", r[r.len() / 2])
                })
                .collect();
            format!("{name}: median R {}, G {}, B {}", medians[0], medians[1], medians[2])
        })
        .collect();
    println!("file {index} ({} {}x{}, {:?}): {} of {} blocks; measured / predicted variance: {}", d.format.as_str(), d.plane_width, d.plane_height, profile.source, take, blocks.len(), summary.join("; "));
}

#[test]
fn the_model_predicts_the_demosaiced_noise() {
    if samples::var_os("LOPSY_NOISE_SAMPLES").is_none() {
        println!("LOPSY_NOISE_SAMPLES is not set: skipped");
        return;
    }
    let mut wanted = vec![NoiseSource::Bayer, NoiseSource::XTrans];
    for (index, (var, path)) in sample_files().into_iter().enumerate() {
        if var != "LOPSY_NOISE_SAMPLES" || wanted.is_empty() {
            continue;
        }
        let Ok(prep) = raw::prepare(&std::fs::read(&path).unwrap()) else { continue };
        let source = profile_of(index, &prep).source;
        if let Some(at) = wanted.iter().position(|s| *s == source) {
            wanted.remove(at);
            validate(index, &prep);
        }
    }
}
