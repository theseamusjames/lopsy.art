/**
 * A small DNG camera profile (`.dcp`) writer for tests, from the DNG
 * specification: a little-endian TIFF with the magic number 0x4352
 * ("IIRC") in place of 42 and one IFD of profile tags. Only what the tests
 * need: ASCII, SHORT, LONG, SRATIONAL and FLOAT values.
 */

export type DcpValue =
  | { readonly ascii: string }
  | { readonly short: number }
  | { readonly long: readonly number[] }
  | { readonly srational: readonly number[] }
  | { readonly float: readonly number[] };

export const DCP_TAGS = {
  uniqueCameraModel: 50708,
  colorMatrix1: 50721,
  colorMatrix2: 50722,
  calibrationIlluminant1: 50778,
  calibrationIlluminant2: 50779,
  profileName: 50936,
  hueSatMapDims: 50937,
  hueSatMapData1: 50938,
  hueSatMapData2: 50939,
  profileToneCurve: 50940,
  /** 0..3; 3, "no restrictions", is the one that lets a profile develop a photo that is not a DNG. */
  profileEmbedPolicy: 50941,
  lookTableDims: 50981,
  lookTableData: 50982,
} as const;

/** The file's bytes, its tags in ascending order. */
export function writeDcp(tags: ReadonlyMap<number, DcpValue> | readonly (readonly [number, DcpValue])[], magic = 0x4352): Uint8Array {
  const entries = [...(tags instanceof Map ? tags.entries() : (tags as readonly (readonly [number, DcpValue])[]))].sort((a, b) => a[0] - b[0]);
  const encoded = entries.map(([tag, value]): { tag: number; type: number; count: number; bytes: Uint8Array } => {
    if ('ascii' in value) {
      const text = new TextEncoder().encode(value.ascii + '\0');
      return { tag, type: 2, count: text.length, bytes: text };
    }
    if ('short' in value) {
      const b = new Uint8Array(2);
      new DataView(b.buffer).setUint16(0, value.short, true);
      return { tag, type: 3, count: 1, bytes: b };
    }
    if ('long' in value) {
      const b = new Uint8Array(4 * value.long.length);
      value.long.forEach((v, i) => new DataView(b.buffer).setUint32(4 * i, v, true));
      return { tag, type: 4, count: value.long.length, bytes: b };
    }
    if ('srational' in value) {
      const b = new Uint8Array(8 * value.srational.length);
      const view = new DataView(b.buffer);
      value.srational.forEach((v, i) => {
        view.setInt32(8 * i, Math.round(v * 10000), true);
        view.setInt32(8 * i + 4, 10000, true);
      });
      return { tag, type: 10, count: value.srational.length, bytes: b };
    }
    const b = new Uint8Array(4 * value.float.length);
    value.float.forEach((v, i) => new DataView(b.buffer).setFloat32(4 * i, v, true));
    return { tag, type: 11, count: value.float.length, bytes: b };
  });
  const head = 8 + 2 + 12 * encoded.length + 4;
  const dataSize = encoded.reduce((n, e) => n + (e.bytes.length > 4 ? e.bytes.length : 0), 0);
  const out = new Uint8Array(head + dataSize);
  const view = new DataView(out.buffer);
  out.set([0x49, 0x49]);
  view.setUint16(2, magic, true);
  view.setUint32(4, 8, true);
  view.setUint16(8, encoded.length, true);
  let at = head;
  encoded.forEach((e, i) => {
    const p = 10 + 12 * i;
    view.setUint16(p, e.tag, true);
    view.setUint16(p + 2, e.type, true);
    view.setUint32(p + 4, e.count, true);
    if (e.bytes.length <= 4) out.set(e.bytes, p + 8);
    else {
      view.setUint32(p + 8, at, true);
      out.set(e.bytes, at);
      at += e.bytes.length;
    }
  });
  return out;
}

/** A hue/saturation table of `hue × sat × val` cells, each `[hueShift, satScale, valScale]`. */
export function hsvTable(hue: number, sat: number, val: number, cell: (h: number, s: number, v: number) => readonly [number, number, number]): number[] {
  const out: number[] = [];
  for (let v = 0; v < val; v++) for (let h = 0; h < hue; h++) for (let s = 0; s < sat; s++) out.push(...cell(h, s, v));
  return out;
}
