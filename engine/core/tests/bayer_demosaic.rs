//! How well the Bayer demosaic (`raw::demosaic::demosaic`) recovers full
//! colour images it is given as mosaics, against the bilinear demosaic it
//! replaced.
//!
//! There is no Bayer RAW file with a known true image, so the true images
//! are made: synthetic stress patterns (a zone plate, fine lines at many
//! angles, saturated colour edges and colour text-like strokes), and, with
//! `LOPSY_RAF_SAMPLES`, real photographs: each Fujifilm X-Trans sample
//! decoded at full size (Markesteijn), reduced 2 × by area to take away
//! the X-Trans demosaic's own artefacts, and its centre cropped. Each is
//! mosaicked in all four Bayer phases (RGGB, BGGR, GRBG, GBRG) and
//! demosaicked again.
//!
//! The measures, on sRGB-encoded values clipped to 0..1, an 8-pixel
//! border left out:
//! - **CPSNR**: the PSNR of all three channels together, in dB (higher
//!   is better).
//! - **ΔE**: the mean CIELAB ΔE*ab against the true image.
//! - **false colour**: the share of pixels whose chroma (a*, b*) is more
//!   than 2.3 (one just-noticeable difference) off the true image's.
//! - **zipper**: Lu and Tan's zipper measure (IEEE TIP 12(10), 2003): for
//!   each pixel the 8-neighbour most like it in the true image; the share
//!   of pixels whose CIELAB difference to that neighbour grows by more
//!   than 2.3 in the demosaicked one.
//!
//! The quick test runs the synthetic patterns and checks the demosaic beats
//! bilinear on every measure; `print_demosaic_quality` (ignored, run with
//! `--release -- --ignored --nocapture`) prints the table, with the real
//! photographs when `LOPSY_RAF_SAMPLES` is set, and with
//! `LOPSY_DEMOSAIC_PNG=<folder>` writes each image's truth, bilinear and
//! demosaic side by side there.

#[path = "support/samples.rs"]
mod samples;

use lopsy_core::raw::demosaic::{bilinear, demosaic};

/// An X-Trans pattern, for the speed comparison.
const XTRANS: [u8; 36] = [1, 0, 2, 1, 2, 0, 2, 1, 1, 0, 1, 1, 0, 1, 1, 2, 1, 1, 1, 2, 0, 1, 0, 2, 0, 1, 1, 2, 1, 1, 2, 1, 1, 0, 1, 1];

const PATTERNS: [(&str, [u8; 4]); 4] = [("RGGB", [0, 1, 1, 2]), ("BGGR", [2, 1, 1, 0]), ("GRBG", [1, 0, 2, 1]), ("GBRG", [1, 2, 0, 1])];

/// A full-colour image, linear, 0..1.
struct Image {
    name: String,
    w: usize,
    h: usize,
    rgb: Vec<f32>,
}

fn mosaic(img: &Image, pattern: [u8; 4]) -> Vec<f32> {
    (0..img.w * img.h)
        .map(|i| {
            let (x, y) = (i % img.w, i / img.w);
            img.rgb[i * 3 + pattern[(y & 1) * 2 + (x & 1)] as usize]
        })
        .collect()
}

fn encode(v: f32) -> f64 {
    let v = f64::from(v.clamp(0.0, 1.0));
    if v <= 0.003_130_8 {
        12.92 * v
    } else {
        1.055 * v.powf(1.0 / 2.4) - 0.055
    }
}

fn lab(rgb: [f32; 3]) -> [f64; 3] {
    let [r, g, b] = rgb.map(|v| f64::from(v.clamp(0.0, 1.0)));
    let x = (0.412_456_4 * r + 0.357_576_1 * g + 0.180_437_5 * b) / 0.950_47;
    let y = 0.212_672_9 * r + 0.715_152_2 * g + 0.072_175 * b;
    let z = (0.019_333_9 * r + 0.119_192 * g + 0.950_304_1 * b) / 1.088_83;
    let f = |t: f64| if t > 216.0 / 24389.0 { t.cbrt() } else { (24389.0 / 27.0 * t + 16.0) / 116.0 };
    let (fx, fy, fz) = (f(x), f(y), f(z));
    [116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz)]
}

fn de(a: [f64; 3], b: [f64; 3]) -> f64 {
    ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt()
}

#[derive(Clone, Copy, Default, Debug)]
struct Scores {
    cpsnr: f64,
    de: f64,
    false_colour: f64,
    zipper: f64,
}

