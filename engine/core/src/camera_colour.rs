//! Camera colour matrices for bodies whose files carry no usable matrix
//! of their own.
//!
//! Each takes the camera's linear RGB at a neutral white balance to linear
//! sRGB (D65), and its rows sum to 1, so a neutral stays neutral. One
//! matrix per body: it does not follow the white balance.
//!
//! The matrices were derived internally from publicly available sources.

/// Camera RGB at a neutral balance → linear sRGB, row-major.
pub type CamToSrgb = [f32; 9];

/// Sony bodies, by the exact `Model` string of IFD0.
const SONY: &[(&str, CamToSrgb)] = &[
    ("DSC-RX100M3", [1.8715, -0.7612, -0.1103, -0.2116, 1.6512, -0.4396, 0.0685, -0.6226, 1.5541]),
    ("ILCE-6000", [2.1762, -1.0860, -0.0902, -0.2350, 1.8128, -0.5778, 0.0778, -0.5826, 1.5048]),
    ("ILCE-6700", [2.0034, -0.9793, -0.0241, -0.1613, 1.7084, -0.5471, 0.0216, -0.4801, 1.4585]),
];

/// Fujifilm's 40-megapixel X-Trans sensor (X-Trans CMOS 5 HR).
const FUJIFILM_X_TRANS_5_HR: CamToSrgb = [1.7780, -0.7114, -0.0666, -0.1820, 1.7047, -0.5227, 0.0305, -0.4973, 1.4668];
/// Fujifilm's 26-megapixel X-Trans sensor (X-Trans CMOS 4).
const FUJIFILM_X_TRANS_4: CamToSrgb = [1.7639, -0.6466, -0.1173, -0.1798, 1.7223, -0.5425, 0.0580, -0.5447, 1.4867];

/// Fujifilm's first 102-megapixel medium-format sensor (GFX 100, GFX100S).
const FUJIFILM_GFX_102: CamToSrgb = [1.7679, -0.6563, -0.1116, -0.1532, 1.6569, -0.5037, 0.0778, -0.5779, 1.5001];
/// Fujifilm's second 102-megapixel medium-format sensor (GFX100 II,
/// GFX100S II, GFX100RF).
const FUJIFILM_GFX_102_II: CamToSrgb = [1.7930, -0.7094, -0.0836, -0.1817, 1.7115, -0.5298, 0.0269, -0.4844, 1.4575];
/// Fujifilm's 51-megapixel medium-format sensor (GFX 50S, GFX 50R,
/// GFX50S II).
const FUJIFILM_GFX_51: CamToSrgb = [1.7974, -0.6071, -0.1903, -0.1916, 1.7680, -0.5764, 0.0875, -0.6408, 1.5533];

/// The matrix of a Sony body, or `None` for one with none here.
pub fn sony(model: &str) -> Option<CamToSrgb> {
    SONY.iter().find(|(m, _)| *m == model).map(|(_, matrix)| *matrix)
}

/// Canon bodies, by the exact `Model` string of IFD0 (`cr2`). A CR2 from
/// any other opens with its white balance only.
const CANON: &[(&str, CamToSrgb)] = &[
    ("Canon EOS 5D Mark III", [2.0897, -1.2464, 0.1567, -0.2055, 1.6897, -0.4842, 0.0525, -0.6059, 1.5534]),
    ("Canon EOS 5D Mark IV", [2.3272, -1.6603, 0.3331, -0.2296, 1.8892, -0.6596, 0.0389, -0.7434, 1.7045]),
];

/// The matrix of a Canon body, or `None` for one with none here.
pub fn canon(model: &str) -> Option<CamToSrgb> {
    CANON.iter().find(|(m, _)| *m == model).map(|(_, matrix)| *matrix)
}

/// Nikon bodies, by the exact `Model` string of IFD0. A NEF from any
/// other is developed with its white balance alone (`nef`).
const NIKON: &[(&str, CamToSrgb)] = &[
    ("NIKON D850", [1.6649, -0.6285, -0.0364, -0.1058, 1.4930, -0.3872, 0.0448, -0.5161, 1.4713]),
    ("NIKON Z 9", [1.7699, -0.6932, -0.0767, -0.1128, 1.4871, -0.3743, 0.0152, -0.3915, 1.3763]),
];

/// The matrix of a Nikon body, or `None` for one with none here.
pub fn nikon(model: &str) -> Option<CamToSrgb> {
    NIKON.iter().find(|(m, _)| *m == model).map(|(_, matrix)| *matrix)
}

