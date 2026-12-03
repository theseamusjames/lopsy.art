//! Lens corrections from a real camera DNG's opcode lists
//! (`lopsy_core::lens`, `dng::opcodes`): the description a file with
//! `OpcodeList3` gives, and a geometric check of the sign, centre, radius
//! and orientation conventions against the camera's own rendering.
//!
//! For every DNG in `LOPSY_DNG_CAMERA_SAMPLES` whose description carries a
//! warp: the warp has three planes, `notApplied` lists nothing of
//! `OpcodeList3`, and, when the file embeds a full-size JPEG preview (the
//! camera's own rendering, with its lens corrected), the frame rendered at
//! a reduced size (`render_binned_linear`) and corrected by
//! `lens::lens_reference` with the file's warp lines up with the preview
//! far better than the uncorrected render does. The offsets are measured
//! by block matching (normalized cross-correlation of luminance) at a grid
//! of points away from the centre. The files are not in this repository;
//! without the variable the test notes that and passes. Full-size files:
//! `--release`.
//!
//! Lens shading (DNG `GainMap`) is checked on the files in
//! `LOPSY_DNG_LENS_SAMPLES`, recognised by their camera model: a phone's
//! (four Bayer-phase maps in `OpcodeList2` and an off-centre warp), a
//! drone's (a vignette, a warp and a three-plane map after it in
//! `OpcodeList3`) and a cinema camera's (an identity warp and a map of
//! ones: nothing to correct). For the phone and the drone the frame is
//! rendered reduced and corrected with the file's whole model, and its
//! shading measured against the camera's embedded preview.

#[path = "support/samples.rs"]
mod samples;

use std::path::PathBuf;

use lopsy_core::container::tiff::TiffReader;
use lopsy_core::lens::{self, LensDescription, LensSettings};
use lopsy_core::raw;

fn files(var: &str, ext: &str) -> Vec<PathBuf> {
    let Some(dir) = samples::var_os(var) else {
        println!("{var} is not set: skipped");
        return Vec::new();
    };
    let mut v: Vec<PathBuf> = std::fs::read_dir(dir).map(|r| r.flatten().map(|e| e.path()).collect()).unwrap_or_default();
    v.retain(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case(ext)));
    v.sort();
    v
}

/// The largest JPEG preview in IFD0's SubIFDs whose size is `w × h`,
/// decoded to RGB bytes.
fn full_size_preview(data: &[u8], w: u32, h: u32) -> Option<Vec<u8>> {
    let reader = TiffReader::new(data).ok()?;
    let ifd0 = reader.read_ifd(0).ok()?;
    let subs = ifd0.iter().find(|e| e.tag == 0x14A).and_then(|e| e.as_u32_vec())?;
    for o in subs {
        let Ok(ifd) = reader.read_ifd_at(o) else { continue };
        let get = |t: u16| ifd.iter().find(|e| e.tag == t).and_then(|e| e.as_u32());
        if get(0xFE) != Some(1) || get(259) != Some(7) || get(256) != Some(w) || get(257) != Some(h) {
            continue;
        }
        let (Some(at), Some(n)) = (get(273), get(279)) else { continue };
        let bytes = data.get(at as usize..at as usize + n as usize)?;
        let mut dec = jpeg_decoder::Decoder::new(bytes);
        let px = dec.decode().ok()?;
        let info = dec.info()?;
        if info.pixel_format == jpeg_decoder::PixelFormat::RGB24 && u32::from(info.width) == w && u32::from(info.height) == h {
            return Some(px);
        }
    }
    None
}

fn srgb_to_linear(v: u8) -> f32 {
    let e = f32::from(v) / 255.0;
    if e <= 0.04045 {
        e / 12.92
    } else {
        ((e + 0.055) / 1.055).powf(2.4)
    }
}

/// Luminance of linear RGB (any white), for matching only.
fn luma(r: f32, g: f32, b: f32) -> f32 {
    0.25 * r + 0.5 * g + 0.25 * b
}

/// The preview's linear luminance in `f × f` blocks: block `i`'s centre is
/// at `(i + 0.5)·f`, where a binned render's pixel `i` is.
fn preview_luma(rgb: &[u8], w: u32, h: u32, f: u32) -> Vec<f32> {
    let (bw, bh) = (w / f, h / f);
    let mut out = vec![0.0f32; (bw * bh) as usize];
    for by in 0..bh {
        for bx in 0..bw {
            let mut s = 0.0;
            for y in by * f..(by + 1) * f {
                for x in bx * f..(bx + 1) * f {
                    let i = ((y * w + x) * 3) as usize;
                    s += luma(srgb_to_linear(rgb[i]), srgb_to_linear(rgb[i + 1]), srgb_to_linear(rgb[i + 2]));
                }
            }
            out[(by * bw + bx) as usize] = s / (f * f) as f32;
        }
    }
    out
}

