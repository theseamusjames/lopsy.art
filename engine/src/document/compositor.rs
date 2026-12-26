use std::collections::{HashMap, HashSet};
use crate::document::paint::coverage_stroke_gpu::{self, CoverageTool};
use crate::develop::chain::{expect_space, ChainRun, CompositeSpace};
use crate::engine::{EngineInner, ImageAdjustmentState};
use crate::imaging::adjustments::{self, OverWhite};
use crate::gpu::pass::{Blend, Pass, Scissor, Target};
use crate::gpu::read::Read;
use crate::task::Cx;
use crate::gpu::shader::ShaderProgram;
use crate::gpu::params::composite::{BlendParams, CompositeParams, FinalBlitParams};
use crate::gpu::params::filters::{AdjustmentsParams, GaussianBlurParams, VignetteParams};
use crate::gpu::uniforms::{Uniforms, Vec4Array};
use crate::gpu::texture_pool::TextureHandle;
use crate::gpu::framebuffer::FramebufferHandle;
use crate::document::effect_cache_gpu::{self as fx_cache, emit_effect, DocTarget, EffectCacheKey, EffectCapture, EffectOut, Phase};
use lopsy_core::effect_cache as fx_extent;
use lopsy_core::geometry::Rect;
use lopsy_core::layer::{GlowDesc, ShadowDesc, StrokeDesc, ColorOverlayDesc};
use crate::gpu::params::effects::{
    GlowParams, LayerMaskApplyParams, SeparableEdtParams, ShadowParams, StrokeApplyParams,
};

/// The document-space origin of a layer's mask texture — where mask texel
/// (0, 0) sits in the document. Every mask reader and writer goes through
/// this so they agree: compositing (`blend.wgsl`'s `u_maskOffset`), merge,
/// the mask-edit overlay, and the mask brush/pencil/fill/gradient, which
/// all take document-space coordinates and subtract this origin.
///
/// Raster and group masks are document-anchored: `addLayerMask` sizes them
/// to the document, at the origin. A raster layer's own `x/y` is *not* a
/// stable anchor — the "crop on switch away" optimization (#850), the
/// expand-on-activate path, and the brush prewarm's
/// `ensure_layer_full_size` all rewrite it without moving any content — so
/// a raster mask must never follow it (#907). Group layers composite
/// through a doc-sized scratch texture, so their mask is at the origin
/// too. Shape and text layers are never auto-cropped/expanded — their mask
/// is created at, and tracks, the layer's own (possibly non-zero) position.
pub(crate) fn mask_doc_offset(layer_type: lopsy_core::layer::LayerType, layer_x: f32, layer_y: f32) -> (f32, f32) {
    match layer_type {
        lopsy_core::layer::LayerType::Raster | lopsy_core::layer::LayerType::Group => (0.0, 0.0),
        _ => (layer_x, layer_y),
    }
}

/// `position` (a layer's, or its mask's, in document pixels) in the
/// document the engine renders: moved by the document region's origin when
/// the document is a tile of a larger picture, whose coordinates the
/// layers keep (`EngineInner::document_region`).
fn in_region(engine: &EngineInner, position: (f32, f32)) -> (f32, f32) {
    let (ox, oy) = engine.region_origin();
    (position.0 - ox, position.1 - oy)
}

/// `mask_doc_offset` for a layer looked up by id in the engine's stack.
pub(crate) fn mask_doc_origin(engine: &EngineInner, layer_id: &str) -> (f32, f32) {
    engine.layer_stack.iter()
        .find(|l| l.id == layer_id)
        .map(|l| mask_doc_offset(l.layer_type, l.x as f32, l.y as f32))
        .unwrap_or((0.0, 0.0))
}

/// The composite is about to be drawn again from the layers: by the live
/// frame or by any read that composites (every export, Flatten, the
/// pickers' and the spot source's reads of stage 1). Every writer of the
/// composite starts here. A picture `render_picture` left for
/// `show_picture` is gone with it, so `show_picture` draws nothing and the
/// host renders, rather than showing whatever the read left (for a RAW
/// photo, its undeveloped camera RGB). The composite is cleared to the
/// background and holds layers from now on.
fn begin_composite(engine: &mut EngineInner) {
    engine.is_picture_waiting = false;
    engine.gpu().clear(engine.composite_texture, engine.bg_color);
    engine.composite_space = CompositeSpace::Layers;
}

/// Main compositing pipeline — called every frame
pub fn composite(engine: &mut EngineInner) -> Result<(), String> {
    let doc_w = engine.doc_width;
    let doc_h = engine.doc_height;

    // Every scratch pass below renders at the doc viewport and blits the
    // whole scratch texture back; a layer op may have left it layer-sized.
    engine.ensure_scratch_size(doc_w, doc_h)?;
    let budget = fx_cache::budget_for_document(doc_w, doc_h, fx_cache::bytes_per_texel(engine));
    engine.effect_cache.set_budget_bytes(budget);

    // 1. Clear the composite with the background color
    begin_composite(engine);

    // 2. Iterate layers by index so we can take fresh borrows of engine
    //    inside the loop without holding a long-lived borrow of layer_stack.
    //    For each layer we read the scalar fields + clone only the enabled
    //    effect descs in a short scope, then the `&mut engine` render calls
    //    run freely. This avoids the previous per-frame Vec<tuple>
    //    allocation and the unconditional EffectsDesc.clone().
    let mask_edit_id = engine.mask_edit_layer_id.clone();
    let n = engine.layer_stack.len();

    // Pre-compute group adjustment routing: for each child layer, which group
    // (if any) owns it for adjustment purposes. `child_ids` for each group
    // only lists descendants up to (and including) the nearest nested group
    // that itself needs routing — see `flattenGroupDescendants` on the JS
    // side — so each id maps to exactly one immediate parent group, even
    // when adjusted groups are nested inside one another (#857).
    let child_to_group: HashMap<String, String> = engine.groups.adjustments.iter()
        .flat_map(|(gid, ga)| ga.child_ids.iter().map(move |cid| (cid.clone(), gid.clone())))
        .collect();

    // Groups that participate in nesting (an adjusted ancestor or an
    // adjusted descendant of another adjusted group) never use the
    // pre-adjustment cache fast path: a nested group's cached texture would
    // otherwise embed a stale copy of the other group's adjusted output
    // whenever only the *other* group's adjustment values change. Flat
    // (non-nested) groups — the common case — keep the original caching
    // behavior untouched.
    let nested_group_ids: HashSet<String> = {
        let routed_ids: HashSet<&str> =
            engine.groups.adjustments.keys().map(String::as_str).collect();
        let mut nested = HashSet::new();
        for (gid, ga) in engine.groups.adjustments.iter() {
            for cid in &ga.child_ids {
                if routed_ids.contains(cid.as_str()) {
                    nested.insert(gid.clone());
                    nested.insert(cid.clone());
                }
            }
        }
        nested
    };

    // Whether the pre-adjustment caches were valid (nothing dirtied since
    // they were built) at the START of this frame. Captured once so a
    // recompute triggered by one group mid-frame doesn't let a later,
    // still-stale group in the same frame read a cache built before that
    // recompute — `group_pre_adj_valid` itself is only set back to `true`
    // once, at the end of this function, after every group encountered
    // this frame has had a chance to refresh its entry.
    let cache_was_valid = engine.groups.pre_adj_valid;

    // Stack of currently-open adjusted-group accumulations, innermost last.
    // A leaf (or nested group marker) whose resolved parent doesn't match
    // the current top pushes a new frame at the next depth; a group marker
    // matching the top pops and finalizes it, blending onto whatever is now
    // the new top (an ancestor's scratch) or onto the main composite.
    let mut group_stack: Vec<GroupFrame> = Vec::new();

    for idx in 0..n {
        let (
            layer_id,
            layer_type,
            visible,
            opacity,
            blend_mode,
            layer_x,
            layer_y,
            layer_w,
            layer_h,
            outer_glow,
            inner_glow,
            drop_shadow,
            stroke_eff,
            color_overlay,
            is_mask_editing,
        ) = {
            let layer = &engine.layer_stack[idx];
            let is_editing = mask_edit_id.as_deref() == Some(layer.id.as_str());
            let (layer_x, layer_y) = in_region(engine, (layer.x as f32, layer.y as f32));
            (
                layer.id.clone(),
                layer.layer_type,
                layer.visible,
                layer.opacity,
                layer.blend_mode as i32,
                layer_x,
                layer_y,
                layer.width as f32,
                layer.height as f32,
                layer.effects.outer_glow.as_ref().filter(|g| g.enabled).cloned(),
                layer.effects.inner_glow.as_ref().filter(|g| g.enabled).cloned(),
                layer.effects.drop_shadow.as_ref().filter(|s| s.enabled).cloned(),
                layer.effects.stroke.as_ref().filter(|s| s.enabled).cloned(),
                layer.effects.color_overlay.as_ref().filter(|o| o.enabled).cloned(),
                is_editing,
            )
        };

        if !visible || opacity < 1e-7 {
            // If this is a group layer with adjustments but invisible, close
            // out the group (discarding its unfinished scratch) so children
            // don't keep routing to it.
            if layer_type == lopsy_core::layer::LayerType::Group
                && group_stack.last().map(|f| f.id.as_str()) == Some(layer_id.as_str())
            {
                group_stack.pop();
            }
            continue;
        }

        // --- Group adjustment handling ---
        // When we encounter a Group layer that has adjustments, finalize the
        // group scratch: apply adjustments, blend onto whatever is
        // accumulating this group's content, then skip the normal
        // per-layer compositing (groups have no texture).
        if layer_type == lopsy_core::layer::LayerType::Group {
            if group_stack.last().map(|f| f.id.as_str()) == Some(layer_id.as_str()) {
                // This is the group marker — finalize its children.
                let frame = group_stack.pop().expect("checked by the condition above");
                let gs_tex = frame.target.tex;
                let is_cache_eligible = !nested_group_ids.contains(&layer_id);

                if !frame.skip && is_cache_eligible {
                    // Children were freshly rendered this frame (not
                    // restored from cache) — refresh the persistent
                    // pre-adjustment cache so a later frame that only
                    // changes adjustment values can skip re-blending them.
                    refresh_pre_adj_cache(engine, &layer_id, gs_tex);
                }

                if let Some(ga) = engine.groups.adjustments.get(&layer_id) {
                    let adj = ga.adjustments.clone();
                    // The outermost group, with nothing drawn after it, is
                    // the document's own adjustments: on an HDR screen what
                    // they push above white is shown, not clipped. Anything
                    // blended further would treat it as a colour.
                    let is_last_drawn = group_stack.is_empty() && idx + 1 == n;
                    let over_white = if is_last_drawn && engine.gpu_ctx.is_screen_hdr() {
                        OverWhite::Kept
                    } else {
                        OverWhite::Clipped
                    };
                    apply_adjustments_to_texture(engine, frame.target, &adj, over_white);
                }
                // Look up the group's mask (same path as individual layer masks).
                // A group's own scratch is always doc-sized/doc-origin (#850),
                // regardless of nesting depth, so its mask sits at the origin.
                let is_mask_enabled = engine.layer_stack[idx].mask.as_ref().map_or(false, |m| m.enabled);
                let group_mask = live_mask(engine, &layer_id, 0.0, 0.0).filter(|_| is_mask_enabled);
                // Blend the adjusted group scratch onto whichever target is
                // accumulating this group's content: an ancestor group's
                // scratch if this group is nested inside one that's still
                // open, otherwise the main composite (#857). The scratch
                // holds straight alpha (blend.wgsl un-premultiplies its
                // output), so it must not be un-premultiplied again — that
                // over-brightened every partially transparent child pixel,
                // e.g. a glow's falloff.
                let dest = group_stack.last().map(|f| f.target).unwrap_or_else(|| main_target(engine));
                let source = BlendSource {
                    opacity,
                    mask: group_mask,
                    ..BlendSource::new(gs_tex, (0.0, 0.0), (doc_w as f32, doc_h as f32))
                };
                blend_onto_target(engine, &source, blend_mode, dest, None)?;
                // A mask-edited child's overlay can't be drawn into the
                // scratch (the adjustments would tint it) nor under it (the
                // scratch would cover it), so it's drawn once the outermost
                // adjusted group lands on the main composite (#992).
                if group_stack.is_empty() {
                    render_routed_mask_edit_overlay(engine, mask_edit_id.as_deref(), &layer_id, &child_to_group);
                }
                continue;
            }
            continue;
        }

        // Check if this layer is a child of a group with adjustments.
        // If so, ensure that group's scratch is set up (pushing a new
        // frame on the group stack if we're not already accumulating into
        // it) and redirect compositing there. If its pre-adjustment cache
        // is valid, skip child blending entirely — the cache already holds
        // the children together with their effects.
        let target = if let Some(gid) = child_to_group.get(&layer_id).cloned() {
            let top_matches = group_stack.last().map(|f| f.id.as_str()) == Some(gid.as_str());
            if top_matches {
                if group_stack.last().is_some_and(|f| f.skip) {
                    engine.effect_cache.touch(&layer_id);
                    continue;
                }
                group_stack.last().unwrap().target
            } else {
                let depth = group_stack.len();
                let scratch_target = acquire_group_scratch_level(engine, depth)?;
                let is_cache_eligible = !nested_group_ids.contains(&gid);
                let use_cache = is_cache_eligible
                    && cache_was_valid
                    && engine.groups.pre_adj_cache.contains_key(&gid);
                if use_cache {
                    let cache_tex = *engine.groups.pre_adj_cache.get(&gid).unwrap();
                    restore_pre_adj_cache(engine, cache_tex, scratch_target);
                    group_stack.push(GroupFrame { id: gid, target: scratch_target, skip: true });
                    engine.effect_cache.touch(&layer_id);
                    continue;
                }
                clear_target(engine, scratch_target);
                group_stack.push(GroupFrame { id: gid, target: scratch_target, skip: false });
                scratch_target
            }
        } else {
            main_target(engine)
        };

        let tex_handle = match engine.layer_textures.get(&layer_id) {
            Some(&h) => h,
            None => continue,
        };
        let (tw, th) = engine.texture_pool.get_size(tex_handle).unwrap_or((layer_w as u32, layer_h as u32));

        // If a brush stroke is in progress for this layer, pre-merge
        // (layer + stroke_texture) into a scratch so effects (drop shadow,
        // stroke, glows) sample the in-progress stroke as if it were part
        // of the layer. Without this, effects lag by one stroke because
        // endStroke is deferred until the next mousedown (shift-click
        // continuation).
        let live_stroke = crate::document::paint::stroke_finish_gpu::shown_stroke(engine, &layer_id);
        let merged_handle: Option<TextureHandle> = live_stroke
            .and_then(|stroke_handle| render_layer_plus_stroke(engine, tex_handle, stroke_handle, tw, th));
        let effect_tex_handle = merged_handle.unwrap_or(tex_handle);

        // In mask edit mode: skip mask clipping so full layer content is visible
        let (mask_offset_x, mask_offset_y) = {
            let layer = &engine.layer_stack[idx];
            in_region(engine, mask_doc_offset(layer_type, layer.x as f32, layer.y as f32))
        };
        let layer_mask = live_mask(engine, &layer_id, mask_offset_x, mask_offset_y);
        let is_mask_enabled = engine.layer_stack[idx].mask.as_ref().map_or(false, |m| m.enabled);
        let mask_arg = layer_mask.filter(|_| is_mask_enabled && !is_mask_editing);

        // Effects follow the masked silhouette, not the raw layer alpha (#977).
        let has_shape_effects = outer_glow.is_some() || drop_shadow.is_some()
            || inner_glow.is_some() || stroke_eff.is_some();

        // Replay the layer's cached effect images when nothing they're built
        // from has changed. A live brush stroke bypasses the cache: the
        // effects then trace layer + stroke, which changes every dab.
        let cache_key = (has_shape_effects && !engine.brush.stroke_textures.contains_key(&layer_id)).then(|| EffectCacheKey {
            content_gen: engine.layer_content_gen(&layer_id),
            texture: tex_handle,
            texture_size: (tw, th),
            origin: (layer_x as i32, layer_y as i32),
            mask: mask_arg.map(|m| (m.texture, m.width, m.height, m.offset_x, m.offset_y)),
            opacity,
            doc_size: (doc_w, doc_h),
            outer_glow: outer_glow.clone(),
            inner_glow: inner_glow.clone(),
            drop_shadow: drop_shadow.clone(),
            stroke: stroke_eff.clone(),
        });
        let mut stale = Vec::new();
        let cached = cache_key.as_ref().and_then(|key| {
            engine.effect_cache.lookup(&layer_id, key, &mut stale).map(|e| (e.behind.clone(), e.above.clone()))
        });
        let mut capture = match (&cache_key, &cached) {
            (Some(_), None) => {
                let (behind, above) = fx_extent::planned_images(
                    Rect::new(layer_x as i32, layer_y as i32, tw, th),
                    fx_extent::ShapeEffects {
                        outer_glow: outer_glow.as_ref(),
                        inner_glow: inner_glow.as_ref(),
                        drop_shadow: drop_shadow.as_ref(),
                        stroke: stroke_eff.as_ref(),
                    },
                    doc_w,
                    doc_h,
                );
                let bpp = fx_cache::bytes_per_texel(engine);
                let planned = fx_cache::image_bytes(&behind, bpp) + fx_cache::image_bytes(&above, bpp);
                engine.effect_cache.has_room_for(planned).then(|| EffectCapture::new(std::mem::take(&mut stale)))
            }
            _ => None,
        };
        fx_cache::delete_textures(engine, stale);

        let masked_effect_handle = match (mask_arg, has_shape_effects && cached.is_none()) {
            (Some(mask), true) => render_layer_masked_for_effects(
                engine, effect_tex_handle, tw, th, layer_x, layer_y, mask,
            ),
            _ => None,
        };
        let effects_src_handle = masked_effect_handle.unwrap_or(effect_tex_handle);

        let has_behind_effects = outer_glow.is_some() || drop_shadow.is_some()
            || stroke_eff.as_ref().is_some_and(is_behind_stroke);
        let effect_backdrop = capture_effect_backdrop(engine, blend_mode, has_behind_effects, target);

        // --- "Behind" effects: outer glow, drop shadow, outside stroke ---
        if let Some((behind, _)) = &cached {
            for image in behind {
                fx_cache::blend_cached_effect(engine, image, target);
            }
        } else {
            render_behind_effects(
                engine,
                EffectSource { handle: effects_src_handle, x: layer_x, y: layer_y, width: tw, height: th },
                outer_glow.as_ref(),
                drop_shadow.as_ref(),
                stroke_eff.as_ref(),
                opacity,
                &mut EffectOut { target, capture: capture.as_mut(), clip: true },
            );
        }

        // --- Color overlay + blend layer onto composite ---
        let overlay_desc = color_overlay.as_ref();
        // If an in-progress dodge/burn, sponge or eraser stroke exists for this layer, render
        // the preview (layer + coverage via dodge/burn shader) into the
        // per-stroke preview texture and composite that instead of the raw
        // layer. This way the stroke is non-destructive until `endStroke`
        // bakes it in.
        let composite_src = if engine.brush.stroke_dodge_textures.contains_key(&layer_id) {
            coverage_stroke_gpu::render_preview(engine, &layer_id, effect_tex_handle, tw, th, CoverageTool::DodgeBurn)
                .map(|h| (h, tw, th))
        } else if engine.brush.stroke_sponge_textures.contains_key(&layer_id) {
            coverage_stroke_gpu::render_preview(engine, &layer_id, effect_tex_handle, tw, th, CoverageTool::Sponge)
                .map(|h| (h, tw, th))
        } else if engine.brush.stroke_eraser_textures.contains_key(&layer_id) {
            coverage_stroke_gpu::render_preview(engine, &layer_id, effect_tex_handle, tw, th, CoverageTool::Eraser)
                .map(|h| (h, tw, th))
        } else if merged_handle.is_some() {
            Some((effect_tex_handle, tw, th))
        } else {
            None
        };
        let (src_handle, src_w, src_h) = composite_src.unwrap_or((tex_handle, tw, th));
        let source = BlendSource {
            opacity,
            overlay: overlay_desc,
            mask: mask_arg,
            backdrop: effect_backdrop.filter(|&h| engine.texture_pool.contains(h)),
            ..BlendSource::new(src_handle, (layer_x, layer_y), (src_w as f32, src_h as f32))
        };
        blend_layer_rect_onto_target(engine, &source, blend_mode, target)?;
        if let Some(h) = effect_backdrop {
            engine.texture_pool.release(h);
        }

        // --- Active stroke texture ---
        // Skipped when we merged the stroke into effect_tex_handle above —
        // it's already in the composite source.
        if merged_handle.is_none() {
            if let Some(stroke_handle) = live_stroke {
                let (sw, sh) = engine.texture_pool.get_size(stroke_handle).unwrap_or((1, 1));
                let source = BlendSource {
                    opacity,
                    is_premultiplied: true,
                    mask: mask_arg,
                    ..BlendSource::new(stroke_handle, (layer_x, layer_y), (sw as f32, sh as f32))
                };
                blend_layer_rect_onto_target(engine, &source, 0, target)?;
            }
        }

        // --- Mask edit overlay: translucent blue showing mask coverage ---
        // Routed children get theirs at the group's finalize instead.
        let is_main_target = target.fbo == engine.composite_fbo;
        if is_mask_editing && is_main_target {
            if let Some(mask) = layer_mask {
                render_mask_overlay(engine, mask);
            }
        }

        // --- "On top" effects: inner glow, stroke effect ---
        if let Some((_, above)) = &cached {
            for image in above {
                fx_cache::blend_cached_effect(engine, image, target);
            }
        } else {
            if let Some(c) = capture.as_mut() {
                c.phase = Phase::Above;
            }
            let mut out = EffectOut { target, capture: capture.as_mut(), clip: true };
            if let Some(ref glow) = inner_glow {
                render_glow(engine, effects_src_handle, tw, th, glow, 1, layer_x, layer_y, &mut out);
            }
            if let Some(ref stroke) = stroke_eff {
                if !is_behind_stroke(stroke) {
                    render_stroke(engine, effects_src_handle, tw, th, stroke, layer_x, layer_y, opacity, &mut out);
                }
            }
        }

        if let Some(masked) = masked_effect_handle {
            engine.texture_pool.release(masked);
        }
        if let Some(merged) = merged_handle {
            engine.texture_pool.release(merged);
        }
        if let (Some(key), Some(c)) = (cache_key, capture) {
            fx_cache::store_capture(engine, &layer_id, key, c);
        }
    }

    // Layers not drawn through the cache this frame (hidden, deleted,
    // effects removed) give their images back.
    let mut unused = Vec::new();
    engine.effect_cache.end_frame(&mut unused);
    fx_cache::delete_textures(engine, unused);

    // 4. The develop chain: a RAW composite developed, then the image
    // adjustments (exposure, contrast, etc.) and the develop stages that
    // are active; with the working space, the output step for the screen.
    // A failure is logged and the frame goes on (`ChainRun::settle`).
    let live = ChainRun::Live;
    crate::develop::chain::run_live(engine);
    if engine.develop.working_space.is_some() {
        // For the HDR canvas when the screen is HDR and the HDR view is on,
        // otherwise for the screen's SDR space. No dither here: the final
        // blit dithers an 8-bit screen.
        let screen = crate::develop::output::live_settings(engine);
        let _ = live.settle("Print preview", apply_print_preview(engine));
        let _ = live.settle("Gamut warning", apply_gamut_warning(engine));
        let _ = live.settle("Output step", apply_output(engine, &screen));
    }
    // The selected area's mask, on screen only: exports composite again.
    let _ = live.settle("Area overlay", apply_areas(engine, AreasMode::Overlay));
    let _ = live.settle("Clipping warning", apply_clipping_warning(engine));

    // 4b. Quick mask overlay: translucent blue tint over unselected areas
    if engine.quick_mask_texture.is_some() {
        render_quick_mask_overlay(engine);
    }

    present(engine)?;

    // Every adjusted group encountered this frame either refreshed its
    // pre-adjustment cache entry or (if `cache_was_valid`) reused an
    // already-fresh one, so the caches as a whole are now consistent.
    // Flipping this only here (not per-group mid-loop) keeps a group
    // recomputed early in the frame from making a still-stale group later
    // in the same frame think it's safe to read its own stale cache entry.
    engine.groups.pre_adj_valid = true;

    engine.needs_recomposite = false;
    Ok(())
}

