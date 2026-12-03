//! Bands: the horizontal slices of a prepared frame that every RAW format
//! renders separately (in workers) and that the host places in the
//! oriented image. A band carries a halo of source rows above and below it
//! ([`BAND_HALO_ROWS`]), enough for any format's render to come out
//! bit-identical to the same rows of a whole-frame render, and starts on
//! the 6-row X-Trans period, which is also a whole number of Bayer periods.

/// Rows of mosaic context rendered above and below each band and then
/// discarded. At least a RAF render's reach (`raf::RENDER_REACH_ROWS`, the longest of
/// every format's), so a band's output matches the
/// whole-frame render exactly, and a multiple of the 6-row CFA period, so
/// every band's source starts at CFA phase 0.
pub const BAND_HALO_ROWS: u32 = crate::raf::RENDER_REACH_ROWS.div_ceil(6) * 6;

/// Bands never get shorter than this (except a frame shorter than it), so
/// the halo stays a modest fraction of the rendered rows.
const MIN_BAND_ROWS: u32 = 96;

/// A horizontal slice `[y0, y1)` of the (unoriented) frame, rendered from
/// mosaic rows `[src_y0, src_y1)`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Band {
    pub y0: u32,
    pub y1: u32,
    pub src_y0: u32,
    pub src_y1: u32,
}

/// Split a `height`-row frame into at most `max_bands` bands of near-equal
/// height whose boundaries fall on the 6-row CFA period.
pub fn plan_bands(height: u32, max_bands: u32) -> Vec<Band> {
    let periods = height.div_ceil(6).max(1);
    let max_by_size = (height / MIN_BAND_ROWS).max(1);
    let count = max_bands.clamp(1, max_by_size).min(periods);
    (0..count)
        .map(|i| {
            let y0 = (periods * i / count * 6).min(height);
            let y1 = (periods * (i + 1) / count * 6).min(height);
            Band {
                y0,
                y1,
                src_y0: y0.saturating_sub(BAND_HALO_ROWS),
                src_y1: (y1 + BAND_HALO_ROWS).min(height),
            }
        })
        .collect()
}

/// A band for frame rows `[y0, y1)` or a few more: it starts on the 6-row
/// CFA period (at 0 when it would start inside the first halo), so its
/// source starts at CFA phase 0, and it carries `plan_bands`' halo. For
/// renders that need particular rows (a reduced frame's bands, `raw::scaled`)
/// rather than an even split of the frame.
pub fn band_for_rows(height: u32, y0: u32, y1: u32) -> Band {
    let y1 = y1.min(height);
    let y0 = if y0 <= BAND_HALO_ROWS { 0 } else { y0 / 6 * 6 };
    Band { y0, y1, src_y0: y0.saturating_sub(BAND_HALO_ROWS), src_y1: (y1 + BAND_HALO_ROWS).min(height) }
}

/// One rendered band, already EXIF-oriented, with its rectangle in the
/// final (oriented) image.
pub struct BandPixels {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
    /// RGBA f32, `width`×`height`.
    pub pixels: Vec<f32>,
}

impl Band {
    /// Orient a rendered band's RGBA rows (`width` x the band's rows, of a
    /// `width` x `height` frame before orientation) by the EXIF
    /// `orientation`, and place the result in the oriented image. `None`
    /// when the oriented copy cannot be allocated.
    pub(crate) fn place(self, rgba: Vec<f32>, width: u32, height: u32, orientation: u16) -> Option<BandPixels> {
        let band_h = self.y1 - self.y0;
        let (ow, oh, pixels) = crate::orientation::try_apply_exif_orientation_owned(width, band_h, rgba, orientation)?;
        let (x, y) = match orientation {
            3 | 4 => (0, height - self.y1),
            5 | 8 => (self.y0, 0),
            6 | 7 => (height - self.y1, 0),
            _ => (0, self.y0),
        };
        Some(BandPixels { x, y, width: ow, height: oh, pixels })
    }
}
