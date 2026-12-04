import { describe, expect, it } from 'vitest';
import { recipeFromPaths, type Recipe } from '@lopsy/photos-core/library/recipe';
import { loadEngineForTests } from './engine-for-tests';
import { editedSize } from './framing-geometry';
import {
  detailPointOf,
  geometryKey,
  layerLayout,
  ownAreaFrame,
  ownDocumentSize,
  ownDocumentSizeOf,
  ownGeometryOf,
  tileWindows,
  windowSizeOf,
  type LayoutInput,
} from './own-geometry';
import type { Tile } from './tile-plan';

// The frame geometry is the engine's (lopsy_core::frame_geometry): its module, loaded before the cases are built.
await loadEngineForTests();

const OWN = { width: 6000, height: 4000 };

/** A recipe with these framing leaves (`rotate`, `angle`, `crop`, `perspective.vertical`), the rest default. */
function recipe(framing: Readonly<Record<string, unknown>> = {}): Recipe {
  return recipeFromPaths(Object.fromEntries(Object.entries(framing).map(([leaf, value]) => [`framing.${leaf}`, value])));
}

function tile(x: number, y: number, width: number, height: number): Tile {
  const rect = { x, y, width, height };
  return { rect, kept: rect } as Tile;
}

describe('ownGeometryOf', () => {
  it('is the whole oriented photo with no framing', () => {
    const geometry = ownGeometryOf(OWN, recipe(), null, true);
    expect(geometry.framed).toEqual(OWN);
    expect(geometry.crop).toEqual({ x: 0, y: 0, ...OWN });
    expect(geometry.angle).toBe(0);
    expect(geometry.tilt).toBeNull();
    expect(geometry.lens).toBeNull();
    expect(windowSizeOf(geometry)).toBeUndefined();
  });

  it('crops as the Export dialog sizes it, turned, straightened and cropped', () => {
    for (const framing of [{ rotate: 90 }, { angle: 5 }, { crop: { x: 0.1, y: 0.2, width: 0.5, height: 0.6 } }, { rotate: 270, angle: -3, crop: { x: 0, y: 0, width: 0.5, height: 1 } }]) {
      const r = recipe(framing);
      const geometry = ownGeometryOf(OWN, r, null, true);
      expect(ownDocumentSize(geometry)).toEqual(editedSize(OWN.width, OWN.height, r.framing));
    }
  });

  it('turns the framed size a quarter with Rotate', () => {
    expect(ownGeometryOf(OWN, recipe({ rotate: 90 }), null, true).framed).toEqual({ width: 4000, height: 6000 });
  });

  it('takes the lens pass for a perspective, and then a tile reads the lens window', () => {
    const geometry = ownGeometryOf(OWN, recipe({ 'perspective.vertical': 40 }), null, true);
    expect(geometry.tilt).not.toBeNull();
    expect(geometry.lens).not.toBeNull();
    const windowSize = windowSizeOf(geometry);
    expect(windowSize).toBeDefined();
    const size = windowSize?.(1000, 1000);
    expect(size?.width).toBeGreaterThan(0);
    // Measured once per size.
    expect(windowSize?.(1000, 1000)).toBe(size);
    const windows = tileWindows(tile(0, 0, 1000, 1000), geometry);
    expect(windows.lensJson).not.toBeNull();
    // The window stays inside the framed image.
    expect(windows.window.x).toBeGreaterThanOrEqual(0);
    expect(windows.window.y).toBeGreaterThanOrEqual(0);
    expect(windows.window.x + windows.window.width).toBeLessThanOrEqual(geometry.framed.width);
    expect(windows.window.y + windows.window.height).toBeLessThanOrEqual(geometry.framed.height);
  });

  it('keys the geometry a detail tile holds by, and nothing without one', () => {
    const plain = geometryKey(ownGeometryOf(OWN, recipe(), null, true));
    expect(plain).not.toBe('');
    expect(geometryKey(ownGeometryOf(OWN, recipe(), null, true))).toBe(plain);
    expect(geometryKey(ownGeometryOf(OWN, recipe({ angle: 1 }), null, true))).not.toBe(plain);
    expect(geometryKey(ownGeometryOf(OWN, recipe({ crop: { x: 0, y: 0, width: 0.5, height: 1 } }), null, true))).not.toBe(plain);
    expect(geometryKey(null)).toBe('');
  });

  it('gives the areas the photo’s own frame: its oriented size and the crop’s corner', () => {
    const geometry = ownGeometryOf(OWN, recipe({ crop: { x: 0.5, y: 0.25, width: 0.5, height: 0.5 } }), null, true);
    expect(ownAreaFrame(geometry)).toEqual({ framing: geometry.framing, angle: 0, sourceWidth: 6000, sourceHeight: 4000, cropX: 3000, cropY: 1000 });
  });
});