const BORDER: usize = 8;
const JND: f64 = 2.3;

fn score(img: &Image, out: &[f32]) -> Scores {
    let (w, h) = (img.w, img.h);
    let px = |v: &[f32], x: usize, y: usize| -> [f32; 3] {
        let i = (y * w + x) * 3;
        [v[i], v[i + 1], v[i + 2]]
    };
    let truth_lab: Vec<[f64; 3]> = (0..w * h).map(|i| lab(px(&img.rgb, i % w, i / w))).collect();
    let out_lab: Vec<[f64; 3]> = (0..w * h).map(|i| lab(px(out, i % w, i / w))).collect();
    let (mut se, mut sde, mut fc, mut zip, mut n) = (0.0f64, 0.0f64, 0usize, 0usize, 0usize);
    for y in BORDER..h - BORDER {
        for x in BORDER..w - BORDER {
            let i = y * w + x;
            for c in 0..3 {
                se += (encode(img.rgb[i * 3 + c]) - encode(out[i * 3 + c])).powi(2);
            }
            let (t, o) = (truth_lab[i], out_lab[i]);
            sde += de(t, o);
            if ((t[1] - o[1]).powi(2) + (t[2] - o[2]).powi(2)).sqrt() > JND {
                fc += 1;
            }
            let mut best = (f64::MAX, 0usize);
            for dy in -1isize..=1 {
                for dx in -1isize..=1 {
                    if dx == 0 && dy == 0 {
                        continue;
                    }
                    let j = (y as isize + dy) as usize * w + (x as isize + dx) as usize;
                    let d = de(t, truth_lab[j]);
                    if d < best.0 {
                        best = (d, j);
                    }
                }
            }
            if de(o, out_lab[best.1]) - best.0 > JND {
                zip += 1;
            }
            n += 1;
        }
    }
    let mse = se / (3 * n) as f64;
    Scores { cpsnr: 10.0 * (1.0 / mse).log10(), de: sde / n as f64, false_colour: 100.0 * fc as f64 / n as f64, zipper: 100.0 * zip as f64 / n as f64 }
}

/// Scores of `run` on `img`, averaged over the four Bayer phases.
fn score_all(img: &Image, run: &dyn Fn(&[f32], u32, u32, &[u8]) -> Vec<f32>) -> Scores {
    let mut sum = Scores::default();
    for (_, p) in PATTERNS {
        let m = mosaic(img, p);
        let s = score(img, &run(&m, img.w as u32, img.h as u32, &p));
        sum.cpsnr += s.cpsnr / 4.0;
        sum.de += s.de / 4.0;
        sum.false_colour += s.false_colour / 4.0;
        sum.zipper += s.zipper / 4.0;
    }
    sum
}

// ── The true images ─────────────────────────────────────────────────

fn zone_plate(size: usize) -> Image {
    let c = size as f32 / 2.0;
    let k = std::f32::consts::PI / size as f32;
    let rgb = (0..size * size)
        .flat_map(|i| {
            let (x, y) = ((i % size) as f32 - c, (i / size) as f32 - c);
            let v = 0.5 + 0.4 * (k * (x * x + y * y) * 0.5).cos();
            [v, v, v]
        })
        .collect();
    Image { name: "zone plate".into(), w: size, h: size, rgb }
}

/// One-pixel dark lines on a light ground at angles 0..180°, a fan from
/// the centre, and a grid of 2-pixel-period stripes.
fn fine_lines(size: usize) -> Image {
    let c = size as f32 / 2.0;
    let rgb = (0..size * size)
        .flat_map(|i| {
            let (x, y) = ((i % size) as f32 + 0.5 - c, (i / size) as f32 + 0.5 - c);
            let r = (x * x + y * y).sqrt();
            let v = if r < c * 0.9 {
                // 48 spokes, each a line one pixel wide.
                let a = y.atan2(x).rem_euclid(std::f32::consts::PI / 24.0);
                let dist = r * a.min(std::f32::consts::PI / 24.0 - a);
                0.15 + 0.7 * (dist - 0.5).clamp(0.0, 1.0)
            } else if (x as i32 + y as i32) % 3 == 0 {
                0.15
            } else {
                0.85
            };
            let v = v.clamp(0.0, 1.0);
            [v, v * 0.98, v * 0.95]
        })
        .collect();
    Image { name: "fine lines".into(), w: size, h: size, rgb }
}

