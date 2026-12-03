//! The table-based transforms of ICC.1:2010: `mft1` (lut8Type, 10.10),
//! `mft2` (lut16Type, 10.11), `mAB ` (lutAToBType, 10.12) and `mBA `
//! (lutBToAType, 10.13), read into one form: a list of stages over values
//! normalized to 0..1, evaluated in order.

use super::curve::{clamp01, Curve};
use super::read::{sig_text, Bytes};

/// The most channels a table takes or gives here: three for the PCS and
/// RGB, four for CMYK.
pub const MAX_CHANNELS: usize = 4;
/// The most grid points on one side of a colour table (a u8 in the file).
pub const MAX_GRID_POINTS: usize = 255;
/// The most values one colour table may hold (4 Mi: 33⁴ × 3 is 3.6 Mi).
pub const MAX_CLUT_VALUES: usize = 1 << 22;
/// The most values all of a profile's colour tables may hold together
/// (8 Mi, 32 MiB as `f32`): a real printer profile's six tables and gamut
/// tag hold well under 1 Mi, and tags that share their bytes are read once.
pub const MAX_PROFILE_CLUT_VALUES: usize = 1 << 23;
/// The most entries of an `mft2` input or output table (the specification's limit).
pub const MAX_LUT16_ENTRIES: usize = 4096;

/// How a table's PCS side is encoded, which differs between the tag types.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Encoding {
    /// `mft1`: 8 bits.
    Lut8,
    /// `mft2`: 16 bits, Lab in the legacy encoding (L* 100 at 0xFF00).
    Lut16,
    /// `mAB ` and `mBA `: version 4's encoding.
    V4,
}

/// A multidimensional colour table: `grid[i]` points along input `i`, the
/// first input varying slowest, `outputs` values at each point.
#[derive(Clone, Debug)]
pub struct Clut {
    pub grid: Vec<usize>,
    pub outputs: usize,
    pub values: Vec<f32>,
}

impl Clut {
    /// Multilinear interpolation of the table at `x` (0..1 each).
    pub fn eval(&self, x: &[f64]) -> [f64; MAX_CHANNELS] {
        let dims = self.grid.len();
        let mut base = [0usize; MAX_CHANNELS];
        let mut frac = [0.0f64; MAX_CHANNELS];
        for d in 0..dims {
            let n = self.grid[d];
            let pos = clamp01(x[d]) * (n - 1) as f64;
            let i = (pos.floor() as usize).min(n - 2);
            base[d] = i;
            frac[d] = pos - i as f64;
        }
        let mut out = [0.0f64; MAX_CHANNELS];
        for corner in 0..(1usize << dims) {
            let mut weight = 1.0;
            let mut index = 0usize;
            for d in 0..dims {
                let up = (corner >> (dims - 1 - d)) & 1;
                weight *= if up == 1 { frac[d] } else { 1.0 - frac[d] };
                index = index * self.grid[d] + base[d] + up;
            }
            if weight == 0.0 {
                continue;
            }
            let at = index * self.outputs;
            for (o, v) in out.iter_mut().take(self.outputs).enumerate() {
                *v += weight * self.values[at + o] as f64;
            }
        }
        out
    }
}

#[derive(Clone, Debug)]
pub enum Stage {
    Curves(Vec<Curve>),
    /// Row-major 3 × 3 and an offset (zero where the tag has none).
    Matrix([f64; 9], [f64; 3]),
    Clut(Clut),
}

/// A table-based transform: `inputs` values in, `outputs` out, each 0..1.
#[derive(Clone, Debug)]
pub struct Lut {
    pub inputs: usize,
    pub outputs: usize,
    pub encoding: Encoding,
    pub stages: Vec<Stage>,
}

