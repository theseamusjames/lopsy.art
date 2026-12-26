/// For each value, how many of them it is above, as a share of 255: values
/// that are bunched together spread out evenly, in the order they were. A
/// texture is covered by height through these, so that a brush that reaches a
/// third of the way down covers a third of the paper, whatever paper it is.
pub fn height_ranks(values: &[u8]) -> Vec<u8> {
    let mut counts = [0_u64; 256];
    for v in values {
        counts[usize::from(*v)] += 1;
    }
    let mut below = 0;
    let ranks = counts.map(|count| {
        let middle = below as f64 + count as f64 / 2.0;
        below += count;
        (middle / values.len().max(1) as f64 * 255.0).round() as u8
    });
    values.iter().map(|v| ranks[usize::from(*v)]).collect()
}

/// Compute an edge distance field from a grayscale alpha mask.
/// For each pixel with alpha > threshold, stores the distance to the nearest
/// edge pixel (adjacent to a transparent pixel), normalized to [0, 255].
/// Pixels outside the shape get 0.
pub fn compute_edge_distance(alpha: &[u8], width: usize, height: usize, threshold: u8) -> Vec<u8> {
    let n = width * height;
    if n == 0 {
        return Vec::new();
    }

    let inside = |i: usize| -> bool { alpha.get(i).copied().unwrap_or(0) > threshold };
    let mut dist = vec![f32::MAX; n];

    for y in 0..height {
        for x in 0..width {
            let i = y * width + x;
            if !inside(i) {
                dist[i] = 0.0;
                continue;
            }
            let at_border = x == 0 || x == width - 1 || y == 0 || y == height - 1;
            if at_border {
                dist[i] = 0.0;
                continue;
            }
            let has_outside_neighbor =
                !inside(i - 1) || !inside(i + 1) ||
                !inside(i - width) || !inside(i + width);
            if has_outside_neighbor {
                dist[i] = 0.0;
            }
        }
    }

    // Forward pass (top-left to bottom-right)
    for y in 0..height {
        for x in 0..width {
            let i = y * width + x;
            if dist[i] == 0.0 { continue; }
            if x > 0 { dist[i] = dist[i].min(dist[i - 1] + 1.0); }
            if y > 0 { dist[i] = dist[i].min(dist[i - width] + 1.0); }
            if x > 0 && y > 0 { dist[i] = dist[i].min(dist[i - width - 1] + 1.414); }
            if x + 1 < width && y > 0 { dist[i] = dist[i].min(dist[i - width + 1] + 1.414); }
        }
    }

    // Backward pass (bottom-right to top-left)
    for y in (0..height).rev() {
        for x in (0..width).rev() {
            let i = y * width + x;
            if dist[i] == 0.0 { continue; }
            if x + 1 < width { dist[i] = dist[i].min(dist[i + 1] + 1.0); }
            if y + 1 < height { dist[i] = dist[i].min(dist[i + width] + 1.0); }
            if x + 1 < width && y + 1 < height { dist[i] = dist[i].min(dist[i + width + 1] + 1.414); }
            if x > 0 && y + 1 < height { dist[i] = dist[i].min(dist[i + width - 1] + 1.414); }
        }
    }

    let max_dist = dist.iter().copied().fold(0.0f32, f32::max);
    if max_dist < 0.001 {
        return vec![0u8; n];
    }
    let mut result = vec![0u8; n];
    for i in 0..n {
        if !inside(i) {
            result[i] = 0;
        } else {
            result[i] = (dist[i] / max_dist * 255.0).round().clamp(0.0, 255.0) as u8;
        }
    }
    result
}

