import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE } from '@lopsy/photos-core/library/recipe';
import { docToSource } from './areas';
import { photoInverseRotation } from '@lopsy/engine-web/pkg/lopsy_wasm';
import { applyAffine, invertAffine, lensKey, lensSettings, lensDataInUse, lensDataState, readLensDescription, unframeAffine, type LensCall, type LensDescription, type LensSettings, type LensSettingsInput } from './lens';
import { applyHomography, geometryFromSource, geometryToSource, tiltOf } from './perspective';
import type { Framing } from './recipe-to-adjustments';
import { loadEngineForTests } from './engine-for-tests';

// The frame geometry is the engine's (lopsy_core::frame_geometry): its module, loaded before the cases are built.
await loadEngineForTests();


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
    expect(readLensDescription(lens())).toEqual({ ...LENS, gainMap: null, curves: null, opening: null });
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

/** A gain map as the engine describes one: 5 × 4 points over the 6000 × 4000 frame, its gains rising from the first point. */
const MAP = {
  cols: 5,
  rows: 4,
  origin: [37.5, 21.25],
  spacing: [1490, 1320],
  afterWarp: false,
  gains: Array.from({ length: 5 * 4 * 3 }, (_, i) => 1 + i / 64),
};
/** A lens whose only correction is its gain map. */
const MAP_ONLY = { ...LENS, warp: null, falloff: null, gainMap: MAP, corrects: { distortion: false, fringes: false, falloff: true } };

describe('readLensDescription: the gain map', () => {
  it('reads a gain map, its gains as one Float32Array', () => {
    const read = readLensDescription(lens({ gainMap: MAP }));
    expect(read?.gainMap).toEqual({ ...MAP, gains: new Float32Array(MAP.gains) });
    expect(read?.gainMap?.gains).toBeInstanceOf(Float32Array);
    expect(read?.warp).toEqual(LENS.warp);
    expect(read?.falloff).toEqual(LENS.falloff);
    // Copied: the description's array is not the JSON's.
    const raw = lens({ gainMap: MAP }) as { gainMap: { gains: number[] } };
    const copy = readLensDescription(raw);
    raw.gainMap.gains[0] = 7;
    expect(copy?.gainMap?.gains[0]).toBe(1);
  });

  it('reads no gain map as none, the key absent or null', () => {
    expect(readLensDescription(lens())?.gainMap).toBeNull();
    expect(readLensDescription(lens({ gainMap: null }))?.gainMap).toBeNull();
  });

  it('reads a lens whose only correction is a gain map', () => {
    const read = readLensDescription(JSON.parse(JSON.stringify(MAP_ONLY)));
    expect(read).not.toBeNull();
    expect([read?.warp, read?.falloff]).toEqual([null, null]);
    expect(read?.gainMap?.gains.length).toBe(60);
    expect(read?.corrects).toEqual({ distortion: false, fringes: false, falloff: true });
  });

  const MALFORMED: Record<string, unknown>[] = [
    { cols: 0 },
    { cols: 1.5 },
    { cols: '5' },
    { cols: 1025 },
    { rows: -4 },
    { rows: null },
    { cols: 1024, rows: 257, gains: [] },
    { origin: [1] },
    { origin: [1, 'x'] },
    { origin: null },
    { spacing: [0, 1320] },
    { spacing: [1490, -1] },
    { spacing: [1490] },
    { afterWarp: 'no' },
    { afterWarp: undefined },
    { gains: MAP.gains.slice(1) },
    { gains: [...MAP.gains, 1] },
    { gains: [-0.5, ...MAP.gains.slice(1)] },
    { gains: ['1', ...MAP.gains.slice(1)] },
    { gains: [null, ...MAP.gains.slice(1)] },
    // Finite as a double, not as a 32-bit float.
    { gains: [1e39, ...MAP.gains.slice(1)] },
    { gains: 'gains' },
  ];

  it('leaves a malformed map out and keeps the rest of the lens', () => {
    const expected = readLensDescription(lens());
    for (const patch of MALFORMED) {
      expect(readLensDescription(lens({ gainMap: { ...MAP, ...patch } })), JSON.stringify(patch)).toEqual(expected);
    }
    for (const gainMap of ['map', [MAP], 3]) expect(readLensDescription(lens({ gainMap }))).toEqual(expected);
    // Not finite: JSON cannot carry these, an object can.
    expect(readLensDescription({ ...LENS, gainMap: { ...MAP, origin: [Number.POSITIVE_INFINITY, 0] } })).toEqual(expected);
    expect(readLensDescription({ ...LENS, gainMap: { ...MAP, gains: [Number.NaN, ...MAP.gains.slice(1)] } })).toEqual(expected);
    // The most points the engine takes are read.
    const largest = { ...MAP, cols: 512, rows: 512, gains: new Array<number>(512 * 512 * 3).fill(1) };
    expect(readLensDescription(lens({ gainMap: largest }))?.gainMap?.cols).toBe(512);
  });

  it('says no fall-off when a malformed map was its only data, and is null when that was all it corrected', () => {
    const withWarp = readLensDescription(lens({ falloff: null, gainMap: { ...MAP, cols: 0 } }));
    expect(withWarp?.warp).toEqual(LENS.warp);
    expect(withWarp?.gainMap).toBeNull();
    expect(withWarp?.corrects).toEqual({ distortion: true, fringes: true, falloff: false });
    expect(readLensDescription({ ...MAP_ONLY, gainMap: { ...MAP, spacing: [0, 0] } })).toBeNull();
    // Fall-off claimed with neither a fall-off nor a map at all is still the file's error.
    expect(readLensDescription(lens({ falloff: null }))).toBeNull();
  });
});

