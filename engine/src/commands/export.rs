//! 16-bit exports whose pixels are converted to the file's colour space.
//!
//! `compositor::export_png_16` and `export_tiff_16` label the composite as
//! the colour space they are given and leave its numbers alone, which is
//! right for Lopsy: a wide-gamut Lopsy document already holds Display P3
//! numbers. These take the space the composite's numbers are in as well,
//! and convert them on the CPU (`lopsy_core::space_convert`) before the
//! file is encoded, for a composite in sRGB written as Display P3 or
//! Rec. 2020. With the two spaces the same they write what
//! `compositor::export_png_16` and `export_tiff_16` write. A document with
//! the working space on (`setDevelopWorkingSpace`) needs no conversion
//! here: its output step renders into the file's space.

use lopsy_core::color::ColorSpace;

use crate::document::compositor;
use crate::engine::EngineInner;
use crate::gpu::read::Read;

/// The colour space codes the hosts pass: 0 sRGB, 1 Display P3, 2 Rec.
/// 2020, 3 Adobe RGB (1998) compatible, 4 ROMM RGB (ProPhoto RGB).
pub fn color_space_from_code(code: u8) -> Result<ColorSpace, String> {
    match code {
        0 => Ok(ColorSpace::Srgb),
        1 => Ok(ColorSpace::DisplayP3),
        2 => Ok(ColorSpace::Rec2020),
        3 => Ok(ColorSpace::AdobeRgbCompatible),
        4 => Ok(ColorSpace::Romm),
        _ => Err(format!(
            "unknown colour space {code}: 0 is sRGB, 1 Display P3, 2 Rec. 2020, 3 Adobe RGB (1998) compatible, 4 ROMM RGB"
        )),
    }
}

/// The document composited at 16 bits, its numbers taken to be in
/// `pixels_in`, converted to `file_in` and encoded as a PNG tagged as
/// `file_in` (`lopsy_core::export::png_color_chunks`).
pub fn export_png_16_to(engine: &mut EngineInner, pixels_in: u8, file_in: u8) -> Read<Vec<u8>> {
    export_16_to(engine, pixels_in, file_in, lopsy_core::export::encode_png_16)
}

/// As `export_png_16_to`, encoded as a 16-bit RGBA TIFF with `file_in`'s
/// ICC profile (`lopsy_core::tiff`).
pub fn export_tiff_16_to(engine: &mut EngineInner, pixels_in: u8, file_in: u8) -> Read<Vec<u8>> {
    export_16_to(engine, pixels_in, file_in, lopsy_core::tiff::encode_tiff_16)
}

type Encode16 = fn(&[u16], u32, u32, ColorSpace) -> Result<Vec<u8>, String>;

fn export_16_to(engine: &mut EngineInner, pixels_in: u8, file_in: u8, encode: Encode16) -> Read<Vec<u8>> {
    let (from, to) = match (color_space_from_code(pixels_in), color_space_from_code(file_in)) {
        (Ok(from), Ok(to)) => (from, to),
        (Err(e), _) | (_, Err(e)) => return Read::failed(e),
    };
    // The document's size, or with an export frame set its canvas's.
    let (doc_w, doc_h) = compositor::export_u16_size(engine);
    // With the working space on, the output step renders straight into the
    // file's space on the GPU, so the composite is already `to` and a
    // second conversion here would be wrong.
    if engine.working_space.is_some() {
        let target = lopsy_core::output::OutputTarget::from_code(file_in).unwrap_or(lopsy_core::output::OutputTarget::Srgb);
        return compositor::composite_for_export_u16_to(engine, target).and_then(move |pixels| encode(&pixels, doc_w, doc_h, to));
    }
    compositor::composite_for_export_u16(engine).and_then(move |mut pixels| {
        lopsy_core::space_convert::convert_rgba16(&mut pixels, from, to);
        encode(&pixels, doc_w, doc_h, to)
    })
}

