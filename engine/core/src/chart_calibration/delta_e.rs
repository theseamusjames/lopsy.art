//! CIE L*a*b* from XYZ and back, and colour differences: CIE ΔE*ab (1976)
//! and CIEDE2000.
//!
//! CIEDE2000 is written from CIE 142-2001 as Sharma, Wu and Dalal set it out
//! ("The CIEDE2000 color-difference formula: implementation notes,
//! supplementary test data, and mathematical observations", Color Research
//! and Application 30(1), 2005), and checked against that paper's test
//! pairs. [`de2000_terms`] gives the difference as three numbers whose
//! Euclidean length is ΔE00, so a least-squares solver can minimise it
//! smoothly (the formula's rotation term folded in by completing the square).

/// CIE δ = 6/29, the break point of the CIELAB function.
const DELTA: f64 = 6.0 / 29.0;

/// XYZ → CIE L*a*b* relative to `white` (XYZ of the reference white).
pub fn xyz_to_lab(xyz: [f64; 3], white: [f64; 3]) -> [f64; 3] {
    let f = |t: f64| if t > DELTA.powi(3) { t.cbrt() } else { t / (3.0 * DELTA * DELTA) + 4.0 / 29.0 };
    let (fx, fy, fz) = (f(xyz[0] / white[0]), f(xyz[1] / white[1]), f(xyz[2] / white[2]));
    [116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz)]
}

/// CIE L*a*b* relative to `white` → XYZ. The inverse of [`xyz_to_lab`].
pub fn lab_to_xyz(lab: [f64; 3], white: [f64; 3]) -> [f64; 3] {
    let fy = (lab[0] + 16.0) / 116.0;
    let fx = fy + lab[1] / 500.0;
    let fz = fy - lab[2] / 200.0;
    let inv = |f: f64| if f > DELTA { f * f * f } else { 3.0 * DELTA * DELTA * (f - 4.0 / 29.0) };
    [white[0] * inv(fx), white[1] * inv(fy), white[2] * inv(fz)]
}

/// CIE ΔE*ab (1976): the Euclidean distance in L*a*b*.
pub fn de76(a: [f64; 3], b: [f64; 3]) -> f64 {
    ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt()
}

/// The parametric weights of CIEDE2000 (`kL`, `kC`, `kH`); all 1 for the
/// reference conditions.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct De2000Weights {
    pub kl: f64,
    pub kc: f64,
    pub kh: f64,
}

impl Default for De2000Weights {
    fn default() -> Self {
        De2000Weights { kl: 1.0, kc: 1.0, kh: 1.0 }
    }
}

/// CIEDE2000 between two L*a*b* colours, reference conditions.
pub fn de2000(a: [f64; 3], b: [f64; 3]) -> f64 {
    let t = de2000_terms(a, b, De2000Weights::default());
    (t[0] * t[0] + t[1] * t[1] + t[2] * t[2]).sqrt()
}

