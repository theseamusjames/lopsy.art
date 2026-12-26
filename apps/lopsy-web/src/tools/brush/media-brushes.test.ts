import { describe, expect, it } from 'vitest';
import { MEDIA_BRUSHES, MEDIA_FAMILIES, MEDIA_TEXTURE_URLS, MEDIA_TIP_URLS, mediaPreset, picturesOf } from './media-brushes';
import { BUILTIN_PRESETS, BUILTIN_TEXTURES } from './builtin-presets';
import { brushMarksOf } from './brush-mark-settings';
import { clampBrushSetting } from './brush-settings';
import { clampBrushJitterSetting } from './brush-jitter-settings';
import { brushPenSettings } from './brush-pen-settings';
import { clampBrushSpeedSetting } from './brush-speed-settings';
import { clampBrushTextureSetting, heightSettingsOf } from './brush-texture-settings';

const SHEETS = Object.keys(import.meta.glob('../../../../../packages/brush-media/sheets/*.json'));

/** The PNG tips in engine/brushes, which become presets by themselves. */
const ENGINE_TIPS = Object.keys(import.meta.glob('../../../../../engine/brushes/*.png', { query: '?url' }))
  .map((path) => path.replace(/^.*\/|\.png$/g, ''));

describe('built-in media brushes', () => {
  it('are found by their files', () => {
    const ids = MEDIA_BRUSHES.map(([id]) => id);
    expect(ids).toContain('builtin-graphite-pencil');
    expect(ids).toContain('builtin-round-watercolor');
  });

  it('come in the order of their families', () => {
    const places = MEDIA_BRUSHES.map(([, b]) => MEDIA_FAMILIES.indexOf(b.family));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it('have an id and a name no other built-in has', () => {
    const ids = [...BUILTIN_PRESETS.map((p) => p.id), ...MEDIA_BRUSHES.map(([id]) => id)];
    const names = [...BUILTIN_PRESETS.map((p) => p.name), ...MEDIA_BRUSHES.map(([, b]) => b.name)].map((n) => n.toLowerCase());
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(names).size).toBe(names.length);
  });

  it('do not share a picture name with what is there already', () => {
    for (const name of MEDIA_TIP_URLS.keys()) expect(ENGINE_TIPS).not.toContain(name);
    for (const name of MEDIA_TEXTURE_URLS.keys()) expect(BUILTIN_TEXTURES.map((t) => t.id)).not.toContain(`texture-${name}`);
  });

  it.each(MEDIA_BRUSHES)('%s is in range, and its pictures and its sheet exist', (id, b) => {
    for (const key of ['size', 'hardness', 'spacing', 'scatter', 'angle', 'opacity'] as const) {
      expect([key, clampBrushSetting(key, b[key])]).toEqual([key, b[key]]);
    }
    for (const key of ['fade', 'taper', 'wetEdge', 'dryOut', 'pooling', 'tipVariation'] as const) expect(clampBrushSetting(key, b[key] ?? 0)).toBe(b[key] ?? 0);
    for (const [key, value] of Object.entries(brushMarksOf(b))) expect([key, value]).toEqual([key, b[key as keyof typeof b] ?? value]);
    const jitters = { size: b.sizeJitter, hardness: b.hardnessJitter, angle: b.angleJitter, opacity: b.opacityJitter };
    for (const key of ['size', 'hardness', 'angle', 'opacity'] as const) {
      expect([key, clampBrushJitterSetting(key, jitters[key] ?? 0)]).toEqual([key, jitters[key] ?? 0]);
    }
    expect(clampBrushSpeedSetting('size', b.speedSize ?? 0)).toBe(b.speedSize ?? 0);
    if (!b.speedSizeInvert) expect(b.speedSize ?? 0).toBeLessThanOrEqual(100);
    if (b.pen) expect(brushPenSettings(b.pen)).toMatchObject(b.pen);
    if (b.texture) expect(clampBrushTextureSetting('scale', b.texture.scale)).toBe(b.texture.scale);
    if (b.texture) expect(b.texture).toMatchObject(heightSettingsOf(b.texture));
    const { tips, textures } = picturesOf(b);
    for (const tip of tips) expect([...MEDIA_TIP_URLS.keys()]).toContain(tip);
    for (const texture of textures) expect([...MEDIA_TEXTURE_URLS.keys()]).toContain(texture);
    expect(SHEETS.map((path) => path.replace(/^.*\/|\.json$/g, ''))).toContain(id.replace('builtin-', ''));
  });

  it('become presets with their pictures in place of the names', () => {
    const picture = { width: 1, height: 1, data: new Uint8ClampedArray([200]) };
    const paper = { ...picture, id: 'texture-paper', name: 'Paper' };
    const sub = { tip: null, sizeRatio: 0.5, hardness: 90, opacityRatio: 1, angleOffset: 0, sizeJitter: 0, angleJitter: 0, opacityJitter: 0 };
    const preset = mediaPreset('builtin-x', {
      family: 'oil', order: 1, name: 'X', tip: 'a', size: 9, hardness: 80, spacing: 5, scatter: 0, angle: 0, opacity: 70,
      texture: { picture: 'paper', blendMode: 'overlay', scale: 50 }, subBrushes: [sub, { ...sub, tip: 'a' }],
    }, { tip: () => picture, texture: () => paper });
    expect(preset).toEqual({
      id: 'builtin-x', name: 'X', tip: picture, size: 9, hardness: 80, spacing: 5, scatter: 0, angle: 0, opacity: 70, flow: 100, isCustom: false, medium: 'oil',
      texture: { data: paper, blendMode: 'overlay', scale: 50, isPaper: false }, subBrushes: [sub, { ...sub, tip: picture }],
    });
  });
});