/// Draw a frame if anything changed since the last one. A failure is
/// logged and answered false, so the host does not take the frame for
/// current; the next frame tries again. True when the frame was drawn or
/// nothing had changed.
pub fn render(engine: &mut EngineInner) -> bool {
    // Every mutation that affects the composite sets needs_recomposite
    // (via mark_layer_dirty or directly). Skipping clean frames keeps
    // cursor moves and overlay-only updates from re-blending every layer.
    // Pan, zoom and channel toggles only set needs_present: the composite
    // texture is still current, so just the final blit runs.
    let result = if engine.needs_recomposite {
        composite(engine)
    } else if engine.needs_present {
        present(engine)
    } else {
        return true;
    };
    let drawn = match result {
        Ok(()) => true,
        Err(e) => {
            crate::host::log(crate::host::LogLevel::Error, &format!("compositor error: {e}"));
            false
        }
    };
    engine.gpu().finish_frame();
    drawn
}

/// The first half of a frame drawn in two. When the document changed it
/// composites as `render` does but leaves the screen as it is, and answers
/// true: the picture waits for `show_picture`. When only the screen's own
/// state changed (a pan, a zoom), nothing did, or the screen is held, there
/// is no picture to wait for: it renders as `render` does and answers false.
///
/// For a host whose screen must not wait on a slow composite. A browser
/// shows a canvas frame only once the GPU has finished all that was drawn
/// for it, and holds back the rest of the page's frames until then, so a
/// composite that takes the GPU several display frames makes everything
/// else on the page as slow as it is. Such a host draws the picture with
/// this, waits until the GPU has finished it, and then shows it, which is
/// one small pass.
pub fn render_picture(engine: &mut EngineInner) -> bool {
    if !engine.needs_recomposite || engine.is_screen_held {
        render(engine);
        return false;
    }
    engine.is_screen_held = true;
    let result = composite(engine);
    engine.is_screen_held = false;
    if let Err(e) = &result {
        crate::host::log(crate::host::LogLevel::Error, &format!("compositor error: {e}"));
    }
    engine.gpu().finish_frame();
    engine.is_picture_waiting = result.is_ok();
    engine.is_picture_waiting
}

/// The second half: draws the picture `render_picture` composited on the
/// screen, as it is, whatever settings have changed since (the next
/// `render` or `render_picture` draws those), and answers true. When the
/// picture is no longer there, because the document was resized, composited
/// again or drawn on the screen meanwhile, it draws nothing and answers
/// false: the host renders instead.
pub fn show_picture(engine: &mut EngineInner) -> bool {
    if !engine.is_picture_waiting {
        return false;
    }
    if let Err(e) = present(engine) {
        crate::host::log(crate::host::LogLevel::Error, &format!("compositor error: {e}"));
    }
    engine.gpu().finish_frame();
    true
}

/// The document composited at 16 bits and encoded as a PNG. `color_space`
/// 0 tags it sRGB, 1 Display P3, 2 Rec. 2020, 3 Adobe RGB (1998)
/// compatible, 4 ROMM RGB; anything else is refused
/// (`OutputTarget::export_spaces`). With the working
/// space, its pixels are rendered for that space by the output step.
pub fn export_png_16(engine: &mut EngineInner, color_space: u8) -> Read<Vec<u8>> {
    let (doc_w, doc_h) = export_u16_size(engine);
    let (target, cs) = match lopsy_core::output::OutputTarget::export_spaces(color_space) {
        Ok(spaces) => spaces,
        Err(e) => return Read::failed(e),
    };
    composite_for_export_u16_to(engine, target).and_then(move |pixels| lopsy_core::export::encode_png_16(&pixels, doc_w, doc_h, cs))
}

/// The document composited at 16 bits, as `export_png_16` composites it,
/// and encoded as a Deflate-compressed 16-bit RGBA TIFF with the same
/// colour space's ICC profile (`lopsy_core::tiff`). `color_space` as
/// `export_png_16` takes it.
pub fn export_tiff_16(engine: &mut EngineInner, color_space: u8) -> Read<Vec<u8>> {
    let (doc_w, doc_h) = export_u16_size(engine);
    let (target, cs) = match lopsy_core::output::OutputTarget::export_spaces(color_space) {
        Ok(spaces) => spaces,
        Err(e) => return Read::failed(e),
    };
    composite_for_export_u16_to(engine, target).and_then(move |pixels| lopsy_core::tiff::encode_tiff_16(&pixels, doc_w, doc_h, cs))
}

/// Draw the composite texture to the screen canvas through the viewport
/// transform. On its own this is the whole frame when only screen-space
/// state changed (pan, zoom, channel visibility): the composite texture
/// still holds the current document, so no layer is re-blended.
///
/// A headless engine has no canvas, so there is nothing to draw: the
/// composite texture is the frame, and what reads the live frame (the
/// develop histogram, the screen-only views) reads that texture.
pub fn present(engine: &mut EngineInner) -> Result<(), String> {
    // A held screen keeps its frame; the first render after the hold draws it.
    if engine.is_screen_held {
        engine.needs_present = true;
        return Ok(());
    }
    engine.is_picture_waiting = false;
    if !engine.gpu().has_screen() {
        engine.needs_present = false;
        return Ok(());
    }
    let (screen_w, screen_h) = engine.gpu().screen_size()?;
    let channel_mask = engine.overlays.channel_mask;
    // A tile on the screen (`screen_region`) is drawn where the whole
    // picture's viewport shows it, dithered by canvas pixel as the whole is.
    // An export's tile drawn at its own size dithers at its pixels' places
    // in the whole picture, rows counted from the bottom as the shader
    // counts them.
    let (dither_region, screen_region) = match engine.document_region {
        Some(r) if engine.screen_region => ([0.0; 4], [r.x as f32, r.y as f32, r.whole_width as f32, r.whole_height as f32]),
        Some(r) if (screen_w, screen_h) == (engine.doc_width as i32, engine.doc_height as i32) => {
            ([r.x as f32, (r.whole_height - r.y - engine.doc_height) as f32, 1.0, 0.0], [0.0; 4])
        }
        _ => ([0.0; 4], [0.0; 4]),
    };
    // An export frame of the canvas's size puts the photo in its rectangle,
    // whatever the viewport says, and is drawn round it after the blit.
    let (zoom, pan) = crate::develop::frame::screen_view(engine, screen_w, screen_h)
        .unwrap_or((engine.viewport.zoom as f32, [engine.viewport.pan_x as f32, engine.viewport.pan_y as f32]));
    let dither = if engine.gpu_ctx.is_screen_hdr() { 0.0 } else { 1.0 };
    let blit = |engine: &EngineInner, dither: f32| FinalBlitParams {
        resolution: [screen_w as f32, screen_h as f32],
        zoom,
        pan,
        doc_size: [engine.doc_width as f32, engine.doc_height as f32],
        bg_alpha: engine.bg_color[3],
        seamless_enabled: if engine.overlays.seamless_pattern { 1.0 } else { 0.0 },
        seamless_dim: if engine.overlays.seamless_dim { 1.0 } else { 0.0 },
        channel_mask: [channel_mask[0], channel_mask[1], channel_mask[2], channel_mask[3]],
        doc_color_mode: engine.doc_color_mode as i32,
        dither,
        dither_region,
        screen_region,
        surround: [engine.overlays.screen_surround[0], engine.overlays.screen_surround[1], engine.overlays.screen_surround[2], 1.0],
    };
    // An export's photo (`develop::export_photo`): the blit undithered into
    // a texture, then the sharpening and the watermark to the screen with
    // the blit's dither. Without one, or if it cannot draw, the blit itself.
    let is_photo_drawn = engine.export_photo.is_some()
        && match crate::develop::export_photo::present(engine, blit(engine, 0.0), (screen_w, screen_h), zoom, pan, dither, dither_region) {
            Ok(()) => true,
            Err(e) => {
                crate::host::log(crate::host::LogLevel::Error, &format!("Export photo on the canvas: {e}"));
                false
            }
        };
    if !is_photo_drawn {
        let _ = engine
            .pass(&engine.shaders.final_blit, blit(engine, dither))
            .blend(Blend::Off)
            .viewport(0, 0, screen_w, screen_h)
            .texture("u_compositeTex", engine.composite_texture)
            .draw(Target::Screen);
    }
    crate::develop::frame::draw_over_screen(engine, screen_w, screen_h);
    crate::document::paint::stamp_preview_gpu::draw(engine, screen_w, screen_h);
    engine.needs_present = false;
    Ok(())
}

// ---------------------------------------------------------------------------
// Effect rendering helpers
// ---------------------------------------------------------------------------

const TRANSPARENT: [f32; 4] = [0.0, 0.0, 0.0, 0.0];

fn main_target(engine: &EngineInner) -> DocTarget {
    DocTarget { tex: engine.composite_texture, fbo: engine.composite_fbo }
}

/// Start a pass that covers the whole document and replaces what it draws
/// over — the shape of every pass into the engine's document-sized
/// framebuffers (composite, group scratch, scratch A and B).
fn doc_pass<'a, P: Uniforms>(engine: &'a EngineInner, program: &'a ShaderProgram<P>, params: P) -> Pass<'a, P> {
    engine
        .pass(program, params)
        .blend(Blend::Off)
        .viewport(0, 0, engine.doc_width as i32, engine.doc_height as i32)
}

/// Copy the document-sized texture `src` over the framebuffer `dst`.
fn copy_doc(engine: &EngineInner, src: TextureHandle, dst: FramebufferHandle, scissor: Scissor) {
    let _ = doc_pass(engine, &engine.shaders.blit, ())
        .scissor(scissor)
        .texture("u_tex", src)
        .draw(Target::Framebuffer(dst));
}

/// A layer mask as `blend.wgsl` reads it: the texture, its size, and where
/// its texel (0, 0) sits in the document (see `mask_doc_offset`).
#[derive(Clone, Copy)]
pub(crate) struct MaskRef {
    pub texture: TextureHandle,
    pub width: u32,
    pub height: u32,
    pub offset_x: f32,
    pub offset_y: f32,
}

/// `layer_id`'s mask texture placed at the given document origin, if it has
/// one. Whether the mask is enabled is the caller's question.
fn live_mask(engine: &EngineInner, layer_id: &str, offset_x: f32, offset_y: f32) -> Option<MaskRef> {
    let texture = *engine.layer_masks.get(layer_id)?;
    let (width, height) = engine.texture_pool.get_size(texture)?;
    engine.texture_pool.live(texture)?;
    Some(MaskRef { texture, width, height, offset_x, offset_y })
}

/// One source for `blend.wgsl`: a texture placed in the document, and how
/// it is combined with the target.
#[derive(Clone, Copy)]
pub(crate) struct BlendSource<'a> {
    pub texture: TextureHandle,
    /// Document position of the texture's texel (0, 0).
    pub offset: (f32, f32),
    /// Texture size in texels.
    pub size: (f32, f32),
    pub opacity: f32,
    pub is_premultiplied: bool,
    pub overlay: Option<&'a ColorOverlayDesc>,
    pub mask: Option<MaskRef>,
    /// The target before the layer's behind effects, for the blend formula
    /// to read instead of the target itself (see `capture_effect_backdrop`).
    pub backdrop: Option<TextureHandle>,
    /// Draw the source's red channel as the translucent blue mask overlay
    /// instead of blending it.
    pub is_mask_overlay: bool,
    /// Tile the source across the document (seamless pattern preview).
    pub wraps: bool,
}

impl BlendSource<'static> {
    /// An opaque, unmasked, straight-alpha source.
    pub fn new(texture: TextureHandle, offset: (f32, f32), size: (f32, f32)) -> Self {
        Self {
            texture,
            offset,
            size,
            opacity: 1.0,
            is_premultiplied: false,
            overlay: None,
            mask: None,
            backdrop: None,
            is_mask_overlay: false,
            wraps: false,
        }
    }
}