/// One channel (`Some(c)`) or the luminance (`None`) of an RGBA image,
/// encoded with a 1/2.2 power so the match weighs shadows and lights alike.
fn plane(rgba: &[f32], channel: Option<usize>) -> Vec<f32> {
    rgba.chunks_exact(4).map(|p| channel.map_or(luma(p[0], p[1], p[2]), |c| p[c]).max(0.0).powf(1.0 / 2.2)).collect()
}

/// Where the block of `a` (side `2·half + 1`) centred on pixel `at` is in
/// `b`, searched within `search` pixels, to a fraction of a pixel (a
/// parabola through the peak each way): the offset and its correlation, or
/// `None` for a block with no texture.
fn find(a: &[f32], b: &[f32], w: i32, h: i32, at: [i32; 2], half: i32, search: i32) -> Option<([f64; 2], f64)> {
    let n = ((2 * half + 1) * (2 * half + 1)) as f64;
    let block: Vec<f64> = (-half..=half).flat_map(|dy| (-half..=half).map(move |dx| (dx, dy))).map(|(dx, dy)| f64::from(a[((at[1] + dy) * w + at[0] + dx) as usize])).collect();
    let mean = block.iter().sum::<f64>() / n;
    let var = block.iter().map(|v| (v - mean) * (v - mean)).sum::<f64>();
    if var / n < 1e-4 {
        return None;
    }
    let side = 2 * search + 1;
    let mut score = vec![f64::NEG_INFINITY; (side * side) as usize];
    for oy in -search..=search {
        for ox in -search..=search {
            let (cx, cy) = (at[0] + ox, at[1] + oy);
            if cx - half < 0 || cy - half < 0 || cx + half >= w || cy + half >= h {
                continue;
            }
            let (mut sb, mut sbb, mut sab) = (0.0, 0.0, 0.0);
            let mut k = 0;
            for dy in -half..=half {
                let row = ((cy + dy) * w + cx - half) as usize;
                for v in &b[row..row + (2 * half + 1) as usize] {
                    let v = f64::from(*v);
                    sb += v;
                    sbb += v * v;
                    sab += (block[k] - mean) * v;
                    k += 1;
                }
            }
            let vb = sbb - sb * sb / n;
            if vb > 0.0 {
                score[((oy + search) * side + ox + search) as usize] = sab / (var * vb).sqrt();
            }
        }
    }
    let best = (0..score.len()).max_by(|&i, &j| score[i].total_cmp(&score[j]))?;
    let (bx, by) = ((best as i32 % side), (best as i32 / side));
    let s = |x: i32, y: i32| if x < 0 || y < 0 || x >= side || y >= side { f64::NAN } else { score[(y * side + x) as usize] };
    let peak = |m: f64, c: f64, p: f64| {
        let d = m - 2.0 * c + p;
        if d.is_finite() && d < 0.0 {
            (0.5 * (m - p) / d).clamp(-0.5, 0.5)
        } else {
            0.0
        }
    };
    let fx = peak(s(bx - 1, by), s(bx, by), s(bx + 1, by));
    let fy = peak(s(bx, by - 1), s(bx, by), s(bx, by + 1));
    Some(([f64::from(bx - search) + fx, f64::from(by - search) + fy], score[best]))
}

/// The lens frame of a description for a render reduced by `f`: a reduced
/// pixel `p` is full-size pixel `p·f`.
fn settings_at(lens: &LensDescription, w: u32, h: u32, f: f64) -> LensSettings {
    let (a, c, r) = (lens.axes, lens.centre, lens.radius);
    LensSettings {
        to_source: [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0],
        to_lens: [a[0] * f / r, a[1] * f / r, -(a[0] * c[0] + a[1] * c[1]) / r, a[2] * f / r, a[3] * f / r, -(a[2] * c[0] + a[3] * c[1]) / r],
        from_lens: [r * a[0] / f, r * a[2] / f, c[0] / f, r * a[1] / f, r * a[3] / f, c[1] / f],
        source_size: [f64::from(w), f64::from(h)],
        warp: lens.warp,
        falloff: None,
        gain_map: None,
        curves: None,
        distortion: 0.0,
        vignetting: 0.0,
        fringes: 0.0,
        encoded: false,
    }
}

/// Mean and largest length of offsets.
fn stats(v: &[[f64; 2]]) -> (f64, f64) {
    let len: Vec<f64> = v.iter().map(|d| d[0].hypot(d[1])).collect();
    (len.iter().sum::<f64>() / len.len().max(1) as f64, len.iter().copied().fold(0.0, f64::max))
}

