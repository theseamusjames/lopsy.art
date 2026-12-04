import { describe, expect, it } from 'vitest';
import { createPictures, type ExportPictureLike, type GainMapLike, type PictureGlue } from './encode-jobs';
import { PICTURE_16, PICTURE_8, PICTURE_HDR } from './encode-worker-protocol';

/** Pictures that record their calls, answer an encode with its name's length and last argument, and say when freed. */
function glue(failAt: number | null = null) {
  const calls: string[] = [];
  let made = 0;
  const newPicture = (kind: number, width: number, height: number): ExportPictureLike => {
    const n = made++;
    if (n === failAt) throw new Error('not enough memory');
    const name = `picture ${n}`;
    calls.push(`${name}: new ${kind} ${width}×${height}`);
    const file =
      (method: string) =>
      (...args: number[]): Uint8Array => {
        calls.push(`${name}: ${method} ${args.join(' ')}`);
        return Uint8Array.of(method.length, args.at(-1) ?? 0);
      };
    return {
      writeU16: (x, y, w, h) => void calls.push(`${name}: writeU16 ${x} ${y} ${w}×${h}`),
      writeF32: (x, y, w, h) => void calls.push(`${name}: writeF32 ${x} ${y} ${w}×${h}`),
      writeU8: (x, y, w, h) => void calls.push(`${name}: writeU8 ${x} ${y} ${w}×${h}`),
      encodePng16: file('encodePng16'),
      encodeTiff16: file('encodeTiff16'),
      encodePqPng: file('encodePqPng'),
      free: () => void calls.push(`${name}: free`),
    };
  };
  const gainMap = (): GainMapLike => ({ width: 2, height: 1, metadata: [1, 2, 3, 4, 5, 6, 7], toJpeg: (quality: number) => Uint8Array.of(quality), free: () => void calls.push('map: free') });
  const pictureGlueFake: PictureGlue = { newPicture, gainMap };
  return { glue: pictureGlueFake, calls };
}

describe('createPictures', () => {
  it('writes each part into its picture by kind, and encodes the file with the pixels’ space, then the file’s', () => {
    const { glue: g, calls } = glue();
    const pictures = createPictures(g, [{ kind: PICTURE_16, width: 4, height: 2 }]);
    pictures.write(0, { x: 0, y: 1, width: 4, height: 1, pixels: new Uint16Array(16) });
    expect(pictures.encode({ kind: 'tiff16', picture: 0, colorSpace: 1, pixelSpace: 0 })).toEqual({ kind: 'file', bytes: Uint8Array.of(12, 1) });
    // The encode spent the picture: it is not freed again.
    pictures.free();
    expect(calls).toEqual(['picture 0: new 0 4×2', 'picture 0: writeU16 0 1 4×1', 'picture 0: encodeTiff16 0 1']);
  });

  it('makes a gain map of two pictures and frees what the encode did not spend', () => {
    const { glue: g, calls } = glue();
    const pictures = createPictures(g, [
      { kind: PICTURE_HDR, width: 4, height: 2 },
      { kind: PICTURE_8, width: 4, height: 2 },
      { kind: PICTURE_16, width: 4, height: 2 },
    ]);
    pictures.write(0, { x: 0, y: 0, width: 4, height: 2, pixels: new Float32Array(32) });
    pictures.write(1, { x: 0, y: 0, width: 4, height: 2, pixels: new Uint8Array(32) });
    const result = pictures.encode({ kind: 'gain-map', hdr: 0, sdr: 1, sdrSpace: 0, scale: 2, quality: 90 });
    expect(result).toEqual({ kind: 'gain-map', map: { jpeg: Uint8Array.of(90), metadata: Float64Array.of(1, 2, 3, 4, 5, 6, 7), width: 2, height: 1 } });
    expect(calls.slice(3)).toEqual(['picture 0: writeF32 0 0 4×2', 'picture 1: writeU8 0 0 4×2', 'map: free', 'picture 2: free']);
  });

  it('refuses a part of another kind than its picture', () => {
    const { glue: g } = glue();
    const pictures = createPictures(g, [{ kind: PICTURE_16, width: 4, height: 2 }]);
    expect(() => pictures.write(0, { x: 0, y: 0, width: 4, height: 2, pixels: new Float32Array(32) })).toThrow('another kind');
    expect(() => pictures.write(1, { x: 0, y: 0, width: 4, height: 2, pixels: new Uint16Array(32) })).toThrow('no picture 1');
  });

  it('frees the pictures already made when one cannot be', () => {
    const { glue: g, calls } = glue(1);
    expect(() => createPictures(g, [{ kind: PICTURE_HDR, width: 4, height: 2 }, { kind: PICTURE_8, width: 4, height: 2 }])).toThrow('not enough memory');
    expect(calls).toEqual(['picture 0: new 1 4×2', 'picture 0: free']);
  });
});
