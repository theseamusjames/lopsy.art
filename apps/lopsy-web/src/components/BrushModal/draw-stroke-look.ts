import { generateBrushStamp } from '../../tools/brush/brush';
import type { BrushTipData, BrushTextureData, BrushTextureBlendMode } from '../../types/brush';

/** What of a brush the drawing in a 2D canvas knows. */
export interface StrokeLook {
  size: number;
  hardness: number;
  spacing: number;
  opacity: number;
  scatter: number;
  angle: number;
  tip: BrushTipData | null;
  sizeJitter: number;
  hardnessJitter: number;
  angleJitter: number;
  opacityJitter: number;
  speedSize: number;
  speedSizeInvert: boolean;
  taper: number;
  isTurnedByStroke: boolean;
  /** Percent of the size a pen leaves at no pressure. */
  lightestSize: number;
  /** What of the pressure is felt: it to the power of a hundredth of this. */
  pressureCurve: number;
  texture: BrushTextureData | null;
  textureBlendMode: BrushTextureBlendMode;
  textureScale: number;
  textureFill: number;
  textureSoftness: number;
  textureHaze: number;
}

function cubicBezier(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  t: number,
): { x: number; y: number } {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}

function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s ^= s << 13;
    s ^= s >> 17;
    s ^= s << 5;
    return ((s >>> 0) % 10000) / 10000;
  };
}

interface TexturePlacement {
  scale: number;
  originX: number;
  originY: number;
}

function blankLike(src: OffscreenCanvas): [OffscreenCanvas, OffscreenCanvasRenderingContext2D] {
  const canvas = new OffscreenCanvas(src.width, src.height);
  return [canvas, canvas.getContext('2d')!];
}

function invertAlpha(src: OffscreenCanvas): OffscreenCanvas {
  const [canvas, ctx] = blankLike(src);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(src, 0, 0);
  return canvas;
}

// 'lighter' adds premultiplied values and clamps, so two draws give min(2a, 1).
function doubleAlpha(src: OffscreenCanvas): OffscreenCanvas {
  const [canvas, ctx] = blankLike(src);
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(src, 0, 0);
  ctx.drawImage(src, 0, 0);
  return canvas;
}

function maskedBy(src: OffscreenCanvas, mask: OffscreenCanvas): OffscreenCanvas {
  const [canvas, ctx] = blankLike(src);
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(mask, 0, 0);
  return canvas;
}