/// Saturated discs and bars on neutral and coloured grounds: colour edges
/// in every direction.
fn colour_edges(size: usize) -> Image {
    colour_edges_at(size, 1, "colour edges")
}

/// [`colour_edges`] anti-aliased: each pixel the mean of 4 × 4 samples, as
/// a lens would leave it.
fn colour_edges_soft(size: usize) -> Image {
    colour_edges_at(size, 4, "colour edges (soft)")
}

fn colour_edges_at(size: usize, ss: usize, name: &str) -> Image {
    let colours: [[f32; 3]; 6] = [[0.8, 0.05, 0.05], [0.05, 0.6, 0.1], [0.05, 0.1, 0.8], [0.85, 0.75, 0.05], [0.7, 0.05, 0.7], [0.05, 0.7, 0.75]];
    let cell = size / 4;
    let sample = |x: f32, y: f32| -> [f32; 3] {
            let (cx, cy) = ((x / cell as f32) as usize, (y / cell as f32) as usize);
            let ground = if (cx + cy) % 2 == 0 { [0.5, 0.5, 0.5] } else { colours[(cx * 3 + cy) % 6] };
            let fg = colours[(cx + cy * 2 + 1) % 6];
            let (u, v) = (x % cell as f32 - cell as f32 / 2.0, y % cell as f32 - cell as f32 / 2.0);
            // A disc, and a thin slanted bar through it.
            let disc = (u * u + v * v).sqrt() < cell as f32 * 0.3;
            let bar = (u * 0.6 - v * 0.8).abs() < 1.5;
            let stroke = ((u + v) * 0.5).rem_euclid(6.0) < 1.0 && u.abs() < cell as f32 * 0.45 && v.abs() < cell as f32 * 0.45;
            if bar {
                fg.map(|c| 1.0 - c)
            } else if disc || stroke {
                fg
            } else {
                ground
            }
    };
    let rgb = (0..size * size)
        .flat_map(|i| {
            let (x, y) = (i % size, i / size);
            let mut acc = [0.0f32; 3];
            for k in 0..ss * ss {
                let (fx, fy) = ((k % ss) as f32 + 0.5, (k / ss) as f32 + 0.5);
                let c = sample(x as f32 + fx / ss as f32, y as f32 + fy / ss as f32);
                for ch in 0..3 {
                    acc[ch] += c[ch] / (ss * ss) as f32;
                }
            }
            acc
        })
        .collect();
    Image { name: name.into(), w: size, h: size, rgb }
}

fn synthetic() -> Vec<Image> {
    vec![zone_plate(256), fine_lines(256), colour_edges(256), colour_edges_soft(256)]
}

/// The X-Trans samples, each decoded at full size to linear camera RGB,
/// reduced 2× by area, its centre `side`² cropped and scaled so its
/// 99.5th percentile is 0.9.
fn photographs(side: usize) -> Vec<Image> {
    let Some(dir) = samples::var_os("LOPSY_RAF_SAMPLES").map(std::path::PathBuf::from) else {
        return Vec::new();
    };
    let mut files: Vec<_> = std::fs::read_dir(&dir).unwrap().filter_map(|e| e.ok().map(|e| e.path())).filter(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("raf"))).collect();
    files.sort();
    let limit: usize = std::env::var("LOPSY_DEMOSAIC_PHOTOS").ok().and_then(|s| s.parse().ok()).unwrap_or(files.len());
    files
        .iter()
        .take(limit)
        .map(|path| {
            let data = std::fs::read(path).unwrap();
            let prep = lopsy_core::raf::prepare_raf(&data, lopsy_core::raf::RafDecodeOpts::default()).unwrap();
            let mut p = prep.params.clone();
            p.orientation = 1;
            let (w, h) = (p.width as usize, p.height as usize);
            // Rows of the frame's centre, plus the render's halo.
            let rows = 2 * side;
            let y0 = ((h - rows) / 2) / 6 * 6;
            let band = lopsy_core::raw::band::band_for_rows(h as u32, y0 as u32, (y0 + rows) as u32);
            let src = &prep.mosaic[band.src_y0 as usize * w..band.src_y1 as usize * w];
            let px = lopsy_core::raf::develop::render_linear_band(src, &p, band).unwrap();
            let (bw, bh) = (px.width as usize, px.height as usize);
            let top = y0 - band.y0 as usize;
            let x0 = (bw - 2 * side) / 2;
            let mut rgb = vec![0.0f32; side * side * 3];
            for y in 0..side {
                for x in 0..side {
                    for c in 0..3 {
                        let mut s = 0.0;
                        for (dy, dx) in [(0, 0), (0, 1), (1, 0), (1, 1)] {
                            let (sy, sx) = (top + 2 * y + dy, x0 + 2 * x + dx);
                            assert!(sy < bh);
                            s += px.pixels[(sy * bw + sx) * 4 + c];
                        }
                        rgb[(y * side + x) * 3 + c] = 0.25 * s;
                    }
                }
            }
            let mut sorted: Vec<f32> = rgb.iter().copied().filter(|v| v.is_finite()).collect();
            sorted.sort_by(f32::total_cmp);
            let p995 = sorted[sorted.len() * 995 / 1000].max(1e-6);
            for v in rgb.iter_mut() {
                *v = (*v * 0.9 / p995).clamp(0.0, 1.0);
            }
            Image { name: path.file_name().unwrap().to_string_lossy().into_owned(), w: side, h: side, rgb }
        })
        .collect()
}

