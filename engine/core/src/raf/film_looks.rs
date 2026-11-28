//! The film looks (`crate::film_look`) of the Fujifilm film simulations
//! that have one, by the FilmMode makernote value (0x1401): a tone curve, a
//! saturation factor and the look's own numbers. A simulation listed here
//! renders with them in place of its curve and saturation in
//! `base_curves`; every other simulation keeps those.
//!
//! The curves and look tables were derived internally from publicly
//! available sources. They approximate the camera's rendering; they are not
//! Fujifilm's own processing.

use super::base_curves;
use crate::film_look::{FilmLook, HUE_NODES};

/// A film simulation's film look: its curve, saturation and look numbers.
#[derive(Clone, Copy, Debug)]
pub struct SimulationLook {
    /// The FilmMode values that select it.
    pub modes: &'static [u16],
    /// (scene luminance, rendered) control points from (0, 0), for
    /// `base_curves::curve_lut_from_points`.
    pub curve: [(f32, f32); 11],
    /// The mix toward luminance before the curve, as in `base_curves`.
    pub saturation: f32,
    pub look: FilmLook,
}

impl SimulationLook {
    /// The curve's table, as `base_curves::curve_lut` gives one.
    pub fn curve_lut(&self) -> Vec<f32> {
        base_curves::curve_lut_from_points(&self.curve)
    }
}

const fn look(per_channel: f32, hue_table: [[f32; 3]; HUE_NODES], lightness_chroma: [f32; 2]) -> FilmLook {
    FilmLook { per_channel, hue_table, lightness_chroma }
}

/// Velvia: FilmMode 0x200 and 0x400, the two codes `base_curves` gives
/// Velvia's curve and saturation.
pub const VELVIA: SimulationLook = SimulationLook {
    modes: &[0x200, 0x400],
    curve: [(0.000000, 0.000000), (0.001953, 0.000215), (0.007812, 0.000764), (0.022097, 0.007064), (0.044194, 0.036409), (0.088388, 0.130151), (0.176777, 0.287699), (0.297302, 0.457357), (0.500000, 0.736896), (0.707107, 0.945171), (1.000000, 1.000000)],
    saturation: 0.69073,
    look: look(
        0.86653,
        [
            [0.46179, -2.7648, 0.02626],
            [0.54437, 4.3243, 0.01353],
            [0.64060, 5.3150, 0.00220],
            [0.69138, 2.6230, 0.00125],
            [0.66877, -0.2406, -0.00885],
            [0.58423, -0.1248, -0.00878],
            [0.51574, 2.2791, 0.00305],
            [0.50654, 4.2837, 0.01593],
            [0.53040, 3.2249, 0.04070],
            [0.58395, -1.9712, 0.04624],
            [0.54210, -7.5814, 0.05108],
            [0.48050, -8.4372, 0.04813],
        ],
        [0.19317, -1.12383],
    ),
};

/// FilmMode 0x120, one of the codes `base_curves` gives Astia's curve and
/// saturation. The other Astia codes keep those.
pub const MODE_0X120: SimulationLook = SimulationLook {
    modes: &[0x120],
    curve: [(0.000000, 0.000000), (0.001953, 0.000911), (0.007812, 0.002682), (0.022097, 0.011507), (0.044194, 0.041180), (0.088388, 0.136618), (0.176777, 0.319162), (0.297302, 0.490386), (0.500000, 0.707193), (0.707107, 0.890057), (1.000000, 1.000000)],
    saturation: 0.78613,
    look: look(
        0.62017,
        [
            [0.13826, 0.2512, 0.01167],
            [0.27707, 3.5793, -0.00276],
            [0.39554, 2.6604, -0.00338],
            [0.41082, -0.9931, -0.00641],
            [0.32054, -4.4673, -0.02579],
            [0.26920, -5.5053, -0.02347],
            [0.27514, -4.9663, -0.01122],
            [0.31313, -4.2749, 0.00688],
            [0.34875, -4.3566, 0.02729],
            [0.33551, -5.9478, 0.03507],
            [0.22993, -6.2865, 0.03836],
            [0.12055, -3.9749, 0.02777],
        ],
        [-0.29512, -1.72126],
    ),
};

