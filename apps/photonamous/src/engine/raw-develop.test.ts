import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE, type Recipe } from '@lopsy/photos-core/library/recipe';
import { WB_LUMA_WEIGHTS, matchedExposureFor, parseRawDevelopSettings, rawDevelopToSend, rawProfileIsGrey, rawReferenceFor, rawSettingsFor, rawSettingsJson, temperatureTintFor, wbRatioFor, type FilmLook } from './raw-develop';
import { recipeOf } from '@lopsy/photos-core/test-support/recipe';

const DEFAULTS_JSON = JSON.stringify({
  wbRatio: [1, 1, 1],
  camToRgb: [1.2, 0, -0.2, -0.1, 1.3, -0.2, 0, -0.3, 1.3],
  exposureEv: 0.38,
  saturation: 1.4,
  highlightDesaturation: true,
  baseCurve: [0, 0.3, 0.7, 1],
});

function luma(r: readonly number[]): number {
  const [wr, wg, wb] = WB_LUMA_WEIGHTS;
  return wr * (r[0] ?? 0) + wg * (r[1] ?? 0) + wb * (r[2] ?? 0);
}

function recipe(patch: { temperature?: number; tint?: number; exposure?: number; profile?: string }): Recipe {
  return recipeOf({
    profile: { id: patch.profile ?? 'standard', amount: 100 },
    whiteBalance: { mode: 'custom', temperature: patch.temperature ?? 0, tint: patch.tint ?? 0 },
    tone: { exposure: patch.exposure ?? 0 },
  });
}

describe('wbRatioFor', () => {
  it('is as shot at zero', () => {
    expect(wbRatioFor(0, 0)).toEqual([1, 1, 1]);
  });

  it('warms by raising red over blue by 1.2 stops at +100', () => {
    const [r, , b] = wbRatioFor(100, 0);
    expect(Math.log2(r / b)).toBeCloseTo(1.2, 10);
    const [r2, , b2] = wbRatioFor(-100, 0);
    expect(r2).toBeLessThan(b2);
  });

  it('moves green against red and blue for tint', () => {
    const [r, g, b] = wbRatioFor(0, 100);
    expect(Math.log2(r / g)).toBeCloseTo(0.4, 10);
    expect(r).toBeCloseTo(b, 10);
    expect(wbRatioFor(0, -50)[1]).toBeGreaterThan(1);
  });

  it('keeps the weighted luminance at 1', () => {
    for (const t of [-100, -37, 0, 64, 100]) {
      for (const m of [-100, 0, 45]) expect(luma(wbRatioFor(t, m))).toBeCloseTo(1, 10);
    }
  });
});

describe('parseRawDevelopSettings', () => {
  it('reads the defaults JSON', () => {
    const s = parseRawDevelopSettings(DEFAULTS_JSON);
    expect(s.exposureEv).toBe(0.38);
    expect(s.camToRgb).toHaveLength(9);
    expect(s.baseCurve).toEqual([0, 0.3, 0.7, 1]);
    expect(s.highlightDesaturation).toBe(true);
  });

  it('accepts a missing curve and rejects broken settings', () => {
    const noCurve = JSON.parse(DEFAULTS_JSON) as Record<string, unknown>;
    delete noCurve.baseCurve;
    expect(parseRawDevelopSettings(JSON.stringify(noCurve)).baseCurve).toBeNull();
    expect(() => parseRawDevelopSettings('{"wbRatio":[1,1]}')).toThrow();
    expect(() => parseRawDevelopSettings('null')).toThrow();
  });

  it('keeps clipLevels through to setRawDevelop, and leaves them out when absent', () => {
    const withClip = { ...(JSON.parse(DEFAULTS_JSON) as Record<string, unknown>), clipLevels: [1.7, 1, 1.8] };
    const s = parseRawDevelopSettings(JSON.stringify(withClip));
    expect(s.clipLevels).toEqual([1.7, 1, 1.8]);
    const sent = JSON.parse(rawSettingsJson(rawSettingsFor(s, recipe({})))) as Record<string, unknown>;
    expect(sent.clipLevels).toEqual([1.7, 1, 1.8]);
    const without = JSON.parse(rawSettingsJson(rawSettingsFor(parseRawDevelopSettings(DEFAULTS_JSON), recipe({})))) as Record<string, unknown>;
    expect('clipLevels' in without).toBe(false);
  });

  it('carries a field it does not read back to setRawDevelop as the engine gave it', () => {
    const withNew = { ...(JSON.parse(DEFAULTS_JSON) as Record<string, unknown>), someNewField: { a: [1, 2] } };
    const sent = JSON.parse(rawSettingsJson(rawSettingsFor(parseRawDevelopSettings(JSON.stringify(withNew)), recipe({})))) as Record<string, unknown>;
    expect(sent.someNewField).toEqual({ a: [1, 2] });
  });
});

