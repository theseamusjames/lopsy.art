import type { Rect } from '../types';

/**
 * How the fill picks the next character: `repeat` runs the string through
 * the filled cells in reading order, `tile` restarts it on every row and
 * keeps counting across gaps (so the shape looks cut out of a wallpaper of
 * the string), `random` draws each character from the string.
 */
export type AsciiFillOrder = 'repeat' | 'tile' | 'random';

export const ASCII_FILL_ORDERS: readonly AsciiFillOrder[] = ['random', 'repeat', 'tile'];

/** What Edit > Fill with ASCII... asks for. */
export interface AsciiFillSettings {
  /** The string the fill draws from; empty means every printable ASCII character. */
  characters: string;
  /** CSS font-family value, as the Text tool stores it. */
  fontFamily: string;
  /** Font size in document pixels. */
  fontSize: number;
  order: AsciiFillOrder;
  traceEdges: boolean;
  /** Names one random fill: the same seed draws the same characters. */
  seed: number;
}

/** The settings the dialog keeps between fills: all but the seed, which is new each time it opens. */
export type AsciiFillChoices = Omit<AsciiFillSettings, 'seed'>;

export const ASCII_FILL_MIN_SIZE = 4;
export const ASCII_FILL_MAX_SIZE = 500;
/** The dialog's slider stops here; the field beside it takes sizes up to the maximum. */
export const ASCII_FILL_SLIDER_MAX_SIZE = 96;
export const ASCII_FILL_MAX_CHARACTERS = 500;
export const ASCII_FILL_MAX_SEED = 0xffff_ffff;

export const DEFAULT_ASCII_FILL_SETTINGS: AsciiFillChoices = {
  characters: '',
  // A catalog web font, so the engine can load the face again when a saved document reopens.
  fontFamily: "'Roboto Mono', monospace",
  fontSize: 16,
  order: 'random',
  traceEdges: false,
};

/** A fresh seed: what the dialog opens with and what Regenerate asks for. */
export function newAsciiFillSeed(): number {
  return Math.floor(Math.random() * (ASCII_FILL_MAX_SEED + 1));
}

/**
 * The area to fill: coverage, one byte per document pixel (0 outside, 255
 * inside), or null for the whole document.
 */
export interface AsciiFillRegion {
  readonly mask: ArrayLike<number> | null;
  readonly width: number;
  readonly height: number;
}

/** What the font measures, in document pixels at the fill's size. */
export interface AsciiFillMetrics {
  /** Advance of each character the layout may place. */
  readonly advances: ReadonlyMap<string, number>;
  readonly spaceAdvance: number;
  /** Distance from one line's top to the next. */
  readonly linePitch: number;
}

export interface AsciiFillLayoutOptions {
  /** The string to draw from; with no visible character in it, every printable ASCII character. */
  readonly characters: string;
  readonly order: AsciiFillOrder;
  /** Draw the region's edge with `| - _ " / \` where it cuts through a cell. */
  readonly traceEdges: boolean;
  /** Seeds the `random` order, so one seed always gives one fill. */
  readonly seed: number;
  /** The layout stops, `isOverLimit` set, once it has placed more characters than this. */
  readonly limit: number;
}

export interface AsciiFillLayout {
  /** Document position of the first line's top-left corner, in whole pixels. */
  readonly x: number;
  readonly y: number;
  readonly lines: readonly string[];
  /** Characters placed, spaces not counted. */
  readonly glyphCount: number;
  readonly isOverLimit: boolean;
}

/** The glyphs {@link AsciiFillLayoutOptions.traceEdges} draws edges with. */
export const EDGE_GLYPHS: readonly string[] = ['|', '-', '_', '"', '/', '\\'];

const INSIDE = 128;
/** A cell takes a character when at least this much of it is inside the region. */
const FILL_COVERAGE = 0.5;
/** With traced edges, a character needs a cell that is nearly whole: the rest go to the edge glyphs. */
const TRACED_FILL_COVERAGE = 0.85;
/** Below this an edge cell is left empty. */
const EDGE_MIN_COVERAGE = 0.15;
/** The coverage difference across a cell below which it has no edge direction. */
const EDGE_MIN_SLOPE = 0.1;
const STEEP = Math.PI / 3;
const SHALLOW = Math.PI / 6;

