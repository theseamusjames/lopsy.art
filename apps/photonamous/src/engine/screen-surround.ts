/**
 * What the Edit view's engine draws round the photo: the app's surround
 * token, `--viewer-bg` (`src/styles/index.css`), the colour the Single
 * view and Compare paint round theirs. The engine draws the canvas's whole
 * area, so the stage's CSS background shows only while the canvas is
 * hidden; the engine is told the same colour so the two never differ.
 */

export const SURROUND_TOKEN = '--viewer-bg';

export type Rgb = readonly [number, number, number];

/** `#rgb` or `#rrggbb` as RGB in 0..1, or null for anything else. */
export function parseHexColor(text: string): Rgb | null {
  const hex = text.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1];
  if (!hex) return null;
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  const channel = (at: number) => parseInt(full.slice(at, at + 2), 16) / 255;
  return [channel(0), channel(2), channel(4)];
}

/** The surround the page's styles give `element`, or null where they give none (an element outside the page). */
export function surroundOf(element: Element): Rgb | null {
  return parseHexColor(getComputedStyle(element).getPropertyValue(SURROUND_TOKEN));
}