describe('rawDevelopToSend', () => {
  const defaults = parseRawDevelopSettings(DEFAULTS_JSON);
  it('sends nothing for the same settings, and the whole JSON when anything changes', () => {
    const first = rawDevelopToSend(null, rawSettingsFor(defaults, recipe({})));
    expect(first?.json).toBe(rawSettingsJson(rawSettingsFor(defaults, recipe({}))));
    expect(rawDevelopToSend(first, rawSettingsFor(defaults, recipe({})))).toBeNull();
    const brighter = rawDevelopToSend(first, rawSettingsFor(defaults, recipe({ exposure: 1 })));
    expect(brighter?.json).toBe(rawSettingsJson(rawSettingsFor(defaults, recipe({ exposure: 1 }))));
    // An equal curve in another array is sent again: compared by identity.
    const copied = { ...defaults, baseCurve: defaults.baseCurve ? [...defaults.baseCurve] : [0, 1] };
    expect(rawDevelopToSend(first, rawSettingsFor(copied, recipe({})))).not.toBeNull();
    // The curve is never in the JSON: it goes beside it as floats, built once per array.
    expect('baseCurve' in (JSON.parse(brighter?.json ?? '{}') as object)).toBe(false);
    const curved = rawDevelopToSend(null, rawSettingsFor(copied, recipe({})));
    expect(Array.from(curved?.curve ?? [])).toEqual(copied.baseCurve.map((v) => Math.fround(v)));
    expect(rawDevelopToSend(null, rawSettingsFor(copied, recipe({ exposure: 1 })))?.curve).toBe(curved?.curve);
  });
});

describe('the noise profile', () => {
  const NOISE = { a: [0.0021, 0.0012, 0.0024], b: [0.00001, 0.000008, 0.000012], source: 'xtrans' };
  const withNoise = (noise: unknown) => parseRawDevelopSettings(JSON.stringify({ ...(JSON.parse(DEFAULTS_JSON) as Record<string, unknown>), noise }));

  it('is read from the defaults, and left out when absent or malformed', () => {
    expect(withNoise(NOISE).noise).toEqual(NOISE);
    expect('noise' in parseRawDevelopSettings(DEFAULTS_JSON)).toBe(false);
    for (const broken of [null, 3, { a: [1, 2], b: [1, 2, 3], source: 'bayer' }, { ...NOISE, source: 'foveon' }, { ...NOISE, b: [1, 'x', 3] }, { ...NOISE, a: [1, Number.NaN, 3] }]) {
      expect('noise' in withNoise(broken), JSON.stringify(broken)).toBe(false);
    }
  });

  it('reaches setRawDevelop unchanged for every profile and white balance', () => {
    const defaults = withNoise(NOISE);
    const profiles = [{ id: 'velvia', name: 'Velvia', settings: { saturation: 1.8, baseCurve: null, look: null } }];
    const matrix = { settingsFor: () => ({ wbRatio: [2, 1, 1.5] as [number, number, number], camToRgb: [1, 0, 0, 0, 1, 0, 0, 0, 1] }) };
    for (const profile of ['standard', 'neutral', 'monochrome', 'velvia']) {
      for (const whiteBalance of [undefined, matrix]) {
        for (const temperature of [0, -80, 150]) {
          const sent = JSON.parse(rawSettingsJson(rawSettingsFor(defaults, recipe({ profile, temperature, tint: 12 }), profiles, whiteBalance))) as Record<string, unknown>;
          expect(sent.noise, `${profile} ${temperature} ${whiteBalance ? 'matrix' : 'fixed'}`).toEqual(NOISE);
        }
      }
    }
    const sent = JSON.parse(rawSettingsJson(rawSettingsFor(parseRawDevelopSettings(DEFAULTS_JSON), recipe({})))) as Record<string, unknown>;
    expect('noise' in sent).toBe(false);
  });
});

