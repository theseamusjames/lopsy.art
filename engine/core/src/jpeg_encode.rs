//! A baseline JPEG encoder for one purpose: a gain map's RGB picture with
//! no chroma subsampling (4:4:4).
//!
//! A browser's canvas encodes a JPEG with its colour at half resolution
//! (4:2:0) at every quality below 1 (Chromium and WebKit; Firefox writes
//! 4:4:4), and at quality 1 with quantisation so fine that a gain map grows
//! tenfold. A gain map's channels are gains, not a colour: where a red
//! bridge tower meets a blue sky its three channels change by different
//! amounts, and at half resolution the reader applied the sky's gains to the
//! tower's edge and the tower's to the sky's, a fringe of up to a third of
//! a channel's value two to four pixels wide (measured on a real photo in
//! macOS and Chromium). This encoder keeps the three channels at the map's
//! own resolution.
//!
//! Written from ITU-T T.81 (the JPEG standard): the JFIF colour conversion,
//! the 8×8 DCT, quantisation by the example tables of its Annex K (K.1 and
//! K.2) scaled by the usual quality scale (50 is the tables as they are, 100
//! all ones), and Huffman tables made for each picture from its own
//! symbols by Annex K.2's procedure, limited to 16 bits. One interleaved
//! scan, every component sampled 1×1, baseline (SOF0), with a JFIF APP0.

/// The JPEG standard's example luminance quantisation table (Annex K,
/// Table K.1), in natural (row-major) order.
const LUMA_TABLE: [u16; 64] = [
    16, 11, 10, 16, 24, 40, 51, 61, //
    12, 12, 14, 19, 26, 58, 60, 55, //
    14, 13, 16, 24, 40, 57, 69, 56, //
    14, 17, 22, 29, 51, 87, 80, 62, //
    18, 22, 37, 56, 68, 109, 103, 77, //
    24, 35, 55, 64, 81, 104, 113, 92, //
    49, 64, 78, 87, 103, 121, 120, 101, //
    72, 92, 95, 98, 112, 100, 103, 99,
];

/// The example chrominance table (Annex K, Table K.2).
const CHROMA_TABLE: [u16; 64] = [
    17, 18, 24, 47, 99, 99, 99, 99, //
    18, 21, 26, 66, 99, 99, 99, 99, //
    24, 26, 56, 99, 99, 99, 99, 99, //
    47, 66, 99, 99, 99, 99, 99, 99, //
    99, 99, 99, 99, 99, 99, 99, 99, //
    99, 99, 99, 99, 99, 99, 99, 99, //
    99, 99, 99, 99, 99, 99, 99, 99, //
    99, 99, 99, 99, 99, 99, 99, 99,
];