impl Lut {
    pub fn eval(&self, input: &[f64]) -> [f64; MAX_CHANNELS] {
        let mut v = [0.0f64; MAX_CHANNELS];
        for (o, i) in v.iter_mut().zip(input.iter()).take(self.inputs) {
            *o = clamp01(*i);
        }
        for stage in &self.stages {
            match stage {
                Stage::Curves(curves) => {
                    for (x, c) in v.iter_mut().zip(curves.iter()) {
                        *x = c.eval(*x);
                    }
                }
                Stage::Matrix(m, off) => {
                    let [a, b, c] = [v[0], v[1], v[2]];
                    for r in 0..3 {
                        v[r] = clamp01(m[3 * r] * a + m[3 * r + 1] * b + m[3 * r + 2] * c + off[r]);
                    }
                }
                Stage::Clut(clut) => {
                    let out = clut.eval(&v[..clut.grid.len()]);
                    v = out.map(clamp01);
                }
            }
        }
        v
    }

    /// Reads a table tag at `at` of `size` bytes, which must take `inputs`
    /// values and give `outputs`. `name` names the tag in a sentence.
    /// `budget` is what is left of the profile's [`MAX_PROFILE_CLUT_VALUES`];
    /// this table's colour values are taken from it before they are read.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn parse(bytes: &Bytes, at: usize, size: usize, inputs: usize, outputs: usize, is_pcs_input: bool, name: &str, budget: &mut usize) -> Result<Lut, String> {
        let end = at.checked_add(size).filter(|&e| e <= bytes.len()).ok_or_else(|| format!("The profile's {name} runs past its end."))?;
        let sig = bytes.sig_at(at)?;
        let lut = match &sig {
            b"mft1" => parse_lut8_16(bytes, at, end, false, is_pcs_input, name, budget)?,
            b"mft2" => parse_lut8_16(bytes, at, end, true, is_pcs_input, name, budget)?,
            b"mAB " if !is_pcs_input => parse_v4(bytes, at, end, true, name, budget)?,
            b"mBA " if is_pcs_input => parse_v4(bytes, at, end, false, name, budget)?,
            _ => return Err(format!("The profile's {name} is of type '{}', which does not belong there.", sig_text(sig))),
        };
        if lut.inputs != inputs || lut.outputs != outputs {
            return Err(format!(
                "The profile's {name} takes {} channels and gives {}, where the profile needs {inputs} and {outputs}.",
                lut.inputs, lut.outputs
            ));
        }
        Ok(lut)
    }
}

fn channels(n: u8, name: &str) -> Result<usize, String> {
    let n = n as usize;
    if n == 0 || n > MAX_CHANNELS {
        return Err(format!("The profile's {name} has {n} channels; between 1 and {MAX_CHANNELS} are read."));
    }
    Ok(n)
}

/// A colour table's size checked before anything is allocated from it,
/// and taken from the profile's `budget`.
fn clut_len(grid: &[usize], outputs: usize, name: &str, budget: &mut usize) -> Result<usize, String> {
    let mut count = outputs;
    for &g in grid {
        if !(2..=MAX_GRID_POINTS).contains(&g) {
            return Err(format!("The profile's {name} has a colour table with {g} points on a side; between 2 and {MAX_GRID_POINTS} are read."));
        }
        count = count.checked_mul(g).filter(|&c| c <= MAX_CLUT_VALUES).ok_or_else(|| {
            format!("The profile's {name} has a colour table larger than the {MAX_CLUT_VALUES} values this reads.")
        })?;
    }
    *budget = budget.checked_sub(count).ok_or_else(|| {
        format!("The profile's colour tables, with its {name}, hold more than the {MAX_PROFILE_CLUT_VALUES} values this reads in all.")
    })?;
    Ok(count)
}

fn read_values(bytes: &Bytes, at: usize, count: usize, wide: bool, end: usize, name: &str) -> Result<Vec<f32>, String> {
    let len = count.checked_mul(if wide { 2 } else { 1 }).ok_or_else(|| format!("The profile's {name} is too large."))?;
    if at.checked_add(len).is_none_or(|e| e > end) {
        return Err(format!("The profile's {name} ends before its tables do."));
    }
    let raw = bytes.slice(at, len)?;
    let mut out = Vec::new();
    out.try_reserve_exact(count).map_err(|_| format!("There is not enough memory for the profile's {name}."))?;
    if wide {
        out.extend(raw.chunks_exact(2).map(|b| u16::from_be_bytes([b[0], b[1]]) as f32 / 65535.0));
    } else {
        out.extend(raw.iter().map(|&b| b as f32 / 255.0));
    }
    Ok(out)
}

