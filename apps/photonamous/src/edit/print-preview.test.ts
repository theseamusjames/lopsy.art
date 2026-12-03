import { describe, expect, it } from 'vitest';
import type { PrintProfile } from '@lopsy/photos-core/library/print-profiles';
import { chosenProfile, usePrintPreview } from './print-preview';
import { parsePrintProfileSummary } from '../engine/print-profile-summary';
import { printProfileFileError } from '../app/file-error-events';
import { readId } from '@lopsy/photos-core/core/id';

const profile = (id: string): PrintProfile => ({ id, name: id, fileId: readId(`f-${id}`), device: 'rgb', bytes: 10, addedAt: '2026-12-01T00:00:00.000Z' });

describe('print preview', () => {
  it('chooses the named profile, or the only one', () => {
    expect(chosenProfile([], null)).toBeNull();
    expect(chosenProfile([profile('a')], null)?.id).toBe('a');
    expect(chosenProfile([profile('a'), profile('b')], null)).toBeNull();
    expect(chosenProfile([profile('a'), profile('b')], 'b')?.id).toBe('b');
    expect(chosenProfile([profile('a'), profile('b')], 'gone')).toBeNull();
  });

  it('turns off but keeps the profile and options', () => {
    const store = usePrintPreview.getState();
    store.set({ isOn: true, profileId: 'a', intent: 'clip', paperWhite: false, warn: true });
    usePrintPreview.getState().turnOff();
    expect(usePrintPreview.getState()).toMatchObject({ isOn: false, profileId: 'a', intent: 'clip', paperWhite: false, warn: true });
  });

  it("reads the engine's description of a profile, and nothing else", () => {
    const json = JSON.stringify({ description: 'Paper', device: 'cmyk', class: 'output', version: '2.1', hasPerceptual: true, hasGamutTag: false, isMatrix: false });
    expect(parsePrintProfileSummary(json)).toMatchObject({ description: 'Paper', device: 'cmyk', hasPerceptual: true });
    expect(parsePrintProfileSummary('nope')).toBeNull();
    expect(parsePrintProfileSummary(JSON.stringify({ description: 'x', device: 'lab', class: 'output', version: '4' }))).toBeNull();
  });

  it('reports a refused profile file with fixed words only', () => {
    expect(printProfileFileError('unreadable', 16)).toEqual({ kind: 'decode-failed', reason: 'Printer profile could not be read', format: 'other' });
    expect(printProfileFileError('too-large', 16)).toEqual({ kind: 'too-large', reason: 'Printer profile larger than the limit', format: 'other', limit: 16 });
  });
});