/// The zig-zag order: `ZIGZAG[k]` is the natural index of the k-th
/// coefficient (T.81, Figure A.6).
const ZIGZAG: [usize; 64] = [
    0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29,
    22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

/// A table scaled to `quality` (1 to 100): 50 is the table, below it
/// coarser, above it finer, 100 all ones.
fn scaled(table: &[u16; 64], quality: u8) -> [u16; 64] {
    let q = u32::from(quality.clamp(1, 100));
    let scale = if q < 50 { 5000 / q } else { 200 - 2 * q };
    table.map(|v| ((u32::from(v) * scale + 50) / 100).clamp(1, 255) as u16)
}

/// The 8×8 forward DCT of T.81 A.3.3 on level-shifted samples, separable:
/// rows, then columns.
struct Dct {
    /// `cos[u][x]` = C(u)/2 · cos((2x + 1)uπ/16).
    cos: [[f32; 8]; 8],
}

impl Dct {
    fn new() -> Self {
        let mut cos = [[0f32; 8]; 8];
        for (u, row) in cos.iter_mut().enumerate() {
            let c = if u == 0 { std::f64::consts::FRAC_1_SQRT_2 } else { 1.0 };
            for (x, v) in row.iter_mut().enumerate() {
                *v = (0.5 * c * ((2 * x + 1) as f64 * u as f64 * std::f64::consts::PI / 16.0).cos()) as f32;
            }
        }
        Self { cos }
    }

    fn forward(&self, block: &[f32; 64]) -> [f32; 64] {
        let mut rows = [0f32; 64];
        for y in 0..8 {
            for u in 0..8 {
                rows[y * 8 + u] = (0..8).map(|x| self.cos[u][x] * block[y * 8 + x]).sum();
            }
        }
        let mut out = [0f32; 64];
        for u in 0..8 {
            for v in 0..8 {
                out[v * 8 + u] = (0..8).map(|y| self.cos[v][y] * rows[y * 8 + u]).sum();
            }
        }
        out
    }
}

/// The number of bits a coefficient's magnitude needs (its category).
fn category(v: i32) -> u8 {
    (32 - v.unsigned_abs().leading_zeros()) as u8
}

/// A value's extra bits as T.81 F.1.2.1 writes them: the value itself if
/// positive, else its one's complement in `size` bits.
fn extra_bits(v: i32, size: u8) -> u32 {
    if v >= 0 {
        v as u32
    } else {
        (v - 1) as u32 & ((1u32 << size) - 1)
    }
}

/// A Huffman table: BITS (codes of each length 1 to 16), HUFFVAL, and the
/// code and length of each symbol.
struct Huffman {
    bits: [u8; 16],
    values: Vec<u8>,
    code: [u16; 256],
    size: [u8; 256],
}

impl Huffman {
    /// The table for symbols counted in `freq`, by T.81 Annex K.2: code
    /// sizes from merging the two least frequent, a reserved symbol so that
    /// no code is all ones, lengths limited to 16, codes assigned in order
    /// of length and then of symbol (Annex C).
    fn from_counts(freq: &[u32; 256]) -> Self {
        let mut f: Vec<u64> = freq.iter().map(|&v| u64::from(v)).collect();
        f.push(1); // The reserved symbol, 256.
        let mut codesize = [0u32; 257];
        let mut others = [-1i32; 257];
        loop {
            // The least frequent (v1) and next least (v2); on a tie the larger symbol.
            let mut v1: i32 = -1;
            let mut v2: i32 = -1;
            for (i, &c) in f.iter().enumerate() {
                if c == 0 {
                    continue;
                }
                if v1 < 0 || c <= f[v1 as usize] {
                    v2 = v1;
                    v1 = i as i32;
                } else if v2 < 0 || c <= f[v2 as usize] {
                    v2 = i as i32;
                }
            }
            if v2 < 0 {
                break;
            }
            let (a, b) = (v1 as usize, v2 as usize);
            f[a] += f[b];
            f[b] = 0;
            let mut i = a;
            loop {
                codesize[i] += 1;
                if others[i] < 0 {
                    break;
                }
                i = others[i] as usize;
            }
            others[i] = b as i32;
            let mut j = b;
            loop {
                codesize[j] += 1;
                if others[j] < 0 {
                    break;
                }
                j = others[j] as usize;
            }
        }
        // BITS by length, up to 32 before the limit.
        let mut count = [0u32; 33];
        for &s in codesize.iter() {
            if s > 0 {
                count[s.min(32) as usize] += 1;
            }
        }
        // Lengths over 16 brought down (Annex K.3's Adjust_BITS).
        let mut i = 32;
        while i > 16 {
            while count[i] > 0 {
                let mut j = i - 2;
                while count[j] == 0 {
                    j -= 1;
                }
                count[i] -= 2;
                count[i - 1] += 1;
                count[j + 1] += 2;
                count[j] -= 1;
            }
            i -= 1;
        }
        // The reserved symbol takes one of the longest codes; drop it.
        let mut i = 16;
        while count[i] == 0 {
            i -= 1;
        }
        count[i] -= 1;
        let mut bits = [0u8; 16];
        for (l, b) in bits.iter_mut().enumerate() {
            *b = count[l + 1] as u8;
        }
        // HUFFVAL: the symbols by their code size from merging, then by value.
        let mut order: Vec<(u32, usize)> = (0..256).filter(|&s| freq[s] > 0).map(|s| (codesize[s], s)).collect();
        order.sort();
        let values: Vec<u8> = order.iter().map(|&(_, s)| s as u8).collect();
        // Codes, in that order, by the lengths BITS now gives (Annex C).
        let (mut code, mut size) = ([0u16; 256], [0u8; 256]);
        let mut next = 0u32;
        let mut k = 0;
        for l in 1..=16u8 {
            for _ in 0..bits[l as usize - 1] {
                let s = values[k] as usize;
                code[s] = next as u16;
                size[s] = l;
                next += 1;
                k += 1;
            }
            next <<= 1;
        }
        Self { bits, values, code, size }
    }

    fn segment(&self, class_and_id: u8) -> Vec<u8> {
        let mut payload = vec![class_and_id];
        payload.extend_from_slice(&self.bits);
        payload.extend_from_slice(&self.values);
        marker(0xC4, &payload)
    }
}

fn marker(code: u8, payload: &[u8]) -> Vec<u8> {
    let mut out = vec![0xFF, code];
    out.extend_from_slice(&((payload.len() + 2) as u16).to_be_bytes());
    out.extend_from_slice(payload);
    out
}

/// Bits into bytes, most significant first, a 0x00 after every 0xFF.
struct BitWriter {
    out: Vec<u8>,
    acc: u32,
    count: u8,
}

impl BitWriter {
    fn put(&mut self, bits: u32, size: u8) {
        for k in (0..size).rev() {
            self.acc = (self.acc << 1) | ((bits >> k) & 1);
            self.count += 1;
            if self.count == 8 {
                let byte = self.acc as u8;
                self.out.push(byte);
                if byte == 0xFF {
                    self.out.push(0);
                }
                self.acc = 0;
                self.count = 0;
            }
        }
    }

    /// Pads the last byte with ones (T.81 F.1.2.3).
    fn finish(mut self) -> Vec<u8> {
        if self.count > 0 {
            let pad = 8 - self.count;
            self.put((1 << pad) - 1, pad);
        }
        self.out
    }
}

/// One symbol of a block's coding: the Huffman symbol and its extra bits.
#[derive(Clone, Copy)]
struct Symbol {
    ac: bool,
    symbol: u8,
    bits: u32,
    size: u8,
}

/// Every 8×8 block of the picture, in scan order (one block of Y, Cb and
/// Cr each per MCU), quantised and in zig-zag order, passed to `each` with
/// its component (0 Y, 1 Cb, 2 Cr). Edge blocks repeat the last row and
/// column.
fn for_each_block(rgb: &[u8], w: usize, h: usize, tables: &[[u16; 64]; 2], dct: &Dct, mut each: impl FnMut(usize, &[i32; 64])) {
    let to_ycc = |p: &[u8]| -> [f32; 3] {
        let (r, g, b) = (f32::from(p[0]), f32::from(p[1]), f32::from(p[2]));
        [
            0.299 * r + 0.587 * g + 0.114 * b,
            -0.168_736 * r - 0.331_264 * g + 0.5 * b + 128.0,
            0.5 * r - 0.418_688 * g - 0.081_312 * b + 128.0,
        ]
    };
    for by in (0..h).step_by(8) {
        for bx in (0..w).step_by(8) {
            let mut blocks = [[0f32; 64]; 3];
            for y in 0..8 {
                let sy = (by + y).min(h - 1);
                for x in 0..8 {
                    let sx = (bx + x).min(w - 1);
                    let i = (sy * w + sx) * 3;
                    let ycc = to_ycc(&rgb[i..i + 3]);
                    for c in 0..3 {
                        blocks[c][y * 8 + x] = ycc[c] - 128.0;
                    }
                }
            }
            for (c, block) in blocks.iter().enumerate() {
                let coeffs = dct.forward(block);
                let table = &tables[c.min(1)];
                let mut q = [0i32; 64];
                for (k, &n) in ZIGZAG.iter().enumerate() {
                    q[k] = (coeffs[n] / f32::from(table[n])).round() as i32;
                }
                each(c, &q);
            }
        }
    }
}

/// The symbols of one quantised block, its DC as a difference from `prev`.
fn block_symbols(q: &[i32; 64], prev: i32, out: &mut Vec<Symbol>) {
    let diff = q[0] - prev;
    let size = category(diff);
    out.push(Symbol { ac: false, symbol: size, bits: extra_bits(diff, size), size });
    let mut run = 0u8;
    for &v in &q[1..] {
        if v == 0 {
            run += 1;
            continue;
        }
        while run >= 16 {
            out.push(Symbol { ac: true, symbol: 0xF0, bits: 0, size: 0 });
            run -= 16;
        }
        let size = category(v);
        out.push(Symbol { ac: true, symbol: (run << 4) | size, bits: extra_bits(v, size), size });
        run = 0;
    }
    if run > 0 {
        out.push(Symbol { ac: true, symbol: 0x00, bits: 0, size: 0 });
    }
}

/// `rgb` (three bytes a pixel, rows from the top) as a baseline JPEG with
/// every component at full resolution, at `quality` 1 to 100.
pub fn encode_rgb_444(rgb: &[u8], width: u32, height: u32, quality: u8) -> Result<Vec<u8>, String> {
    if width == 0 || height == 0 || width > 65_535 || height > 65_535 {
        return Err(format!("A JPEG is 1 to 65535 pixels a side, not {width}x{height}"));
    }
    let (w, h) = (width as usize, height as usize);
    if rgb.len() != w * h * 3 {
        return Err(format!("expected {} bytes of RGB for {width}x{height}, got {}", w * h * 3, rgb.len()));
    }
    let tables = [scaled(&LUMA_TABLE, quality), scaled(&CHROMA_TABLE, quality)];
    let dct = Dct::new();

    // Pass 1: the symbols' counts for the four tables (DC and AC, luminance
    // and chrominance).
    let mut freq = [[0u32; 256]; 4];
    let mut prev = [0i32; 3];
    let mut symbols = Vec::with_capacity(64);
    for_each_block(rgb, w, h, &tables, &dct, |c, q| {
        symbols.clear();
        block_symbols(q, prev[c], &mut symbols);
        prev[c] = q[0];
        for s in &symbols {
            freq[usize::from(s.ac) * 2 + c.min(1)][usize::from(s.symbol)] += 1;
        }
    });
    let huff: Vec<Huffman> = freq.iter().map(Huffman::from_counts).collect();

    // Pass 2: the same blocks, coded.
    let mut writer = BitWriter { out: Vec::with_capacity(w * h / 2), acc: 0, count: 0 };
    let mut prev = [0i32; 3];
    for_each_block(rgb, w, h, &tables, &dct, |c, q| {
        symbols.clear();
        block_symbols(q, prev[c], &mut symbols);
        prev[c] = q[0];
        for s in &symbols {
            let t = &huff[usize::from(s.ac) * 2 + c.min(1)];
            let sym = usize::from(s.symbol);
            writer.put(u32::from(t.code[sym]), t.size[sym]);
            if s.size > 0 {
                writer.put(s.bits, s.size);
            }
        }
    });
    let scan = writer.finish();

    let mut out = vec![0xFF, 0xD8];
    // JFIF 1.01, no density units, aspect 1:1, no thumbnail.
    out.extend(marker(0xE0, &[b'J', b'F', b'I', b'F', 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]));
    let mut dqt = Vec::with_capacity(130);
    for (id, table) in tables.iter().enumerate() {
        dqt.push(id as u8);
        dqt.extend(ZIGZAG.iter().map(|&n| table[n] as u8));
    }
    out.extend(marker(0xDB, &dqt));
    let mut sof = vec![8];
    sof.extend_from_slice(&(height as u16).to_be_bytes());
    sof.extend_from_slice(&(width as u16).to_be_bytes());
    sof.extend_from_slice(&[3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]);
    out.extend(marker(0xC0, &sof));
    out.extend(huff[0].segment(0x00));
    out.extend(huff[2].segment(0x10));
    out.extend(huff[1].segment(0x01));
    out.extend(huff[3].segment(0x11));
    out.extend(marker(0xDA, &[3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]));
    out.extend(scan);
    out.extend_from_slice(&[0xFF, 0xD9]);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn decode(bytes: &[u8]) -> (Vec<u8>, jpeg_decoder::ImageInfo) {
        let mut d = jpeg_decoder::Decoder::new(bytes);
        let px = d.decode().unwrap();
        (px, d.info().unwrap())
    }

    /// A picture with smooth gradients, hard edges between very different
    /// colours, and noise.
    fn picture(w: usize, h: usize) -> Vec<u8> {
        let mut out = Vec::with_capacity(w * h * 3);
        let mut seed = 12345u32;
        for y in 0..h {
            for x in 0..w {
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let noise = (seed >> 28) as u8;
                let edge = x * 3 > w * 2;
                out.extend_from_slice(&if edge { [200 + noise / 2, 40, 30 + noise] } else { [(x * 255 / w) as u8, (y * 255 / h) as u8, 230 - noise] });
            }
        }
        out
    }

    /// Decoded by an independent decoder, each picture is its source to
    /// within what the quality allows, at the source's size, with three
    /// components at full resolution.
    #[test]
    fn it_round_trips_through_a_decoder() {
        for (w, h) in [(64usize, 48usize), (13, 7), (1, 1), (9, 17), (200, 3)] {
            let src = picture(w, h);
            for (quality, mean_allowed) in [(100u8, 1.0f64), (90, 3.0), (50, 9.0)] {
                let bytes = encode_rgb_444(&src, w as u32, h as u32, quality).unwrap();
                let (px, info) = decode(&bytes);
                assert_eq!((info.width as usize, info.height as usize), (w, h));
                assert_eq!(info.pixel_format, jpeg_decoder::PixelFormat::RGB24);
                let diffs: Vec<f64> = px.iter().zip(&src).map(|(&a, &b)| (f64::from(a) - f64::from(b)).abs()).collect();
                let mean = diffs.iter().sum::<f64>() / diffs.len() as f64;
                assert!(mean <= mean_allowed, "{w}x{h} at {quality}: mean error {mean}");
                if quality == 100 {
                    assert!(diffs.iter().all(|&d| d <= 4.0), "{w}x{h} at 100: an error above 4 steps");
                }
            }
        }
    }

    /// Every component is sampled 1×1: no chroma subsampling.
    #[test]
    fn every_component_is_at_full_resolution() {
        let bytes = encode_rgb_444(&picture(16, 16), 16, 16, 90).unwrap();
        let at = bytes.windows(2).position(|m| m == [0xFF, 0xC0]).unwrap();
        let sof = &bytes[at + 4..];
        assert_eq!(sof[5], 3);
        for c in 0..3 {
            assert_eq!(sof[6 + c * 3 + 1], 0x11, "component {c}");
        }
    }

    /// A channel that changes where the others do not keeps its edge: at a
    /// vertical edge between two colours that differ only in red and blue
    /// in opposite ways, each column is its side's colour to within a few
    /// steps (4:2:0 would blur red and blue over two columns).
    #[test]
    fn a_colour_edge_stays_sharp() {
        let (w, h) = (32usize, 16usize);
        let src: Vec<u8> = (0..w * h).flat_map(|i| if i % w < 15 { [40u8, 120, 220] } else { [220, 120, 40] }).collect();
        let (px, _) = decode(&encode_rgb_444(&src, w as u32, h as u32, 90).unwrap());
        for y in 0..h {
            for x in [13usize, 14, 15, 16] {
                let i = (y * w + x) * 3;
                let want = if x < 15 { [40, 120, 220] } else { [220, 120, 40] };
                for c in 0..3 {
                    let d = (i32::from(px[i + c]) - want[c]).abs();
                    assert!(d <= 24, "({x}, {y}) channel {c}: {} against {}", px[i + c], want[c]);
                }
            }
        }
    }

    /// The quality scale: 50 is the standard's tables, 100 all ones, 1 the
    /// coarsest the 8-bit tables allow.
    #[test]
    fn the_quality_scale() {
        assert_eq!(scaled(&LUMA_TABLE, 50), LUMA_TABLE);
        assert!(scaled(&LUMA_TABLE, 100).iter().all(|&v| v == 1));
        assert!(scaled(&CHROMA_TABLE, 1).iter().all(|&v| v == 255));
        assert_eq!(scaled(&LUMA_TABLE, 90)[0], 3);
    }

    /// A flat picture, whose AC coefficients are all zero, still codes (the
    /// tables then hold one symbol and the reserved one).
    #[test]
    fn a_flat_picture_codes() {
        let src = [128u8, 64, 200].repeat(24 * 24);
        let (px, _) = decode(&encode_rgb_444(&src, 24, 24, 90).unwrap());
        assert!(px.chunks_exact(3).all(|p| (i32::from(p[0]) - 128).abs() <= 2 && (i32::from(p[1]) - 64).abs() <= 2 && (i32::from(p[2]) - 200).abs() <= 2));
    }

    /// A Huffman table never has a code longer than 16 bits or a code of
    /// all ones, however skewed the counts.
    #[test]
    fn huffman_lengths_are_limited() {
        let mut freq = [0u32; 256];
        for (i, f) in freq.iter_mut().enumerate().take(40) {
            *f = 1u32 << (i % 30).min(29);
        }
        let t = Huffman::from_counts(&freq);
        assert_eq!(t.bits.iter().map(|&b| usize::from(b)).sum::<usize>(), 40);
        for s in 0..40 {
            assert!(t.size[s] >= 1 && t.size[s] <= 16);
            assert_ne!(u32::from(t.code[s]), (1u32 << t.size[s]) - 1, "symbol {s} has the all-ones code");
        }
    }

    #[test]
    fn bad_input_is_an_error() {
        assert!(encode_rgb_444(&[], 0, 1, 90).is_err());
        assert!(encode_rgb_444(&[0; 5], 1, 2, 90).is_err());
        assert!(encode_rgb_444(&[0; 3], 70_000, 1, 90).is_err());
    }
}
