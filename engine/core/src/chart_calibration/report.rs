//! A calibration written out: the patch table, the summaries, the matrix as
//! `camera_colour` stores it, and the DNG ColorMatrix / ForwardMatrix pair.

use std::fmt::Write;

use serde_json::json;

use super::delta_e::lab_to_xyz;
use super::fit::{rows_summing_to_one, Metric, WHITE};
use super::reference::{ChartReference, GREY_ROW, PATCH_NAMES};
use super::sample::PatchStats;
use super::{Calibration, Illuminant, Summary, Which};
use crate::colorimetry::Mat3;

/// What a report says besides the calibration itself.
pub struct ReportContext<'a> {
    pub file: &'a str,
    /// IFD0's `Model` as the decoder reads it (the key `camera_colour`
    /// looks bodies up by), and the name shown.
    pub camera_model: &'a str,
    pub chart: &'a ChartReference,
    pub light: Illuminant,
    /// Where the current matrix came from, when there is one.
    pub current_label: Option<String>,
    /// Each patch's measure, when it came from a picture.
    pub stats: Option<&'a [Option<PatchStats>]>,
    /// Sentences the reader should see (warnings, assumptions).
    pub notes: Vec<String>,
}

/// A number to four places, never "-0.0000".
fn f4(v: f64) -> String {
    let s = format!("{v:.4}");
    if s == "-0.0000" {
        "0.0000".into()
    } else {
        s
    }
}

fn flat(m: &Mat3) -> [f64; 9] {
    std::array::from_fn(|i| m[i / 3][i % 3])
}

fn list(v: &[f64]) -> String {
    v.iter().map(|x| f4(*x)).collect::<Vec<_>>().join(", ")
}

/// The line to add to a table in `camera_colour`: `("Model", [ … ]),`.
pub fn camera_colour_entry(model: &str, cam_to_srgb: &Mat3) -> String {
    format!("(\"{model}\", [{}]),", list(&rows_summing_to_one(cam_to_srgb)))
}

fn summary_text(s: Option<Summary>) -> String {
    s.map_or("-".into(), |s| format!("mean {:.2}, median {:.2}, max {:.2} ({} patches)", s.mean, s.median, s.max, s.count))
}

fn metric_text(m: Metric) -> String {
    match m {
        Metric::De2000 { kl } if kl == 1.0 => "CIEDE2000".into(),
        Metric::De2000 { kl } => format!("CIEDE2000 with kL = {kl}"),
        Metric::De76 => "ΔE*ab (1976)".into(),
    }
}