function whiteWithAlphaOf(src: OffscreenCanvas): OffscreenCanvas {
  const [canvas, ctx] = blankLike(src);
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

// The tiled mask is built on its own canvas and applied once: applying
// each tile with destination-in would erase everything outside that tile.
function tiledTextureMask(
  like: OffscreenCanvas,
  texture: BrushTextureData,
  placement: TexturePlacement,
): OffscreenCanvas {
  const texCanvas = new OffscreenCanvas(texture.width, texture.height);
  const texCtx = texCanvas.getContext('2d')!;
  const imgData = texCtx.createImageData(texture.width, texture.height);
  for (let j = 0; j < texture.data.length; j++) {
    imgData.data[j * 4] = 255;
    imgData.data[j * 4 + 1] = 255;
    imgData.data[j * 4 + 2] = 255;
    imgData.data[j * 4 + 3] = texture.data[j] ?? 0;
  }
  texCtx.putImageData(imgData, 0, 0);

  const [canvas, ctx] = blankLike(like);
  const pattern = ctx.createPattern(texCanvas, 'repeat');
  if (!pattern) return canvas;
  // Matches include/brush_dab_footer.wgsl: texel (0, 0) sits half a tile before
  // the stroke origin (fract(rel / tile + 0.5)).
  const tileW = texture.width * placement.scale;
  const tileH = texture.height * placement.scale;
  pattern.setTransform(
    new DOMMatrix()
      .translate(placement.originX - tileW / 2, placement.originY - tileH / 2)
      .scale(placement.scale),
  );
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

// Mirrors the per-dab texture blend in include/brush_dab_footer.wgsl. The engine
// MAX-blends dabs and every mode is monotonic in the dab alpha, so applying
// the texture to the accumulated stroke gives the same result.
interface HeightLook {
  fill: number;
  softness: number;
  haze: number;
}

// Paint covers the texture from its peaks down: `height` in the same shader.
function coveredHeight(stroke: OffscreenCanvas, mask: OffscreenCanvas, texture: BrushTextureData, { fill, softness, haze }: HeightLook): OffscreenCanvas {
  const [canvas, ctx] = blankLike(stroke);
  // Each height as the share of the texture below it (`height_ranks` in the engine).
  const ranks = new Array<number>(256).fill(0);
  for (const v of texture.data) ranks[v]! += 1 / texture.data.length;
  ranks.reduce((below, share, v) => {
    ranks[v] = below + share / 2;
    return below + share;
  }, 0);
  const paint = stroke.getContext('2d')!.getImageData(0, 0, stroke.width, stroke.height);
  const height = mask.getContext('2d')!.getImageData(0, 0, mask.width, mask.height).data;
  for (let i = 3; i < paint.data.length; i += 4) {
    const coverage = paint.data[i]! / 255;
    const level = 1 + softness - (1 + 2 * softness) * coverage * fill;
    const t = Math.max(0, Math.min(1, (ranks[height[i]!]! - level + softness) / (2 * softness)));
    const grain = t * t * (3 - 2 * t);
    paint.data[i] = Math.round((grain + (1 - grain) * haze * coverage) * 255);
  }
  ctx.putImageData(paint, 0, 0);
  return canvas;
}

function applyPreviewTexture(
  stroke: OffscreenCanvas,
  texture: BrushTextureData,
  blendMode: BrushTextureBlendMode,
  placement: TexturePlacement,
  height: HeightLook,
): OffscreenCanvas {
  const mask = tiledTextureMask(stroke, texture, placement);
  if (blendMode === 'height') return coveredHeight(stroke, mask, texture, height);
  if (blendMode === 'multiply') return maskedBy(stroke, mask);
  if (blendMode === 'subtract') return maskedBy(stroke, invertAlpha(mask));

  // overlay(a, t) = a < 0.5 ? 2at : 1 - 2(1 - a)(1 - t)
  //              = min(2a, 1) * t + max(2a - 1, 0) * (1 - t)
  const alpha = whiteWithAlphaOf(stroke);
  const low = maskedBy(doubleAlpha(alpha), mask);
  const high = maskedBy(invertAlpha(doubleAlpha(invertAlpha(alpha))), invertAlpha(mask));
  const [result, ctx] = blankLike(stroke);
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(low, 0, 0);
  ctx.drawImage(high, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.drawImage(stroke, 0, 0);
  return result;
}

function filledCanvas(width: number, height: number, fill: (rgba: Uint8ClampedArray) => void): OffscreenCanvas {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(width, height);
  fill(image.data);
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function canvasOfTip({ width, height, data, kind }: BrushTipData): OffscreenCanvas {
  return filledCanvas(width, height, (rgba) => {
    if (kind === 'color') {
      rgba.set(data.subarray(0, rgba.length));
      return;
    }
    rgba.fill(255);
    for (let i = 0; i < width * height; i++) rgba[i * 4 + 3] = data[i] ?? 0;
  });
}

/** The round brush's dabs, each size and hardness made once. */
function roundDabs(): (size: number, hardness: number) => OffscreenCanvas {
  const made = new Map<string, OffscreenCanvas>();
  return (size, hardness) => {
    const key = `${size} ${hardness}`;
    let canvas = made.get(key);
    if (!canvas) {
      const stamp = generateBrushStamp(size, hardness);
      canvas = filledCanvas(size, size, (rgba) => {
        rgba.fill(255);
        for (let i = 0; i < stamp.length; i++) rgba[i * 4 + 3] = Math.round(stamp[i]! * 255);
      });
      made.set(key, canvas);
    }
    return canvas;
  };
}

export interface StrokeFrame {
  /** From the canvas's sides to the stroke's ends, in pixels. */
  readonly margin: number;
  /** The brush is drawn at its own size, up to this share of the canvas's height. */
  readonly largest: number;
  /** How far the stroke's start lies below the middle, and its end above it, as a share of the height. */
  readonly slant: number;
  /** How far the points that bend it lie the other way. */
  readonly bend: number;
}

/** Draws an S-stroke across `canvas`. */
export function drawStrokeLook(canvas: HTMLCanvasElement, look: StrokeLook, { margin, largest, slant, bend }: StrokeFrame): void {
  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth;
  const cssH = canvas.clientHeight;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, cssW, cssH);

  const w = cssW;
  const h = cssH;
  const previewSize = Math.max(2, Math.min(look.size, h * largest));
  const baseSpacing = Math.max(1, (previewSize * look.spacing) / 100);
  const baseHardness = look.hardness / 100;
  const baseOpacity = look.opacity / 100;

  const tipCanvas = look.tip && canvasOfTip(look.tip);
  const roundDab = roundDabs();

  // Render dabs to a stroke offscreen canvas (simulating MAX blending
  // by drawing at per-dab jitter intensity only), then composite the
  // whole stroke onto the preview at baseOpacity.
  const strokeCanvas = new OffscreenCanvas(Math.round(cssW * dpr), Math.round(cssH * dpr));
  const sCtx = strokeCanvas.getContext('2d')!;
  sCtx.scale(dpr, dpr);
  const sizeJ = look.sizeJitter / 100;
  const hardnessJ = look.hardnessJitter / 100;
  const angleJ = look.angleJitter / 100;
  const opacityJ = look.opacityJitter / 100;
  const speedAmt = look.speedSize / 100;
  const scatterAmt = look.scatter / 100;

  const p0 = { x: margin, y: h * (0.5 + slant) };
  const p1 = { x: w * 0.3, y: h * (0.5 - bend) };
  const p2 = { x: w * 0.7, y: h * (0.5 + bend) };
  const p3 = { x: w - margin, y: h * (0.5 - slant) };

  const steps = 200;
  const points: Array<{ x: number; y: number; t: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const pt = cubicBezier(p0, p1, p2, p3, t);
    points.push({ ...pt, t });
  }

  const rand = seededRandom(42);

  let sizeWalkCurrent = 1;
  let sizeWalkTarget = rand();
  let sizeWalkPrev = 1;
  let sizeWalkDist = 0;
  let sizeWalkTransDist = 30 + rand() * 90;

  let hardnessWalkCurrent = 1;
  let hardnessWalkTarget = rand();
  let hardnessWalkPrev = 1;
  let hardnessWalkDist = 0;
  let hardnessWalkTransDist = 80 + rand() * 200;

  let dist = 0;
  let prevPt = points[0]!;
  let spacingAccum = 0;

  for (let i = 1; i < points.length; i++) {
    const pt = points[i]!;
    const dx = pt.x - prevPt.x;
    const dy = pt.y - prevPt.y;
    const segLen = Math.sqrt(dx * dx + dy * dy);
    dist += segLen;
    spacingAccum += segLen;

    while (spacingAccum >= baseSpacing) {
      spacingAccum -= baseSpacing;
      const frac = 1 - spacingAccum / segLen;
      let dabX = prevPt.x + dx * frac;
      let dabY = prevPt.y + dy * frac;
      const t = prevPt.t + (pt.t - prevPt.t) * frac;

      // Speed simulation: slow at edges, fast in the middle
      const speedT = Math.sin(t * Math.PI);
      const normalizedSpeed = speedT;

      // A pen pressed lightly at both ends
      const lightest = look.lightestSize / 100;
      const pressed = lightest + (1 - lightest) * (0.12 + 0.88 * Math.max(0, speedT) ** 0.8) ** (look.pressureCurve / 100);

      // Speed-based size
      let dabSize = lightest < 1 ? Math.max(1, previewSize * pressed) : previewSize;
      if (speedAmt > 0) {
        const scale = look.speedSizeInvert
          ? 1 + speedAmt * normalizedSpeed
          : 1 - speedAmt * normalizedSpeed;
        dabSize = Math.max(1, dabSize * scale);
      }

      // Taper: shrink to zero over taper distance
      if (look.taper > 0) {
        const taperFactor = Math.max(0, 1 - dist / look.taper);
        dabSize *= taperFactor;
        if (dabSize < 0.5) continue;
      }

      // Size jitter walk
      if (sizeJ > 0) {
        sizeWalkDist += baseSpacing;
        if (sizeWalkDist >= sizeWalkTransDist) {
          sizeWalkPrev = sizeWalkCurrent;
          sizeWalkTarget = rand();
          sizeWalkTransDist = 30 + rand() * 90;
          sizeWalkDist = 0;
        }
        const st = Math.min(sizeWalkDist / sizeWalkTransDist, 1);
        const smooth = st * st * (3 - 2 * st);
        sizeWalkCurrent = sizeWalkPrev + (sizeWalkTarget - sizeWalkPrev) * smooth;
        dabSize = Math.max(1, dabSize * (1 - sizeJ * (1 - sizeWalkCurrent)));
      }

      // Hardness jitter walk
      let dabHardness = baseHardness;
      if (hardnessJ > 0) {
        hardnessWalkDist += baseSpacing;
        if (hardnessWalkDist >= hardnessWalkTransDist) {
          hardnessWalkPrev = hardnessWalkCurrent;
          hardnessWalkTarget = rand();
          hardnessWalkTransDist = 80 + rand() * 200;
          hardnessWalkDist = 0;
        }
        const ht = Math.min(hardnessWalkDist / hardnessWalkTransDist, 1);
        const smooth = ht * ht * (3 - 2 * ht);
        hardnessWalkCurrent = hardnessWalkPrev + (hardnessWalkTarget - hardnessWalkPrev) * smooth;
        dabHardness = Math.max(0, baseHardness * (1 - hardnessJ * (1 - hardnessWalkCurrent)));
      }

      // Opacity jitter
      let dabOpacity = baseOpacity;
      if (opacityJ > 0) {
        dabOpacity = baseOpacity * (1 - opacityJ * (1 - rand()));
      }

      // Angle jitter
      let dabAngle = (look.angle * Math.PI) / 180;
      if (look.isTurnedByStroke) dabAngle += Math.atan2(dy, dx);
      if (angleJ > 0) {
        dabAngle += (rand() - 0.5) * 2 * angleJ * Math.PI;
      }

      // Scatter
      if (scatterAmt > 0) {
        const perpX = -dy / (segLen || 1);
        const perpY = dx / (segLen || 1);
        const offset = (rand() - 0.5) * 2 * scatterAmt * previewSize * 2;
        dabX += perpX * offset;
        dabY += perpY * offset;
      }

      // Render dab onto the stroke canvas (no base opacity — applied later)
      const dabAlpha = opacityJ > 0 ? dabOpacity / baseOpacity : 1.0;
      const half = dabSize / 2;
      sCtx.save();
      sCtx.globalAlpha = dabAlpha;
      sCtx.translate(dabX, dabY);
      sCtx.rotate(dabAngle);

      if (look.tip) {
        const maxDim = Math.max(look.tip.width, look.tip.height);
        const sw = (look.tip.width / maxDim) * dabSize;
        const sh = (look.tip.height / maxDim) * dabSize;
        if (tipCanvas) sCtx.drawImage(tipCanvas, -sw / 2, -sh / 2, sw, sh);
      } else {
        sCtx.drawImage(roundDab(Math.max(2, Math.round(dabSize)), dabHardness), -half, -half);
      }

      sCtx.restore();
    }
    prevPt = pt;
  }

  const texturedStroke = look.texture
    ? applyPreviewTexture(strokeCanvas, look.texture, look.textureBlendMode, {
        scale: (look.textureScale / 100) * dpr,
        originX: p0.x * dpr,
        originY: p0.y * dpr,
      }, { fill: look.textureFill / 100, softness: look.textureSoftness / 100, haze: look.textureHaze / 100 })
    : strokeCanvas;

  // Composite the stroke canvas onto the preview at base opacity
  ctx.globalAlpha = baseOpacity;
  ctx.drawImage(texturedStroke, 0, 0, cssW, cssH);
  ctx.globalAlpha = 1;
}
