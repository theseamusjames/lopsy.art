use crate::gpu::params::filters::{
    BoxBlurParams, GaussianBlurParams, MotionBlurParams, RadialBlurParams, SharpenParams, SurfaceBlurParams,
    TiltShiftBlurParams,
};
use crate::gpu::pass::Pass;
use crate::gpu::shader::ShaderProgram;
use crate::gpu::texture_pool::TextureHandle;
use crate::gpu::uniforms::{Uniforms, Vec4Array};
use crate::imaging::{Imaging, Scratch, Staged};

/// The largest radius the Gaussian and box blur shaders sample in one pass.
pub const MAX_TAP_RADIUS: u32 = 63;

/// The most texels one pass samples along its axis.
const MAX_TAPS: usize = 2 * MAX_TAP_RADIUS as usize + 1;

/// The largest radius [`Taps`] can reach: taps that are each an average of
/// [`MAX_TAPS`] texels. The radius sliders end at 5000.
const MAX_AVERAGED_RADIUS: u32 = (MAX_TAPS * MAX_TAPS / 2) as u32;

// Surface blur is a non-separable bilateral filter: the shader samples a
// (2r+1)^2 neighborhood per pixel, so cost grows with the square of the
// radius. A large radius would run a single draw call long enough to trip
// the GPU watchdog and drop the WebGL context, so the radius is capped here
// regardless of what the caller requests.
const SURFACE_BLUR_MAX_RADIUS: u32 = 50;

pub fn motion_blur<'a>(im: Imaging<'a>, src: TextureHandle, angle: f32, distance: u32) -> Pass<'a, MotionBlurParams> {
    im.gpu.pass(&im.shaders.motion_blur, MotionBlurParams { angle, distance: distance as i32 }).texture("u_tex", src)
}

pub fn tilt_shift_blur<'a>(im: Imaging<'a>, src: TextureHandle, focus_position: f32, focus_width: f32, blur_radius: f32, angle: f32) -> Pass<'a, TiltShiftBlurParams> {
    let focus_position = focus_position.clamp(0.0, 1.0);
    let focus_width = focus_width.clamp(0.0, 1.0);
    let blur_radius = blur_radius.clamp(1.0, 32.0);
    im.gpu.pass(&im.shaders.tilt_shift_blur, TiltShiftBlurParams { focus_position, focus_width, blur_radius, angle }).texture("u_tex", src)
}

pub fn surface_blur<'a>(im: Imaging<'a>, src: TextureHandle, radius: u32, threshold: f32) -> Pass<'a, SurfaceBlurParams> {
    let radius = radius.min(SURFACE_BLUR_MAX_RADIUS);
    let threshold = threshold.clamp(1.0, 255.0) / 255.0;
    im.gpu.pass(&im.shaders.surface_blur, SurfaceBlurParams { radius: radius as i32, threshold }).texture("u_tex", src)
}

/// Zoom blur of `amount` around `center`, a point in the source's UV space.
pub fn radial_blur<'a>(im: Imaging<'a>, src: TextureHandle, center: [f32; 2], amount: u32) -> Pass<'a, RadialBlurParams> {
    im.gpu.pass(&im.shaders.radial_blur, RadialBlurParams { center, amount: amount as i32 }).texture("u_tex", src)
}

/// A blur along x into scratch A, then along y into scratch B. `params`
/// gives the shader's uniforms for the direction it is handed.
fn separable<P: Uniforms>(
    im: Imaging<'_>,
    src: TextureHandle,
    (w, h): (u32, u32),
    scratch: Scratch,
    shader: &ShaderProgram<P>,
    params: impl Fn([f32; 2]) -> P,
) -> Staged {
    let _ = im.gpu.pass(shader, params([1.0, 0.0]))
        .texture("u_tex", src)
        .viewport(0, 0, w as i32, h as i32)
        .draw(scratch.a.target());
    let _ = im.gpu.pass(shader, params([0.0, 1.0]))
        .texture("u_tex", scratch.a.texture)
        .viewport(0, 0, w as i32, h as i32)
        .draw(scratch.b.target());
    Staged::B
}

/// How `gaussian_blur.wgsl` samples a symmetric kernel of any width with at
/// most [`MAX_TAPS`] taps: taps `step` texels apart, each reading the
/// average of the `step` texels round it and weighing what they weigh
/// together. A kernel that fits is its own taps, one texel each.
#[derive(Clone, Debug, PartialEq)]
struct Taps {
    step: u32,
    /// The centre tap's weight, then the one shared by the two taps `i`
    /// steps away. All the taps together weigh 1.
    weights: Vec<f32>,
}

