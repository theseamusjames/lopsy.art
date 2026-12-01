//! `lopsy-calibrate`: a camera matrix from a RAW photograph of a
//! ColorChecker Classic (`lopsy_core::chart_calibration`, and
//! `docs/camera-calibration.md` for how to use it).
//!
//! ```text
//! cargo run -p lopsy-core --release --bin lopsy-calibrate -- <RAW file> --preview chart.png
//! cargo run -p lopsy-core --release --bin lopsy-calibrate -- <RAW file> \
//!     --corners "x,y x,y x,y x,y" [--preview check.png] [--json out.json]
//! ```

use std::path::{Path, PathBuf};
use std::process::ExitCode;

use lopsy_core::chart_calibration::fit::Metric;
use lopsy_core::chart_calibration::measure::{measure_raw, SampleOptions};
use lopsy_core::chart_calibration::reference::{chart_by_id, ChartReference, COLORCHECKER_2014, GREY_ROW, NEUTRAL_PATCHES, PATCH_NAMES};
use lopsy_core::chart_calibration::report::{json_report, text_report, ReportContext};
use lopsy_core::chart_calibration::sample::ChartGeometry;
use lopsy_core::chart_calibration::dcp;
use lopsy_core::chart_calibration::locate::locate;
use lopsy_core::chart_calibration::snap::{snap, Picture};
use lopsy_core::chart_calibration::{calibrate, light_position, CalibrationInput, Illuminant};
use lopsy_core::raw::{self, MatrixModel, PreparedRaw, RawFormatId};

const HELP: &str = "\
lopsy-calibrate: a camera matrix from a RAW photograph of a ColorChecker Classic

USAGE
  lopsy-calibrate <RAW file> --preview <out.png>
      Write the picture (binned, about 1600 pixels across) to find the chart in.
  lopsy-calibrate <RAW file> --corners \"x,y x,y x,y x,y\" [options]
  lopsy-calibrate <RAW file> --find [options]
      Measure the chart and fit the matrix.

THE CHART
  --corners \"x,y x,y x,y x,y\"   The centres of the four corner patches, in the
                               picture's pixels as it is shown (orientation applied),
                               in this order: dark skin (top left as printed),
                               bluish green (top right), black (bottom right),
                               white (bottom left).
  --corners-frac \"…\"           The same as fractions of the picture's width and
                               height (0..1), so they can be read off any preview.
  --find                       Without --corners: look for the chart (facing the camera,
                               at any quarter turn), then snap its corners. Check the
                               preview: it was tested on synthetic scenes only.
  --snap                       Move the corners, when they are within about a quarter
                               of a pitch, to where the patches' squares are largest
                               and still even: the centres, to a few hundredths of a
                               pitch. The report says how far they moved.
  --chart classic-2014|classic-2005
                               The chart's edition (default classic-2014: made after
                               November 2014).

