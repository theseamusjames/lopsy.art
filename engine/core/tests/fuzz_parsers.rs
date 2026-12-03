//! A mutation fuzzer over the parsers that read a user's files: every RAW
//! format through `raw::prepare` (and the baked decodes and header readers
//! behind it), camera profiles (`dcp::CameraProfile::parse` and its
//! tables) and ICC profiles (`icc::Profile::parse` and the print preview's
//! bake). Each target takes real files as seeds, changes a few bytes of a
//! copy (mostly in the first 64 KB, where the headers are: a bit, a byte,
//! a 32-bit value set to one that breaks sums, a cut), and runs the parser
//! on it. A panic is a finding; a refusal is not. On wasm32 a panic is a
//! trap that ends the engine, so every one matters.
//!
//! Not coverage-guided (no `cargo fuzz`, which needs a nightly compiler
//! and `libfuzzer-sys`): a seeded random search, reproducible from the
//! printed seed. It is `#[ignore]`d; run it before a release, or after a
//! change to a parser, in release (a debug build adds overflow checks but
//! decodes a full-size RAW in seconds):
//!
//! ```text
//! LOPSY_RAF_SAMPLES=… LOPSY_DNG_SAMPLES=… LOPSY_ARW_SAMPLES=… \
//! LOPSY_CR2_SAMPLES=… LOPSY_NEF_SAMPLES=… LOPSY_DCP_SAMPLES=… \
//! LOPSY_ICC_SAMPLES=… LOPSY_FUZZ_SECONDS=60 \
//!   cargo test --release -p lopsy-core --test fuzz_parsers -- --ignored --nocapture
//! ```
//!
//! `LOPSY_FUZZ_SECONDS` is each target's time (default 60),
//! `LOPSY_FUZZ_SEED` the first random state (default from the clock,
//! printed), `LOPSY_FUZZ_SEEDS_PER_FOLDER` how many files of each folder
//! seed it (default 4, spread over their sizes), and `LOPSY_FUZZ_OUT` a folder to
//! write each input that panicked to. A folder variable not set is noted
//! (with `LOPSY_REQUIRE_SAMPLES=1`, a failure). On macOS the system's
//! ColorSync profiles (`/System/Library/ColorSync/Profiles`) serve as ICC
//! seeds.

use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::PathBuf;
use std::time::{Duration, Instant};

#[path = "support/samples.rs"]
mod samples;

/// xorshift64*: small, fast and good enough to choose mutations.
struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_f491_4f6c_dd1d)
    }

    fn below(&mut self, n: usize) -> usize {
        (self.next() % n.max(1) as u64) as usize
    }
}

/// 32-bit values that break offset and size arithmetic.
const INTERESTING: [u32; 10] = [0, 1, 2, 0x7f, 0xff, 0xffff, 0x7fff_ffff, 0x8000_0000, 0xffff_fffe, 0xffff_ffff];

/// A copy of `seed` with one to eight changes, nine in ten of them in the
/// first 64 KB.
fn mutate(rng: &mut Rng, seed: &[u8]) -> Vec<u8> {
    let mut d = seed.to_vec();
    for _ in 0..1 + rng.below(8) {
        if d.len() < 8 {
            break;
        }
        let span = if rng.below(10) < 9 { d.len().min(64 << 10) } else { d.len() };
        let at = rng.below(span - 4);
        match rng.below(7) {
            0 => d[at] ^= 1 << rng.below(8),
            1 => d[at] = rng.next() as u8,
            2 => d[at] = [0u8, 0xff, 0x7f, 0x80][rng.below(4)],
            3 => {
                let v = INTERESTING[rng.below(INTERESTING.len())];
                let bytes = if rng.below(2) == 0 { v.to_le_bytes() } else { v.to_be_bytes() };
                d[at..at + 4].copy_from_slice(&bytes);
            }
            4 => {
                let v = d.len() as u32 - rng.below(16) as u32;
                d[at..at + 4].copy_from_slice(&if rng.below(2) == 0 { v.to_le_bytes() } else { v.to_be_bytes() });
            }
            5 => d.truncate(at.max(8)),
            _ => {
                // Copy a run of bytes over another place, as a repeated tag.
                let len = 1 + rng.below(32);
                let from = rng.below(span.saturating_sub(len).max(1));
                if from + len <= d.len() && at + len <= d.len() {
                    let run = d[from..from + len].to_vec();
                    d[at..at + len].copy_from_slice(&run);
                }
            }
        }
    }
    d
}