/** A curve of the engine's 64 samples, rising a little from 1. */
const CURVE = Array.from({ length: 64 }, (_, i) => 1 + i / 1000);
const GAIN_CURVE = Array.from({ length: 64 }, (_, i) => 1 + i / 50);
/** Radial curves as the engine describes them: a warp curve for each plane and a gain curve. */
const CURVES = { step: 0.025, warp: [CURVE, CURVE.map((v) => v + 0.001), CURVE], gain: GAIN_CURVE };
/** A lens whose only corrections are its curves. */
const CURVES_ONLY = { ...LENS, warp: null, falloff: null, curves: CURVES, corrects: { distortion: true, fringes: true, falloff: true } };

describe('readLensDescription: the curves', () => {
  it('reads the curves, as copies', () => {
    const raw = lens({ curves: CURVES }) as { curves: { warp: number[][]; gain: number[] } };
    const read = readLensDescription(raw);
    expect(read?.curves).toEqual(CURVES);
    expect(read?.warp).toEqual(LENS.warp);
    raw.curves.warp[0]![0] = 7;
    raw.curves.gain[0] = 7;
    expect([read?.curves?.warp?.[0]?.[0], read?.curves?.gain?.[0]]).toEqual([1, 1]);
  });

  it('reads no curves as none: the key absent or null, or both curves null', () => {
    expect(readLensDescription(lens())?.curves).toBeNull();
    expect(readLensDescription(lens({ curves: null }))?.curves).toBeNull();
    expect(readLensDescription(lens({ curves: { step: 0.025, warp: null, gain: null } }))).toEqual(readLensDescription(lens()));
    // With nothing else, that leaves a lens that corrects with no data.
    expect(readLensDescription(lens({ ...CURVES_ONLY, curves: { step: 0.025, warp: null, gain: null } }))).toBeNull();
  });

  it('reads one curve alone, the other null', () => {
    expect(readLensDescription(lens({ curves: { ...CURVES, gain: null } }))?.curves).toEqual({ ...CURVES, gain: null });
    expect(readLensDescription(lens({ curves: { ...CURVES, warp: null } }))?.curves).toEqual({ ...CURVES, warp: null });
  });

  it('is a usable lens when the curves are its only corrections', () => {
    const read = readLensDescription(lens(CURVES_ONLY));
    expect(read).not.toBeNull();
    expect([read?.warp, read?.falloff, read?.gainMap]).toEqual([null, null, null]);
    expect(read?.curves).toEqual(CURVES);
    expect(read?.corrects).toEqual({ distortion: true, fringes: true, falloff: true });
    // A correction claimed whose curve is missing is still the file's error.
    expect(readLensDescription(lens({ ...CURVES_ONLY, curves: { ...CURVES, warp: null } }))).toBeNull();
    expect(readLensDescription(lens({ ...CURVES_ONLY, curves: { ...CURVES, gain: null } }))).toBeNull();
    expect(readLensDescription(lens({ ...CURVES_ONLY, curves: { ...CURVES, gain: null }, corrects: { distortion: true, fringes: false, falloff: false } }))).not.toBeNull();
  });

  it('is null when the curves are malformed', () => {
    for (const patch of [
      { step: 0 },
      { step: -0.025 },
      { step: '0.025' },
      { step: null },
      { step: undefined },
      { warp: [CURVE, CURVE] },
      { warp: [CURVE, CURVE, CURVE, CURVE] },
      { warp: [CURVE, CURVE, null] },
      { warp: [CURVE, CURVE, CURVE.slice(1)] },
      { warp: [CURVE, CURVE, [...CURVE, 1]] },
      { warp: [CURVE, CURVE, [0, ...CURVE.slice(1)]] },
      { warp: [CURVE, CURVE, [-1, ...CURVE.slice(1)]] },
      { warp: [CURVE, CURVE, ['1', ...CURVE.slice(1)]] },
      { warp: CURVE },
      { warp: 'warp' },
      { gain: GAIN_CURVE.slice(1) },
      { gain: [0, ...GAIN_CURVE.slice(1)] },
      { gain: [null, ...GAIN_CURVE.slice(1)] },
      { gain: [GAIN_CURVE] },
      { gain: 2 },
    ]) {
      expect(readLensDescription(lens({ curves: { ...CURVES, ...patch } })), JSON.stringify(patch)).toBeNull();
    }
    for (const curves of ['curves', [CURVES], 3]) expect(readLensDescription(lens({ curves }))).toBeNull();
    // Not finite: JSON cannot carry these, an object can.
    expect(readLensDescription({ ...LENS, curves: { ...CURVES, step: Number.POSITIVE_INFINITY } })).toBeNull();
    expect(readLensDescription({ ...LENS, curves: { ...CURVES, gain: [Number.NaN, ...GAIN_CURVE.slice(1)] } })).toBeNull();
    expect(readLensDescription({ ...LENS, curves: { ...CURVES, warp: [CURVE, CURVE, [Number.POSITIVE_INFINITY, ...CURVE.slice(1)]] } })).toBeNull();
  });
});

