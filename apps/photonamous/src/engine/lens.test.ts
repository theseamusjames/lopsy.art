import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE } from '@lopsy/photos-core/library/recipe';
import { docToSource } from './areas';
import { inverseRotation } from './crop';
import { applyAffine, lensKey, lensSettings, readLensDescription, type LensDescription, type LensSettings, type LensSettingsInput } from './lens';
import type { Framing } from './recipe-to-adjustments';

const PLANE = { radial: [1, -0.02, 0.004, 0], tangential: [0, 0] };

/** A lens as the engine describes one with a warp for each plane and a fall-off. */
const LENS = {
  centre: [3000.5, 2000.5],
  radius: 3606,
  axes: [1, 0, 0, 1],
  warp: [PLANE, { radial: [1, -0.021, 0.004, 0], tangential: [0.0001, 0] }, PLANE],
  falloff: { gain: [0.4, 0.1, 0, 0, 0], afterWarp: true },
  corrects: { distortion: true, fringes: true, falloff: true },
};

function lens(patch: Record<string, unknown> = {}): unknown {
  return JSON.parse(JSON.stringify({ ...LENS, ...patch }));
}

describe('readLensDescription', () => {
  it('reads every field', () => {
    expect(readLensDescription(lens())).toEqual(LENS);
  });

  it('reads a lens with only a warp, or only a fall-off', () => {
    const warpOnly = readLensDescription(lens({ falloff: null, corrects: { distortion: true, fringes: false, falloff: false } }));
    expect(warpOnly?.falloff).toBeNull();
    expect(warpOnly?.corrects).toEqual({ distortion: true, fringes: false, falloff: false });
    const falloffOnly = readLensDescription(lens({ warp: null, corrects: { distortion: false, fringes: false, falloff: true } }));
    expect(falloffOnly?.warp).toBeNull();
    expect(falloffOnly?.falloff).toEqual({ gain: [0.4, 0.1, 0, 0, 0], afterWarp: true });
    // An absent warp or fall-off reads as none.
    const withoutFalloff: Record<string, unknown> = { ...LENS, corrects: { distortion: true, fringes: false, falloff: false } };
    delete withoutFalloff.falloff;
    expect(readLensDescription(withoutFalloff)?.falloff).toBeNull();
  });

  it('is null for no lens, or one that is not an object', () => {
    for (const raw of [undefined, null, 0, 'lens', [], [LENS]]) expect(readLensDescription(raw)).toBeNull();
  });

  it('is null when the lens frame is malformed', () => {
    for (const patch of [
      { centre: [1] },
      { centre: [1, 'x'] },
      { centre: null },
      { radius: 0 },
      { radius: -2 },
      { radius: '3606' },
      { radius: null },
      { axes: [1, 0, 0] },
      { axes: [0, 0, 0, 0] },
      { axes: [1, 2, 2, 4] },
    ]) {
      expect(readLensDescription(lens(patch)), JSON.stringify(patch)).toBeNull();
    }
    // Not finite: JSON cannot carry these, an object can.
    expect(readLensDescription({ ...LENS, radius: Number.POSITIVE_INFINITY })).toBeNull();
    expect(readLensDescription({ ...LENS, centre: [Number.NaN, 0] })).toBeNull();
  });

  it('is null when the warp or the fall-off is malformed', () => {
    for (const patch of [
      { warp: [PLANE, PLANE] },
      { warp: [PLANE, PLANE, { radial: [1, 0, 0], tangential: [0, 0] }] },
      { warp: [PLANE, PLANE, { radial: [1, 0, 0, 0], tangential: [0] }] },
      { warp: [PLANE, PLANE, { radial: [1, 0, 0, 0] }] },
      { warp: [PLANE, PLANE, null] },
      { warp: PLANE },
      { falloff: { gain: [0.4, 0.1, 0, 0], afterWarp: true } },
      { falloff: { gain: [0.4, 0.1, 0, 0, 0] } },
      { falloff: { gain: [0.4, 0.1, 0, 0, 0], afterWarp: 'yes' } },
      { falloff: [0.4, 0.1, 0, 0, 0] },
    ]) {
      expect(readLensDescription(lens(patch)), JSON.stringify(patch)).toBeNull();
    }
  });

  it('is null when what it corrects is malformed, claimed without its data, or nothing', () => {
    for (const patch of [
      { corrects: null },
      { corrects: { distortion: true, fringes: true } },
      { corrects: { distortion: 1, fringes: true, falloff: true } },
      { warp: null, corrects: { distortion: true, fringes: false, falloff: true } },
      { warp: null, corrects: { distortion: false, fringes: true, falloff: true } },
      { falloff: null, corrects: { distortion: true, fringes: true, falloff: true } },
      { corrects: { distortion: false, fringes: false, falloff: false } },
    ]) {
      expect(readLensDescription(lens(patch)), JSON.stringify(patch)).toBeNull();
    }
  });

  it('copies what it reads', () => {
    const raw = lens() as { centre: number[] };
    const read = readLensDescription(raw);
    raw.centre[0] = 0;
    expect(read?.centre).toEqual([3000.5, 2000.5]);
  });
});