// `compositor::export_png_16` and `export_tiff_16` in two halves, so a host
// can encode the file away from the engine (Photonamous encodes in a
// worker): the read, on the engine, and the encode, which touches neither
// the engine nor the GPU. The read then the encode with the same
// `color_space` give the joined export's file byte for byte
// (`tests/export_photo.rs`).

/// The colour space a 16-bit export's `color_space` code tags its file
/// with, as `compositor::export_png_16` and `export_tiff_16` read it:
/// [`color_space_from_code`]'s, and anything else sRGB.
pub fn export_file_space(color_space: u8) -> ColorSpace {
    color_space_from_code(color_space).unwrap_or(ColorSpace::Srgb)
}

/// The 16-bit RGBA pixels `compositor::export_png_16` and `export_tiff_16`
/// encode for `color_space`, at [`export_u16_size`]: the export frame and
/// the export's photo, when set, are drawn as for those.
pub fn read_export_u16(engine: &mut EngineInner, color_space: u8) -> Read<Vec<u16>> {
    compositor::composite_for_export_u16_to(engine, compositor::export_target(color_space))
}

/// The width and height of [`read_export_u16`]'s picture as the engine
/// stands: the document's, or with an export frame set the frame's canvas.
pub fn export_u16_size(engine: &EngineInner) -> (u32, u32) {
    compositor::export_u16_size(engine)
}

/// [`read_export_u16`]'s pixels as `compositor::export_tiff_16`'s file.
pub fn encode_tiff_16(pixels: &[u16], width: u32, height: u32, color_space: u8) -> Result<Vec<u8>, String> {
    lopsy_core::tiff::encode_tiff_16(pixels, width, height, export_file_space(color_space))
}

/// [`read_export_u16`]'s pixels as `compositor::export_png_16`'s file.
pub fn encode_png_16(pixels: &[u16], width: u32, height: u32, color_space: u8) -> Result<Vec<u8>, String> {
    lopsy_core::export::encode_png_16(pixels, width, height, export_file_space(color_space))
}

// `export_png_16_to` and `export_tiff_16_to` in the same two halves, for an
// engine without the working space: `read_export_u16` (whose pixels are
// then the composite's, whatever code it is given), and these, which
// convert as well as encode. With the working space on the read is already
// in the file's space: `encode_tiff_16` and `encode_png_16` are its
// encoders, and these would convert a second time.

fn encode_16_to(mut pixels: Vec<u16>, width: u32, height: u32, pixels_in: u8, file_in: u8, encode: Encode16) -> Result<Vec<u8>, String> {
    let (from, to) = (color_space_from_code(pixels_in)?, color_space_from_code(file_in)?);
    lopsy_core::space_convert::convert_rgba16(&mut pixels, from, to);
    encode(&pixels, width, height, to)
}

/// [`read_export_u16`]'s pixels of an engine without the working space,
/// their numbers taken to be in `pixels_in`, as [`export_tiff_16_to`]'s
/// file: converted to `file_in` and encoded with its ICC profile.
pub fn encode_tiff_16_to(pixels: Vec<u16>, width: u32, height: u32, pixels_in: u8, file_in: u8) -> Result<Vec<u8>, String> {
    encode_16_to(pixels, width, height, pixels_in, file_in, lopsy_core::tiff::encode_tiff_16)
}