describe('rawSettingsFor', () => {
  const defaults = parseRawDevelopSettings(DEFAULTS_JSON);

  it('adds the user exposure to the baseline and sets white balance', () => {
    const s = rawSettingsFor(defaults, recipe({ exposure: 0.5, temperature: 40 }));
    expect(s.exposureEv).toBeCloseTo(0.88, 10);
    expect(s.wbRatio).toEqual(wbRatioFor(40, 0));
    expect(s.saturation).toBe(1.4);
    expect(s.baseCurve).toEqual(defaults.baseCurve);
    expect(s.camToRgb).toEqual(defaults.camToRgb);
  });

  it('builds the JSON setRawDevelop takes, the base curve beside it', () => {
    const json = JSON.parse(rawSettingsJson(rawSettingsFor(defaults, recipe({})))) as Record<string, unknown>;
    expect(Object.keys(json).sort()).toEqual(
      ['camToRgb', 'exposureEv', 'highlightDesaturation', 'look', 'saturation', 'wbRatio'].sort(),
    );
    expect(json.wbRatio).toEqual([1, 1, 1]);
    expect(json.exposureEv).toBe(0.38);
    expect(json.look).toBeNull();
  });

  it('drops the film look for the neutral profile', () => {
    const s = rawSettingsFor(defaults, recipe({ profile: 'neutral' }));
    expect(s.baseCurve).toBeNull();
    expect(s.saturation).toBe(1);
  });

  it('is the same with a fixed-matrix white balance as without one, down to the JSON', () => {
    const fixed = { settingsFor: (t: number, m: number) => ({ wbRatio: wbRatioFor(t, m), camToRgb: null }) };
    const edit = recipe({ temperature: 35, tint: -12, exposure: 0.4, profile: 'monochrome' });
    expect(rawSettingsJson(rawSettingsFor(defaults, edit, [], fixed))).toBe(rawSettingsJson(rawSettingsFor(defaults, edit)));
  });

  it("takes the gains and matrix of a white balance whose matrix follows the white, over the profile's", () => {
    const matrix = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const calls: [number, number][] = [];
    const perWhite = {
      settingsFor: (t: number, m: number) => {
        calls.push([t, m]);
        return { wbRatio: [0.9, 1, 1.1] as const, camToRgb: matrix };
      },
    };
    const s = rawSettingsFor(defaults, recipe({ temperature: 20, tint: 5, exposure: 0.5 }), [], perWhite);
    expect(calls).toEqual([[20, 5]]);
    expect(s.wbRatio).toEqual([0.9, 1, 1.1]);
    expect(s.camToRgb).toEqual(matrix);
    expect(s.exposureEv).toBeCloseTo(0.88, 10);
  });
});

describe('the profile amount and the camera calibration', () => {
  const defaults = parseRawDevelopSettings(DEFAULTS_JSON);

  it('are left out of the JSON while they change nothing', () => {
    const json = rawSettingsJson(rawSettingsFor(defaults, recipe({})));
    expect(json).not.toContain('profileAmount');
    expect(json).not.toContain('calibration');
  });

  it('reach setRawDevelop beside the settings once set', () => {
    const edited = recipeOf({ profile: { id: 'standard', amount: 40 }, calibration: { redHue: 30, shadowTint: -10 } }, recipe({}));
    const settings = rawSettingsFor(defaults, edited);
    expect(settings.profileAmount).toBeCloseTo(0.4, 10);
    expect(settings.calibration).toEqual({ ...DEFAULT_RECIPE.calibration, redHue: 30, shadowTint: -10 });
    const back = JSON.parse(rawSettingsJson(settings)) as Record<string, unknown>;
    expect(back.profileAmount).toBeCloseTo(0.4, 10);
    expect((back.calibration as Record<string, number>).redHue).toBe(30);
    // The Amount does not change what the profile itself is.
    expect(settings.saturation).toBe(rawSettingsFor(defaults, recipe({})).saturation);
  });
});