#[test]
fn a_camera_dngs_warp_lines_up_with_its_own_preview() {
    for path in files("LOPSY_DNG_CAMERA_SAMPLES", "dng") {
        let name = path.file_name().unwrap().to_string_lossy().to_string();
        let data = std::fs::read(&path).unwrap();
        let prep = raw::prepare(&data).unwrap_or_else(|e| panic!("{name}: {e}"));
        let d = &prep.description;
        let Some(lens) = d.lens.clone() else {
            println!("{name}: no lens data; not applied {:?}", d.not_applied);
            continue;
        };
        let Some(warp) = lens.warp else {
            println!("{name}: lens data without a warp: {lens:?}");
            continue;
        };
        assert!(!d.not_applied.iter().any(|u| u.starts_with("OpcodeList3")), "{name}: {:?}", d.not_applied);
        assert!(warp[0] != warp[1] && warp[2] != warp[1], "{name}: the warp's planes are one: {warp:?}");
        assert!(lens.corrects.distortion && lens.corrects.fringes, "{name}: {:?}", lens.corrects);
        // A camera's lens centre is at (the Q2: exactly) or near the frame's.
        let (cx, cy) = (f64::from(d.width) / 2.0, f64::from(d.height) / 2.0);
        assert!((lens.centre[0] - cx).abs() < 0.02 * cx && (lens.centre[1] - cy).abs() < 0.02 * cy, "{name}: centre {:?} in a {} × {} frame", lens.centre, d.width, d.height);
        assert!(lens.radius > cx.hypot(cy) * 0.98 && lens.radius < cx.hypot(cy) * 1.1, "{name}: radius {}", lens.radius);
        let json = serde_json::to_string(&lens).unwrap();
        println!("{name}: {} × {}, lens {json}", d.width, d.height);
        println!("{name}: not applied {:?}", d.not_applied);

        let Some(preview) = full_size_preview(&data, d.width, d.height) else {
            println!("{name}: no full-size preview; the geometric check is skipped");
            continue;
        };
        // The frame reduced by 8 (a block of a Bayer plane's samples a
        // pixel, centred at (i + 0.5)·8).
        let (bw, bh, binned) = raw::render_binned_linear(prep.format, prep.plane(), &prep.params_json, 1000).unwrap();
        let f = d.width / bw;
        assert_eq!(d.height / bh, f, "{name}");
        let reference = preview_luma(&preview, d.width, d.height, f);
        assert_eq!(reference.len(), (bw * bh) as usize);
        let settings = settings_at(&lens, bw, bh, f64::from(f));
        let pass = lens::resolve(&settings).unwrap();
        let corrected = lens::lens_reference(&binned, bw, bh, [0, 0], &pass, &[], [0, 0, bw as i32, bh as i32]);
        // How far the warp itself moves content at the frame's corner, for scale.
        let corner = lens::sample_positions(&pass, [0.5, 0.5]).unwrap().q[1];
        println!("{name}: reduced by {f} to {bw} × {bh}; the warp moves the corner pixel's content from {corner:?}");

        let reference = reference.iter().map(|v| v.max(0.0).powf(1.0 / 2.2)).collect::<Vec<f32>>();
        let (lum_corrected, lum_raw) = (plane(&corrected, None), plane(&binned, None));
        let (w, h) = (bw as i32, bh as i32);
        let half_diagonal = f64::from(w).hypot(f64::from(h)) / 2.0;
        let (half, search) = (12, 64);
        let (mut on, mut off) = (Vec::new(), Vec::new());
        for j in 1..12 {
            for i in 1..16 {
                let at = [w * i / 16, h * j / 12];
                let r = (f64::from(at[0]) - f64::from(w) / 2.0).hypot(f64::from(at[1]) - f64::from(h) / 2.0) / half_diagonal;
                if r < 0.4 {
                    continue;
                }
                let (Some((a, sa)), Some((b, sb))) = (find(&lum_corrected, &reference, w, h, at, half, search), find(&lum_raw, &reference, w, h, at, half, search)) else { continue };
                if sa < 0.8 || sb < 0.8 {
                    continue;
                }
                on.push(a);
                off.push(b);
            }
        }
        let ((on_mean, on_max), (off_mean, off_max)) = (stats(&on), stats(&off));
        println!(
            "{name}: against the camera's preview at {} points, in pixels at 1/{f}: corrected mean {on_mean:.3}, max {on_max:.3}; uncorrected mean {off_mean:.3}, max {off_max:.3}",
            on.len()
        );
        // Measured on the Q2: 0.45 px mean, 0.85 px largest at 1/8, against
        // 9.2 px and 21.6 px uncorrected. What is left is not the radius (a
        // radius 1 % smaller or larger moves it little and unevenly) but a
        // difference in the camera's own rendering of its preview.
        assert!(on.len() >= 10, "{name}: only {} points matched", on.len());
        assert!(on_mean < 0.75 && on_max < 1.5, "{name}: the corrected render is {on_mean:.3} px (max {on_max:.3}) from the preview");
        assert!(off_mean > 8.0 * on_mean, "{name}: correcting does not bring the render to the preview ({off_mean:.3} uncorrected, {on_mean:.3} corrected)");

        // Colour fringes: where the red plane is against the blue, radially,
        // at 1/2 near the frame's edge, before and after. A binned plane's red
        // and blue are a sample apart in its 2 × 2 (half a pixel at 1/2), the
        // same everywhere, which the radial mean over the frame cancels.
        let (fw, fh, fine) = raw::render_binned_linear(prep.format, prep.plane(), &prep.params_json, d.width.max(d.height) / 2).unwrap();
        let f2 = d.width / fw;
        let pass2 = lens::resolve(&settings_at(&lens, fw, fh, f64::from(f2))).unwrap();
        let (w2, h2) = (fw as i32, fh as i32);
        let half_diagonal2 = f64::from(w2).hypot(f64::from(h2)) / 2.0;
        let (mut before, mut after, mut predicted) = (Vec::new(), Vec::new(), Vec::new());
        let crop = 48;
        for j in 1..12 {
            for i in 1..16 {
                let at = [w2 * i / 16, h2 * j / 12];
                let (dx, dy) = (f64::from(at[0]) - f64::from(w2) / 2.0, f64::from(at[1]) - f64::from(h2) / 2.0);
                let r = dx.hypot(dy) / half_diagonal2;
                if r < 0.5 {
                    continue;
                }
                let (ux, uy) = (dx / dx.hypot(dy), dy / dx.hypot(dy));
                let rect = [at[0] - crop, at[1] - crop, 2 * crop + 1, 2 * crop + 1];
                let window = lens::lens_reference(&fine, fw, fh, [0, 0], &pass2, &[], rect);
                let cut: Vec<f32> = (rect[1]..rect[1] + rect[3]).flat_map(|y| fine[((y * w2 + rect[0]) * 4) as usize..((y * w2 + rect[0] + rect[2]) * 4) as usize].to_vec()).collect();
                let side = 2 * crop + 1;
                let centre = [crop, crop];
                let red_blue = |img: &[f32]| find(&plane(img, Some(0)), &plane(img, Some(2)), side, side, centre, 24, 4);
                let (Some((b, sb)), Some((a, sa))) = (red_blue(&cut), red_blue(&window)) else { continue };
                if sa < 0.8 || sb < 0.8 {
                    continue;
                }
                before.push(b[0] * ux + b[1] * uy);
                after.push(a[0] * ux + a[1] * uy);
                // Where the warp puts blue against red there, radially.
                let p = lens::sample_positions(&pass2, [at[0] as f32 + 0.5, at[1] as f32 + 0.5]).unwrap();
                predicted.push(f64::from(p.q[2][0] - p.q[0][0]) * ux + f64::from(p.q[2][1] - p.q[0][1]) * uy);
            }
        }
        let mean = |v: &[f64]| v.iter().sum::<f64>() / v.len().max(1) as f64;
        // Printed, not asserted: the planes differ by a pixel or so at full
        // size, near what this measure can resolve.
        println!(
            "{name}: red against blue, radially, at {} points near the edge, in pixels at 1/{f2}: before {:+.3}, after {:+.3}; the warp's planes differ there by {:+.3}",
            before.len(),
            mean(&before),
            mean(&after),
            mean(&predicted)
        );
    }
}

