/** Reads the files the app wrote, for the specs that check them: a stored zip's entries and a JPEG's size. */

const END = Buffer.from([0x50, 0x4b, 0x05, 0x06]);

/** The bytes of a stored zip's entries, by name, in the order of its central directory. */
export function zipEntries(bytes: Buffer): Map<string, Buffer> {
  const end = bytes.lastIndexOf(END);
  const count = bytes.readUInt16LE(end + 10);
  let offset = bytes.readUInt32LE(end + 16);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    const size = bytes.readUInt32LE(offset + 24);
    const nameLength = bytes.readUInt16LE(offset + 28);
    const local = bytes.readUInt32LE(offset + 42);
    const name = bytes.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    const data = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    out.set(name, bytes.subarray(data, data + size));
    offset += 46 + nameLength + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
  }
  return out;
}

/** The names in a zip's central directory. */
export function zipNames(bytes: Buffer): string[] {
  return [...zipEntries(bytes).keys()];
}

/** The pixel size in a JPEG's first SOF marker. */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  const view = Buffer.from(bytes);
  let at = 2;
  while (at + 9 < view.length) {
    const marker = view[at + 1] ?? 0;
    if (marker >= 0xc0 && marker <= 0xc3) return { height: view.readUInt16BE(at + 5), width: view.readUInt16BE(at + 7) };
    at += 2 + view.readUInt16BE(at + 2);
  }
  return null;
}
