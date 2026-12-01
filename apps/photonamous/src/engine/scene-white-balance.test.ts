import { describe, expect, it } from 'vitest';
import { WB_SLIDER_END } from '@lopsy/photos-core/library/recipe';
import { AUTO_WB_FULL_SHARE, AUTO_WB_KNEE, AUTO_WB_KNEE_SLOPE, sceneAutoWhiteBalance } from './scene-white-balance';
import { RAW_TEMPERATURE_STOPS, RAW_TINT_STOPS } from './raw-develop';

/** The engine's tone-pass gains for Temperature `t` and Tint `m` (scene_tone::white_balance_gains, up to scale). */
function gains(t: number, m: number): [number, number, number] {
  return [2 ** ((RAW_TEMPERATURE_STOPS * t) / 100), 2 ** ((-RAW_TINT_STOPS * m) / 100), 2 ** ((-RAW_TEMPERATURE_STOPS * t) / 100)];
}

/** A measurement whose neutral is what Temperature `t` and Tint `m` would neutralise, with its shares. */
function measuring(t: number, m: number, share = 0.3, measured = 0.9): Float32Array {
  const [gr, gg, gb] = gains(t, m);
  return new Float32Array([measured, share, gg / gr, 1, gg / gb]);
}

describe('sceneAutoWhiteBalance', () => {
  it('turns the neutral into the Temperature and Tint that make it neutral', () => {
    for (const [t, m] of [[-40, 0], [25, -12], [0, 30], [-55, 18], [8, -3]] as const) {
      expect(sceneAutoWhiteBalance(measuring(t, m))).toEqual({ temperature: t, tint: m });
    }
  });

  it('applies them through the same gains as the tone pass: the neutral comes out grey', () => {
    const neutral: [number, number, number] = [1.35, 1, 0.62];
    const auto = sceneAutoWhiteBalance(new Float32Array([0.95, 0.4, ...neutral]));
    expect(auto).not.toBeNull();
    const g = gains(auto?.temperature ?? 0, auto?.tint ?? 0);
    const out = neutral.map((v, k) => v * (g[k] ?? 1));
    const spread = Math.log2(Math.max(...out) / Math.min(...out));
    // The temperature is past the knee and keeps a little of the light.
    expect(spread).toBeLessThan(0.15);
  });

  it('softens a strong correction past the knee', () => {
    const auto = sceneAutoWhiteBalance(measuring(-120, 0));
    expect(auto?.temperature).toBe(Math.round(-(AUTO_WB_KNEE + (120 - AUTO_WB_KNEE) * AUTO_WB_KNEE_SLOPE)));
    expect(sceneAutoWhiteBalance(measuring(500, -500))).toEqual({ temperature: WB_SLIDER_END, tint: -WB_SLIDER_END });
  });

  it('applies an estimate that rests on little of the photo in proportion', () => {
    const half = sceneAutoWhiteBalance(measuring(-40, 20, AUTO_WB_FULL_SHARE / 2));
    expect(half).toEqual({ temperature: -20, tint: 10 });
    expect(sceneAutoWhiteBalance(measuring(-40, 20, AUTO_WB_FULL_SHARE * 4))).toEqual({ temperature: -40, tint: 20 });
  });

  it('leaves a balanced photo, or one with nothing to measure, as shot', () => {
    expect(sceneAutoWhiteBalance(measuring(1.6, -1.2))).toEqual({ temperature: 0, tint: 0 });
    expect(sceneAutoWhiteBalance(new Float32Array([0, 0, 1, 1, 1]))).toEqual({ temperature: 0, tint: 0 });
    expect(sceneAutoWhiteBalance(measuring(-40, 20, 0.3, 0.01))).toEqual({ temperature: 0, tint: 0 });
    expect(sceneAutoWhiteBalance(new Float32Array([0.9, 0, 1, 1, 1]))).toEqual({ temperature: 0, tint: 0 });
  });

  it('refuses what is not a measurement', () => {
    expect(sceneAutoWhiteBalance(null)).toBeNull();
    expect(sceneAutoWhiteBalance([0.9, 0.3, 1, 1, 1])).toBeNull();
    expect(sceneAutoWhiteBalance(new Float32Array(8))).toBeNull();
    expect(sceneAutoWhiteBalance(new Float32Array([0.9, 0.3, Number.NaN, 1, 1]))).toBeNull();
  });

  it('never answers negative zero', () => {
    const auto = sceneAutoWhiteBalance(measuring(-1, 1));
    expect(Object.is(auto?.temperature, 0) && Object.is(auto?.tint, 0)).toBe(true);
  });
});
