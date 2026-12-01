//! One-dimensional curves: `curv` (identity, a gamma, or a table) and
//! `para` (the five parametric functions), ICC.1:2010 10.6 and 10.18. The
//! domain and the range are 0..1; values outside are clamped, as the
//! specification says a transform's stages are.

use super::read::{sig_text, Bytes};

/// The most entries a table curve may have: real profiles use up to 4096.
pub const MAX_CURVE_ENTRIES: usize = 65_536;

#[derive(Clone, Debug, PartialEq)]
pub enum Curve {
    Identity,
    Gamma(f64),
    /// Entries over 0..1, evenly spaced over the input.
    Table(Vec<f32>),
    /// A `para` function: its type (0 to 4) and up to seven parameters
    /// (g, a, b, c, d, e, f), the missing ones zero.
    Parametric { kind: u16, p: [f64; 7] },
}

impl Curve {
    /// A table of `entries` (each over `scale`) as a curve.
    pub(crate) fn table(values: Vec<f32>) -> Curve {
        Curve::Table(values)
    }

    pub fn eval(&self, x: f64) -> f64 {
        let x = clamp01(x);
        let y = match self {
            Curve::Identity => x,
            Curve::Gamma(g) => x.powf(*g),
            Curve::Table(t) => sample_table(t, x),
            Curve::Parametric { kind, p } => parametric(*kind, p, x),
        };
        clamp01(y)
    }

