//! The ICC profile reader and the print preview, on SYNTHETIC profiles the
//! tests write themselves (`support/synthetic_icc.rs`): an invented printer
//! whose gamut is known exactly, and a matrix/TRC profile with sRGB's gamut.
//! No real printer's profile is used or claimed.

#[path = "support/samples.rs"]
mod samples;

#[path = "support/synthetic_icc.rs"]
mod synthetic_icc;

use lopsy_core::icc::{delta_e_2000, xyz_to_lab, Intent, Profile, MAX_PROFILE_BYTES};
use lopsy_core::print_preview::{bake, black_point, preview_colour, preview_pixel, rec2020_to_pcs, PreviewOptions, GRID, OUTSIDE};
use lopsy_core::colorimetry::{mat_vec, PCS_D50};
use lopsy_core::output::GAMUT_WARNING_GREY;
use synthetic_icc::{is_inside, lut_profile, matrix_trc_profile, printed, Device, Tables, INK_BLACK, PAPER_WHITE};

const RELATIVE: PreviewOptions = PreviewOptions { intent: Intent::RelativeColorimetric, paper_white: false, ink_black: true };

fn all_lut_profiles() -> Vec<(String, Vec<u8>)> {
    let mut out = Vec::new();
    for tables in [Tables::Lut16, Tables::V4] {
        for device in [Device::Rgb, Device::Cmyk] {
            for gamt in [false, true] {
                out.push((format!("{tables:?} {device:?} gamt={gamt}"), lut_profile(tables, device, gamt)));
            }
        }
    }
    out
}

/// A deterministic spread of PCS colours: sRGB-ish and Rec. 2020 colours.
fn sample_colours() -> Vec<[f64; 3]> {
    let to_pcs = rec2020_to_pcs();
    let mut out = Vec::new();
    for r in 0..6 {
        for g in 0..6 {
            for b in 0..6 {
                let c = [r as f64 / 5.0, g as f64 / 5.0, b as f64 / 5.0].map(|v| v * v);
                out.push(mat_vec(&to_pcs, &c));
            }
        }
    }
    // And colours the invented printer makes, well inside its gamut.
    for i in 0..64 {
        let d = [(i % 4) as f64, ((i / 4) % 4) as f64, (i / 16) as f64].map(|v| 0.3 + 0.15 * v);
        out.push(printed(d));
    }
    out
}

fn de(a: [f64; 3], b: [f64; 3]) -> f64 {
    delta_e_2000(xyz_to_lab(a), xyz_to_lab(b))
}

#[test]
fn every_synthetic_profile_parses_and_describes_itself() {
    let m = Profile::parse(&matrix_trc_profile()).expect("matrix profile");
    let s = m.summary();
    assert_eq!(s.description, "Synthetic matrix profile (test)");
    assert!(s.is_matrix);
    assert_eq!(s.device, "rgb");
    for (name, bytes) in all_lut_profiles() {
        let p = Profile::parse(&bytes).unwrap_or_else(|e| panic!("{name}: {e}"));
        let s = p.summary();
        assert!(s.description.starts_with("Synthetic small-gamut printer"), "{name}: {}", s.description);
        assert!(!s.is_matrix && s.has_perceptual, "{name}");
        assert_eq!(s.has_gamut_tag, name.ends_with("true"), "{name}");
        assert_eq!(s.class, "output");
        assert_eq!(p.media_white.map(|v| (v * 1e4).round()), PAPER_WHITE.map(|v| (v * 1e4).round()), "{name}");
    }
}

