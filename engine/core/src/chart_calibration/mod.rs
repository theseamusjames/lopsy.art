//! Camera colour calibrated from a photograph of a ColorChecker Classic.
//!
//! The pipeline, which `src/bin/lopsy-calibrate.rs` runs on a RAW file and
//! `docs/camera-calibration.md` explains for whoever runs it:
//!
//! 1. Place the chart (`sample::ChartGeometry`, from the centres of its
//!    four corner patches) and measure each patch's centre robustly in the
//!    camera's own linear RGB, through the RAW interface before any matrix
//!    (`measure`).
//! 2. White-balance from the grey patches and fit the matrix from balanced
//!    camera RGB to XYZ (D50) that keeps the neutral axis neutral: a
//!    weighted linear least-squares start, then the matrix that minimises
//!    CIEDE2000 (or ΔE*ab) to the chart's published values (`fit`,
//!    `reference`).
//! 3. Report every patch's difference before and after, and with the
//!    body's current matrix, and write the matrix as `camera_colour` stores
//!    it, with a DNG ColorMatrix and ForwardMatrix for the light it was shot
//!    under (`report`).
//!
//! Nothing here runs in the app: it is a tool for making `camera_colour`
//! entries from real measurements.

pub mod dcp;
pub mod delta_e;
pub mod fit;
pub mod locate;
pub mod measure;
pub mod reference;
pub mod report;
pub mod sample;
pub mod snap;

use crate::colorimetry::Mat3;
use fit::{FitPatch, ForwardFit, Metric};

/// The light a chart was shot under, which only the DNG ColorMatrix
/// depends on (the forward matrix and the `camera_colour` matrix map the
/// light's own white to D50 and D65 whatever it is).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Illuminant {
    /// A CIE standard illuminant by its EXIF LightSource code (D50 is 23,
    /// D55 20, D65 21, D75 22).
    Standard(u16),
    /// A daylight of this correlated colour temperature, on the CIE
    /// daylight locus (4000 K to 25000 K). DNG has no code for it.
    Daylight(f64),
}

impl Illuminant {
    /// `d50`, `d55`, `d65`, `d75`, or a daylight temperature such as
    /// `5600k`.
    pub fn parse(s: &str) -> Result<Self, String> {
        let s = s.trim().to_ascii_lowercase();
        Ok(match s.as_str() {
            "d50" => Illuminant::Standard(23),
            "d55" => Illuminant::Standard(20),
            "d65" => Illuminant::Standard(21),
            "d75" => Illuminant::Standard(22),
            other => {
                let k: f64 = other.strip_suffix('k').and_then(|v| v.parse().ok()).ok_or_else(|| format!("`{s}` is not an illuminant: say d50, d55, d65, d75 or a daylight temperature such as 5600k"))?;
                if !(4000.0..=25000.0).contains(&k) {
                    return Err(format!("{k} K is off the CIE daylight locus (4000 K to 25000 K)"));
                }
                Illuminant::Daylight(k)
            }
        })
    }

    /// CIE 1931 xy of the light.
    pub fn xy(self) -> (f64, f64) {
        match self {
            Illuminant::Standard(code) => crate::dng::camera_color::standard_illuminant_xy(code).unwrap_or(crate::colorimetry::D65_XY),
            Illuminant::Daylight(k) => daylight_xy(k),
        }
    }

    /// The EXIF LightSource code a DCP's `CalibrationIlluminant1` takes,
    /// when there is one.
    pub fn exif_code(self) -> Option<u16> {
        match self {
            Illuminant::Standard(code) => Some(code),
            Illuminant::Daylight(_) => None,
        }
    }

    pub fn name(self) -> String {
        match self {
            Illuminant::Standard(20) => "D55".into(),
            Illuminant::Standard(21) => "D65".into(),
            Illuminant::Standard(22) => "D75".into(),
            Illuminant::Standard(23) => "D50".into(),
            Illuminant::Standard(code) => format!("EXIF light source {code}"),
            Illuminant::Daylight(k) => format!("daylight at {k:.0} K"),
        }
    }
}