/// CIEDE2000 as three terms whose Euclidean length is ΔE00: the lightness
/// term ΔL′/(kL·SL), and the chroma and hue terms with the rotation term
/// RT·(ΔC′/(kC·SC))·(ΔH′/(kH·SH)) folded in:
/// c² + h² + RT·c·h = (c + RT·h/2)² + (1 − RT²/4)·h², and |RT| ≤ 2.
pub fn de2000_terms(lab1: [f64; 3], lab2: [f64; 3], k: De2000Weights) -> [f64; 3] {
    let [l1, a1, b1] = lab1;
    let [l2, a2, b2] = lab2;
    let c1 = a1.hypot(b1);
    let c2 = a2.hypot(b2);
    let c_bar = (c1 + c2) / 2.0;
    let c7 = c_bar.powi(7);
    let g = 0.5 * (1.0 - (c7 / (c7 + 25f64.powi(7))).sqrt());
    let a1p = (1.0 + g) * a1;
    let a2p = (1.0 + g) * a2;
    let c1p = a1p.hypot(b1);
    let c2p = a2p.hypot(b2);
    let hue = |b: f64, ap: f64| {
        if b == 0.0 && ap == 0.0 {
            0.0
        } else {
            let h = b.atan2(ap).to_degrees();
            if h < 0.0 {
                h + 360.0
            } else {
                h
            }
        }
    };
    let h1p = hue(b1, a1p);
    let h2p = hue(b2, a2p);

    let dl = l2 - l1;
    let dc = c2p - c1p;
    let dh_angle = if c1p * c2p == 0.0 {
        0.0
    } else {
        let d = h2p - h1p;
        if d.abs() <= 180.0 {
            d
        } else if d > 180.0 {
            d - 360.0
        } else {
            d + 360.0
        }
    };
    let dh = 2.0 * (c1p * c2p).sqrt() * (dh_angle.to_radians() / 2.0).sin();

    let l_bar = (l1 + l2) / 2.0;
    let cp_bar = (c1p + c2p) / 2.0;
    let hp_bar = if c1p * c2p == 0.0 {
        h1p + h2p
    } else if (h1p - h2p).abs() <= 180.0 {
        (h1p + h2p) / 2.0
    } else if h1p + h2p < 360.0 {
        (h1p + h2p + 360.0) / 2.0
    } else {
        (h1p + h2p - 360.0) / 2.0
    };
    let cos = |deg: f64| deg.to_radians().cos();
    let t = 1.0 - 0.17 * cos(hp_bar - 30.0) + 0.24 * cos(2.0 * hp_bar) + 0.32 * cos(3.0 * hp_bar + 6.0) - 0.20 * cos(4.0 * hp_bar - 63.0);
    let d_theta = 30.0 * (-((hp_bar - 275.0) / 25.0).powi(2)).exp();
    let cp7 = cp_bar.powi(7);
    let rc = 2.0 * (cp7 / (cp7 + 25f64.powi(7))).sqrt();
    let sl = 1.0 + 0.015 * (l_bar - 50.0).powi(2) / (20.0 + (l_bar - 50.0).powi(2)).sqrt();
    let sc = 1.0 + 0.045 * cp_bar;
    let sh = 1.0 + 0.015 * cp_bar * t;
    let rt = -(2.0 * d_theta).to_radians().sin() * rc;

    let l_term = dl / (k.kl * sl);
    let c_term = dc / (k.kc * sc);
    let h_term = dh / (k.kh * sh);
    [l_term, c_term + rt * h_term / 2.0, (1.0 - rt * rt / 4.0).max(0.0).sqrt() * h_term]
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Sharma, Wu and Dalal (2005), table 1: the published test pairs and
    /// their ΔE00 to four places.
    const SHARMA: &[([f64; 3], [f64; 3], f64)] = &[
        ([50.0, 2.6772, -79.7751], [50.0, 0.0, -82.7485], 2.0425),
        ([50.0, 3.1571, -77.2803], [50.0, 0.0, -82.7485], 2.8615),
        ([50.0, 2.8361, -74.0200], [50.0, 0.0, -82.7485], 3.4412),
        ([50.0, -1.3802, -84.2814], [50.0, 0.0, -82.7485], 1.0000),
        ([50.0, -1.1848, -84.8006], [50.0, 0.0, -82.7485], 1.0000),
        ([50.0, -0.9009, -85.5211], [50.0, 0.0, -82.7485], 1.0000),
        ([50.0, 0.0, 0.0], [50.0, -1.0, 2.0], 2.3669),
        ([50.0, -1.0, 2.0], [50.0, 0.0, 0.0], 2.3669),
        ([50.0, 2.4900, -0.0010], [50.0, -2.4900, 0.0009], 7.1792),
        ([50.0, 2.4900, -0.0010], [50.0, -2.4900, 0.0010], 7.1792),
        ([50.0, 2.4900, -0.0010], [50.0, -2.4900, 0.0011], 7.2195),
        ([50.0, 2.4900, -0.0010], [50.0, -2.4900, 0.0012], 7.2195),
        ([50.0, -0.0010, 2.4900], [50.0, 0.0009, -2.4900], 4.8045),
        ([50.0, -0.0010, 2.4900], [50.0, 0.0010, -2.4900], 4.8045),
        ([50.0, -0.0010, 2.4900], [50.0, 0.0011, -2.4900], 4.7461),
        ([50.0, 2.5, 0.0], [50.0, 0.0, -2.5], 4.3065),
        ([50.0, 2.5, 0.0], [73.0, 25.0, -18.0], 27.1492),
        ([50.0, 2.5, 0.0], [61.0, -5.0, 29.0], 22.8977),
        ([50.0, 2.5, 0.0], [56.0, -27.0, -3.0], 31.9030),
        ([50.0, 2.5, 0.0], [58.0, 24.0, 15.0], 19.4535),
        ([50.0, 2.5, 0.0], [50.0, 3.1736, 0.5854], 1.0000),
        ([50.0, 2.5, 0.0], [50.0, 3.2972, 0.0], 1.0000),
        ([50.0, 2.5, 0.0], [50.0, 1.8634, 0.5757], 1.0000),
        ([50.0, 2.5, 0.0], [50.0, 3.2592, 0.3350], 1.0000),
        ([60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644),
        ([63.0109, -31.0961, -5.8663], [62.8187, -29.7946, -4.0864], 1.2630),
        ([61.2901, 3.7196, -5.3901], [61.4292, 2.2480, -4.9620], 1.8731),
        ([35.0831, -44.1164, 3.7933], [35.0232, -40.0716, 1.5901], 1.8645),
        ([22.7233, 20.0904, -46.6940], [23.0331, 14.9730, -42.5619], 2.0373),
        ([36.4612, 47.8580, 18.3852], [36.2715, 50.5065, 21.2231], 1.4146),
        ([90.8027, -2.0831, 1.4410], [91.1528, -1.6435, 0.0447], 1.4441),
        ([90.9257, -0.5406, -0.9208], [88.6381, -0.8985, -0.7239], 1.5381),
        ([6.7747, -0.2908, -2.4247], [5.8714, -0.0985, -2.2286], 0.6377),
        ([2.0776, 0.0795, -1.1350], [0.9033, -0.0636, -0.5514], 0.9082),
    ];

    #[test]
    fn de2000_matches_the_published_test_pairs() {
        for (i, (a, b, expected)) in SHARMA.iter().enumerate() {
            let got = de2000(*a, *b);
            assert!((got - expected).abs() < 5e-5, "pair {}: {got:.5} ≠ {expected}", i + 1);
            // Symmetric.
            assert!((de2000(*b, *a) - got).abs() < 1e-9, "pair {}", i + 1);
        }
    }

    #[test]
    fn the_lightness_weight_divides_the_lightness_term() {
        let (a, b) = ([40.0, 10.0, 5.0], [45.0, 10.0, 5.0]);
        let one = de2000_terms(a, b, De2000Weights::default());
        let two = de2000_terms(a, b, De2000Weights { kl: 2.0, ..Default::default() });
        assert!((one[0] - 2.0 * two[0]).abs() < 1e-12 && one[1].abs() < 1e-12 && one[2].abs() < 1e-12);
    }

    #[test]
    fn lab_round_trips_and_white_is_100() {
        let white = crate::colorimetry::PCS_D50;
        let lab = xyz_to_lab(white, white);
        assert!((lab[0] - 100.0).abs() < 1e-12 && lab[1].abs() < 1e-12 && lab[2].abs() < 1e-12);
        for lab in [[37.54, 14.37, 14.92], [5.0, -3.0, 2.0], [95.19, -1.03, 2.93], [28.37, 15.42, -49.8]] {
            let back = xyz_to_lab(lab_to_xyz(lab, white), white);
            assert!(de76(lab, back) < 1e-10, "{lab:?} → {back:?}");
        }
        assert!((de76([50.0, 0.0, 0.0], [53.0, 4.0, 0.0]) - 5.0).abs() < 1e-12);
    }
}
