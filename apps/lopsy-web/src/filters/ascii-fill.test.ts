import { describe, it, expect } from 'vitest';
import {
  PRINTABLE_ASCII,
  charactersToMeasure,
  edgeGlyph,
  fillCharacters,
  layoutAsciiFill,
  metricsFromProbe,
  regionBounds,
  type AsciiFillLayoutOptions,
  type AsciiFillMetrics,
  type AsciiFillRegion,
} from './ascii-fill';

const WIDTH = 120;
const HEIGHT = 96;

function region(isInside: (x: number, y: number) => boolean, width = WIDTH, height = HEIGHT): AsciiFillRegion {
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (isInside(x + 0.5, y + 0.5)) mask[y * width + x] = 255;
    }
  }
  return { mask, width, height };
}

const rect = (x: number, y: number, w: number, h: number) =>
  region((px, py) => px >= x && px < x + w && py >= y && py < y + h);

/** A monospace face: every character 6 px wide on lines 12 px apart. */
function mono(characters: string): AsciiFillMetrics {
  const advances = new Map<string, number>();
  for (const ch of charactersToMeasure(characters, true)) advances.set(ch, 6);
  return { advances, spaceAdvance: 6, linePitch: 12 };
}

function options(overrides: Partial<AsciiFillLayoutOptions> = {}): AsciiFillLayoutOptions {
  return { characters: 'AB', order: 'repeat', traceEdges: false, seed: 1, limit: 10_000, ...overrides };
}

function layout(r: AsciiFillRegion, overrides: Partial<AsciiFillLayoutOptions> = {}) {
  const opts = options(overrides);
  const bounds = regionBounds(r);
  if (!bounds) throw new Error('the test region is empty');
  const result = layoutAsciiFill(r, bounds, mono(opts.characters), opts);
  if (!result) throw new Error('nothing was laid out');
  return result;
}

describe('fillCharacters', () => {
  it('keeps the string in order, spaces included', () => {
    expect(fillCharacters('a b')).toEqual(['a', ' ', 'b']);
  });

  it('drops line breaks and control characters and reads other white space as a space', () => {
    expect(fillCharacters('a\n\tb c')).toEqual(['a', 'b', ' ', 'c']);
  });

  it('keeps characters outside the basic plane whole', () => {
    expect(fillCharacters('a\u{1F600}')).toEqual(['a', '\u{1F600}']);
  });

  it('is every printable ASCII character when nothing visible is left', () => {
    expect(fillCharacters('')).toEqual(PRINTABLE_ASCII);
    expect(fillCharacters('  \n ')).toEqual(PRINTABLE_ASCII);
  });

  it('counts 94 printable characters, from ! to ~, without the space', () => {
    expect(PRINTABLE_ASCII).toHaveLength(94);
    expect(PRINTABLE_ASCII[0]).toBe('!');
    expect(PRINTABLE_ASCII[PRINTABLE_ASCII.length - 1]).toBe('~');
    expect(PRINTABLE_ASCII).not.toContain(' ');
    expect(PRINTABLE_ASCII).toContain('#');
    expect(PRINTABLE_ASCII).toContain('a');
    expect(PRINTABLE_ASCII).toContain('7');
  });
});

describe('charactersToMeasure', () => {
  it('lists each character once, without the space', () => {
    expect(charactersToMeasure('abba a', false)).toEqual(['a', 'b']);
  });

  it('adds the edge glyphs when edges are traced', () => {
    expect(charactersToMeasure('a', true)).toEqual(['a', '|', '-', '_', '"', '/', '\\']);
  });
});

describe('regionBounds', () => {
  it('is the box around the inside pixels', () => {
    expect(regionBounds(rect(10, 20, 30, 40))).toEqual({ x: 10, y: 20, width: 30, height: 40 });
  });

  it('is null for an empty region', () => {
    expect(regionBounds(rect(0, 0, 0, 0))).toBeNull();
  });

  it('is the whole document for a region without a mask', () => {
    expect(regionBounds({ mask: null, width: 30, height: 20 })).toEqual({ x: 0, y: 0, width: 30, height: 20 });
    expect(regionBounds({ mask: null, width: 0, height: 20 })).toBeNull();
  });

  it('ignores pixels less than half covered', () => {
    const r = rect(10, 10, 4, 4);
    (r.mask as Uint8Array)[0] = 100;
    expect(regionBounds(r)).toEqual({ x: 10, y: 10, width: 4, height: 4 });
  });
});

