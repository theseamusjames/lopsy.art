//! Every RAF of a folder of real files (`LOPSY_RAF_SAMPLES`, one body
//! each is best: the layouts differ by body) through the RAW interface:
//!
//! - It opens, or it is refused with the sentence for a compressed RAF
//!   (that decoder is still to come).
//! - The sensor is the file's: X-Trans when the CFA header holds a 6 × 6
//!   pattern, Bayer otherwise, checked here against the bodies' known
//!   sensors by name (the X-T100, X-T200, XF10 and X-A bodies are Bayer
//!   whatever their names suggest).
//! - The strip read from the file's layout tags, plain or packed in either
//!   bit order, is the picture: the binned first view ranks its cells'
//!   brightness as the camera's own preview does.
//!
//! The decode decisions this guards (layout and sensor from the file, the
//! compressed refusal) are where a new body goes wrong first. Full-size
//! files: run with `--release`. Unset, the test notes it and passes, unless
//! `LOPSY_REQUIRE_SAMPLES=1`.

#[path = "support/raw_compare.rs"]
mod raw_compare;
#[path = "support/previews.rs"]
mod previews;
#[path = "support/samples.rs"]
mod samples;

use std::path::PathBuf;

use lopsy_core::raw::{self, Prepared};
use previews::preview_picture;
use raw_compare::{compare, Picture};

fn files() -> Vec<PathBuf> {
    let Some(dir) = samples::var_os("LOPSY_RAF_SAMPLES") else { return Vec::new() };
    let mut v: Vec<PathBuf> = std::fs::read_dir(dir).map(|r| r.flatten().map(|e| e.path()).collect()).unwrap_or_default();
    v.retain(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("raf")));
    v.sort();
    v
}

/// The sensor a body has, by its name: Bayer for the GFX, X-A, XF and
/// FinePix X100 bodies and the X-T100 and X-T200, X-Trans for the other X
/// bodies. Only for checking the decode, which reads it from the file.
fn bayer_by_name(model: &str) -> bool {
    let m = model.to_ascii_uppercase();
    m.starts_with("GFX") || m.starts_with("X-A") || m.starts_with("XF") || m == "FINEPIX X100" || m == "X-T100" || m == "X-T200"
}

#[test]
fn every_raf_opens_by_its_own_layout_or_is_refused_as_compressed() {
    let files = files();
    let (mut opened, mut refused) = (0, 0);
    for path in &files {
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        let data = std::fs::read(path).unwrap();
        let t0 = std::time::Instant::now();
        let prep = match raw::prepare(&data) {
            Ok(p) => p,
            Err(e) => {
                assert!(e.to_string().contains("compressed RAW format isn't supported"), "{name}: refused for another reason: {e}");
                println!("{name}: refused as compressed");
                refused += 1;
                continue;
            }
        };
        let Prepared::Raf(p) = &prep.prepared else { panic!("{name}: not prepared as a RAF") };
        let model = prep.description.camera_model.clone();
        assert_eq!(p.params.is_xtrans, !bayer_by_name(&model), "{name}: {model}'s sensor");
        let layout = prep.debug_log().iter().find(|l| l.starts_with("[RAF] strip layout")).cloned().unwrap_or_default();

        let (bw, bh, binned) = prep.binned_linear(768).unwrap();
        let ours = Picture { w: bw as usize, h: bh as usize, rgb: binned.chunks_exact(4).flat_map(|c| [c[0], c[1], c[2]]).collect() };
        let preview = preview_picture(&data, &prep).unwrap_or_else(|| panic!("{name}: no preview"));
        let grid = |p: &Picture| p.resample(96).grid(12, 8);
        let stats = compare(&grid(&ours), &grid(&preview));
        println!(
            "{name}: {model}, {}, {layout}, brightness rank correlation {:.3} over {} cells, hue {:.1}°, saturation ×{:.2}, {:.2} s",
            if p.params.is_xtrans { "X-Trans" } else { "Bayer" },
            stats.rank_corr,
            stats.cells,
            stats.hue_deg,
            stats.saturation_ratio,
            t0.elapsed().as_secs_f64()
        );
        assert!(stats.cells >= 40 && stats.rank_corr > 0.85, "{name}: the picture does not follow the camera's preview");
        opened += 1;
    }
    println!("{opened} opened, {refused} refused as compressed, of {}", files.len());
}