#[test]
fn the_tables_say_what_the_invented_printer_prints() {
    for (name, bytes) in all_lut_profiles() {
        let p = Profile::parse(&bytes).unwrap();
        let cmyk = name.contains("Cmyk");
        let mut worst: f64 = 0.0;
        for i in 0..64 {
            let rgb = [(i % 4) as f64 / 3.0, ((i / 4) % 4) as f64 / 3.0, (i / 16) as f64 / 3.0];
            let device = if cmyk {
                let max = rgb[0].max(rgb[1]).max(rgb[2]);
                if max == 0.0 {
                    [0.0, 0.0, 0.0, 1.0]
                } else {
                    [(max - rgb[0]) / max, (max - rgb[1]) / max, (max - rgb[2]) / max, 1.0 - max]
                }
            } else {
                [rgb[0], rgb[1], rgb[2], 0.0]
            };
            worst = worst.max(de(p.to_pcs(device, Intent::RelativeColorimetric), printed(rgb)));
        }
        // The 16-bit encoding and the grid (17, or 9 for CMYK's four inputs) stay well inside a just noticeable difference.
        assert!(worst < 1.5, "{name}: worst ΔE2000 {worst}");
    }
}

#[test]
fn a_matrix_profile_previews_its_own_gamut_unchanged_and_marks_wider_colours() {
    let p = Profile::parse(&matrix_trc_profile()).unwrap();
    let black = black_point(&p);
    assert!(black < 1e-6);
    let srgb_to_rec2020 = lopsy_core::working_space::conversion(lopsy_core::working_space::Gamut::Srgb, lopsy_core::working_space::Gamut::Rec2020);
    let to_pcs = rec2020_to_pcs();
    for c in [[0.5f32, 0.2, 0.1], [0.9, 0.9, 0.9], [0.05, 0.3, 0.6], [1.0, 0.0, 0.0]] {
        let rec = lopsy_core::working_space::apply(&srgb_to_rec2020, c).map(f64::from);
        let xyz = mat_vec(&to_pcs, &rec);
        let (shown, measure) = preview_colour(&p, &RELATIVE, black, xyz);
        assert!(de(shown, xyz) < 0.05, "{c:?}: {}", de(shown, xyz));
        assert!(measure < 0.1, "{c:?} is inside sRGB: {measure}");
    }
    // Rec. 2020's green is far outside sRGB.
    let (_, measure) = preview_colour(&p, &RELATIVE, black, mat_vec(&to_pcs, &[0.0, 1.0, 0.0]));
    assert!(measure > OUTSIDE as f64, "{measure}");
}

#[test]
fn the_gamut_measure_agrees_with_the_known_gamut() {
    for (name, bytes) in all_lut_profiles() {
        let p = Profile::parse(&bytes).unwrap();
        let black = black_point(&p);
        let (mut inside, mut outside) = (0, 0);
        for xyz in sample_colours() {
            let d = synthetic_icc::device_for(xyz, false);
            // A gamut tag is a table of yes and no, blurred between its points: a margin of its own.
            let margin = if name.ends_with("true") { 0.15 } else { 0.06 };
            let well_inside = d.iter().all(|&v| (margin..=1.0 - margin).contains(&v));
            // Outside by what the invented printer's nearest colour misses it by, the exact answer.
            let nearest = printed(d.map(|v| {
                let v = v.clamp(0.0, 1.0);
                if v <= 0.0031308 { v * 12.92 } else { 1.055 * v.powf(1.0 / 2.4) - 0.055 }
            }));
            let well_outside = de(xyz, nearest) > 5.0;
            let (_, measure) = preview_colour(&p, &RELATIVE, black, xyz);
            if well_inside {
                inside += 1;
                assert!(measure < OUTSIDE as f64, "{name}: {xyz:?} is inside, measure {measure}");
            }
            if well_outside {
                outside += 1;
                assert!(measure > OUTSIDE as f64, "{name}: {xyz:?} is outside, measure {measure}");
            }
        }
        assert!(inside > 20 && outside > 30, "{name}: {inside} inside, {outside} outside");
        assert!(is_inside(PCS_D50, 1e-6));
    }
}