/// Which of the engine's two document-sized scratch targets a blend goes
/// through on its way to the target.
#[derive(Clone, Copy)]
pub(crate) enum Scratch {
    A,
    B,
}

/// Blend `source` over `target` with `program` (a `blend.wgsl` variant). The
/// shader reads the target, so the result is drawn into a scratch and copied
/// back. With `clip`, both passes only touch that rectangle. Returns `false`,
/// leaving the target as it was, if a texture no longer exists.
pub(crate) fn blend_through_scratch(
    engine: &EngineInner,
    program: &ShaderProgram<BlendParams>,
    source: &BlendSource,
    target: DocTarget,
    scratch: Scratch,
    clip: Option<Rect>,
) -> bool {
    let (scratch_tex, scratch_fbo) = match scratch {
        Scratch::A => (engine.scratch_texture_a, engine.scratch_fbo_a),
        Scratch::B => (engine.scratch_texture_b, engine.scratch_fbo_b),
    };
    let scissor = clip.map_or(Scissor::Off, Scissor::Rect);

    let doc_size = [engine.doc_width as f32, engine.doc_height as f32];
    let plain = BlendParams::plain(source.opacity, [source.offset.0, source.offset.1], [source.size.0, source.size.1], doc_size, engine.doc_color_mode);
    let params = BlendParams {
        src_premultiplied: i32::from(source.is_premultiplied),
        wrap_layer: i32::from(source.wraps),
        overlay_enabled: i32::from(source.overlay.is_some()),
        overlay_color: source.overlay.map_or([0.0; 3], |overlay| [overlay.color[0], overlay.color[1], overlay.color[2]]),
        overlay_opacity: source.overlay.map_or(0.0, |overlay| overlay.opacity),
        has_mask: i32::from(source.mask.is_some()),
        mask_size: source.mask.map_or([0.0; 2], |mask| [mask.width as f32, mask.height as f32]),
        mask_offset: source.mask.map_or([0.0; 2], |mask| [mask.offset_x, mask.offset_y]),
        mask_overlay: i32::from(source.is_mask_overlay),
        has_backdrop: i32::from(source.backdrop.is_some()),
        ..plain
    };
    let mut pass = doc_pass(engine, program, params)
        .scissor(scissor)
        .texture("u_srcTex", source.texture)
        .texture("u_dstTex", target.tex);
    // A sampler the draw does not read is left unbound: every pass unbinds
    // what it bound when it ends, so no unit outlives its pass holding a
    // texture a later draw could render into (#1414).
    if let Some(mask) = source.mask {
        pass = pass.texture("u_maskTex", mask.texture);
    }
    if let Some(backdrop) = source.backdrop {
        pass = pass.texture("u_backdropTex", backdrop);
    }
    if !pass.draw(Target::Framebuffer(scratch_fbo)) {
        return false;
    }
    copy_doc(engine, scratch_tex, target.fbo, scissor);
    true
}

/// Whether layers tile across the document (seamless pattern with wrap).
fn layers_wrap(engine: &EngineInner) -> bool {
    engine.overlays.seamless_pattern && engine.overlays.seamless_wrap
}

/// Blend a layer-like source onto `target` using the blend shader variant
/// specialized for `blend_mode`.
fn blend_onto_target(
    engine: &EngineInner,
    source: &BlendSource,
    blend_mode: i32,
    target: DocTarget,
    clip: Option<Rect>,
) -> Result<(), String> {
    let program = engine.shaders.blend_for_mode(blend_mode)?;
    let source = BlendSource { wraps: layers_wrap(engine), ..*source };
    blend_through_scratch(engine, &program, &source, target, Scratch::A, clip);
    Ok(())
}

/// `blend_onto_target` for the live compositor, touching only the source's
/// rectangle (clipped to the document). Outside it the blend shader returns
/// the destination texel unchanged, so skipping those texels gives the same
/// target as a full-document pass, at the cost of the layer's area instead
/// of the document's. With seamless wrap on the layer can land anywhere, so
/// the full pass runs.
fn blend_layer_rect_onto_target(
    engine: &EngineInner,
    source: &BlendSource,
    blend_mode: i32,
    target: DocTarget,
) -> Result<(), String> {
    if layers_wrap(engine) {
        return blend_onto_target(engine, source, blend_mode, target, None);
    }
    let x0 = source.offset.0.floor() as i32;
    let y0 = source.offset.1.floor() as i32;
    let x1 = (source.offset.0 + source.size.0).ceil() as i32;
    let y1 = (source.offset.1 + source.size.1).ceil() as i32;
    let rect = Rect::new(x0, y0, (x1 - x0).max(0) as u32, (y1 - y0).max(0) as u32);
    let Some(clip) = fx_extent::clip_to_document(rect, engine.doc_width, engine.doc_height) else {
        return Ok(());
    };
    blend_onto_target(engine, source, blend_mode, target, Some(clip))
}

/// One open adjusted-group accumulation on the compositor's group stack.
/// `skip == true` means this group's content was restored directly from
/// its pre-adjustment cache (its children were not re-rendered this frame).
struct GroupFrame {
    id: String,
    target: DocTarget,
    skip: bool,
}

/// Get (allocating or resizing on demand) the persistent scratch
/// (texture, FBO) pair for nesting depth `depth`, cleared to transparent.
/// Depth 0 is the outermost currently-open adjusted group; a group nested
/// inside another gets the next depth's scratch instead of colliding with
/// its ancestor's (#857).
fn acquire_group_scratch_level(engine: &mut EngineInner, depth: usize) -> Result<DocTarget, String> {
    let doc_w = engine.doc_width;
    let doc_h = engine.doc_height;
    while engine.groups.scratch_levels.len() <= depth {
        let tex = engine.texture_pool.acquire(doc_w, doc_h)?;
        let fbo = engine.fbo_pool.create()?;
        if let Some(gl_tex) = engine.texture_pool.get(tex).cloned() {
            engine.fbo_pool.attach_texture(fbo, &gl_tex);
        }
        engine.groups.scratch_levels.push((tex, fbo));
    }
    let (mut tex, fbo) = engine.groups.scratch_levels[depth];
    if engine.texture_pool.get_size(tex) != Some((doc_w, doc_h)) {
        engine.texture_pool.release(tex);
        tex = engine.texture_pool.acquire(doc_w, doc_h)?;
        if let Some(gl_tex) = engine.texture_pool.get(tex).cloned() {
            engine.fbo_pool.attach_texture(fbo, &gl_tex);
        }
        engine.groups.scratch_levels[depth] = (tex, fbo);
    }
    Ok(DocTarget { tex, fbo })
}

/// Clear a scratch target to transparent.
fn clear_target(engine: &EngineInner, target: DocTarget) {
    engine.gpu().clear(target.tex, TRANSPARENT);
}

/// Get (allocating or resizing on demand) the persistent pre-adjustment
/// cache texture for `group_id`.
fn get_or_create_pre_adj_cache(engine: &mut EngineInner, group_id: &str) -> Result<TextureHandle, String> {
    let doc_w = engine.doc_width;
    let doc_h = engine.doc_height;
    if let Some(&tex) = engine.groups.pre_adj_cache.get(group_id) {
        if engine.texture_pool.get_size(tex) == Some((doc_w, doc_h)) {
            return Ok(tex);
        }
        engine.texture_pool.release(tex);
        engine.groups.pre_adj_cache.remove(group_id);
    }
    let tex = engine.texture_pool.acquire(doc_w, doc_h)?;
    engine.groups.pre_adj_cache.insert(group_id.to_string(), tex);
    Ok(tex)
}

/// Copy a group's freshly-composited children into its persistent
/// pre-adjustment cache, so a later frame that only changes adjustment
/// values (not children) can restore from it instead of re-blending.
fn refresh_pre_adj_cache(engine: &mut EngineInner, group_id: &str, src_tex: TextureHandle) {
    let Ok(cache_tex) = get_or_create_pre_adj_cache(engine, group_id) else {
        return;
    };
    let _ = engine
        .pass(&engine.shaders.blit, ())
        .blend(Blend::Off)
        .texture("u_tex", src_tex)
        .draw(Target::Texture(cache_tex));
}

/// A copy of `target` taken before a non-Normal layer draws its behind
/// effects, for its blend to read as the backdrop (`u_backdropTex` in
/// `blend.wgsl`). Normal needs none: its result doesn't depend on the
/// backdrop's colour. The caller releases the texture.
fn capture_effect_backdrop(engine: &mut EngineInner, blend_mode: i32, has_behind_effects: bool, target: DocTarget) -> Option<TextureHandle> {
    if blend_mode == 0 || !has_behind_effects {
        return None;
    }
    let copy = engine.texture_pool.acquire(engine.doc_width, engine.doc_height).ok()?;
    let is_copied = engine
        .pass(&engine.shaders.blit, ())
        .blend(Blend::Off)
        .texture("u_tex", target.tex)
        .draw(Target::Texture(copy));
    if !is_copied {
        engine.texture_pool.release(copy);
        return None;
    }
    Some(copy)
}

/// Restore a group's cached pre-adjustment pixels into its live scratch
/// target, skipping re-rendering of its children.
fn restore_pre_adj_cache(engine: &EngineInner, cache_tex: TextureHandle, target: DocTarget) {
    copy_doc(engine, cache_tex, target.fbo, Scissor::Off);
}

/// Render the mask as a translucent blue overlay on top of the composite.
/// Used during mask edit mode so the user can see what's under the mask.
fn render_mask_overlay(engine: &EngineInner, mask: MaskRef) {
    let source = BlendSource {
        is_mask_overlay: true,
        ..BlendSource::new(mask.texture, (mask.offset_x, mask.offset_y), (mask.width as f32, mask.height as f32))
    };
    blend_through_scratch(engine, &engine.shaders.blend_normal, &source, main_target(engine), Scratch::A, None);
}

/// Draw the mask edit overlay for `mask_edit_id` if that layer is routed
/// (directly or through nested adjusted groups, #857) into `group_id`.
fn render_routed_mask_edit_overlay(
    engine: &mut EngineInner,
    mask_edit_id: Option<&str>,
    group_id: &str,
    child_to_group: &HashMap<String, String>,
) {
    let Some(edit_id) = mask_edit_id else { return };
    let mut parent = child_to_group.get(edit_id);
    while let Some(gid) = parent {
        if gid == group_id {
            break;
        }
        parent = child_to_group.get(gid);
    }
    if parent.is_none() {
        return;
    }
    let Some(layer) = engine.layer_stack.iter().find(|l| l.id == edit_id) else { return };
    if !layer.visible || layer.opacity < 1e-7 {
        return;
    }
    let (offset_x, offset_y) = mask_doc_offset(layer.layer_type, layer.x as f32, layer.y as f32);
    let Some(mask) = live_mask(engine, edit_id, offset_x, offset_y) else { return };
    render_mask_overlay(engine, mask);
}

/// Render the quick mask as a translucent blue overlay on top of the composite.
/// Blue covers unselected areas (mask=0), selected areas (mask=255) are clear.
fn render_quick_mask_overlay(engine: &EngineInner) {
    let Some(texture) = engine.quick_mask_texture else { return };
    let (width, height) = engine.texture_pool.get_size(texture).unwrap_or((engine.doc_width, engine.doc_height));
    render_mask_overlay(engine, MaskRef { texture, width, height, offset_x: 0.0, offset_y: 0.0 });
}

/// Render (layer + pending stroke) into a scratch texture via the
/// source-over composite shader, matching what `end_stroke` will bake into
/// the layer. Returns the merged texture handle (caller must release), or
/// `None` if the stroke texture size doesn't match the layer.
fn render_layer_plus_stroke(
    engine: &mut EngineInner,
    layer_handle: TextureHandle,
    stroke_handle: TextureHandle,
    tw: u32,
    th: u32,
) -> Option<TextureHandle> {
    if engine.texture_pool.get_size(stroke_handle).map_or(true, |(w, h)| w != tw || h != th) {
        return None;
    }
    engine.texture_pool.live(layer_handle)?;
    engine.texture_pool.live(stroke_handle)?;
    let merged = engine.texture_pool.acquire(tw, th).ok()?;

    let is_drawn = engine
        .pass(&engine.shaders.composite, CompositeParams { opacity: 1.0 })
        .blend(Blend::Off)
        .texture("u_srcTex", stroke_handle)
        .texture("u_dstTex", layer_handle)
        .draw(Target::Texture(merged));
    if !is_drawn {
        engine.texture_pool.release(merged);
        return None;
    }
    Some(merged)
}

/// Copy `src_handle` with the layer mask multiplied into its alpha, for the
/// effect passes. Glow, shadow and stroke read the layer's alpha to build
/// their outline, so without this they traced pixels the mask hides (#977).
/// Returns a pooled texture the caller releases, or `None` on failure.
fn render_layer_masked_for_effects(
    engine: &mut EngineInner,
    src_handle: TextureHandle,
    tw: u32,
    th: u32,
    layer_x: f32,
    layer_y: f32,
    mask: MaskRef,
) -> Option<TextureHandle> {
    engine.texture_pool.live(src_handle)?;
    let masked = engine.texture_pool.acquire(tw, th).ok()?;

    let is_drawn = engine
        .pass(&engine.shaders.layer_mask_apply, LayerMaskApplyParams {
            layer_offset: [layer_x, layer_y],
            layer_size: [tw as f32, th as f32],
            mask_offset: [mask.offset_x, mask.offset_y],
            mask_size: [mask.width as f32, mask.height as f32],
        })
        .blend(Blend::Off)
        .texture("u_srcTex", src_handle)
        .texture("u_maskTex", mask.texture)
        .draw(Target::Texture(masked));
    if !is_drawn {
        engine.texture_pool.release(masked);
        return None;
    }
    Some(masked)
}

/// A texture holding a layer's silhouette, placed at (`x`, `y`) in document
/// pixels.
#[derive(Clone, Copy)]
struct EffectSource {
    handle: TextureHandle,
    x: f32,
    y: f32,
    width: u32,
    height: u32,
}

/// Render the effects drawn behind the layer, in order: outer glow, drop
/// shadow, then an outside Stroke (inside and centre strokes are drawn on
/// top of the layer by the caller). The glow and shadow are cast by
/// everything the layer shows, so an outside or centre Stroke grows the
/// silhouette they are built from; built from the layer's pixels alone, the
/// shadow started inside the outline and peeked out past it with a notch at
/// the corner, and the glow sat under the stroke. The outside stroke itself
/// runs under the layer's anti-aliased edge and is knocked out by the
/// layer's coverage, so no backdrop seam shows between shape and outline.
/// Live compositing, export and Rasterize Layer Style all come through here.
fn render_behind_effects(
    engine: &mut EngineInner,
    src: EffectSource,
    outer_glow: Option<&GlowDesc>,
    drop_shadow: Option<&ShadowDesc>,
    stroke: Option<&StrokeDesc>,
    layer_opacity: f32,
    out: &mut EffectOut,
) {
    if outer_glow.is_some() || drop_shadow.is_some() {
        let stroked = stroke.and_then(|s| render_stroke_silhouette(engine, src, s));
        let cast = stroked.unwrap_or(src);
        if let Some(glow) = outer_glow {
            render_glow(engine, cast.handle, cast.width, cast.height, glow, 0, cast.x, cast.y, out);
        }
        if let Some(shadow) = drop_shadow {
            render_shadow(engine, cast.handle, cast.width, cast.height, shadow, cast.x, cast.y, layer_opacity, out);
        }
        if let Some(s) = stroked {
            engine.texture_pool.release(s.handle);
        }
    }
    if let Some(stroke) = stroke.filter(|s| is_behind_stroke(s)) {
        render_stroke(engine, src.handle, src.width, src.height, stroke, src.x, src.y, layer_opacity, out);
    }
}

/// Render `src`'s alpha grown by the part of `stroke` outside the layer
/// into a pooled texture covering the layer plus the stroke's reach — not
/// the document, so a layer hanging off the canvas still casts its whole
/// shadow. Uses the same two algorithms `render_stroke` picks between, so
/// the silhouette matches the drawn ring. Returns `None` (cast from `src`)
/// when the stroke adds nothing outside the layer or a texture can't be had.
fn render_stroke_silhouette(engine: &mut EngineInner, src: EffectSource, stroke: &StrokeDesc) -> Option<EffectSource> {
    let reach = stroke.outside_reach()?;
    let rect = lopsy_core::layer::stroke_silhouette_rect(
        lopsy_core::layer::DocRect { x: src.x, y: src.y, width: src.width, height: src.height },
        reach,
    );
    engine.texture_pool.live(src.handle)?;
    let out = engine.texture_pool.acquire(rect.width, rect.height).ok()?;
    let frame = SilhouetteFrame { src: src.handle, src_w: src.width, src_h: src.height, pad_x: src.x - rect.x, pad_y: src.y - rect.y, w: rect.width, h: rect.height };

    // Units 0 and 1 may hold a texture the pool just handed back as `out`.
    let result = silhouette_by_band(engine, &frame, stroke, reach, out);

    match result {
        Some(handle) => Some(EffectSource { handle, x: rect.x, y: rect.y, width: rect.width, height: rect.height }),
        None => {
            engine.texture_pool.release(out);
            None
        }
    }
}

/// The source layer and the padded region a silhouette is rendered into.
struct SilhouetteFrame {
    src: TextureHandle,
    src_w: u32,
    src_h: u32,
    /// The layer's offset inside the region.
    pad_x: f32,
    pad_y: f32,
    w: u32,
    h: u32,
}

fn stroke_position_index(stroke: &StrokeDesc) -> i32 {
    match stroke.position {
        lopsy_core::layer::StrokePosition::Outside => 0,
        lopsy_core::layer::StrokePosition::Inside => 1,
        lopsy_core::layer::StrokePosition::Center => 2,
    }
}

