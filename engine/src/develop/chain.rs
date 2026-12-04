//! The develop chain's runner: the stages from the RAW (or input) step to
//! the last one before the output step, in the order `develop/mod.rs`'s
//! stage table gives, for the live frame and every export alike.
//!
//! There are two tables, one for each kind of document: [`LEGACY_STAGES`]
//! without the working space, where every stage reads and writes
//! sRGB-encoded values as Lopsy always has, and [`LINEAR_STAGES`] with it,
//! where each stage says whether it works on rendered linear Rec. 2020 or
//! inside the display encoding, and the runner converts the composite
//! between the two only round a stage that draws. A stage's `apply` runs
//! only when its `draws` says so.
//!
//! Every step returns a `Result`. The live frame logs a failure and goes on
//! with the next step, so the screen still shows a picture; an export stops
//! at the first one and fails ([`ChainRun::settle`]), so no file is written
//! without a stage it asked for.
//!
//! What the composite holds is kept in `EngineInner::composite_space` and
//! checked in debug builds where each step begins ([`expect_space`]).

use crate::document::compositor::{self, AreasMode};
use crate::engine::EngineInner;

/// Which run of the develop chain.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum ChainRun {
    /// The live frame: sharpening may show its mask instead.
    Live,
    /// The live frame's photo while the sharpening mask view is on: as
    /// `Live`, with real sharpening in place of the mask. What the
    /// statistics keep ([`run_live`]).
    LivePhoto,
    /// An export. The 16-bit exports apply the image adjustments; the 8-bit
    /// export and Flatten never have in Lopsy, and still do not.
    Export { with_adjustments: bool },
}

impl ChainRun {
    pub fn applies_adjustments(self) -> bool {
        !matches!(self, ChainRun::Export { with_adjustments: false })
    }

    /// `what`'s result in this run: an export's first failure is the
    /// export's (returned, named), the live frame's is logged and the frame
    /// goes on.
    pub fn settle(self, what: &str, result: Result<(), String>) -> Result<(), String> {
        match result {
            Ok(()) => Ok(()),
            Err(e) if matches!(self, ChainRun::Export { .. }) => Err(format!("{what}: {e}")),
            Err(e) => {
                crate::host::log(crate::host::LogLevel::Error, &format!("{what}: {e}"));
                Ok(())
            }
        }
    }
}

/// What the composite holds, as the chain goes.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum CompositeSpace {
    /// The blended layers (stage 1): camera RGB for a RAW photo, the
    /// photo's own encoding otherwise.
    #[default]
    Layers,
    /// Scene linear Rec. 2020, with the working space, before the tone pass.
    Scene,
    /// Rendered linear Rec. 2020, with the working space, after the tone
    /// pass (for a photo that is not RAW, the input step's result whether
    /// or not the tone pass ran: rendered equals scene).
    Rendered,
    /// sRGB-encoded values in sRGB primaries: every stage without the
    /// working space, and the stages inside its display encoding.
    Display,
    /// After the output step, in a screen's or a file's space.
    Output,
}

/// Debug builds check that the composite holds what a step expects.
pub fn expect_space(engine: &EngineInner, space: CompositeSpace, step: &str) {
    debug_assert_eq!(engine.composite_space, space, "{step} expects the composite in another space");
}

/// What a stage is, for the runner to find it by.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum StageTag {
    NoiseReduction,
    LocalContrast,
    ImageAdjustments,
    ColorMixer,
    Look,
    Areas,
    AreaLayers,
    Sharpening,
    Finish,
}

/// A stage between the RAW (or input) step and the output step.
pub struct Stage {
    pub tag: StageTag,
    /// The name a failure is reported under.
    pub name: &'static str,
    /// What it works on: `Display` for every stage without the working
    /// space; `Rendered` or `Display` with it.
    pub space: CompositeSpace,
    /// Whether it changes the image in this run.
    pub draws: fn(&EngineInner, ChainRun) -> bool,
    /// The stage over the composite in place; called only when `draws`.
    pub apply: fn(&mut EngineInner, ChainRun) -> Result<(), String>,
}

