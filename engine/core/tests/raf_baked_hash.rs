//! Lopsy's baked RAF decode (`read_raf`: `render_rgb`, the clamp and the
//! orientation) must not change when the linear path does. Each sample
//! file's decoded pixels are hashed and compared with a recorded hash
//! (see `EXPECTED` for when they were last recorded, and why).
//! `LOPSY_BAKED_HASH_PRINT=1` prints the hashes of every `.RAF` in the
//! folder.
//!
//! Needs `LOPSY_RAF_SAMPLES` (a clone of `theseamusjames/sample-raf-images`);
//! without it the test notes that and passes. Slow in a debug build: run
//! with `--release`.

#[path = "support/samples.rs"]
mod samples;

use std::path::PathBuf;

/// FNV-1a 64 over the bit patterns of the decoded floats, with the size.
fn hash_pixels(width: u32, height: u32, pixels: &[f32]) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    let mut eat = |bytes: &[u8]| {
        for &b in bytes {
            h ^= u64::from(b);
            h = h.wrapping_mul(0x0100_0000_01b3);
        }
    };
    eat(&width.to_le_bytes());
    eat(&height.to_le_bytes());
    for v in pixels {
        eat(&v.to_bits().to_le_bytes());
    }
    h
}

/// The hashes of `read_raf`, recorded when the film looks of Velvia,
/// FilmMode 0x120 and Classic Chrome (`lopsy_core::raf::film_looks`)
/// replaced their curve and saturation: every sample was shot with one of
/// them, so every one moved. Before that, when the sensor's matrix in
/// `lopsy_core::camera_colour` replaced the earlier one, and before that
/// those of commit 837f69227.
const EXPECTED: [(&str, u64); 8] = [
    ("DSCF6952.RAF", 0xdd2a26b18c449a43),
    ("DSCF7795.RAF", 0x1f889acec7a9dbe7),
    ("DSCF7863.RAF", 0x88231cc5c9d98924),
    ("DSCF7912.RAF", 0x77f2feea813d9da7),
    ("DSCF8005.RAF", 0xcb2520ed7850a9dc),
    ("DSCF8078.RAF", 0x53516b9e9ff53a0c),
    ("DSCF8169.RAF", 0x970eb27774395451),
    ("DSCF8267.RAF", 0x513116ec4e6ccb5b),
];

#[test]
fn baked_decode_is_unchanged_on_every_sample() {
    let Some(dir) = samples::var_os("LOPSY_RAF_SAMPLES").map(PathBuf::from) else {
        eprintln!("LOPSY_RAF_SAMPLES is not set: skipping the baked-decode hashes");
        return;
    };
    // Printed first, so a decode changed on purpose can be recorded.
    if std::env::var_os("LOPSY_BAKED_HASH_PRINT").is_some() {
        for entry in std::fs::read_dir(&dir).unwrap().flatten() {
            let p = entry.path();
            if p.extension().is_some_and(|e| e.eq_ignore_ascii_case("raf")) {
                let img = lopsy_core::raf::read_raf(&std::fs::read(&p).unwrap()).unwrap();
                println!("(\"{}\", {:#018x}),", p.file_name().unwrap().to_string_lossy(), hash_pixels(img.width, img.height, &img.pixels));
            }
        }
    }
    let mut seen = 0;
    for (name, expected) in EXPECTED {
        let path = dir.join(name);
        let Ok(data) = std::fs::read(&path) else {
            eprintln!("{name} is not in {}: skipped", dir.display());
            continue;
        };
        let img = lopsy_core::raf::read_raf(&data).unwrap();
        let got = hash_pixels(img.width, img.height, &img.pixels);
        eprintln!("{name}: {got:#018x}");
        assert_eq!(got, expected, "{name}: the baked decode changed");
        seen += 1;
    }
    eprintln!("{seen} sample files hashed");
}
