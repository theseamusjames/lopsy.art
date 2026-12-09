import { describe, expect, it } from 'vitest';
import { formatCamera, formatCaptureTime, formatDimensions, formatExposure, formatName, formatRecordedTime } from './format';

describe('photo facts', () => {
  it('writes capture times as the camera recorded them', () => {
    expect(formatCaptureTime('2026-11-14T16:02:11+01:00')).toBe('14 Nov 2026, 16:02');
    expect(formatCaptureTime('2026-01-03')).toBe('3 Jan 2026');
    expect(formatCaptureTime(null)).toBe('Unknown');
  });

  it('writes a time the app recorded in this computer’s zone, not in UTC', () => {
    const iso = '2026-12-09T08:07:00.000Z';
    const local = new Date(iso);
    const two = (n: number) => String(n).padStart(2, '0');
    expect(formatRecordedTime(iso)).toBe(formatCaptureTime(`${local.getFullYear()}-${two(local.getMonth() + 1)}-${two(local.getDate())}T${two(local.getHours())}:${two(local.getMinutes())}`));
    expect(formatRecordedTime('not a time')).toBe('not a time');
  });

  it('avoids repeating the make', () => {
    expect(formatCamera({ make: 'Canon', model: 'Canon EOS R5' })).toBe('Canon EOS R5');
    expect(formatCamera({ make: 'FUJIFILM', model: 'X-T5' })).toBe('Fujifilm X-T5');
    // Nikon's make is the company's name, and its model starts with the brand.
    expect(formatCamera({ make: 'NIKON CORPORATION', model: 'NIKON D850' })).toBe('NIKON D850');
  });

  it('writes exposure and size', () => {
    expect(formatExposure({ iso: 400, shutter: '1/250', aperture: 2.8, focalLength: 23 })).toBe('1/250 s · f/2.8 · ISO 400 · 23 mm');
    expect(formatExposure({ iso: null, shutter: null, aperture: null, focalLength: null })).toBeNull();
    expect(formatDimensions(6000, 4000)).toBe('6000 × 4000 (24 MP)');
    expect(formatDimensions(null, 4000)).toBeNull();
  });
});

describe('formatName', () => {
  it("names a file type by its extension, and JPEG XL in words", () => {
    expect(formatName('avif')).toBe('AVIF');
    expect(formatName('heic')).toBe('HEIC');
    expect(formatName('jxl')).toBe('JPEG XL');
    expect(formatName('cr2')).toBe('CR2');
  });
});