impl Taps {
    /// `kernel` runs from one end to the other, its centre in the middle.
    fn of(kernel: &[f32]) -> Self {
        // Odd, so that a tap's texels are centred on it.
        let step = kernel.len().div_ceil(MAX_TAPS) | 1;
        // From the first texel of the centre tap.
        let mut weights: Vec<f32> = kernel[(kernel.len() - step) / 2..].chunks(step).map(|texels| texels.iter().sum()).collect();
        let sum = weights[0] + 2.0 * weights[1..].iter().sum::<f32>();
        if sum > 0.0 {
            for w in &mut weights { *w /= sum; }
        }
        Self { step: step as u32, weights }
    }
}

/// Blur with a separable kernel given as [`Taps`], into scratch B. `src`
/// may be scratch B.
fn blur_with_taps(im: Imaging<'_>, src: TextureHandle, size: (u32, u32), scratch: Scratch, taps: &Taps) -> Staged {
    let radius = taps.weights.len() as i32 - 1;
    let weights = Vec4Array::from_floats(&taps.weights);
    let params = |[x, y]: [f32; 2]| {
        let step = taps.step as f32;
        GaussianBlurParams { direction: [x * step, y * step], weights, radius }
    };
    if taps.step == 1 {
        return separable(im, src, size, scratch, &im.shaders.gaussian_blur, params);
    }
    let mut from = src;
    for direction in [[1.0, 0.0], [0.0, 1.0]] {
        let average = BoxBlurParams { direction, radius: (taps.step / 2) as i32, step: 1, inside_only: 1 };
        let _ = im.gpu.pass(&im.shaders.box_blur, average)
            .texture("u_tex", from)
            .viewport(0, 0, size.0 as i32, size.1 as i32)
            .draw(scratch.a.target());
        let _ = im.gpu.pass(&im.shaders.gaussian_blur, params(direction))
            .texture("u_tex", scratch.a.texture)
            .viewport(0, 0, size.0 as i32, size.1 as i32)
            .draw(scratch.b.target());
        from = scratch.b.texture;
    }
    Staged::B
}

/// Gaussian blur with `lopsy_core::filters::blur::gaussian_kernel`, whose
/// sigma is a third of its radius. `src` may be scratch B.
///
/// The Gaussian Blur filter does not come here above [`MAX_TAP_RADIUS`]:
/// see [`box_blur_for_gaussian`].
pub fn gaussian_blur(im: Imaging<'_>, src: TextureHandle, size: (u32, u32), scratch: Scratch, radius: u32) -> Staged {
    let kernel = lopsy_core::filters::blur::gaussian_kernel(radius.min(MAX_AVERAGED_RADIUS));
    blur_with_taps(im, src, size, scratch, &Taps::of(&kernel))
}

/// The average of the `2 * radius + 1` texels round each, along both axes.
pub fn box_blur(im: Imaging<'_>, src: TextureHandle, size: (u32, u32), scratch: Scratch, radius: u32) -> Staged {
    if radius <= MAX_TAP_RADIUS {
        return strided_box_blur(im, src, size, scratch, radius, 1);
    }
    let width = 2 * radius.min(MAX_AVERAGED_RADIUS) as usize + 1;
    blur_with_taps(im, src, size, scratch, &Taps::of(&vec![1.0; width]))
}

/// Box blur of `radius` taps each side, `step` texels apart. A step over 1
/// skips the texels between them.
pub fn strided_box_blur(im: Imaging<'_>, src: TextureHandle, size: (u32, u32), scratch: Scratch, radius: u32, step: u32) -> Staged {
    separable(im, src, size, scratch, &im.shaders.box_blur, |direction| BoxBlurParams {
        direction,
        radius: radius as i32,
        step: step as i32,
        inside_only: 0,
    })
}

/// The `(radius, step)` of the [`strided_box_blur`] that, run three times,
/// is the Gaussian Blur filter at a `radius` over [`MAX_TAP_RADIUS`]. The
/// stride lets each pass cover the full radius with 63 samples a side.
pub fn box_blur_for_gaussian(radius: u32) -> (u32, u32) {
    let step = ((radius + MAX_TAP_RADIUS - 1) / MAX_TAP_RADIUS).max(1);
    ((radius / step).min(MAX_TAP_RADIUS), step)
}

