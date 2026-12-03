//! The develop settings of a photo as one value (`DevelopParams`), which a
//! host sets whole (`setDevelopParams`) in place of a setter per stage: the
//! engine checks all of it before it changes anything, and compares each
//! stage with what it holds, so a host sends the whole of it on every
//! change and keeps no record of what it sent.
//!
//! JSON, every field optional (absent or `null` is the stage off), and a
//! field this does not name is refused:
//!
//! - `tone`: `scene_tone::ToneSliders::parse`'s 8 floats (working space only).
//! - `look`: `look::LookSettings::parse`'s 44 floats (working space only).
//! - `mono`: `bw_mix::MonoMix::parse`'s 9 floats (working space only).
//! - `curves`: the recipe's curves as points (`curve::Curves`), sampled
//!   here (working space only).
//! - `detail`: `detail::DetailSettings::from_values`' 7 floats.
//! - `localContrast`: `detail::LocalContrastSettings::from_values`' 4 floats.
//! - `defringe`: `defringe::DefringeSettings::from_values`' 7 floats
//!   (working space only).
//! - `finish`: `finish::FinishSettings::from_values`' floats.
//!
//! The float layouts are those of the setters they replace, listed by
//! `developLayouts`. The areas, their layers and masks, the spot fixes and
//! the RAW step are set as before.

use serde::Deserialize;

use crate::bw_mix::MonoMix;
use crate::curve::Curves;
use crate::defringe::DefringeSettings;
use crate::detail::{DetailSettings, LocalContrastSettings};
use crate::finish::FinishSettings;
use crate::look::LookSettings;
use crate::scene_tone::ToneSliders;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct ParamsJson {
    tone: Option<Vec<f32>>,
    look: Option<Vec<f32>>,
    mono: Option<Vec<f32>>,
    curves: Option<Curves>,
    detail: Option<Vec<f32>>,
    local_contrast: Option<Vec<f32>>,
    defringe: Option<Vec<f32>>,
    finish: Option<Vec<f32>>,
}

/// A photo's develop settings, checked and clamped; each stage `None` where
/// it changes nothing.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct DevelopParams {
    pub tone: Option<ToneSliders>,
    pub look: Option<LookSettings>,
    pub mono: Option<MonoMix>,
    /// The curves' points; `None` when every one is the identity or neutral.
    pub curves: Option<Curves>,
    pub detail: Option<DetailSettings>,
    pub local_contrast: Option<LocalContrastSettings>,
    pub defringe: Option<DefringeSettings>,
    pub finish: Option<FinishSettings>,
}

impl DevelopParams {
    /// Read and check `json`; an error names the first stage that is wrong.
    pub fn parse(json: &str) -> Result<Self, String> {
        let raw: ParamsJson = serde_json::from_str(json).map_err(|e| format!("Develop settings: {e}"))?;
        let named = |what: &str, e: String| format!("{what}: {e}");
        let tone = raw.tone.as_deref().map(ToneSliders::parse).transpose().map_err(|e| named("tone", e))?;
        let look = raw.look.as_deref().map(LookSettings::parse).transpose().map_err(|e| named("look", e))?;
        let mono = raw.mono.as_deref().map(MonoMix::parse).transpose().map_err(|e| named("mono", e))?;
        if let Some(curves) = &raw.curves {
            // Every point checked now, so a set that is refused changes nothing.
            curves.check().map_err(|e| named("curves", e))?;
        }
        let detail = raw.detail.as_deref().map(DetailSettings::from_values).transpose().map_err(|e| named("detail", e))?;
        let local_contrast = raw.local_contrast.as_deref().map(LocalContrastSettings::from_values).transpose().map_err(|e| named("localContrast", e))?;
        let defringe = raw.defringe.as_deref().map(DefringeSettings::from_values).transpose().map_err(|e| named("defringe", e))?;
        let finish = raw.finish.as_deref().map(FinishSettings::from_values).transpose().map_err(|e| named("finish", e))?;
        Ok(Self {
            tone: tone.filter(|t| !t.is_identity()),
            look: look.filter(|l| !l.is_identity()),
            mono,
            curves: raw.curves.filter(|c| !c.is_identity()),
            detail,
            local_contrast,
            defringe: defringe.filter(|d| d.draws()),
            finish,
        })
    }

    /// Whether a stage only the working space runs is set.
    pub fn needs_working_space(&self) -> bool {
        self.tone.is_some() || self.look.is_some() || self.mono.is_some() || self.curves.is_some() || self.defringe.is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn absent_and_neutral_stages_are_off_and_unknown_fields_are_refused() {
        let p = DevelopParams::parse(r#"{"tone":[0,0,0,0,0,0,0,0],"curves":{"luminance":[{"x":0,"y":0},{"x":1,"y":1}],"red":[{"x":0,"y":0},{"x":1,"y":1}],"green":[{"x":0,"y":0},{"x":1,"y":1}],"blue":[{"x":0,"y":0},{"x":1,"y":1}]}}"#).unwrap();
        assert_eq!(p, DevelopParams::default());
        assert!(!p.needs_working_space());
        assert!(DevelopParams::parse(r#"{"tones":null}"#).is_err());
        assert!(DevelopParams::parse("{}").unwrap() == DevelopParams::default());
    }

    #[test]
    fn a_wrong_stage_is_named_and_nothing_is_kept() {
        let e = DevelopParams::parse(r#"{"tone":[1,0,0,0,0,0,0,0],"detail":[1,2]}"#).unwrap_err();
        assert!(e.starts_with("detail:"), "{e}");
        let e = DevelopParams::parse(r#"{"curves":{"luminance":[],"red":[],"green":[],"blue":[],"hueByHue":[{"x":0.5,"y":0.2},{"x":0.1,"y":0.3}]}}"#).unwrap_err();
        assert!(e.starts_with("curves:"), "{e}");
    }

    #[test]
    fn a_set_stage_is_kept_and_asks_for_the_working_space() {
        let p = DevelopParams::parse(r#"{"tone":[1,0,0,10,0,0,0,0]}"#).unwrap();
        assert_eq!(p.tone.map(|t| t.exposure), Some(1.0));
        assert!(p.needs_working_space());
    }
}