/// The report a person reads.
pub fn text_report(cal: &Calibration, ctx: &ReportContext) -> String {
    let mut o = String::new();
    let _ = writeln!(o, "Chart calibration of {} ({})", ctx.camera_model, ctx.file);
    let _ = writeln!(o, "Reference: {}", ctx.chart.description);
    let _ = writeln!(o, "Fitted by: {}, white balance from neutral 8, 6.5, 5 and 3.5", metric_text(cal.metric));
    let _ = writeln!(o, "Assumed light: {} (only the ColorMatrix depends on it)", ctx.light.name());
    let n = cal.neutral;
    let _ = writeln!(o, "Camera neutral (the light in camera RGB, green 1): [{}]", list(&n));
    let g = cal.fitted.gradient;
    if g != [0.0; 3] {
        // `light` is the gain that undid the unevenness; the light itself
        // went the other way.
        let change = |from: f64, to: f64| ((1.0 + from) / (1.0 + to) - 1.0) * 100.0;
        let _ = writeln!(
            o,
            "Light on the chart (fitted): {:+.1}% from its left to its right, {:+.1}% from its top to its bottom, {:+.1}% from the frame's centre to a corner",
            change(-g[0], g[0]),
            change(-g[1], g[1]),
            change(0.0, g[2])
        );
    }
    for note in &ctx.notes {
        let _ = writeln!(o, "Note: {note}");
    }
    let _ = writeln!(o);
    let has_current = cal.current.is_some();
    let _ = write!(o, "{:>2}  {:<14} {:>4}  {:>21}  {:>21}  {:>6} {:>6}", "#", "patch", "used", "reference L* a* b*", "fitted L* a* b*", "linear", "fitted");
    if has_current {
        let _ = write!(o, " {:>7}", "current");
    }
    if ctx.stats.is_some() {
        let _ = write!(o, "  {:>6} {:>6} {:>6} {:>7}", "pixels", "spread", "uneven", "clipped");
    }
    let _ = writeln!(o);
    let lab = |l: [f64; 3]| format!("{:6.2} {:6.2} {:6.2}", l[0], l[1], l[2]);
    let de = |e: Option<f64>| e.map_or("-".into(), |v| format!("{v:.2}"));
    for (i, p) in cal.patches.iter().enumerate() {
        let name = PATCH_NAMES.get(i).copied().unwrap_or("");
        let fitted_lab = p.fitted.map_or("-".into(), |e| lab(e.lab));
        let _ = write!(
            o,
            "{:>2}  {:<14} {:>4}  {:>21}  {:>21}  {:>6} {:>6}",
            i + 1,
            name,
            if p.used { "yes" } else { "no" },
            lab(p.reference),
            fitted_lab,
            de(p.linear.map(|e| e.de2000)),
            de(p.fitted.map(|e| e.de2000))
        );
        if has_current {
            let _ = write!(o, " {:>7}", de(p.current.map(|e| e.de2000)));
        }
        if let Some(stats) = ctx.stats {
            match stats.get(i).copied().flatten() {
                Some(s) => {
                    let spread = s.relative_spread[1] * 100.0;
                    let _ = write!(o, "  {:>6} {:>5.1}% {:>5.1}% {:>7}", s.count, spread, s.unevenness * 100.0, s.clipped);
                }
                None => {
                    let _ = write!(o, "  {:>6}", "none");
                }
            }
        }
        let _ = writeln!(o);
    }
    let _ = writeln!(o);
    let _ = writeln!(o, "ΔE00 over the patches used (the columns above are ΔE00):");
    let _ = writeln!(o, "  linear start: {}", summary_text(cal.summary(Which::Linear)));
    let _ = writeln!(o, "  fitted:       {}", summary_text(cal.summary(Which::Fitted)));
    if let Some(label) = &ctx.current_label {
        let _ = writeln!(o, "  current:      {}  [{label}]", summary_text(cal.summary(Which::Current)));
    }
    let _ = writeln!(o, "ΔE*ab over the same patches:");
    let _ = writeln!(o, "  fitted:       {}", summary_text(cal.summary_de76(Which::Fitted)));
    if ctx.current_label.is_some() {
        let _ = writeln!(o, "  current:      {}", summary_text(cal.summary_de76(Which::Current)));
    }
    // The grey row's luminance against the fit: how even the light is
    // along the bottom row, and how much flare lifts the dark end.
    let greys: Vec<String> = GREY_ROW
        .iter()
        .filter_map(|&i| {
            let p = cal.patches.get(i)?;
            let b = p.balanced?;
            let y = cal.fitted.predict_xyz(b, p.position)[1];
            let r = lab_to_xyz(p.reference, WHITE)[1];
            Some(format!("{} {:+.1}%", PATCH_NAMES[i], (y / r - 1.0) * 100.0))
        })
        .collect();
    if !greys.is_empty() {
        let _ = writeln!(o, "Grey row, fitted luminance against the reference (uneven light, flare): {}", greys.join(", "));
    }
    let _ = writeln!(o);
    let _ = writeln!(o, "For engine/core/src/camera_colour.rs (balanced camera RGB → linear sRGB, D65; rows sum to 1):");
    let _ = writeln!(o, "    {}", camera_colour_entry(ctx.camera_model, &cal.cam_to_srgb()));
    let _ = writeln!(o);
    let _ = writeln!(o, "Balanced camera RGB → XYZ (D50), the DNG ForwardMatrix:");
    let _ = writeln!(o, "    [{}]", list(&flat(&cal.fitted.forward)));
    let _ = writeln!(o);
    let _ = write!(o, "{}", dcp_text(cal, ctx.light));
    o
}