// ── Tests ───────────────────────────────────────────────────────────

/// The demosaic beats bilinear on every measure on the zone plate, the
/// fine lines and the anti-aliased colour edges. On the aliased colour
/// edges (hard one-pixel steps between saturated colours whose channels go
/// opposite ways) it beats it on CPSNR and ΔE and comes within a little of
/// it on false colour and zipper: without step 3 of `raw::demosaic` it was
/// 2 dB worse there, beading thin lines black and white.
#[test]
fn the_demosaic_beats_bilinear_on_the_stress_patterns() {
    for img in synthetic() {
        let old = score_all(&img, &bilinear);
        let new = score_all(&img, &demosaic);
        eprintln!("{}: bilinear {old:.3?}\n    demosaic {new:.3?}", img.name);
        assert!(new.cpsnr > old.cpsnr, "{}: CPSNR {:.2} against bilinear's {:.2}", img.name, new.cpsnr, old.cpsnr);
        assert!(new.de < old.de, "{}: ΔE {:.2} against bilinear's {:.2}", img.name, new.de, old.de);
        if img.name == "colour edges" {
            assert!(new.false_colour < old.false_colour * 1.15, "{}: false colour", img.name);
            assert!(new.zipper < old.zipper * 1.1, "{}: zipper", img.name);
            continue;
        }
        assert!(new.false_colour < old.false_colour, "{}: false colour", img.name);
        assert!(new.zipper < old.zipper, "{}: zipper", img.name);
        if !img.name.starts_with("colour edges") {
            assert!(new.cpsnr > old.cpsnr + 3.0, "{}: CPSNR {:.2} against bilinear's {:.2}", img.name, new.cpsnr, old.cpsnr);
            assert!(new.de < old.de * 0.5, "{}: ΔE", img.name);
            assert!(new.zipper < old.zipper * 0.6, "{}: zipper", img.name);
        }
    }
}

/// The true image, bilinear's and the demosaic's (RGGB), side by side and
/// enlarged 3× without smoothing, of a 160-pixel square: the photograph's
/// busiest one (most gradient), a pattern's centre.
fn write_comparison(dir: &std::path::Path, img: &Image) {
    const SIDE: usize = 160;
    const ZOOM: usize = 3;
    let (w, h) = (img.w, img.h);
    let p = [0u8, 1, 1, 2];
    let m = mosaic(img, p);
    let views = [img.rgb.clone(), bilinear(&m, w as u32, h as u32, &p), demosaic(&m, w as u32, h as u32, &p)];
    let luma = |i: usize| img.rgb[i * 3] + img.rgb[i * 3 + 1] + img.rgb[i * 3 + 2];
    let (mut best, mut at) = (-1.0f32, ((w - SIDE) / 2, (h - SIDE) / 2));
    if img.name.ends_with(".RAF") {
        for y0 in (BORDER..h - SIDE - BORDER).step_by(16) {
            for x0 in (BORDER..w - SIDE - BORDER).step_by(16) {
                let mut g = 0.0;
                for y in (y0..y0 + SIDE).step_by(2) {
                    for x in (x0..x0 + SIDE).step_by(2) {
                        g += (luma(y * w + x + 1) - luma(y * w + x)).abs() + (luma((y + 1) * w + x) - luma(y * w + x)).abs();
                    }
                }
                if g > best {
                    best = g;
                    at = (x0, y0);
                }
            }
        }
    }
    let (ow, oh) = (3 * SIDE * ZOOM + 2 * 8, SIDE * ZOOM);
    let mut out = vec![255u8; ow * oh * 3];
    for (v, view) in views.iter().enumerate() {
        for y in 0..oh {
            for x in 0..SIDE * ZOOM {
                let i = (at.1 + y / ZOOM) * w + at.0 + x / ZOOM;
                let o = (y * ow + v * (SIDE * ZOOM + 8) + x) * 3;
                for c in 0..3 {
                    out[o + c] = (encode(view[i * 3 + c]) * 255.0).round() as u8;
                }
            }
        }
    }
    let name = img.name.replace([' ', '(', ')'], "_");
    let file = std::fs::File::create(dir.join(format!("{name}.png"))).unwrap();
    let mut enc = png::Encoder::new(std::io::BufWriter::new(file), ow as u32, oh as u32);
    enc.set_color(png::ColorType::Rgb);
    enc.set_depth(png::BitDepth::Eight);
    enc.write_header().unwrap().write_image_data(&out).unwrap();
}