#[test]
fn paper_white_and_ink_black_show_the_paper_and_the_ink() {
    for (name, bytes) in all_lut_profiles() {
        let p = Profile::parse(&bytes).unwrap();
        let black = black_point(&p);
        assert!((black - INK_BLACK).abs() < 0.004, "{name}: black {black}");
        let white = |o: PreviewOptions| preview_colour(&p, &o, black, PCS_D50).0;
        let dark = |o: PreviewOptions| preview_colour(&p, &o, black, [0.0; 3]).0;
        let plain = PreviewOptions { ink_black: false, ..RELATIVE };
        let paper = PreviewOptions { paper_white: true, ..plain };
        assert!(de(white(plain), PCS_D50) < 1.0, "{name}: white is the screen's");
        assert!(dark(plain)[1].abs() < 0.003, "{name}: black is the screen's: {:?}", dark(plain));
        assert!((dark(RELATIVE)[1] - INK_BLACK).abs() < 0.004, "{name}: the ink's black: {:?}", dark(RELATIVE));
        assert!(de(white(paper), PAPER_WHITE) < 1.0, "{name}: the paper's white: {:?}", white(paper));
        assert!((dark(paper)[1] - INK_BLACK * PAPER_WHITE[1]).abs() < 0.004, "{name}");
    }
}

#[test]
fn the_perceptual_intent_brings_colours_in_differently() {
    let p = Profile::parse(&lut_profile(Tables::V4, Device::Rgb, false)).unwrap();
    let black = black_point(&p);
    let perceptual = PreviewOptions { intent: Intent::Perceptual, ..RELATIVE };
    let xyz = mat_vec(&rec2020_to_pcs(), &[0.6, 0.25, 0.1]);
    let rel = preview_colour(&p, &RELATIVE, black, xyz).0;
    let per = preview_colour(&p, &perceptual, black, xyz).0;
    let chroma = |x: [f64; 3]| {
        let l = xyz_to_lab(x);
        l[1].hypot(l[2])
    };
    assert!(chroma(per) < chroma(rel) - 2.0, "perceptual {per:?}, relative {rel:?}");
}

#[test]
fn the_baked_table_and_its_reference_lookup_agree_with_the_transform() {
    let p = Profile::parse(&lut_profile(Tables::Lut16, Device::Rgb, false)).unwrap();
    let started = std::time::Instant::now();
    let table = bake(&p, &RELATIVE).unwrap();
    eprintln!("baked a {GRID}-point table in {:?}", started.elapsed());
    assert_eq!(table.texels.len(), GRID * GRID * GRID * 4);
    assert!(table.texels.iter().all(|v| v.is_finite()));
    let black = black_point(&p);
    let from_pcs = lopsy_core::colorimetry::mat_inverse(&rec2020_to_pcs());
    // Between grid points the lookup is close to the transform itself.
    for c in [[0.3f32, 0.3, 0.3], [0.2, 0.1, 0.05], [0.7, 0.6, 0.5], [0.9, 0.1, 0.1]] {
        let got = preview_pixel(&table, false, c);
        let xyz = mat_vec(&rec2020_to_pcs(), &c.map(f64::from));
        let want = mat_vec(&from_pcs, &preview_colour(&p, &RELATIVE, black, xyz).0);
        let got_xyz = mat_vec(&rec2020_to_pcs(), &got.map(f64::from));
        let want_xyz = mat_vec(&rec2020_to_pcs(), &want);
        assert!(de(got_xyz, want_xyz) < 1.5, "{c:?}: {got:?} against {want:?}");
    }
    // The warning greys what is outside and leaves the rest.
    assert_eq!(preview_pixel(&table, true, [0.9, 0.0, 0.0]), [GAMUT_WARNING_GREY; 3]);
    assert_ne!(preview_pixel(&table, true, [0.3, 0.3, 0.3]), [GAMUT_WARNING_GREY; 3]);
    // Above white is rolled to white first.
    assert_eq!(preview_pixel(&table, false, [4.0, 4.0, 4.0]), preview_pixel(&table, false, [1.0, 1.0, 1.0]));
}