/// Where patch `i` is, for the light's gradient in the fit: its column
/// and row across the chart scaled to −1..1, and the squared distance of
/// its centre from the frame's centre over the squared half-diagonal (0 at
/// the centre, 1 in a corner). Without a frame, the chart alone.
pub fn light_position(i: usize, geometry: Option<(&sample::ChartGeometry, (u32, u32))>) -> [f64; 3] {
    let [u, v] = reference::chart_position(i);
    let r2 = geometry.map_or(0.0, |(g, (w, h))| {
        let c = g.patch_centre(i);
        let (hw, hh) = (f64::from(w) / 2.0, f64::from(h) / 2.0);
        ((c[0] - hw).powi(2) + (c[1] - hh).powi(2)) / (hw * hw + hh * hh)
    });
    [u, v, r2]
}

/// The CIE daylight locus (CIE 15): the chromaticity of a CIE daylight of
/// correlated colour temperature `kelvin` (4000 K to 25000 K).
pub fn daylight_xy(kelvin: f64) -> (f64, f64) {
    let t = kelvin;
    let x = if t <= 7000.0 {
        -4.6070e9 / t.powi(3) + 2.9678e6 / t.powi(2) + 0.09911e3 / t + 0.244063
    } else {
        -2.0064e9 / t.powi(3) + 1.9018e6 / t.powi(2) + 0.24748e3 / t + 0.237040
    };
    (x, -3.0 * x * x + 2.870 * x - 0.275)
}

/// What the fit is given: each patch's camera RGB (unbalanced; `None` for
/// a patch that could not be measured), the reference L*a*b* (D50), which
/// patches set the white balance, each patch's weight (0 leaves it out)
/// and its place on the chart and in the frame ([`light_position`]).
#[derive(Clone, Debug)]
pub struct CalibrationInput<'a> {
    pub camera_rgb: Vec<Option<[f64; 3]>>,
    pub reference: &'a [[f64; 3]],
    pub neutral_patches: &'a [usize],
    pub weights: Vec<f64>,
    pub positions: Vec<[f64; 3]>,
    /// Fit the light's gradient across the chart along with the matrix
    /// (`fit::refine`).
    pub fit_light: bool,
    /// The body's current matrix (balanced camera RGB → linear sRGB, rows
    /// summing to one), to compare with.
    pub current_cam_to_srgb: Option<[f32; 9]>,
    pub metric: Metric,
}

/// A patch's differences under one matrix.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PatchError {
    pub de2000: f64,
    pub de76: f64,
    /// The L*a*b* the matrix predicts.
    pub lab: [f64; 3],
}

/// One patch's result.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PatchResult {
    /// Whether the fit used it.
    pub used: bool,
    /// Its place on the chart and in the frame ([`light_position`]).
    pub position: [f64; 3],
    pub reference: [f64; 3],
    /// White-balanced camera RGB.
    pub balanced: Option<[f64; 3]>,
    pub linear: Option<PatchError>,
    pub fitted: Option<PatchError>,
    pub current: Option<PatchError>,
}

/// A chart's calibration.
#[derive(Clone, Debug, PartialEq)]
pub struct Calibration {
    /// The camera's RGB for the light (unbalanced, green 1), from the grey
    /// patches.
    pub neutral: [f64; 3],
    /// The linear least-squares start.
    pub linear: ForwardFit,
    /// The refined fit: the result.
    pub fitted: ForwardFit,
    /// The current matrix at its own best exposure.
    pub current: Option<ForwardFit>,
    pub patches: Vec<PatchResult>,
    pub metric: Metric,
}

/// Mean, median and largest of a set of differences.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Summary {
    pub mean: f64,
    pub median: f64,
    pub max: f64,
    pub count: usize,
}

impl Summary {
    pub fn of(values: impl IntoIterator<Item = f64>) -> Option<Summary> {
        let mut v: Vec<f64> = values.into_iter().collect();
        if v.is_empty() {
            return None;
        }
        v.sort_unstable_by(f64::total_cmp);
        let n = v.len();
        let median = if n % 2 == 1 { v[n / 2] } else { (v[n / 2 - 1] + v[n / 2]) / 2.0 };
        Some(Summary { mean: v.iter().sum::<f64>() / n as f64, median, max: v[n - 1], count: n })
    }
}

/// Which matrix a summary is of.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Which {
    Linear,
    Fitted,
    Current,
}