/// The largest JPEG preview (`NewSubFileType` 1) in IFD0 or its SubIFDs,
/// decoded to RGB bytes: `(width, height, pixels)`.
fn largest_preview(data: &[u8]) -> Option<(u32, u32, Vec<u8>)> {
    let reader = TiffReader::new(data).ok()?;
    let ifd0 = reader.read_ifd(0).ok()?;
    let mut ifds = vec![ifd0.clone()];
    if let Some(subs) = ifd0.iter().find(|e| e.tag == 0x14A).and_then(|e| e.as_u32_vec()) {
        ifds.extend(subs.into_iter().filter_map(|o| reader.read_ifd_at(o).ok()));
    }
    let mut best: Option<(u32, u32, Vec<u8>)> = None;
    for ifd in ifds {
        let get = |t: u16| ifd.iter().find(|e| e.tag == t).and_then(|e| e.as_u32());
        if get(0xFE) != Some(1) || !matches!(get(259), Some(6 | 7)) {
            continue;
        }
        let (Some(at), Some(n)) = (get(273).or(get(0x201)), get(279).or(get(0x202))) else { continue };
        let Some(bytes) = data.get(at as usize..at as usize + n as usize) else { continue };
        let mut dec = jpeg_decoder::Decoder::new(bytes);
        let Ok(px) = dec.decode() else { continue };
        let Some(info) = dec.info() else { continue };
        if info.pixel_format != jpeg_decoder::PixelFormat::RGB24 {
            continue;
        }
        let (w, h) = (u32::from(info.width), u32::from(info.height));
        if best.as_ref().is_none_or(|b| w * h > b.0 * b.1) {
            best = Some((w, h, px));
        }
    }
    best
}

