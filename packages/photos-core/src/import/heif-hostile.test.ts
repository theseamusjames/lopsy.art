/**
 * Crafted HEIF files that used to make the reader hang or run out of
 * memory on the import path: an `iloc` whose extents take no bytes, and
 * `ipma` and `iref` boxes that repeat one item's entries.
 */

import { describe, expect, it } from 'vitest';
import { readHeif } from './heif';

function u16(n: number): number[] {
  return [(n >> 8) & 255, n & 255];
}

function u32(n: number): number[] {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
}

function box(type: string, payload: readonly number[] | Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + payload.length);
  out.set(u32(out.length), 0);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(payload, 8);
  return out;
}

function join(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const FTYP = box('ftyp', [...'avif'].map((c) => c.charCodeAt(0)).concat(u32(0), [...'mif1avif'].map((c) => c.charCodeAt(0))));
const PITM = box('pitm', [0, 0, 0, 0, ...u16(1)]);
const ISPE = box('ispe', [0, 0, 0, 0, ...u32(640), ...u32(480)]);

/** A HEIF whose `meta` holds `inner` after its primary item. */
function heif(...inner: Uint8Array[]): Uint8Array {
  return join(FTYP, box('meta', join(new Uint8Array([0, 0, 0, 0]), PITM, ...inner)));
}

function timed<T>(run: () => T): { value: T; ms: number } {
  const start = performance.now();
  const value = run();
  return { value, ms: performance.now() - start };
}

describe('hostile HEIF structure', () => {
  it('refuses an iloc whose extents take no bytes', () => {
    // Version 1, offset, length, base and index sizes all 0; 400 items of 65,535 extents each (2.4 KB naming 26 million).
    const items: number[] = [];
    for (let i = 0; i < 400; i++) items.push(...u16(i + 1), 0, 0, 0, 0, ...u16(65_535));
    const iloc = box('iloc', [1, 0, 0, 0, 0, 0, ...u16(400), ...items]);
    const { value, ms } = timed(() => readHeif(heif(iloc)));
    expect(value).not.toBeNull();
    expect(value?.exif).toBeNull();
    expect(ms).toBeLessThan(250);
  });

  it('refuses an iloc extent count the box cannot hold', () => {
    // Version 0, 4-byte offsets and lengths: one extent needs 8 bytes, the box has room for one, it claims 65,535.
    const iloc = box('iloc', [0, 0, 0, 0, 0x44, 0x00, ...u16(1), ...u16(1), 0, 0, ...u16(65_535), ...u32(0), ...u32(1)]);
    const { value, ms } = timed(() => readHeif(heif(iloc)));
    expect(value?.jpeg).toBeNull();
    expect(ms).toBeLessThan(500);
  });

  it('merges an ipma that repeats one item in linear time', () => {
    const entries = 80_000;
    const payload = new Uint8Array(8 + entries * 4);
    payload.set(u32(entries), 4);
    for (let i = 0; i < entries; i++) payload.set([...u16(1), 1, 1], 8 + i * 4);
    const iprp = box('iprp', join(box('ipco', ISPE), box('ipma', payload)));
    const { value, ms } = timed(() => readHeif(heif(iprp)));
    expect(value?.width).toBe(640);
    expect(ms).toBeLessThan(1000);
  });

  it('merges an iref that repeats one item in linear time', () => {
    const refs: Uint8Array[] = [];
    for (let i = 0; i < 50_000; i++) refs.push(box('thmb', [...u16(2), ...u16(1), ...u16(1)]));
    const iref = box('iref', join(new Uint8Array([0, 0, 0, 0]), ...refs));
    const { value, ms } = timed(() => readHeif(heif(iref)));
    expect(value).not.toBeNull();
    expect(ms).toBeLessThan(1000);
  });
});