/// Stroke silhouette: extract alpha, the two-pass Euclidean band
/// (`separable_edt.wgsl`), then `stroke_apply.wgsl` folds the ring into the
/// layer's alpha. Ping-pongs
/// between `out` and one more pooled texture; returns whichever holds the
/// result and releases the other.
fn silhouette_by_band(
    engine: &mut EngineInner,
    frame: &SilhouetteFrame,
    stroke: &StrokeDesc,
    reach: f32,
    out: TextureHandle,
) -> Option<TextureHandle> {
    let tmp = engine.texture_pool.acquire(frame.w, frame.h).ok()?;
    if !engine.texture_pool.contains(out) || !engine.texture_pool.contains(tmp) {
        engine.texture_pool.release(tmp);
        return None;
    }
    let (fw, fh) = (frame.w as f32, frame.h as f32);

    // Layer alpha placed in the padded region → out.
    let _ = alpha_extract_pass(engine, frame.src, (frame.pad_x, frame.pad_y), (frame.src_w as f32, frame.src_h as f32), (fw, fh), false)
        .draw(Target::Texture(out));

    // Euclidean band: out → tmp (rows) → out (columns).
    for (read, write, pass) in [(out, tmp, StrokeBandPass::Rows), (tmp, out, StrokeBandPass::Columns)] {
        let _ = stroke_band_pass(engine, read, pass, reach, false).draw(Target::Texture(write));
    }

    // Band (out) + layer → silhouette (tmp).
    let _ = engine
        .pass(&engine.shaders.stroke_apply, StrokeApplyParams {
            stroke_color: [stroke.color[0], stroke.color[1], stroke.color[2], stroke.color[3]],
            opacity: stroke.opacity,
            position: 0,
            orig_offset: [frame.pad_x, frame.pad_y],
            orig_size: [frame.src_w as f32, frame.src_h as f32],
            doc_size: [fw, fh],
            silhouette: 1,
            // An outside ring covers the anti-aliased edge here just as when drawn.
            knockout: is_behind_stroke(stroke) as i32,
            layer_opacity: 1.0,
        })
        .blend(Blend::Off)
        .texture("u_bandTex", out)
        .texture("u_origTex", frame.src)
        .draw(Target::Texture(tmp));

    engine.texture_pool.release(out);
    Some(tmp)
}

/// The layer's alpha (inverted with `invert`) at its place in a region of
/// `region_size`, through `glow.wgsl`'s raw-alpha mode.
fn alpha_extract_pass<'a>(
    engine: &'a EngineInner,
    layer: TextureHandle,
    offset: (f32, f32),
    size: (f32, f32),
    region_size: (f32, f32),
    invert: bool,
) -> Pass<'a, GlowParams> {
    let params = GlowParams {
        has_orig_tex: 0,
        glow_color: [0.0; 4],
        size: 0.0,
        spread: 0.0,
        opacity: 0.0,
        texel_size: [0.0; 2],
        src_offset: [offset.0, offset.1],
        src_size: [size.0, size.1],
        doc_size: [region_size.0, region_size.1],
        mode: i32::from(invert),
        raw_alpha: 1,
        orig_offset: [0.0; 2],
        orig_size: [0.0; 2],
    };
    engine
        .pass(&engine.shaders.glow, params)
        .blend(Blend::Off)
        .texture("u_srcTex", layer)
        .sampler_unit("u_origTex", 0)
}

/// Blur the alpha in scratch B with a separable Gaussian, through scratch A.
fn blur_scratch_b(engine: &EngineInner, blur_radius: u32) {
    let r = blur_radius.min(63);
    let kernel = lopsy_core::filters::blur::gaussian_kernel(r);
    // Half-kernel from the centre out: weights[0] is the centre and
    // weights[i] the tap at offset ±i.
    let mut weights = [0.0f32; 64];
    for (i, weight) in weights.iter_mut().enumerate() {
        *weight = kernel.get(r as usize + i).copied().unwrap_or(0.0);
    }
    let steps = [
        (engine.scratch_texture_b, engine.scratch_fbo_a, [1.0, 0.0]),
        (engine.scratch_texture_a, engine.scratch_fbo_b, [0.0, 1.0]),
    ];
    for (read, write, direction) in steps {
        let params = GaussianBlurParams { direction, weights: Vec4Array::from_floats(&weights), radius: r as i32 };
        let _ = doc_pass(engine, &engine.shaders.gaussian_blur, params)
            .texture("u_tex", read)
            .draw(Target::Framebuffer(write));
    }
}

/// `glow.wgsl`'s uniforms for colouring `glow` straight from the layer's
/// own alpha: no raw-alpha output and no separate masking texture.
fn glow_params(engine: &EngineInner, glow: &GlowDesc, mode: i32, tw: u32, th: u32, layer_x: f32, layer_y: f32) -> GlowParams {
    GlowParams {
        has_orig_tex: 0,
        glow_color: [glow.color[0], glow.color[1], glow.color[2], glow.color[3]],
        size: glow.size,
        spread: glow.spread,
        opacity: glow.opacity,
        texel_size: [1.0 / tw as f32, 1.0 / th as f32],
        src_offset: [layer_x, layer_y],
        src_size: [tw as f32, th as f32],
        doc_size: [engine.doc_width as f32, engine.doc_height as f32],
        mode,
        raw_alpha: 0,
        orig_offset: [0.0; 2],
        orig_size: [0.0; 2],
    }
}

/// Render outer or inner glow.
fn render_glow(engine: &mut EngineInner, tex_handle: TextureHandle, tw: u32, th: u32, glow: &GlowDesc, mode: i32, layer_x: f32, layer_y: f32, out: &mut EffectOut) {
    let blur_radius = glow.size.ceil() as u32;
    if !engine.texture_pool.contains(tex_handle) {
        return;
    }
    let scratch_a = Target::Framebuffer(engine.scratch_fbo_a);
    let scratch_b = Target::Framebuffer(engine.scratch_fbo_b);
    let direct = glow_params(engine, glow, mode, tw, th, layer_x, layer_y);

    if blur_radius < 2 {
        // Size 1 or less: no blur (at radius 1 the Gaussian's sigma leaves
        // about 1% at the edge). The shader draws a one-pixel rim, inside
        // for an inner glow and outside for an outer one, at `size`'s share.
        let _ = doc_pass(engine, &engine.shaders.glow, direct)
            .texture("u_srcTex", tex_handle)
            .sampler_unit("u_origTex", 0)
            .clear(TRANSPARENT)
            .draw(scratch_a);
    } else {
        // Phase 1: extract raw alpha (outer) or inverted alpha (inner) → scratch_b
        let _ = doc_pass(engine, &engine.shaders.glow, GlowParams { raw_alpha: 1, ..direct })
            .texture("u_srcTex", tex_handle)
            .sampler_unit("u_origTex", 0)
            .clear(TRANSPARENT)
            .draw(scratch_b);

        // Phase 2: separable Gaussian blur
        blur_scratch_b(engine, blur_radius);

        // Phase 3: apply spread + masking + color → scratch_a. The blurred
        // alpha in scratch_b is a document-sized source; the original layer
        // masks it through u_origTex.
        let masked = GlowParams {
            has_orig_tex: 1,
            orig_offset: [layer_x, layer_y],
            orig_size: [tw as f32, th as f32],
            src_offset: [0.0, 0.0],
            src_size: [engine.doc_width as f32, engine.doc_height as f32],
            ..direct
        };
        let _ = doc_pass(engine, &engine.shaders.glow, masked)
            .texture("u_srcTex", engine.scratch_texture_b)
            .texture("u_origTex", tex_handle)
            .clear(TRANSPARENT)
            .draw(scratch_a);
    }

    let src_rect = Rect::new(layer_x as i32, layer_y as i32, tw, th);
    emit_effect(engine, out, || if mode == 0 { fx_extent::outer_glow_extent(src_rect, glow) } else { fx_extent::inner_glow_extent(src_rect) });
}

/// Render drop shadow.
fn render_shadow(engine: &mut EngineInner, tex_handle: TextureHandle, tw: u32, th: u32, shadow: &ShadowDesc, layer_x: f32, layer_y: f32, layer_opacity: f32, out: &mut EffectOut) {
    let blur_radius = shadow.blur.ceil() as u32;
    if !engine.texture_pool.contains(tex_handle) {
        return;
    }
    let scratch_a = Target::Framebuffer(engine.scratch_fbo_a);
    let scratch_b = Target::Framebuffer(engine.scratch_fbo_b);
    // The shadow coloured straight from the layer's alpha, with no knockout.
    let direct = ShadowParams {
        shadow_color: [shadow.color[0], shadow.color[1], shadow.color[2], shadow.color[3]],
        offset: [shadow.offset_x, shadow.offset_y],
        spread: shadow.spread,
        opacity: shadow.opacity,
        texel_size: [1.0 / tw as f32, 1.0 / th as f32],
        src_offset: [layer_x, layer_y],
        src_size: [tw as f32, th as f32],
        doc_size: [engine.doc_width as f32, engine.doc_height as f32],
        knockout: 0,
        layer_opacity,
        raw_alpha: 0,
    };

    if blur_radius == 0 {
        // No blur: single pass with spread + knockout + color → scratch_a
        let _ = doc_pass(engine, &engine.shaders.shadow, ShadowParams { knockout: 1, ..direct })
            .texture("u_srcTex", tex_handle)
            .clear(TRANSPARENT)
            .draw(scratch_a);
    } else {
        // Phase 1: extract raw alpha silhouette → scratch_b
        let _ = doc_pass(engine, &engine.shaders.shadow, ShadowParams { raw_alpha: 1, ..direct })
            .texture("u_srcTex", tex_handle)
            .clear(TRANSPARENT)
            .draw(scratch_b);

        // Phase 2: separable Gaussian blur
        blur_scratch_b(engine, blur_radius);

        // Phase 3: apply spread + color to blurred alpha → scratch_a. The
        // blurred alpha in scratch_b is a document-sized source that already
        // carries the shadow's offset.
        let blurred = ShadowParams {
            src_offset: [0.0, 0.0],
            src_size: [engine.doc_width as f32, engine.doc_height as f32],
            offset: [0.0, 0.0],
            ..direct
        };
        let _ = doc_pass(engine, &engine.shaders.shadow, blurred)
            .texture("u_srcTex", engine.scratch_texture_b)
            .clear(TRANSPARENT)
            .draw(scratch_a);
    }

    let src_rect = Rect::new(layer_x as i32, layer_y as i32, tw, th);
    emit_effect(engine, out, || fx_extent::drop_shadow_extent(src_rect, shadow));
}

/// Render stroke effect using proper hard-edge distance check.
/// Outside strokes are composited behind their layer (after the drop shadow),
/// inside and center strokes on top of it.
fn is_behind_stroke(stroke: &StrokeDesc) -> bool {
    stroke.position == lopsy_core::layer::StrokePosition::Outside
}

fn render_stroke(engine: &mut EngineInner, tex_handle: TextureHandle, tw: u32, th: u32, stroke: &StrokeDesc, layer_x: f32, layer_y: f32, layer_opacity: f32, out: &mut EffectOut) {
    let position = stroke_position_index(stroke);
    let src_rect = Rect::new(layer_x as i32, layer_y as i32, tw, th);
    let half_w = if position == 2 { stroke.width * 0.5 } else { stroke.width };

    if !engine.texture_pool.contains(tex_handle) {
        return;
    }
    let layer = StrokeLayer { texture: tex_handle, x: layer_x, y: layer_y, width: tw, height: th, opacity: layer_opacity };

    // Every width goes through the two-pass Euclidean band, O(r) per pixel
    // per pass. Narrow strokes used a single-pass brute-force search
    // (stroke_edt.glsl) that drew nothing on NVIDIA under ANGLE/Vulkan
    // (#1640); the band gives the same pixels (lopsy-core stroke_band tests).
    // For center strokes, handle outside and inside halves separately.
    // Outside: band around the opaque pixels → stroke where in band && !original
    // Inside: band around the transparent pixels → stroke where in band && original

    let do_outside = position == 0 || position == 2;
    let do_inside = position == 1 || position == 2;
    let is_inside_only = do_inside && !do_outside;

    // Extract alpha → scratch_b (or inverted alpha for inside-only)
    render_stroke_extract_alpha(engine, &layer, is_inside_only);

    // scratch_b → scratch_a → scratch_b. For inverted alpha (inner
    // stroke), texels beyond the edge are "outside the layer": seeds.
    render_stroke_band(engine, half_w, is_inside_only);

    // Apply stroke: read band (scratch_b) + original → scratch_a
    render_stroke_apply(engine, &layer, stroke, i32::from(is_inside_only), is_behind_stroke(stroke));

    // For center stroke: also need the inside half
    if do_outside && do_inside {
        // First half (outside) is in scratch_a, blend it onto composite
        emit_effect(engine, out, || fx_extent::stroke_extent(src_rect, stroke));

        // Now do inside half: extract inverted alpha, band, apply
        render_stroke_extract_alpha(engine, &layer, true);
        render_stroke_band(engine, half_w, true);
        render_stroke_apply(engine, &layer, stroke, 1, false);
    }

    emit_effect(engine, out, || fx_extent::stroke_extent(src_rect, stroke));
}

/// The layer a stroke is traced around.
struct StrokeLayer {
    texture: TextureHandle,
    x: f32,
    y: f32,
    width: u32,
    height: u32,
    /// Opacity the layer itself is composited with.
    opacity: f32,
}

/// Layer alpha (inverted for an inside stroke) at the layer's position →
/// scratch_b.
fn render_stroke_extract_alpha(engine: &EngineInner, layer: &StrokeLayer, invert: bool) {
    let doc = (engine.doc_width as f32, engine.doc_height as f32);
    let _ = alpha_extract_pass(engine, layer.texture, (layer.x, layer.y), (layer.width as f32, layer.height as f32), doc, invert)
        .viewport(0, 0, engine.doc_width as i32, engine.doc_height as i32)
        .clear(TRANSPARENT)
        .draw(Target::Framebuffer(engine.scratch_fbo_b));
}

#[derive(Clone, Copy)]
enum StrokeBandPass {
    Rows,
    Columns,
}

/// One `separable_edt.wgsl` pass of the band within `reach` of the seeds
/// (texels with alpha ≥ 0.5) in `read`.
fn stroke_band_pass<'a>(engine: &'a EngineInner, read: TextureHandle, pass: StrokeBandPass, reach: f32, is_oob_seed: bool) -> Pass<'a, SeparableEdtParams> {
    engine
        .pass(&engine.shaders.separable_edt, SeparableEdtParams {
            pass: matches!(pass, StrokeBandPass::Columns) as i32,
            radius: lopsy_core::stroke_band::search_radius(reach) as i32,
            reach_sq: reach * reach,
            oob_seed: is_oob_seed as i32,
        })
        .blend(Blend::Off)
        .texture("u_tex", read)
}

/// Replace the seed alpha in scratch_b with the band within `reach` of it
/// (alpha 1 inside, 0 outside), going through scratch_a.
fn render_stroke_band(engine: &EngineInner, reach: f32, is_oob_seed: bool) {
    let passes = [
        (engine.scratch_texture_b, engine.scratch_fbo_a, StrokeBandPass::Rows),
        (engine.scratch_texture_a, engine.scratch_fbo_b, StrokeBandPass::Columns),
    ];
    for (read, write, pass) in passes {
        let _ = stroke_band_pass(engine, read, pass, reach, is_oob_seed)
            .viewport(0, 0, engine.doc_width as i32, engine.doc_height as i32)
            .draw(Target::Framebuffer(write));
    }
}

/// Band (scratch_b) + the original layer → the coloured stroke in scratch_a.
fn render_stroke_apply(engine: &EngineInner, layer: &StrokeLayer, stroke: &StrokeDesc, apply_position: i32, knockout: bool) {
    let _ = doc_pass(engine, &engine.shaders.stroke_apply, StrokeApplyParams {
        stroke_color: [stroke.color[0], stroke.color[1], stroke.color[2], stroke.color[3]],
        opacity: stroke.opacity,
        position: apply_position,
        orig_offset: [layer.x, layer.y],
        orig_size: [layer.width as f32, layer.height as f32],
        doc_size: [engine.doc_width as f32, engine.doc_height as f32],
        silhouette: 0,
        knockout: knockout as i32,
        layer_opacity: layer.opacity,
    })
        .texture("u_bandTex", engine.scratch_texture_b)
        .texture("u_origTex", layer.texture)
        .clear(TRANSPARENT)
        .draw(Target::Framebuffer(engine.scratch_fbo_a));
}

/// Composite every visible layer (with effects and group adjustments) into
/// the composite texture over the background colour. Shared by the 8- and 16-bit export paths; unlike
/// `composite` it has no in-progress stroke / preview handling and no
/// group pre-adjustment cache.
fn composite_layers_for_export(engine: &mut EngineInner, output: ExportOutput) -> Result<(), String> {
    composite_layers_for_export_with(engine, ExportFinish::Full { with_adjustments: false, output })
}

/// How far `composite_layers_for_export_with` takes the composite.
#[derive(Clone, Copy, PartialEq)]
enum ExportFinish {
    /// Every stage the export applies after the layers, the image
    /// adjustments only `with_adjustments`, and with the working space the
    /// output step for `output`.
    Full { with_adjustments: bool, output: ExportOutput },
    /// As `Full`, but stopping before the output step: with the working
    /// space the composite is left rendered linear Rec. 2020, for a sized
    /// export to resample before its own output step.
    Rendered { with_adjustments: bool },
    /// The blended layers only: no RAW develop or any later stage.
    LayersOnly,
}

/// What an export's pixels are for, when the document has the working
/// space: the output step's target, whether they are read as 8 bits
/// (dithered, for a RAW photo), and for an HDR target its peak in units of
/// SDR white (ignored for an SDR one).
#[derive(Clone, Copy, PartialEq)]
pub struct ExportOutput {
    pub target: lopsy_core::output::OutputTarget,
    pub is_8bit: bool,
    pub peak: f32,
}

impl ExportOutput {
    /// An SDR export's output.
    const fn sdr(target: lopsy_core::output::OutputTarget, is_8bit: bool) -> Self {
        ExportOutput { target, is_8bit, peak: 1.0 }
    }
}

/// The document's layers composited into the composite texture, before the
/// RAW develop stage and everything after it: for a RAW document, camera
/// RGB at the as-shot white balance. The next frame rebuilds the live
/// composite.
pub fn composite_layers_only(engine: &mut EngineInner) -> Result<(), String> {
    let result = composite_layers_for_export_with(engine, ExportFinish::LayersOnly);
    engine.needs_recomposite = true;
    result
}

