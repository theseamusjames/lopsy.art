import { centrePixel, samplePixel, type CursorSample } from '../cursor-sample/cursor-tone';

/** The loupe's diameter in CSS pixels (#2036). */
export const LOUPE_DIAMETER = 75;
/** CSS pixels a document pixel takes in the loupe's zoomed half. */
export const LOUPE_CELL = 8;
const DOT_RADIUS = 2.5;

/** A pixel's colour as the canvas shows it: over the checkerboard where it is transparent. */
function shownColor(rgba: readonly number[], isLightSquare: boolean): string {
  const a = (rgba[3] ?? 0) / 255;
  const bg = isLightSquare ? 255 : 204;
  const mix = (c: number) => Math.round(c * a + bg * (1 - a));
  return `rgb(${mix(rgba[0] ?? 0)}, ${mix(rgba[1] ?? 0)}, ${mix(rgba[2] ?? 0)})`;
}

/**
 * The Eyedropper's cursor (#2036): a black dot on the pixel it will pick,
 * in a circle about 75 px across. The left half is that pixel's colour; the
 * right half is the pixels round the dot, zoomed to a pixel grid, with the
 * picked pixel's cell centred on the dot. Drawn in CSS pixels, `centre`
 * being the picked pixel's centre on screen; `sample` is null until the
 * first read answers.
 */
export function renderEyedropperLoupe(
  ctx: CanvasRenderingContext2D,
  centre: { x: number; y: number },
  sample: CursorSample | null,
): void {
  const radius = LOUPE_DIAMETER / 2;
  const { x: cx, y: cy } = centre;

  ctx.save();

  // The picked colour, the left half.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, Math.PI / 2, (Math.PI * 3) / 2);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = sample ? shownColor(centrePixel(sample), true) : 'rgb(128, 128, 128)';
  ctx.fillRect(cx - radius, cy - radius, radius, LOUPE_DIAMETER);
  ctx.restore();

  // The zoomed pixels, the right half.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, -Math.PI / 2, Math.PI / 2);
  ctx.closePath();
  ctx.clip();
  if (sample) {
    const mid = Math.floor(sample.size / 2);
    for (let row = 0; row < sample.size; row++) {
      for (let col = mid; col < sample.size; col++) {
        const left = cx + (col - mid) * LOUPE_CELL - LOUPE_CELL / 2;
        const top = cy + (row - mid) * LOUPE_CELL - LOUPE_CELL / 2;
        const isLightSquare = (sample.x + col + sample.y + row) % 2 === 0;
        ctx.fillStyle = shownColor(samplePixel(sample, col, row), isLightSquare);
        ctx.fillRect(left, top, LOUPE_CELL, LOUPE_CELL);
      }
    }
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let k = -mid; k <= mid + 1; k++) {
      const line = k * LOUPE_CELL - LOUPE_CELL / 2;
      ctx.moveTo(cx + line, cy - radius);
      ctx.lineTo(cx + line, cy + radius);
      ctx.moveTo(cx, cy + line);
      ctx.lineTo(cx + radius, cy + line);
    }
    ctx.stroke();
  } else {
    ctx.fillStyle = 'rgb(96, 96, 96)';
    ctx.fillRect(cx, cy - radius, radius, LOUPE_DIAMETER);
  }
  ctx.restore();

  // The ring and the line between the halves: dark outside, light inside,
  // so the loupe reads on any picture.
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 1, 0, Math.PI * 2);
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx, cy + radius);
  ctx.stroke();

  // The dot on the picked pixel.
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, DOT_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}
