//! NEF files must decode as recorded: each one's baked decode and prepared
//! linear plane (with its parameters and develop defaults) are hashed and
//! compared with recorded hashes (see `EXPECTED`). A sample is known by
//! its body, layout and depth, not its file name, so the folder's names
//! do not matter.
//!
//! Needs `LOPSY_NEF_SAMPLES` (CC0 files from raw.pixls.us); without it the
//! test notes that and passes. Slow in a debug build: run with
//! `--release`. `LOPSY_NEF_HASH_PRINT=1` prints the hashes of every file
//! in the folder that decodes.

#[path = "support/samples.rs"]
mod samples;

use std::path::PathBuf;

use lopsy_core::nef;

struct Fnv(u64);

impl Fnv {
    fn new() -> Self {
        Fnv(0xcbf2_9ce4_8422_2325)
    }
    fn eat(&mut self, bytes: &[u8]) {
        for &b in bytes {
            self.0 ^= u64::from(b);
            self.0 = self.0.wrapping_mul(0x0100_0000_01b3);
        }
    }
    fn floats(&mut self, v: &[f32]) {
        for x in v {
            self.eat(&x.to_bits().to_le_bytes());
        }
    }
}

fn key(info: &nef::NefInfo) -> String {
    format!("{} {:?} {}-bit", info.camera_model, info.layout, info.bits)
}

fn baked_hash(data: &[u8]) -> u64 {
    let img = nef::read_nef(data).unwrap();
    let mut h = Fnv::new();
    h.eat(&img.image.width.to_le_bytes());
    h.eat(&img.image.height.to_le_bytes());
    h.floats(&img.image.pixels);
    h.eat(format!("{:?} {} {}", img.colour, img.camera_model, img.exposure_ev).as_bytes());
    h.0
}

fn linear_hash(data: &[u8]) -> u64 {
    let prep = nef::linear::prepare_nef(data).unwrap();
    let mut h = Fnv::new();
    h.floats(&prep.plane);
    let d = lopsy_core::raw::bayer::develop_defaults(&prep.params);
    h.floats(&d.cam_to_rgb);
    h.floats(&d.wb_ratio);
    h.floats(&prep.params.as_shot_gain);
    h.eat(&prep.params.width.to_le_bytes());
    h.eat(&prep.params.height.to_le_bytes());
    h.eat(format!("{:?}", prep.params.cfa).as_bytes());
    h.0
}

/// (body, layout and depth; baked decode; linear plane and defaults),
/// recorded when the NEF decoder was written, and again when the crop of
/// a file without one came to be placed where the camera's JPEG is (the
/// two D3 files moved by one column) and compressed files came to open;
/// both D850 files' with the matrix of the engine's own the D850 takes.
///
/// The baked column was recorded again when the baked decode came to take
/// `raw::demosaic::demosaic` (GBTF green, MLRI red and blue) in place of
/// the bilinear demosaic, which changed every baked pixel. The linear
/// column hashes the plane before the demosaic and did not move.
const EXPECTED: [(&str, u64, u64); 15] = [
    ("NIKON D200 Packed { bits: 12, row_bytes: 5856, msb_first: true } 12-bit", 0x97c5b90b45112fea, 0x3716b1fd36e83ca5),
    ("NIKON D3 Compressed { lossless: true } 12-bit", 0x5e68903f39dc23c6, 0x229c5b78e3f35a4d),
    ("NIKON D3 Packed { bits: 12, row_bytes: 6432, msb_first: true } 12-bit", 0xff6905fd2bca923c, 0xc20bb4251b41788f),
    ("NIKON D3 Compressed { lossless: false } 14-bit", 0x7120f8223ebc3881, 0xf697ab8934228d23),
    ("NIKON D3 Words { big_endian: true } 14-bit", 0xeef79d54ac1de347, 0x666dd55136ee7075),
    ("NIKON D500 Packed { bits: 12, row_bytes: 8400, msb_first: false } 12-bit", 0x7df6f7673b9224f2, 0xd0de66b78dcce734),
    ("NIKON D6 Packed { bits: 14, row_bytes: 9776, msb_first: false } 14-bit", 0x81f9809ab7a25cfc, 0xae3b47b3864481e7),
    ("NIKON D7000 Compressed { lossless: false } 12-bit", 0xd576f1b6096cadf1, 0x4de893c298d03bf3),
    ("NIKON D850 Compressed { lossless: false } 12-bit", 0x4b7335a9dc2be972, 0x5fd6bca77919099c),
    ("NIKON D850 Words { big_endian: false } 14-bit", 0x430cd1d95eb5912f, 0x9b06fe73b0531b1d),
    ("NIKON Z 30 Compressed { lossless: true } 14-bit", 0x032cb176783b38fb, 0x96371b0f856baa38),
    ("NIKON Z 6 Packed { bits: 12, row_bytes: 9104, msb_first: false } 12-bit", 0x47fb159dbe43d3cd, 0xda7fdb18c758e65f),
    ("NIKON Z 6 Compressed { lossless: true } 14-bit", 0x6f2f2323aa5b1360, 0x151d6cee1cbde762),
    ("NIKON Z 6 Packed { bits: 14, row_bytes: 10624, msb_first: false } 14-bit", 0xaea8db7f8138341e, 0x1fa2b6a9882016e8),
    ("NIKON Z 7_2 Compressed { lossless: false } 12-bit", 0x7f514630c8d07478, 0xaeea3391abad1f66),
];

#[test]
fn nefs_decode_as_recorded() {
    let Some(dir) = samples::var_os("LOPSY_NEF_SAMPLES").map(PathBuf::from) else {
        eprintln!("LOPSY_NEF_SAMPLES is not set: skipping the NEF decode hashes");
        return;
    };
    let mut files: Vec<PathBuf> = std::fs::read_dir(&dir).unwrap().flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("nef"))).collect();
    files.sort();
    let print = std::env::var_os("LOPSY_NEF_HASH_PRINT").is_some();
    let mut seen = Vec::new();
    for p in files {
        let data = std::fs::read(&p).unwrap();
        let Ok(info) = nef::read_info(&data) else { continue };
        let k = key(&info);
        let (baked, linear) = (baked_hash(&data), linear_hash(&data));
        if print {
            println!("    (\"{k}\", {baked:#018x}, {linear:#018x}),");
            continue;
        }
        let Some(&(_, want_baked, want_linear)) = EXPECTED.iter().find(|e| e.0 == k) else {
            eprintln!("{}: {k} has no recorded hashes", p.display());
            continue;
        };
        assert_eq!(baked, want_baked, "{}: the baked NEF decode changed", p.display());
        assert_eq!(linear, want_linear, "{}: the linear NEF decode changed", p.display());
        seen.push(k);
    }
    for (k, _, _) in EXPECTED {
        if !seen.iter().any(|s| s == k) {
            eprintln!("{k}: no such file in {}: skipped", dir.display());
        }
    }
}