fn composite_layers_for_export_with(engine: &mut EngineInner, finish: ExportFinish) -> Result<(), String> {
    let doc_w = engine.doc_width;
    let doc_h = engine.doc_height;
    engine.ensure_scratch_size(doc_w, doc_h)?;

    begin_composite(engine);

    let child_to_group: HashMap<String, String> = engine.groups.adjustments.iter()
        .flat_map(|(gid, ga)| ga.child_ids.iter().map(move |cid| (cid.clone(), gid.clone())))
        .collect();
    // No pre-adjustment cache here (export is a one-shot render, not a
    // per-frame loop), but nested adjusted groups still need their own
    // scratch per depth rather than colliding on a single slot (#857).
    let mut group_stack: Vec<GroupFrame> = Vec::new();

    let layer_info: Vec<_> = engine.layer_stack.iter().map(|layer| {
        let (mask_offset_x, mask_offset_y) = in_region(engine, mask_doc_offset(layer.layer_type, layer.x as f32, layer.y as f32));
        let is_mask_enabled = layer.mask.as_ref().map_or(false, |m| m.enabled);
        let mask_info = live_mask(engine, &layer.id, mask_offset_x, mask_offset_y).filter(|_| is_mask_enabled);
        let (layer_x, layer_y) = in_region(engine, (layer.x as f32, layer.y as f32));
        (layer.id.clone(), layer.layer_type, layer.visible, layer.opacity, layer.blend_mode as i32, layer_x, layer_y, layer.width as f32, layer.height as f32, layer.effects.clone(), mask_info)
    }).collect();

    for (layer_id, layer_type, visible, opacity, blend_mode, layer_x, layer_y, layer_w, layer_h, effects, mask_arg) in &layer_info {
        let mask_arg = *mask_arg;
        if !visible || *opacity < 1e-7 {
            if *layer_type == lopsy_core::layer::LayerType::Group
                && group_stack.last().map(|f| f.id.as_str()) == Some(layer_id.as_str())
            {
                group_stack.pop();
            }
            continue;
        }

        if *layer_type == lopsy_core::layer::LayerType::Group {
            if group_stack.last().map(|f| f.id.as_str()) == Some(layer_id.as_str()) {
                let frame = group_stack.pop().expect("checked by the condition above");
                if let Some(ga) = engine.groups.adjustments.get(layer_id) {
                    let adj = ga.adjustments.clone();
                    apply_adjustments_to_texture(engine, frame.target, &adj, OverWhite::Clipped);
                }
                // Same opacity / blend mode / mask handling as the live
                // compositor, so exports match the canvas. Blend onto the
                // new stack top (an ancestor group still open) or the main
                // composite if this group isn't nested inside another.
                let dest = group_stack.last().map(|f| f.target).unwrap_or_else(|| main_target(engine));
                let source = BlendSource {
                    opacity: *opacity,
                    mask: mask_arg,
                    ..BlendSource::new(frame.target.tex, (0.0, 0.0), (doc_w as f32, doc_h as f32))
                };
                blend_onto_target(engine, &source, *blend_mode, dest, None)?;
            }
            continue;
        }

        let target = if let Some(gid) = child_to_group.get(layer_id) {
            let top_matches = group_stack.last().map(|f| f.id.as_str()) == Some(gid.as_str());
            if top_matches {
                group_stack.last().unwrap().target
            } else {
                let depth = group_stack.len();
                let scratch_target = acquire_group_scratch_level(engine, depth)?;
                clear_target(engine, scratch_target);
                group_stack.push(GroupFrame { id: gid.clone(), target: scratch_target, skip: false });
                scratch_target
            }
        } else {
            main_target(engine)
        };

        let tex_handle = match engine.layer_textures.get(layer_id) { Some(&h) => h, None => continue };
        let (tw, th) = engine.texture_pool.get_size(tex_handle).unwrap_or((*layer_w as u32, *layer_h as u32));

        let has_shape_effects = [
            effects.outer_glow.as_ref().map(|g| g.enabled),
            effects.inner_glow.as_ref().map(|g| g.enabled),
            effects.drop_shadow.as_ref().map(|d| d.enabled),
            effects.stroke.as_ref().map(|st| st.enabled),
        ].into_iter().any(|e| e == Some(true));
        let masked_effect_handle = match (mask_arg, has_shape_effects) {
            (Some(mask), true) => render_layer_masked_for_effects(engine, tex_handle, tw, th, *layer_x, *layer_y, mask),
            _ => None,
        };
        let fx_handle = masked_effect_handle.unwrap_or(tex_handle);

        let has_behind_effects = effects.outer_glow.as_ref().is_some_and(|g| g.enabled)
            || effects.drop_shadow.as_ref().is_some_and(|d| d.enabled)
            || effects.stroke.as_ref().is_some_and(|st| st.enabled && is_behind_stroke(st));
        let effect_backdrop = capture_effect_backdrop(engine, *blend_mode, has_behind_effects, target);
        render_behind_effects(
            engine,
            EffectSource { handle: fx_handle, x: *layer_x, y: *layer_y, width: tw, height: th },
            effects.outer_glow.as_ref().filter(|g| g.enabled),
            effects.drop_shadow.as_ref().filter(|d| d.enabled),
            effects.stroke.as_ref().filter(|st| st.enabled),
            *opacity,
            &mut EffectOut::direct(target),
        );

        let overlay_desc = effects.color_overlay.as_ref().filter(|o| o.enabled);
        let source = BlendSource {
            opacity: *opacity,
            overlay: overlay_desc,
            mask: mask_arg,
            backdrop: effect_backdrop.filter(|&h| engine.texture_pool.contains(h)),
            ..BlendSource::new(tex_handle, (*layer_x, *layer_y), (tw as f32, th as f32))
        };
        blend_onto_target(engine, &source, *blend_mode, target, None)?;
        if let Some(h) = effect_backdrop {
            engine.texture_pool.release(h);
        }

        if let Some(ref glow) = effects.inner_glow { if glow.enabled { render_glow(engine, fx_handle, tw, th, glow, 1, *layer_x, *layer_y, &mut EffectOut::direct(target)); } }
        if let Some(ref stroke) = effects.stroke { if stroke.enabled && !is_behind_stroke(stroke) { render_stroke(engine, fx_handle, tw, th, stroke, *layer_x, *layer_y, *opacity, &mut EffectOut::direct(target)); } }
        if let Some(masked) = masked_effect_handle {
            engine.texture_pool.release(masked);
        }
    }

    let (with_adjustments, output) = match finish {
        ExportFinish::LayersOnly => return Ok(()),
        ExportFinish::Full { with_adjustments, output } => (with_adjustments, Some(output)),
        ExportFinish::Rendered { with_adjustments } => (with_adjustments, None),
    };
    // Exports develop a RAW composite as the live frame does, and fail at
    // the first step that does not draw.
    let run = ChainRun::Export { with_adjustments };
    crate::develop::chain::run(engine, run)?;
    if let Some(output) = output.filter(|_| engine.develop.working_space.is_some()) {
        let settings = export_output_settings(engine, output, with_adjustments);
        run.settle("Output step", apply_output(engine, &settings))?;
    }
    Ok(())
}

/// The output step's settings for an export's `output`, after a chain that
/// applied the image adjustments when `with_adjustments`.
fn export_output_settings(engine: &EngineInner, output: ExportOutput, with_adjustments: bool) -> lopsy_core::output::OutputSettings {
    if output.target.is_hdr() {
        crate::develop::output::hdr_settings_for(engine, output.target, output.peak)
    } else {
        crate::develop::output::settings_for(engine, output.target, output.is_8bit, with_adjustments)
    }
}

/// The read of a whole export's picture, `source`'s texels (0, 0) to
/// `size`, rendered for `target`: with an export photo set
/// (`develop::export_photo`), that picture sharpened and watermarked
/// first; then, with an export frame set
/// (`commands::develop::set_export_frame`), drawn in its frame into a
/// texture of the frame's canvas size (`develop::frame::render`), which
/// `read` then reads whole. The export's own `rect` reads, a tile's, never
/// come here: they read through [`read_export_rect`].
fn read_in_frame<T: 'static>(
    engine: &mut EngineInner,
    source: TextureHandle,
    size: (u32, u32),
    target: lopsy_core::output::OutputTarget,
    read: impl FnOnce(&EngineInner, TextureHandle, u32, u32) -> Read<Vec<T>>,
) -> Read<Vec<T>> {
    let encoding = crate::develop::export_photo::encoding_for(target);
    let photo = match crate::develop::export_photo::render(engine, source, size, encoding) {
        Ok(photo) => photo,
        Err(e) => return Read::failed(e),
    };
    let picture = photo.unwrap_or(source);
    let pixels = match engine.export_frame {
        None => read(engine, picture, size.0, size.1),
        Some(frame) => {
            let colours = crate::develop::frame::colours_for(engine, &frame, target);
            match crate::develop::frame::render(engine, picture, size, colours) {
                Ok(framed) => {
                    let (width, height) = frame.canvas_size();
                    // The read copies the texture now, so the pool can have it back.
                    let pixels = read(engine, framed, width, height);
                    engine.texture_pool.release(framed);
                    pixels
                }
                Err(e) => Read::failed(e),
            }
        }
    };
    if let Some(texture) = photo {
        engine.texture_pool.release(texture);
    }
    pixels
}

/// The read of `rect` of the export picture in the composite, rendered for
/// `target`: with an export photo set, of the whole document sharpened and
/// watermarked first (`develop::export_photo::render`, the document a
/// tile's or the whole's), so a tile's kept part is the whole's there.
fn read_export_rect<T: 'static>(
    engine: &mut EngineInner,
    rect: Rect,
    target: lopsy_core::output::OutputTarget,
    read: impl FnOnce(&EngineInner, TextureHandle, Rect) -> Read<Vec<T>>,
) -> Read<Vec<T>> {
    let size = (engine.doc_width, engine.doc_height);
    let encoding = crate::develop::export_photo::encoding_for(target);
    match crate::develop::export_photo::render(engine, engine.composite_texture, size, encoding) {
        Ok(None) => read(engine, engine.composite_texture, rect),
        Ok(Some(photo)) => {
            // The read copies the texture now, so the pool can have it back.
            let pixels = read(engine, photo, rect);
            engine.texture_pool.release(photo);
            pixels
        }
        Err(e) => Read::failed(e),
    }
}

/// Composite for export — render to FBO, readPixels. With an export frame
/// set, the framed picture at the frame's canvas size (`read_in_frame`).
pub fn composite_for_export(engine: &mut EngineInner) -> Read<Vec<u8>> {
    let whole = Rect::new(0, 0, engine.doc_width, engine.doc_height);
    if engine.export_frame.is_none() {
        return composite_for_export_rect(engine, whole);
    }
    let output = ExportOutput::sdr(lopsy_core::output::OutputTarget::Srgb, true);
    if let Err(e) = composite_layers_for_export(engine, output) {
        return Read::failed(e);
    }
    engine.needs_recomposite = true;
    let doc_color_mode = engine.doc_color_mode;
    let size = (engine.doc_width, engine.doc_height);
    read_in_frame(engine, engine.composite_texture, size, output.target, |e, texture, w, h| e.gpu().read_rgba(texture, 0, 0, w, h)).map(move |mut pixels| {
        decode_native_color_mode(doc_color_mode, &mut pixels);
        pixels
    })
}

/// [`composite_for_export`], reading only `rect` of the document: a tile's
/// kept part, for a whole picture assembled from tiles.
pub fn composite_for_export_rect(engine: &mut EngineInner, rect: Rect) -> Read<Vec<u8>> {
    let output = ExportOutput::sdr(lopsy_core::output::OutputTarget::Srgb, true);
    if let Err(e) = composite_layers_for_export(engine, output) {
        return Read::failed(e);
    }
    // The export render replaced the live composite (no quick mask, no
    // in-progress strokes), so the next frame must rebuild it rather than
    // only re-present it.
    engine.needs_recomposite = true;

    // Native modes composite in their own space; every consumer of this buffer
    // (PNG/JPEG encode, eyedropper, e2e pixel probes) expects sRGB, so decode
    // here with the same math final_blit.wgsl uses for the screen.
    let doc_color_mode = engine.doc_color_mode;
    let target = output.target;
    read_export_rect(engine, rect, target, |e, texture, r| e.gpu().read_rgba(texture, r.x, r.y, r.width, r.height)).map(move |mut pixels| {
        decode_native_color_mode(doc_color_mode, &mut pixels);
        pixels
    })
}

/// Composite the document as export does and leave it in the composite
/// texture in sRGB: every visible layer, effect and adjustment over the
/// background colour. Nothing is read back, except in a Lab document, whose
/// composite is decoded on the CPU as `composite_for_export` does.
///
/// `then` runs on the engine as soon as that composite is in place, with no
/// frame in between: the next frame rebuilds the live composite over it.
async fn with_composite_for_reuse<T>(
    cx: &Cx,
    then: impl FnOnce(&mut EngineInner) -> Result<T, String>,
) -> Result<T, String> {
    let lab = cx.with(|engine| -> Result<_, String> {
        let (doc_w, doc_h) = (engine.doc_width, engine.doc_height);
        // The composite is copied at the layer's precision, not read as bytes.
        composite_layers_for_export(engine, ExportOutput::sdr(lopsy_core::output::OutputTarget::Srgb, false))?;
        // The live composite was replaced; the next frame must rebuild it.
        engine.needs_recomposite = true;
        let is_lab = engine.doc_color_mode == 1;
        Ok(is_lab.then(|| (engine.gpu().read_rgba(engine.composite_texture, 0, 0, doc_w, doc_h), doc_w, doc_h)))
    })?;
    let Some((read, doc_w, doc_h)) = lab else {
        return cx.with(then);
    };
    let mut pixels = read.await?;
    decode_native_color_mode(1, &mut pixels);
    cx.with(|engine| {
        if (engine.doc_width, engine.doc_height) != (doc_w, doc_h) {
            return Err("The document was resized while it was being flattened".to_string());
        }
        engine.texture_pool.upload_rgba(engine.composite_texture, 0, 0, doc_w, doc_h, &pixels)?;
        engine.needs_recomposite = true;
        then(engine)
    })
}

/// Replace `layer_id`'s pixels with the flattened document, copied on the
/// GPU at the layer's own precision.
pub async fn flatten_into_layer(cx: &Cx, layer_id: &str) -> Result<(), String> {
    with_composite_for_reuse(cx, |engine| {
        let (doc_w, doc_h) = (engine.doc_width, engine.doc_height);
        crate::document::layer_manager::with_layer_texture(engine, layer_id, doc_w, doc_h, |engine, texture| {
            let is_copied = engine
                .pass(&engine.shaders.blit, ())
                .texture("u_tex", engine.composite_texture)
                .blend(Blend::Off)
                .draw(Target::Texture(texture));
            if is_copied { Ok(()) } else { Err("Flatten target texture missing".to_string()) }
        })
    })
    .await
}

/// Copy the flattened document into the clipboard texture: the selection's
/// bounds through the selection mask, or the whole document with no
/// selection. Returns (width, height, offset_x, offset_y).
pub async fn copy_merged_to_clipboard(
    cx: &Cx,
    has_selection: bool,
    bounds_x: i32,
    bounds_y: i32,
    bounds_w: u32,
    bounds_h: u32,
) -> Result<(u32, u32, i32, i32), String> {
    with_composite_for_reuse(cx, |engine| {
        let document = Rect::new(0, 0, engine.doc_width, engine.doc_height);
        crate::document::layer_manager::copy_texture_to_clipboard(
            engine, engine.composite_texture, document, has_selection, bounds_x, bounds_y, bounds_w, bounds_h,
        )
    })
    .await
}

/// In-place decode of a composited RGBA8 buffer out of a native color mode.
/// Mode 0 (RGB, grayscale, indexed) already holds sRGB and is left alone.
pub fn decode_native_color_mode(doc_color_mode: u32, pixels: &mut [u8]) {
    if doc_color_mode == 1 {
        lopsy_core::lab::lab_pixels_to_srgb(pixels);
    }
}

/// Composite for export at 16-bit precision — same pipeline as
/// `composite_for_export` but reads back as u16 RGBA, with the image
/// adjustments, and with the working space rendered for sRGB.
pub fn composite_for_export_u16(engine: &mut EngineInner) -> Read<Vec<u16>> {
    composite_for_export_u16_to(engine, lopsy_core::output::OutputTarget::Srgb)
}

/// `composite_for_export_u16` with the working space rendered for `target`
/// (not dithered).
pub fn composite_for_export_u16_to(engine: &mut EngineInner, target: lopsy_core::output::OutputTarget) -> Read<Vec<u16>> {
    let whole = Rect::new(0, 0, engine.doc_width, engine.doc_height);
    if engine.export_frame.is_none() || engine.doc_color_mode == 1 {
        return composite_for_export_u16_rect(engine, target, whole);
    }
    // In its frame (`read_in_frame`): the picture's size is then the frame's canvas.
    let finish = ExportFinish::Full { with_adjustments: true, output: ExportOutput::sdr(target, false) };
    if let Err(e) = composite_layers_for_export_with(engine, finish) {
        return Read::failed(e);
    }
    engine.needs_recomposite = true;
    let size = (engine.doc_width, engine.doc_height);
    read_in_frame(engine, engine.composite_texture, size, target, |e, texture, w, h| e.gpu().read_rgba_u16(texture, 0, 0, w, h))
}

/// The size of the picture `composite_for_export_u16_to` reads: the
/// document's, or with an export frame set the frame's canvas.
pub fn export_u16_size(engine: &EngineInner) -> (u32, u32) {
    match engine.export_frame {
        Some(frame) if engine.doc_color_mode != 1 => frame.canvas_size(),
        _ => (engine.doc_width, engine.doc_height),
    }
}

