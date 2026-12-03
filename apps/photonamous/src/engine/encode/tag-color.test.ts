import { describe, expect, it } from 'vitest';
import { withJpegIccProfile, withPngColorTag } from '@lopsy/image-metadata';
import { withoutJpegIccProfile, withoutPngColorChunks } from '@lopsy/photos-core/export/color-tag';
import { TAG_HEAD_BYTES, tagFileColor } from './tag-color';

const ICC = { name: 'Display P3', data: Uint8Array.from({ length: 200 }, (_, i) => i % 251) };

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  new DataView(out.buffer).setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** A PNG's structure (the walkers read no pixels), its image data `dataBytes` long, with the chunks `extra` after IHDR. */
function png(dataBytes: number, extra: Uint8Array[] = []): Uint8Array {
  return concat([
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    chunk('IHDR', new Uint8Array(13)),
    ...extra,
    chunk('IDAT', Uint8Array.from({ length: dataBytes }, (_, i) => i % 256)),
    chunk('IEND', new Uint8Array()),
  ]);
}

function segment(marker: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + payload.length);
  out[0] = 0xff;
  out[1] = marker;
  out[2] = ((payload.length + 2) >> 8) & 0xff;
  out[3] = (payload.length + 2) & 0xff;
  out.set(payload, 4);
  return out;
}

/** A JPEG's structure: JFIF, an sRGB profile as Chromium writes one, then a scan `scanBytes` long. */
function jpeg(scanBytes: number): Uint8Array {
  const text = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  return concat([
    Uint8Array.of(0xff, 0xd8),
    segment(0xe0, concat([text('JFIF\0'), new Uint8Array(9)])),
    segment(0xe2, concat([text('ICC_PROFILE\0'), Uint8Array.of(1, 1), new Uint8Array(100)])),
    segment(0xda, new Uint8Array(10)),
    Uint8Array.from({ length: scanBytes }, (_, i) => i % 255),
    Uint8Array.of(0xff, 0xd9),
  ]);
}

async function bytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

describe('tagFileColor', () => {
  it('tags a large PNG from its head alone, as the whole file would be tagged', async () => {
    const file = png(TAG_HEAD_BYTES * 3);
    const blob = new Blob([file as BlobPart], { type: 'image/png' });
    expect(await bytes(await tagFileColor(blob, ICC, { replace: false, pngSrgbChunk: false }))).toEqual(withPngColorTag(file, ICC));
    expect(await bytes(await tagFileColor(blob, ICC, { replace: false, pngSrgbChunk: true }))).toEqual(withPngColorTag(file));
  });

  it('replaces a large JPEG’s own profile from its head alone, as the whole file would', async () => {
    const file = jpeg(TAG_HEAD_BYTES * 3);
    const blob = new Blob([file as BlobPart], { type: 'image/jpeg' });
    const out = await bytes(await tagFileColor(blob, ICC, { replace: true, pngSrgbChunk: false }));
    expect(out).toEqual(withJpegIccProfile(withoutJpegIccProfile(file), ICC));
    expect(out.length).not.toBe(file.length);
  });

  it('leaves a file the encoder tagged as it is, unless told to replace the tag', async () => {
    const tagged = png(TAG_HEAD_BYTES * 2, [chunk('sRGB', Uint8Array.of(0))]);
    const blob = new Blob([tagged as BlobPart], { type: 'image/png' });
    expect(await tagFileColor(blob, ICC, { replace: false, pngSrgbChunk: false })).toBe(blob);
    const replaced = await bytes(await tagFileColor(blob, ICC, { replace: true, pngSrgbChunk: false }));
    expect(replaced).toEqual(withPngColorTag(withoutPngColorChunks(tagged), ICC));
    const jpegBlob = new Blob([jpeg(TAG_HEAD_BYTES * 2) as BlobPart], { type: 'image/jpeg' });
    expect(await tagFileColor(jpegBlob, ICC, { replace: false, pngSrgbChunk: false })).toBe(jpegBlob);
  });

  it('tags a small file whole, and returns any other kind of file as it was', async () => {
    const file = png(100);
    const out = await bytes(await tagFileColor(new Blob([file as BlobPart], { type: 'image/png' }), ICC, { replace: false, pngSrgbChunk: false }));
    expect(out).toEqual(withPngColorTag(file, ICC));
    const tiff = new Blob([Uint8Array.of(1, 2, 3) as BlobPart], { type: 'image/tiff' });
    expect(await tagFileColor(tiff, ICC, { replace: true, pngSrgbChunk: false })).toBe(tiff);
  });
});