/// The stages without the working space, in order, all on sRGB-encoded
/// values, as they always ran.
pub const LEGACY_STAGES: [Stage; 8] = [
    Stage {
        tag: StageTag::NoiseReduction,
        name: "Noise reduction",
        space: CompositeSpace::Display,
        draws: |e, _| e.develop.detail.is_some_and(|d| d.reduces_noise()),
        apply: |e, _| super::detail::apply_noise_reduction(e),
    },
    Stage {
        tag: StageTag::LocalContrast,
        name: "Local contrast",
        space: CompositeSpace::Display,
        draws: |e, _| e.develop.local_contrast.is_some_and(|l| l.is_active()),
        apply: |e, _| super::detail::apply_local_contrast(e),
    },
    Stage {
        tag: StageTag::ImageAdjustments,
        name: "Image adjustments",
        space: CompositeSpace::Display,
        draws: image_adjustments_draw,
        apply: |e, _| compositor::apply_image_adjustments(e),
    },
    Stage {
        tag: StageTag::ColorMixer,
        name: "Color by hue",
        space: CompositeSpace::Display,
        draws: |e, _| e.develop.color_mixer.is_some(),
        apply: |e, _| compositor::apply_color_mixer(e),
    },
    Stage {
        tag: StageTag::Areas,
        name: "Areas",
        space: CompositeSpace::Display,
        draws: |e, _| !e.develop.areas.is_empty(),
        apply: |e, _| compositor::apply_areas(e, AreasMode::Apply),
    },
    Stage {
        tag: StageTag::AreaLayers,
        name: "Area layer",
        space: CompositeSpace::Display,
        draws: |e, _| area_layers_draw(e, false),
        apply: |e, _| compositor::apply_area_layers(e),
    },
    Stage { tag: StageTag::Sharpening, name: "Sharpening", space: CompositeSpace::Display, draws: sharpening_draws, apply: apply_sharpening },
    Stage {
        tag: StageTag::Finish,
        name: "Finish",
        space: CompositeSpace::Display,
        draws: |e, _| e.develop.finish.is_some_and(|f| f.is_active()),
        apply: |e, _| compositor::apply_finish(e),
    },
];

/// The stages with the working space, in order, after the tone pass. Noise
/// reduction, defringe and haze have run on scene data by then
/// ([`enter_working_space`]); the image adjustments, the old colour by hue and the
/// old areas pass do not run at all (the tone pass and the look pass do
/// their jobs). Sharpening and finish, whose arithmetic assumes
/// sRGB-encoded values, take the rendered composite and carry it into that
/// encoding and back inside their own passes, so no stage here converts the
/// composite.
pub const LINEAR_STAGES: [Stage; 5] = [
    Stage {
        tag: StageTag::LocalContrast,
        name: "Local contrast",
        space: CompositeSpace::Rendered,
        draws: |e, _| e.develop.local_contrast.is_some_and(|l| lopsy_core::linear_detail::local_contrast_draws(&l)),
        apply: |e, _| super::detail::apply_local_contrast_linear(e),
    },
    Stage {
        tag: StageTag::Look,
        name: "Look",
        space: CompositeSpace::Rendered,
        draws: |e, _| super::look::document_run(e).draws(),
        apply: |e, _| compositor::apply_document_look(e),
    },
    Stage {
        tag: StageTag::AreaLayers,
        name: "Area layer",
        space: CompositeSpace::Rendered,
        draws: |e, _| area_layers_draw(e, true),
        apply: |e, _| compositor::apply_area_layers(e),
    },
    Stage { tag: StageTag::Sharpening, name: "Sharpening", space: CompositeSpace::Rendered, draws: sharpening_draws, apply: apply_sharpening },
    Stage {
        tag: StageTag::Finish,
        name: "Finish",
        space: CompositeSpace::Rendered,
        draws: |e, _| e.develop.finish.is_some_and(|f| f.is_active()),
        apply: |e, _| compositor::apply_finish(e),
    },
];

