import { describe, expect, it } from 'vitest';
import { FULL_RECT } from '../engine/crop';
import { NO_TOOL, cropOf, isAnyToolOpen, isPhotoFreeOf, photoToolAfter, targetedOf, type PhotoTool } from './photo-tool';

const crop: PhotoTool = { kind: 'crop', rect: FULL_RECT };
const level: PhotoTool = { kind: 'level' };
const guides: PhotoTool = { kind: 'guides' };
const pickWb: PhotoTool = { kind: 'pickWhiteBalance' };
const pickFringe: PhotoTool = { kind: 'pickFringe' };
const curves: PhotoTool = { kind: 'targeted', section: 'curves' };
const hue: PhotoTool = { kind: 'targeted', section: 'colorByHue' };
const every = [NO_TOOL, crop, level, guides, pickWb, pickFringe, curves, hue];

describe('photoToolAfter', () => {
  it('opens one tool at a time: crop and the white balance picker are never on together', () => {
    expect(photoToolAfter(crop, { type: 'open', tool: pickWb })).toEqual(pickWb);
    expect(photoToolAfter(pickWb, { type: 'open', tool: crop })).toEqual(crop);
    for (const from of every) expect(photoToolAfter(from, { type: 'toggle', tool: level })).toEqual(from.kind === 'level' ? NO_TOOL : level);
  });

  it('toggles a targeted tool off only for its own section', () => {
    expect(photoToolAfter(curves, { type: 'toggle', tool: curves })).toEqual(NO_TOOL);
    expect(photoToolAfter(curves, { type: 'toggle', tool: hue })).toEqual(hue);
  });

  it('closes a tool only if it is the one open', () => {
    expect(photoToolAfter(level, { type: 'close', kind: 'level' })).toEqual(NO_TOOL);
    expect(photoToolAfter(guides, { type: 'close', kind: 'level' })).toEqual(guides);
  });

  it('moves the crop only while Crop is open', () => {
    const rect = { x: 0.1, y: 0.1, width: 0.5, height: 0.5 };
    expect(photoToolAfter(crop, { type: 'cropMove', rect })).toEqual({ kind: 'crop', rect });
    expect(photoToolAfter(level, { type: 'cropMove', rect })).toEqual(level);
  });

  it('closes everything for another photo', () => {
    for (const from of every) expect(photoToolAfter(from, { type: 'photo' })).toEqual(NO_TOOL);
  });

  it('yields the photo, Crop aside: no Level line on the Before picture, no Level with mask handles', () => {
    for (const from of every) expect(photoToolAfter(from, { type: 'yield' })).toEqual(from.kind === 'crop' ? crop : NO_TOOL);
  });

  it('takes a section’s picker or on-photo tool away with the section', () => {
    expect(photoToolAfter(pickWb, { type: 'sectionOff', section: 'whiteBalance' })).toEqual(NO_TOOL);
    expect(photoToolAfter(pickFringe, { type: 'sectionOff', section: 'defringe' })).toEqual(NO_TOOL);
    expect(photoToolAfter(hue, { type: 'sectionOff', section: 'colorByHue' })).toEqual(NO_TOOL);
    expect(photoToolAfter(curves, { type: 'sectionOff', section: 'colorByHue' })).toEqual(curves);
    expect(photoToolAfter(level, { type: 'sectionOff', section: 'framing' })).toEqual(level);
  });
});

describe('what the tool allows', () => {
  it('leaves the photo free only with no tool over it', () => {
    for (const tool of every) {
      expect(isPhotoFreeOf(tool)).toBe(tool.kind === 'none');
      expect(isAnyToolOpen(tool)).toBe(tool.kind !== 'none');
    }
  });

  it('reads the crop and the targeted section', () => {
    expect(cropOf(crop)).toEqual(FULL_RECT);
    expect(cropOf(level)).toBeNull();
    expect(targetedOf(hue)).toBe('colorByHue');
    expect(targetedOf(pickWb)).toBeNull();
  });
});
