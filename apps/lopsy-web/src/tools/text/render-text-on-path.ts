/**
 * Render text-on-path using Canvas2D composition.
 *
 * The rasterization is sized to the placed glyphs' bounding box, not the
 * document, so a small text label on a 4K canvas costs ~kilobytes rather
 * than tens of megabytes per re-render. The returned `x` / `y` give the
 * top-left offset of the texture in document space — the caller must place
 * the layer there.
 *
 * A single canvas is reused across calls (grow-only) so anchor-drag frames
 * don't churn the GC with document-sized allocations.
 */

import type { PathAnchor } from '../path/path';
import type { TextLayer } from '../../types/layers';
import { buildFontString } from './text';
import { unitColors } from './text-color-spans';
import { placeTextOnPath } from './text-on-path';
import {
  PATH_TEXT_INK_PADDING,
  glyphBoxesBounds,
  glyphInkRect,
  offsetGlyphBoxes,
  placeGlyphBoxes,
  type GlyphInkRect,
  type PlacedGlyphBox,
} from './path-text-geometry';
import { offsetPathTextLayout, type PathTextLayout } from './path-text-caret';
import { canvasColorSpace, contextOptions } from '../../engine/color-space';
import { canvasColorString } from '../../utils/canvas-color';
import { withEngineFace } from '../../utils/engine-font-faces';

export interface PathTextRenderResult {
  /** RGBA pixel data, row-major top-down. */
  pixels: Uint8Array;
  /** Width of the rendered texture. */
  width: number;
  /** Height of the rendered texture. */
  height: number;
  /** Document-space x of the top-left of the texture. */
  x: number;
  /** Document-space y of the top-left of the texture. */
  y: number;
  /** Each inked glyph's box, relative to the texture's top-left. */
  glyphBoxes: PlacedGlyphBox[];
  /** Every placed character, relative to the texture's top-left, for the edit caret and selection. */
  layout: PathTextLayout;
}

let scratchCanvas: HTMLCanvasElement | null = null;
let scratchCtx: CanvasRenderingContext2D | null = null;

/** Each browser keeps the smoothing property it knows and drops the other. */
const SCRATCH_CANVAS_STYLE = 'display: none; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale';

/**
 * The scratch canvas, created once and kept in the document, hidden.
 *
 * macOS thickens Canvas2D text by default (font smoothing dilation), so path
 * text came out bolder than the engine's point text and thin cuts such as
 * Bungee Inline's inline closed up (#1560). A canvas in the document draws
 * its text with its own font smoothing style; a detached one cannot have a
 * style, and styling it does nothing. Firefox and WebKit stop thickening only
 * this way. `display: none` keeps it out of layout and pointer events, and
 * still counts: the style is computed for it.
 *
 * With no document there is no canvas, and path text renders nothing.
 */
function scratchCanvasInDocument(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (scratchCanvas === null) {
    scratchCanvas = document.createElement('canvas');
    scratchCanvas.setAttribute('aria-hidden', 'true');
    scratchCanvas.setAttribute('style', SCRATCH_CANVAS_STYLE);
  }
  // Checked on every render rather than once, so a canvas something removed
  // from the document goes back. Without a body or root it stays detached.
  if (!scratchCanvas.isConnected) (document.body ?? document.documentElement)?.appendChild(scratchCanvas);
  return scratchCanvas;
}

function getScratchContext(minWidth: number, minHeight: number): CanvasRenderingContext2D | null {
  const canvas = scratchCanvasInDocument();
  if (canvas === null) return null;
  // Grow-only so we don't reallocate on every frame during a drag. Small waste
  // in memory beats large allocation churn.
  const targetW = Math.max(canvas.width, minWidth);
  const targetH = Math.max(canvas.height, minHeight);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
    // Resizing invalidates the context state, so drop the cache.
    scratchCtx = null;
  }
  if (scratchCtx === null) {
    // Every render is read back. Without the hint Chrome starts the canvas
    // GPU-backed and moves it to the CPU after a few reads, and the two
    // rasterize large glyphs differently, so the same layer re-rendered
    // later came out sharper than its first render (#1523).
    scratchCtx = canvas.getContext('2d', { ...contextOptions, willReadFrequently: true });
  }
  return scratchCtx;
}

/** The CSS font shorthand path text is measured and drawn with. */
export function pathTextFont(layer: TextLayer): string {
  const { fontSize, fontFamily, fontWeight, fontStyle, color, letterSpacing } = layer;
  return buildFontString({
    fontSize,
    fontFamily: withEngineFace(fontFamily, fontWeight, fontStyle === 'italic'),
    fontWeight,
    fontStyle,
    color: { r: color.r, g: color.g, b: color.b, a: color.a },
    lineHeight: 1.4,
    letterSpacing,
    textAlign: 'left',
  });
}