/// The lens settings of `lens` for a render of the frame reduced by `f`
/// (`bw × bh`), seen on a destination grid `dw × dh` over the same frame
/// (the preview's): `toSource` scales a destination pixel onto the reduced
/// render, and the warp, fall-off and gain map are the file's as chosen.
fn settings_on(lens: &LensDescription, (bw, bh): (u32, u32), f: f64, (dw, dh): (u32, u32), warp: bool, shading: bool) -> LensSettings {
    let (sx, sy) = (f64::from(bw) / f64::from(dw), f64::from(bh) / f64::from(dh));
    let mut s = settings_at(lens, bw, bh, f);
    s.to_source = [sx, 0.0, 0.0, 0.0, sy, 0.0, 0.0, 0.0, 1.0];
    s.warp = lens.warp.filter(|_| warp);
    s.falloff = lens.falloff.filter(|_| shading);
    s.gain_map = lens.gain_map.as_ref().filter(|_| shading).map(|m| lens::GainMapSettings { to_grid: m.to_grid(&[f, 0.0, 0.0, 0.0, f, 0.0]), size: [m.cols, m.rows], after_warp: m.after_warp });
    s
}

/// Block means of `w × h` RGB (linear) in `b × b` blocks: `(cols, rows,
/// [R, G, B] a block)`.
fn blocks(rgb: &[[f32; 3]], w: u32, h: u32, b: u32) -> (u32, u32, Vec<[f64; 3]>) {
    let (bw, bh) = (w / b, h / b);
    let mut out = vec![[0.0f64; 3]; (bw * bh) as usize];
    for by in 0..bh {
        for bx in 0..bw {
            let mut acc = [0.0f64; 3];
            for y in by * b..(by + 1) * b {
                for x in bx * b..(bx + 1) * b {
                    let p = rgb[(y * w + x) as usize];
                    for c in 0..3 {
                        acc[c] += f64::from(p[c]);
                    }
                }
            }
            out[(by * bw + bx) as usize] = acc.map(|a| a / f64::from(b * b));
        }
    }
    (bw, bh, out)
}

/// What a render's shading is against the preview's, block by block: in
/// stops, the corner blocks' mean less the centre blocks' of
/// `(preview − render)` for luminance through the preview's tone (a line
/// in log-log fitted on the centre), and of the log ratios R/G and B/G
/// (preview − render) as they are. Positive luminance means the render's
/// corners are darker than the camera's; 0 is the camera's own shading.
struct Shading {
    luma: f64,
    red: f64,
    blue: f64,
}

fn log_luma(p: [f64; 3]) -> f64 {
    (0.25 * p[0] + 0.5 * p[1] + 0.25 * p[2]).max(1e-6).log2()
}

/// The corner and centre blocks, the radius of each block's centre over
/// the half-diagonal, and whether a block is usable (no clipped or black
/// channel in either picture).
fn shading_against(render: &[[f64; 3]], preview: &[[f64; 3]], cols: u32, rows: u32, slope_and_offset: (f64, f64)) -> Shading {
    let radius = |i: u32| {
        let (x, y) = (f64::from(i % cols) + 0.5 - f64::from(cols) / 2.0, f64::from(i / cols) + 0.5 - f64::from(rows) / 2.0);
        x.hypot(y) / (f64::from(cols) / 2.0).hypot(f64::from(rows) / 2.0)
    };
    let usable = |i: usize| preview[i].iter().all(|&v| v > 0.004 && v < 0.85) && render[i].iter().all(|&v| v > 1e-4);
    let (s, a) = slope_and_offset;
    let diff = |i: usize| -> [f64; 3] {
        let (p, r) = (preview[i], render[i]);
        [(log_luma(p) - a) / s - log_luma(r), (p[0] / p[1]).log2() - (r[0] / r[1]).log2(), (p[2] / p[1]).log2() - (r[2] / r[1]).log2()]
    };
    let mean = |pick: &dyn Fn(f64) -> bool| -> [f64; 3] {
        let picked: Vec<[f64; 3]> = (0..render.len()).filter(|&i| pick(radius(i as u32)) && usable(i)).map(diff).collect();
        let n = picked.len().max(1) as f64;
        [0, 1, 2].map(|c| picked.iter().map(|d| d[c]).sum::<f64>() / n)
    };
    let (corner, centre) = (mean(&|r| r >= 0.8), mean(&|r| r <= 0.3));
    Shading { luma: corner[0] - centre[0], red: corner[1] - centre[1], blue: corner[2] - centre[2] }
}

