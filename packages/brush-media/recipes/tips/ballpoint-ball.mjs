import { drawn, mix, smoothstep } from '../../picture.mjs';

/**
 * The ball of a ballpoint on paper, as a height: a flat middle that marks at
 * any press, and a skirt round it that is wetted only where ink gathers or the
 * pen is pressed hard. There the line has a small blot.
 */
export default function ballpointBall() {
  const side = 48;
  return {
    width: side,
    values: drawn(side, side, (x, y) => {
      const r = Math.hypot(x - 0.5, y - 0.5) * 2;
      return r > 1 ? 0 : mix(mix(1, 0.6, smoothstep(0.7, 0.8, r)), 0, smoothstep(0.9, 1, r));
    }),
  };
}