// ---- refusals and damaged files ---------------------------------------

#[test]
fn a_damaged_tag_that_is_not_read_is_ignored() {
    let mut p = lut_profile(Tables::V4, Device::Rgb, false);
    // The first tag is desc: point it past the end.
    let len = p.len() as u32;
    p[132 + 4..132 + 8].copy_from_slice(&len.to_be_bytes());
    let profile = Profile::parse(&p).expect("reads without its description");
    assert_eq!(profile.description, "");
}

#[test]
fn every_refusal_is_a_sentence() {
    let good = lut_profile(Tables::V4, Device::Rgb, false);
    let with = |at: usize, bytes: &[u8]| {
        let mut p = good.clone();
        p[at..at + bytes.len()].copy_from_slice(bytes);
        p
    };
    let cases: Vec<(&str, Vec<u8>)> = vec![
        ("short", vec![0u8; 100]),
        ("no signature", with(36, b"xxxx")),
        ("size", with(0, &(good.len() as u32 + 1).to_be_bytes())),
        ("version 5", with(8, &[5])),
        ("link", with(12, b"link")),
        ("abstract", with(12, b"abst")),
        ("grey", with(16, b"GRAY")),
        ("six inks", with(16, b"6CLR")),
        ("pcs", with(20, b"RGB ")),
        ("tag count", with(128, &u32::MAX.to_be_bytes())),
        // The third tag is A2B0 (desc, wtpt, A2B0, …): one the preview reads.
        ("tag outside", with(132 + 12 * 2 + 4, &(good.len() as u32).to_be_bytes())),
        ("too large", vec![0u8; MAX_PROFILE_BYTES + 1]),
    ];
    for (name, bytes) in cases {
        let err = Profile::parse(&bytes).expect_err(name);
        assert!(err.ends_with('.') && err.len() > 20 && err.chars().next().unwrap().is_uppercase(), "{name}: {err}");
    }
}

/// A tiny deterministic generator (xorshift), so the fuzzing is the same every run.
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
}

fn exercise(bytes: &[u8]) {
    if let Ok(p) = Profile::parse(bytes) {
        let _ = p.summary();
        let black = black_point(&p);
        assert!(black.is_finite());
        for intent in [Intent::Perceptual, Intent::RelativeColorimetric] {
            let options = PreviewOptions { intent, paper_white: true, ink_black: true };
            for xyz in [[0.0; 3], PCS_D50, [0.2, 0.1, 0.05], [0.4, 0.6, 0.2]] {
                let (c, m) = preview_colour(&p, &options, black, xyz);
                assert!(c.iter().all(|v| v.is_finite()) && m.is_finite());
            }
        }
    }
}

#[test]
fn byte_flips_never_panic() {
    let mut profiles = all_lut_profiles();
    profiles.push(("matrix".to_string(), matrix_trc_profile()));
    let mut rng = Rng(0x9e37_79b9_7f4a_7c15);
    for (_, good) in &profiles {
        for _ in 0..400 {
            let mut bytes = good.clone();
            let flips = 1 + (rng.next() % 8) as usize;
            for _ in 0..flips {
                // Mostly the header, tag table and the tables' own headers, where a flip changes a size or an offset.
                let at = if rng.next() % 2 == 0 { (rng.next() % 400) as usize } else { (rng.next() as usize) % bytes.len() };
                let at = at.min(bytes.len() - 1);
                bytes[at] ^= 1 << (rng.next() % 8);
            }
            exercise(&bytes);
        }
    }
    // One whole bake of a damaged file that still parses.
    for seed in 1..200u64 {
        let mut rng = Rng(seed);
        let mut bytes = profiles[0].1.clone();
        let at = 600 + (rng.next() as usize) % (bytes.len() - 600);
        bytes[at] ^= 0xff;
        if let Ok(p) = Profile::parse(&bytes) {
            let table = bake(&p, &RELATIVE).expect("a parsed profile bakes");
            assert!(table.texels.iter().all(|v| v.is_finite()));
            break;
        }
    }
}