/** The part of a 2D context's state that path text sets before it measures or draws. */
export interface PathTextContextState {
  font: string;
  textBaseline: CanvasTextBaseline;
  textRendering?: CanvasTextRendering;
}

/**
 * Set the state path text is measured and drawn with. Measuring and drawing
 * both call this, so the advances that place the glyphs are the ones they
 * are drawn with, also after a resize has reset the context.
 *
 * `geometricPrecision` stops macOS thickening the text in Chromium, also on
 * a canvas the font smoothing style cannot reach (see
 * {@link scratchCanvasInDocument}). Firefox and WebKit accept the property
 * but ignore it; a browser without it keeps its default. It leaves the
 * advances as they were.
 */
export function applyPathTextState(ctx: PathTextContextState, font: string): void {
  ctx.font = font;
  ctx.textBaseline = 'alphabetic';
  if ('textRendering' in ctx) ctx.textRendering = 'geometricPrecision';
}

/**
 * Render `layer`'s text along the given Bezier path and return the pixel
 * data plus the document-space offset the caller should place the layer at.
 *
 * Returns null if the text is empty, the path has fewer than two anchors,
 * or the canvas context cannot be created.
 */
export function renderTextOnPath(
  layer: TextLayer,
  anchors: readonly PathAnchor[],
  pathClosed: boolean,
  docWidth: number,
  docHeight: number,
): PathTextRenderResult | null {
  const { text, fontSize, color, letterSpacing } = layer;

  if (!text.trim() || anchors.length < 2) return null;

  // Measure glyph widths using the shared scratch context. We haven't sized
  // it yet — a single-pixel canvas is enough for measureText.
  const measureCtx = getScratchContext(1, 1);
  if (!measureCtx) return null;

  const fontString = pathTextFont(layer);
  applyPathTextState(measureCtx, fontString);

  const glyphWidths: number[] = [];
  const inkRects: (GlyphInkRect | null)[] = [];
  // The line's extent for the edit caret and selection: the font's, so they
  // keep one height whatever the characters selected.
  let ascent = 0;
  let descent = 0;
  for (const char of text) {
    const metrics = measureCtx.measureText(char);
    ascent = Math.max(ascent, metrics.fontBoundingBoxAscent || 0);
    descent = Math.max(descent, metrics.fontBoundingBoxDescent || 0);
    const advance = metrics.width + letterSpacing;
    glyphWidths.push(advance);
    inkRects.push(glyphInkRect(metrics, advance));
  }

  const placements = placeTextOnPath(text, glyphWidths, anchors, pathClosed, fontSize, layer.textAlign);
  if (placements.length === 0) return null;

  const docLayout: PathTextLayout = {
    cells: placements.map((p) => ({
      charIndex: p.charIndex,
      x: p.x,
      y: p.y,
      rotation: p.rotation,
      advance: glyphWidths[p.charIndex] ?? fontSize * 0.6,
    })),
    ascent: ascent || fontSize * 0.8,
    descent: descent || fontSize * 0.2,
  };

  // Sizing the texture to the glyphs' ink (not a font size of padding around
  // each one) keeps the Text tool's hit box and hover outline on the type.
  const docBoxes = placeGlyphBoxes(placements, inkRects);
  const bounds = glyphBoxesBounds(docBoxes, PATH_TEXT_INK_PADDING, docWidth, docHeight);
  if (!bounds) return null;

  const ctx = getScratchContext(bounds.w, bounds.h);
  if (!ctx) return null;

  // Reapply state — either a fresh context or one whose transform/font may
  // have been left over from a previous call.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, bounds.w, bounds.h);
  applyPathTextState(ctx, fontString);
  const colors = unitColors(text.length, color, layer.colorSpans);

  for (const placement of placements) {
    const c = colors[placement.charIndex] ?? color;
    ctx.fillStyle = canvasColorString(c, canvasColorSpace);
    ctx.save();
    ctx.translate(placement.x - bounds.x, placement.y - bounds.y);
    ctx.rotate(placement.rotation);
    const charWidth = glyphWidths[placement.charIndex] ?? fontSize * 0.6;
    ctx.fillText(placement.char, -(charWidth / 2), 0);
    ctx.restore();
  }

  const imageData = ctx.getImageData(0, 0, bounds.w, bounds.h);
  return {
    pixels: new Uint8Array(imageData.data.buffer, imageData.data.byteOffset, imageData.data.byteLength),
    width: bounds.w,
    height: bounds.h,
    x: bounds.x,
    y: bounds.y,
    glyphBoxes: offsetGlyphBoxes(docBoxes, -bounds.x, -bounds.y),
    layout: offsetPathTextLayout(docLayout, -bounds.x, -bounds.y),
  };
}

/**
 * Test-only: drop the cached scratch canvas so subsequent tests start clean.
 */
export function __resetScratchCanvasForTests(): void {
  scratchCanvas?.remove();
  scratchCanvas = null;
  scratchCtx = null;
}
