import { describe, expect, it } from 'vitest';
import { BUILTIN_PRESETS } from './builtin-presets';
import { MEDIA_BRUSHES } from './media-brushes';
import { PRESET_STROKE_URLS } from './preset-strokes';

/** The PNG tips in engine/brushes, which become presets by themselves. */
const ENGINE_TIPS = Object.keys(import.meta.glob('../../../../../engine/brushes/*.png', { query: '?url' }))
  .map((path) => path.replace(/^.*\/|\.png$/g, ''));

describe('the pictures of the built-in presets\' strokes', () => {
  it('are there for each preset and for nothing else (node apps/lopsy-web/scripts/preset-strokes.mjs all)', () => {
    const ids = [...BUILTIN_PRESETS.map((p) => p.id), ...ENGINE_TIPS.map((name) => `builtin-bitmap-${name}`), ...MEDIA_BRUSHES.map(([id]) => id)];
    expect([...PRESET_STROKE_URLS.keys()].sort()).toEqual(ids.sort());
  });
});