/// Coverage for one pixel of the GPU round-brush dab, at distance `dist`
/// from the dab centre, for a dab of the given `radius` and `hardness`
/// (0-1). This mirrors `circleStamp` in
/// `engine/src/gpu/shaders/include/brush_dab_header.wgsl` exactly —
/// keep the two in sync. It exists so the coverage math (in particular
/// the small-radius floor fixed for #849) can be unit tested without a
/// WebGL context.
///
/// See the comment on `circleStamp` for why `coverageRadius` floors the
/// radius and `rim` narrows: a dab centre rarely lands on a pixel
/// centre, and the nearest achievable pixel can be up to sqrt(2)/2 px
/// away even along a densely-dabbed stroke, so a naive 1px AA rim
/// (radius-1..radius) swallows the whole dab once radius drops below
/// ~1.7px.
pub fn circle_dab_coverage(dist: f32, radius: f32, hardness: f32) -> f32 {
    const NEAREST_PIXEL_OFFSET: f32 = 0.71; // ~= sqrt(2) / 2, plus a hair of margin
    let coverage_radius = radius.max(NEAREST_PIXEL_OFFSET + 0.1);
    let rim = (coverage_radius - NEAREST_PIXEL_OFFSET).clamp(0.05, 1.0);

    if dist > coverage_radius {
        return 0.0; // GLSL signals discard with -1.0; a discarded pixel is zero coverage
    }

    let hardness = hardness.clamp(0.0, 1.0);
    let t = (dist / coverage_radius).clamp(0.0, 1.0);
    let stamp = if t <= hardness {
        1.0
    } else {
        let soft_t = (t - hardness) / (1.0 - hardness).max(0.001);
        1.0 - smoothstep(0.0, 1.0, soft_t)
    };

    let edge = 1.0 - smoothstep(coverage_radius - rim, coverage_radius, dist);
    stamp * edge
}

fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Texel rectangle `[x, y, w, h]` (clamped to the texture) that bounds
/// every texel a round mask dab of diameter `size` centred at (cx, cy)
/// can change, or `None` when the dab misses the texture entirely.
///
/// The mask dab shaders (`quick_mask_dab.wgsl`) sample at texel centres
/// (`v_uv * texSize`) and pass through any texel farther than `size / 2`
/// from the centre unchanged, so scissoring both the dab pass and the
/// copy-back to this rect is pixel-identical to rendering the full
/// texture (#1020). The +2 margin mirrors the layer brush's scissor
/// (#178) and covers the texel-centre offset and the antialiased rim.
pub fn circle_dab_scissor_rect(
    cx: f32,
    cy: f32,
    size: f32,
    tex_w: u32,
    tex_h: u32,
) -> Option<[i32; 4]> {
    if !(cx.is_finite() && cy.is_finite() && size.is_finite()) || size <= 0.0 {
        return None;
    }
    let half_extent = (size * 0.5).ceil() as i32 + 2;
    let x0 = (cx.floor() as i32).saturating_sub(half_extent).max(0);
    let y0 = (cy.floor() as i32).saturating_sub(half_extent).max(0);
    let x1 = (cx.ceil() as i32).saturating_add(half_extent).min(tex_w as i32);
    let y1 = (cy.ceil() as i32).saturating_add(half_extent).min(tex_h as i32);
    if x1 <= x0 || y1 <= y0 {
        return None;
    }
    Some([x0, y0, x1 - x0, y1 - y0])
}

/// Generate a circular brush stamp with hardness falloff
/// Returns a flat array of alpha values (size x size), row-major
pub fn generate_brush_stamp(size: u32, hardness: f32) -> Vec<f32> {
    let s = size as usize;
    let mut stamp = vec![0.0f32; s * s];
    let center = (size as f32 - 1.0) / 2.0;
    let radius = size as f32 / 2.0;

    if radius < 0.5 {
        if s > 0 {
            stamp[0] = 1.0;
        }
        return stamp;
    }

    let hard_radius = radius * hardness.clamp(0.0, 1.0);

    for y in 0..size {
        for x in 0..size {
            let dx = x as f32 - center;
            let dy = y as f32 - center;
            let dist = (dx * dx + dy * dy).sqrt();

            let alpha = if dist > radius {
                0.0
            } else if dist <= hard_radius {
                1.0
            } else {
                let t = (dist - hard_radius) / (radius - hard_radius);
                let s = t * t * (3.0 - 2.0 * t);
                1.0 - s
            };

            stamp[y as usize * s + x as usize] = alpha;
        }
    }
    stamp
}