const FRAMINGS: Framing[] =[0, 90, 180, 270].flatMap((rotate) => [false, true].map((flipH) => ({ rotate: rotate as Framing['rotate'], flipH })));
/** The photo's own oriented size, and a working image of it whose two scales differ a little. */
const FULL = { width: 6000, height: 4000 };
const WORKING = { width: 1503, height: 1000 };
const DESCRIPTION = readLensDescription(lens()) as LensDescription;
const OFF = { profile: false, distortion: 0, vignetting: 0, fringes: 0 };
const NOTHING = { distortion: false, fringes: false, falloff: false };

function input(patch: Partial<LensSettingsInput> = {}): LensSettingsInput {
  return {
    lens: { ...DEFAULT_RECIPE.lens, distortion: 20 },
    description: null,
    framing: { rotate: 0, flipH: false },
    angle: 0,
    tilt: null,
    source: WORKING,
    full: FULL,
    encoded: true,
    ...patch,
  };
}

function call(patch: Partial<LensSettingsInput> = {}): LensCall {
  const c = lensSettings(input(patch));
  if (!c) throw new Error('no settings');
  return c;
}

function settings(patch: Partial<LensSettingsInput> = {}): LensSettings {
  return call(patch).settings;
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

/** The framed position of an oriented one (`source` its size): turned clockwise by `rotate`, then mirrored. */
function frame(x: number, y: number, framing: Framing, source: { width: number; height: number }): readonly [number, number] {
  let [px, py, w, h] = [x, y, source.width, source.height];
  for (let turns = framing.rotate / 90; turns > 0; turns--) [px, py, w, h] = [h - py, px, h, w];
  return framing.flipH ? [w - px, py] : [px, py];
}

/** Two 32-bit FNV-1a sums of the text's UTF-16 units, with different seeds, as hex: a check, not a cryptographic hash. */
function digest(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 13);
  }
  return `${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}`;
}