/// The preview's tone near the centre: `log2(preview) = a + s·log2(render)`
/// fitted on the central blocks, by least squares. A slope outside
/// 0.3..1.5 (a centre with too little range) is taken as 1.
fn tone_fit(render: &[[f64; 3]], preview: &[[f64; 3]], cols: u32, rows: u32) -> (f64, f64) {
    let mut pts = Vec::new();
    for i in 0..render.len() {
        let (x, y) = (f64::from(i as u32 % cols) + 0.5 - f64::from(cols) / 2.0, f64::from(i as u32 / cols) + 0.5 - f64::from(rows) / 2.0);
        if x.hypot(y) / (f64::from(cols) / 2.0).hypot(f64::from(rows) / 2.0) > 0.5 {
            continue;
        }
        if preview[i].iter().all(|&v| v > 0.004 && v < 0.85) && render[i].iter().all(|&v| v > 1e-4) {
            pts.push((log_luma(render[i]), log_luma(preview[i])));
        }
    }
    let n = pts.len() as f64;
    let (mx, my) = (pts.iter().map(|p| p.0).sum::<f64>() / n, pts.iter().map(|p| p.1).sum::<f64>() / n);
    let sxx = pts.iter().map(|p| (p.0 - mx) * (p.0 - mx)).sum::<f64>();
    let sxy = pts.iter().map(|p| (p.0 - mx) * (p.1 - my)).sum::<f64>();
    let s = if sxx > 0.0 { sxy / sxx } else { 1.0 };
    let s = if (0.3..=1.5).contains(&s) { s } else { 1.0 };
    (s, my - s * mx)
}

/// The gain map's range and its colour shading: the largest gain, and the
/// corner points' R/G and B/G over the centre point's, in stops.
fn map_summary(m: &lens::LensGainMap) -> String {
    let at = |i: u32, j: u32| {
        let k = ((j * m.cols + i) * 3) as usize;
        [m.gains[k], m.gains[k + 1], m.gains[k + 2]]
    };
    let (lo, hi) = m.gains.iter().fold((f32::INFINITY, f32::NEG_INFINITY), |(a, b), &g| (a.min(g), b.max(g)));
    let c = at(m.cols / 2, m.rows / 2);
    let corner = at(0, 0);
    format!(
        "{} × {} points, gains {lo:.3}..{hi:.3}; centre {c:?}, corner {corner:?}: corner over centre R/G {:+.3} EV, B/G {:+.3} EV",
        m.cols,
        m.rows,
        ((corner[0] / corner[1]) / (c[0] / c[1])).log2(),
        ((corner[2] / corner[1]) / (c[2] / c[1])).log2()
    )
}