/// [`composite_for_export_u16_to`], reading only `rect` of the document.
pub fn composite_for_export_u16_rect(engine: &mut EngineInner, target: lopsy_core::output::OutputTarget, rect: Rect) -> Read<Vec<u16>> {
    let finish = ExportFinish::Full { with_adjustments: true, output: ExportOutput::sdr(target, false) };
    if let Err(e) = composite_layers_for_export_with(engine, finish) {
        return Read::failed(e);
    }
    engine.needs_recomposite = true;

    let is_lab = engine.doc_color_mode == 1;
    read_export_rect(engine, rect, target, |e, texture, r| e.gpu().read_rgba_u16(texture, r.x, r.y, r.width, r.height)).map(move |mut pixels| {
        // Lab is stored 8-bit-encoded even in a 16-bit texture, so decoding steps
        // down to bytes and back; the extra precision is in the alpha/geometry, not
        // the encoded Lab channels.
        if is_lab {
            for px in pixels.chunks_exact_mut(4) {
                let mut rgba8 = [
                    (px[0] >> 8) as u8,
                    (px[1] >> 8) as u8,
                    (px[2] >> 8) as u8,
                    (px[3] >> 8) as u8,
                ];
                lopsy_core::lab::lab_pixels_to_srgb(&mut rgba8);
                px[0] = u16::from(rgba8[0]) * 257;
                px[1] = u16::from(rgba8[1]) * 257;
                px[2] = u16::from(rgba8[2]) * 257;
            }
        }
        pixels
    })
}

/// The document composited as `composite_for_export` composites it (the
/// image adjustments left out, as there; the working space never runs them
/// anyway), then the output step for an HDR file: linear Rec. 2020, 1.0 =
/// SDR white, highlights rolled off toward `peak` (units of SDR white,
/// through `lopsy_core::output::hdr_peak`). Read as 32-bit float RGBA,
/// straight alpha, `doc_width × doc_height` texels from the top row: what
/// `lopsy_core::hdr_png::encode_pq_png` and `gain_map::compute_gain_map`
/// take. At the document's size, whatever the screen is. Fails without the
/// working space, since without it nothing is linear or above white.
pub fn composite_for_export_hdr_f32(engine: &mut EngineInner, peak: f32) -> Read<Vec<f32>> {
    let whole = Rect::new(0, 0, engine.doc_width, engine.doc_height);
    if engine.export_frame.is_none() {
        return composite_for_export_hdr_f32_rect(engine, peak, whole);
    }
    if engine.develop.working_space.is_none() {
        return Read::failed("The document has no working space".to_string());
    }
    // In its frame (`read_in_frame`), the frame's colours linear, white at 1.
    let output = ExportOutput { target: lopsy_core::output::OutputTarget::LinearRec2020, is_8bit: false, peak };
    if let Err(e) = composite_layers_for_export(engine, output) {
        return Read::failed(e);
    }
    engine.needs_recomposite = true;
    let size = (engine.doc_width, engine.doc_height);
    read_in_frame(engine, engine.composite_texture, size, output.target, |e, texture, w, h| e.gpu().read_rgba_f32(texture, 0, 0, w, h))
}

/// [`composite_for_export_hdr_f32`], reading only `rect` of the document.
pub fn composite_for_export_hdr_f32_rect(engine: &mut EngineInner, peak: f32, rect: Rect) -> Read<Vec<f32>> {
    if engine.develop.working_space.is_none() {
        return Read::failed("The document has no working space".to_string());
    }
    let output = ExportOutput { target: lopsy_core::output::OutputTarget::LinearRec2020, is_8bit: false, peak };
    if let Err(e) = composite_layers_for_export(engine, output) {
        return Read::failed(e);
    }
    engine.needs_recomposite = true;
    read_export_rect(engine, rect, output.target, |e, texture, r| e.gpu().read_rgba_f32(texture, r.x, r.y, r.width, r.height))
}

/// The widest footprint, in source texels on an axis, of which one
/// `thumbnail_box.wgsl` pass averages every texel (its 64 taps per axis,
/// two texels apart). Past it the shader subsamples, which can alias.
const BOX_STEP_MAX: u32 = 128;

/// How much each step but the last of a longer reduction shrinks an axis.
const BOX_STEP: u32 = 64;

/// The sizes a box reduction from `from` to `to` passes through, `to`
/// last. One step when no axis shrinks by more than `BOX_STEP_MAX`;
/// otherwise images `BOX_STEP` times smaller (never below `to`) first, so
/// every step averages every texel it covers. Each intermediate image is at
/// most a 64th of `from` on each axis.
pub(crate) fn reduction_steps(from: (u32, u32), to: (u32, u32)) -> Vec<(u32, u32)> {
    let mut steps = Vec::new();
    let mut at = from;
    while at.0 > to.0.saturating_mul(BOX_STEP_MAX) || at.1 > to.1.saturating_mul(BOX_STEP_MAX) {
        at = (at.0.div_ceil(BOX_STEP).max(to.0), at.1.div_ceil(BOX_STEP).max(to.1));
        steps.push(at);
    }
    steps.push(to);
    steps
}

/// A sized export's `width × height`: not empty, and no larger than the
/// document on either axis, since a sized export only reduces. The aspect
/// ratio is the caller's: each axis is scaled on its own.
fn sized_export_size(engine: &EngineInner, width: u32, height: u32) -> Result<(u32, u32), String> {
    let (doc_w, doc_h) = (engine.doc_width, engine.doc_height);
    if width == 0 || height == 0 {
        return Err(format!("An export of {width}x{height} pixels is empty"));
    }
    if width > doc_w || height > doc_h {
        return Err(format!("An export of {width}x{height} is larger than the {doc_w}x{doc_h} document: a sized export only reduces"));
    }
    Ok((width, height))
}

/// The composite (document-sized, straight alpha) box-reduced to `size`
/// into scratch A's texels (0, 0) to `size`. `thumbnail_box.wgsl` averages
/// each output pixel's whole footprint in premultiplied colour and returns
/// straight alpha: exactly for a footprint of one texel (a copy) or an even
/// number of them, and for any other through 2×2 bilinear taps spread evenly
/// over it, a box softened by about a texel, so a large reduction does not
/// alias. A reduction past `BOX_STEP_MAX` goes through smaller pooled images
/// (`reduction_steps`), each given back on every path.
fn reduce_composite_into_scratch_a(engine: &mut EngineInner, size: (u32, u32)) -> Result<(), String> {
    let steps = reduction_steps((engine.doc_width, engine.doc_height), size);
    let mut source = engine.composite_texture;
    let mut held: Option<TextureHandle> = None;
    let mut result = Ok(());
    for (i, &(w, h)) in steps.iter().enumerate() {
        let target = if i + 1 == steps.len() {
            None
        } else {
            match engine.texture_pool.acquire(w, h) {
                Ok(texture) => Some(texture),
                Err(e) => {
                    result = Err(e);
                    break;
                }
            }
        };
        let params = crate::gpu::params::core::ThumbnailBoxParams {
            dst_size: [w as f32, h as f32],
            channel: crate::document::thumbnail_gpu::COLOUR,
            region: lopsy_core::tile::NO_REGION,
        };
        let pass = engine
            .pass(&engine.shaders.thumbnail_box, params)
            .texture("u_tex", source)
            .blend(Blend::Off)
            .viewport(0, 0, w as i32, h as i32);
        let is_drawn = match target {
            Some(texture) => pass.draw(Target::Texture(texture)),
            None => pass.draw(Target::Framebuffer(engine.scratch_fbo_a)),
        };
        // The previous step's image has been read by this pass.
        if let Some(old) = held.take() {
            engine.texture_pool.release(old);
        }
        held = target;
        if !is_drawn {
            result = Err("The export's reduction did not draw".to_string());
            break;
        }
        if let Some(texture) = target {
            source = texture;
        }
    }
    if let Some(texture) = held {
        engine.texture_pool.release(texture);
    }
    result
}

/// The export chain for `output` at `size`: every stage at the document's
/// size up to the output step, the rendered image box-reduced to `size`
/// (`reduce_composite_into_scratch_a`), then, with the working space, the
/// output step on the reduced image. Reducing before the output step makes
/// the HDR and SDR pictures of one size from one resampled image, so a gain
/// map between them is consistent. Sharpening, grain and every blur run at
/// the document's size, with the document's `pixelScale`, and are reduced
/// with the rest: what an export made at full size and then scaled down
/// shows, as the resized 8-bit export does through the canvas copy.
///
/// Returns the texture whose texels (0, 0) to `size` hold the result:
/// the composite after the output step, or scratch A without the working
/// space (sRGB-encoded values, reduced as they are). No document-sized
/// texture is acquired beyond the composite and scratch A that the
/// full-size export uses.
fn render_export_sized(engine: &mut EngineInner, output: ExportOutput, size: (u32, u32)) -> Result<TextureHandle, String> {
    // The export render replaces the live composite whatever happens next.
    engine.needs_recomposite = true;
    let with_adjustments = false;
    composite_layers_for_export_with(engine, ExportFinish::Rendered { with_adjustments })?;
    reduce_composite_into_scratch_a(engine, size)?;
    if engine.develop.working_space.is_none() {
        return Ok(engine.scratch_texture_a);
    }
    let settings = export_output_settings(engine, output, with_adjustments);
    let program = engine.shaders.output()?;
    // The output step reads each texel at its own position and dithers by
    // it, so drawing the reduced image's rectangle is the step at `size`.
    let is_drawn = crate::develop::output::pass(engine, &program, engine.scratch_texture_a, &settings)
        .blend(Blend::Off)
        .viewport(0, 0, size.0 as i32, size.1 as i32)
        .draw(Target::Framebuffer(engine.composite_fbo));
    if is_drawn {
        Ok(engine.composite_texture)
    } else {
        Err("The export's output step did not draw".to_string())
    }
}

/// `composite_for_export` at `width × height` (each at most the document's,
/// neither 0): RGBA8 sRGB, straight alpha, `width × height × 4` bytes, rows
/// from the top. The same chain, then the rendered image box-reduced on the
/// GPU (`render_export_sized`), then the output step for sRGB, dithered for
/// a RAW photo as the full-size read is. Without the working space the
/// chain's sRGB-encoded result is reduced. The picture
/// `composite_for_export_hdr_f32_sized` makes at the same size, as an SDR
/// rendering: the two make a gain map. Fails for an empty size or one
/// larger than the document. The next frame rebuilds the live composite.
pub fn composite_for_export_sized(engine: &mut EngineInner, width: u32, height: u32) -> Read<Vec<u8>> {
    let output = ExportOutput::sdr(lopsy_core::output::OutputTarget::Srgb, true);
    let texture = match sized_export_size(engine, width, height).and_then(|size| render_export_sized(engine, output, size)) {
        Ok(texture) => texture,
        Err(e) => return Read::failed(e),
    };
    let doc_color_mode = engine.doc_color_mode;
    read_in_frame(engine, texture, (width, height), output.target, |e, texture, w, h| e.gpu().read_rgba(texture, 0, 0, w, h)).map(move |mut pixels| {
        decode_native_color_mode(doc_color_mode, &mut pixels);
        pixels
    })
}

/// `composite_for_export_hdr_f32` at `width × height` (each at most the
/// document's, neither 0): linear Rec. 2020 RGBA f32, straight alpha,
/// 1.0 = SDR white, up to `peak`, `width × height × 4` floats, rows from
/// the top. The same chain, then the rendered image box-reduced on the GPU
/// (`render_export_sized`), then the output step for the HDR file. Fails
/// without the working space, and for an empty size or one larger than
/// the document. The next frame rebuilds the live composite.
pub fn composite_for_export_hdr_f32_sized(engine: &mut EngineInner, peak: f32, width: u32, height: u32) -> Read<Vec<f32>> {
    if engine.develop.working_space.is_none() {
        return Read::failed("The document has no working space".to_string());
    }
    let output = ExportOutput { target: lopsy_core::output::OutputTarget::LinearRec2020, is_8bit: false, peak };
    match sized_export_size(engine, width, height).and_then(|size| render_export_sized(engine, output, size)) {
        Ok(texture) => read_in_frame(engine, texture, (width, height), output.target, |e, texture, w, h| e.gpu().read_rgba_f32(texture, 0, 0, w, h)),
        Err(e) => Read::failed(e),
    }
}

/// A picture an export holds on the GPU while it is read in parts
/// (`develop::assembly`): its texture, owned by the hold, and its size.
#[derive(Clone, Copy, Debug)]
pub struct HeldPicture {
    pub texture: TextureHandle,
    pub width: u32,
    pub height: u32,
}

/// The export's pictures for each of `outputs` at `size`, from one run of
/// the chain, each held in a pooled texture of its own: what the reads
/// above give (`composite_for_export_u16_to`, `composite_for_export`,
/// `composite_for_export_hdr_f32` and their `_sized` forms), with the
/// export's photo and frame drawn as `read_in_frame` draws them, at the
/// frame's canvas size when a frame is set. The chain runs once, to the
/// rendered image (`ExportFinish::Rendered`; at another size than the
/// document's, box-reduced as `render_export_sized` reduces it), and the
/// output step for each picture is drawn from that: an HDR file's gain map
/// gets both its pictures from one render. `with_adjustments` is the
/// 16-bit export's (true) or the others' (false): one run has one.
///
/// Fails, holding nothing, for a Lab document (its export is decoded on the
/// CPU: read it whole), for an HDR output without the working space, and
/// when the GPU cannot hold the pictures. The next frame rebuilds the live
/// composite.
pub fn hold_export_pictures(
    engine: &mut EngineInner,
    outputs: &[ExportOutput],
    with_adjustments: bool,
    size: (u32, u32),
) -> Result<Vec<HeldPicture>, String> {
    if engine.doc_color_mode == 1 {
        return Err("A Lab document's export is read whole".to_string());
    }
    if outputs.is_empty() {
        return Err("An export holds at least one picture".to_string());
    }
    if outputs.iter().any(|o| o.target.is_hdr() || o.target == lopsy_core::output::OutputTarget::LinearRec2020) && engine.develop.working_space.is_none() {
        return Err("The document has no working space".to_string());
    }
    let is_whole = size == (engine.doc_width, engine.doc_height);
    if !is_whole {
        sized_export_size(engine, size.0, size.1)?;
    }
    // The export render replaces the live composite whatever happens next.
    engine.needs_recomposite = true;
    composite_layers_for_export_with(engine, ExportFinish::Rendered { with_adjustments })?;
    // The rendered image at `size`: the composite, or reduced into scratch A.
    let (rendered, rendered_fbo) = if is_whole {
        (engine.composite_texture, engine.composite_fbo)
    } else {
        reduce_composite_into_scratch_a(engine, size)?;
        (engine.scratch_texture_a, engine.scratch_fbo_a)
    };
    let mut held: Vec<HeldPicture> = Vec::with_capacity(outputs.len());
    let result = hold_each(engine, outputs, with_adjustments, size, (rendered, rendered_fbo), &mut held);
    if result.is_err() {
        for picture in held.drain(..) {
            engine.texture_pool.release(picture.texture);
        }
    }
    result.map(|()| held)
}

/// [`hold_export_pictures`] after the chain: each output step drawn from
/// `rendered` (texels 0 to `size`) into the composite and held. With more
/// than one output the rendered image is copied first, so the steps and
/// holds after the first cannot reach it.
fn hold_each(
    engine: &mut EngineInner,
    outputs: &[ExportOutput],
    with_adjustments: bool,
    size: (u32, u32),
    rendered: (TextureHandle, FramebufferHandle),
    held: &mut Vec<HeldPicture>,
) -> Result<(), String> {
    let run = ChainRun::Export { with_adjustments };
    if engine.develop.working_space.is_none() {
        // No output step: the chain's sRGB-encoded result is every picture.
        for output in outputs {
            held.push(hold_picture(engine, rendered, size, output.target)?);
        }
        return Ok(());
    }
    let is_whole = size == (engine.doc_width, engine.doc_height);
    let kept = if outputs.len() > 1 {
        let copy = engine.texture_pool.acquire(size.0, size.1)?;
        if !engine.gpu().copy_region(rendered.1, Rect::new(0, 0, size.0, size.1), copy) {
            engine.texture_pool.release(copy);
            return Err("The rendered export could not be kept".to_string());
        }
        Some(copy)
    } else {
        None
    };
    let result = (|| {
        for &output in outputs {
            let settings = export_output_settings(engine, output, with_adjustments);
            match kept {
                // The proven step of a whole export, in place.
                None if is_whole => run.settle("Output step", apply_output(engine, &settings))?,
                _ => {
                    let source = kept.unwrap_or(rendered.0);
                    let program = engine.shaders.output()?;
                    // The output step reads each texel at its own position and dithers by it, so
                    // drawing `size`'s rectangle is the step over the whole at that size.
                    let is_drawn = crate::develop::output::pass(engine, &program, source, &settings)
                        .blend(Blend::Off)
                        .viewport(0, 0, size.0 as i32, size.1 as i32)
                        .draw(Target::Framebuffer(engine.composite_fbo));
                    if !is_drawn {
                        return Err("Output step: it did not draw".to_string());
                    }
                    engine.composite_space = CompositeSpace::Output;
                }
            }
            held.push(hold_picture(engine, (engine.composite_texture, engine.composite_fbo), size, output.target)?);
        }
        Ok(())
    })();
    if let Some(copy) = kept {
        engine.texture_pool.release(copy);
    }
    result
}

/// `source`'s texels (0, 0) to `size` as the export reads them for
/// `target` (`read_in_frame`: the export's photo, then its frame), in a
/// pooled texture of its own: the export photo's or the frame's when one
/// was drawn, else a copy.
fn hold_picture(
    engine: &mut EngineInner,
    source: (TextureHandle, FramebufferHandle),
    size: (u32, u32),
    target: lopsy_core::output::OutputTarget,
) -> Result<HeldPicture, String> {
    let encoding = crate::develop::export_photo::encoding_for(target);
    let photo = crate::develop::export_photo::render(engine, source.0, size, encoding)?;
    if let Some(frame) = engine.export_frame {
        let colours = crate::develop::frame::colours_for(engine, &frame, target);
        let framed = crate::develop::frame::render(engine, photo.unwrap_or(source.0), size, colours);
        if let Some(texture) = photo {
            engine.texture_pool.release(texture);
        }
        let (width, height) = frame.canvas_size();
        return framed.map(|texture| HeldPicture { texture, width, height });
    }
    if let Some(texture) = photo {
        return Ok(HeldPicture { texture, width: size.0, height: size.1 });
    }
    let texture = engine.texture_pool.acquire(size.0, size.1)?;
    if !engine.gpu().copy_region(source.1, Rect::new(0, 0, size.0, size.1), texture) {
        engine.texture_pool.release(texture);
        return Err("The export picture could not be held".to_string());
    }
    Ok(HeldPicture { texture, width: size.0, height: size.1 })
}