describe('tileWindows', () => {
  it('reads a tile of an unturned photo from its own place in the crop', () => {
    const geometry = ownGeometryOf(OWN, recipe({ crop: { x: 0.5, y: 0.5, width: 0.5, height: 0.5 } }), null, true);
    const windows = tileWindows(tile(100, 200, 500, 400), geometry);
    expect(windows.target).toEqual({ x: 3100, y: 2200, width: 500, height: 400 });
    expect(windows.window).toEqual(windows.target);
    expect(windows.oriented).toEqual(windows.target);
    expect(windows.lensJson).toBeNull();
  });

  it('reads a straightened tile from a larger window round it', () => {
    const geometry = ownGeometryOf(OWN, recipe({ angle: 10 }), null, true);
    const windows = tileWindows(tile(1000, 1000, 500, 500), geometry);
    expect(windows.window.width).toBeGreaterThan(500);
    expect(windows.window.height).toBeGreaterThan(500);
  });

  it('reads a rotated photo’s window from the oriented frame, before Rotate', () => {
    const geometry = ownGeometryOf(OWN, recipe({ rotate: 90 }), null, true);
    const windows = tileWindows(tile(0, 0, 4000, 1000), geometry);
    // The top band of the upright picture is a band down one side of the oriented frame.
    expect(windows.oriented.width).toBe(1000);
    expect(windows.oriented.height).toBe(4000);
  });
});

describe('layerLayout', () => {
  const base: LayoutInput = { layerId: 'photo-1', source: { width: 3000, height: 2000 }, framing: { rotate: 0, flipH: false }, crop: null, isCropEditing: false, tilt: null, angle: 0, turnedRect: null };

  it('is the whole layer at the origin with no crop', () => {
    const layout = layerLayout(base);
    expect(layout.document).toEqual({ x: 0, y: 0, width: 3000, height: 2000 });
    expect(layout.layer).toEqual({ x: 0, y: 0, width: 3000, height: 2000 });
  });

  it('makes the crop the document, the layer offset so the crop’s corner is the origin', () => {
    const layout = layerLayout({ ...base, crop: { x: 0.5, y: 0.5, width: 0.5, height: 0.5 } });
    expect(layout.document).toEqual({ x: 1500, y: 1000, width: 1500, height: 1000 });
    expect(layout.layer).toEqual({ x: -1500, y: -1000, width: 3000, height: 2000 });
  });

  it('shows the whole framed image while the crop is edited', () => {
    const layout = layerLayout({ ...base, crop: { x: 0.5, y: 0.5, width: 0.5, height: 0.5 }, isCropEditing: true });
    expect(layout.document).toEqual({ x: 0, y: 0, width: 3000, height: 2000 });
  });

  it('places a turned layer where it grew to, and keys every change', () => {
    const turned = { x: -100, y: -80, width: 3200, height: 2160 };
    const layout = layerLayout({ ...base, angle: 3, turnedRect: turned });
    expect(layout.layer.width).toBe(3200);
    expect(layout.layer.x).toBe(turned.x - layout.document.x);
    expect(layout.document.width).toBeLessThan(3000);
    expect(layout.key).not.toBe(layerLayout(base).key);
    expect(layerLayout({ ...base, layerId: 'photo-2' }).key).not.toBe(layerLayout(base).key);
    expect(layerLayout(base).key).toBe(layerLayout({ ...base }).key);
  });

  it('frames a rotated layer', () => {
    expect(layerLayout({ ...base, framing: { rotate: 90, flipH: false } }).document).toEqual({ x: 0, y: 0, width: 2000, height: 3000 });
  });
});

describe('detailPointOf', () => {
  const held = { width: 4000, height: 3000 };
  const own = { width: 8000, height: 6000 };
  const rect = { x: 3000, y: 2000, width: 2000, height: 2000 };

  it('maps a held point to the tile’s pixel about the same centre', () => {
    expect(detailPointOf(2000, 1500, held, own, rect, 0.5)).toEqual({ x: 1000, y: 1000 });
    expect(detailPointOf(1500, 1000, held, own, rect, 0.5)).toEqual({ x: 0, y: 0 });
  });

  it('is null outside the tile', () => {
    expect(detailPointOf(0, 0, held, own, rect, 0.5)).toBeNull();
    expect(detailPointOf(2500, 1500, held, own, rect, 0.5)).toBeNull();
  });
});

describe('ownDocumentSizeOf', () => {
  it('is the document at full resolution', () => {
    expect(ownDocumentSizeOf({ width: 100, height: 50 }, { width: 200, height: 100 }, { width: 200, height: 100 }, 0, 1)).toEqual({ width: 100, height: 50 });
  });

  it('is the photo’s own framed size uncropped, and a crop scaled up from the held image', () => {
    expect(ownDocumentSizeOf({ width: 2000, height: 3000 }, { width: 2000, height: 3000 }, { width: 6001, height: 4001 }, 90, 0.5)).toEqual({ width: 4001, height: 6001 });
    expect(ownDocumentSizeOf({ width: 1000, height: 500 }, { width: 2000, height: 3000 }, { width: 6000, height: 4000 }, 90, 0.5)).toEqual({ width: 2000, height: 1000 });
  });
});
