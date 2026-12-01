//! Lens corrections from a real RAF's own tables (`raf::lens`, as the lens
//! pass's radial curves in `lopsy_core::lens`), checked against the picture
//! the camera itself made: the JPEG embedded in the file, which the camera
//! rendered with its lens corrected. What the tables mean was derived
//! internally from publicly available sources.
//!
//! For every RAF in `LOPSY_RAF_SAMPLES` (a clone of
//! `theseamusjames/sample-raf-images`) and, when it is set, every RAF in
//! `LOPSY_RAF_LENS_SAMPLES` (a larger folder of many bodies and lenses):
//!
//! - **Description.** When the file offers lens data, it is radial curves
//!   that the lens pass accepts, about the oriented frame's centre with the
//!   half-diagonal as radius.
//! - **Geometry.** The frame is rendered reduced (`render_binned_linear`)
//!   and resampled by `lens::lens_reference` onto the embedded JPEG's grid,
//!   reduced to about 1440 pixels on the long edge, once corrected with the
//!   file's whole model and once uncorrected. Each is block matched
//!   (normalized cross-correlation of luminance, to a fraction of a pixel)
//!   against the JPEG at a grid of points away from the centre, where the
//!   block has detail both ways and the match holds both ways.
//! - **Fall-off.** The extra gain the JPEG has over each render, by radius,
//!   fitted jointly with the JPEG's tone over blocks of the whole frame:
//!   `log2(render) = P(log2(jpeg)) − g(ρ)`, `P` a cubic and `g` even in ρ
//!   to the sixth power. Uncorrected, `g` is the fall-off the camera took
//!   out; corrected, it should be near 0.
//! - **Fringes.** Where the red and blue planes are against the green,
//!   radially, near the frame's edge, at full size, before and after the
//!   correction. The planes are made from the mosaic one colour at a time
//!   (a normalized Gaussian over that colour's samples), since a demosaiced
//!   render mixes green's detail into red and blue. Each colour is matched
//!   against green along the radius alone, before at the place in the frame
//!   that holds the detail the corrected picture shows. Printed, and
//!   asserted only not to get worse: a real lens's fringes vary from the
//!   camera's table.
//!
//! Every check fails the test for the public samples. For the larger
//! folder only the description and the geometry do; the fall-off and the
//! fringes are printed, with OUTSIDE and the amount where a public sample
//! would fail, and listed again at the end. A lens's real fringes and a
//! camera's own rendering vary more between bodies and lenses than the
//! public samples show, and that folder is for measuring them.
//!
//! Each file ends with one summary line, named by its camera model and its
//! place in the sorted folder. A file the decoder refuses is noted and
//! skipped. The files are not in this repository; without the variables
//! the test notes that and passes. Full-size files: `--release`.

use std::time::Instant;

#[path = "support/raw_compare.rs"]
mod raw_compare;
#[path = "support/previews.rs"]
mod previews;
#[path = "support/lens_check.rs"]
mod lens_check;

use lens_check::{check, files, CameraDid};

#[test]
fn a_rafs_lens_tables_agree_with_its_own_jpeg() {
    let (mut failures, mut outside) = (Vec::new(), Vec::new());
    for (var, strict) in [("LOPSY_RAF_SAMPLES", true), ("LOPSY_RAF_LENS_SAMPLES", false)] {
        let Some(paths) = files(var, "raf") else { continue };
        let started = Instant::now();
        let mut lines = Vec::new();
        for (i, path) in paths.iter().enumerate() {
            let data = std::fs::read(path).unwrap();
            if let Some(s) = check(&format!("#{}", i + 1), &data, strict, "[RAF lens]", CameraDid::default(), &|_| None, &mut failures, &mut outside) {
                lines.push(s.line);
            }
        }
        println!("\n{var}: {} files in {:.0} s", paths.len(), started.elapsed().as_secs_f64());
        for l in &lines {
            println!("SUMMARY | {l}");
        }
        println!();
    }
    if !outside.is_empty() {
        println!("OUTSIDE what a public sample may do ({}), measured, not failed:", outside.len());
        for o in &outside {
            println!("OUTSIDE | {o}");
        }
    }
    assert!(failures.is_empty(), "{} failures:\n{}", failures.len(), failures.join("\n"));
}