/// Replace a layer's pixels with the layer and its effects, rendered onto a
/// transparent document-sized target and copied on the GPU.
///
/// With `bake_mask`, the layer's enabled mask is applied the way the live
/// compositor applies it: to the content and, through a masked copy, to the
/// silhouette the effects trace (#977). Merge Down needs that because the
/// upper layer's mask goes away with it. Rasterize Layer Style keeps the
/// mask on the layer, so it bakes the unmasked layer.
pub fn bake_layer_effects(engine: &mut EngineInner, layer_id: &str, bake_mask: bool) -> Result<(), String> {
    let doc_w = engine.doc_width;
    let doc_h = engine.doc_height;
    engine.ensure_scratch_size(doc_w, doc_h)?;

    let layer_info = engine.layer_stack.iter().find(|l| l.id == layer_id).map(|layer| {
        let mask_enabled = layer.mask.as_ref().is_some_and(|m| m.enabled);
        (layer.id.clone(), layer.layer_type, layer.opacity, layer.x as f32, layer.y as f32, layer.width as f32, layer.height as f32, layer.effects.clone(), mask_enabled)
    });
    let Some((lid, layer_type, opacity, layer_x, layer_y, layer_w, layer_h, effects, mask_enabled)) = layer_info else {
        return Err(format!("Layer {layer_id} not found"));
    };
    let tex_handle = match engine.layer_textures.get(&lid) { Some(&h) => h, None => return Err("Layer texture not found".to_string()) };
    let (tw, th) = engine.texture_pool.get_size(tex_handle).unwrap_or((layer_w as u32, layer_h as u32));

    let mask_arg = if bake_mask && mask_enabled {
        let (ox, oy) = mask_doc_offset(layer_type, layer_x, layer_y);
        live_mask(engine, &lid, ox, oy)
    } else {
        None
    };

    let has_shape_effects = [
        effects.outer_glow.as_ref().map(|g| g.enabled),
        effects.inner_glow.as_ref().map(|g| g.enabled),
        effects.drop_shadow.as_ref().map(|d| d.enabled),
        effects.stroke.as_ref().map(|st| st.enabled),
    ].into_iter().any(|e| e == Some(true));
    let masked_effect_handle = match (mask_arg, has_shape_effects) {
        (Some(mask), true) => render_layer_masked_for_effects(engine, tex_handle, tw, th, layer_x, layer_y, mask),
        _ => None,
    };
    let fx_handle = masked_effect_handle.unwrap_or(tex_handle);

    // Render into the composite over a transparent background
    let target = main_target(engine);
    clear_target(engine, target);

    // Behind effects
    render_behind_effects(
        engine,
        EffectSource { handle: fx_handle, x: layer_x, y: layer_y, width: tw, height: th },
        effects.outer_glow.as_ref().filter(|g| g.enabled),
        effects.drop_shadow.as_ref().filter(|d| d.enabled),
        effects.stroke.as_ref().filter(|st| st.enabled),
        opacity,
        &mut EffectOut::direct(target),
    );

    // Layer content with color overlay (use Normal blend, not the layer's blend mode)
    let overlay_desc = effects.color_overlay.as_ref().filter(|o| o.enabled);
    let source = BlendSource {
        opacity,
        overlay: overlay_desc,
        mask: mask_arg,
        ..BlendSource::new(tex_handle, (layer_x, layer_y), (tw as f32, th as f32))
    };
    blend_onto_target(engine, &source, 0, target, None)?;

    // On-top effects
    if let Some(ref glow) = effects.inner_glow { if glow.enabled { render_glow(engine, fx_handle, tw, th, glow, 1, layer_x, layer_y, &mut EffectOut::direct(target)); } }
    if let Some(ref stroke) = effects.stroke { if stroke.enabled && !is_behind_stroke(stroke) { render_stroke(engine, fx_handle, tw, th, stroke, layer_x, layer_y, opacity, &mut EffectOut::direct(target)); } }

    if let Some(masked) = masked_effect_handle {
        engine.texture_pool.release(masked);
    }

    // The live composite was replaced; the next frame must rebuild it.
    engine.needs_recomposite = true;
    crate::document::layer_manager::with_layer_texture(engine, &lid, doc_w, doc_h, |engine, texture| {
        let is_copied = engine
            .pass(&engine.shaders.blit, ())
            .texture("u_tex", engine.composite_texture)
            .blend(Blend::Off)
            .draw(Target::Texture(texture));
        if is_copied { Ok(()) } else { Err("Bake target texture missing".to_string()) }
    })
}

/// `pass` drawn over the whole document, replacing what it covers.
fn over_document<'a, P>(engine: &EngineInner, pass: Pass<'a, P>) -> Pass<'a, P> {
    pass.blend(Blend::Off).viewport(0, 0, engine.doc_width as i32, engine.doc_height as i32)
}

/// The adjustments in `adj` applied to `source`, over the document.
fn adjustments_pass<'a>(
    engine: &'a EngineInner,
    source: TextureHandle,
    adj: &ImageAdjustmentState,
    over_white: OverWhite,
) -> Pass<'a, AdjustmentsParams> {
    over_document(engine, adjustments::pass(engine.imaging(), source, adj, 0.0, engine.doc_color_mode, over_white))
}

/// The vignette applied to `source`, over the document.
fn vignette_pass<'a>(engine: &'a EngineInner, source: TextureHandle, amount: f32) -> Pass<'a, VignetteParams> {
    over_document(engine, adjustments::vignette(engine.imaging(), source, amount, engine.doc_color_mode))
}

/// Returns true if any adjustment in the state is non-default (i.e., would change pixels).
pub(crate) fn has_any_adjustment(adj: &crate::engine::ImageAdjustmentState) -> bool {
    adj.exposure.abs() > 1e-6
        || adj.contrast.abs() > 1e-6
        || adj.highlights.abs() > 1e-6
        || adj.shadows.abs() > 1e-6
        || adj.whites.abs() > 1e-6
        || adj.blacks.abs() > 1e-6
        || adj.saturation.abs() > 1e-6
        || adj.vibrance.abs() > 1e-6
        || adj.has_curves
        || adj.has_levels
        || adj.hue_shift.abs() > 1e-6
        || adj.hsl_saturation.abs() > 1e-6
        || adj.lightness.abs() > 1e-6
        || adj.cb_shadows.iter().any(|v| v.abs() > 1e-6)
        || adj.cb_midtones.iter().any(|v| v.abs() > 1e-6)
        || adj.cb_highlights.iter().any(|v| v.abs() > 1e-6)
        || adj.pf_density > 1e-6
        || adj.bw_enabled
        || adj.cm_enabled
        || adj.invert
        || adj.has_gradient_map
        || adj.cg_enabled
}

/// Develop the composite in place when a RAW develop stage is set: composite
/// -> scratch A through `raw_develop.wgsl`, the result the composite. A
/// no-op when `engine.develop.raw` is `None`.
pub(crate) fn apply_raw_develop(engine: &mut EngineInner) -> Result<(), String> {
    if engine.develop.raw.is_none() {
        return Ok(());
    }
    expect_space(engine, CompositeSpace::Layers, "The RAW step");
    through_scratch_a(engine, |e| {
        let program = e.shaders.raw_develop()?;
        let state = e.develop.raw.as_ref().ok_or("no RAW develop settings")?;
        Ok(draw_scratch_a(e, crate::develop::pass(e, &program, e.composite_texture, state)))
    })
}

// ---------------------------------------------------------------------------
// The develop chain's steps (`develop/chain.rs` runs them; `develop/mod.rs`
// has the stage table)
// ---------------------------------------------------------------------------

/// Whether the document's look pass runs: only with the working space.
pub fn look_draws(e: &EngineInner) -> bool {
    e.develop.working_space.is_some() && crate::develop::look::document_run(e).draws()
}

/// The composite box-downscaled into `target`, when a statistics read set
/// one: `engine.develop.neutral_capture` straight after the input step (Auto white
/// balance), `engine.develop.scene_capture` before the tone pass (Auto tone).
pub(crate) fn capture_into(engine: &EngineInner, target: Option<TextureHandle>) {
    let Some(target) = target else { return };
    let Some((tw, th)) = engine.texture_pool.get_size(target) else { return };
    let params = crate::gpu::params::core::ThumbnailBoxParams { dst_size: [tw as f32, th as f32], channel: -1, region: lopsy_core::tile::NO_REGION };
    let _ = engine
        .pass(&engine.shaders.thumbnail_box, params)
        .texture("u_tex", engine.composite_texture)
        .draw(Target::Texture(target));
}

/// `pass`, which reads the composite, drawn into scratch A over the
/// document. Whether it drew.
fn draw_scratch_a<P>(engine: &EngineInner, pass: Pass<'_, P>) -> bool {
    over_document(engine, pass).draw(Target::Framebuffer(engine.scratch_fbo_a))
}

/// A step that draws into scratch A over the whole document (`draw`, which
/// says whether it drew), whose result then becomes the composite
/// ([`commit_scratch_a`]).
fn through_scratch_a(engine: &mut EngineInner, draw: impl FnOnce(&EngineInner) -> Result<bool, String>) -> Result<(), String> {
    let is_drawn = draw(engine)?;
    commit_scratch_a(engine, is_drawn)
}

/// Scratch A, which a step has just drawn over the whole document when
/// `is_drawn`, becomes the composite. An error, the composite as it was,
/// when the step did not draw. Every develop step that replaces the
/// composite ends here.
///
/// The two swap textures and framebuffers, so nothing is copied: the old
/// composite is scratch A from now on. Every texel of the new composite was
/// drawn, so the result is the copy's bit for bit. Only when scratch A is
/// not the document's size (a layer operation sized it for a layer) is it
/// copied, as it always was.
pub(crate) fn commit_scratch_a(engine: &mut EngineInner, is_drawn: bool) -> Result<(), String> {
    if !is_drawn {
        return Err("its pass did not draw (a texture is gone)".to_string());
    }
    if swaps_with_composite(engine, engine.scratch_texture_a) {
        std::mem::swap(&mut engine.composite_texture, &mut engine.scratch_texture_a);
        std::mem::swap(&mut engine.composite_fbo, &mut engine.scratch_fbo_a);
        return Ok(());
    }
    let is_copied = doc_pass(engine, &engine.shaders.copy_exact, ())
        .texture("u_tex", engine.scratch_texture_a)
        .draw(Target::Framebuffer(engine.composite_fbo));
    if is_copied { Ok(()) } else { Err("its result could not be copied to the composite".to_string()) }
}

/// Whether `scratch`, drawn over the whole document, can take the
/// composite's place: both live and exactly the document's size, so the
/// whole texture was drawn.
fn swaps_with_composite(engine: &EngineInner, scratch: TextureHandle) -> bool {
    let pool = &engine.texture_pool;
    let size = Some((engine.doc_width, engine.doc_height));
    pool.get(scratch).is_some() && pool.get(engine.composite_texture).is_some() && pool.get_size(scratch) == size && pool.get_size(engine.composite_texture) == size
}

/// The composite copied, texel for texel, into the document-sized `texture`.
pub(crate) fn copy_composite_into(engine: &mut EngineInner, texture: TextureHandle) -> Result<(), String> {
    let is_copied = doc_pass(engine, &engine.shaders.copy_exact, ()).texture("u_tex", engine.composite_texture).draw(Target::Texture(texture));
    if is_copied { Ok(()) } else { Err("the composite could not be copied".to_string()) }
}

/// The document-sized `texture` copied, texel for texel, over the composite.
pub(crate) fn copy_into_composite(engine: &mut EngineInner, texture: TextureHandle) -> Result<(), String> {
    let is_copied = doc_pass(engine, &engine.shaders.copy_exact, ()).texture("u_tex", texture).draw(Target::Framebuffer(engine.composite_fbo));
    if is_copied { Ok(()) } else { Err("the kept image could not be copied".to_string()) }
}

/// The composite copied into scratch B, to come back with
/// [`take_scratch_b`] (the live frame's split at sharpening).
pub(crate) fn set_aside_in_scratch_b(engine: &mut EngineInner) -> Result<(), String> {
    let is_copied = doc_pass(engine, &engine.shaders.copy_exact, ())
        .texture("u_tex", engine.composite_texture)
        .draw(Target::Framebuffer(engine.scratch_fbo_b));
    if is_copied { Ok(()) } else { Err("the composite could not be copied".to_string()) }
}

/// What [`set_aside_in_scratch_b`] kept, the composite again: swapped in as
/// [`commit_scratch_a`] swaps, copied when the sizes differ.
pub(crate) fn take_scratch_b(engine: &mut EngineInner) -> Result<(), String> {
    if swaps_with_composite(engine, engine.scratch_texture_b) {
        std::mem::swap(&mut engine.composite_texture, &mut engine.scratch_texture_b);
        std::mem::swap(&mut engine.composite_fbo, &mut engine.scratch_fbo_b);
        return Ok(());
    }
    let is_copied = doc_pass(engine, &engine.shaders.copy_exact, ())
        .texture("u_tex", engine.scratch_texture_b)
        .draw(Target::Framebuffer(engine.composite_fbo));
    if is_copied { Ok(()) } else { Err("the kept composite could not be copied back".to_string()) }
}

/// The whole composite through a working-space conversion; the composite's
/// space follows it.
pub(crate) fn convert_composite(engine: &mut EngineInner, conversion: crate::develop::working_space::Conversion) -> Result<(), String> {
    use crate::develop::working_space::Conversion;
    let (from, to) = match conversion {
        Conversion::Input(_) => (CompositeSpace::Layers, CompositeSpace::Scene),
        Conversion::ToDisplay => (CompositeSpace::Rendered, CompositeSpace::Display),
        Conversion::FromDisplay => (CompositeSpace::Display, CompositeSpace::Rendered),
    };
    expect_space(engine, from, "A conversion");
    through_scratch_a(engine, |e| {
        let program = e.shaders.working_space()?;
        Ok(draw_scratch_a(e, crate::develop::working_space::pass(e, &program, e.composite_texture, conversion)))
    })?;
    engine.composite_space = to;
    Ok(())
}

/// The tone pass over the composite in place, with the RAW photo's profile
/// when it is one. With `raw_folded` the composite is still a RAW photo's
/// linear camera RGB (the layers) and the pass runs the RAW step first
/// (`develop::chain::raw_step_folds`).
pub(crate) fn apply_tone(engine: &mut EngineInner, raw_folded: bool) -> Result<(), String> {
    let space = if raw_folded { CompositeSpace::Layers } else { CompositeSpace::Scene };
    expect_space(engine, space, "The tone pass");
    through_scratch_a(engine, |e| {
        let program = e.shaders.tone()?;
        let source = e.composite_texture;
        let pass = match e.develop.raw.as_ref().filter(|_| raw_folded) {
            Some(state) => crate::develop::tone::pass_with_raw_step(e, &program, source, state),
            None => crate::develop::tone::pass_for(e, &program, source, e.develop.raw.as_ref()),
        };
        Ok(draw_scratch_a(e, pass))
    })?;
    engine.composite_space = CompositeSpace::Rendered;
    Ok(())
}

/// The look pass over the composite in place, with the document's settings.
pub(crate) fn apply_document_look(engine: &mut EngineInner) -> Result<(), String> {
    through_scratch_a(engine, |e| draw_look(e, &crate::develop::look::document_run(e)))
}

/// The look pass over the composite in place, with an area layer's `run`.
fn apply_area_look(engine: &mut EngineInner, run: &crate::develop::look::LookRun<'static>) -> Result<(), String> {
    through_scratch_a(engine, |e| draw_look(e, run))
}

fn draw_look(engine: &EngineInner, run: &crate::develop::look::LookRun) -> Result<bool, String> {
    let program = engine.shaders.look()?;
    Ok(draw_scratch_a(engine, crate::develop::look::pass(engine, &program, engine.composite_texture, run)))
}

/// The output step over the composite in place: rendered linear Rec. 2020
/// to `settings`' target.
fn apply_output(engine: &mut EngineInner, settings: &lopsy_core::output::OutputSettings) -> Result<(), String> {
    expect_space(engine, CompositeSpace::Rendered, "The output step");
    through_scratch_a(engine, |e| {
        let program = e.shaders.output()?;
        Ok(draw_scratch_a(e, crate::develop::output::pass(e, &program, e.composite_texture, settings)))
    })?;
    engine.composite_space = CompositeSpace::Output;
    Ok(())
}

/// Keep the live frame's rendered image (the composite now, before the
/// output step) in the working space's own texture, for the statistics and
/// the float read, once one of them has asked (`want_rendered`).
pub(crate) fn keep_rendered(engine: &mut EngineInner) -> Result<(), String> {
    let Some(mut ws) = engine.develop.working_space.filter(|ws| ws.keep_rendered) else { return Ok(()) };
    expect_space(engine, CompositeSpace::Rendered, "The kept rendered image");
    let size = (engine.doc_width, engine.doc_height);
    let texture = match ws.rendered.filter(|&t| engine.texture_pool.get_size(t) == Some(size)) {
        Some(texture) => texture,
        None => {
            if let Some(old) = ws.rendered.take() {
                engine.texture_pool.release(old);
            }
            engine.develop.working_space = Some(ws);
            let texture = engine.texture_pool.acquire(size.0, size.1)?;
            ws.rendered = Some(texture);
            engine.develop.working_space = Some(ws);
            texture
        }
    };
    let _ = doc_pass(engine, &engine.shaders.copy_exact, ())
        .texture("u_tex", engine.composite_texture)
        .draw(Target::Texture(texture));
    Ok(())
}

/// What a read of the rendered image calls first (the statistics through
/// `statistics_image` and `hdr_statistics_image`, and the float read): from
/// now on live frames keep their rendered image, and if they did not until
/// now the frame is drawn again so there is one to read. Without the
/// working space it does nothing.
pub fn want_rendered(engine: &mut EngineInner) {
    let Some(ws) = engine.develop.working_space.as_mut() else { return };
    if ws.keep_rendered {
        return;
    }
    ws.keep_rendered = true;
    engine.needs_recomposite = true;
    render(engine);
}