fn parse_lut8_16(bytes: &Bytes, at: usize, end: usize, wide: bool, is_pcs_input: bool, name: &str, budget: &mut usize) -> Result<Lut, String> {
    let inputs = channels(bytes.u8_at(at + 8)?, name)?;
    let outputs = channels(bytes.u8_at(at + 9)?, name)?;
    let points = bytes.u8_at(at + 10)? as usize;
    let mut m = [0.0; 9];
    for (i, v) in m.iter_mut().enumerate() {
        *v = bytes.s15_at(at + 12 + 4 * i)?;
    }
    let (in_entries, out_entries, mut pos) = if wide {
        let n_in = bytes.u16_at(at + 48)? as usize;
        let n_out = bytes.u16_at(at + 50)? as usize;
        for n in [n_in, n_out] {
            if !(2..=MAX_LUT16_ENTRIES).contains(&n) {
                return Err(format!("The profile's {name} has curves of {n} entries; between 2 and {MAX_LUT16_ENTRIES} are allowed."));
            }
        }
        (n_in, n_out, at + 52)
    } else {
        (256, 256, at + 48)
    };
    let mut stages = Vec::new();
    // The matrix applies only to a PCS in XYZ (lut8Type and lut16Type, ICC.1:2010 10.10).
    let is_identity = m == [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];
    if is_pcs_input && inputs == 3 && !is_identity {
        stages.push(Stage::Matrix(m, [0.0; 3]));
    }
    let mut curves = Vec::with_capacity(inputs);
    for _ in 0..inputs {
        curves.push(Curve::table(read_values(bytes, pos, in_entries, wide, end, name)?));
        pos += in_entries * if wide { 2 } else { 1 };
    }
    stages.push(Stage::Curves(curves));
    let grid = vec![points; inputs];
    let count = clut_len(&grid, outputs, name, budget)?;
    let values = read_values(bytes, pos, count, wide, end, name)?;
    pos += count * if wide { 2 } else { 1 };
    stages.push(Stage::Clut(Clut { grid, outputs, values }));
    let mut curves = Vec::with_capacity(outputs);
    for _ in 0..outputs {
        curves.push(Curve::table(read_values(bytes, pos, out_entries, wide, end, name)?));
        pos += out_entries * if wide { 2 } else { 1 };
    }
    stages.push(Stage::Curves(curves));
    Ok(Lut { inputs, outputs, encoding: if wide { Encoding::Lut16 } else { Encoding::Lut8 }, stages })
}

/// `n` curves from `offset` (relative to the tag), each padded to 4 bytes.
fn read_curves(bytes: &Bytes, tag: usize, offset: usize, n: usize, end: usize, name: &str) -> Result<Vec<Curve>, String> {
    let mut pos = tag.checked_add(offset).ok_or_else(|| format!("The profile's {name} has an offset too large to be real."))?;
    let mut out = Vec::with_capacity(n);
    for _ in 0..n {
        if pos >= end {
            return Err(format!("The profile's {name} ends before its curves do."));
        }
        let (curve, len) = Curve::parse(bytes, pos, end).map_err(|e| format!("{e} (in the {name})"))?;
        out.push(curve);
        pos += (len + 3) & !3;
    }
    Ok(out)
}