describe('layoutAsciiFill', () => {
  it('fills a rectangle that holds whole cells with a full grid at its corner', () => {
    const result = layout(rect(12, 24, 36, 36));
    expect(result.lines).toEqual(['ABABAB', 'ABABAB', 'ABABAB']);
    expect(result).toMatchObject({ x: 12, y: 24, glyphCount: 18, isOverLimit: false });
  });

  it('centres the grid in a rectangle with room to spare', () => {
    const result = layout(rect(10, 20, 40, 30));
    expect(result.lines).toEqual(['ABABAB', 'ABABAB']);
    expect(result.x).toBe(12);
    expect(result.y).toBe(23);
  });

  it('repeat runs the string on from one row to the next', () => {
    const result = layout(rect(0, 0, 30, 24), { characters: 'ABC' });
    expect(result.lines).toEqual(['ABCAB', 'CABCA']);
  });

  it('tile restarts the string on every row', () => {
    const result = layout(rect(0, 0, 30, 24), { characters: 'ABC', order: 'tile' });
    expect(result.lines).toEqual(['ABCAB', 'ABCAB']);
  });

  it('tile keeps counting across a gap, repeat does not', () => {
    const twoBars = region((x, y) => y < 12 && (x < 12 || (x >= 24 && x < 36)));
    expect(layout(twoBars, { characters: 'ABCDEF', order: 'tile' }).lines).toEqual(['AB  EF']);
    expect(layout(twoBars, { characters: 'ABCDEF', order: 'repeat' }).lines).toEqual(['AB  CD']);
  });

  it('random draws only from the string, and one seed gives one fill', () => {
    const r = rect(0, 0, 120, 96);
    const first = layout(r, { characters: 'xyz', order: 'random', seed: 7 });
    expect(first.lines.join('')).toMatch(/^[xyz]+$/);
    expect(new Set(first.lines.join(''))).toEqual(new Set(['x', 'y', 'z']));
    expect(layout(r, { characters: 'xyz', order: 'random', seed: 7 }).lines).toEqual(first.lines);
    expect(layout(r, { characters: 'xyz', order: 'random', seed: 8 }).lines).not.toEqual(first.lines);
  });

  it('follows a round shape: rows narrow towards the top and bottom and stay symmetric', () => {
    const disc = region((x, y) => Math.hypot(x - 60, y - 48) < 40);
    const result = layout(disc, { characters: 'A' });
    const widths = result.lines.map((line) => line.trim().length);
    const widest = Math.max(...widths);
    expect(widths[0]).toBeLessThan(widest);
    expect(widths[widths.length - 1]).toBeLessThan(widest);
    expect(widths).toEqual([...widths].reverse());
    for (const line of result.lines) {
      const indent = line.length - line.trimStart().length;
      const cells = Math.round(80 / 6);
      expect(Math.abs(cells - indent - line.length)).toBeLessThanOrEqual(1);
    }
  });

  it('leaves a hole empty', () => {
    const ring = region((x, y) => x < 60 && y < 36 && !(x >= 18 && x < 42 && y >= 12 && y < 24));
    const result = layout(ring, { characters: 'A' });
    expect(result.lines).toEqual(['AAAAAAAAAA', 'AAA    AAA', 'AAAAAAAAAA']);
  });

  it('skips rows the region does not reach and starts at the first row with a character', () => {
    const twoBlocks = region((x, y) => x < 24 && (y < 12 || (y >= 36 && y < 48)));
    const result = layout(twoBlocks, { characters: 'A' });
    expect(result.lines).toEqual(['AAAA', '', '', 'AAAA']);
    expect(result.y).toBe(0);
  });

  it('takes the common indent out of the lines and moves the origin by it', () => {
    const triangle = region((x, y) => y < 36 && x >= 60 - y && x < 60 + y);
    const result = layout(triangle, { characters: 'A' });
    expect(result.lines.some((line) => !line.startsWith(' '))).toBe(true);
    const widest = result.lines[result.lines.length - 1]!;
    expect(widest.startsWith(' ')).toBe(false);
    expect(result.x).toBeGreaterThanOrEqual(24);
  });

  it('lays out one centred row in a region shorter than a line', () => {
    const result = layout(rect(0, 0, 24, 8), { characters: 'A' });
    expect(result.lines).toEqual(['AAAA']);
    expect(result.y).toBe(-2);
  });

  it('places nothing in a region too thin for half a cell', () => {
    const result = layout(rect(0, 0, 24, 3), { characters: 'A' });
    expect(result.lines).toEqual([]);
    expect(result.glyphCount).toBe(0);
  });

  it('places spaces from the string as blank cells and does not count them', () => {
    const result = layout(rect(0, 0, 36, 12), { characters: 'A ' });
    expect(result.lines).toEqual(['A A A']);
    expect(result.glyphCount).toBe(3);
  });

  it('packs a proportional face by each character\'s advance', () => {
    const r = rect(0, 0, 40, 12);
    const bounds = regionBounds(r)!;
    const metrics: AsciiFillMetrics = { advances: new Map([['i', 4], ['W', 12]]), spaceAdvance: 4, linePitch: 12 };
    const result = layoutAsciiFill(r, bounds, metrics, options({ characters: 'iW' }));
    expect(result?.lines).toEqual(['iWiWi']);
  });

  it('stops once it passes the limit', () => {
    const result = layout(rect(0, 0, 120, 96), { limit: 25 });
    expect(result.isOverLimit).toBe(true);
    expect(result.glyphCount).toBe(26);
  });

  it('fills the whole document when the region has no mask', () => {
    const whole: AsciiFillRegion = { mask: null, width: 36, height: 24 };
    const result = layoutAsciiFill(whole, regionBounds(whole)!, mono('A'), options({ characters: 'A' }));
    expect(result?.lines).toEqual(['AAAAAA', 'AAAAAA']);
    expect(result).toMatchObject({ x: 0, y: 0 });
  });

  it('with an empty string, random draws from every printable ASCII character', () => {
    const r = rect(0, 0, 120, 96);
    const metrics = mono(PRINTABLE_ASCII.join(''));
    const result = layoutAsciiFill(r, regionBounds(r)!, metrics, options({ characters: '', order: 'random', seed: 3 }));
    const drawn = new Set(result?.lines.join(''));
    expect(drawn.size).toBeGreaterThan(40);
    for (const ch of drawn) expect(PRINTABLE_ASCII).toContain(ch);
    expect([...drawn].some((ch) => /[^A-Za-z0-9]/.test(ch))).toBe(true);
  });

  it('with an empty string, repeat runs through the ASCII characters in order', () => {
    const r = rect(0, 0, 60, 12);
    const result = layoutAsciiFill(r, regionBounds(r)!, mono(PRINTABLE_ASCII.join('')), options({ characters: '' }));
    expect(result?.lines).toEqual(['!"#$%&\'()*']);
  });

  it('is null without usable metrics', () => {
    const r = rect(0, 0, 60, 60);
    const bounds = regionBounds(r)!;
    expect(layoutAsciiFill(r, bounds, { ...mono('A'), spaceAdvance: 0 }, options())).toBeNull();
    expect(layoutAsciiFill(r, bounds, { ...mono('A'), linePitch: 0 }, options())).toBeNull();
  });

  describe('with traced edges', () => {
    it('covers the bounds, so a level edge is drawn in the row it cuts through', () => {
      const result = layout(rect(0, 6, 36, 30), { characters: 'A', traceEdges: true });
      expect(result.lines).toEqual(['"'.repeat(6), 'AAAAAA', '______']);
      expect(result.y).toBe(3);
    });

    it('draws an upright edge with bars', () => {
      const result = layout(rect(3, 0, 33, 24), { characters: 'A', traceEdges: true });
      expect(result.lines).toEqual(['|AAAA|', '|AAAA|']);
    });

    it('draws the slopes of a diamond with slashes that lean with them', () => {
      const diamond = region((x, y) => Math.abs(x - 60) / 24 + Math.abs(y - 48) / 48 < 1);
      const result = layout(diamond, { characters: 'A', traceEdges: true });
      const half = Math.floor(result.lines.length / 2);
      const upper = result.lines.slice(0, half - 1).join('\n');
      const lower = result.lines.slice(half + 1).join('\n');
      expect(upper).toMatch(/\/A*\\/);
      expect(lower).toMatch(/\\A*\//);
    });

    it('steps a shallow slope with level edges at rising heights', () => {
      const wedge = region((x, y) => y < 12 && y > 12 - x / 5, 60, 12);
      const result = layout(wedge, { characters: 'A', traceEdges: true });
      expect(result.lines[0]).toMatch(/^_+-+"+A*\|?$/);
    });

    it('leaves a rectangle of whole cells without an outline', () => {
      const result = layout(rect(12, 24, 36, 24), { characters: 'A', traceEdges: true });
      expect(result.lines).toEqual(['AAAAAA', 'AAAAAA']);
    });

    it('fills an evenly half-covered area instead of drawing edges through it', () => {
      const soft = region(() => true);
      (soft.mask as Uint8Array).fill(160);
      const result = layout(soft, { characters: 'A', traceEdges: true });
      expect(result.lines.join('')).toMatch(/^A+$/);
    });
  });
});

describe('edgeGlyph', () => {
  const cell = (left: number, right: number, top: number, bottom: number) =>
    ({ all: (left + right) / 2, left, right, top, bottom });

  it('is a bar where the coverage changes from side to side', () => {
    expect(edgeGlyph(cell(1, 0, 0.5, 0.5))).toBe('|');
    expect(edgeGlyph(cell(0, 1, 0.5, 0.5))).toBe('|');
  });

  it('puts a level edge at its height in the cell', () => {
    expect(edgeGlyph({ all: 0.2, left: 0.2, right: 0.2, top: 0, bottom: 0.4 })).toBe('_');
    expect(edgeGlyph({ all: 0.5, left: 0.5, right: 0.5, top: 0, bottom: 1 })).toBe('-');
    expect(edgeGlyph({ all: 0.8, left: 0.8, right: 0.8, top: 0.6, bottom: 1 })).toBe('"');
    expect(edgeGlyph({ all: 0.2, left: 0.2, right: 0.2, top: 0.4, bottom: 0 })).toBe('"');
    expect(edgeGlyph({ all: 0.8, left: 0.8, right: 0.8, top: 1, bottom: 0.6 })).toBe('_');
  });

  it('leans a slash the way the edge runs', () => {
    expect(edgeGlyph({ all: 0.5, left: 0.2, right: 0.8, top: 0.2, bottom: 0.8 })).toBe('/');
    expect(edgeGlyph({ all: 0.5, left: 0.8, right: 0.2, top: 0.8, bottom: 0.2 })).toBe('/');
    expect(edgeGlyph({ all: 0.5, left: 0.8, right: 0.2, top: 0.2, bottom: 0.8 })).toBe('\\');
    expect(edgeGlyph({ all: 0.5, left: 0.2, right: 0.8, top: 0.8, bottom: 0.2 })).toBe('\\');
  });

  it('is null where the coverage is even', () => {
    expect(edgeGlyph(cell(0.6, 0.6, 0.6, 0.6))).toBeNull();
  });
});

describe('metricsFromProbe', () => {
  /** Glyph tuples `[x, y, advance, height, offset]` for probe lines `|c|`, a bar 5 px wide. */
  function probe(advances: readonly (readonly number[])[], pitch = 24): number[] {
    const out: number[] = [];
    advances.forEach((glyphs, line) => {
      let x = 0;
      for (const advance of [5, ...glyphs, 5]) {
        out.push(x, line * pitch, advance, pitch, 0);
        x += advance;
      }
    });
    return out;
  }

  it('reads each character\'s advance as the gap between its line\'s bars', () => {
    const metrics = metricsFromProbe(probe([[6], [12], [9]]), [' ', 'A', 'b']);
    expect(metrics?.spaceAdvance).toBe(6);
    expect(metrics?.linePitch).toBe(24);
    expect(metrics?.advances.get('A')).toBe(12);
    expect(metrics?.advances.get('b')).toBe(9);
  });

  it('sums a character that shapes into several glyphs', () => {
    const metrics = metricsFromProbe(probe([[6], [7, 4]]), [' ', 'x']);
    expect(metrics?.advances.get('x')).toBe(11);
  });

  it('is null when the probe did not lay out one line per character', () => {
    expect(metricsFromProbe(probe([[6], [12]]), [' ', 'A', 'b'])).toBeNull();
    expect(metricsFromProbe([], [' ', 'A'])).toBeNull();
  });

  it('is null when the space has no width', () => {
    expect(metricsFromProbe(probe([[0], [12]]), [' ', 'A'])).toBeNull();
  });
});