describe('a camera profile the user added', () => {
  const defaults = parseRawDevelopSettings(DEFAULTS_JSON);
  const white = { settingsFor: () => ({ wbRatio: [1.1, 1, 0.9] as const, camToRgb: [1, 0, 0, 0, 1, 0, 0, 0, 1], weight: 0.25 }) };

  it('takes its matrix and weight from the white, its curve and offset, no saturation or film look', () => {
    const s = rawSettingsFor(defaults, recipe({ exposure: 0.5 }), [], white, false, { baseCurve: [0, 0.5, 1], baselineExposureOffset: -0.3 });
    expect(s.camToRgb).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    expect(s.wbRatio).toEqual([1.1, 1, 0.9]);
    expect(s.profileWeight).toBe(0.25);
    expect(s.baseCurve).toEqual([0, 0.5, 1]);
    expect(s.saturation).toBe(1);
    expect(s.look).toBeNull();
    expect(s.exposureEv).toBeCloseTo(0.38 - 0.3 + 0.5, 10);
  });

  it("keeps the camera's curve when the profile has none, and sends no weight without one", () => {
    const s = rawSettingsFor(defaults, recipe({}), [], white, false, { baseCurve: null, baselineExposureOffset: 0 });
    expect(s.baseCurve).toEqual(defaults.baseCurve);
    expect(rawSettingsFor(defaults, recipe({}), [], white).profileWeight).toBeUndefined();
  });

  it('takes the exposure matched for its curve in place of the camera’s exposure and its offset', () => {
    const s = rawSettingsFor(defaults, recipe({ exposure: 0.5 }), [], white, false, { baseCurve: [0, 0.5, 1], baselineExposureOffset: -0.3, matchedExposureEv: -0.4 });
    expect(s.exposureEv).toBeCloseTo(-0.4 + 0.5, 10);
    expect(s.baseCurve).toEqual([0, 0.5, 1]);
  });
});

describe('matchedExposureFor', () => {
  const defaults = parseRawDevelopSettings(DEFAULTS_JSON);
  const calls: { opening: number[]; ev: number; median: number; curve: number[] }[] = [];
  const engine = (opening: Float32Array, ev: number, median: number, curve: Float32Array): number => {
    calls.push({ opening: Array.from(opening), ev, median, curve: Array.from(curve) });
    return ev - 0.75;
  };

  it('asks the engine with the camera look’s curve and exposure, the median and the profile’s curve', () => {
    calls.length = 0;
    const ev = matchedExposureFor(defaults, [], { baseCurve: [0, 0.5, 1], baselineExposureOffset: -0.3 }, 0.5, engine);
    expect(ev).toBeCloseTo(defaults.exposureEv - 0.75, 10);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.ev).toBe(defaults.exposureEv);
    expect(calls[0]?.median).toBe(0.5);
    expect(calls[0]?.curve).toEqual([0, 0.5, 1]);
    expect(calls[0]?.opening).toHaveLength(defaults.baseCurve?.length ?? -1);
  });

  it('is the camera look’s exposure of the profile list, not the defaults’, when the list has one', () => {
    calls.length = 0;
    const profiles = [{ id: 'standard', name: 'Standard', settings: { saturation: 1.1, baseCurve: [0, 1], exposureEv: 0.9 } }];
    matchedExposureFor(defaults, profiles, { baseCurve: [0, 0.5, 1], baselineExposureOffset: 0 }, 0.4, engine);
    expect(calls[0]?.ev).toBe(0.9);
    expect(calls[0]?.opening).toEqual([0, 1]);
  });

  it('keeps the camera look’s exposure for a profile without a curve, and does not ask', () => {
    calls.length = 0;
    expect(matchedExposureFor(defaults, [], { baseCurve: null, baselineExposureOffset: -0.3 }, 0.5, engine)).toBe(defaults.exposureEv);
    expect(calls).toHaveLength(0);
  });
});

