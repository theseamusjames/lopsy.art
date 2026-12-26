import { clamp, drawn, fractal, grain, mix, smoothstep } from '../../picture.mjs';

/**
 * Where a knife leaves paint, as a height: wide slabs, smooth and level, that
 * end in torn, sharp edges at holes where the blade rode over the hollows,
 * with thin scraped paint round some of them. The middle, where a stroke
 * starts, is a slab. In 32 steps, to keep the file
 * small.
 */
export default function knifeSkips() {
  const side = 512;
  const values = drawn(side, side, (x, y) => {
    const land = fractal(x, y, 5, 6, 881, 0.7) + (grain(x, y, 90, 90, 882) - 0.5) * 0.06
      + 0.14 * (1 - smoothstep(0.02, 0.13, Math.hypot(x - 0.5, y - 0.5)));
    const scraped = fractal(x, y, 9, 3, 885);
    const slab = smoothstep(0.42, 0.45, land);
    const thin = smoothstep(0.36, 0.42, land) * mix(0.25, 0.6, scraped);
    return Math.round(clamp(mix(thin, 0.86 + 0.14 * smoothstep(0.45, 0.6, land), slab)) * 31) / 31;
  });
  return { width: side, values };
}
