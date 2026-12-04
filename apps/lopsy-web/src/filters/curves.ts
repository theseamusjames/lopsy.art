/**
 * Curves applied to 8-bit RGBA on the CPU, for image-adjustments.ts. The
 * curves themselves (evaluation, LUTs, identity) are shared with
 * Photonamous: `@lopsy/engine-web/curves`.
 */
import { buildCurveLUT, isIdentityCurves, type Curves } from '@lopsy/engine-web/curves';

/**
 * Apply the four LUTs to RGBA `data` in place. The master curve runs first
 * on every channel, then per-channel curves remap their own value. Mirrors
 * the shader so the export path matches the live preview.
 */
export function applyCurvesToImageData(data: Uint8ClampedArray, curves: Curves): void {
  if (isIdentityCurves(curves)) return;
  const lutR = buildCurveLUT(curves.r);
  const lutG = buildCurveLUT(curves.g);
  const lutB = buildCurveLUT(curves.b);
  const lutMaster = buildCurveLUT(curves.rgb);
  for (let i = 0; i < data.length; i += 4) {
    const r = lutMaster[data[i]!]!;
    const g = lutMaster[data[i + 1]!]!;
    const b = lutMaster[data[i + 2]!]!;
    data[i] = lutR[r]!;
    data[i + 1] = lutG[g]!;
    data[i + 2] = lutB[b]!;
  }
}