/** Every printable ASCII character but the space, `!` to `~`, in code order. */
export const PRINTABLE_ASCII: readonly string[] = Array.from({ length: 0x7e - 0x21 + 1 }, (_, i) => String.fromCharCode(0x21 + i));

/**
 * The characters a fill draws from, in order: the string's code points with
 * line breaks and control characters dropped and every other white space
 * read as a space. A string with nothing visible in it stands for all of
 * {@link PRINTABLE_ASCII}.
 */
export function fillCharacters(characters: string): string[] {
  const out: string[] = [];
  for (const ch of characters) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f || code === 0x2028 || code === 0x2029) continue;
    out.push(/\s/.test(ch) ? ' ' : ch);
  }
  return out.some((ch) => ch !== ' ') ? out : [...PRINTABLE_ASCII];
}

/** Every distinct character a layout with these options can place, spaces excluded: what the font must measure. */
export function charactersToMeasure(characters: string, traceEdges: boolean): string[] {
  const distinct = new Set(fillCharacters(characters));
  if (traceEdges) for (const glyph of EDGE_GLYPHS) distinct.add(glyph);
  distinct.delete(' ');
  return [...distinct];
}

/** The smallest rectangle holding every inside pixel of the region, or null when it has none. */
export function regionBounds(region: AsciiFillRegion): Rect | null {
  const { mask, width, height } = region;
  if (!mask) return width > 0 && height > 0 ? { x: 0, y: 0, width, height } : null;
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let isRowInside = false;
    for (let x = 0; x < width; x++) {
      if ((mask[row + x] ?? 0) < INSIDE) continue;
      isRowInside = true;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }
    if (!isRowInside) continue;
    if (y < minY) minY = y;
    maxY = y;
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** Mulberry32: a small seeded generator, so a seed names one random fill. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * One text row of the region: running sums of its coverage along x, for the
 * row's top and bottom halves, so any cell's coverage is two subtractions.
 */
interface Band {
  readonly top: Float64Array;
  readonly bottom: Float64Array;
  /** Pixel rows in each half, counted even where they fall outside the region's bounds. */
  topRows: number;
  bottomRows: number;
}

function sumRows(region: AsciiFillRegion, bounds: Rect, from: number, to: number, out: Float64Array): void {
  out.fill(0);
  const first = Math.max(0, from);
  const last = Math.min(bounds.height, to);
  for (let y = first; y < last; y++) {
    const row = (bounds.y + y) * region.width + bounds.x;
    const { mask } = region;
    for (let x = 0; x < bounds.width; x++) {
      out[x + 1] = (out[x + 1] ?? 0) + (mask ? (mask[row + x] ?? 0) : 255);
    }
  }
  for (let x = 0; x < bounds.width; x++) out[x + 1] = (out[x + 1] ?? 0) + (out[x] ?? 0);
}

function fillBand(band: Band, region: AsciiFillRegion, bounds: Rect, y0: number, y1: number): void {
  const from = Math.round(y0);
  const to = Math.max(from + 1, Math.round(y1));
  const middle = Math.min(to, Math.max(from, Math.round((y0 + y1) / 2)));
  sumRows(region, bounds, from, middle, band.top);
  sumRows(region, bounds, middle, to, band.bottom);
  band.topRows = middle - from;
  band.bottomRows = to - middle;
}

function span(sums: Float64Array, from: number, to: number): number {
  const last = sums.length - 1;
  const a = Math.min(last, Math.max(0, from));
  const b = Math.min(last, Math.max(0, to));
  return (sums[b] ?? 0) - (sums[a] ?? 0);
}

interface CellCoverage {
  all: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Coverage (0 to 1) of the cell from `x0` to `x1` in the band, and of its four halves. */
function cellCoverage(band: Band, x0: number, x1: number, out: CellCoverage): CellCoverage {
  const from = Math.round(x0);
  const to = Math.max(from + 1, Math.round(x1));
  const middle = Math.min(to, Math.max(from, Math.round((x0 + x1) / 2)));
  const rows = band.topRows + band.bottomRows;
  const top = span(band.top, from, to);
  const bottom = span(band.bottom, from, to);
  const left = span(band.top, from, middle) + span(band.bottom, from, middle);
  const fraction = (sum: number, pixels: number) => (pixels > 0 ? sum / (pixels * 255) : 0);
  out.all = fraction(top + bottom, (to - from) * rows);
  out.left = fraction(left, (middle - from) * rows);
  out.right = fraction(top + bottom - left, (to - middle) * rows);
  out.top = fraction(top, (to - from) * band.topRows);
  out.bottom = fraction(bottom, (to - from) * band.bottomRows);
  return out;
}

/**
 * The glyph that draws the region's edge through a partly covered cell, or
 * null when the coverage has no direction (a soft, even area). The edge runs
 * across the direction the coverage rises in; a level edge is drawn at its
 * height in the cell.
 */
export function edgeGlyph(cell: Readonly<CellCoverage>): string | null {
  const dx = cell.right - cell.left;
  const dy = cell.bottom - cell.top;
  if (Math.hypot(dx, dy) < EDGE_MIN_SLOPE) return null;
  const steepness = Math.atan2(Math.abs(dy), Math.abs(dx));
  if (steepness < SHALLOW) return '|';
  if (steepness <= STEEP) return (dx > 0) === (dy > 0) ? '/' : '\\';
  const edgeHeight = dy > 0 ? 1 - cell.all : cell.all;
  if (edgeHeight < 1 / 3) return '"';
  return edgeHeight < 2 / 3 ? '-' : '_';
}

function trimLayout(lines: string[], x: number, y: number, metrics: AsciiFillMetrics): { lines: string[]; x: number; y: number } {
  let first = 0;
  while (first < lines.length && lines[first] === '') first++;
  let last = lines.length;
  while (last > first && lines[last - 1] === '') last--;
  const kept = lines.slice(first, last);
  let indent = Infinity;
  for (const line of kept) {
    if (line === '') continue;
    indent = Math.min(indent, line.length - line.trimStart().length);
  }
  if (!Number.isFinite(indent)) indent = 0;
  // Whole pixels: text anchored between pixels is drawn soft.
  return {
    lines: kept.map((line) => line.slice(indent)),
    x: Math.round(x + indent * metrics.spaceAdvance),
    y: Math.round(y + first * metrics.linePitch),
  };
}

/**
 * Lays characters out over the region: rows one line pitch apart, centred in
 * the region's bounds, each walked left to right. A character is placed
 * where enough of its cell is inside the region and a space stands
 * everywhere else, so the lines, drawn as left-aligned text at the returned
 * position, fill the region's shape, holes and hollows included.
 *
 * Null when the metrics cannot lay anything out.
 */
export function layoutAsciiFill(
  region: AsciiFillRegion,
  bounds: Rect,
  metrics: AsciiFillMetrics,
  options: AsciiFillLayoutOptions,
): AsciiFillLayout | null {
  const source = fillCharacters(options.characters);
  const { spaceAdvance, linePitch } = metrics;
  if (!(spaceAdvance > 0) || !(linePitch > 0)) return null;
  if (bounds.width <= 0 || bounds.height <= 0) return null;

  const advanceOf = (ch: string): number => {
    const advance = ch === ' ' ? spaceAdvance : metrics.advances.get(ch);
    return advance !== undefined && advance > 0 ? advance : spaceAdvance;
  };
  const edgeAdvance = EDGE_GLYPHS.reduce((sum, glyph) => sum + advanceOf(glyph), 0) / EDGE_GLYPHS.length;
  const fillCoverage = options.traceEdges ? TRACED_FILL_COVERAGE : FILL_COVERAGE;
  const random = seededRandom(options.seed);

  // Characters stay inside the bounds, so the grid is the whole cells that
  // fit; a traced edge sits on the boundary, so its grid covers the bounds.
  const count = options.traceEdges ? Math.ceil : Math.floor;
  const rows = Math.max(1, count(bounds.height / linePitch));
  const top = (bounds.height - rows * linePitch) / 2;
  const columns = Math.max(1, count(bounds.width / spaceAdvance));
  const left = (bounds.width - columns * spaceAdvance) / 2;

  const band: Band = {
    top: new Float64Array(bounds.width + 1),
    bottom: new Float64Array(bounds.width + 1),
    topRows: 0,
    bottomRows: 0,
  };
  const cell: CellCoverage = { all: 0, left: 0, right: 0, top: 0, bottom: 0 };
  const lines: string[] = [];
  let glyphCount = 0;
  let placed = 0;
  let isOverLimit = false;

  for (let row = 0; row < rows && !isOverLimit; row++) {
    const y0 = top + row * linePitch;
    fillBand(band, region, bounds, y0, y0 + linePitch);
    let line = '';
    let pen = left;
    for (let step = 0; pen < bounds.width; step++) {
      const index = options.order === 'repeat' ? placed
        : options.order === 'tile' ? step
          : Math.floor(random() * source.length);
      const ch = source[index % source.length] ?? ' ';
      const advance = advanceOf(ch);
      let isFromSource = cellCoverage(band, pen, pen + advance, cell).all >= fillCoverage;
      let glyph = isFromSource ? ch : null;
      if (glyph === null && options.traceEdges) {
        cellCoverage(band, pen, pen + edgeAdvance, cell);
        if (cell.all >= EDGE_MIN_COVERAGE) {
          glyph = edgeGlyph(cell);
          isFromSource = glyph === null && cell.all >= FILL_COVERAGE;
          if (isFromSource) glyph = ch;
        }
      }
      if (glyph === null) {
        line += ' ';
        pen += spaceAdvance;
        continue;
      }
      if (isFromSource) placed++;
      line += glyph;
      pen += advanceOf(glyph);
      if (glyph === ' ') continue;
      glyphCount++;
      if (glyphCount > options.limit) {
        isOverLimit = true;
        break;
      }
    }
    lines.push(line.trimEnd());
  }

  const trimmed = trimLayout(lines, bounds.x + left, bounds.y + top, metrics);
  return { ...trimmed, glyphCount, isOverLimit };
}

/**
 * Advances from the engine's glyph positions (`[x, y, advance, height,
 * offset]` each) for a probe whose lines are `|c|`, one per character: the
 * character's advance is the gap between the two bars, however many glyphs
 * it shapes into. Null when the probe did not lay out as expected.
 */
export function metricsFromProbe(positions: ArrayLike<number>, characters: readonly string[]): AsciiFillMetrics | null {
  const gaps: number[] = [];
  const tops: number[] = [];
  let lineY = NaN;
  let firstEnd = 0;
  let lastX = 0;
  for (let i = 0; i + 4 < positions.length; i += 5) {
    const x = positions[i] ?? 0;
    const y = positions[i + 1] ?? 0;
    if (y !== lineY) {
      if (!Number.isNaN(lineY)) gaps.push(lastX - firstEnd);
      lineY = y;
      tops.push(y);
      firstEnd = x + (positions[i + 2] ?? 0);
    }
    lastX = x;
  }
  if (!Number.isNaN(lineY)) gaps.push(lastX - firstEnd);
  if (gaps.length !== characters.length || gaps.length < 2) return null;
  const linePitch = (tops[1] ?? 0) - (tops[0] ?? 0);
  const advances = new Map<string, number>();
  characters.forEach((ch, index) => advances.set(ch, gaps[index] ?? 0));
  const spaceAdvance = advances.get(' ') ?? 0;
  if (!(spaceAdvance > 0) || !(linePitch > 0)) return null;
  return { advances, spaceAdvance, linePitch };
}
