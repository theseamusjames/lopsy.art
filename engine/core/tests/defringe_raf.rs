//! Defringe (`lopsy_core::defringe`) on real RAFs at full size: how much of
//! the fringe-hued chroma beside strong edges it takes out, that nothing
//! away from strong edges moves, and which hues the chroma beside strong
//! edges has more of than the rest of the photo (what the default hue
//! ranges are tuned to). Reads `LOPSY_RAF_SAMPLES`; run with `--release
//! -- --nocapture` to see the numbers. With `LOPSY_DEFRINGE_DIR`, the three
//! crops of each photo with the most purple fringe are written there,
//! before and after, rendered as Photonamous opens the file
//! (`<stem>-<n>-before.png`, `-after.png`), at 3× so the fringes show.
//!
//! The measure: a pixel's *fringe energy* in a band is its OkLab chroma
//! times its fringe weight in the band (`defringe::band_weight`) times the
//! edge test (`smoothstep(EDGE_LO, EDGE_HI, contrast in stops within the
//! edge reach)`), summed over the photo; after is the same of the
//! corrected pixel, with the edge test of the photo before.

#[path = "support/samples.rs"]
mod samples;

use std::path::{Path, PathBuf};
use std::time::Instant;

use lopsy_core::defringe::{self, DefringeSettings};
use lopsy_core::look::{oklab_matrices, to_oklab};
use lopsy_core::output::{output_reference, OutputSettings, OutputTarget};
use lopsy_core::raf::develop::{develop_defaults, render_linear_band};
use lopsy_core::raw::stage::{scene_reference, tone_settings};
use lopsy_core::raw::settings::RawDevelopSettings;
use lopsy_core::raf::{prepare_raf, RafDecodeOpts};
use lopsy_core::raw::band::Band;
use lopsy_core::working_space::Gamut;

#[path = "support/raw_compare.rs"]
mod raw_compare;
use raw_compare::Picture;

/// The app's default hue ranges: purple's centre and width, green's.
const DEFAULT_HUES: [f32; 4] = [300.0, 60.0, 155.0, 40.0];
const TILE: usize = 512;
const CROP: usize = 96;
const ZOOM: usize = 3;

fn files() -> Vec<PathBuf> {
    let Some(dir) = samples::var_os("LOPSY_RAF_SAMPLES") else { return Vec::new() };
    let mut f: Vec<PathBuf> = std::fs::read_dir(dir).map(|r| r.flatten().map(|e| e.path()).collect()).unwrap_or_default();
    f.retain(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("raf")));
    f.sort();
    f
}

fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// The rectangle `[x0, y0, x1, y1)` of `img` (`w` wide).
fn cut(img: &[f32], w: usize, r: [usize; 4]) -> Vec<f32> {
    (r[1]..r[3]).flat_map(|y| img[(y * w + r[0]) * 4..(y * w + r[2]) * 4].iter().copied()).collect()
}

/// Scene data rendered as Photonamous renders it for an sRGB screen (encoded).
fn render(scene: &[f32], w: usize, h: usize, s: &RawDevelopSettings) -> Vec<f32> {
    let toned = lopsy_core::scene_tone::scene_tone_reference(scene, w, h, &Default::default(), &[], &[]);
    let rendered = lopsy_core::tone::tone_reference(&toned, &tone_settings(s));
    output_reference(&rendered, w as u32, &OutputSettings::sdr(OutputTarget::Srgb, Gamut::Rec2020, false))
}

fn write_zoomed(path: &Path, encoded: &[f32], w: usize, h: usize) {
    let mut big = Vec::with_capacity(w * h * ZOOM * ZOOM * 4);
    for y in 0..h * ZOOM {
        for x in 0..w * ZOOM {
            let i = ((y / ZOOM) * w + x / ZOOM) * 4;
            big.extend_from_slice(&encoded[i..i + 4]);
        }
    }
    Picture::from_rgba_encoded((w * ZOOM) as u32, (h * ZOOM) as u32, &big).write_png(path);
}

struct Totals {
    purple: [f64; 2],
    green: [f64; 2],
    moved_away: usize,
    corrected: usize,
    /// Chroma by 10° of hue: beside strong edges, and away from any.
    edge_hues: [f64; 36],
    flat_hues: [f64; 36],
}