/// The last live frame's rendered image through the output step for sRGB,
/// with no dither, in scratch A, inside `rect` (the whole document when
/// `None`): what the statistics read, whatever the screen is. `None` when
/// the document has no working space or no frame has been drawn with it.
pub fn statistics_image(engine: &EngineInner, rect: Option<Rect>) -> Option<TextureHandle> {
    let settings = crate::develop::output::settings_for(engine, lopsy_core::output::OutputTarget::Srgb, false, true);
    rendered_through(engine, rect, &settings)
}

/// The last live frame's rendered image through the HDR output for the
/// HDR canvas in sRGB primaries with `peak`, in scratch A: what the HDR
/// histogram reads, whatever the screen is. `None` as for
/// `statistics_image`.
pub fn hdr_statistics_image(engine: &EngineInner, peak: f32) -> Option<TextureHandle> {
    let settings = crate::develop::output::hdr_settings_for(engine, lopsy_core::output::OutputTarget::ExtendedSrgb, peak);
    rendered_through(engine, None, &settings)
}

/// The last live frame's rendered image through the output step for
/// `settings`, in scratch A, inside `rect` (the whole document when `None`).
fn rendered_through(engine: &EngineInner, rect: Option<Rect>, settings: &lopsy_core::output::OutputSettings) -> Option<TextureHandle> {
    let rendered = engine.develop.working_space?.rendered.filter(|&t| engine.texture_pool.contains(t))?;
    let program = match engine.shaders.output() {
        Ok(program) => program,
        Err(e) => {
            crate::host::log(crate::host::LogLevel::Error, &format!("Output shader: {e}"));
            return None;
        }
    };
    let pass = crate::develop::output::pass(engine, &program, rendered, settings);
    let scissor = rect.map_or(Scissor::Off, Scissor::Rect);
    let is_drawn = over_document(engine, pass).scissor(scissor).draw(Target::Framebuffer(engine.scratch_fbo_a));
    is_drawn.then_some(engine.scratch_texture_a)
}

/// The shaped vignette and grain over the composite, last in the develop
/// chain, when set and active.
/// Finish (stage 9) over the composite, when it is active: on encoded
/// values without the working space, on the rendered composite with it.
pub fn apply_finish(engine: &mut EngineInner) -> Result<(), String> {
    let Some(s) = engine.develop.finish.filter(lopsy_core::finish::FinishSettings::is_active) else {
        return Ok(());
    };
    through_scratch_a(engine, |e| {
        let program = e.shaders.finish()?;
        // With the working space the pass carries the rendered composite
        // into the display encoding and back itself, negatives kept.
        let (to_display, from_display) = crate::develop::working_space::display_matrices();
        let params = crate::gpu::params::develop::FinishParams {
            to_display,
            from_display,
            space: i32::from(e.develop.working_space.is_some()),
            vignette: [s.vignette, s.size, s.roundness, s.feather],
            grain: [s.grain, s.grain_size, s.roughness, s.grain_scale],
            doc_size: [e.doc_width as f32, e.doc_height as f32],
            seed: s.seed,
            region: e.region_uniform(),
        };
        Ok(draw_scratch_a(e, e.pass(&program, params).texture("u_tex", e.composite_texture)))
    })
}

/// The clipping warning over the live composite (never in exports): blue
/// where any channel is at or below 0, red where any is at or above 1, or
/// at the peak in the HDR view.
fn apply_clipping_warning(engine: &mut EngineInner) -> Result<(), String> {
    let (shadows, highlights) = engine.develop.clipping_warning;
    if !shadows && !highlights {
        return Ok(());
    }
    let program = engine.shaders.clip_warning()?;
    // With the working space the frame has been through the output step,
    // which brings every channel inside 0..1 (SDR) or 0..the peak (the HDR
    // view): what clips on screen is what shows as 0 or as the top, within
    // half an 8-bit step. The HDR canvas holds the peak encoded with the
    // sRGB curve, so the top is that.
    let margin = if engine.develop.working_space.is_some() { 0.5 / 255.0 } else { 0.0 };
    // Exactly 1 otherwise: the sRGB curve at 1 rounds a hair under it.
    let white = if engine.develop.working_space.is_some() && crate::develop::output::live_is_hdr(engine) {
        lopsy_core::colorimetry::srgb_encode(crate::develop::output::live_peak(engine))
    } else {
        1.0
    };
    let params = crate::gpu::params::develop::ClipWarningParams { shadows: i32::from(shadows), highlights: i32::from(highlights), margin, white };
    through_scratch_a(engine, |e| Ok(draw_scratch_a(e, e.pass(&program, params).texture("u_tex", e.composite_texture))))
}

/// The gamut warning over the live composite (never in exports), on its
/// rendered data just before the output step: a flat middle grey where the
/// proof space (`engine.develop.gamut_warning`) cannot hold the colour, which the
/// output step then renders as that grey for the screen. Called only with
/// the working space, and after the rendered image is kept, so the
/// statistics never see it.
fn apply_gamut_warning(engine: &mut EngineInner) -> Result<(), String> {
    let Some(proof) = engine.develop.gamut_warning else { return Ok(()) };
    expect_space(engine, CompositeSpace::Rendered, "The gamut warning");
    through_scratch_a(engine, |e| {
        let program = e.shaders.gamut_warning()?;
        let params = crate::develop::output::gamut_warning_params(proof.gamut());
        Ok(draw_scratch_a(e, e.pass(&program, params).texture("u_tex", e.composite_texture)))
    })
}

/// The print preview over the live composite (never in exports), on its
/// rendered data just before the gamut warning and the output step: each
/// colour as the printer of `engine.print_preview`'s profile would print
/// it, and with its warning a flat middle grey where it cannot
/// (`develop::print_preview`). Called only with the working space, and
/// after the rendered image is kept, so the statistics never see it.
fn apply_print_preview(engine: &mut EngineInner) -> Result<(), String> {
    let Some(preview) = engine.print_preview.filter(|p| p.is_shown) else { return Ok(()) };
    if !engine.texture_pool.contains(preview.texture) {
        return Ok(());
    }
    expect_space(engine, CompositeSpace::Rendered, "The print preview");
    through_scratch_a(engine, |e| {
        let program = e.shaders.print_preview()?;
        let params = crate::develop::print_preview::params(preview.size, preview.warns);
        Ok(draw_scratch_a(e, e.pass(&program, params).texture("u_tex", e.composite_texture).texture("u_table", preview.texture)))
    })
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum AreasMode {
    Apply,
    Overlay,
}

/// The document's areas over the composite in place (`Apply`), or the red
/// mask overlay of `engine.develop.area_overlay` (`Overlay`, live frame only). A
/// no-op without areas, or for `Overlay` without a valid index.
pub(crate) fn apply_areas(engine: &mut EngineInner, mode: AreasMode) -> Result<(), String> {
    let count = engine.develop.areas.len();
    let overlay = engine.develop.area_overlay.filter(|&i| i < count);
    if count == 0 || (mode == AreasMode::Overlay && overlay.is_none()) {
        return Ok(());
    }
    through_scratch_a(engine, |e| {
        let program = e.shaders.areas()?;
        let params = crate::gpu::params::develop::AreasParams {
            areas: crate::gpu::uniforms::Vec4Array::from_floats(&e.develop.area_values()),
            count: count as i32,
            mode: if mode == AreasMode::Overlay { 1 } else { 0 },
            overlay: overlay.unwrap_or(0) as i32,
            region: e.region_uniform(),
        };
        let pass = e.pass(&program, params).texture("u_tex", e.composite_texture);
        Ok(draw_scratch_a(e, crate::develop::masks::bind(e, pass)))
    })
}

/// Each area's layer, in the areas' order, after the areas pass
/// (`lopsy_core::areas`, "An area's layer"). For an area that was given
/// settings of its own (`engine.develop.area_layers`), the composite is kept aside,
/// run through the document's develop stages again with the area's settings
/// in place of the document's, and laid back over what was kept with the
/// area's mask as its opacity (`area_layer.wgsl`). An area without any draws
/// nothing.
pub(crate) fn apply_area_layers(engine: &mut EngineInner) -> Result<(), String> {
    let areas = engine.develop.areas.clone();
    let count = areas.len().min(engine.develop.area_layers.len());
    for index in 0..count {
        let ws = engine.develop.working_space.is_some();
        let Some(layer) = engine.develop.area_layers[index].clone().filter(|l| area_layer_draws(l, ws)) else {
            continue;
        };
        area_layer(engine, index, &areas[index], layer).map_err(|e| format!("area {index}: {e}"))?;
    }
    Ok(())
}

/// Whether a layer would change the image: a stage of it is set and on.
/// With the working space (`ws`) its Whites, Blacks and Vibrance act in the
/// document's tone and look passes, not here, and its image adjustments
/// and old colour by hue are not used.
pub(crate) fn area_layer_draws(layer: &crate::engine::AreaLayer, ws: bool) -> bool {
    let wrapped = layer.detail.is_some_and(|d| d.reduces_noise() || d.sharpens())
        || layer.local_contrast.is_some_and(|l| l.is_active())
        || layer.finish.is_some();
    if ws {
        return wrapped || area_look_run(layer).draws();
    }
    wrapped || has_any_adjustment(&layer.adjustments) || layer.color_mixer.is_some()
}

/// An area layer's own run of the look pass: its Color by hue, grade and
/// curves.
fn area_look_run(layer: &crate::engine::AreaLayer) -> crate::develop::look::LookRun<'static> {
    let look = layer.look.filter(crate::develop::look::AreaLook::runs_look);
    crate::develop::look::area_run(look, layer.look_curves)
}

/// An area layer's stages with the working space: its look pass on the
/// rendered image; its noise reduction inside the display encoding; its
/// haze and its large and small details on the rendered image, with the
/// document's linear stages (an area's layer runs after the tone pass, so
/// its haze acts on rendered data); then its sharpening and finish, which
/// take the rendered image and work in the display encoding inside their
/// own passes, as the document's do.
fn area_layer_working_space(engine: &mut EngineInner, layer: &crate::engine::AreaLayer) -> Result<(), String> {
    let run = area_look_run(layer);
    if run.draws() {
        apply_area_look(engine, &run)?;
    }
    // The document's settings step aside for the area's, and are back
    // before anything is returned.
    let document = (
        std::mem::replace(&mut engine.develop.detail, layer.detail),
        std::mem::replace(&mut engine.develop.local_contrast, layer.local_contrast),
        std::mem::replace(&mut engine.develop.finish, layer.finish),
    );
    let result = area_layer_working_space_stages(engine, layer);
    (engine.develop.detail, engine.develop.local_contrast, engine.develop.finish) = document;
    result
}

/// [`area_layer_working_space`]'s stages after the look, with the area's
/// settings in the document's place.
fn area_layer_working_space_stages(engine: &mut EngineInner, layer: &crate::engine::AreaLayer) -> Result<(), String> {
    use crate::develop::working_space::Conversion;
    if layer.detail.is_some_and(|d| d.reduces_noise()) {
        convert_composite(engine, Conversion::ToDisplay)?;
        let result = crate::develop::detail::apply_noise_reduction(engine);
        // Back to rendered data whatever happened, so the space is right.
        let back = convert_composite(engine, Conversion::FromDisplay);
        result.and(back)?;
    }
    if layer.local_contrast.is_some_and(|l| l.is_active()) {
        // Haze and the two details on the rendered image: the document's
        // linear stages, through the area's mask.
        crate::develop::detail::apply_haze(engine)?;
        crate::develop::detail::apply_local_contrast_linear(engine)?;
    }
    crate::develop::detail::apply_sharpening(engine)?;
    apply_finish(engine)
}

/// An area layer's stages without the working space, as they always ran.
fn area_layer_display(engine: &mut EngineInner, layer: crate::engine::AreaLayer) -> Result<(), String> {
    // The document's settings step aside for the area's, and the stages run
    // as they do for the document. They are back before anything is
    // returned.
    let document = (
        std::mem::replace(&mut engine.adjustments, layer.adjustments),
        std::mem::replace(&mut engine.develop.color_mixer, layer.color_mixer),
        std::mem::replace(&mut engine.develop.detail, layer.detail),
        std::mem::replace(&mut engine.develop.local_contrast, layer.local_contrast),
        std::mem::replace(&mut engine.develop.finish, layer.finish),
    );
    let steps: [fn(&mut EngineInner) -> Result<(), String>; 6] = [
        crate::develop::detail::apply_noise_reduction,
        crate::develop::detail::apply_local_contrast,
        apply_image_adjustments,
        apply_color_mixer,
        crate::develop::detail::apply_sharpening,
        apply_finish,
    ];
    let result = steps.iter().try_for_each(|step| step(engine));
    (engine.adjustments, engine.develop.color_mixer, engine.develop.detail, engine.develop.local_contrast, engine.develop.finish) = document;
    result
}

fn area_layer(engine: &mut EngineInner, index: usize, area: &lopsy_core::areas::Area, layer: crate::engine::AreaLayer) -> Result<(), String> {
    let program = engine.shaders.area_layer()?;
    let (w, h) = (engine.doc_width, engine.doc_height);
    // The image as it is, kept while the stages below work on the composite.
    let original = engine.texture_pool.acquire(w, h)?;
    let is_kept = doc_pass(engine, &engine.shaders.copy_exact, ())
        .texture("u_tex", engine.composite_texture)
        .draw(Target::Texture(original));
    if !is_kept {
        engine.texture_pool.release(original);
        return Err("the composite could not be kept".to_string());
    }

    let stages = if engine.develop.working_space.is_some() {
        area_layer_working_space(engine, &layer)
    } else {
        area_layer_display(engine, layer)
    };
    if let Err(e) = stages {
        // The composite as it was before the area's stages, not half of them.
        let _ = doc_pass(engine, &engine.shaders.copy_exact, ()).texture("u_tex", original).draw(Target::Framebuffer(engine.composite_fbo));
        engine.texture_pool.release(original);
        return Err(e);
    }

    let params = crate::gpu::params::develop::AreaLayerParams {
        area: Vec4Array::from_floats(&lopsy_core::areas::area_values(std::slice::from_ref(area))),
        region: engine.region_uniform(),
        index: index as i32,
    };
    let is_drawn = {
        let pass = engine.pass(&program, params).texture("u_tex", original).texture("u_adjusted", engine.composite_texture);
        draw_scratch_a(engine, crate::develop::masks::bind(engine, pass))
    };
    if !is_drawn {
        let _ = doc_pass(engine, &engine.shaders.copy_exact, ()).texture("u_tex", original).draw(Target::Framebuffer(engine.composite_fbo));
    }
    engine.texture_pool.release(original);
    commit_scratch_a(engine, is_drawn)
}

/// Color by hue over the composite in place when it is set: composite ->
/// scratch A through `color_mixer.wgsl`, the result the composite. A no-op
/// when `engine.develop.color_mixer` is `None`.
pub(crate) fn apply_color_mixer(engine: &mut EngineInner) -> Result<(), String> {
    let Some(values) = engine.develop.color_mixer else {
        return Ok(());
    };
    through_scratch_a(engine, |e| {
        let program = e.shaders.color_mixer()?;
        let params = crate::gpu::params::develop::ColorMixerParams { values: crate::gpu::uniforms::Vec4Array::from_floats(&values) };
        Ok(draw_scratch_a(e, e.pass(&program, params).texture("u_tex", e.composite_texture)))
    })
}

/// Apply image adjustments (exposure, contrast, highlights, shadows, whites,
/// blacks), then the vignette, to the composite: each composite → scratch A,
/// the result the composite.
pub(crate) fn apply_image_adjustments(engine: &mut EngineInner) -> Result<(), String> {
    if has_any_adjustment(&engine.adjustments) {
        through_scratch_a(engine, |e| {
            Ok(adjustments_pass(e, e.composite_texture, &e.adjustments, OverWhite::Clipped).draw(Target::Framebuffer(e.scratch_fbo_a)))
        })?;
    }
    if engine.adjustments.vignette.abs() > 1e-6 {
        through_scratch_a(engine, |e| {
            Ok(vignette_pass(e, e.composite_texture, e.adjustments.vignette).draw(Target::Framebuffer(e.scratch_fbo_a)))
        })?;
    }
    Ok(())
}

/// Apply `adj` to a document-sized target in place: its texture → scratch_a
/// via the adjustments shader (→ scratch_b via the vignette when there is
/// one), then copied back. Used for per-group adjustments, where the source
/// is the group scratch (transparent background) rather than the composite.
fn apply_adjustments_to_texture(engine: &EngineInner, target: DocTarget, adj: &ImageAdjustmentState, over_white: OverWhite) {
    let pass = adjustments_pass(engine, target.tex, adj, over_white);
    if !pass.draw(Target::Framebuffer(engine.scratch_fbo_a)) {
        return;
    }

    let result = if adj.vignette.abs() > 1e-6 {
        let _ = vignette_pass(engine, engine.scratch_texture_a, adj.vignette).draw(Target::Framebuffer(engine.scratch_fbo_b));
        engine.scratch_texture_b
    } else {
        engine.scratch_texture_a
    };
    copy_doc(engine, result, target.fbo, Scissor::Off);
}

#[cfg(test)]
mod tests {
    use super::reduction_steps;

    #[test]
    fn a_reduction_within_one_box_footprint_is_one_step() {
        assert_eq!(reduction_steps((7728, 5152), (2048, 1365)), vec![(2048, 1365)]);
        assert_eq!(reduction_steps((7728, 5152), (7728, 5152)), vec![(7728, 5152)]);
        assert_eq!(reduction_steps((1280, 640), (10, 5)), vec![(10, 5)]);
    }

    #[test]
    fn a_longer_reduction_steps_down_so_no_step_skips_a_texel() {
        assert_eq!(reduction_steps((7728, 5152), (16, 11)), vec![(121, 81), (16, 11)]);
        let steps = reduction_steps((100_000, 8), (1, 1));
        assert_eq!(steps.last(), Some(&(1, 1)));
        let mut at = (100_000u32, 8u32);
        for &step in &steps {
            assert!(at.0 <= step.0 * 128 && at.1 <= step.1 * 128, "{at:?} -> {step:?}");
            at = step;
        }
    }
}