/// Interpolate points along a line with given spacing
/// Returns flat [x0, y0, x1, y1, ...] pairs
pub fn interpolate_points(
    from_x: f64, from_y: f64,
    to_x: f64, to_y: f64,
    spacing: f64,
) -> Vec<f64> {
    let dx = to_x - from_x;
    let dy = to_y - from_y;
    let dist = (dx * dx + dy * dy).sqrt();

    if dist < 1e-10 || spacing < 1e-10 {
        return vec![from_x, from_y];
    }

    let steps = (dist / spacing).ceil() as usize;
    let mut points = Vec::with_capacity((steps + 1) * 2);

    for i in 0..=steps {
        let t = i as f64 / steps as f64;
        points.push(from_x + dx * t);
        points.push(from_y + dy * t);
    }
    points
}

/// Compute a shift-click line constrained to 0/45/90 degree angles
/// Returns [start_x, start_y, end_x, end_y]
pub fn compute_shift_click_line(
    from_x: f64, from_y: f64,
    to_x: f64, to_y: f64,
) -> [f64; 4] {
    let dx = to_x - from_x;
    let dy = to_y - from_y;
    let angle = dy.atan2(dx);

    // Snap to nearest 45 degree increment
    let snap_angle = (angle / std::f64::consts::FRAC_PI_4).round() * std::f64::consts::FRAC_PI_4;
    let dist = (dx * dx + dy * dy).sqrt();

    let end_x = from_x + dist * snap_angle.cos();
    let end_y = from_y + dist * snap_angle.sin();

    [from_x, from_y, end_x, end_y]
}