/// The table for `engine`'s document.
fn stages(engine: &EngineInner) -> &'static [Stage] {
    if engine.develop.working_space.is_some() { &LINEAR_STAGES } else { &LEGACY_STAGES }
}

/// Whether Lopsy's image adjustments run: an export that skips them does not.
fn image_adjustments_draw(e: &EngineInner, run: ChainRun) -> bool {
    run.applies_adjustments() && (compositor::has_any_adjustment(&e.adjustments) || e.adjustments.vignette.abs() > 1e-6)
}

/// Whether any area's layer draws (`ws`: with the working space).
fn area_layers_draw(e: &EngineInner, ws: bool) -> bool {
    let count = e.develop.areas.len();
    e.develop.area_layers.iter().take(count).any(|l| l.as_ref().is_some_and(|l| compositor::area_layer_draws(l, ws)))
}

/// Whether sharpening draws in `run`: in the live frame its mask draws in
/// its place while the mask view is on, whether or not it sharpens.
pub fn sharpening_draws(e: &EngineInner, run: ChainRun) -> bool {
    match run {
        ChainRun::Live => e.develop.detail.is_some_and(|d| d.sharpens() || e.develop.detail_mask_view),
        ChainRun::LivePhoto | ChainRun::Export { .. } => e.develop.detail.is_some_and(|d| d.sharpens()),
    }
}

fn apply_sharpening(e: &mut EngineInner, run: ChainRun) -> Result<(), String> {
    match run {
        ChainRun::Live => super::detail::apply_sharpening_live(e),
        ChainRun::LivePhoto | ChainRun::Export { .. } => super::detail::apply_sharpening(e),
    }
}

/// The develop chain over the composite, from the RAW step to the last
/// stage before the output step. With the working space the composite is
/// rendered linear Rec. 2020 afterwards; without it, everything is as it
/// always was. An export's first failure is returned.
pub fn run(engine: &mut EngineInner, run: ChainRun) -> Result<(), String> {
    enter(engine, run)?;
    let table = stages(engine);
    run_stages(engine, run, table)?;
    back_to_rendered(engine, run)
}

/// The chain's start: composed areas' masks built from the composite at
/// stage 1 (`develop::masks`, nothing without one), the RAW step, and with
/// the working space its entry ([`enter_working_space`]), after which the
/// composite is rendered data. The spot fixes (`develop::spots`) follow
/// the RAW step at once without the working space, and the input step
/// inside its entry with it.
fn enter(engine: &mut EngineInner, run: ChainRun) -> Result<(), String> {
    expect_space(engine, CompositeSpace::Layers, "The chain");
    run.settle("Area masks", super::masks::build(engine))?;
    if engine.develop.working_space.is_some() {
        return enter_working_space(engine, run);
    }
    super::scene_cache::forget(engine);
    run.settle("RAW develop", compositor::apply_raw_develop(engine))?;
    engine.composite_space = CompositeSpace::Display;
    run.settle("Spot fixes", super::spots::apply(engine))
}

