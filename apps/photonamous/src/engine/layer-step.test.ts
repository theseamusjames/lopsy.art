import { describe, expect, it } from 'vitest';
import { layerStep } from './layer-step';

describe('layerStep', () => {
  it('does nothing when the layer already holds the angle and the lens settings', () => {
    expect(layerStep({ angle: 3, lensKey: '' }, { angle: 3, lensKey: '' }, true)).toBe('none');
    expect(layerStep({ angle: 3, lensKey: 'k' }, { angle: 3, lensKey: 'k' }, false)).toBe('none');
    expect(layerStep({ angle: 0, lensKey: '' }, { angle: 0, lensKey: '' }, true)).toBe('none');
  });

  it('leaves a plain turn the screen asks for to the next render, as it does a lens resample', () => {
    expect(layerStep({ angle: 4, lensKey: '' }, { angle: 3, lensKey: '' }, true)).toBe('wait');
    expect(layerStep({ angle: 0, lensKey: '' }, { angle: 3, lensKey: '' }, true)).toBe('wait');
    expect(layerStep({ angle: 3, lensKey: 'a' }, { angle: 3, lensKey: '' }, true)).toBe('wait');
    expect(layerStep({ angle: 3, lensKey: '' }, { angle: 3, lensKey: 'a' }, true)).toBe('wait');
  });

  it('makes any other change at once: exports, previews and changes that are not the screen’s', () => {
    expect(layerStep({ angle: 4, lensKey: '' }, { angle: 3, lensKey: '' }, false)).toBe('now');
    expect(layerStep({ angle: 3, lensKey: 'a' }, { angle: 3, lensKey: '' }, false)).toBe('now');
  });
});