const FRAMINGS: Framing[] = [0, 90, 180, 270].flatMap((rotate) => [false, true].map((flipH) => ({ rotate: rotate as Framing['rotate'], flipH })));
/** The photo's own oriented size, and a working image of it whose two scales differ a little. */
const FULL = { width: 6000, height: 4000 };
const WORKING = { width: 1503, height: 1000 };
const DESCRIPTION = readLensDescription(lens()) as LensDescription;
const OFF = { profile: false, distortion: 0, vignetting: 0, fringes: 0 };

function input(patch: Partial<LensSettingsInput> = {}): LensSettingsInput {
  return {
    lens: { ...DEFAULT_RECIPE.lens, distortion: 20 },
    description: null,
    framing: { rotate: 0, flipH: false },
    angle: 0,
    source: WORKING,
    full: FULL,
    encoded: true,
    ...patch,
  };
}

function settings(patch: Partial<LensSettingsInput> = {}): LensSettings {
  const s = lensSettings(input(patch));
  if (!s) throw new Error('no settings');
  return s;
}

function toSource(s: LensSettings, x: number, y: number): readonly [number, number] {
  const m = s.toSource;
  const w = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
}

const POINTS = [
  [0, 0],
  [10.5, 3.25],
  [700, 420],
  [1503, 1000],
  [999.5, 1502.5],
] as const;