#[test]
fn lens_shading_from_a_phone_a_drone_and_a_cinema_dng() {
    let mut seen = Vec::new();
    for path in files("LOPSY_DNG_LENS_SAMPLES", "dng") {
        let data = std::fs::read(&path).unwrap();
        let prep = match raw::prepare(&data) {
            Ok(p) => p,
            Err(e) => {
                println!("a file does not open in this decoder: {e}");
                continue;
            }
        };
        let d = &prep.description;
        let model = d.camera_model.clone();
        let kind = if model.starts_with("Google Pixel") {
            "phone"
        } else if model.starts_with("FC") {
            "drone"
        } else if model.starts_with("SIGMA") {
            "cinema"
        } else {
            println!("{model}: not one of the lens-shading samples");
            continue;
        };
        seen.push(kind);
        println!("{model} ({kind}): {} × {}, not applied {:?}", d.width, d.height, d.not_applied);
        assert!(!d.not_applied.iter().any(|u| u.starts_with("OpcodeList2") || u.starts_with("OpcodeList3")), "{model}: {:?}", d.not_applied);
        let Some(lens) = d.lens.clone() else {
            assert_eq!(kind, "cinema", "{model}: no lens");
            println!("{model}: no lens (nothing to correct)");
            continue;
        };
        println!(
            "{model}: centre {:?}, radius {:.1}, warp {:?}, fall-off {:?}, corrects {:?}",
            lens.centre,
            lens.radius,
            lens.warp.map(|w| w.map(|p| p.radial)),
            lens.falloff,
            lens.corrects
        );
        if let Some(m) = &lens.gain_map {
            println!("{model}: gain map {}, origin {:?}, spacing {:?}, after the warp {}", map_summary(m), m.origin, m.spacing, m.after_warp);
        }
        match kind {
            "cinema" => {
                assert_eq!(lens.corrects, lens::LensCorrects::default(), "{model}: {lens:?}");
                assert!(lens.gain_map.is_none() && lens.falloff.is_none());
                continue;
            }
            "drone" => {
                let warp = lens.warp.expect("the drone's warp");
                assert!(warp[0] == warp[1] && warp[2] == warp[1] && !lens.corrects.fringes && lens.corrects.distortion);
                // Its list is the vignette, the warp, then the map.
                assert!(lens.falloff.is_some_and(|f| !f.after_warp), "the drone's vignette precedes its warp: {:?}", lens.falloff);
                let m = lens.gain_map.as_ref().expect("the drone's gain map");
                assert_eq!((m.cols, m.rows, m.after_warp), (65, 49, true));
                assert!(m.gains.iter().all(|&g| (0.97..=1.162).contains(&g)), "{}", map_summary(m));
            }
            _ => {
                let m = lens.gain_map.as_ref().expect("the phone's gain map");
                assert_eq!((m.cols, m.rows, m.after_warp), (40, 29, false));
                assert!(m.gains.iter().all(|&g| (1.0..=1.92).contains(&g)), "{}", map_summary(m));
                let warp = lens.warp.expect("the phone's warp");
                assert!(warp[0] == warp[1] && warp[2] == warp[1]);
                // Off-centre: (0.4657, 0.5026) of the active area.
                let want = [0.5 + 0.4657 * 3699.0 - 8.0, 0.5 + 0.5026 * 2773.0 - 8.0];
                assert!((lens.centre[0] - want[0]).abs() < 1.0 && (lens.centre[1] - want[1]).abs() < 1.0, "centre {:?} against {want:?}", lens.centre);
            }
        }
        assert!(lens.corrects.falloff);

        // The frame reduced, corrected with the file's whole model, the
        // warp alone and nothing, each on the preview's grid.
        let Some((pw, ph, preview)) = largest_preview(&data) else {
            println!("{model}: no preview; the shading is not measured");
            continue;
        };
        let (bw, bh, binned) = raw::render_binned_linear(prep.format, prep.plane(), &prep.params_json, pw.max(ph) * 3 / 2).unwrap();
        let f = f64::from(d.width) / f64::from(bw);
        assert_eq!(d.width / bw, d.height / bh, "{model}");
        // Each render then goes to linear sRGB through the file's own
        // camera matrix, so its colour compares with the preview's.
        let (wb, m) = (d.develop_defaults.wb_ratio, d.develop_defaults.cam_to_rgb);
        let to_srgb = |p: &[f32]| {
            let c = [p[0] * wb[0], p[1] * wb[1], p[2] * wb[2]];
            [0, 1, 2].map(|r| m[3 * r] * c[0] + m[3 * r + 1] * c[1] + m[3 * r + 2] * c[2])
        };
        let render = |warp: bool, shading: bool| -> Vec<[f32; 3]> {
            let s = settings_on(&lens, (bw, bh), f, (pw, ph), warp, shading);
            let pass = lens::resolve(&s).unwrap();
            let gains = if shading { lens.gain_map.as_ref().map_or(Vec::new(), |m| m.gains.clone()) } else { Vec::new() };
            lens::lens_reference(&binned, bw, bh, [0, 0], &pass, &gains, [0, 0, pw as i32, ph as i32]).chunks_exact(4).map(to_srgb).collect()
        };
        let (none, warped, whole) = (render(false, false), render(true, false), render(true, true));
        let preview_lin: Vec<[f32; 3]> = preview.chunks_exact(3).map(|p| [srgb_to_linear(p[0]), srgb_to_linear(p[1]), srgb_to_linear(p[2])]).collect();
        let b = (pw.max(ph) / 48).max(4);
        let (cols, rows, pre) = blocks(&preview_lin, pw, ph, b);
        let (_, _, r_none) = blocks(&none, pw, ph, b);
        let (_, _, r_warp) = blocks(&warped, pw, ph, b);
        let (_, _, r_whole) = blocks(&whole, pw, ph, b);
        let tone = tone_fit(&r_whole, &pre, cols, rows);
        let (sh_none, sh_warp, sh_whole) = (shading_against(&r_none, &pre, cols, rows, tone), shading_against(&r_warp, &pre, cols, rows, tone), shading_against(&r_whole, &pre, cols, rows, tone));
        println!("{model}: preview {pw} × {ph}, render reduced by {f:.0} to {bw} × {bh}, {cols} × {rows} blocks; preview tone slope {:.3}", tone.0);
        for (what, sh) in [("nothing", &sh_none), ("the warp alone", &sh_warp), ("the whole model", &sh_whole)] {
            println!(
                "{model}: corrected with {what}: corners against the centre, the camera's less ours: luminance {:+.3} EV, R/G {:+.3} EV, B/G {:+.3} EV",
                sh.luma, sh.red, sh.blue
            );
        }
        // Our own corner-to-centre ratios, before and after the shading.
        let ratio = |r: &[[f64; 3]], c: usize| {
            let rad = |i: usize| {
                let (x, y) = (f64::from(i as u32 % cols) + 0.5 - f64::from(cols) / 2.0, f64::from(i as u32 / cols) + 0.5 - f64::from(rows) / 2.0);
                x.hypot(y) / (f64::from(cols) / 2.0).hypot(f64::from(rows) / 2.0)
            };
            let m = |pick: &dyn Fn(f64) -> bool| {
                let v: Vec<f64> = (0..r.len()).filter(|&i| pick(rad(i))).map(|i| if c == 3 { 0.25 * r[i][0] + 0.5 * r[i][1] + 0.25 * r[i][2] } else { r[i][c] }).collect();
                v.iter().sum::<f64>() / v.len().max(1) as f64
            };
            m(&|x| x >= 0.8) / m(&|x| x <= 0.3)
        };
        println!(
            "{model}: corner over centre luminance: warp alone {:.3}, whole model {:.3}, preview (linear sRGB) {:.3}",
            ratio(&r_warp, 3),
            ratio(&r_whole, 3),
            ratio(&pre, 3)
        );
        // Measured on the phone: the camera's corners against the centre are
        // 0.66 EV brighter than ours with the warp alone and 0.12 EV with
        // the whole model. On the drone the map is mostly colour (its
        // fall-off is the vignette's, which corrects more than the preview
        // shows: −0.41 EV past the camera's, against +0.40 EV short of it),
        // and its R/G at the corners comes from 0.41 EV off the camera's to
        // 0.16. The colour measure compares through two different colour
        // renderings, so only the closing of the gap is asserted.
        assert!(sh_whole.luma.abs() < 0.5 * sh_warp.luma.abs() || kind == "drone", "{model}: luminance shading {:+.3} EV with the map, {:+.3} without", sh_whole.luma, sh_warp.luma);
        if kind == "drone" {
            assert!(sh_whole.red.abs() < 0.6 * sh_warp.red.abs(), "{model}: R/G shading {:+.3} EV with the map, {:+.3} without", sh_whole.red, sh_warp.red);
        }

        // Geometry: block matching against the preview, as for the Leica.
        let luma_of = |v: &[[f32; 3]]| v.iter().map(|p| luma(p[0], p[1], p[2]).max(0.0).powf(1.0 / 2.2)).collect::<Vec<f32>>();
        let (lp, ln, lw) = (luma_of(&preview_lin), luma_of(&none), luma_of(&whole));
        let (w, h) = (pw as i32, ph as i32);
        let half_diagonal = f64::from(w).hypot(f64::from(h)) / 2.0;
        let (half, search) = ((w / 40).max(6), (w / 16).max(8));
        let (mut on, mut off, mut places) = (Vec::new(), Vec::new(), Vec::new());
        for j in 1..12 {
            for i in 1..16 {
                let at = [w * i / 16, h * j / 12];
                let r = (f64::from(at[0]) - f64::from(w) / 2.0).hypot(f64::from(at[1]) - f64::from(h) / 2.0) / half_diagonal;
                if r < 0.4 || at[0] - half - search < 0 || at[1] - half - search < 0 || at[0] + half + search >= w || at[1] + half + search >= h {
                    continue;
                }
                let (Some((a, sa)), Some((b, sb))) = (find(&lw, &lp, w, h, at, half, search), find(&ln, &lp, w, h, at, half, search)) else { continue };
                if sa < 0.8 || sb < 0.8 {
                    continue;
                }
                on.push(a);
                off.push(b);
                places.push(at);
            }
        }
        let ((on_mean, on_max), (off_mean, off_max)) = (stats(&on), stats(&off));
        // The offsets' mean component away from the centre: what a warp
        // that the preview has and the render has not (or the other way)
        // leaves.
        let radial = |v: &[[f64; 2]], at: &[[i32; 2]]| {
            let r: Vec<f64> = v.iter().zip(at).map(|(d, p)| {
                let (x, y) = (f64::from(p[0]) - f64::from(w) / 2.0, f64::from(p[1]) - f64::from(h) / 2.0);
                (d[0] * x + d[1] * y) / x.hypot(y)
            }).collect();
            r.iter().sum::<f64>() / r.len().max(1) as f64
        };
        println!(
            "{model}: against the preview at {} points, in its pixels: corrected mean {on_mean:.3}, max {on_max:.3}, radially {:+.3}; uncorrected mean {off_mean:.3}, max {off_max:.3}, radially {:+.3}",
            on.len(),
            radial(&on, &places),
            radial(&off, &places),
        );
    }
    if !seen.is_empty() {
        println!("lens-shading samples seen: {seen:?}");
    }
}