/// The tiles' fringe measures, and the place of the strongest purple fringe in each tile.
impl Default for Totals {
    fn default() -> Self {
        Totals { purple: [0.0; 2], green: [0.0; 2], moved_away: 0, corrected: 0, edge_hues: [0.0; 36], flat_hues: [0.0; 36] }
    }
}

fn measure(scene: &[f32], w: usize, h: usize, s: &DefringeSettings, t: &mut Totals) -> Vec<(f64, usize, usize)> {
    let m = oklab_matrices();
    let a = defringe::reach(s) as usize;
    let mut spots = Vec::new();
    for ty in (0..h).step_by(TILE) {
        for tx in (0..w).step_by(TILE) {
            let keep = [tx, ty, (tx + TILE).min(w), (ty + TILE).min(h)];
            let r = [keep[0].saturating_sub(a), keep[1].saturating_sub(a), (keep[2] + a).min(w), (keep[3] + a).min(h)];
            let (rw, rh) = (r[2] - r[0], r[3] - r[1]);
            let img = cut(scene, w, r);
            let guide = defringe::guide_pass(&img, s);
            let across = defringe::window_pass(&guide, rw, rh, s, true);
            let down = defringe::window_pass(&across, rw, rh, s, false);
            drop(across);
            let out = defringe::apply_pass(&img, &down, rw, rh, s);
            let mut best = (0.0f64, 0usize, 0usize);
            for y in keep[1]..keep[3] {
                for x in keep[0]..keep[2] {
                    let i = ((y - r[1]) * rw + (x - r[0])) * 4;
                    let edge = smoothstep(defringe::EDGE_LO, defringe::EDGE_HI, down[i] - down[i + 1]);
                    let before = to_oklab(&m, [img[i], img[i + 1], img[i + 2]]);
                    let after = to_oklab(&m, [out[i], out[i + 1], out[i + 2]]);
                    let c = |l: &[f32; 3]| (l[1] * l[1] + l[2] * l[2]).sqrt();
                    let moved = out[i..i + 3] != img[i..i + 3];
                    if moved {
                        t.corrected += 1;
                        if edge == 0.0 {
                            t.moved_away += 1;
                        }
                    }
                    let e = f64::from(edge);
                    let pb = f64::from(c(&before) * defringe::band_weight(&s.purple, before)) * e;
                    t.purple[0] += pb;
                    t.purple[1] += f64::from(c(&after) * defringe::band_weight(&s.purple, after)) * e;
                    t.green[0] += f64::from(c(&before) * defringe::band_weight(&s.green, before)) * e;
                    t.green[1] += f64::from(c(&after) * defringe::band_weight(&s.green, after)) * e;
                    if pb > best.0 {
                        best = (pb, x, y);
                    }
                    let cb = c(&before);
                    if cb / before[0].max(defringe::L_FLOOR) > 0.08 {
                        let hue = before[2].atan2(before[1]).to_degrees().rem_euclid(360.0);
                        let bin = ((hue / 10.0) as usize).min(35);
                        if edge > 0.5 {
                            t.edge_hues[bin] += f64::from(cb);
                        } else if edge == 0.0 {
                            t.flat_hues[bin] += f64::from(cb);
                        }
                    }
                }
            }
            if best.0 > 0.0 {
                spots.push(best);
            }
        }
    }
    spots.sort_by(|a, b| b.0.total_cmp(&a.0));
    spots
}

fn crops(dir: &Path, stem: &str, scene: &[f32], w: usize, h: usize, s: &DefringeSettings, develop: &RawDevelopSettings, spots: &[(f64, usize, usize)]) {
    let a = defringe::reach(s) as usize;
    for (n, &(_, cx, cy)) in spots.iter().take(3).enumerate() {
        let keep = [cx.saturating_sub(CROP / 2).min(w - CROP), cy.saturating_sub(CROP / 2).min(h - CROP)];
        let r = [keep[0].saturating_sub(a), keep[1].saturating_sub(a), (keep[0] + CROP + a).min(w), (keep[1] + CROP + a).min(h)];
        let (rw, rh) = (r[2] - r[0], r[3] - r[1]);
        let img = cut(scene, w, r);
        let out = defringe::defringe_reference(&img, rw, rh, s);
        let inner = [keep[0] - r[0], keep[1] - r[1], keep[0] - r[0] + CROP, keep[1] - r[1] + CROP];
        for (tag, pic) in [("before", &img), ("after", &out)] {
            let encoded = render(&cut(pic, rw, inner), CROP, CROP, develop);
            write_zoomed(&dir.join(format!("{stem}-{n}-{tag}.png")), &encoded, CROP, CROP);
        }
        eprintln!("  crop {n}: centred at ({cx}, {cy})");
    }
}