describe('temperatureTintFor', () => {
  it('inverts wbRatioFor', () => {
    for (const t of [-100, -40, 0, 25, 100]) {
      for (const m of [-80, 0, 33]) expect(temperatureTintFor(wbRatioFor(t, m))).toEqual({ temperature: t, tint: m });
    }
  });

  it('ignores the scale of the ratios, as the engine gives green = 1', () => {
    const [r, g, b] = wbRatioFor(30, -20);
    expect(temperatureTintFor([r / g, 1, b / g])).toEqual({ temperature: 30, tint: -20 });
  });

  it('clamps to the slider range and survives nonsense', () => {
    expect(temperatureTintFor([16, 1, 0.0001])).toEqual({ temperature: 200, tint: -200 });
    expect(temperatureTintFor([0, 1, 1])).toEqual({ temperature: 0, tint: 0 });
  });
});

const LOOK = {
  perChannel: 0.8,
  hueTable: Array.from({ length: 12 }, (_, i) => [0.1 * i, -2, 0.01]),
  lightnessChroma: [0.2, -1.1],
};

describe('film looks in the develop settings', () => {
  const withLook = parseRawDevelopSettings(JSON.stringify({ ...(JSON.parse(DEFAULTS_JSON) as object), look: LOOK }));

  it('reads a look and sends it on', () => {
    expect(withLook.look).toEqual(LOOK);
    const sent = JSON.parse(rawSettingsJson(rawSettingsFor(withLook, recipe({})))) as Record<string, unknown>;
    expect(sent.look).toEqual(LOOK);
  });

  it('reads a broken look as none', () => {
    for (const look of [{ ...LOOK, hueTable: LOOK.hueTable.slice(1) }, { ...LOOK, perChannel: 'x' }, { ...LOOK, lightnessChroma: [1] }, 7]) {
      const s = parseRawDevelopSettings(JSON.stringify({ ...(JSON.parse(DEFAULTS_JSON) as object), look }));
      expect(s.look).toBeNull();
    }
  });

  it("drops the camera's look for Neutral, Monochrome and an engine profile without one", () => {
    expect(rawSettingsFor(withLook, recipe({ profile: 'neutral' })).look).toBeNull();
    expect(rawSettingsFor(withLook, recipe({ profile: 'monochrome' })).look).toBeNull();
    const provia = { id: 'provia', name: 'Provia look', settings: { saturation: 1.2, baseCurve: [0, 1], look: null } };
    expect(rawSettingsFor(withLook, recipe({ profile: 'provia' }), [provia]).look).toBeNull();
    expect(rawSettingsFor(withLook, recipe({})).look).toEqual(LOOK);
  });
});

describe('profiles in the develop settings', () => {
  const defaults = parseRawDevelopSettings(DEFAULTS_JSON);

  it('takes Monochrome as no colour on the camera curve', () => {
    const s = rawSettingsFor(defaults, recipe({ profile: 'monochrome' }));
    expect(s.saturation).toBe(0);
    expect(s.baseCurve).toEqual(defaults.baseCurve);
  });

  it('uses an engine profile with settings', () => {
    const s = rawSettingsFor(defaults, recipe({ profile: 'astia', exposure: 0.5 }), [
      { id: 'astia', name: 'Astia', settings: { saturation: 1.1, baseCurve: [0, 1], exposureEv: 0.2 } },
    ]);
    expect(s.saturation).toBe(1.1);
    expect(s.baseCurve).toEqual([0, 1]);
    expect(s.exposureEv).toBeCloseTo(0.7, 10);
    expect(s.camToRgb).toEqual(defaults.camToRgb);
  });
});