/// Unsharp mask: blur a copy, then push the source away from it.
pub fn unsharp_mask(
    im: Imaging<'_>,
    src: TextureHandle,
    (w, h): (u32, u32),
    scratch: Scratch,
    radius: u32,
    amount: f32,
    threshold: u32,
) -> Staged {
    let kernel = lopsy_core::filters::blur::gaussian_kernel(radius);
    let weights = Vec4Array::from_floats(&kernel);
    let blur_pass = |from: TextureHandle, direction: [f32; 2]| {
        im.gpu
            .pass(&im.shaders.gaussian_blur, GaussianBlurParams { direction, weights, radius: radius as i32 })
            .texture("u_tex", from)
            .viewport(0, 0, w as i32, h as i32)
    };
    let _ = blur_pass(src, [1.0, 0.0]).draw(scratch.a.target());
    let _ = blur_pass(scratch.a.texture, [0.0, 1.0]).draw(scratch.b.target());

    // The source and its blur (scratch B) into scratch A.
    let _ = im.gpu.pass(&im.shaders.sharpen, SharpenParams { amount, threshold: threshold as f32 })
        .texture("u_tex", src)
        .texture("u_blurredTex", scratch.b.texture)
        .viewport(0, 0, w as i32, h as i32)
        .draw(scratch.a.target());
    Staged::A
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopsy_core::filters::blur::gaussian_kernel;

    #[test]
    fn a_large_gaussian_is_covered_by_63_strided_taps() {
        assert_eq!(box_blur_for_gaussian(64), (32, 2));
        assert_eq!(box_blur_for_gaussian(126), (63, 2));
        assert_eq!(box_blur_for_gaussian(127), (42, 3));
        assert_eq!(box_blur_for_gaussian(200), (50, 4));
    }

    #[test]
    fn a_kernel_that_fits_one_pass_is_its_own_taps() {
        for radius in 1..=MAX_TAP_RADIUS {
            let kernel = gaussian_kernel(radius);
            let Taps { step, weights } = Taps::of(&kernel);
            assert_eq!((step, weights.len()), (1, radius as usize + 1), "radius {radius}");
            for (i, (weight, exact)) in weights.iter().zip(&kernel[radius as usize..]).enumerate() {
                assert!((weight - exact).abs() < 1e-6, "radius {radius}, {i} from the centre: {weight}, {exact}");
            }
        }
    }

    #[test]
    fn taps_of_a_wide_kernel_cover_it_and_weigh_what_their_texels_do() {
        for radius in MAX_TAP_RADIUS as usize + 1..=5000 {
            let width = 2 * radius + 1;
            let Taps { step, weights } = Taps::of(&vec![1.0; width]);
            let step = step as usize;
            assert!(step % 2 == 1 && step <= MAX_TAPS && weights.len() <= MAX_TAPS / 2 + 1, "radius {radius}: step {step}");
            assert!((step - 2) * MAX_TAPS < width, "radius {radius}: step {step} is wider than it needs");
            let reach = step / 2 + (weights.len() - 1) * step;
            assert!((radius..radius + step).contains(&reach), "radius {radius}: the taps reach {reach}");
            for &whole in &weights[..weights.len() - 1] {
                assert!((whole - step as f32 / width as f32).abs() < 1e-5, "radius {radius}: a tap weighs {whole}");
            }
            let sum = weights[0] + 2.0 * weights[1..].iter().sum::<f32>();
            assert!((sum - 1.0).abs() < 1e-5, "radius {radius}: they sum to {sum}");
        }
        // 129 texels are 43 averages of three; 131 are those and one more each side.
        let (at_64, at_65) = (Taps::of(&[1.0; 129]), Taps::of(&[1.0; 131]));
        assert_eq!((at_64.step, at_64.weights.len(), at_64.weights[21]), (3, 22, 3.0 / 129.0));
        assert_eq!((at_65.step, at_65.weights.len(), at_65.weights[22]), (3, 23, 1.0 / 131.0));
        // The largest radius still averages with one pass.
        let widest = Taps::of(&vec![1.0; 2 * MAX_AVERAGED_RADIUS as usize + 1]);
        assert_eq!((widest.step as usize, widest.weights.len()), (MAX_TAPS, MAX_TAP_RADIUS as usize + 1));
    }

    #[test]
    fn a_wide_gaussian_keeps_its_spread() {
        for radius in [64, 65, 100, 190, 191, 400, 1000, 5000] {
            let variance = |weights: &mut dyn Iterator<Item = (f64, f32)>| weights.map(|(x, w)| x * x * f64::from(w)).sum::<f64>();
            let kernel = gaussian_kernel(radius);
            let exact = variance(&mut kernel.iter().enumerate().map(|(i, &w)| (i as f64 - f64::from(radius), w)));
            let Taps { step, weights } = Taps::of(&kernel);
            let step = f64::from(step);
            // The averages under the taps add a box's own variance.
            let taps = 2.0 * variance(&mut weights.iter().enumerate().map(|(i, &w)| (i as f64 * step, w))) + (step * step - 1.0) / 12.0;
            let ratio = (taps / exact).sqrt();
            assert!((ratio - 1.0).abs() < 0.003, "radius {radius}: {ratio} of the spread");
        }
    }
}
