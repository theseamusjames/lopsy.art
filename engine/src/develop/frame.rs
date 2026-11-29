//! The export frame on the GPU (`gpu/shaders/develop/frame.wgsl`): a photo
//! on its canvas with a background, a border and optionally a film edge.
//! `lopsy_core::frame` is the method, its constants and its CPU reference.
//!
//! One shader draws it two ways. Over the canvas ([`draw_over_screen`]),
//! where the final blit has just drawn the photo in its rectangle
//! ([`screen_view`]), it draws what covers the photo, blended. For a read
//! ([`render`]) it draws the whole framed picture into a texture of the
//! canvas's size, taking the photo texel for texel from the export's
//! picture. The two are the same arithmetic.

use lopsy_core::frame::{Colours, Frame};
use lopsy_core::output::OutputTarget;

use crate::engine::EngineInner;
use crate::gpu::params::develop::FrameParams;
use crate::gpu::pass::{Blend, Target};
use crate::gpu::uniforms::Vec4Array;
use crate::gpu::texture_pool::TextureHandle;

const OVER_SCREEN: i32 = 0;
const WHOLE_PICTURE: i32 = 1;

fn params(frame: &Frame, colours: &Colours, mode: i32) -> FrameParams {
    let [br, bg, bb] = colours.background;
    let [cr, cg, cb] = colours.border;
    let uneven: Vec<f32> = colours.border_uneven.iter().flat_map(|c| [c[0], c[1], c[2], 1.0]).collect();
    FrameParams {
        canvas: frame.canvas,
        photo: frame.photo,
        border: frame.border,
        shape: [frame.outer_radius, frame.inner_radius, frame.film, 0.0],
        background: [br, bg, bb, 1.0],
        border_color: [cr, cg, cb, 1.0],
        border_uneven: Vec4Array::from_floats(&uneven),
        seed: frame.seed,
        mode,
    }
}

/// The frame's colours as a picture rendered for `target` holds them. A
/// document without the working space holds sRGB-encoded values whatever
/// its file's space, which is converted after the read.
pub fn colours_for(engine: &EngineInner, frame: &Frame, target: OutputTarget) -> Colours {
    if engine.working_space.is_some() {
        frame.colours_for(target)
    } else {
        frame.colours()
    }
}

/// The zoom and pan that put the document in the frame's photo rectangle
/// on a canvas of the frame's size, as `final_blit.wgsl` reads them; None
/// when no frame is set or the canvas is another size (the screen then
/// shows the document as the viewport says, with no frame).
pub fn screen_view(engine: &EngineInner, screen_w: i32, screen_h: i32) -> Option<(f32, [f32; 2])> {
    let frame = engine.export_frame.as_ref()?;
    let (width, height) = frame.canvas_size();
    if (screen_w, screen_h) != (width as i32, height as i32) || engine.doc_width == 0 {
        return None;
    }
    let [x, y, w, h] = frame.photo;
    let zoom = w / engine.doc_width as f32;
    Some((zoom, [x + 0.5 * w - 0.5 * frame.canvas[0], y + 0.5 * h - 0.5 * frame.canvas[1]]))
}

/// The frame over the canvas, after the final blit drew the photo where
/// [`screen_view`] put it. Nothing without a frame of the canvas's size.
pub fn draw_over_screen(engine: &EngineInner, screen_w: i32, screen_h: i32) {
    if screen_view(engine, screen_w, screen_h).is_none() {
        return;
    }
    let Some(frame) = engine.export_frame.as_ref() else {
        return;
    };
    let program = match engine.shaders.frame() {
        Ok(program) => program,
        Err(e) => {
            crate::host::log(crate::host::LogLevel::Error, &format!("Frame shader: {e}"));
            return;
        }
    };
    let colours = colours_for(engine, frame, crate::develop::output::screen_target(engine));
    // Over the canvas the shader reads nothing of the picture; the composite is bound because the shader names a texture.
    engine
        .pass(&program, params(frame, &colours, OVER_SCREEN))
        .blend(Blend::PremulOver)
        .viewport(0, 0, screen_w, screen_h)
        .texture("u_tex", engine.composite_texture)
        .draw(Target::Screen);
    engine.gpu().unbind_textures(1);
}

/// The framed picture of the export picture held in `source`'s texels
/// (0, 0) to `size`, in a pooled texture of the canvas's size that the
/// caller releases. `size` must be the frame's photo size.
pub fn render(engine: &mut EngineInner, source: TextureHandle, size: (u32, u32), colours: Colours) -> Result<TextureHandle, String> {
    let frame = engine.export_frame.ok_or("No export frame is set")?;
    if size != frame.photo_size() {
        let (pw, ph) = frame.photo_size();
        return Err(format!("The export frame is for a {pw}x{ph} picture, not a {}x{} one", size.0, size.1));
    }
    let program = engine.shaders.frame()?;
    let (width, height) = frame.canvas_size();
    let target = engine.texture_pool.acquire(width, height)?;
    let is_drawn = engine
        .pass(&program, params(&frame, &colours, WHOLE_PICTURE))
        .blend(Blend::Off)
        .viewport(0, 0, width as i32, height as i32)
        .texture("u_tex", source)
        .draw(Target::Texture(target));
    engine.gpu().unbind_textures(1);
    if is_drawn {
        Ok(target)
    } else {
        engine.texture_pool.release(target);
        Err("The export frame did not draw".to_string())
    }
}
