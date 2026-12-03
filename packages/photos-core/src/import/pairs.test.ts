import { describe, expect, it } from 'vitest';
import { captureTimesMatch, findRawJpegPairs, pairCandidatesByName } from './pairs';

describe('RAW+JPEG pairing', () => {
  it('matches capture times within 2 s, or both missing', () => {
    expect(captureTimesMatch('2026-11-14T16:02:11', '2026-11-14T16:02:13')).toBe(true);
    expect(captureTimesMatch('2026-11-14T16:02:11', '2026-11-14T16:02:14')).toBe(false);
    expect(captureTimesMatch('2026-11-14T23:59:59', '2026-11-15T00:00:01')).toBe(true);
    expect(captureTimesMatch('2026-11-14T16:02:11+01:00', '2026-11-14T16:02:11')).toBe(true);
    expect(captureTimesMatch(null, null)).toBe(true);
    expect(captureTimesMatch(null, '2026-11-14T16:02:11')).toBe(false);
  });

  it('finds candidates by base name, case-insensitively', () => {
    const pairs = pairCandidatesByName([
      { id: 'a', name: 'DSCF1234.RAF' },
      { id: 'b', name: 'dscf1234.jpg' },
      { id: 'c', name: 'DSCF9999.JPG' },
      { id: 'd', name: 'DSCF5555.DNG' },
      { id: 'e', name: 'DSCF5555.JPEG' },
      { id: 'f', name: 'DSCF5555.jpg' },
      { id: 'g', name: 'DSC07777.ARW' },
      { id: 'h', name: 'DSC07777.HIF' },
    ]);
    expect([...pairs]).toEqual([
      ['b', 'a'],
      ['e', 'd'],
      ['h', 'g'],
    ]);
  });

  it('pairs read files by format, name and time', () => {
    const t = '2026-11-14T16:02:11';
    const pairs = findRawJpegPairs([
      { id: '1', name: 'DSCF1.RAF', format: 'raf', capturedAt: t },
      { id: '2', name: 'DSCF1.JPG', format: 'jpeg', capturedAt: '2026-11-14T16:02:12' },
      { id: '3', name: 'DSCF2.RAF', format: 'raf', capturedAt: t },
      { id: '4', name: 'DSCF2.JPG', format: 'jpeg', capturedAt: '2026-11-14T17:00:00' },
      { id: '5', name: 'DSCF3.PNG', format: 'png', capturedAt: t },
      { id: '6', name: 'DSCF3.JPG', format: 'jpeg', capturedAt: t },
      { id: '7', name: 'DSCF4.RAF', format: 'raf', capturedAt: t },
      { id: '8', name: 'DSCF4.HIF', format: 'heic', capturedAt: t },
    ]);
    expect(pairs.map((p) => [p.raw.id, p.jpeg.id])).toEqual([['1', '2'], ['7', '8']]);
  });
});