/// `per_folder` files with one of `exts` in each folder the variables name,
/// spread from the smallest to the largest.
fn seeds(vars: &[&str], exts: &[&str], extra: Option<&str>) -> Vec<(PathBuf, Vec<u8>)> {
    let per_folder = std::env::var("LOPSY_FUZZ_SEEDS_PER_FOLDER").ok().and_then(|v| v.parse().ok()).unwrap_or(4usize);
    let mut dirs: Vec<PathBuf> = vars.iter().filter_map(|v| samples::var_os(v)).map(PathBuf::from).collect();
    dirs.extend(extra.map(PathBuf::from).filter(|p| p.is_dir()));
    let mut out = Vec::new();
    for dir in dirs {
        let mut files: Vec<(u64, PathBuf)> = std::fs::read_dir(&dir)
            .map(|r| r.flatten().map(|e| e.path()).collect::<Vec<_>>())
            .unwrap_or_default()
            .into_iter()
            .filter(|p| p.extension().and_then(|e| e.to_str()).is_some_and(|e| exts.iter().any(|x| x.eq_ignore_ascii_case(e))))
            .filter_map(|p| Some((std::fs::metadata(&p).ok()?.len(), p)))
            .collect();
        files.sort();
        // Spread over the sizes, smallest first: a folder's small files
        // are often a simpler kind (a DCP with a matrix and no tables).
        let n = per_folder.min(files.len());
        for k in 0..n {
            let (_, p) = &files[if n > 1 { k * (files.len() - 1) / (n - 1) } else { 0 }];
            if let Ok(data) = std::fs::read(p) {
                out.push((p.clone(), data));
            }
        }
    }
    out
}

/// Runs `f` on mutated seeds for the target's time; returns the panics.
fn fuzz(name: &str, seeds: &[(PathBuf, Vec<u8>)], f: impl Fn(&[u8])) -> Vec<String> {
    if seeds.is_empty() {
        println!("{name}: no seed files: skipped");
        return Vec::new();
    }
    let seconds = std::env::var("LOPSY_FUZZ_SECONDS").ok().and_then(|v| v.parse().ok()).unwrap_or(60u64);
    let start_state = std::env::var("LOPSY_FUZZ_SEED").ok().and_then(|v| v.parse().ok()).unwrap_or_else(|| {
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(1, |d| d.as_nanos() as u64) | 1
    });
    println!("{name}: {} seeds, {seconds} s, LOPSY_FUZZ_SEED={start_state}", seeds.len());
    let out_dir = std::env::var_os("LOPSY_FUZZ_OUT").map(PathBuf::from);
    let mut rng = Rng(start_state);
    let deadline = Instant::now() + Duration::from_secs(seconds);
    let (mut runs, mut slowest) = (0u64, (Duration::ZERO, 0u64));
    let mut found = Vec::new();
    while Instant::now() < deadline {
        let state = rng.0;
        let (path, seed) = &seeds[rng.below(seeds.len())];
        let input = mutate(&mut rng, seed);
        let t = Instant::now();
        let result = catch_unwind(AssertUnwindSafe(|| f(&input)));
        let took = t.elapsed();
        if took > slowest.0 {
            slowest = (took, state);
        }
        runs += 1;
        if let Err(e) = result {
            let why = e.downcast_ref::<String>().cloned().or_else(|| e.downcast_ref::<&str>().map(|s| s.to_string())).unwrap_or_default();
            let mut line = format!("{name}: panic from {} at state {state}: {why}", path.display());
            if let Some(dir) = &out_dir {
                let file = dir.join(format!("{name}-{state}.bin"));
                if std::fs::create_dir_all(dir).and_then(|_| std::fs::write(&file, &input)).is_ok() {
                    line += &format!(" (input: {})", file.display());
                }
            }
            println!("{line}");
            found.push(line);
        }
    }
    println!("{name}: {runs} runs, {} panics, slowest {:.2} s (state {})", found.len(), slowest.0.as_secs_f64(), slowest.1);
    found
}