/// Classic Chrome: FilmMode 0x600. Its curve's last point is pinned to
/// white (1, 1), so a white in the scene renders white.
pub const CLASSIC_CHROME: SimulationLook = SimulationLook {
    modes: &[0x600],
    curve: [(0.000000, 0.000000), (0.001953, 0.000716), (0.007812, 0.001534), (0.022097, 0.009169), (0.044194, 0.035655), (0.088388, 0.120348), (0.176777, 0.311425), (0.297302, 0.520294), (0.500000, 0.723387), (0.707107, 0.870470), (1.000000, 1.000000)],
    saturation: 0.68075,
    look: look(
        0.91582,
        [
            [0.03018, -3.5310, 0.02415],
            [0.11682, -2.3427, 0.00501],
            [0.15708, -4.5521, -0.00270],
            [0.12028, -6.3867, -0.01966],
            [0.05009, -6.5781, -0.02344],
            [0.01191, -7.3501, -0.02599],
            [0.01924, -10.6378, -0.00569],
            [0.01256, -14.9853, 0.01666],
            [-0.02625, -18.4906, 0.04128],
            [-0.07073, -18.2292, 0.02945],
            [-0.07781, -13.6147, 0.03452],
            [-0.04064, -7.9484, 0.03473],
        ],
        [0.32060, -0.72443],
    ),
};

/// Every film simulation with a film look.
pub const LOOKS: [SimulationLook; 3] = [VELVIA, MODE_0X120, CLASSIC_CHROME];

/// The film look of the simulation `film_mode` selects, if it has one.
pub fn look_for_film_mode(film_mode: Option<u16>) -> Option<&'static SimulationLook> {
    let mode = film_mode?;
    LOOKS.iter().find(|f| f.modes.contains(&mode))
}

/// What a film simulation renders with: its curve's table, its saturation
/// and its look, if any.
#[derive(Clone, Debug, PartialEq)]
pub struct Simulation {
    pub curve: Vec<f32>,
    pub saturation: f32,
    pub look: Option<FilmLook>,
}

/// The simulation `film_mode` selects: its film look where it has one,
/// otherwise `base_curves`' curve and saturation and no look.
pub fn simulation(film_mode: Option<u16>) -> Simulation {
    match look_for_film_mode(film_mode) {
        Some(f) => Simulation { curve: f.curve_lut(), saturation: f.saturation, look: Some(f.look) },
        None => Simulation {
            curve: base_curves::curve_lut(base_curves::curve_for_film_mode(film_mode)).to_vec(),
            saturation: base_curves::saturation_for_film_mode(film_mode),
            look: None,
        },
    }
}

/// The colour-tag values (`super::monochrome_for_colour_tag`) whose
/// monochrome renders with Film mode 0x120's curve rather than Provia's.
/// Every other monochrome value takes Provia's curve.
pub const MONOCHROME_WITH_0X120_CURVE: &[u16] = &[0x501];

/// What a RAF renders with by default: [`simulation`] of its film mode,
/// or, when the camera shot in monochrome (`RafRenderParams::monochrome`),
/// no colour (saturation 0, no look) on a monochrome mode's curve. A sepia
/// file renders as neutral monochrome.
pub fn simulation_for(params: &super::RafRenderParams) -> Simulation {
    if params.monochrome().is_none() {
        return simulation(params.film_mode);
    }
    let curve = match params.colour_mode {
        Some(code) if MONOCHROME_WITH_0X120_CURVE.contains(&code) => MODE_0X120.curve_lut(),
        _ => base_curves::curve_lut(&base_curves::FUJI_PROVIA).to_vec(),
    };
    Simulation { curve, saturation: 0.0, look: None }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_listed_modes_have_a_look() {
        for mode in [0x200u16, 0x400, 0x120, 0x600] {
            assert!(simulation(Some(mode)).look.is_some(), "{mode:#x}");
        }
        for mode in [None, Some(0x000), Some(0x100), Some(0x130), Some(0x300), Some(0x500), Some(0x501), Some(0x900), Some(0x777)] {
            let s = simulation(mode);
            assert!(s.look.is_none(), "{mode:?}");
            assert_eq!(s.curve, base_curves::curve_lut(base_curves::curve_for_film_mode(mode)).to_vec());
            assert_eq!(s.saturation, base_curves::saturation_for_film_mode(mode));
        }
    }

    #[test]
    fn every_look_curve_is_monotone_from_black_to_white() {
        for f in LOOKS {
            let lut = f.curve_lut();
            assert_eq!(lut.len(), base_curves::LUT_SIZE);
            assert!(lut[0].abs() < 1e-6);
            assert!(lut.windows(2).all(|w| w[1] >= w[0] - 1e-6), "{:?}", f.modes);
            assert!((lut[lut.len() - 1] - 1.0).abs() < 1e-6, "{:?} ends at {}", f.modes, lut[lut.len() - 1]);
            assert!(f.look.check().is_ok());
        }
    }

    #[test]
    fn the_velvia_codes_are_the_ones_base_curves_groups() {
        for mode in VELVIA.modes {
            assert_eq!(base_curves::curve_for_film_mode(Some(*mode)).name, base_curves::FUJI_VELVIA.name);
            assert_eq!(base_curves::saturation_for_film_mode(Some(*mode)), base_curves::saturation_for_film_mode(Some(0x200)));
        }
    }
}