/// `mAB ` (`a_to_b`) or `mBA `. The order is A, CLUT, M, matrix, B for the
/// first and B, matrix, M, CLUT, A for the second (ICC.1:2010 10.12, 10.13).
fn parse_v4(bytes: &Bytes, at: usize, end: usize, a_to_b: bool, name: &str, budget: &mut usize) -> Result<Lut, String> {
    let inputs = channels(bytes.u8_at(at + 8)?, name)?;
    let outputs = channels(bytes.u8_at(at + 9)?, name)?;
    let off = |i: usize| -> Result<usize, String> { Ok(bytes.u32_at(at + 12 + 4 * i)? as usize) };
    let (b_off, matrix_off, m_curves_off, clut_off, a_off) = (off(0)?, off(1)?, off(2)?, off(3)?, off(4)?);
    // The channels on each side of the CLUT: A is on the device side.
    let (a_channels, b_channels) = if a_to_b { (inputs, outputs) } else { (outputs, inputs) };
    if b_off == 0 {
        return Err(format!("The profile's {name} has no B curves, which every such table must have."));
    }
    let b = read_curves(bytes, at, b_off, b_channels, end, name)?;
    let matrix = if matrix_off != 0 {
        if b_channels != 3 {
            return Err(format!("The profile's {name} has a matrix on {b_channels} channels; a matrix needs 3."));
        }
        let p = at.checked_add(matrix_off).ok_or_else(|| format!("The profile's {name} has an offset too large to be real."))?;
        if p.checked_add(48).is_none_or(|e| e > end) {
            return Err(format!("The profile's {name} ends before its matrix does."));
        }
        let mut m = [0.0; 9];
        let mut o = [0.0; 3];
        for (i, v) in m.iter_mut().enumerate() {
            *v = bytes.s15_at(p + 4 * i)?;
        }
        for (i, v) in o.iter_mut().enumerate() {
            *v = bytes.s15_at(p + 36 + 4 * i)?;
        }
        Some(Stage::Matrix(m, o))
    } else {
        None
    };
    let m = if m_curves_off != 0 { Some(read_curves(bytes, at, m_curves_off, b_channels, end, name)?) } else { None };
    if matrix.is_some() != m.is_some() {
        return Err(format!("The profile's {name} has a matrix without its M curves, or M curves without the matrix."));
    }
    let clut = if clut_off != 0 {
        let p = at.checked_add(clut_off).ok_or_else(|| format!("The profile's {name} has an offset too large to be real."))?;
        // The table's inputs are the tag's inputs either way: A's from A to B, B's from B to A.
        let (clut_in, clut_out) = (inputs, outputs);
        let mut grid = Vec::with_capacity(clut_in);
        for i in 0..clut_in {
            grid.push(bytes.u8_at(p + i)? as usize);
        }
        let precision = bytes.u8_at(p + 16)?;
        let wide = match precision {
            1 => false,
            2 => true,
            _ => return Err(format!("The profile's {name} has a colour table of precision {precision}; it must be 1 or 2 bytes.")),
        };
        let count = clut_len(&grid, clut_out, name, budget)?;
        let values = read_values(bytes, p + 20, count, wide, end, name)?;
        Some(Clut { grid, outputs: clut_out, values })
    } else {
        None
    };
    let a = if a_off != 0 { Some(read_curves(bytes, at, a_off, a_channels, end, name)?) } else { None };
    if clut.is_some() != a.is_some() {
        return Err(format!("The profile's {name} has a colour table without its A curves, or A curves without a colour table."));
    }
    if clut.is_none() && inputs != outputs {
        return Err(format!("The profile's {name} changes {inputs} channels into {outputs} with no colour table."));
    }
    let mut stages = Vec::new();
    if a_to_b {
        if let Some(a) = a {
            stages.push(Stage::Curves(a));
        }
        if let Some(c) = clut {
            stages.push(Stage::Clut(c));
        }
        if let Some(m) = m {
            stages.push(Stage::Curves(m));
        }
        if let Some(mx) = matrix {
            stages.push(mx);
        }
        stages.push(Stage::Curves(b));
    } else {
        stages.push(Stage::Curves(b));
        if let Some(mx) = matrix {
            stages.push(mx);
        }
        if let Some(m) = m {
            stages.push(Stage::Curves(m));
        }
        if let Some(c) = clut {
            stages.push(Stage::Clut(c));
        }
        if let Some(a) = a {
            stages.push(Stage::Curves(a));
        }
    }
    Ok(Lut { inputs, outputs, encoding: Encoding::V4, stages })
}