/// Fujifilm bodies, by the exact model a RAF's header names, compared
/// without case or spaces (`fujifilm_model_is`): the bodies that share a
/// sensor share its colour filters. Bodies not here (the X-H2S's stacked
/// sensor, X-Trans 3 and earlier, the X-A and other Bayer X bodies) have
/// none.
const FUJIFILM: &[(&[&str], CamToSrgb)] = &[
    (&["X100VI", "X-T5", "X-T50", "X-H2", "X-E5"], FUJIFILM_X_TRANS_5_HR),
    (&["X-T3", "X-T4", "X-Pro3", "X100V", "X-S10", "X-S20", "X-E4", "X-M5", "X-T30", "X-T30 II", "X-T30 III"], FUJIFILM_X_TRANS_4),
    (&["GFX 100", "GFX100S"], FUJIFILM_GFX_102),
    (&["GFX100 II", "GFX100S II", "GFX100RF"], FUJIFILM_GFX_102_II),
    (&["GFX 50S", "GFX 50R", "GFX50S II"], FUJIFILM_GFX_51),
];

/// Whether a RAF's `model` is `name`. Fujifilm writes some names with and
/// without a space ("GFX 100", "GFX100RF"), and in either case, so the
/// two are compared without either; otherwise exactly, so no name is
/// taken for another it starts (X-T5 and X-T50, X-H2 and X-H2S).
pub fn fujifilm_model_is(model: &str, name: &str) -> bool {
    let squash = |s: &str| s.chars().filter(|c| !c.is_whitespace()).map(|c| c.to_ascii_uppercase()).collect::<String>();
    squash(model) == squash(name)
}

/// The matrix of a Fujifilm body, or `None` for one with none here.
pub fn fujifilm(model: &str) -> Option<CamToSrgb> {
    FUJIFILM
        .iter()
        .find(|(names, _)| names.iter().any(|n| fujifilm_model_is(model, n)))
        .map(|(_, matrix)| *matrix)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_matrix_keeps_a_neutral_neutral() {
        let all = SONY.iter().chain(CANON).chain(NIKON).map(|(_, m)| *m).chain([FUJIFILM_X_TRANS_5_HR, FUJIFILM_X_TRANS_4, FUJIFILM_GFX_102, FUJIFILM_GFX_102_II, FUJIFILM_GFX_51]);
        for m in all {
            for row in m.chunks_exact(3) {
                assert!((row.iter().sum::<f32>() - 1.0).abs() < 1e-5, "{m:?}");
            }
        }
    }

    #[test]
    fn a_body_takes_its_own_sensors_matrix() {
        assert_eq!(fujifilm("X100VI"), Some(FUJIFILM_X_TRANS_5_HR));
        assert_eq!(fujifilm("X-T50"), Some(FUJIFILM_X_TRANS_5_HR));
        assert_eq!(fujifilm("X-E5"), Some(FUJIFILM_X_TRANS_5_HR));
        assert_eq!(fujifilm("X-H2"), Some(FUJIFILM_X_TRANS_5_HR));
        assert_eq!(fujifilm("X100V"), Some(FUJIFILM_X_TRANS_4));
        assert_eq!(fujifilm("X-T30 II"), Some(FUJIFILM_X_TRANS_4));
        assert_eq!(fujifilm("X-S20"), Some(FUJIFILM_X_TRANS_4));
        assert_eq!(fujifilm("GFX 100"), Some(FUJIFILM_GFX_102));
        assert_eq!(fujifilm("GFX100S"), Some(FUJIFILM_GFX_102));
        assert_eq!(fujifilm("GFX100RF"), Some(FUJIFILM_GFX_102_II));
        assert_eq!(fujifilm("GFX100S II"), Some(FUJIFILM_GFX_102_II));
        assert_eq!(fujifilm("GFX50S II"), Some(FUJIFILM_GFX_51));
        assert_eq!(fujifilm("GFX 50R"), Some(FUJIFILM_GFX_51));
        assert_eq!(fujifilm("X-Pro3"), Some(FUJIFILM_X_TRANS_4));
        assert_eq!(fujifilm("X-T30 III"), Some(FUJIFILM_X_TRANS_4));
        for other in ["X-H2S", "X-T2", "X-T20", "X100F", "X-PRO2", "GFX 80", "X-A5", "X-T500", "X-T3S", "unknown"] {
            assert_eq!(fujifilm(other), None, "{other}");
        }
        assert!(sony("ILCE-6000").is_some());
        // Exact names only: a body with measured data, and a near name.
        assert_eq!(sony("ILCE-7M3"), None);
        assert_eq!(sony("ILCE-6000 "), None);
        // Canon and Nikon by the Model their decoders look up, and only those bodies.
        assert!(canon("Canon EOS 5D Mark III").is_some() && canon("Canon EOS 5D Mark IV").is_some());
        assert!(nikon("NIKON D850").is_some() && nikon("NIKON Z 9").is_some());
        for other in ["Canon EOS 7D", "Canon EOS 5D Mark II", "EOS 5D Mark III", "NIKON D850 ", "NIKON Z 8", "NIKON Z9"] {
            assert_eq!(canon(other).or(nikon(other)), None, "{other}");
        }
        assert_eq!(nikon("NIKON Z 6"), None);
    }
}
