//! The 24 patches of the ColorChecker Classic and their published reference
//! values, CIE L*a*b* under D50 (2° observer).
//!
//! Both sets are X-Rite's own, from "New color specifications for
//! ColorChecker SG and Classic Charts" (X-Rite, 2016): the chart was
//! reformulated in November 2014, and X-Rite published the values of both
//! editions. Checked, value for value, against the same tables as the
//! colour-science project (BSD-3-Clause) carries them
//! (`colour.characterisation.datasets.colour_checkers`,
//! `DATA_COLORCHECKER24_{BEFORE,AFTER}_NOV2014_CIE_LAB`), which cites
//! X-Rite (2016) as their source. Measured values are facts, not code.
//!
//! The values are relative to the ICC D50 white: a Lab value here is turned
//! into XYZ with `colorimetry::PCS_D50` as the white.

/// Patch names in the chart's reading order: left to right, top row first,
/// with the dark skin patch at the top left and the white patch at the
/// bottom left, as the chart is printed.
pub const PATCH_NAMES: [&str; 24] = [
    "dark skin",
    "light skin",
    "blue sky",
    "foliage",
    "blue flower",
    "bluish green",
    "orange",
    "purplish blue",
    "moderate red",
    "purple",
    "yellow green",
    "orange yellow",
    "blue",
    "green",
    "red",
    "yellow",
    "magenta",
    "cyan",
    "white 9.5",
    "neutral 8",
    "neutral 6.5",
    "neutral 5",
    "neutral 3.5",
    "black 2",
];

/// The chart's columns and rows.
pub const COLUMNS: usize = 6;
pub const ROWS: usize = 4;

/// The grey patches whose reference colour is near neutral (a* and b*
/// within 0.8 after 2014, within 1.3 before), by index: neutral 8, 6.5, 5
/// and 3.5. The white
/// patch (b* 2.93 after 2014) is left out: it is visibly warmer than
/// neutral and the first patch to clip. Black is left out: flare lifts it.
pub const NEUTRAL_PATCHES: [usize; 4] = [19, 20, 21, 22];

/// Where patch `i` is on the chart, its column and row scaled to −1..1
/// (left to right, top to bottom as printed): what the light's gradient
/// in the fit is measured along.
pub fn chart_position(i: usize) -> [f64; 2] {
    let half_c = (COLUMNS - 1) as f64 / 2.0;
    let half_r = (ROWS - 1) as f64 / 2.0;
    [((i % COLUMNS) as f64 - half_c) / half_c, ((i / COLUMNS) as f64 - half_r) / half_r]
}

/// The whole grey row, white to black, by index.
pub const GREY_ROW: [usize; 6] = [18, 19, 20, 21, 22, 23];

/// A chart edition's reference values.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ChartReference {
    /// A short id for the command line (`--chart`).
    pub id: &'static str,
    pub description: &'static str,
    /// CIE L*a*b* (D50) of each patch, in [`PATCH_NAMES`] order.
    pub lab: [[f64; 3]; 24],
}

/// ColorChecker Classic made after November 2014 (X-Rite, 2016).
pub const COLORCHECKER_2014: ChartReference = ChartReference {
    id: "classic-2014",
    description: "ColorChecker Classic, edition after November 2014: X-Rite's published L*a*b* (D50) values (X-Rite 2016)",
    lab: [
        [37.54, 14.37, 14.92],
        [64.66, 19.27, 17.5],
        [49.32, -3.82, -22.54],
        [43.46, -12.74, 22.72],
        [54.94, 9.61, -24.79],
        [70.48, -32.26, -0.37],
        [62.73, 35.83, 56.5],
        [39.43, 10.75, -45.17],
        [50.57, 48.64, 16.67],
        [30.1, 22.54, -20.87],
        [71.77, -24.13, 58.19],
        [71.51, 18.24, 67.37],
        [28.37, 15.42, -49.8],
        [54.38, -39.72, 32.27],
        [42.43, 51.05, 28.62],
        [81.8, 2.67, 80.41],
        [50.63, 51.28, -14.12],
        [49.57, -29.71, -28.32],
        [95.19, -1.03, 2.93],
        [81.29, -0.57, 0.44],
        [66.89, -0.75, -0.06],
        [50.76, -0.13, 0.14],
        [35.63, -0.46, -0.48],
        [20.64, 0.07, -0.46],
    ],
};

/// ColorChecker Classic made before November 2014 (X-Rite, 2016; these
/// round to the "ColorChecker 2005" values).
pub const COLORCHECKER_2005: ChartReference = ChartReference {
    id: "classic-2005",
    description: "ColorChecker Classic, edition before November 2014: X-Rite's published L*a*b* (D50) values (X-Rite 2016)",
    lab: [
        [37.986, 13.555, 14.059],
        [65.711, 18.13, 17.81],
        [49.927, -4.88, -21.905],
        [43.139, -13.095, 21.905],
        [55.112, 8.844, -25.399],
        [70.719, -33.397, -0.199],
        [62.661, 36.067, 57.096],
        [40.02, 10.41, -45.964],
        [51.124, 48.239, 16.248],
        [30.325, 22.976, -21.587],
        [72.532, -23.709, 57.255],
        [71.941, 19.363, 67.857],
        [28.778, 14.179, -50.297],
        [55.261, -38.342, 31.37],
        [42.101, 53.378, 28.19],
        [81.733, 4.039, 79.819],
        [51.935, 49.986, -14.574],
        [51.038, -28.631, -28.638],
        [96.539, -0.425, 1.186],
        [81.257, -0.638, -0.335],
        [66.766, -0.734, -0.504],
        [50.867, -0.153, -0.27],
        [35.656, -0.421, -1.231],
        [20.461, -0.079, -0.973],
    ],
};

/// The editions by their command-line id.
pub fn chart_by_id(id: &str) -> Option<&'static ChartReference> {
    [&COLORCHECKER_2014, &COLORCHECKER_2005].into_iter().find(|c| c.id == id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_neutral_patches_are_neutral_in_both_editions() {
        for chart in [&COLORCHECKER_2014, &COLORCHECKER_2005] {
            for &i in &NEUTRAL_PATCHES {
                let [_, a, b] = chart.lab[i];
                assert!(a.abs() < 1.3 && b.abs() < 1.3, "{} {}: {a} {b}", chart.id, PATCH_NAMES[i]);
            }
            // The grey row darkens left to right.
            for pair in GREY_ROW.windows(2) {
                assert!(chart.lab[pair[0]][0] > chart.lab[pair[1]][0]);
            }
        }
        assert_eq!(chart_by_id("classic-2014"), Some(&COLORCHECKER_2014));
        // How far apart the editions are (docs/camera-calibration.md).
        let d: Vec<f64> = (0..24).map(|i| super::super::delta_e::de2000(COLORCHECKER_2014.lab[i], COLORCHECKER_2005.lab[i])).collect();
        let mean = d.iter().sum::<f64>() / 24.0;
        let (max, at) = d.iter().enumerate().fold((0.0, 0), |m, (i, &v)| if v > m.0 { (v, i) } else { m });
        assert!((mean - 0.85).abs() < 0.005 && (max - 1.95).abs() < 0.005 && at == 18, "{mean} {max} {at}");
        assert_eq!(chart_by_id("passport"), None);
    }
}
