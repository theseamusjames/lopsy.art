//! WASM API surface — one submodule per domain.
//!
//! Every `#[wasm_bindgen]` function that JS calls lives here, grouped by
//! what it does (filter, brush, layer, adjustment, …). lib.rs is reserved
//! for the `Engine` wrapper struct and module declarations.

pub mod adjustment;
pub mod color_mode;
pub mod decode;
pub mod develop;
pub mod drawing;
pub mod export_16;
pub mod export_parts;
pub mod fill;
pub mod filter;
pub mod gpu;
pub mod hdr_export;
pub mod layer;
pub mod layouts;
pub mod magnetic_lasso;
pub mod overlay;
pub mod paint;
pub mod photo;
pub mod psd;
pub mod raf;
pub mod raw;
pub mod selection;
pub mod spots;
pub mod text;
