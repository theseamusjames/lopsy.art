import { clamp, drawn, grain, mix, noise, smoothstep } from '../../picture.mjs';
import { hairs } from '../../bristles.mjs';

/** The blunt end of an oil pastel: dense all over, lumpy, with a rim that thins out so that only clots hold there. It turns with the stroke: its right side leads. */
export default function pastelOilStub() {
  const side = 96;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const turn = Math.atan2(y, x) / (2 * Math.PI) + 0.5;
    const lumps = 0.2 * (noise(turn, 0.5, 9, 1, 145) - 0.5) + 0.2 * (grain(px, py, 9, 9, 146) - 0.5);
    const reach = Math.hypot((Math.abs(x) / 0.5) ** 1.6, (Math.abs(y) / 0.94) ** 1.6) ** (1 / 1.6) + lumps;
    const core = 1 - smoothstep(0.55, 0.92, reach);
    const rim = 1 - smoothstep(0.8, 1.04, reach);
    return clamp(mix(0.34 * rim, 1, core) * (0.78 + 0.22 * hairs(py, 7, 147)));
  });
  return { width: side, values };
}
