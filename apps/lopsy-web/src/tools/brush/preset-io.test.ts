import { describe, expect, it } from 'vitest';
import { presetsFromJson, presetsToJson } from './preset-io';
import type { BrushPreset, BrushTextureData } from '../../types/brush';

const paper: BrushTextureData = { id: 'texture-paper', name: 'Paper', width: 2, height: 2, data: new Uint8ClampedArray([0, 90, 180, 255]) };
const plain: BrushPreset = {
  id: 'a', name: 'Plain', tip: null, size: 12, hardness: 80, spacing: 5, scatter: 0, angle: 0, opacity: 90, flow: 100, isCustom: true,
};
const grainy: BrushPreset = { ...plain, id: 'b', name: 'Grainy', wetEdge: 35, dryOut: 40, pooling: 900, isTurnedByStroke: true, isSmooth: true, tipVariation: 60, texture: { data: paper, blendMode: 'overlay', scale: 150, isPaper: true } };

describe('a texture that is a height, in a brushes file', () => {
  it('comes back with its fill, in range; another blend says none', () => {
    const rough = (blendMode: 'height' | 'overlay', fill: number): BrushPreset => ({ ...grainy, texture: { ...grainy.texture!, blendMode, fill, haze: 30, buildUp: 400 } });
    const [height, low, overlay] = presetsFromJson(presetsToJson([rough('height', 60), rough('height', 1), rough('overlay', 60)]));
    expect(height!.texture).toMatchObject({ blendMode: 'height', fill: 60, haze: 30, buildUp: 100 });
    expect(height!.texture!.softness).toBeUndefined();
    expect(low!.texture!.fill).toBe(10);
    expect(overlay!.texture!.fill).toBeUndefined();
  });
});

describe('how a brush marks and what its texture does, in a brushes file', () => {
  it('comes back where it is on, and is not said where it is not', () => {
    const marked: BrushPreset = {
      ...grainy, dryLook: 70, streakiness: 400, edgeVariation: 0, fineLines: true, texture: { ...grainy.texture!, buildUp: 40, isRanked: false, startsAnywhere: true },
    };
    const text = presetsToJson([marked, { ...grainy, dryLook: 0, texture: { ...grainy.texture!, buildUp: 0, isRanked: true, startsAnywhere: false } }]);
    const [on, off] = presetsFromJson(text);
    expect(on).toMatchObject({ dryLook: 70, streakiness: 100, fineLines: true, texture: { buildUp: 40, isRanked: false, startsAnywhere: true } });
    expect(on).not.toHaveProperty('edgeVariation');
    for (const key of ['dryLook', 'streakiness', 'fineLines']) expect(off).not.toHaveProperty(key);
    for (const key of ['buildUp', 'isRanked', 'startsAnywhere']) expect(off!.texture).not.toHaveProperty(key);
  });
});

describe('what a pen does, in a brushes file', () => {
  it('comes back, filled up and in range, and is absent where there was none', () => {
    const [none, some] = presetsFromJson(presetsToJson([plain, { ...plain, pen: { lightestSize: 12, flatSize: 900 } }]));
    expect(none!.pen).toBeUndefined();
    expect(some!.pen).toEqual({ lightestSize: 12, lightestOpacity: 100, flatSize: 500, isTurnedByPen: false, curve: 60, isPointed: false, mousePressure: 100, mouseSpeed: 0, mouseTaper: 0, mouseTaperLength: 150, mouseTurns: false, mouseAngle: 0 });
  });
});

describe('a preset with a texture in a brushes file', () => {
  it('comes back with it, and one texture for brushes that share it', () => {
    const back = presetsFromJson(presetsToJson([plain, grainy, { ...grainy, name: 'Too' }]));
    expect(back[0]!.texture).toBeUndefined();
    const texture = back[1]!.texture!;
    expect(texture).toMatchObject({ blendMode: 'overlay', scale: 150, isPaper: true, data: { name: 'Paper', width: 2, height: 2 } });
    expect([...texture.data.data]).toEqual([0, 90, 180, 255]);
    expect([back[0]!.wetEdge, back[1]!.wetEdge]).toEqual([undefined, 35]);
    expect([back[0]!.dryOut, back[1]!.dryOut, back[1]!.pooling]).toEqual([undefined, 40, 100]);
    expect([back[0]!.tipVariation, back[1]!.tipVariation]).toEqual([undefined, 60]);
    expect([back[0]!.isSmooth, back[1]!.isSmooth]).toEqual([undefined, true]);
    expect([back[0]!.isTurnedByStroke, back[1]!.isTurnedByStroke]).toEqual([undefined, true]);
    expect(texture.data.id).toMatch(/^texture-custom-/);
    expect(back[2]!.texture!.data).toBe(texture.data);
  });

  it('takes the texture that is there already', () => {
    expect(presetsFromJson(presetsToJson([grainy]), [paper])[0]!.texture!.data).toBe(paper);
  });

  it('is kept without a texture that makes no sense', () => {
    const file = JSON.parse(presetsToJson([grainy, grainy])) as { presets: Array<{ texture: Record<string, unknown> }> };
    file.presets[0]!.texture.width = 3;
    Object.assign(file.presets[1]!.texture, { blendMode: 'dissolve', scale: 9000 });
    const [short, odd] = presetsFromJson(JSON.stringify(file));
    expect(short!.texture).toBeUndefined();
    expect(odd!.texture).toMatchObject({ blendMode: 'multiply', scale: 300 });
  });

  it('reads a file from before presets had one', () => {
    const { texture: _none, ...old } = JSON.parse(presetsToJson([grainy])).presets[0];
    expect(presetsFromJson(JSON.stringify({ version: 1, presets: [old] }))[0]).toMatchObject({ name: 'Grainy', size: 12, isCustom: true });
  });
});
