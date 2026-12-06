//! The engine's CPU side: decoders, colour, the develop stages' CPU
//! references and the pure maths the GPU passes mirror. No web dependency.
//!
//! Clippy runs in CI with its correctness group denied (`.github/workflows/pr.yml`).
//! Two lints are allowed here on purpose:
//! - `approx_constant`: data tables are written to their own precision
//!   (`raf/film_looks.rs` samples its curves at half stops, so 0.707107 is
//!   2^-½ to the table's six places, like every other entry).
//! - `neg_cmp_op_on_partial_ord`: `!(a > b)` is written where a NaN must
//!   take the same branch as a failed comparison.
#![allow(clippy::approx_constant, clippy::neg_cmp_op_on_partial_ord)]

pub mod black_level;
pub mod color;
pub mod colorimetry;
pub mod camera_colour;
pub mod cct;
pub mod space_convert;
pub mod orientation;
pub mod blend;
pub mod geometry;
pub mod half;
pub mod float_growth;
pub mod effect_cache;
pub mod homography;
pub mod frame_geometry;
pub mod layer;
pub mod stroke_band;
pub mod selection;
pub mod brush;
pub mod dab_rect;
pub mod sparse;
pub mod pixel_buffer;
pub mod area_resample;
pub mod filters;
pub mod export;
pub mod hdr_png;
pub mod gain_map;
pub mod gain_map_jpeg;
pub mod jpeg_encode;
pub mod flood_fill;
pub mod magnetic_lasso;
pub mod compress;
pub mod quantize;
pub mod lab;
pub mod cmyk;
pub mod decode;
pub mod container;
pub mod dng;
pub mod arw;
pub mod nef;
pub mod raw;
pub mod noise_profile;
pub mod raf;
pub mod cr2;
pub mod cr3;
pub mod develop_stats;
pub mod hue_shares;
pub mod color_mixer;
pub mod tiff;
pub mod detail;
pub mod defringe;
pub mod denoise;
pub mod tile;
pub mod linear_detail;
pub mod areas;
pub mod mask;
pub mod spots;
pub mod finish;
pub mod frame;
pub mod output_sharpen;
pub mod watermark;
pub mod lens;
pub mod perspective_lines;
pub mod working_space;
pub mod tone;
pub mod camera_calibration;
pub mod dcp;
pub mod film_look;
pub mod monochrome;
pub mod scene_tone;
pub mod scene_stats;
pub mod scene_white;
pub mod look;
pub mod curve;
pub mod develop_params;
pub mod bw_mix;
pub mod output;
pub mod icc;
pub mod print_preview;
pub mod psd;
pub mod text_types;
pub mod vertical_orientation;
pub mod text_transform;
pub mod text_color_spans;
