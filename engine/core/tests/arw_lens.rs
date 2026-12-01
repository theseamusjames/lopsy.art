//! Lens corrections from a real ARW's own tables (`arw::lens`, as the lens
//! pass's radial curves in `lopsy_core::lens`), checked against the picture
//! the camera itself made: the largest JPEG embedded in the file. The
//! checks are `raf_lens.rs`'s (`support/lens_check.rs`): the description,
//! the geometry by block matching, the fall-off by a joint fit with the
//! JPEG's tone, and the fringes on planes made from the mosaic.
//!
//! Sony publishes nothing about the tables, so this test is how their
//! conventions (`arw::lens::SONY`) are checked. The camera's switches say
//! what it did to its JPEG: where the distortion switch (0x7036) is off,
//! the JPEG keeps the lens's distortion and the uncorrected render is the
//! one judged against it. The geometry fails the test; the fall-off and
//! the fringes are printed, with OUTSIDE where a RAF's public sample would
//! fail, since the camera's JPEG may have had its vignetting and fringes
//! corrected or not whatever the switches say.
//!
//! Not every body passes: on 47 ARWs of 40 bodies the geometry fails on
//! four of the 29 whose camera corrected its JPEG (two bodies whose JPEG
//! is 4 to 5 full-size pixels from the render under any reading of the
//! table, a compact zoom and a full-frame body; `arw::lens` has the
//! numbers), and on one whose uncorrected JPEG is 8 from the uncorrected
//! render. The files the other tests pin (an RX100 III, an A6000, an
//! A7 III and three A7 IV) all pass.
//!
//! For every ARW in `LOPSY_ARW_SAMPLES`; without it the test notes that and
//! passes. `LOPSY_ARW_LENS_MODEL`, four numbers separated by commas (the
//! distortion, fringe and vignetting units and the last knot's radius, as
//! `arw::lens::SonyModel`), measures other conventions in place of Sony's,
//! with the vignetting table offered (Sony's own hold it back: its unit is
//! not measured).
//! Full-size files: `--release`.
//!
//! ```bash
//! cd engine
//! LOPSY_ARW_SAMPLES=/path/to/arw cargo test -p lopsy-core --release --test arw_lens -- --nocapture
//! ```

use std::time::Instant;

use lopsy_core::arw::{self, lens::SonyModel};
use lopsy_core::raw::PreparedRaw;

#[path = "support/raw_compare.rs"]
mod raw_compare;
#[path = "support/previews.rs"]
mod previews;
#[path = "support/lens_check.rs"]
mod lens_check;

use lens_check::{check, files, CameraDid, Frame};

/// The conventions `LOPSY_ARW_LENS_MODEL` asks for, when it is set.
fn model_asked() -> Option<SonyModel> {
    let text = std::env::var("LOPSY_ARW_LENS_MODEL").ok()?;
    let v: Vec<f64> = text.split(',').map(|s| s.trim().parse().expect("LOPSY_ARW_LENS_MODEL: four numbers")).collect();
    let [distortion_unit, fringe_unit, vignetting_unit, radius_unit] = v[..] else { panic!("LOPSY_ARW_LENS_MODEL: four numbers, not {}", v.len()) };
    Some(SonyModel { distortion_unit, fringe_unit, vignetting_unit, radius_unit, applies_vignetting: true })
}

#[test]
fn an_arws_lens_tables_agree_with_its_own_jpeg() {
    let Some(paths) = files("LOPSY_ARW_SAMPLES", "arw") else { return };
    let model = model_asked();
    if let Some(m) = &model {
        println!("conventions measured: {m:?} (Sony's: {:?})", arw::lens::SONY);
    }
    let (mut failures, mut outside) = (Vec::new(), Vec::new());
    let started = Instant::now();
    let mut lines = Vec::new();
    for (i, path) in paths.iter().enumerate() {
        let data = std::fs::read(path).unwrap();
        let tables = match arw::read_info(&data) {
            Ok(info) => info.lens_tables,
            Err(e) => {
                println!("#{}: the decoder refuses it: {e}", i + 1);
                continue;
            }
        };
        println!("#{}: lens tables {tables:?}", i + 1);
        let camera = CameraDid { distortion: tables.distortion_switch.map(|s| s != 0) };
        let describe = |prep: &PreparedRaw| -> Option<lopsy_core::lens::LensDescription> {
            let m = model.as_ref()?;
            let f = Frame::of(prep)?;
            arw::lens::describe_with(&tables, m, f.width, f.height, f.orientation, &mut Vec::new())
        };
        if let Some(s) = check(&format!("#{}", i + 1), &data, false, "[ARW lens]", camera, &describe, &mut failures, &mut outside) {
            lines.push(s.line);
        }
    }
    println!("\nLOPSY_ARW_SAMPLES: {} files in {:.0} s", paths.len(), started.elapsed().as_secs_f64());
    for l in &lines {
        println!("SUMMARY | {l}");
    }
    if !outside.is_empty() {
        println!("OUTSIDE what a RAF's public sample may do ({}), measured, not failed:", outside.len());
        for o in &outside {
            println!("OUTSIDE | {o}");
        }
    }
    assert!(failures.is_empty(), "{} failures:\n{}", failures.len(), failures.join("\n"));
}