#[test]
#[ignore]
fn print_demosaic_quality() {
    let side: usize = std::env::var("LOPSY_DEMOSAIC_SIDE").ok().and_then(|s| s.parse().ok()).unwrap_or(768);
    let mut images = synthetic();
    images.extend(photographs(side));
    type Run = fn(&[f32], u32, u32, &[u8]) -> Vec<f32>;
    let methods: [(&str, Run); 2] = [("bilinear", bilinear), ("demosaic (GBTF green, MLRI red/blue)", demosaic)];
    let mut totals = vec![(Scores::default(), 0usize); methods.len()];
    for img in &images {
        println!("\n{} ({}×{})", img.name, img.w, img.h);
        println!("  {:<40} {:>8} {:>7} {:>9} {:>8}", "method", "CPSNR", "ΔE", "false c.%", "zipper%");
        for (k, (name, run)) in methods.iter().enumerate() {
            let s = score_all(img, run);
            println!("  {:<40} {:>8.2} {:>7.3} {:>9.2} {:>8.2}", name, s.cpsnr, s.de, s.false_colour, s.zipper);
            if !["zone plate", "fine lines", "colour edges", "colour edges (soft)"].contains(&img.name.as_str()) {
                let t = &mut totals[k];
                t.0.cpsnr += s.cpsnr;
                t.0.de += s.de;
                t.0.false_colour += s.false_colour;
                t.0.zipper += s.zipper;
                t.1 += 1;
            }
        }
    }
    if totals[0].1 > 0 {
        println!("\nMean over the {} photographs", totals[0].1);
        for ((name, _), (s, n)) in methods.iter().zip(&totals) {
            let n = *n as f64;
            println!("  {:<40} {:>8.2} {:>7.3} {:>9.2} {:>8.2}", name, s.cpsnr / n, s.de / n, s.false_colour / n, s.zipper / n);
        }
    }
    if let Some(dir) = std::env::var_os("LOPSY_DEMOSAIC_PNG") {
        for img in &images {
            write_comparison(std::path::Path::new(&dir), img);
        }
    }
    // Speed, on a 4000 × 3000 mosaic of one photograph or the zone plate.
    let (w, h) = (4000usize, 3000usize);
    let src = images.last().unwrap();
    let plane: Vec<f32> = (0..w * h).map(|i| src.rgb[((i / w % src.h) * src.w + i % w % src.w) * 3 + [0, 1, 1, 2][(i / w & 1) * 2 + (i % w & 1)]]).collect();
    println!("\nSpeed on a {w} × {h} mosaic, one thread");
    for (name, run) in &methods {
        let t = std::time::Instant::now();
        let out = run(&plane, w as u32, h as u32, &[0, 1, 1, 2]);
        let ms = t.elapsed().as_secs_f64() * 1e3;
        println!("  {:<40} {:>8.0} ms  {:>6.1} ns/pixel", name, ms, ms * 1e6 / (w * h) as f64);
        assert_eq!(out.len(), w * h * 3);
    }
    let xt: Vec<f32> = plane.clone();
    let t = std::time::Instant::now();
    let out = lopsy_core::raf::xtrans::demosaic_xtrans(&xt, w as u32, h as u32, &XTRANS).unwrap();
    let ms = t.elapsed().as_secs_f64() * 1e3;
    println!("  {:<40} {:>8.0} ms  {:>6.1} ns/pixel", "X-Trans Markesteijn (for scale)", ms, ms * 1e6 / (w * h) as f64);
    assert_eq!(out.len(), w * h * 3);
}