fn hue_report(t: &Totals) {
    let (se, sf): (f64, f64) = (t.edge_hues.iter().sum(), t.flat_hues.iter().sum());
    let row: Vec<String> = (0..36)
        .filter(|&b| t.edge_hues[b] / se.max(1e-9) > 0.01)
        .map(|b| format!("{}°:{:.0}%/{:.0}%", b * 10, 100.0 * t.edge_hues[b] / se.max(1e-9), 100.0 * t.flat_hues[b] / sf.max(1e-9)))
        .collect();
    eprintln!("  chroma by hue, beside strong edges / away from them: {}", row.join(" "));
}

#[test]
fn defringe_on_real_rafs() {
    let list = files();
    if list.is_empty() {
        eprintln!("LOPSY_RAF_SAMPLES is not set: nothing to measure");
        return;
    }
    let amount: f32 = std::env::var("LOPSY_DEFRINGE_AMOUNT").ok().and_then(|v| v.parse().ok()).unwrap_or(100.0);
    // The app's default ranges (photos-core `DEFRINGE_PURPLE_HUE` and the rest), or
    // `LOPSY_DEFRINGE_HUES` as "purple hue,width,green hue,width".
    let hues: Vec<f32> = std::env::var("LOPSY_DEFRINGE_HUES").ok().map(|v| v.split(',').filter_map(|x| x.trim().parse().ok()).collect()).unwrap_or_default();
    let [ph, pw, gh, gw] = <[f32; 4]>::try_from(hues.as_slice()).unwrap_or(DEFAULT_HUES);
    let s = DefringeSettings::from_values(&[amount, ph, pw, amount, gh, gw, 1.0]).unwrap();
    eprintln!("amount {amount}, purple {ph}° ± {}, green {gh}° ± {}", pw / 2.0, gw / 2.0);
    let dir = std::env::var_os("LOPSY_DEFRINGE_DIR").map(PathBuf::from);
    let mut all = Totals::default();
    for path in list {
        let stem = path.file_stem().unwrap().to_string_lossy().to_string();
        let data = std::fs::read(&path).unwrap();
        let start = Instant::now();
        let prep = prepare_raf(&data, RafDecodeOpts::default()).unwrap();
        let ph = prep.params.height;
        let linear = render_linear_band(&prep.mosaic, &prep.params, Band { y0: 0, y1: ph, src_y0: 0, src_y1: ph }).unwrap();
        let (w, h) = (linear.width as usize, linear.height as usize);
        let develop = develop_defaults(&prep.params);
        drop(prep);
        let scene = scene_reference(&linear.pixels, &develop);
        drop(linear);
        let mut t = Totals::default();
        let spots = measure(&scene, w, h, &s, &mut t);
        let pct = |v: [f64; 2]| if v[0] > 0.0 { 100.0 * (1.0 - v[1] / v[0]) } else { 0.0 };
        eprintln!(
            "{stem} ({w}×{h}, {:.1} s): purple fringe energy {:.1} -> {:.1} ({:.0} % out), green {:.1} -> {:.1} ({:.0} % out); {} pixels corrected ({:.3} %), {} moved away from strong edges",
            start.elapsed().as_secs_f32(),
            t.purple[0],
            t.purple[1],
            pct(t.purple),
            t.green[0],
            t.green[1],
            pct(t.green),
            t.corrected,
            100.0 * t.corrected as f64 / (w * h) as f64,
            t.moved_away,
        );
        hue_report(&t);
        assert_eq!(t.moved_away, 0, "{stem}: a pixel away from every strong edge moved");
        if let Some(dir) = &dir {
            std::fs::create_dir_all(dir).unwrap();
            crops(dir, &stem, &scene, w, h, &s, &develop, &spots);
        }
        all.purple[0] += t.purple[0];
        all.purple[1] += t.purple[1];
        all.green[0] += t.green[0];
        all.green[1] += t.green[1];
        for b in 0..36 {
            all.edge_hues[b] += t.edge_hues[b];
            all.flat_hues[b] += t.flat_hues[b];
        }
    }
    eprintln!(
        "all: purple fringe energy {:.1} -> {:.1}, green {:.1} -> {:.1}",
        all.purple[0], all.purple[1], all.green[0], all.green[1]
    );
    hue_report(&all);
}