describe('lensSettings', () => {
  it('is null when there is nothing to do: no file correction in use and every slider at 0', () => {
    expect(lensSettings(input({ lens: OFF }))).toBeNull();
    expect(lensSettings(input({ lens: { ...OFF, profile: true } }))).toBeNull();
    // The file's lens with its corrections off.
    expect(lensSettings(input({ lens: OFF, description: DESCRIPTION }))).toBeNull();
    for (const slider of ['distortion', 'vignetting', 'fringes'] as const) {
      expect(lensSettings(input({ lens: { ...OFF, [slider]: -1 } }))?.[slider], slider).toBe(-1);
    }
    expect(lensSettings(input({ lens: { ...OFF, profile: true }, description: DESCRIPTION }))).not.toBeNull();
  });

  it('uses the file’s warp and fall-off only with the switch on, each where the file corrects with it', () => {
    const on = settings({ lens: { ...OFF, profile: true }, description: DESCRIPTION });
    expect(on.warp).toEqual(DESCRIPTION.warp);
    expect(on.falloff).toEqual(DESCRIPTION.falloff);
    const off = settings({ lens: { ...OFF, vignetting: 30 }, description: DESCRIPTION });
    expect([off.warp, off.falloff]).toEqual([null, null]);
    const falloffOnly = settings({ lens: { ...OFF, profile: true }, description: { ...DESCRIPTION, corrects: { distortion: false, fringes: false, falloff: true } } });
    expect([falloffOnly.warp, falloffOnly.falloff]).toEqual([null, DESCRIPTION.falloff]);
    const fringesOnly = settings({ lens: { ...OFF, profile: true }, description: { ...DESCRIPTION, corrects: { distortion: false, fringes: true, falloff: false } } });
    expect([fringesOnly.warp, fringesOnly.falloff]).toEqual([DESCRIPTION.warp, null]);
  });

  it('carries the sliders, clamped, and whether the layer is encoded', () => {
    const s = settings({ lens: { profile: true, distortion: 250, vignetting: -12, fringes: 7 }, encoded: false });
    expect([s.distortion, s.vignetting, s.fringes, s.encoded]).toEqual([100, -12, 7, false]);
    expect(settings({ lens: { profile: false, distortion: Number.NaN, vignetting: 5, fringes: 0 } }).distortion).toBe(0);
    expect(settings({ encoded: true }).encoded).toBe(true);
  });

  it('has exactly the fields the engine reads', () => {
    expect(Object.keys(JSON.parse(lensKey(settings())) as object).sort()).toEqual(
      ['distortion', 'encoded', 'falloff', 'fringes', 'fromLens', 'sourceSize', 'toLens', 'toSource', 'vignetting', 'warp'].sort(),
    );
    expect(lensKey(null)).toBe('');
    expect(lensKey(settings())).not.toBe(lensKey(settings({ angle: 1 })));
  });

  it('gives the framed image as the source size', () => {
    expect(settings().sourceSize).toEqual([1503, 1000]);
    expect(settings({ framing: { rotate: 90, flipH: false } }).sourceSize).toEqual([1000, 1503]);
    expect(settings({ framing: { rotate: 270, flipH: true } }).sourceSize).toEqual([1000, 1503]);
  });

  it('turns as straighten’s affine transform does, and is the identity at 0°', () => {
    expect(settings().toSource).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    for (const framing of [FRAMINGS[0]!, FRAMINGS[3]!]) {
      const s = settings({ framing, angle: -8.5 });
      const [w, h] = s.sourceSize;
      // compositeLayerTransformAffine(inverseRotation(angle), w/2, h/2, w/2, h/2): input = centre + M · (output − centre),
      // M column-major and in f32, as the engine is given it.
      const m = inverseRotation(-8.5);
      for (const [x, y] of POINTS) {
        const dx = x - w / 2;
        const dy = y - h / 2;
        const [sx, sy] = toSource(s, x, y);
        expect(sx).toBeCloseTo(w / 2 + m[0]! * dx + m[3]! * dy, 3);
        expect(sy).toBeCloseTo(h / 2 + m[1]! * dx + m[4]! * dy, 3);
      }
    }
  });

  it('has one convention with the areas: through T, the lens point is the source point areas.ts gives, for every framing', () => {
    // A lens frame at the image centre, given by the file and by the oriented frame.
    const atCentre = { ...DESCRIPTION, centre: [FULL.width / 2, FULL.height / 2] as const, radius: 2345 };
    for (const description of [atCentre, null]) {
      const radius = description ? description.radius : Math.hypot(FULL.width, FULL.height) / 2;
      for (const framing of FRAMINGS) {
        for (const angle of [0, 6.25, -30]) {
          const s = settings({ framing, angle, description });
          const frame = { framing, angle, sourceWidth: WORKING.width, sourceHeight: WORKING.height, cropX: 0, cropY: 0 };
          for (const [x, y] of POINTS) {
            const [fx, fy] = toSource(s, x, y);
            const [lx, ly] = applyAffine(s.toLens, fx, fy);
            const n = docToSource({ x, y }, frame);
            const where = `${JSON.stringify(framing)} ${angle}° (${x}, ${y})`;
            expect(lx, where).toBeCloseTo((n.x * FULL.width - FULL.width / 2) / radius, 9);
            expect(ly, where).toBeCloseTo((n.y * FULL.height - FULL.height / 2) / radius, 9);
          }
        }
      }
    }
  });

  it('measures from the file’s centre and radius on its axes, scaled to the photo’s own size on each axis', () => {
    const description = { ...DESCRIPTION, centre: [3100, 1900] as const, radius: 3000, axes: [0, 1, -1, 0] as const };
    const s = settings({ description });
    // Framed = oriented here: the working pixel scaled by 6000 / 1503 and 4000 / 1000.
    const [lx, ly] = applyAffine(s.toLens, 700, 420);
    const ox = (700 * 6000) / 1503 - 3100;
    const oy = (420 * 4000) / 1000 - 1900;
    expect(lx).toBeCloseTo(oy / 3000, 12);
    expect(ly).toBeCloseTo(-ox / 3000, 12);
    // The file's lens frame stays with its corrections off, so a manual slider means the same either way.
    expect(settings({ description, lens: { ...OFF, distortion: 20 } }).toLens).toEqual(settings({ description, lens: { ...OFF, profile: true, distortion: 20 } }).toLens);
  });

  it('measures from the oriented frame’s centre and half-diagonal without a file lens', () => {
    const s = settings();
    const [cx, cy] = applyAffine(s.toLens, WORKING.width / 2, WORKING.height / 2);
    expect(cx).toBeCloseTo(0, 12);
    expect(cy).toBeCloseTo(0, 12);
    const [rx, ry] = applyAffine(s.toLens, WORKING.width, WORKING.height);
    expect(Math.hypot(rx, ry)).toBeCloseTo(1, 12);
  });

  it('turns back from lens coordinates exactly as it turned into them', () => {
    const description = { ...DESCRIPTION, axes: [0.6, 0.8, -0.8, 0.6] as const };
    for (const framing of FRAMINGS) {
      const s = settings({ framing, description, angle: 3 });
      for (const [x, y] of POINTS) {
        const [lx, ly] = applyAffine(s.toLens, x, y);
        const [bx, by] = applyAffine(s.fromLens, lx, ly);
        expect(bx).toBeCloseTo(x, 9);
        expect(by).toBeCloseTo(y, 9);
      }
    }
  });

  it('is the photo’s own pixels at scale 1 for a tile', () => {
    const s = settings({ source: FULL, framing: { rotate: 90, flipH: false } });
    expect(s.sourceSize).toEqual([4000, 6000]);
    // The framed image's top-right corner is the oriented one's top-left (a quarter turn clockwise).
    const [lx, ly] = applyAffine(s.fromLens, ...applyAffine(s.toLens, 4000, 0));
    expect([lx, ly].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([4000, 0]);
    const radius = Math.hypot(6000, 4000) / 2;
    const corner = applyAffine(s.toLens, 4000, 0);
    expect(corner[0]).toBeCloseTo(-3000 / radius, 12);
    expect(corner[1]).toBeCloseTo(-2000 / radius, 12);
  });
});