#[test]
fn truncation_never_panics() {
    let mut profiles = all_lut_profiles();
    profiles.push(("matrix".to_string(), matrix_trc_profile()));
    for (name, good) in &profiles {
        for len in (0..good.len()).step_by(7) {
            assert!(Profile::parse(&good[..len]).is_err(), "{name}: cut to {len} parsed");
            // The header still says the whole length: the size check refuses it. Say a shorter length too.
            let mut cut = good[..len].to_vec();
            if cut.len() >= 4 {
                cut[0..4].copy_from_slice(&(len as u32).to_be_bytes());
                exercise(&cut);
            }
        }
    }
}

/// Real profiles, when `LOPSY_ICC_SAMPLES` names a folder of `.icc` and
/// `.icm` files (none is in this repository): each one is read, or refused
/// with a sentence, and one that is read bakes a finite table for both
/// intents. Without it the test notes that and passes.
#[test]
fn real_profiles_from_lopsy_icc_samples() {
    let Ok(dir) = samples::var("LOPSY_ICC_SAMPLES") else {
        eprintln!("LOPSY_ICC_SAMPLES is not set: no real profiles read");
        return;
    };
    let mut entries: Vec<_> = std::fs::read_dir(&dir).expect("the folder").flatten().map(|e| e.path()).collect();
    entries.sort();
    for path in entries {
        let is_profile = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("icc") || e.eq_ignore_ascii_case("icm"));
        if !is_profile {
            continue;
        }
        let bytes = std::fs::read(&path).expect("reads");
        let name = path.file_name().unwrap().to_string_lossy().to_string();
        match Profile::parse(&bytes) {
            Err(e) => {
                assert!(e.ends_with('.'), "{name}: {e}");
                eprintln!("{name}: refused: {e}");
            }
            Ok(p) => {
                let s = p.summary();
                let black = black_point(&p);
                let grey = mat_vec(&rec2020_to_pcs(), &[0.18, 0.18, 0.18]);
                for intent in [Intent::Perceptual, Intent::RelativeColorimetric] {
                    let options = PreviewOptions { intent, paper_white: false, ink_black: true };
                    let started = std::time::Instant::now();
                    let table = bake(&p, &options).unwrap_or_else(|e| panic!("{name}: {e}"));
                    let took = started.elapsed();
                    let marked = table.texels.chunks(4).filter(|t| t[3] > OUTSIDE).count();
                    let (shown, measure) = preview_colour(&p, &options, black, grey);
                    eprintln!(
                        "{name}: {intent:?} {} {} v{} '{}': black Y {black:.4}, mid grey moves ΔE {:.2} (measure {measure:.2}), {marked} of {} grid points outside, baked in {took:?}",
                        s.class,
                        s.device,
                        s.version,
                        s.description,
                        de(shown, grey),
                        GRID * GRID * GRID
                    );
                }
            }
        }
    }
}

/// The e2e suite adds this SYNTHETIC profile (`apps/photonamous/e2e/edit-print-preview.spec.ts`).
/// `LOPSY_ICC_FIXTURE_UPDATE=1` writes it again after a change to the writer.
#[test]
fn the_e2e_fixture_is_the_synthetic_printer() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/photonamous/e2e/fixtures/synthetic-print.icc");
    let bytes = lut_profile(Tables::V4, Device::Rgb, false);
    if std::env::var("LOPSY_ICC_FIXTURE_UPDATE").is_ok() {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, &bytes).unwrap();
    }
    let on_disk = std::fs::read(&path).expect("the fixture exists (LOPSY_ICC_FIXTURE_UPDATE=1 writes it)");
    assert!(on_disk == bytes, "the e2e fixture differs from the writer: run with LOPSY_ICC_FIXTURE_UPDATE=1");
}