/// The DNG / DCP tags for a single-illuminant profile of the fit.
pub fn dcp_text(cal: &Calibration, light: Illuminant) -> String {
    let mut o = String::new();
    let cm = cal.color_matrix(light);
    let _ = writeln!(o, "DNG camera profile (DCP) tags, one illuminant:");
    match light.exif_code() {
        Some(code) => {
            let _ = writeln!(o, "    CalibrationIlluminant1 = {code} ({})", light.name());
        }
        None => {
            let (x, y) = light.xy();
            let _ = writeln!(o, "    CalibrationIlluminant1 = 255 (other: {}, xy {x:.5} {y:.5}; DNG 1.6 IlluminantData1 would carry it)", light.name());
        }
    }
    let _ = writeln!(o, "    ColorMatrix1   = [{}]", list(&flat(&cm)));
    let _ = writeln!(o, "    ForwardMatrix1 = [{}]", list(&flat(&cal.fitted.forward)));
    let _ = writeln!(o, "    (ColorMatrix1: XYZ of the light → the camera's own RGB, the light at Y = 1 giving its neutral with green 1.)");
    o
}

/// The same report as JSON, for scripts.
pub fn json_report(cal: &Calibration, ctx: &ReportContext) -> serde_json::Value {
    let err = |e: Option<super::PatchError>| e.map(|e| json!({ "de2000": e.de2000, "de76": e.de76, "lab": e.lab }));
    let patches: Vec<_> = cal
        .patches
        .iter()
        .enumerate()
        .map(|(i, p)| {
            let stats = ctx.stats.and_then(|s| s.get(i).copied().flatten());
            json!({
                "index": i + 1,
                "name": PATCH_NAMES.get(i),
                "used": p.used,
                "reference": p.reference,
                "balanced": p.balanced,
                "linear": err(p.linear),
                "fitted": err(p.fitted),
                "current": err(p.current),
                "pixels": stats.map(|s| s.count),
                "clipped": stats.map(|s| s.clipped),
                "relativeSpread": stats.map(|s| s.relative_spread),
                "unevenness": stats.map(|s| s.unevenness),
            })
        })
        .collect();
    let summary = |s: Option<Summary>| s.map(|s| json!({ "mean": s.mean, "median": s.median, "max": s.max, "count": s.count }));
    json!({
        "file": ctx.file,
        "cameraModel": ctx.camera_model,
        "chart": ctx.chart.id,
        "metric": metric_text(cal.metric),
        "light": { "name": ctx.light.name(), "exifCode": ctx.light.exif_code(), "xy": [ctx.light.xy().0, ctx.light.xy().1] },
        "neutral": cal.neutral,
        "exposure": cal.fitted.scale,
        "lightGradient": cal.fitted.gradient,
        "camToSrgb": rows_summing_to_one(&cal.cam_to_srgb()),
        "cameraColourEntry": camera_colour_entry(ctx.camera_model, &cal.cam_to_srgb()),
        "forwardMatrix": flat(&cal.fitted.forward),
        "colorMatrix": flat(&cal.color_matrix(ctx.light)),
        "linearForwardMatrix": flat(&cal.linear.forward),
        "currentLabel": ctx.current_label,
        "summary": {
            "linear": summary(cal.summary(Which::Linear)),
            "fitted": summary(cal.summary(Which::Fitted)),
            "current": summary(cal.summary(Which::Current)),
            "fittedDe76": summary(cal.summary_de76(Which::Fitted)),
            "currentDe76": summary(cal.summary_de76(Which::Current)),
        },
        "notes": ctx.notes,
        "patches": patches,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_entry_reads_as_camera_colour_writes_them() {
        let m = crate::camera_colour::sony("ILCE-6700").unwrap();
        let m: Mat3 = std::array::from_fn(|r| std::array::from_fn(|c| f64::from(m[r * 3 + c])));
        assert_eq!(camera_colour_entry("ILCE-6700", &m), "(\"ILCE-6700\", [2.0034, -0.9793, -0.0241, -0.1613, 1.7084, -0.5471, 0.0216, -0.4801, 1.4585]),");
        assert_eq!(f4(-0.00001), "0.0000");
    }
}