impl Calibration {
    /// ΔE00 over the patches the fit used.
    pub fn summary(&self, which: Which) -> Option<Summary> {
        Summary::of(self.patches.iter().filter(|p| p.used).filter_map(|p| self.error(p, which)).map(|e| e.de2000))
    }

    /// ΔE*ab over the patches the fit used.
    pub fn summary_de76(&self, which: Which) -> Option<Summary> {
        Summary::of(self.patches.iter().filter(|p| p.used).filter_map(|p| self.error(p, which)).map(|e| e.de76))
    }

    pub fn error(&self, p: &PatchResult, which: Which) -> Option<PatchError> {
        match which {
            Which::Linear => p.linear,
            Which::Fitted => p.fitted,
            Which::Current => p.current,
        }
    }

    /// The fitted matrix as `camera_colour` stores it: balanced camera RGB
    /// → linear sRGB (D65), rows summing to one.
    pub fn cam_to_srgb(&self) -> Mat3 {
        fit::cam_to_srgb(&self.fitted.forward)
    }

    /// The DNG ColorMatrix for the light the chart was shot under.
    pub fn color_matrix(&self, light: Illuminant) -> Mat3 {
        fit::color_matrix(&self.fitted.forward, self.neutral, light.xy())
    }

    /// What says the picture was not a chart placed right, as sentences:
    /// greys that disagree on the light's colour, a grey row that does not
    /// darken from white to black, a poor fit, an implausible matrix. Empty
    /// for a calibration that looks sound. `grey_row` lists the grey
    /// patches from white to black (`reference::GREY_ROW` for the chart).
    pub fn warnings(&self, grey_row: &[usize]) -> Vec<String> {
        let mut out = Vec::new();
        let greys: Vec<(usize, [f64; 3])> = grey_row.iter().filter_map(|&i| Some((i, self.patches.get(i)?.balanced?))).collect();
        let spread = greys
            .iter()
            .filter(|(i, _)| self.patches[*i].used)
            .filter(|(_, w)| w[1] > 0.0)
            .map(|(_, w)| {
                let mean = (w[0] + w[1] + w[2]) / 3.0;
                w.iter().map(|v| (v / mean - 1.0).abs()).fold(0.0, f64::max)
            })
            .fold(0.0, f64::max);
        if spread > 0.05 {
            out.push(format!("the grey patches disagree on the light's colour by up to {:.0}%: is the chart placed right, its corners in the right order, the light one colour?", spread * 100.0));
        }
        let lightness: Vec<f64> = greys.iter().map(|(_, w)| w[0] + w[1] + w[2]).collect();
        if lightness.windows(2).any(|p| p[1] >= p[0]) {
            out.push("the grey row does not darken from white to black: the corners may be in the wrong order".into());
        }
        if let Some(s) = self.summary(Which::Fitted) {
            if s.mean > 3.0 {
                out.push(format!("the fit is poor (mean ΔE00 {:.1}): do not use this matrix before finding out why", s.mean));
            }
        }
        let m = self.cam_to_srgb();
        let det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
        if m.iter().flatten().any(|v| v.abs() > 4.0) || !(det > 0.0) {
            out.push("the matrix is implausible for a camera (an entry beyond ±4, or it turns colours inside out)".into());
        }
        out
    }
}

