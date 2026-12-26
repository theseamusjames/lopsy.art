/**
 * The tooth of a paper, for the dry media's textures: hills of several sizes
 * at once, the same in every direction, with edges that meet.
 *
 * `grain` has bumps of one size in rows. Cut at a height, as a dry stick cuts
 * it, those join up into worms; bumps of mixed sizes break into crumbs.
 */
import { randomFrom } from './picture.mjs';

/** Blurred along one direction, around the tile's edges. */
function blurred(values, side, reach, across) {
  const half = Math.ceil(reach * 3);
  const weights = Array.from({ length: 2 * half + 1 }, (_, i) => Math.exp(-((i - half) ** 2) / (2 * reach * reach)));
  const out = new Float64Array(values.length);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      let sum = 0;
      for (let i = -half; i <= half; i++) {
        const [u, v] = across ? [(x + i + side * 8) % side, y] : [x, (y + i + side * 8) % side];
        sum += values[v * side + u] * weights[i + half];
      }
      out[y * side + x] = sum;
    }
  }
  return out;
}

/**
 * Heights from 0 to 1, spread evenly: a share `h` of the paper lies below `h`,
 * so a recipe says outright how much of it stays bare. `sizes` are pairs of a
 * hill's reach in texels and its weight; a reach may be `[along x, along y]`.
 * `relief(x, y)`, of shares of the tile, is added to them: ribs, pebbles.
 */
export function tooth(side, sizes, seed, relief = () => 0) {
  const random = randomFrom(seed);
  const sum = new Float64Array(side * side);
  for (const [reach, weight] of sizes) {
    const [rx, ry] = Array.isArray(reach) ? reach : [reach, reach];
    const white = Float64Array.from(sum, () => random() - 0.5);
    const hills = blurred(blurred(white, side, rx, true), side, ry, false);
    const spread = Math.sqrt(hills.reduce((s, v) => s + v * v, 0) / hills.length);
    for (let i = 0; i < sum.length; i++) sum[i] += (weight * hills[i]) / spread;
  }
  for (let i = 0; i < sum.length; i++) sum[i] += relief(((i % side) + 0.5) / side, (Math.floor(i / side) + 0.5) / side);
  const order = Array.from(sum.keys()).sort((a, b) => sum[a] - sum[b]);
  const heights = new Float64Array(sum.length);
  order.forEach((at, place) => { heights[at] = place / (order.length - 1); });
  return heights;
}

/**
 * Heights drawn by laying `count` marks on a tile: grains from `least` to
 * `most` texels across, and `long` times as long, each its own way round and
 * its own strength. For papers whose tooth is crumbs or fibres; 0 to about 1.
 */
export function marks(side, { count, least, most, long = 1, seed }) {
  const random = randomFrom(seed);
  const out = new Float64Array(side * side);
  for (let i = 0; i < count; i++) {
    const [mx, my, turn] = [random() * side, random() * side, random() * Math.PI];
    // Many small ones to a large one.
    const [r, full] = [(least + (most - least) * random() ** 2.5) / 2, 0.35 + 0.65 * random()];
    const [cos, sin, reach] = [Math.cos(turn), Math.sin(turn), Math.ceil(r * long * 1.6 + 1)];
    for (let y = Math.floor(my - reach); y <= my + reach; y++) {
      for (let x = Math.floor(mx - reach); x <= mx + reach; x++) {
        const [dx, dy] = [x + 0.5 - mx, y + 0.5 - my];
        const way = Math.hypot((dx * cos + dy * sin) / long, dy * cos - dx * sin) / r;
        const at = ((y + side) % side) * side + ((x + side) % side);
        out[at] = Math.max(out[at], full * Math.exp(-way * way));
      }
    }
  }
  return out;
}

/**
 * A board of small pebbles, `count` to a side: high in the middle of each, low
 * in the cracks between. From -1 to about 1; for `tooth`'s relief.
 */
export function pebbles(count, seed) {
  const random = randomFrom(seed);
  const middles = Array.from({ length: count * count }, () => [random(), random()]);
  return (x, y) => {
    const [cx, cy] = [Math.floor(x * count), Math.floor(y * count)];
    let [near, next] = [9, 9];
    for (let j = -2; j <= 2; j++) {
      for (let i = -2; i <= 2; i++) {
        const [px, py] = middles[((cy + j + count) % count) * count + ((cx + i + count) % count)];
        const way = Math.hypot(cx + i + px - x * count, cy + j + py - y * count);
        if (way < near) [near, next] = [way, near];
        else if (way < next) next = way;
      }
    }
    return Math.min(1, (next - near) * 2.2) * 2 - 1;
  };
}

/**
 * Small round pits spread evenly, `across` to a side: one to a cell, somewhere
 * in it, so that they seldom join. From `least` to `most` texels wide, some
 * shallow and some deep; 0 between them, to 1 at the bottom of the deepest.
 */
export function pits(side, { across, least, most, seed }) {
  const random = randomFrom(seed);
  const out = new Float64Array(side * side);
  const cell = side / across;
  for (let j = 0; j < across; j++) {
    for (let i = 0; i < across; i++) {
      const [px, py] = [(i + 0.12 + 0.76 * random()) * cell, (j + 0.12 + 0.76 * random()) * cell];
      const [r, deep, turn, long] = [(least + (most - least) * random() ** 1.6) / 2, random() ** 0.8, random() * Math.PI, 1 + 0.4 * random()];
      const [cos, sin, reach] = [Math.cos(turn), Math.sin(turn), Math.ceil(r * 2.4 + 1)];
      for (let y = Math.floor(py - reach); y <= py + reach; y++) {
        for (let x = Math.floor(px - reach); x <= px + reach; x++) {
          const [dx, dy] = [x + 0.5 - px, y + 0.5 - py];
          const way = Math.hypot((dx * cos + dy * sin) / long, dy * cos - dx * sin) / r;
          const at = ((y + side) % side) * side + ((x + side) % side);
          out[at] = Math.max(out[at], deep * Math.exp(-(way ** 3)));
        }
      }
    }
  }
  return out;
}
