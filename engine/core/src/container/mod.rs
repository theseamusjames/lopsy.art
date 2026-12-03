//! The containers RAW files are stored in, read the same way for every
//! format: the TIFF reader (`tiff`: IFDs and their entries, for DNG, ARW,
//! CR2, NEF, the RAF's CFA section, DCP and CR3's metadata) and the lossless
//! JPEG decoder (`ljpeg`: ITU T.81 process 14, for DNG, ARW and CR2).

pub mod tiff;
pub(crate) mod ljpeg;
