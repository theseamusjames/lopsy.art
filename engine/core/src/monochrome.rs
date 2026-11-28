//! A RAW file shot in a camera's monochrome mode, said the same way for
//! every format: a maker's module reads its own tag and says which of these
//! the camera recorded (RAF: `raf::RafRenderParams::monochrome`), and the
//! RAW description repeats it (`raw::RawDescription::monochrome`). A file
//! shot in monochrome opens in monochrome; its RAW data still has colour,
//! and the colour profiles stay offered.

use serde::{Deserialize, Serialize};

/// The camera's monochrome mode, and the coloured filter it imitates.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Monochrome {
    Plain,
    RedFilter,
    YellowFilter,
    GreenFilter,
    /// A toned monochrome. It opens as neutral monochrome.
    Sepia,
}