OPTIONS
  --illuminant d50|d55|d65|d75|<K>k
                               The light the chart was lit by, for the ColorMatrix
                               only (default d55, daylight-balanced studio light).
  --metric de2000|de76         What the fit minimises (default de2000).
  --kl <n>                     CIEDE2000's lightness weight in the fit (default 1;
                               2 halves the pull of uneven light on the chart).
  --sample <f>                 The sampling square's side as a fraction of the
                               patch pitch (default 0.5).
  --trim <f>                   Fraction of each channel's samples dropped at each
                               end (default 0.1).
  --exclude <n,n,…>            Leave patches out of the fit (1..24).
  --even-light                 Take the light on the chart as even. By default how it
                               falls across the chart is fitted with the matrix (three
                               more numbers: across it, down it, and toward the frame's
                               corners); the report gives the other choice's numbers too.
  --model <name>               The key for camera_colour (default: the file's Model).
  --preview <out.png>          Write the picture with the sampling squares drawn on it
                               (green: used, red: left out, yellow outline: dark skin).
  --zoom x0,y0,x1,y1           Make the preview that part of the frame (fractions of its
                               width and height) at full size, to read corners exactly.
  --json <out.json>            Write the whole report as JSON too.
  --dcp <out.dcp>              Write a DNG camera profile of the fit (one illuminant,
                               the matrices alone), to compare in other RAW software.
                               Needs a standard --illuminant (d50, d55, d65, d75).
  --dcp-camera <name>          The profile's camera name (default: the make and model
                               in Adobe's spelling, a best guess).
  -h, --help                   This text.
";

struct Args {
    file: PathBuf,
    corners: Option<[[f64; 2]; 4]>,
    corners_are_fractions: bool,
    chart: &'static ChartReference,
    light: Illuminant,
    metric: Metric,
    sample: f64,
    trim: f64,
    exclude: Vec<usize>,
    fit_light: bool,
    model: Option<String>,
    preview: Option<PathBuf>,
    zoom: Option<[f64; 4]>,
    snap: bool,
    find: bool,
    json: Option<PathBuf>,
    dcp: Option<PathBuf>,
    dcp_camera: Option<String>,
}

fn parse_corners(text: &str) -> Result<[[f64; 2]; 4], String> {
    let points: Vec<[f64; 2]> = text
        .split(|c: char| c.is_whitespace() || c == ';')
        .filter(|s| !s.is_empty())
        .map(|p| {
            let v: Vec<f64> = p.split(',').map(|n| n.trim().parse::<f64>()).collect::<Result<_, _>>().map_err(|_| format!("`{p}` is not a point: write x,y"))?;
            match v[..] {
                [x, y] => Ok([x, y]),
                _ => Err(format!("`{p}` is not a point: write x,y")),
            }
        })
        .collect::<Result<_, _>>()?;
    points.try_into().map_err(|p: Vec<[f64; 2]>| format!("give four corners, not {}", p.len()))
}

fn parse(args: impl IntoIterator<Item = String>) -> Result<Option<Args>, String> {
    let mut a = Args {
        file: PathBuf::new(),
        corners: None,
        corners_are_fractions: false,
        chart: &COLORCHECKER_2014,
        light: Illuminant::Standard(20),
        metric: Metric::default(),
        sample: 0.5,
        trim: 0.1,
        exclude: Vec::new(),
        fit_light: true,
        model: None,
        preview: None,
        zoom: None,
        snap: false,
        find: false,
        json: None,
        dcp: None,
        dcp_camera: None,
    };
    let mut file = None;
    let mut metric = "de2000".to_string();
    let mut kl = 1.0;
    let mut it = args.into_iter();
    while let Some(arg) = it.next() {
        let mut value = |name: &str| it.next().ok_or(format!("`{name}` needs a value after it"));
        match arg.as_str() {
            "-h" | "--help" => return Ok(None),
            "--corners" => a.corners = Some(parse_corners(&value("--corners")?)?),
            "--corners-frac" => {
                a.corners = Some(parse_corners(&value("--corners-frac")?)?);
                a.corners_are_fractions = true;
            }
            "--chart" => {
                let id = value("--chart")?;
                a.chart = chart_by_id(&id).ok_or(format!("no chart `{id}`: say classic-2014 or classic-2005"))?;
            }
            "--illuminant" => a.light = Illuminant::parse(&value("--illuminant")?)?,
            "--metric" => metric = value("--metric")?,
            "--kl" => kl = value("--kl")?.parse().map_err(|_| "`--kl` takes a number")?,
            "--sample" => a.sample = value("--sample")?.parse().map_err(|_| "`--sample` takes a number")?,
            "--trim" => a.trim = value("--trim")?.parse().map_err(|_| "`--trim` takes a number")?,
            "--exclude" => {
                for n in value("--exclude")?.split(',').filter(|s| !s.is_empty()) {
                    let i: usize = n.trim().parse().map_err(|_| format!("`{n}` is not a patch number"))?;
                    if !(1..=24).contains(&i) {
                        return Err(format!("patch {i} is not on the chart (1..24)"));
                    }
                    a.exclude.push(i - 1);
                }
            }
            "--model" => a.model = Some(value("--model")?),
            "--even-light" => a.fit_light = false,
            "--snap" => a.snap = true,
            "--find" => a.find = true,
            "--preview" => a.preview = Some(PathBuf::from(value("--preview")?)),
            "--zoom" => {
                let text = value("--zoom")?;
                let v: Vec<f64> = text.split(',').map(|n| n.trim().parse::<f64>()).collect::<Result<_, _>>().map_err(|_| format!("`{text}` is not x0,y0,x1,y1"))?;
                a.zoom = Some(v.try_into().map_err(|_| format!("`{text}` is not x0,y0,x1,y1"))?);
            }
            "--json" => a.json = Some(PathBuf::from(value("--json")?)),
            "--dcp" => a.dcp = Some(PathBuf::from(value("--dcp")?)),
            "--dcp-camera" => a.dcp_camera = Some(value("--dcp-camera")?),
            flag if flag.starts_with("--") => return Err(format!("unknown option `{flag}`")),
            path => {
                if file.replace(PathBuf::from(path)).is_some() {
                    return Err("give one RAW file".into());
                }
            }
        }
    }
    a.file = file.ok_or("no RAW file given (see --help)")?;
    a.metric = match metric.as_str() {
        "de2000" => Metric::De2000 { kl },
        "de76" => Metric::De76,
        other => return Err(format!("no metric `{other}`: say de2000 or de76")),
    };
    if !(a.sample > 0.0 && a.sample < 0.9) {
        return Err("`--sample` is a fraction of the pitch between 0 and 0.9".into());
    }
    if !(0.0..0.45).contains(&a.trim) {
        return Err("`--trim` is a fraction between 0 and 0.45".into());
    }
    Ok(Some(a))
}

/// The key the decoders look a body up by in `camera_colour`: IFD0's
/// `Model`. A Sony description says "SONY ILCE-…", whose table takes the
/// model alone; the others already are the Model.
fn table_key(format: RawFormatId, camera_model: &str) -> String {
    match format {
        RawFormatId::Arw => camera_model.strip_prefix("SONY ").unwrap_or(camera_model).to_string(),
        _ => camera_model.to_string(),
    }
}

fn is_identity(m: &[f32; 9]) -> bool {
    m.iter().enumerate().all(|(i, v)| (v - if i % 4 == 0 { 1.0 } else { 0.0 }).abs() < 1e-6)
}

/// A picture to look at: linear camera RGBA, its size, and where it sits
/// in the frame (frame point p is picture point `(p − origin) · scale`).
struct View {
    width: u32,
    height: u32,
    rgba: Vec<f32>,
    origin: [f64; 2],
    scale: f64,
}

/// The whole frame binned to about 1600 pixels across, or a window of it
/// (x, y, width, height in frame pixels) at full size.
fn render_view(prepared: &PreparedRaw, window: Option<(u32, u32, u32, u32)>) -> Result<View, String> {
    let d = &prepared.description;
    let Some((x, y, w, h)) = window else {
        let (width, height, rgba) = prepared.binned_linear(1600)?;
        return Ok(View { width, height, rgba, origin: [0.0; 2], scale: f64::from(width) / f64::from(d.width) });
    };
    let row = (d.plane_width * d.samples_per_pixel) as usize;
    let mut rgba = vec![0f32; w as usize * h as usize * 4];
    for band in raw::plan_window_bands(prepared.format, &prepared.params_json, x, y, w, h, (w.max(h) / 256).max(1))? {
        let src = prepared.plane().get(band.src_y0 as usize * row..band.src_y1 as usize * row).ok_or("the band reaches past the prepared plane")?;
        let out = raw::render_linear_band(prepared.format, src, &prepared.params_json, band)?;
        for j in 0..out.height {
            for i in 0..out.width {
                let (fx, fy) = (out.x + i, out.y + j);
                if fx >= x && fx < x + w && fy >= y && fy < y + h {
                    let (s, t) = (((j * out.width + i) * 4) as usize, (((fy - y) * w + (fx - x)) * 4) as usize);
                    rgba[t..t + 4].copy_from_slice(&out.pixels[s..s + 4]);
                }
            }
        }
    }
    Ok(View { width: w, height: h, rgba, origin: [f64::from(x), f64::from(y)], scale: 1.0 })
}

/// The view in the develop chain's opening matrix, sRGB-encoded, with the
/// sampling squares drawn on it.
fn write_preview(path: &Path, prepared: &PreparedRaw, view: &View, squares: &[([[f64; 2]; 4], [u8; 3])]) -> Result<(), String> {
    let (bw, bh) = (view.width, view.height);
    let m = prepared.description.develop_defaults.cam_to_rgb;
    let rgb: Vec<f32> = view
        .rgba
        .chunks_exact(4)
        .flat_map(|p| [0, 1, 2].map(|r| (m[r * 3] * p[0] + m[r * 3 + 1] * p[1] + m[r * 3 + 2] * p[2]).max(0.0)))
        .collect();
    // Expose for the 99th percentile of green at 0.9.
    let mut g: Vec<f32> = rgb.iter().skip(1).step_by(3).copied().filter(|v| v.is_finite()).collect();
    g.sort_unstable_by(f32::total_cmp);
    let p99 = g.get(g.len() * 99 / 100).copied().unwrap_or(1.0).max(1e-6);
    let gain = 0.9 / p99;
    let encode = |v: f32| (lopsy_core::working_space::srgb_encode((v * gain).clamp(0.0, 1.0)) * 255.0 + 0.5) as u8;
    let mut px: Vec<u8> = rgb.iter().map(|v| encode(*v)).collect();
    let mut plot = |x: f64, y: f64, c: [u8; 3]| {
        for (dx, dy) in [(0, 0), (1, 0), (0, 1), (1, 1)] {
            let (xi, yi) = (x.floor() as i64 + dx, y.floor() as i64 + dy);
            if xi >= 0 && yi >= 0 && (xi as u32) < bw && (yi as u32) < bh {
                let o = (yi as usize * bw as usize + xi as usize) * 3;
                px[o..o + 3].copy_from_slice(&c);
            }
        }
    };
    let to_view = |p: [f64; 2]| [(p[0] - view.origin[0]) * view.scale, (p[1] - view.origin[1]) * view.scale];
    for (corners, colour) in squares {
        for k in 0..4 {
            let (a, b) = (to_view(corners[k]), to_view(corners[(k + 1) % 4]));
            let steps = ((b[0] - a[0]).hypot(b[1] - a[1]).ceil() as usize).max(1);
            for s in 0..=steps {
                let t = s as f64 / steps as f64;
                plot(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, *colour);
            }
        }
    }
    let file = std::fs::File::create(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let mut enc = png::Encoder::new(std::io::BufWriter::new(file), bw, bh);
    enc.set_color(png::ColorType::Rgb);
    enc.set_depth(png::BitDepth::Eight);
    enc.write_header().and_then(|mut w| w.write_image_data(&px)).map_err(|e| format!("{}: {e}", path.display()))?;
    if view.scale == 1.0 {
        eprintln!("Wrote {} ({bw}×{bh}, full size): its pixel (i, j) is the frame's ({:.0} + i, {:.0} + j)", path.display(), view.origin[0], view.origin[1]);
    } else {
        eprintln!("Wrote {} ({bw}×{bh}): its pixel (i, j) is the frame's ({:.2}·i, {:.2}·j); as fractions, (i / {bw}, j / {bh})", path.display(), 1.0 / view.scale, 1.0 / view.scale);
    }
    Ok(())
}

/// The corners snapped to the patches (`chart_calibration::snap`), on the
/// chart's part of the frame rendered at full size and reduced to about 40
/// pixels a pitch.
fn snap_corners(prepared: &PreparedRaw, rough: &ChartGeometry, corners: [[f64; 2]; 4]) -> Result<lopsy_core::chart_calibration::snap::Snapped, String> {
    let d = &prepared.description;
    let window = rough.sampling_bounds(0.8, d.width, d.height).ok_or("the chart lies outside the frame")?;
    let view = render_view(prepared, Some(window))?;
    let factor = ((rough.pitch() / 40.0).floor() as usize).max(1);
    let (w, h) = (view.width as usize / factor, view.height as usize / factor);
    let mut small = vec![0f32; w * h * 4];
    for y in 0..h {
        for x in 0..w {
            for j in 0..factor {
                for i in 0..factor {
                    let s = ((y * factor + j) * view.width as usize + x * factor + i) * 4;
                    for c in 0..4 {
                        small[(y * w + x) * 4 + c] += view.rgba[s + c] / (factor * factor) as f32;
                    }
                }
            }
        }
    }
    let picture = Picture { rgba: &small, width: w as u32, height: h as u32, origin: view.origin, scale: 1.0 / factor as f64 };
    snap(corners, &picture)
}

/// The window `--zoom` names (fractions of the frame), in frame pixels.
fn zoom_window(zoom: [f64; 4], width: u32, height: u32) -> Result<(u32, u32, u32, u32), String> {
    let [x0, y0, x1, y1] = zoom;
    if !(0.0 <= x0 && x0 < x1 && x1 <= 1.0 && 0.0 <= y0 && y0 < y1 && y1 <= 1.0) {
        return Err("`--zoom` is x0,y0,x1,y1 as fractions of the frame, with x0 < x1 and y0 < y1".into());
    }
    let (fw, fh) = (f64::from(width), f64::from(height));
    let (x, y) = ((x0 * fw).floor() as u32, (y0 * fh).floor() as u32);
    let (w, h) = (((x1 * fw).ceil() as u32).min(width) - x, ((y1 * fh).ceil() as u32).min(height) - y);
    if u64::from(w) * u64::from(h) > 40_000_000 {
        return Err(format!("a {w}×{h} zoom is too large to write: zoom in further"));
    }
    Ok((x, y, w.max(1), h.max(1)))
}

fn run(a: Args) -> Result<(), String> {
    let data = std::fs::read(&a.file).map_err(|e| format!("{}: {e}", a.file.display()))?;
    let prepared = raw::prepare(&data)?;
    let d = &prepared.description;
    eprintln!("{} ({}): {}×{} after orientation", d.camera_model, prepared.format.as_str(), d.width, d.height);

    let mut notes = Vec::new();
    let mut snap_corners_too = a.snap;
    let mut corners = match a.corners {
        Some(mut corners) => {
            if a.corners_are_fractions {
                for c in corners.iter_mut() {
                    c[0] *= f64::from(d.width);
                    c[1] *= f64::from(d.height);
                }
            }
            corners
        }
        None if a.find => {
            let view = render_view(&prepared, None)?;
            let picture = Picture { rgba: &view.rgba, width: view.width, height: view.height, origin: view.origin, scale: view.scale };
            let found = locate(&picture, a.chart).ok_or("no chart found: give its corners with --corners")?;
            let text = found.corners.iter().map(|p| format!("{:.0},{:.0}", p[0], p[1])).collect::<Vec<_>>().join(" ");
            eprintln!("The most chart-like placement: \"{text}\", score {:.2} (best elsewhere {})", found.score, found.runner_up.map_or("none".into(), |r| format!("{r:.2}")));
            if found.score < 0.6 {
                return Err(format!("no chart found (the best placement scores {:.2}, a chart scores about 0.8 or more): give its corners with --corners", found.score));
            }
            notes.push(format!("chart found automatically at \"{text}\" (score {:.2}): check the preview", found.score));
            if found.runner_up.is_some_and(|r| r > found.score - 0.3) {
                notes.push("WARNING: something else in the picture scores almost as well as the chart found: check the preview, or give --corners".into());
            }
            snap_corners_too = true;
            found.corners
        }
        None => {
            let Some(path) = &a.preview else {
                return Err("say where the chart is with --corners, or --find it (or write a preview to find it in with --preview)".into());
            };
            let window = a.zoom.map(|z| zoom_window(z, d.width, d.height)).transpose()?;
            write_preview(path, &prepared, &render_view(&prepared, window)?, &[])?;
            eprintln!("Find the centres of the dark skin, bluish green, black and white patches, then run again with --corners or --corners-frac.");
            return Ok(());
        }
    };
    if snap_corners_too {
        let rough = ChartGeometry::from_corner_centres(corners)?;
        let snapped = snap_corners(&prepared, &rough, corners)?;
        let text = snapped.corners.iter().map(|p| format!("{:.0},{:.0}", p[0], p[1])).collect::<Vec<_>>().join(" ");
        eprintln!("Snapped the corners to \"{text}\" (moved up to {:.2} of a pitch)", snapped.moved);
        notes.push(format!("corners snapped to \"{text}\", moved up to {:.2} of a pitch; squares of {:.0}% of a pitch fit the patches", snapped.moved, snapped.half * 200.0));
        if snapped.moved > 0.25 {
            notes.push("WARNING: the snap moved a corner more than a quarter of a pitch, further than it can be trusted to: check the preview, and give closer corners".into());
        }
        corners = snapped.corners;
    }
    let geometry = ChartGeometry::from_corner_centres(corners)?;
    let options = SampleOptions { half: a.sample / 2.0, trim: a.trim };
    let measurement = measure_raw(&prepared, &geometry, options)?;

    notes.push(format!("patches {:.0} pixels apart; each sampled over a square {:.0}% of that across", geometry.pitch(), a.sample * 100.0));
    if !measurement.clip_levels_known {
        notes.push("the file gives no clip levels, so the camera RGB is as balanced as shot: the ColorMatrix is not the camera's own".into());
    }
    let mut weights = vec![1.0; 24];
    let mut camera_rgb = Vec::with_capacity(24);
    for i in 0..24 {
        let stats = measurement.patches[i];
        let name = PATCH_NAMES[i];
        match stats {
            None => {
                notes.push(format!("patch {} ({name}) has no usable pixels: left out", i + 1));
                weights[i] = 0.0;
            }
            Some(s) => {
                let clipped_share = s.clipped as f64 / (s.count + s.clipped) as f64;
                if clipped_share > 0.01 {
                    notes.push(format!("patch {} ({name}) is {:.0}% clipped: left out", i + 1, clipped_share * 100.0));
                    weights[i] = 0.0;
                } else if s.count < 20 {
                    notes.push(format!("patch {} ({name}) has only {} pixels: left out", i + 1, s.count));
                    weights[i] = 0.0;
                }
                if s.unevenness > 0.03 {
                    notes.push(format!("patch {} ({name}) is uneven ({:.1}% between quadrants): check its square in the preview", i + 1, s.unevenness * 100.0));
                }
            }
        }
        camera_rgb.push(measurement.camera_rgb(i));
    }
    for &i in &a.exclude {
        weights[i] = 0.0;
        notes.push(format!("patch {} ({}) left out as asked", i + 1, PATCH_NAMES[i]));
    }

    let current = d.develop_defaults.cam_to_rgb;
    let mut current_label = match (d.white_balance.matrix, is_identity(&current)) {
        (_, true) => "white balance only: the decoder has no matrix for this body".to_string(),
        (MatrixModel::PerWhite, _) => "the file's own calibration (DNG method) at its as-shot white".to_string(),
        (MatrixModel::Fixed, _) => format!("the decoder's fixed matrix for {}", d.camera_model),
    };
    if let Some(note) = &d.color_note {
        current_label.push_str(&format!("; the decoder says: {note}"));
    }

    let input = CalibrationInput {
        camera_rgb,
        reference: &a.chart.lab,
        neutral_patches: &NEUTRAL_PATCHES,
        weights,
        positions: (0..24).map(|i| light_position(i, Some((&geometry, (d.width, d.height))))).collect(),
        fit_light: a.fit_light,
        current_cam_to_srgb: Some(current),
        metric: a.metric,
    };
    let cal = calibrate(&input)?;
    // The other choice about the light, for comparison.
    if let Ok(other) = calibrate(&CalibrationInput { fit_light: !a.fit_light, ..input.clone() }) {
        let (m, o) = (cal.cam_to_srgb(), other.cam_to_srgb());
        let apart = (0..9).map(|i| (m[i / 3][i % 3] - o[i / 3][i % 3]).abs()).fold(0.0, f64::max);
        let mean = other.summary(lopsy_core::chart_calibration::Which::Fitted).map_or(f64::NAN, |s| s.mean);
        notes.push(format!(
            "{}: mean ΔE00 {mean:.2}, its camera_colour matrix up to {apart:.4} from this one's",
            if a.fit_light { "with the light taken as even (--even-light)" } else { "with the light fitted (without --even-light)" }
        ));
    }

    for w in cal.warnings(&GREY_ROW) {
        notes.push(format!("WARNING: {w}"));
    }
    let model = a.model.clone().unwrap_or_else(|| table_key(prepared.format, &d.camera_model));
    let file = a.file.display().to_string();
    let ctx = ReportContext { file: &file, camera_model: &model, chart: a.chart, light: a.light, current_label: Some(current_label), stats: Some(&measurement.patches), notes };
    print!("{}", text_report(&cal, &ctx));
    if let Some(path) = &a.json {
        let text = serde_json::to_string_pretty(&json_report(&cal, &ctx)).map_err(|e| e.to_string())?;
        std::fs::write(path, text).map_err(|e| format!("{}: {e}", path.display()))?;
        eprintln!("Wrote {}", path.display());
    }
    if let Some(path) = &a.dcp {
        let code = a.light.exif_code().ok_or("--dcp needs a standard --illuminant (d50, d55, d65 or d75): DNG has no code for a daylight by temperature")?;
        let camera = a.dcp_camera.clone().unwrap_or_else(|| dcp::unique_camera_model(prepared.format, &d.camera_model));
        let name = format!("Lopsy chart calibration ({})", a.light.name());
        let bytes = dcp::write(&dcp::Profile { camera: &camera, name: &name, copyright: "", illuminant: code, color_matrix: cal.color_matrix(a.light), forward_matrix: cal.fitted.forward });
        std::fs::write(path, bytes).map_err(|e| format!("{}: {e}", path.display()))?;
        eprintln!("Wrote {} (camera \"{camera}\")", path.display());
    }
    if let Some(path) = &a.preview {
        let squares: Vec<([[f64; 2]; 4], [u8; 3])> = (0..24)
            .map(|i| {
                let colour = if i == 0 { [255, 230, 0] } else if cal.patches[i].used { [0, 230, 0] } else { [255, 40, 40] };
                (geometry.sampling_square(i, options.half), colour)
            })
            .collect();
        let window = a.zoom.map(|z| zoom_window(z, d.width, d.height)).transpose()?;
        write_preview(path, &prepared, &render_view(&prepared, window)?, &squares)?;
    }
    Ok(())
}

fn main() -> ExitCode {
    match parse(std::env::args().skip(1)) {
        Ok(None) => {
            print!("{HELP}");
            ExitCode::SUCCESS
        }
        Ok(Some(args)) => match run(args) {
            Ok(()) => ExitCode::SUCCESS,
            Err(e) => {
                eprintln!("lopsy-calibrate: {e}");
                ExitCode::FAILURE
            }
        },
        Err(e) => {
            eprintln!("lopsy-calibrate: {e}");
            ExitCode::from(2)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(s: &str) -> Vec<String> {
        let mut out = Vec::new();
        let mut quoted = None::<String>;
        for w in s.split(' ') {
            match &mut quoted {
                Some(q) => {
                    q.push(' ');
                    q.push_str(w.trim_end_matches('"'));
                    if w.ends_with('"') {
                        out.push(quoted.take().unwrap());
                    }
                }
                None if w.starts_with('"') && !(w.len() > 1 && w.ends_with('"')) => quoted = Some(w.trim_start_matches('"').to_string()),
                None => out.push(w.trim_matches('"').to_string()),
            }
        }
        out
    }

    #[test]
    fn arguments_parse() {
        let a = parse(words("shot.RAF --corners \"10,20 110,20 110,80 10,80\" --illuminant 5600k --kl 2 --exclude 19,24")).unwrap().unwrap();
        assert_eq!(a.file, PathBuf::from("shot.RAF"));
        assert_eq!(a.corners, Some([[10.0, 20.0], [110.0, 20.0], [110.0, 80.0], [10.0, 80.0]]));
        assert_eq!(a.light, Illuminant::Daylight(5600.0));
        assert_eq!(a.metric, Metric::De2000 { kl: 2.0 });
        assert_eq!(a.exclude, vec![18, 23]);
        assert!(parse(words("--help")).unwrap().is_none());
        assert!(parse(words("a.RAF --corners \"1,2 3,4\"")).is_err());
        assert!(parse(words("a.RAF --exclude 25")).is_err());
        assert!(parse(words("a.RAF b.RAF")).is_err());
        assert_eq!(table_key(RawFormatId::Arw, "SONY ILCE-6000"), "ILCE-6000");
        assert_eq!(table_key(RawFormatId::Nef, "NIKON D850"), "NIKON D850");
    }
}
