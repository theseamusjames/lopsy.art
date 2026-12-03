//! A camera profile the user added (`lopsy_core::dcp`) on the GPU: its
//! hue/saturation map and look table in one RGBA float texture the tone
//! pass reads (`gpu/shaders/develop/tone.wgsl`), the map at the start of
//! the pass on scene data, the look table in the profile's part. The two
//! maps are mixed on the CPU for the white's weight
//! (`setRawDevelop`'s `profileWeight`) and the texture uploaded again
//! when it changes. The profile's matrices reach the RAW step through
//! the app (`cameraProfileWhite` gives `camToRgb` for each white) and its
//! tone curve as the base curve, as a camera's own profile's do.

use lopsy_core::dcp::{table_texels, CameraProfile, HsvTable, ProfileTables, TABLE_WIDTH};

use crate::engine::EngineInner;
use crate::gpu::texture_pool::TextureHandle;

/// A document's camera profile: the parsed file, the white's weight its
/// tables were mixed for, and the texture that holds them.
pub struct CameraProfileState {
    pub profile: CameraProfile,
    pub weight: f32,
    pub tables: ProfileTables,
    pub texture: Option<TextureHandle>,
    /// Where the look table starts in the texture, in texels.
    pub look_offset: u32,
}

/// A table's shape for the shader: (hue, saturation, value divisions, 1
/// for an sRGB value axis), or all 0 for none.
pub fn dims(table: Option<&HsvTable>) -> [f32; 4] {
    table.map_or([0.0; 4], |t| [t.hue_divisions as f32, t.saturation_divisions as f32, t.value_divisions as f32, if t.srgb_value { 1.0 } else { 0.0 }])
}

/// The texels' row width, for the shader.
pub const WIDTH: u32 = TABLE_WIDTH as u32;

/// Mixes the tables for `weight` and uploads them, replacing the texture.
/// On failure the document keeps no tables.
pub fn upload(engine: &mut EngineInner, profile: CameraProfile, weight: f32) -> Result<(), String> {
    let previous = engine.develop.camera_profile.take();
    if let Some(t) = previous.and_then(|p| p.texture) {
        engine.texture_pool.release(t);
    }
    engine.needs_recomposite = true;
    let tables = profile.tables(weight);
    let mut texture = None;
    let mut look_offset = 0;
    if tables.hue_sat.is_some() || tables.look.is_some() {
        let (texels, rows, offset) = table_texels(&tables)?;
        let handle = engine.texture_pool.acquire(WIDTH, rows)?;
        if let Err(e) = engine.texture_pool.upload_rgba_f32(handle, 0, 0, WIDTH, rows, &texels) {
            engine.texture_pool.release(handle);
            return Err(e);
        }
        texture = Some(handle);
        look_offset = offset;
    }
    engine.develop.camera_profile = Some(CameraProfileState { profile, weight, tables, texture, look_offset });
    Ok(())
}
