//! Red and blue of a decoded RAF are the right way round. For every `.RAF`
//! in `LOPSY_RAF_SAMPLES` that decodes, the log of red over blue in blocks
//! of the white-balanced mosaic (`prepare_raf`, each site counted as the
//! colour its pattern says) must rise and fall with the same blocks' log of
//! red over blue in the JPEG the file embeds: their correlation is
//! positive. A pattern with red and blue exchanged makes it negative.
//!
//! Files that do not decode, files whose JPEG is turned against the mosaic
//! or has no colour, and files with too few unclipped, lit blocks are noted
//! and skipped. Without `LOPSY_RAF_SAMPLES` the test notes
//! that and passes. Full-size files: `--release`.

#[path = "support/samples.rs"]
mod samples;

use std::path::PathBuf;

const COLUMNS: usize = 64;
const ROWS: usize = 42;

fn files() -> Vec<PathBuf> {
    let Some(dir) = samples::var_os("LOPSY_RAF_SAMPLES") else {
        eprintln!("LOPSY_RAF_SAMPLES is not set: skipped");
        return Vec::new();
    };
    let mut v: Vec<PathBuf> = std::fs::read_dir(dir).map(|r| r.flatten().map(|e| e.path()).collect()).unwrap_or_default();
    v.retain(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("raf")));
    v.sort();
    v
}

fn srgb_to_linear(v: u8) -> f64 {
    let e = f64::from(v) / 255.0;
    if e <= 0.04045 { e / 12.92 } else { ((e + 0.055) / 1.055).powf(2.4) }
}

fn correlation(a: &[f64], b: &[f64]) -> f64 {
    let n = a.len() as f64;
    let (ma, mb) = (a.iter().sum::<f64>() / n, b.iter().sum::<f64>() / n);
    let (mut ab, mut aa, mut bb) = (0.0, 0.0, 0.0);
    for (x, y) in a.iter().zip(b) {
        ab += (x - ma) * (y - mb);
        aa += (x - ma) * (x - ma);
        bb += (y - mb) * (y - mb);
    }
    ab / (aa * bb).sqrt()
}

/// The correlation of log(R/B) per block between the decoded mosaic and
/// the embedded JPEG, with how many blocks were usable; `Err` for a file
/// that cannot be compared.
fn red_blue_correlation(data: &[u8]) -> Result<(f64, usize), String> {
    let prep = lopsy_core::raf::prepare_raf(data, lopsy_core::raf::RafDecodeOpts::default())?;
    let p = &prep.params;
    let (w, h) = (p.width as usize, p.height as usize);
    let period = if p.is_xtrans { 6 } else { 2 };
    let clip = p.clip_levels.unwrap_or([1.0; 3]);

    let jpeg = lopsy_core::raf::extract_jpeg_preview(data)?;
    let mut decoder = jpeg_decoder::Decoder::new(jpeg.as_slice());
    let px = decoder.decode().map_err(|e| e.to_string())?;
    let info = decoder.info().ok_or("no JPEG info")?;
    if info.pixel_format != jpeg_decoder::PixelFormat::RGB24 {
        return Err("the JPEG is not RGB".into());
    }
    let (jw, jh) = (info.width as usize, info.height as usize);
    if (jw > jh) != (w > h) {
        return Err(format!("the JPEG ({jw} × {jh}) is turned against the mosaic ({w} × {h})"));
    }

    // Per block: the mosaic's sum and count per colour, and whether a site clipped.
    let mut ours = vec![([0.0f64; 3], [0u32; 3], false); COLUMNS * ROWS];
    for row in 0..h {
        for col in 0..w {
            let ch = p.cfa[(row % period) * period + col % period] as usize;
            let v = prep.mosaic[row * w + col];
            let b = &mut ours[(row * ROWS / h) * COLUMNS + col * COLUMNS / w];
            b.0[ch] += f64::from(v);
            b.1[ch] += 1;
            b.2 |= v >= clip[ch] * 0.95;
        }
    }
    let mut theirs = vec![([0.0f64; 3], 0u32, false); COLUMNS * ROWS];
    for y in 0..jh {
        for x in 0..jw {
            let b = &mut theirs[(y * ROWS / jh) * COLUMNS + x * COLUMNS / jw];
            for k in 0..3 {
                let v = px[(y * jw + x) * 3 + k];
                b.0[k] += srgb_to_linear(v);
                b.2 |= v >= 250;
            }
            b.1 += 1;
        }
    }

    let (mut a, mut b) = (Vec::new(), Vec::new());
    for ((sum, count, clipped), (jsum, jcount, jclipped)) in ours.iter().zip(&theirs) {
        if *clipped || *jclipped {
            continue;
        }
        let m: [f64; 3] = std::array::from_fn(|k| sum[k] / f64::from(count[k].max(1)));
        let j: [f64; 3] = std::array::from_fn(|k| jsum[k] / f64::from((*jcount).max(1)));
        if m.iter().any(|&v| v < 0.002) || j.iter().any(|&v| v < 0.004) {
            continue;
        }
        a.push((m[0] / m[2]).ln());
        b.push((j[0] / j[2]).ln());
    }
    if a.len() < 50 {
        return Err(format!("only {} usable blocks", a.len()));
    }
    let r = correlation(&a, &b);
    if !r.is_finite() {
        // A monochrome JPEG: red over blue never varies.
        return Err("the JPEG has no colour to compare".into());
    }
    Ok((r, a.len()))
}

#[test]
fn red_and_blue_follow_the_embedded_jpeg() {
    let mut checked = 0;
    let mut wrong = Vec::new();
    for path in files() {
        let name = path.file_name().unwrap().to_string_lossy().to_string();
        let data = std::fs::read(&path).unwrap();
        match red_blue_correlation(&data) {
            Ok((r, blocks)) => {
                eprintln!("{name}: {r:+.3} over {blocks} blocks");
                if r <= 0.0 {
                    wrong.push(format!("{name}: {r:+.3}"));
                }
                checked += 1;
            }
            Err(e) => eprintln!("{name}: skipped ({e})"),
        }
    }
    eprintln!("{checked} files compared");
    assert!(wrong.is_empty(), "red and blue exchanged against the embedded JPEG:\n{}", wrong.join("\n"));
}
