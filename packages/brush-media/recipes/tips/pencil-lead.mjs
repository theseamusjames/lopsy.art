import { clamp, drawn, grain, smoothstep } from '../../picture.mjs';

/** A sharpened lead, slightly worn: soft at its rim, and frayed, so that a wide mark ends in the paper's grain. */
export default function pencilLead() {
  const side = 32;
  const values = drawn(side, side, (px, py) => {
    const reach = Math.hypot(px * 2 - 1, py * 2 - 1) + (grain(px, py, 9, 9, 15) - 0.5) * 0.7;
    return clamp((1 - smoothstep(0.4, 0.95, reach)) * (0.86 + 0.28 * grain(px, py, 7, 7, 16)));
  });
  return { width: side, values };
}