describe('lensSettings', () => {
  it('is null when there is nothing to do: no file correction in use and every slider at 0', () => {
    expect(lensSettings(input({ lens: OFF }))).toBeNull();
    expect(lensSettings(input({ lens: { ...OFF, profile: true } }))).toBeNull();
    // The file's lens with its corrections off.
    expect(lensSettings(input({ lens: OFF, description: DESCRIPTION }))).toBeNull();
    for (const slider of ['distortion', 'vignetting', 'fringes'] as const) {
      expect(lensSettings(input({ lens: { ...OFF, [slider]: -1 } }))?.settings[slider], slider).toBe(-1);
    }
    expect(lensSettings(input({ lens: { ...OFF, profile: true }, description: DESCRIPTION }))).not.toBeNull();
  });

  it('uses all of the file’s corrections while the switch is unset, unless the file says what it opens with', () => {
    const unset = { ...OFF, profile: null };
    const on = { ...OFF, profile: true };
    const opensOff: LensDescription = { ...DESCRIPTION, opening: { corrects: NOTHING, curves: null } };
    expect(lensSettings(input({ lens: unset, description: DESCRIPTION }))).toEqual(lensSettings(input({ lens: on, description: DESCRIPTION })));
    expect(lensSettings(input({ lens: unset, description: opensOff }))).toBeNull();
    expect(lensSettings(input({ lens: on, description: opensOff }))).toEqual(lensSettings(input({ lens: on, description: DESCRIPTION })));
    expect(lensSettings(input({ lens: OFF, description: DESCRIPTION }))).toBeNull();
  });

  it('opens a photo with the corrections its camera had on, by their own curves', () => {
    const unset = { ...OFF, profile: null };
    const both = { distortion: true, fringes: true, falloff: false };
    const fringes = { distortion: false, fringes: true, falloff: false };
    const whole = { step: 0.025, warp: CURVES.warp, gain: null };
    const part = { step: 0.025, warp: [CURVE.map(() => 1.0005), CURVE.map(() => 1), CURVE.map(() => 0.9995)], gain: null };
    const read = readLensDescription(lens({ warp: null, falloff: null, curves: whole, corrects: both, opening: { corrects: fringes, curves: part } }));
    expect(read?.opening).toEqual({ corrects: fringes, curves: part });
    if (!read) throw new Error('not read');
    // Unset: the camera's fringes alone. On: all of it. Off: none.
    expect(settings({ lens: unset, description: read }).curves).toEqual(part);
    expect(settings({ lens: { ...OFF, profile: true }, description: read }).curves).toEqual(whole);
    expect(lensSettings(input({ lens: OFF, description: read }))).toBeNull();
    expect(lensDataInUse(null, read)).toEqual({ corrects: fringes, curves: part });
    expect(lensDataInUse(true, read)).toEqual({ corrects: both, curves: whole });
    expect(lensDataInUse(false, read)).toEqual({ corrects: NOTHING, curves: null });
    expect(lensDataInUse(null, null)).toEqual({ corrects: NOTHING, curves: null });
    // The picture's key follows what is in use.
    expect(lensKey(lensSettings(input({ lens: unset, description: read })))).not.toBe(lensKey(lensSettings(input({ lens: { ...OFF, profile: true }, description: read }))));
  });

  it('reads what a photo opens with defensively', () => {
    const both = { distortion: true, fringes: true, falloff: false };
    const fringes = { distortion: false, fringes: true, falloff: false };
    const whole = { step: 0.025, warp: CURVES.warp, gain: null };
    const curved = (opening: unknown) => readLensDescription(lens({ warp: null, falloff: null, curves: whole, corrects: both, opening }));
    // Absent, null, or all the file offers: the photo opens with all of it.
    for (const opening of [undefined, null, { corrects: both, curves: whole }]) expect(curved(opening)?.opening, JSON.stringify(opening)).toBeNull();
    // Nothing in use needs no curves, and keeps none.
    expect(curved({ corrects: NOTHING })?.opening).toEqual({ corrects: NOTHING, curves: null });
    expect(curved({ corrects: NOTHING, curves: whole })?.opening).toEqual({ corrects: NOTHING, curves: null });
    // Malformed, a correction the file does not offer, or part of the data without curves for it: no lens at all.
    for (const opening of [3, 'fringes', [], { corrects: 'fringes' }, { corrects: fringes }, { corrects: fringes, curves: { ...whole, warp: null } }, { corrects: fringes, curves: { ...whole, step: 0 } }, { corrects: { ...fringes, falloff: true }, curves: whole }]) {
      expect(curved(opening), JSON.stringify(opening)).toBeNull();
    }
    // A warp that is not a curve cannot be taken apart: such a file opens with all of it or none.
    expect(readLensDescription(lens({ opening: { corrects: { distortion: true, fringes: false, falloff: false }, curves: whole } }))).toBeNull();
    expect(readLensDescription(lens({ opening: { corrects: NOTHING } }))?.opening).toEqual({ corrects: NOTHING, curves: null });
  });

  it('says how the switch reads', () => {
    const both = { distortion: true, fringes: true, falloff: false };
    const fringes = { distortion: false, fringes: true, falloff: false };
    // Set, the recipe's value whatever the photo.
    expect([lensDataState(true, both, NOTHING), lensDataState(false, both, both), lensDataState(true, null, null), lensDataState(false, undefined, undefined)]).toEqual(['on', 'off', 'on', 'off']);
    // Unset, what the photo opens with.
    expect([lensDataState(null, both, both), lensDataState(null, both, fringes), lensDataState(null, both, NOTHING)]).toEqual(['on', 'part', 'off']);
    // A correction the file does not offer does not count.
    expect(lensDataState(null, fringes, fringes)).toBe('on');
    expect(lensDataState(null, fringes, { distortion: true, fringes: false, falloff: false })).toBe('off');
    // Not read yet, or no lens data: on, as the recipe's default reads.
    expect([lensDataState(null, undefined, undefined), lensDataState(null, null, null)]).toEqual(['on', 'on']);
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
    expect(Object.keys(JSON.parse(lensKey(call())) as object).sort()).toEqual(
      ['distortion', 'encoded', 'falloff', 'fringes', 'fromLens', 'sourceSize', 'toLens', 'toSource', 'vignetting', 'warp'].sort(),
    );
    expect(lensKey(null)).toBe('');
    expect(lensKey(call())).not.toBe(lensKey(call({ angle: 1 })));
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
      // The photo module's affine turn (frame_geometry::inverse_rotation(angle) about w/2, h/2): input = centre + M · (output − centre),
      // M column-major and in f32, as the engine is given it.
      const m = photoInverseRotation(-8.5);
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

  it('passes the gain map, its grid and its gains, only with the switch on', () => {
    const description = readLensDescription(JSON.parse(JSON.stringify(MAP_ONLY))) as LensDescription;
    const on = call({ lens: { ...OFF, profile: true }, description });
    expect(on.settings.gainMap?.size).toEqual([5, 4]);
    expect(on.settings.gainMap?.afterWarp).toBe(false);
    expect([on.settings.warp, on.settings.falloff, on.settings.distortion, on.settings.vignetting, on.settings.fringes]).toEqual([null, null, 0, 0, 0]);
    // The description's own array, the same one every call.
    expect(on.gains).toBe(description.gainMap?.gains);
    expect(call({ lens: { ...OFF, profile: true }, description, angle: 4 }).gains).toBe(on.gains);
    // The gains are not in the JSON; the grid is.
    expect(Object.keys(JSON.parse(lensKey(on)) as object)).toContain('gainMap');
    expect(lensKey(on)).not.toContain('gains');
    // The switch off: nothing to do without a slider, and no map with one.
    expect(lensSettings(input({ lens: OFF, description }))).toBeNull();
    const off = call({ lens: { ...OFF, vignetting: 20 }, description });
    expect(off.gains).toBeUndefined();
    expect('gainMap' in off.settings).toBe(false);
    expect(Object.keys(JSON.parse(lensKey(off)) as object)).not.toContain('gainMap');
    const afterWarp = readLensDescription(JSON.parse(JSON.stringify({ ...MAP_ONLY, gainMap: { ...MAP, afterWarp: true } }))) as LensDescription;
    expect(settings({ lens: { ...OFF, profile: true }, description: afterWarp }).gainMap?.afterWarp).toBe(true);
  });

  it('serialises the settings of a photo without a map exactly as before gain maps, field for field and in order', () => {
    const before = ['toSource', 'toLens', 'fromLens', 'sourceSize', 'warp', 'falloff', 'distortion', 'vignetting', 'fringes', 'encoded'];
    for (const c of [call(), call({ description: DESCRIPTION, lens: { ...OFF, profile: true } }), call({ description: DESCRIPTION, framing: FRAMINGS[5]!, angle: 2 })]) {
      expect(Object.keys(c.settings)).toEqual(before);
      expect(Object.keys(JSON.parse(lensKey(c)) as object)).toEqual(before);
      expect(c.gains).toBeUndefined();
    }
  });

  it('puts each grid point at its own grid coordinates, for every framing, at a reduced scale and at scale 1', () => {
    const description = readLensDescription(JSON.parse(JSON.stringify(MAP_ONLY))) as LensDescription;
    for (const source of [WORKING, FULL]) {
      for (const framing of FRAMINGS) {
        for (const angle of [0, 5]) {
          const grid = settings({ lens: { ...OFF, profile: true }, description, framing, angle, source }).gainMap?.toGrid;
          if (!grid) throw new Error('no gain map');
          const where = (i: number, j: number) => `${JSON.stringify(framing)} ${source.width}x${source.height} ${angle}° (${i}, ${j})`;
          for (const [i, j] of [[0, 0], [4, 0], [0, 3], [4, 3], [2, 1], [1.5, 2.25], [-0.5, 3.5]] as const) {
            // The point's place in the oriented frame at full size, at the source's scale, then framed.
            const ox = MAP.origin[0]! + i * MAP.spacing[0]!;
            const oy = MAP.origin[1]! + j * MAP.spacing[1]!;
            const [fx, fy] = frame((ox * source.width) / FULL.width, (oy * source.height) / FULL.height, framing, source);
            const [gx, gy] = applyAffine(grid, fx, fy);
            expect(gx, where(i, j)).toBeCloseTo(i, 9);
            expect(gy, where(i, j)).toBeCloseTo(j, 9);
          }
          // Through the areas' mapping too, which knows nothing of the lens (the straighten aside: toGrid starts in F).
          const areaFrame = { framing, angle: 0, sourceWidth: source.width, sourceHeight: source.height, cropX: 0, cropY: 0 };
          for (const [x, y] of [[0, 0], [10.5, 3.25], [700, 420], [999.5, 1002.5]] as const) {
            const n = docToSource({ x, y }, areaFrame);
            const [gx, gy] = applyAffine(grid, x, y);
            expect(gx).toBeCloseTo((n.x * FULL.width - MAP.origin[0]!) / MAP.spacing[0]!, 9);
            expect(gy).toBeCloseTo((n.y * FULL.height - MAP.origin[1]!) / MAP.spacing[1]!, 9);
          }
        }
      }
    }
  });

  it('measures the grid and the lens from one framed-to-frame map', () => {
    const description = readLensDescription(JSON.parse(JSON.stringify({ ...LENS, gainMap: MAP }))) as LensDescription;
    for (const framing of FRAMINGS) {
      const s = settings({ lens: { ...OFF, profile: true }, description, framing });
      const toFrame = (x: number, y: number) => applyAffine(unframeAffine(framing, WORKING), x, y);
      for (const [x, y] of POINTS) {
        const [ux, uy] = toFrame(x, y);
        const px = (ux * FULL.width) / WORKING.width;
        const py = (uy * FULL.height) / WORKING.height;
        const [lx, ly] = applyAffine(s.toLens, x, y);
        const [gx, gy] = applyAffine(s.gainMap!.toGrid, x, y);
        expect(lx).toBeCloseTo((px - LENS.centre[0]!) / LENS.radius, 12);
        expect(ly).toBeCloseTo((py - LENS.centre[1]!) / LENS.radius, 12);
        expect(gx).toBeCloseTo((px - MAP.origin[0]!) / MAP.spacing[0]!, 9);
        expect(gy).toBeCloseTo((py - MAP.origin[1]!) / MAP.spacing[1]!, 9);
      }
    }
  });

  it('gives, with no perspective, exactly the settings it gave before perspective existed, for a spread of inputs', () => {
    // The digest was taken from the builder as it was before perspective joined it: every JSON (null as ''), in order.
    const description = readLensDescription(JSON.parse(JSON.stringify({ ...LENS, gainMap: MAP }))) as LensDescription;
    const lenses = [OFF, { ...OFF, profile: true }, { ...OFF, distortion: 20 }, { profile: true, distortion: -35.5, vignetting: 12, fringes: 250 }, { ...OFF, vignetting: -4 }];
    const keys: string[] = [];
    for (const lens of lenses) {
      for (const d of [null, DESCRIPTION, description]) {
        for (const framing of FRAMINGS) {
          for (const angle of [0, 0.01, -2.5, 7, 45, -45]) {
            for (const source of [WORKING, FULL]) {
              for (const encoded of [true, false]) keys.push(lensKey(lensSettings(input({ lens, description: d, framing, angle, source, encoded }))));
            }
          }
        }
      }
    }
    expect(keys.length).toBe(5 * 3 * 8 * 6 * 2 * 2);
    expect(digest(keys.join('\n'))).toBe('6da40f21333f0973');
  });

  it('takes a perspective alone, with the lens fields at the identity; null only with neither', () => {
    const tilt = tiltOf({ vertical: 40, horizontal: -15, focal: 35 }, { rotate: 0, flipH: false });
    expect(tilt).not.toBeNull();
    // Nothing of the lens in use: null without a perspective, settings with one.
    for (const description of [null, DESCRIPTION]) {
      expect(lensSettings(input({ lens: OFF, description }))).toBeNull();
      const alone = call({ lens: OFF, description, tilt });
      expect([alone.settings.warp, alone.settings.falloff, alone.settings.distortion, alone.settings.vignetting, alone.settings.fringes]).toEqual([null, null, 0, 0, 0]);
      expect('gainMap' in alone.settings).toBe(false);
      expect(alone.gains).toBeUndefined();
      // The lens frame is the one a slider would use, so turning a slider on keeps every other field.
      const withSlider = call({ lens: { ...OFF, distortion: 20 }, description, tilt }).settings;
      expect({ ...withSlider, distortion: 0 }).toEqual(alone.settings);
    }
    // A gain map the switch leaves off is not used for a perspective either.
    const mapped = readLensDescription(JSON.parse(JSON.stringify(MAP_ONLY))) as LensDescription;
    expect('gainMap' in call({ lens: OFF, description: mapped, tilt }).settings).toBe(false);
    expect(call({ lens: { ...OFF, profile: true }, description: mapped, tilt }).settings.gainMap?.size).toEqual([5, 4]);
  });

  it('maps T to F through the turn and then the perspective, and only toSource changes with it', () => {
    for (const framing of FRAMINGS) {
      const tilt = tiltOf({ vertical: -60, horizontal: 25, focal: 50 }, framing);
      for (const angle of [0, 4.5, -30]) {
        const plain = settings({ framing, angle });
        const tilted = settings({ framing, angle, tilt });
        const framed = { width: plain.sourceSize[0], height: plain.sourceSize[1] };
        expect(tilted.toSource).toEqual(geometryToSource(tilt, angle, framed));
        expect(tilted.toSource).not.toEqual(plain.toSource);
        expect({ ...tilted, toSource: plain.toSource }).toEqual(plain);
        // w is positive across the destination, and toSource undoes geometryFromSource.
        const back = geometryFromSource(tilt, angle, framed);
        for (const [x, y] of POINTS) {
          const m = tilted.toSource;
          expect(m[6] * x + m[7] * y + m[8]).toBeGreaterThan(0);
          const [fx, fy] = toSource(tilted, x, y);
          const t = applyHomography(back, fx, fy);
          expect(t?.[0]).toBeCloseTo(x, 6);
          expect(t?.[1]).toBeCloseTo(y, 6);
        }
      }
    }
    // The key follows the perspective, so a layer made with one is made again for another.
    const a = tiltOf({ vertical: 10, horizontal: 0, focal: 28 }, FRAMINGS[0]!);
    const b = tiltOf({ vertical: 10.1, horizontal: 0, focal: 28 }, FRAMINGS[0]!);
    const c = tiltOf({ vertical: 10, horizontal: 0, focal: 29 }, FRAMINGS[0]!);
    const keys = new Set([lensKey(call({ lens: OFF, tilt: a })), lensKey(call({ lens: OFF, tilt: b })), lensKey(call({ lens: OFF, tilt: c })), lensKey(call({ lens: OFF, tilt: a, angle: 1 }))]);
    expect(keys.size).toBe(4);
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

describe('lensSettings: the curves', () => {
  const PROFILE = { ...OFF, profile: true };
  const WITH_CURVES = readLensDescription(lens(CURVES_ONLY)) as LensDescription;

  it('passes the curves the file corrects with, with the switch on', () => {
    const on = settings({ lens: PROFILE, description: WITH_CURVES });
    expect(on.curves).toEqual(CURVES);
    expect([on.warp, on.falloff, on.distortion, on.vignetting, on.fringes]).toEqual([null, null, 0, 0, 0]);
    expect(JSON.parse(lensKey(call({ lens: PROFILE, description: WITH_CURVES }))) as { curves: unknown }).toHaveProperty('curves', CURVES);
    // Beside a warp and a fall-off, each kept.
    const both = readLensDescription(lens({ curves: CURVES })) as LensDescription;
    const s = settings({ lens: PROFILE, description: both });
    expect([s.warp, s.falloff, s.curves]).toEqual([LENS.warp, LENS.falloff, CURVES]);
  });

  it('passes no curves with the switch off: nothing to do without a slider, no curves with one', () => {
    expect(lensSettings(input({ lens: OFF, description: WITH_CURVES }))).toBeNull();
    const off = settings({ lens: { ...OFF, vignetting: 20 }, description: WITH_CURVES });
    expect('curves' in off).toBe(false);
    expect(Object.keys(JSON.parse(lensKey(call({ lens: { ...OFF, vignetting: 20 }, description: WITH_CURVES }))) as object)).not.toContain('curves');
  });

  it('passes each curve only where the file corrects with it, the other null', () => {
    const falloffOnly = { ...WITH_CURVES, corrects: { distortion: false, fringes: false, falloff: true } };
    expect(settings({ lens: PROFILE, description: falloffOnly }).curves).toEqual({ step: CURVES.step, warp: null, gain: CURVES.gain });
    const fringesOnly = { ...WITH_CURVES, corrects: { distortion: false, fringes: true, falloff: false } };
    expect(settings({ lens: PROFILE, description: fringesOnly }).curves).toEqual({ step: CURVES.step, warp: CURVES.warp, gain: null });
    // A curve the file does not correct with is no curve in use: with nothing else, nothing to do.
    const gainUnused = { ...WITH_CURVES, curves: { ...CURVES, warp: null }, corrects: { distortion: true, fringes: false, falloff: false } };
    expect(lensSettings(input({ lens: PROFILE, description: gainUnused }))).toBeNull();
    expect('curves' in settings({ lens: { ...PROFILE, distortion: 5 }, description: gainUnused })).toBe(false);
  });

  it('serialises the settings of a photo without curves exactly as before them', () => {
    const before = ['toSource', 'toLens', 'fromLens', 'sourceSize', 'warp', 'falloff', 'distortion', 'vignetting', 'fringes', 'encoded'];
    const c = call({ lens: PROFILE, description: DESCRIPTION, source: FULL });
    expect('curves' in c.settings).toBe(false);
    expect(Object.keys(c.settings)).toEqual(before);
    // Worked out from the description by hand: the frame at scale 1, its centre and radius.
    const toLens = [1 / 3606, 0, -3000.5 / 3606, 0, 1 / 3606, -2000.5 / 3606] as const;
    const expected = JSON.stringify({
      toSource: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      toLens,
      fromLens: invertAffine(toLens),
      sourceSize: [6000, 4000],
      warp: LENS.warp,
      falloff: LENS.falloff,
      distortion: 0,
      vignetting: 0,
      fringes: 0,
      encoded: true,
    });
    expect(lensKey(c)).toBe(expected);
  });
});