    /// The input that gives `y`, for a curve that only rises or only falls
    /// (bisection; a flat stretch gives its start). Used to undo a
    /// matrix/TRC profile's curves.
    pub fn invert(&self, y: f64) -> f64 {
        let y = clamp01(y);
        if let Curve::Identity = self {
            return y;
        }
        if let Curve::Gamma(g) = self {
            if *g > 0.0 {
                return y.powf(1.0 / g);
            }
        }
        if let Curve::Table(t) = self {
            if t.len() >= 2 {
                return invert_table(t, y);
            }
        }
        let rising = self.eval(1.0) >= self.eval(0.0);
        let (mut lo, mut hi) = (0.0f64, 1.0f64);
        for _ in 0..48 {
            let mid = 0.5 * (lo + hi);
            let v = self.eval(mid);
            if (v < y) == rising {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        0.5 * (lo + hi)
    }

    /// Reads a `curv` or `para` element at `at`, ending at or before `end`.
    /// Returns the curve and how many bytes it took (not yet padded to 4).
    pub(crate) fn parse(bytes: &Bytes, at: usize, end: usize) -> Result<(Curve, usize), String> {
        let sig = bytes.sig_at(at)?;
        match &sig {
            b"curv" => {
                let count = bytes.u32_at(at + 8)? as usize;
                if count > MAX_CURVE_ENTRIES {
                    return Err(format!("A curve in the profile has {count} entries; at most {MAX_CURVE_ENTRIES} are read."));
                }
                let len = 12 + count * 2;
                if at + len > end {
                    return Err("A curve in the profile runs past the end of its tag.".to_string());
                }
                let curve = match count {
                    0 => Curve::Identity,
                    1 => {
                        let g = bytes.u16_at(at + 12)? as f64 / 256.0;
                        if g <= 0.0 {
                            return Err("A curve in the profile has a gamma of 0.".to_string());
                        }
                        Curve::Gamma(g)
                    }
                    _ => {
                        let raw = bytes.slice(at + 12, count * 2)?;
                        Curve::table(raw.chunks_exact(2).map(|b| u16::from_be_bytes([b[0], b[1]]) as f32 / 65535.0).collect())
                    }
                };
                Ok((curve, len))
            }
            b"para" => {
                let kind = bytes.u16_at(at + 8)?;
                let n = match kind {
                    0 => 1,
                    1 => 3,
                    2 => 4,
                    3 => 5,
                    4 => 7,
                    _ => return Err(format!("A curve in the profile is of parametric type {kind}, which the ICC specification does not define.")),
                };
                let len = 12 + 4 * n;
                if at + len > end {
                    return Err("A curve in the profile runs past the end of its tag.".to_string());
                }
                let mut p = [0.0; 7];
                for (i, v) in p.iter_mut().take(n).enumerate() {
                    *v = bytes.s15_at(at + 12 + 4 * i)?;
                }
                if p[0] <= 0.0 {
                    return Err("A parametric curve in the profile has a gamma of 0 or less.".to_string());
                }
                Ok((Curve::Parametric { kind, p }, len))
            }
            _ => Err(format!("The profile has a curve of type '{}', which is not a curve type.", sig_text(sig))),
        }
    }
}

pub(crate) fn clamp01(x: f64) -> f64 {
    if x.is_nan() {
        0.0
    } else {
        x.clamp(0.0, 1.0)
    }
}

fn sample_table(t: &[f32], x: f64) -> f64 {
    match t.len() {
        0 => x,
        1 => t[0] as f64,
        n => {
            let pos = x * (n - 1) as f64;
            let i = (pos.floor() as usize).min(n - 2);
            let f = pos - i as f64;
            t[i] as f64 * (1.0 - f) + t[i + 1] as f64 * f
        }
    }
}

/// The exact inverse of a table's straight segments: the first segment
/// that reaches `y` (a binary search, so a table that only rises or only
/// falls is undone exactly; a flat run gives its start). `y` past the
/// table's ends gives the nearer end.
fn invert_table(t: &[f32], y: f64) -> f64 {
    let n = t.len();
    let rising = t[n - 1] >= t[0];
    let at = |i: usize| if rising { t[i] as f64 } else { -(t[i] as f64) };
    let y = if rising { y } else { -y };
    if y <= at(0) {
        return 0.0;
    }
    if y >= at(n - 1) {
        return 1.0;
    }
    // The last index whose value is below y: at(lo) < y <= at(lo + 1).
    let (mut lo, mut hi) = (0usize, n - 1);
    while hi - lo > 1 {
        let mid = (lo + hi) / 2;
        if at(mid) < y {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    let (a, b) = (at(lo), at(hi));
    let f = if b > a { (y - a) / (b - a) } else { 0.0 };
    (lo as f64 + f) / (n - 1) as f64
}

/// `(base)^g` with a base below 0 taken as 0 (a fractional power of a
/// negative number is not a number).
fn pow0(base: f64, g: f64) -> f64 {
    if base <= 0.0 {
        0.0
    } else {
        base.powf(g)
    }
}

/// ICC.1:2010 table 68.
fn parametric(kind: u16, p: &[f64; 7], x: f64) -> f64 {
    let [g, a, b, c, d, e, f] = *p;
    let y = match kind {
        0 => pow0(x, g),
        1 => {
            if a * x + b >= 0.0 {
                pow0(a * x + b, g)
            } else {
                0.0
            }
        }
        2 => {
            if a * x + b >= 0.0 {
                pow0(a * x + b, g) + c
            } else {
                c
            }
        }
        3 => {
            if x >= d {
                pow0(a * x + b, g)
            } else {
                c * x
            }
        }
        _ => {
            if x >= d {
                pow0(a * x + b, g) + e
            } else {
                c * x + f
            }
        }
    };
    if y.is_finite() {
        y
    } else {
        0.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_gamma_and_its_inverse_round_trip() {
        let c = Curve::Gamma(2.2);
        for i in 0..=20 {
            let x = i as f64 / 20.0;
            assert!((c.invert(c.eval(x)) - x).abs() < 1e-9);
        }
    }

    #[test]
    fn the_srgb_parametric_curve_matches_the_srgb_formula() {
        let c = Curve::Parametric { kind: 3, p: [2.4, 1.0 / 1.055, 0.055 / 1.055, 1.0 / 12.92, 0.04045, 0.0, 0.0] };
        for i in 0..=50 {
            let x = i as f64 / 50.0;
            let want = if x <= 0.04045 { x / 12.92 } else { ((x + 0.055) / 1.055).powf(2.4) };
            assert!((c.eval(x) - want).abs() < 1e-9, "{x}");
            assert!((c.invert(want) - x).abs() < 1e-9, "{x}");
        }
    }

    #[test]
    fn a_rising_table_inverts_exactly() {
        let t: Vec<f32> = (0..256).map(|i| (i as f32 / 255.0).powf(2.2)).collect();
        let c = Curve::Table(t);
        for i in 0..=40 {
            let x = i as f64 / 40.0;
            assert!((c.invert(c.eval(x)) - x).abs() < 1e-6, "{x}");
        }
    }

    #[test]
    fn a_falling_table_inverts() {
        let c = Curve::Table(vec![1.0, 0.75, 0.5, 0.0]);
        assert!((c.invert(c.eval(0.4)) - 0.4).abs() < 1e-9);
    }
}
