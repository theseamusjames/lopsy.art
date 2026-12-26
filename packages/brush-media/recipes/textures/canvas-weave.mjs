import { clamp, drawn, fractal, grain, noise } from '../../picture.mjs';

/** Primed canvas: threads over and under each other, no two as thick, worn and filled in places. */
export default function canvasWeave() {
  const [side, threads] = [240, 40];
  const values = drawn(side, side, (x, y) => {
    const [across, down] = [x + (noise(x, y, 9, 9, 891) - 0.5) * 0.012, y + (noise(x, y, 9, 9, 892) - 0.5) * 0.012];
    const over = Math.sin(across * threads * Math.PI) * Math.sin(down * threads * Math.PI);
    const thread = 0.5 + 0.5 * over * (0.55 + 0.45 * noise(x, y, threads, 7, 893));
    return clamp(0.58 + 0.24 * thread + (grain(x, y, 71, 71, 894) - 0.5) * 0.35 + (fractal(x, y, 5, 3, 895) - 0.4) * 0.6);
  });
  return { width: side, values };
}
