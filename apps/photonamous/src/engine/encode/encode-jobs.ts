/**
 * A session's pictures on an instance of the engine's module: the
 * worker's (`encode-worker.ts`), or the page's when the worker cannot
 * start (`export-encoder.ts`). The same calls either way, so the file is
 * the same.
 */

import { PICTURE_16, PICTURE_HDR, type AssembledFile, type EncodeResult, type PicturePart, type PictureSpec } from './encode-worker-protocol';

/** An `ExportPicture` as a session uses it. */
export interface ExportPictureLike {
  writeU16(x: number, y: number, width: number, height: number, pixels: Uint16Array): void;
  writeF32(x: number, y: number, width: number, height: number, pixels: Float32Array): void;
  writeU8(x: number, y: number, width: number, height: number, pixels: Uint8Array): void;
  encodePng16(pixelSpace: number, fileSpace: number): Uint8Array;
  encodeTiff16(pixelSpace: number, fileSpace: number): Uint8Array;
  encodePqPng(sdrWhiteNits: number): Uint8Array;
  free(): void;
}

/** A gain map as `ExportPicture.gainMap` answers it. */
export interface GainMapLike {
  readonly width: number;
  readonly height: number;
  readonly metadata: ArrayLike<number>;
  toJpeg(quality: number): Uint8Array;
  free(): void;
}

/** What a session calls: the module's `ExportPicture`, the same on both builds. */
export interface PictureGlue {
  newPicture(kind: number, width: number, height: number): ExportPictureLike;
  gainMap(hdr: ExportPictureLike, sdr: ExportPictureLike, sdrSpace: number, scale: number): GainMapLike;
}

/** The glue over a module's exports. */
export function pictureGlue(wasm: {
  ExportPicture: { new (kind: number, width: number, height: number): ExportPictureLike; gainMap(hdr: never, sdr: never, sdrSpace: number, scale: number): GainMapLike };
}): PictureGlue {
  return {
    newPicture: (kind, width, height) => new wasm.ExportPicture(kind, width, height),
    gainMap: (hdr, sdr, sdrSpace, scale) => wasm.ExportPicture.gainMap(hdr as never, sdr as never, sdrSpace, scale),
  };
}

/** A session's pictures: parts written, one file encoded, then freed. */
export interface Pictures {
  write(picture: number, part: PicturePart): void;
  /** The file, freeing every picture (an encode spends the ones it encodes). */
  encode(file: AssembledFile): EncodeResult;
  /** Frees every picture not yet spent. */
  free(): void;
}

export function createPictures(glue: PictureGlue, specs: readonly PictureSpec[]): Pictures {
  const pictures: (ExportPictureLike | null)[] = [];
  const free = (): void => {
    for (const [i, picture] of pictures.entries()) {
      picture?.free();
      pictures[i] = null;
    }
  };
  try {
    for (const spec of specs) pictures.push(glue.newPicture(spec.kind, spec.width, spec.height));
  } catch (err) {
    free();
    throw err;
  }
  /** Picture `index`, taken out of the session: whatever happens to it, the session no longer frees it. */
  const take = (index: number): ExportPictureLike => {
    const picture = pictures[index];
    if (!picture) throw new Error(`The session has no picture ${index}`);
    pictures[index] = null;
    return picture;
  };
  return {
    write(index, part) {
      const picture = pictures[index];
      if (!picture) throw new Error(`The session has no picture ${index}`);
      const { x, y, width, height, pixels } = part;
      if (pixels instanceof Uint16Array && specs[index]?.kind === PICTURE_16) picture.writeU16(x, y, width, height, pixels);
      else if (pixels instanceof Float32Array && specs[index]?.kind === PICTURE_HDR) picture.writeF32(x, y, width, height, pixels);
      else if (pixels instanceof Uint8Array) picture.writeU8(x, y, width, height, pixels);
      else throw new Error(`A part of picture ${index} is of another kind`);
    },
    encode(file) {
      try {
        switch (file.kind) {
          case 'tiff16':
            return { kind: 'file', bytes: take(file.picture).encodeTiff16(file.pixelSpace, file.colorSpace) };
          case 'png16':
            return { kind: 'file', bytes: take(file.picture).encodePng16(file.pixelSpace, file.colorSpace) };
          case 'pq-png':
            return { kind: 'file', bytes: take(file.picture).encodePqPng(file.sdrWhiteNits) };
          case 'gain-map': {
            if (!pictures[file.hdr] || !pictures[file.sdr] || file.hdr === file.sdr) throw new Error('A gain map needs two pictures of the session');
            const map = glue.gainMap(take(file.hdr), take(file.sdr), file.sdrSpace, file.scale);
            try {
              return { kind: 'gain-map', map: { jpeg: map.toJpeg(file.quality), metadata: Float64Array.from(map.metadata), width: map.width, height: map.height } };
            } finally {
              map.free();
            }
          }
        }
      } finally {
        free();
      }
    },
    free,
  };
}