/// Into the working space: the RAW step (which leaves scene data) for a
/// RAW photo, the input step for any other; then the stages on scene data
/// (noise reduction, defringe, haze) and the tone pass. The tone pass also holds tone on
/// scene data; a photo that is not RAW runs it only when that has something
/// to do. A live frame takes the scene image from `develop::scene_cache`
/// when nothing it is made of changed since a frame kept it. When nothing
/// would run between the RAW step and the tone pass ([`raw_step_folds`]),
/// the tone pass runs the RAW step itself, and nothing is cached: the
/// scene image would be the RAW step's alone, which the fold makes free.
fn enter_working_space(engine: &mut EngineInner, run: ChainRun) -> Result<(), String> {
    let Some(ws) = engine.develop.working_space else { return Ok(()) };
    let is_raw = engine.develop.raw.is_some();
    let folds = raw_step_folds(engine);
    let is_live = matches!(run, ChainRun::Live | ChainRun::LivePhoto);
    let key = (is_live && !folds).then(|| super::scene_cache::key(engine)).flatten();
    let is_restored = key.as_ref().is_some_and(|key| super::scene_cache::restore(engine, key));
    if folds {
        // Nothing to keep: the scene image is never made.
        if is_live {
            super::scene_cache::forget(engine);
        }
    } else if !is_restored {
        // Whether every step drew: only then is the result worth keeping.
        let mut is_whole = true;
        let mut step = |what: &str, result: Result<(), String>| {
            is_whole &= result.is_ok();
            run.settle(what, result)
        };
        if is_raw {
            step("RAW develop", compositor::apply_raw_develop(engine))?;
        } else {
            step("Input step", compositor::convert_composite(engine, super::working_space::Conversion::Input(ws.source)))?;
            compositor::capture_into(engine, engine.develop.neutral_capture);
        }
        // A live frame whose RAW or input step failed goes on from the layers,
        // and its stages assume scene data: it is wrong, but it is shown.
        engine.composite_space = CompositeSpace::Scene;
        // The stages on scene data, before the tone pass (and before the
        // scene statistics are read, so they describe what the tone pass
        // sees): noise reduction on the linear data as it is
        // (`lopsy_core::denoise`), then defringe (`lopsy_core::defringe`),
        // then haze (`lopsy_core::linear_detail`). Each is skipped when it
        // has nothing to do.
        step("Spot fixes", super::spots::apply(engine))?;
        step("Noise reduction", super::denoise::apply(engine))?;
        step("Defringe", super::defringe::apply(engine))?;
        step("Haze", super::detail::apply_haze(engine))?;
        match key {
            Some(key) if is_whole => super::scene_cache::offer(engine, key),
            // An export leaves the live frames' image as it is.
            _ if is_live => super::scene_cache::forget(engine),
            _ => {}
        }
    }
    if !folds {
        engine.composite_space = CompositeSpace::Scene;
        compositor::capture_into(engine, engine.develop.scene_capture);
    }
    if is_raw || super::tone::scene_is_active(engine) {
        run.settle("Tone", compositor::apply_tone(engine, folds))?;
    }
    engine.composite_space = CompositeSpace::Rendered;
    Ok(())
}

/// Whether the tone pass runs the RAW step itself
/// (`develop::tone::pass_with_raw_step`), saving a pass: with the working
/// space, on a RAW document, when nothing between the two reads or draws
/// the composite (spot fixes, the scene stages, a statistics read's
/// capture of the scene image).
pub fn raw_step_folds(engine: &EngineInner) -> bool {
    engine.develop.working_space.is_some()
        && engine.develop.raw.is_some()
        && engine.develop.scene_capture.is_none()
        && !super::spots::draws(engine)
        && !scene_stages_draw(engine)
}

/// Whether any stage on scene data may draw. Noise reduction counts when
/// its settings reduce noise, even if its model then keeps no level.
fn scene_stages_draw(engine: &EngineInner) -> bool {
    engine.develop.detail.is_some_and(|d| d.reduces_noise())
        || super::defringe::draws(engine)
        || engine.develop.local_contrast.is_some_and(|s| lopsy_core::linear_detail::haze_draws(&s))
}

/// `stages` over the composite; with the working space each stage that
/// draws is converted into its own space first.
fn run_stages(engine: &mut EngineInner, run: ChainRun, stages: &[Stage]) -> Result<(), String> {
    let has_working_space = engine.develop.working_space.is_some();
    for stage in stages {
        if !(stage.draws)(engine, run) {
            continue;
        }
        if has_working_space && stage.space != engine.composite_space {
            let conversion = conversion_between(engine.composite_space, stage.space);
            if let Err(e) = compositor::convert_composite(engine, conversion) {
                // The live frame skips a stage it could not convert for.
                run.settle(stage.name, Err(e))?;
                continue;
            }
        }
        expect_space(engine, stage.space, stage.name);
        run.settle(stage.name, (stage.apply)(engine, run))?;
    }
    Ok(())
}