/// Interpolate points along a line with perpendicular scatter offset.
/// Returns flat [x0, y0, x1, y1, ...] pairs.
/// `scatter` is 0-100 (percentage), `brush_size` scales the offset.
/// `seed` provides deterministic randomness for testing.
pub fn interpolate_points_with_scatter(
    from_x: f64, from_y: f64,
    to_x: f64, to_y: f64,
    spacing: f64,
    scatter: f64,
    brush_size: f64,
    seed: u64,
) -> Vec<f64> {
    let dx = to_x - from_x;
    let dy = to_y - from_y;
    let dist = (dx * dx + dy * dy).sqrt();

    if dist < 1e-10 || spacing < 1e-10 {
        return vec![from_x, from_y];
    }

    // Perpendicular direction (normalized)
    let perp_x = -dy / dist;
    let perp_y = dx / dist;

    let steps = (dist / spacing).ceil() as usize;
    let mut points = Vec::with_capacity((steps + 1) * 2);
    let mut rng = seed;

    for i in 0..=steps {
        let t = i as f64 / steps as f64;
        let base_x = from_x + dx * t;
        let base_y = from_y + dy * t;

        if scatter > 0.0 {
            // Simple xorshift64 for deterministic pseudo-random
            rng ^= rng << 13;
            rng ^= rng >> 7;
            rng ^= rng << 17;
            let rand_val = (rng as f64 / u64::MAX as f64) - 0.5; // -0.5 to 0.5
            let offset = rand_val * (scatter / 100.0) * brush_size;
            points.push(base_x + perp_x * offset);
            points.push(base_y + perp_y * offset);
        } else {
            points.push(base_x);
            points.push(base_y);
        }
    }
    points
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mask_dab_touches(px: i32, py: i32, cx: f32, cy: f32, size: f32) -> bool {
        let fx = px as f32 + 0.5 - cx;
        let fy = py as f32 + 0.5 - cy;
        (fx * fx + fy * fy).sqrt() <= size * 0.5
    }

    #[test]
    fn heights_are_ranked_evenly_and_in_order() {
        let ranks = height_ranks(&[200, 210, 220, 230]);
        assert_eq!(ranks, [32, 96, 159, 223]);
        assert_eq!(height_ranks(&[9, 9, 9]), [128, 128, 128]);
        assert!(height_ranks(&[]).is_empty());
    }

    #[test]
    fn test_circle_dab_scissor_rect_covers_every_touched_texel() {
        let (tw, th) = (64u32, 48u32);
        let sizes = [0.5f32, 1.0, 1.5, 2.0, 3.3, 7.0, 20.0, 45.5, 200.0];
        let centres = [
            (0.0f32, 0.0f32), (0.5, 0.5), (10.25, 7.75), (31.5, 23.9),
            (63.99, 47.01), (64.0, 48.0), (-3.2, 20.0), (70.0, 50.0), (32.0, -5.5),
        ];
        for &size in &sizes {
            for &(cx, cy) in &centres {
                let rect = circle_dab_scissor_rect(cx, cy, size, tw, th);
                for py in 0..th as i32 {
                    for px in 0..tw as i32 {
                        if !mask_dab_touches(px, py, cx, cy, size) { continue; }
                        let [x, y, w, h] = rect.unwrap_or_else(|| {
                            panic!("dab ({cx},{cy}) size {size} touches ({px},{py}) but rect is None")
                        });
                        assert!(
                            px >= x && px < x + w && py >= y && py < y + h,
                            "texel ({px},{py}) outside rect {:?} for dab ({cx},{cy}) size {size}",
                            [x, y, w, h],
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn test_circle_dab_scissor_rect_is_dab_sized_not_texture_sized() {
        let [x, y, w, h] = circle_dab_scissor_rect(2048.3, 1024.6, 40.0, 4096, 4096).unwrap();
        assert_eq!((x, y), (2048 - 22, 1024 - 22));
        assert_eq!((w, h), (45, 45));
        assert!((w as i64) * (h as i64) < 4096 * 4096 / 1000);
    }

    #[test]
    fn test_circle_dab_scissor_rect_clamps_to_texture() {
        assert_eq!(circle_dab_scissor_rect(1.0, 1.0, 10.0, 100, 100), Some([0, 0, 8, 8]));
        assert_eq!(circle_dab_scissor_rect(99.5, 99.5, 10.0, 100, 100), Some([92, 92, 8, 8]));
        let [_, _, w, h] = circle_dab_scissor_rect(50.0, 50.0, 1000.0, 100, 100).unwrap();
        assert_eq!((w, h), (100, 100));
    }

    #[test]
    fn test_circle_dab_scissor_rect_misses() {
        assert_eq!(circle_dab_scissor_rect(-20.0, 5.0, 10.0, 100, 100), None);
        assert_eq!(circle_dab_scissor_rect(5.0, 130.0, 10.0, 100, 100), None);
        assert_eq!(circle_dab_scissor_rect(5.0, 5.0, 0.0, 100, 100), None);
        assert_eq!(circle_dab_scissor_rect(f32::NAN, 5.0, 10.0, 100, 100), None);
    }

    #[test]
    fn test_edge_distance_solid_rect() {
        // 5x5 solid block — center pixel should have the highest distance
        let alpha = vec![255u8; 25];
        let dist = compute_edge_distance(&alpha, 5, 5, 5);
        assert_eq!(dist.len(), 25);
        // Edges should be 0 (border pixels)
        assert_eq!(dist[0], 0);
        assert_eq!(dist[4], 0);
        assert_eq!(dist[20], 0);
        // Center (2,2) = index 12 should be the maximum
        assert_eq!(dist[12], 255);
        // Adjacent to center should be less
        assert!(dist[11] < dist[12]);
    }

    #[test]
    fn test_edge_distance_empty() {
        let alpha = vec![0u8; 16];
        let dist = compute_edge_distance(&alpha, 4, 4, 5);
        assert!(dist.iter().all(|&v| v == 0));
    }

    #[test]
    fn test_edge_distance_single_pixel() {
        // 3x3 with only center filled
        let mut alpha = vec![0u8; 9];
        alpha[4] = 255;
        let dist = compute_edge_distance(&alpha, 3, 3, 5);
        // Single interior pixel touching edge on all sides → distance 0
        assert_eq!(dist[4], 0);
    }

    // Worst-case distance from a densely-dabbed stroke's dab centre to the
    // nearest achievable pixel centre (half the pixel diagonal).
    const WORST_CASE_PIXEL_DIST: f32 = std::f32::consts::SQRT_2 / 2.0;

    #[test]
    fn test_circle_dab_coverage_hardness_100_reaches_full_alpha_at_small_radii() {
        // #849: at Hardness 100, a dab of any of these radii must fully
        // cover the worst-case nearest pixel — this is exactly the
        // repro's "size 1/2/3 line reads alpha 0/53/227 instead of 255".
        for radius in [0.5f32, 1.0, 1.5, 2.0, 3.0] {
            let coverage = circle_dab_coverage(WORST_CASE_PIXEL_DIST, radius, 1.0);
            assert!(
                coverage > 0.99,
                "radius {radius} at hardness 100 should fully cover the nearest \
                 achievable pixel (dist {WORST_CASE_PIXEL_DIST}), got {coverage}",
            );
        }
    }

    #[test]
    fn test_circle_dab_coverage_center_is_always_full_at_hardness_100() {
        for radius in [0.5f32, 1.0, 1.5, 2.0, 3.0, 10.0] {
            let coverage = circle_dab_coverage(0.0, radius, 1.0);
            assert!((coverage - 1.0).abs() < 1e-4, "radius {radius}: {coverage}");
        }
    }

    #[test]
    fn test_circle_dab_coverage_beyond_radius_is_discarded() {
        // A pixel well outside even the floored coverage radius must not
        // be painted, regardless of hardness — the fix must not turn tiny
        // dabs into large ones.
        assert_eq!(circle_dab_coverage(5.0, 0.5, 1.0), 0.0);
        assert_eq!(circle_dab_coverage(5.0, 1.0, 0.0), 0.0);
    }

    #[test]
    fn test_circle_dab_coverage_hardness_0_still_fades_out_toward_the_edge() {
        // Softness sanity guard: a fully soft brush must still fall away
        // from full strength well before its outer radius, at every
        // tested size — the small-radius floor must not make hardness 0
        // behave like hardness 100.
        for radius in [0.5f32, 1.0, 1.5, 2.0, 3.0, 10.0] {
            let center = circle_dab_coverage(0.0, radius, 0.0);
            let near_edge = circle_dab_coverage(radius * 0.9, radius, 0.0);
            assert!((center - 1.0).abs() < 1e-4, "radius {radius}: center {center}");
            assert!(
                near_edge < center * 0.5,
                "radius {radius}: hardness 0 should fade well before the edge, \
                 center {center} near_edge {near_edge}",
            );
        }
    }

    #[test]
    fn test_circle_dab_coverage_hardness_50_is_between_0_and_100() {
        // At a fixed mid-radius offset, coverage should increase monotonically
        // with hardness — hardness 50 must sit strictly between the 0 and 100
        // curves, not collapse to either one.
        for radius in [1.0f32, 1.5, 2.0, 5.0] {
            let dist = radius * 0.6;
            let soft = circle_dab_coverage(dist, radius, 0.0);
            let mid = circle_dab_coverage(dist, radius, 0.5);
            let hard = circle_dab_coverage(dist, radius, 1.0);
            assert!(mid >= soft - 1e-4, "radius {radius}: mid {mid} < soft {soft}");
            assert!(mid <= hard + 1e-4, "radius {radius}: mid {mid} > hard {hard}");
        }
    }

    #[test]
    fn test_circle_dab_coverage_large_radius_matches_original_fixed_1px_rim() {
        // For radius above ~1.7px the fix must be a no-op: identical to the
        // original `1.0 - smoothstep(radius - 1.0, radius, dist)` AA rim.
        for radius in [2.0f32, 3.0, 5.0, 10.0, 50.0] {
            for &frac in &[0.0f32, 0.3, 0.6, 0.9, 0.99] {
                let dist = radius * frac;
                let got = circle_dab_coverage(dist, radius, 1.0);
                let expected = 1.0 - smoothstep(radius - 1.0, radius, dist);
                assert!(
                    (got - expected).abs() < 1e-4,
                    "radius {radius} dist {dist}: got {got}, expected {expected}",
                );
            }
        }
    }

    #[test]
    fn test_brush_stamp_center() {
        let stamp = generate_brush_stamp(5, 1.0);
        assert_eq!(stamp.len(), 25);
        // Center pixel should be 1.0
        assert!((stamp[12] - 1.0).abs() < 1e-5);
    }

    #[test]
    fn test_brush_stamp_soft() {
        let stamp = generate_brush_stamp(11, 0.0);
        // Center should be 1.0
        assert!((stamp[60] - 1.0).abs() < 1e-5);
        // Edge should be ~0
        assert!(stamp[0] < 0.1);
    }

    #[test]
    fn test_brush_stamp_size_1() {
        let stamp = generate_brush_stamp(1, 1.0);
        assert_eq!(stamp.len(), 1);
        assert!((stamp[0] - 1.0).abs() < 1e-5);
    }

    #[test]
    fn test_interpolate_points() {
        let pts = interpolate_points(0.0, 0.0, 10.0, 0.0, 5.0);
        assert_eq!(pts.len() % 2, 0);
        assert!(pts.len() >= 4); // at least start + end
        assert!((pts[0] - 0.0).abs() < 1e-10);
        assert!((pts[pts.len() - 2] - 10.0).abs() < 1e-10);
    }

    #[test]
    fn test_interpolate_zero_distance() {
        let pts = interpolate_points(5.0, 5.0, 5.0, 5.0, 3.0);
        assert_eq!(pts.len(), 2);
    }

    #[test]
    fn test_shift_click_horizontal() {
        let [sx, sy, ex, ey] = compute_shift_click_line(0.0, 0.0, 100.0, 5.0);
        assert!((sx - 0.0).abs() < 1e-10);
        assert!((sy - 0.0).abs() < 1e-10);
        // Should snap to horizontal
        assert!((ey - 0.0).abs() < 1.0);
        assert!((ex - 100.0).abs() < 2.0);
    }

    #[test]
    fn test_shift_click_45deg() {
        let [_, _, ex, ey] = compute_shift_click_line(0.0, 0.0, 70.0, 72.0);
        // Should snap to 45 degrees
        assert!((ex - ey).abs() < 2.0);
    }

    #[test]
    fn test_scatter_zero_matches_regular() {
        let regular = interpolate_points(0.0, 0.0, 100.0, 0.0, 10.0);
        let scattered = interpolate_points_with_scatter(0.0, 0.0, 100.0, 0.0, 10.0, 0.0, 20.0, 42);
        assert_eq!(regular.len(), scattered.len());
        for i in 0..regular.len() {
            assert!((regular[i] - scattered[i]).abs() < 1e-10);
        }
    }

    #[test]
    fn test_scatter_offsets_perpendicular() {
        // Horizontal line: scatter should offset in Y direction
        let pts = interpolate_points_with_scatter(0.0, 50.0, 100.0, 50.0, 10.0, 100.0, 20.0, 123);
        assert!(pts.len() >= 4);
        // At least one point should be off the y=50 line
        let mut has_offset = false;
        for i in (1..pts.len()).step_by(2) {
            if (pts[i] - 50.0).abs() > 0.01 {
                has_offset = true;
                break;
            }
        }
        assert!(has_offset, "Scatter should offset points perpendicular to stroke");
    }

    #[test]
    fn test_scatter_respects_magnitude() {
        // Low scatter should produce smaller offsets than high scatter
        let low = interpolate_points_with_scatter(0.0, 0.0, 100.0, 0.0, 5.0, 10.0, 20.0, 42);
        let high = interpolate_points_with_scatter(0.0, 0.0, 100.0, 0.0, 5.0, 100.0, 20.0, 42);

        let max_offset_low = low.iter().skip(1).step_by(2).map(|y| y.abs()).fold(0.0f64, f64::max);
        let max_offset_high = high.iter().skip(1).step_by(2).map(|y| y.abs()).fold(0.0f64, f64::max);
        assert!(max_offset_high > max_offset_low, "Higher scatter should produce larger offsets");
    }

    #[test]
    fn test_scatter_maintains_count() {
        let regular = interpolate_points(0.0, 0.0, 50.0, 0.0, 5.0);
        let scattered = interpolate_points_with_scatter(0.0, 0.0, 50.0, 0.0, 5.0, 50.0, 10.0, 99);
        assert_eq!(regular.len(), scattered.len());
    }
}