describe('rawReferenceFor', () => {
  const defaults = parseRawDevelopSettings(DEFAULTS_JSON);
  const profiles = [
    { id: 'standard', name: 'Camera', settings: { exposureEv: 0.25 } },
    { id: 'standard-look', name: 'Standard', settings: { exposureEv: -0.5, camToRgb: [2, 0, 0, 0, 2, 0, 0, 0, 2] } },
  ];

  it("is the camera's standard profile's matrix and baseline exposure, for a fixed matrix", () => {
    const fixed = { settingsFor: (t: number, m: number) => ({ wbRatio: wbRatioFor(t, m), camToRgb: null }) };
    expect(rawReferenceFor(defaults)).toEqual({ referenceCamToRgb: defaults.camToRgb, referenceExposureEv: 0.38 });
    expect(rawReferenceFor(defaults, profiles, fixed)).toEqual({ referenceCamToRgb: defaults.camToRgb, referenceExposureEv: 0.25 });
  });

  it("is the as-shot white's matrix where the matrix follows the white", () => {
    const asShot = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const calls: [number, number][] = [];
    const perWhite = {
      settingsFor: (t: number, m: number) => {
        calls.push([t, m]);
        return { wbRatio: [1, 1, 1] as const, camToRgb: t === 0 && m === 0 ? asShot : [3, 0, 0, 0, 3, 0, 0, 0, 3] };
      },
    };
    expect(rawReferenceFor(defaults, profiles, perWhite)).toEqual({ referenceCamToRgb: asShot, referenceExposureEv: 0.25 });
    expect(calls).toEqual([[0, 0]]);
  });

  it('goes beside the settings in the JSON, and follows no slider and no profile', () => {
    const fixed = { settingsFor: (t: number, m: number) => ({ wbRatio: wbRatioFor(t, m), camToRgb: null }) };
    const reference = rawReferenceFor(defaults, profiles, fixed);
    const json = (edit: Recipe) => JSON.parse(rawSettingsJson(rawSettingsFor(defaults, edit, profiles, fixed), reference)) as Record<string, unknown>;
    const plain = json(recipe({}));
    const edited = json(recipe({ temperature: 60, tint: -20, exposure: 1.5, profile: 'standard-look' }));
    expect(plain.referenceExposureEv).toBe(0.25);
    expect(plain.referenceCamToRgb).toEqual(defaults.camToRgb);
    expect(edited.referenceExposureEv).toBe(plain.referenceExposureEv);
    expect(edited.referenceCamToRgb).toEqual(plain.referenceCamToRgb);
    expect(edited.exposureEv).not.toBe(plain.exposureEv);
  });
});

describe('black and white with a mix on RAW', () => {
  const defaults = parseRawDevelopSettings(DEFAULTS_JSON)!;

  it('knows a profile that is grey in the tone step, and not one with a film look', () => {
    expect(rawProfileIsGrey(defaults, recipe({ profile: 'monochrome' }))).toBe(true);
    expect(rawProfileIsGrey(defaults, recipe({ profile: 'standard' }))).toBe(false);
    const camera = [{ id: 'standard', name: 'Camera (monochrome)', settings: { saturation: 0 } }];
    expect(rawProfileIsGrey(defaults, recipe({ profile: 'standard' }), camera)).toBe(true);
    const look: FilmLook = { perChannel: 0.5, hueTable: [], lightnessChroma: [0, 0] };
    const filmGrey = [{ id: 'standard', name: 'Film', settings: { saturation: 0, look } }];
    expect(rawProfileIsGrey(defaults, recipe({ profile: 'standard' }), filmGrey)).toBe(false);
  });

  it('keeps the colour in the RAW step while a mix is set, and nothing else changes', () => {
    const mono = recipe({ profile: 'monochrome' });
    const grey = rawSettingsFor(defaults, mono);
    const kept = rawSettingsFor(defaults, mono, [], undefined, true);
    expect(grey.saturation).toBe(0);
    expect(kept).toEqual({ ...grey, saturation: 1 });
  });
});