/// White balance from the grey patches, then the fit (see `fit`).
pub fn calibrate(input: &CalibrationInput) -> Result<Calibration, String> {
    let n = input.reference.len();
    if input.camera_rgb.len() != n || input.weights.len() != n || input.positions.len() != n {
        return Err("every patch needs a camera value, a weight and a position".into());
    }
    let white = fit::WHITE;
    let greys: Vec<(usize, [f64; 3])> = input
        .neutral_patches
        .iter()
        .filter(|&&i| input.weights[i] > 0.0)
        .filter_map(|&i| input.camera_rgb[i].map(|rgb| (i, rgb)))
        .collect();
    if greys.len() < 2 {
        return Err(format!("{} of the grey patches could be measured: the white balance needs at least 2", greys.len()));
    }
    let raw: Vec<[f64; 3]> = greys.iter().map(|g| g.1).collect();
    let ys: Vec<f64> = greys.iter().map(|g| delta_e::lab_to_xyz(input.reference[g.0], white)[1]).collect();
    let mut neutral = fit::neutral_from_greys(&raw, &ys).ok_or("the grey patches give no light in some channel")?;

    // The greys are not quite neutral (the 2014 chart's neutral 8 is a* −0.57,
    // b* 0.44): once a matrix is fitted, the camera RGB each grey's own
    // reference colour should give is known, and the neutral is measured
    // again against that instead of against grey. Two rounds settle it to
    // well under 0.01 %.
    let balanced = |neutral: [f64; 3]| -> Vec<FitPatch> {
        (0..n)
            .map(|i| match input.camera_rgb[i] {
                Some(rgb) => FitPatch { balanced: std::array::from_fn(|c| rgb[c] / neutral[c]), lab: input.reference[i], weight: input.weights[i].max(0.0), position: input.positions[i] },
                None => FitPatch { balanced: [0.0; 3], lab: input.reference[i], weight: 0.0, position: input.positions[i] },
            })
            .collect()
    };
    let mut patches = balanced(neutral);
    let mut linear = fit::fit_linear(&patches)?;
    let mut fitted = fit::refine(linear, &patches, input.metric, input.fit_light);
    for _ in 0..2 {
        let inv = crate::colorimetry::mat_inverse(&fitted.forward);
        let expected: Vec<[f64; 3]> = greys
            .iter()
            .map(|g| {
                let light = fitted.light(input.positions[g.0]);
                crate::colorimetry::mat_vec(&inv, &delta_e::lab_to_xyz(input.reference[g.0], white)).map(|v| v * light)
            })
            .collect();
        let Some(next) = fit::neutral_against(&raw, &expected) else { break };
        neutral = next;
        patches = balanced(neutral);
        linear = fit::fit_linear(&patches)?;
        fitted = fit::refine(linear, &patches, input.metric, input.fit_light);
    }
    let current = input.current_cam_to_srgb.map(|m| {
        let forward = fit::forward_from_cam_to_srgb(&m);
        ForwardFit { forward, scale: fit::best_scale(&forward, fitted.gradient, &patches, input.metric), gradient: fitted.gradient }
    });
    let error = |f: &ForwardFit, p: &FitPatch| {
        let (de2000, de76, lab) = fit::patch_error(f, p);
        PatchError { de2000, de76, lab }
    };
    let results = (0..n)
        .map(|i| {
            let p = &patches[i];
            let measured = input.camera_rgb[i].is_some();
            PatchResult {
                used: p.weight > 0.0,
                position: p.position,
                reference: p.lab,
                balanced: measured.then_some(p.balanced),
                linear: measured.then(|| error(&linear, p)),
                fitted: measured.then(|| error(&fitted, p)),
                current: if measured { current.as_ref().map(|c| error(c, p)) } else { None },
            }
        })
        .collect();
    Ok(Calibration { neutral, linear, fitted, current, patches: results, metric: input.metric })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn illuminants_parse_and_lie_on_the_daylight_locus() {
        assert_eq!(Illuminant::parse("D55").unwrap(), Illuminant::Standard(20));
        assert_eq!(Illuminant::parse("5600K").unwrap(), Illuminant::Daylight(5600.0));
        assert!(Illuminant::parse("tungsten").is_err());
        assert!(Illuminant::parse("3000k").is_err());
        // The CIE daylight locus at D50's, D55's and D65's temperatures
        // gives (to about 1e-4) the standard illuminants' chromaticities.
        for (code, kelvin) in [(23, 5003.0), (20, 5503.0), (21, 6504.0)] {
            let (x, y) = daylight_xy(kelvin);
            let (sx, sy) = Illuminant::Standard(code).xy();
            assert!((x - sx).abs() < 2e-4 && (y - sy).abs() < 2e-4, "{kelvin}: ({x}, {y}) vs ({sx}, {sy})");
        }
    }

    #[test]
    fn summaries() {
        let s = Summary::of([3.0, 1.0, 2.0, 10.0]).unwrap();
        assert_eq!((s.mean, s.median, s.max, s.count), (4.0, 2.5, 10.0, 4));
        assert!(Summary::of(std::iter::empty()).is_none());
    }
}