/// As [`encode_tiff_16_to`], as [`export_png_16_to`]'s file.
pub fn encode_png_16_to(pixels: Vec<u16>, width: u32, height: u32, pixels_in: u8, file_in: u8) -> Result<Vec<u8>, String> {
    encode_16_to(pixels, width, height, pixels_in, file_in, lopsy_core::export::encode_png_16)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_name_the_three_spaces() {
        assert_eq!(color_space_from_code(0), Ok(ColorSpace::Srgb));
        assert_eq!(color_space_from_code(1), Ok(ColorSpace::DisplayP3));
        assert_eq!(color_space_from_code(2), Ok(ColorSpace::Rec2020));
        assert_eq!(color_space_from_code(3), Ok(ColorSpace::AdobeRgbCompatible));
        assert_eq!(color_space_from_code(4), Ok(ColorSpace::Romm));
        assert!(color_space_from_code(5).is_err());
    }

    #[test]
    fn a_file_space_is_the_code_s_and_an_unknown_code_is_srgb() {
        assert_eq!(export_file_space(0), ColorSpace::Srgb);
        assert_eq!(export_file_space(1), ColorSpace::DisplayP3);
        assert_eq!(export_file_space(2), ColorSpace::Rec2020);
        assert_eq!(export_file_space(3), ColorSpace::AdobeRgbCompatible);
        assert_eq!(export_file_space(4), ColorSpace::Romm);
        // As the joined exports have always tagged it, where `color_space_from_code` refuses it.
        assert_eq!(export_file_space(5), ColorSpace::Srgb);
        assert_eq!(export_file_space(255), ColorSpace::Srgb);
    }

    #[test]
    fn the_encoders_are_lopsy_core_s_in_the_code_s_space() {
        let pixels: Vec<u16> = (0..3 * 2 * 4).map(|i| (i * 2719) as u16).collect();
        for code in [0, 1, 2, 7] {
            let space = export_file_space(code);
            assert_eq!(encode_tiff_16(&pixels, 3, 2, code), lopsy_core::tiff::encode_tiff_16(&pixels, 3, 2, space), "TIFF, code {code}");
            assert_eq!(encode_png_16(&pixels, 3, 2, code), lopsy_core::export::encode_png_16(&pixels, 3, 2, space), "PNG, code {code}");
        }
        assert!(encode_tiff_16(&pixels[..7], 3, 2, 0).is_err(), "too few pixels for the size");
    }

    #[test]
    fn the_converting_encoders_convert_then_encode_in_the_file_s_space() {
        let pixels: Vec<u16> = (0..3 * 2 * 4).map(|i| (i * 2719) as u16).collect();
        for (from, to) in [(0u8, 1u8), (0, 2), (1, 0), (2, 1), (0, 3), (0, 4)] {
            let (from_space, to_space) = (color_space_from_code(from).unwrap(), color_space_from_code(to).unwrap());
            let mut converted = pixels.clone();
            lopsy_core::space_convert::convert_rgba16(&mut converted, from_space, to_space);
            assert_ne!(converted, pixels, "{from} to {to} moves the numbers");
            assert_eq!(encode_tiff_16_to(pixels.clone(), 3, 2, from, to), lopsy_core::tiff::encode_tiff_16(&converted, 3, 2, to_space), "TIFF, {from} to {to}");
            assert_eq!(encode_png_16_to(pixels.clone(), 3, 2, from, to), lopsy_core::export::encode_png_16(&converted, 3, 2, to_space), "PNG, {from} to {to}");
        }
        // The same space both ways is the plain encoder's file.
        for code in [0, 1, 2, 3, 4] {
            assert_eq!(encode_tiff_16_to(pixels.clone(), 3, 2, code, code), encode_tiff_16(&pixels, 3, 2, code), "TIFF, code {code}");
            assert_eq!(encode_png_16_to(pixels.clone(), 3, 2, code, code), encode_png_16(&pixels, 3, 2, code), "PNG, code {code}");
        }
        // An unknown code is refused, as the joined converting exports refuse it.
        assert!(encode_tiff_16_to(pixels.clone(), 3, 2, 0, 5).is_err_and(|e| e.contains("unknown colour space 5")));
        assert!(encode_png_16_to(pixels.clone(), 3, 2, 9, 1).is_err_and(|e| e.contains("unknown colour space 9")));
        assert!(encode_png_16_to(pixels[..7].to_vec(), 3, 2, 0, 1).is_err(), "too few pixels for the size");
    }
}