/// The composite, after the stages, back to rendered data.
fn back_to_rendered(engine: &mut EngineInner, run: ChainRun) -> Result<(), String> {
    if engine.develop.working_space.is_none() || engine.composite_space == CompositeSpace::Rendered {
        return Ok(());
    }
    let conversion = conversion_between(engine.composite_space, CompositeSpace::Rendered);
    run.settle("Display encoding", compositor::convert_composite(engine, conversion))
}

fn conversion_between(from: CompositeSpace, to: CompositeSpace) -> super::working_space::Conversion {
    use super::working_space::Conversion;
    match (from, to) {
        (CompositeSpace::Rendered, CompositeSpace::Display) => Conversion::ToDisplay,
        _ => Conversion::FromDisplay,
    }
}

/// The live frame's develop chain, and with the working space its rendered
/// image kept for the statistics (`compositor::keep_rendered`). The kept
/// image is the photo, never a screen-only view. While the sharpening mask
/// view draws and the image is kept, the chain splits at sharpening: the
/// composite there is set aside in scratch B (which nothing else holds
/// across these stages), sharpening and the stages after it run for real
/// and that result is kept, then the set-aside composite comes back and the
/// same stages run with the mask for the screen. Sharpening and finish run
/// twice then, and only then: with the view off, or with nothing asking for
/// the kept image, the frame is the chain once, as it always was. Failures
/// are logged; the frame goes on.
pub fn run_live(engine: &mut EngineInner) {
    let live = ChainRun::Live;
    let keeps = engine.develop.working_space.is_some_and(|ws| ws.keep_rendered);
    let splits = keeps && engine.develop.detail_mask_view && sharpening_draws(engine, live);
    if !splits {
        let _ = run(engine, live);
        if engine.develop.working_space.is_some() {
            let _ = live.settle("Rendered image", compositor::keep_rendered(engine));
        }
        return;
    }
    let _ = enter(engine, live);
    let table = stages(engine);
    let at = table.iter().position(|s| s.tag == StageTag::Sharpening).unwrap_or(table.len());
    let (before, after) = table.split_at(at);
    let _ = run_stages(engine, live, before);
    let space = engine.composite_space;
    let _ = live.settle("Set aside", compositor::set_aside_in_scratch_b(engine));
    let _ = run_stages(engine, ChainRun::LivePhoto, after);
    let _ = back_to_rendered(engine, ChainRun::LivePhoto);
    let _ = live.settle("Rendered image", compositor::keep_rendered(engine));
    let _ = live.settle("Set aside", compositor::take_scratch_b(engine));
    engine.composite_space = space;
    let _ = run_stages(engine, live, after);
    let _ = back_to_rendered(engine, live);
}

#[cfg(test)]
mod tests {
    use super::{ChainRun, StageTag, LEGACY_STAGES, LINEAR_STAGES};

    #[test]
    fn an_export_fails_at_a_failed_step_and_the_live_frame_goes_on() {
        let failed = || Err("it did not draw".to_string());
        let export = ChainRun::Export { with_adjustments: true };
        assert_eq!(export.settle("Tone", failed()), Err("Tone: it did not draw".to_string()));
        assert_eq!(ChainRun::Live.settle("Tone", failed()), Ok(()));
        assert_eq!(ChainRun::LivePhoto.settle("Tone", failed()), Ok(()));
        assert_eq!(export.settle("Tone", Ok(())), Ok(()));
    }

    #[test]
    fn each_table_names_each_stage_once() {
        for table in [&LEGACY_STAGES[..], &LINEAR_STAGES[..]] {
            for (i, stage) in table.iter().enumerate() {
                assert!(table[i + 1..].iter().all(|s| s.tag != stage.tag), "{} twice", stage.name);
            }
            assert!(table.iter().any(|s| s.tag == StageTag::Sharpening));
        }
    }
}
