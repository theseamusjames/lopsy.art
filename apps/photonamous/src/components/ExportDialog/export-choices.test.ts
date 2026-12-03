import { describe, expect, it } from 'vitest';
import { DEFAULT_EXPORT_SETTINGS } from '@lopsy/photos-core/export/types';
import { DEFAULT_SHARPEN } from '@lopsy/photos-core/export/sharpen';
import { DEFAULT_EXTRAS } from '../../library/export-size';
import { exportChoicesReducer, isAtDefaults, startingChoices } from './export-choices';

const last = { ...DEFAULT_EXPORT_SETTINGS, format: 'png' as const, creator: 'Ada' };

describe('the Export dialog choices', () => {
  it('open on the last export, said so until one is changed', () => {
    const opened = startingChoices(last);
    expect(opened.settings.format).toBe('png');
    expect(opened.isFromLast).toBe(true);
    expect(startingChoices(null).isFromLast).toBe(false);
    const changed = exportChoicesReducer(opened, { type: 'change', patch: { quality: 0.5 } });
    expect(changed.isFromLast).toBe(false);
    expect(changed.settings.quality).toBe(0.5);
  });

  it('follow a preset until a choice changes', () => {
    const picked = exportChoicesReducer(startingChoices(null), { type: 'preset', id: 'p1', settings: last, extras: DEFAULT_EXTRAS });
    expect(picked.presetId).toBe('p1');
    expect(exportChoicesReducer(picked, { type: 'sharpen', sharpen: DEFAULT_SHARPEN }).presetId).toBeNull();
    expect(exportChoicesReducer(picked, { type: 'preset-saved', id: null }).presetId).toBeNull();
  });

  it('turn sharpening off by leaving the field out', () => {
    const on = exportChoicesReducer(startingChoices(null), { type: 'sharpen', sharpen: DEFAULT_SHARPEN });
    const off = exportChoicesReducer(on, { type: 'sharpen', sharpen: undefined });
    expect('sharpen' in off.settings).toBe(false);
  });

  it('go back to the defaults, keeping the name typed', () => {
    const back = exportChoicesReducer(startingChoices(last), { type: 'defaults' });
    expect(isAtDefaults(back)).toBe(true);
    expect(back.settings.creator).toBe('Ada');
    expect(isAtDefaults(startingChoices(last))).toBe(false);
  });
});