const RAW_VARS: [&str; 6] = ["LOPSY_RAF_SAMPLES", "LOPSY_DNG_SAMPLES", "LOPSY_DNG_ADOBE_SAMPLES", "LOPSY_ARW_SAMPLES", "LOPSY_CR2_SAMPLES", "LOPSY_NEF_SAMPLES"];
const RAW_EXTS: [&str; 7] = ["raf", "dng", "arw", "cr2", "cr3", "nef", "nrw"];

/// The header readers: cheap, so many thousands of runs.
#[test]
#[ignore]
fn fuzz_raw_headers() {
    let seeds = seeds(&RAW_VARS, &RAW_EXTS, None);
    let found = fuzz("raw headers", &seeds, |d| {
        let _ = lopsy_core::raw::sniff(d);
        let _ = lopsy_core::raf::read_wb_info(d);
        let _ = lopsy_core::raf::file_cfa_pattern(d);
        let _ = lopsy_core::arw::read_info(d);
        let _ = lopsy_core::nef::read_info(d);
        let _ = lopsy_core::cr2::read_info(d);
        let _ = lopsy_core::cr3::read_info(d);
        let _ = lopsy_core::cr3::refusal(d);
    });
    assert!(found.is_empty(), "{found:#?}");
}

/// The whole-frame stage every RAW opens through, then a band of it.
#[test]
#[ignore]
fn fuzz_raw_prepare() {
    let seeds = seeds(&RAW_VARS, &RAW_EXTS, None);
    let found = fuzz("raw prepare", &seeds, |d| {
        if let Ok(prep) = lopsy_core::raw::prepare(d) {
            if let Ok(bands) = lopsy_core::raw::plan_bands(prep.format, &prep.params_json, 8) {
                if let Some(&band) = bands.first() {
                    let plane = prep.plane();
                    let w = prep.description.plane_width as usize * prep.description.samples_per_pixel as usize;
                    let rows = &plane[(band.src_y0 as usize * w).min(plane.len())..(band.src_y1 as usize * w).min(plane.len())];
                    let _ = lopsy_core::raw::render_linear_band(prep.format, rows, &prep.params_json, band);
                }
            }
        }
    });
    assert!(found.is_empty(), "{found:#?}");
}

/// The baked decodes, the fallback a host uses when the RAW path refuses.
#[test]
#[ignore]
fn fuzz_raw_baked() {
    let seeds = seeds(&RAW_VARS, &RAW_EXTS, None);
    let found = fuzz("raw baked", &seeds, |d| match lopsy_core::raw::sniff(d) {
        Some(lopsy_core::raw::RawFormatId::Raf) => drop(lopsy_core::raf::read_raf(d)),
        Some(lopsy_core::raw::RawFormatId::Dng) => drop(lopsy_core::dng::read_dng(d)),
        Some(lopsy_core::raw::RawFormatId::Arw) => drop(lopsy_core::arw::read_arw(d)),
        Some(lopsy_core::raw::RawFormatId::Cr2) => drop(lopsy_core::cr2::read_cr2(d)),
        Some(lopsy_core::raw::RawFormatId::Nef) => drop(lopsy_core::nef::read_nef(d)),
        None => {}
    });
    assert!(found.is_empty(), "{found:#?}");
}

#[test]
#[ignore]
fn fuzz_camera_profiles() {
    let seeds = seeds(&["LOPSY_DCP_SAMPLES"], &["dcp"], None);
    let found = fuzz("dcp", &seeds, |d| {
        if let Ok(p) = lopsy_core::dcp::CameraProfile::parse(d) {
            let tables = p.tables(0.5);
            let _ = lopsy_core::dcp::table_texels(&tables);
        }
    });
    assert!(found.is_empty(), "{found:#?}");
}

#[test]
#[ignore]
fn fuzz_icc_profiles() {
    let seeds = seeds(&["LOPSY_ICC_SAMPLES"], &["icc", "icm"], Some("/System/Library/ColorSync/Profiles"));
    let found = fuzz("icc", &seeds, |d| {
        use lopsy_core::icc::{Intent, Profile};
        use lopsy_core::print_preview::{bake, PreviewOptions};
        if let Ok(p) = Profile::parse(d) {
            let _ = p.summary();
            for intent in [Intent::Perceptual, Intent::RelativeColorimetric] {
                let _ = bake(&p, &PreviewOptions { intent, paper_white: false, ink_black: false });
            }
        }
    });
    assert!(found.is_empty(), "{found:#?}");
}
