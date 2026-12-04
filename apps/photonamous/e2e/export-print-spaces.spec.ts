import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from './test';
import { decodeInPage, decodePng, decodeTiff, editHarnessRecipe, harnessExport, harnessPreview, openInHarness, regionDifference, regionStats, type Decoded, type Rect } from './export-photo';

/**
 * The print spaces: Adobe RGB (1998) compatible (JPEG, PNG and TIFF) and
 * ProPhoto, ROMM RGB (16-bit PNG and TIFF only). A picture of flat sRGB
 * patches is exported through the app's export path (the Edit harness's
 * export renderer) in sRGB and in each print space, and each file is read
 * back here: its profile is the space's, by name, and its numbers are the
 * sRGB file's taken into the space by the published primaries and curves,
 * worked out below independently of the engine (an sRGB photo with no edit
 * is inside both spaces, so the engine only converts it). The files the
 * app writes are read by the test; the app itself never decodes pixels in
 * TypeScript.
 */

declare global {
  interface Window {
    __photonamousTiles?: { finished: boolean };
  }
}

// ---- the colour maths, from the spaces' definitions ---------------------------

type V3 = [number, number, number];
type M3 = [V3, V3, V3];

const D65: [number, number] = [0.3127, 0.329];
/** ROMM RGB's white: the ICC connection space's D50, as its profile's header holds it. */
const D50_XYZ: V3 = [63190 / 65536, 1, 54061 / 65536];
const SRGB: [number, number][] = [
  [0.64, 0.33],
  [0.3, 0.6],
  [0.15, 0.06],
];
const ADOBE: [number, number][] = [
  [0.64, 0.33],
  [0.21, 0.71],
  [0.15, 0.06],
];
const ROMM: [number, number][] = [
  [0.7347, 0.2653],
  [0.1596, 0.8404],
  [0.0366, 0.0001],
];

const xyToXyz = ([x, y]: [number, number]): V3 => [x / y, 1, (1 - x - y) / y];
const mul = (a: M3, b: M3): M3 => a.map((row) => [0, 1, 2].map((c) => row[0] * b[0][c] + row[1] * b[1][c] + row[2] * b[2][c])) as M3;
const apply = (m: M3, v: V3): V3 => m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]) as V3;
function invert(m: M3): M3 {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  return [
    [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
    [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
    [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
  ];
}
function rgbToXyz(primaries: [number, number][], white: V3): M3 {
  const p = primaries.map(xyToXyz);
  const cols: M3 = [
    [p[0][0], p[1][0], p[2][0]],
    [p[0][1], p[1][1], p[2][1]],
    [p[0][2], p[1][2], p[2][2]],
  ];
  const s = apply(invert(cols), white);
  return cols.map((row) => [row[0] * s[0], row[1] * s[1], row[2] * s[2]]) as M3;
}
const BRADFORD: M3 = [
  [0.8951, 0.2664, -0.1614],
  [-0.7502, 1.7135, 0.0367],
  [0.0389, -0.0685, 1.0296],
];
function adapt(from: V3, to: V3): M3 {
  const a = apply(BRADFORD, from);
  const b = apply(BRADFORD, to);
  const scale: M3 = [
    [b[0] / a[0], 0, 0],
    [0, b[1] / a[1], 0],
    [0, 0, b[2] / a[2]],
  ];
  return mul(invert(BRADFORD), mul(scale, BRADFORD));
}

const d65 = xyToXyz(D65);
const SRGB_TO_ADOBE = mul(invert(rgbToXyz(ADOBE, d65)), rgbToXyz(SRGB, d65));
const SRGB_TO_ROMM = mul(invert(rgbToXyz(ROMM, D50_XYZ)), mul(adapt(d65, D50_XYZ), rgbToXyz(SRGB, d65)));

const srgbDecode = (e: number) => (e <= 0.04045 ? e / 12.92 : ((e + 0.055) / 1.055) ** 2.4);
const adobeEncode = (v: number) => Math.max(0, v) ** (256 / 563);
const rommEncode = (v: number) => (v < 1 / 512 ? 16 * v : v ** (1 / 1.8));
const adobeDecode = (e: number) => Math.max(0, e) ** (563 / 256);
const rommDecode = (e: number) => (e < 16 / 512 ? e / 16 : e ** 1.8);

/**
 * One half-float step at 1.0 (2^-11), in linear light. The working space
 * carries half floats, so a channel the conversion puts at exactly 0 (sRGB's
 * red is Adobe RGB's red: its green and blue there are 0) comes out within
 * about this of 0, on either side, and which side is the GPU's rounding: at
 * or below 0 on SwiftShader, which clips to 0, just above it on a real GPU
 * (measured on an Apple GPU through WebGPU, 3 Dec). Adobe RGB's curve is a
 * pure power with no linear toe, so 5e-5 above 0 encodes to 0.011, about
 * three 8-bit levels, where sRGB's toe would keep it under one. A channel
 * whose light is within this step of the wanted light is the wanted colour.
 */
const HALF_STEP = 2 ** -11;

/** An sRGB-encoded colour (0..1) as `space` encodes it. */
function inSpace(srgb: V3, space: 'adobe-rgb' | 'prophoto'): V3 {
  const linear = srgb.map(srgbDecode) as V3;
  return space === 'adobe-rgb' ? (apply(SRGB_TO_ADOBE, linear).map(adobeEncode) as V3) : (apply(SRGB_TO_ROMM, linear).map(rommEncode) as V3);
}

// ---- reading the files' profiles ----------------------------------------------

/** An ICC profile's `desc`: v4's multiLocalizedUnicode or v2's textDescription. */
function iccDescription(icc: Buffer): string {
  expect(icc.subarray(36, 40).toString('latin1')).toBe('acsp');
  const count = icc.readUInt32BE(128);
  for (let i = 0; i < count; i++) {
    const at = 132 + i * 12;
    if (icc.subarray(at, at + 4).toString('latin1') !== 'desc') continue;
    const tag = icc.subarray(icc.readUInt32BE(at + 4), icc.readUInt32BE(at + 4) + icc.readUInt32BE(at + 8));
    if (tag.subarray(0, 4).toString('latin1') === 'mluc') {
      const length = tag.readUInt32BE(20);
      const offset = tag.readUInt32BE(24);
      return Buffer.from(tag.subarray(offset, offset + length)).swap16().toString('utf16le');
    }
    return tag.subarray(12, 12 + tag.readUInt32BE(8) - 1).toString('latin1');
  }
  throw new Error('no desc tag');
}

function pngChunks(bytes: Buffer): { type: string; data: Buffer }[] {
  const out: { type: string; data: Buffer }[] = [];
  let at = 8;
  while (at + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(at);
    out.push({ type: bytes.subarray(at + 4, at + 8).toString('latin1'), data: bytes.subarray(at + 8, at + 8 + length) });
    at += 12 + length;
  }
  return out;
}

/** A PNG's `iCCP`: its name and its profile; no `cICP` or `sRGB` beside it (neither print space has H.273 code points). */
function pngProfile(bytes: Buffer): { name: string; icc: Buffer } {
  const chunks = pngChunks(bytes);
  expect(chunks.filter((c) => ['sRGB', 'iCCP', 'cICP'].includes(c.type)).map((c) => c.type)).toEqual(['iCCP']);
  const iccp = chunks.find((c) => c.type === 'iCCP')?.data ?? Buffer.alloc(0);
  const nul = iccp.indexOf(0);
  return { name: iccp.subarray(0, nul).toString('latin1'), icc: inflateSync(iccp.subarray(nul + 2)) };
}

function jpegProfile(bytes: Buffer): Buffer | null {
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1] ?? 0;
    if (marker === 0xda) return null;
    const length = bytes.readUInt16BE(at + 2);
    const body = bytes.subarray(at + 4, at + 2 + length);
    if (marker === 0xe2 && body.subarray(0, 12).toString('latin1') === 'ICC_PROFILE\0') return body.subarray(14);
    at += 2 + length;
  }
  return null;
}

/** How many APP2 ICC_PROFILE segments a JPEG has before its scan. */
function jpegProfileCount(bytes: Buffer): number {
  let at = 2;
  let count = 0;
  while (at + 4 <= bytes.length && bytes[at] === 0xff && bytes[at + 1] !== 0xda) {
    const length = bytes.readUInt16BE(at + 2);
    if (bytes[at + 1] === 0xe2 && bytes.subarray(at + 4, at + 16).toString('latin1') === 'ICC_PROFILE\0') count += 1;
    at += 2 + length;
  }
  return count;
}

/** The engine's TIFF's ICC profile (tag 34675). */
function tiffProfile(bytes: Buffer): Buffer {
  const ifd = bytes.readUInt32LE(4);
  const count = bytes.readUInt16LE(ifd);
  for (let i = 0; i < count; i++) {
    const at = ifd + 2 + i * 12;
    if (bytes.readUInt16LE(at) !== 34675) continue;
    const length = bytes.readUInt32LE(at + 4);
    const offset = bytes.readUInt32LE(at + 8);
    return bytes.subarray(offset, offset + length);
  }
  throw new Error('no ICC profile in the TIFF');
}

// ---- the picture --------------------------------------------------------------

/** Six flat sRGB patches, 400 pixels square, three across and two down. */
const PATCHES: { readonly name: string; readonly hex: string }[] = [
  { name: 'red', hex: '#ff0000' },
  { name: 'orange', hex: '#d0582a' },
  { name: 'teal', hex: '#2a8a6a' },
  { name: 'grey', hex: '#808080' },
  { name: 'green', hex: '#30c040' },
  { name: 'blue', hex: '#3050d0' },
];
const SIDE = 400;
const WIDTH = SIDE * 3;
const HEIGHT = SIDE * 2;

/** The middle of patch `i`, away from its edges. */
function middle(i: number): Rect {
  return { x: (i % 3) * SIDE + SIDE / 2 - 20, y: Math.floor(i / 3) * SIDE + SIDE / 2 - 20, width: 40, height: 40 };
}

async function patches(page: Page): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const bytes = await page.evaluate(
    async ({ colours, side }) => {
      const canvas = new OffscreenCanvas(side * 3, side * 2);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      colours.forEach((hex, i) => {
        ctx.fillStyle = hex;
        ctx.fillRect((i % 3) * side, Math.floor(i / 3) * side, side, side);
      });
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },
    { colours: PATCHES.map((p) => p.hex), side: SIDE },
  );
  return { name: 'patches.png', mimeType: 'image/png', buffer: Buffer.from(bytes) };
}

/** Each patch's mean in `image`, scaled to 0..1 by `full` (65535 or 255). */
function means(image: Decoded, full: number): V3[] {
  expect([image.width, image.height]).toEqual([WIDTH, HEIGHT]);
  return PATCHES.map((_, i) => regionStats(image, middle(i)).mean.map((v) => v / full) as V3);
}

const PNG16 = { format: 'png', pngDepth: 16, metadata: 'none', quality: 1 };
const TIFF = { format: 'tiff', metadata: 'none' };
const JPEG = { format: 'jpeg', metadata: 'none', quality: 0.95 };

/**
 * Each patch of `file` against the sRGB file's taken into `space`, within
 * `tolerance` (0..1, encoded) on every channel, or within `HALF_STEP` of
 * its light.
 */
function expectInSpace(label: string, file: V3[], srgb: V3[], space: 'adobe-rgb' | 'prophoto', tolerance: number): void {
  const decode = space === 'adobe-rgb' ? adobeDecode : rommDecode;
  PATCHES.forEach((patch, i) => {
    const want = inSpace(srgb[i] ?? [0, 0, 0], space);
    const got = file[i] ?? [0, 0, 0];
    const off = Math.max(
      ...got.map((v, c) => {
        const wanted = want[c] ?? 0;
        return Math.abs(decode(v) - decode(wanted)) <= HALF_STEP ? 0 : Math.abs(v - wanted);
      }),
    );
    console.log(`${label} ${patch.name}: ${got.map((v) => v.toFixed(4)).join(', ')} (want ${want.map((v) => v.toFixed(4)).join(', ')}, off ${off.toFixed(4)})`);
    expect.soft(off, `${label}: ${patch.name}`).toBeLessThanOrEqual(tolerance);
  });
}

test.describe('the print spaces', () => {
  test.setTimeout(10 * 60_000);

  test('each file is tagged with its space and holds the colours in its numbers', async ({ page }) => {
    await page.goto('/edit-harness.html');
    await openInHarness(page, await patches(page));
    const canPrint = await harnessExport(page, { ...PNG16, colorSpace: 'adobe-rgb' }).then(
      () => true,
      (err: unknown) => {
        console.log(`print spaces refused: ${String(err)}`);
        return false;
      },
    );
    test.skip(!canPrint, 'this GPU renders in 8 bits: no working space, no print spaces');

    // The patches as they were drawn, which the sRGB file holds: the reference each print space is worked out from.
    const srgb = PATCHES.map((patch) => [1, 3, 5].map((at) => parseInt(patch.hex.slice(at, at + 2), 16) / 255) as V3);
    const srgbFile = means(decodePng(await harnessExport(page, { ...PNG16, colorSpace: 'srgb' })), 65535);
    PATCHES.forEach((patch, i) => {
      expect(Math.max(...(srgb[i] ?? [0, 0, 0]).map((v, c) => Math.abs(v - (srgbFile[i]?.[c] ?? 0)))), `sRGB ${patch.name}`).toBeLessThanOrEqual(0.002);
    });

    // 16 bits: within a few parts in a thousand (the working space's half floats).
    const adobePng = await harnessExport(page, { ...PNG16, colorSpace: 'adobe-rgb' });
    const adobePngProfile = pngProfile(adobePng);
    expect(adobePngProfile.name).toBe('Adobe RGB (1998) compatible');
    expect(iccDescription(adobePngProfile.icc)).toBe('Adobe RGB (1998) compatible');
    expectInSpace('Adobe RGB PNG', means(decodePng(adobePng), 65535), srgb, 'adobe-rgb', 0.003);

    const rommPng = await harnessExport(page, { ...PNG16, colorSpace: 'prophoto' });
    const rommPngProfile = pngProfile(rommPng);
    expect(rommPngProfile.name).toBe('ROMM RGB (ProPhoto compatible)');
    expect(iccDescription(rommPngProfile.icc)).toBe('ROMM RGB (ProPhoto compatible)');
    expectInSpace('ProPhoto PNG', means(decodePng(rommPng), 65535), srgb, 'prophoto', 0.003);

    const rommTiff = await harnessExport(page, { ...TIFF, colorSpace: 'prophoto' });
    expect(iccDescription(tiffProfile(rommTiff))).toBe('ROMM RGB (ProPhoto compatible)');
    expectInSpace('ProPhoto TIFF', means(decodeTiff(rommTiff), 65535), srgb, 'prophoto', 0.003);

    const adobeTiff = await harnessExport(page, { ...TIFF, colorSpace: 'adobe-rgb' });
    expect(iccDescription(tiffProfile(adobeTiff))).toBe('Adobe RGB (1998) compatible');
    expectInSpace('Adobe RGB TIFF', means(decodeTiff(adobeTiff), 65535), srgb, 'adobe-rgb', 0.003);

    // 8 bits, drawn on an sRGB canvas with the engine rendering for the file: within a JPEG's rounding.
    const adobeJpeg = await harnessExport(page, { ...JPEG, colorSpace: 'adobe-rgb' });
    const jpegIcc = jpegProfile(adobeJpeg);
    expect(jpegIcc, 'the JPEG carries a profile').not.toBeNull();
    expect(jpegProfileCount(adobeJpeg), 'one profile: the browser’s own sRGB tag is taken out').toBe(1);
    expect(iccDescription(jpegIcc ?? Buffer.alloc(0))).toBe('Adobe RGB (1998) compatible');
    expectInSpace('Adobe RGB JPEG', means(await decodeInPage(page, adobeJpeg), 255), srgb, 'adobe-rgb', 4 / 255);

    const adobePng8 = await harnessExport(page, { ...PNG16, pngDepth: 8, colorSpace: 'adobe-rgb' });
    expect(pngProfile(adobePng8).name).toBe('Adobe RGB (1998) compatible');
    expectInSpace('Adobe RGB 8-bit PNG', means(decodePng(adobePng8), 255), srgb, 'adobe-rgb', 1.5 / 255);

    // At another size the browser resizes the engine's picture: still the file's numbers, still tagged.
    const smaller = await harnessExport(page, { ...JPEG, colorSpace: 'adobe-rgb', size: { mode: 'long', px: 600 } });
    expect(iccDescription(jpegProfile(smaller) ?? Buffer.alloc(0))).toBe('Adobe RGB (1998) compatible');
    const half = await decodeInPage(page, smaller);
    expect([half.width, half.height]).toEqual([600, 400]);
    const red = regionStats(half, { x: 90, y: 90, width: 20, height: 20 }).mean.map((v) => v / 255) as V3;
    const wantRed = inSpace([1, 0, 0], 'adobe-rgb');
    expect(Math.max(...red.map((v, c) => Math.abs(v - (wantRed[c] ?? 0)))), 'the resized red').toBeLessThanOrEqual(4 / 255);

    // ProPhoto is never an 8-bit file: it bands.
    const refused = await harnessExport(page, { ...JPEG, colorSpace: 'prophoto' }).then(
      () => null,
      (err: unknown) => String(err),
    );
    expect(refused).toMatch(/ProPhoto \(ROMM RGB\) needs a 16-bit file/);
  });

  test('in tiles, the Adobe RGB JPEG and the ProPhoto TIFF are the whole photo’s', async ({ page }) => {
    await page.goto('/edit-harness.html');
    const file = await patches(page);
    await openInHarness(page, file);
    const canPrint = await harnessExport(page, { ...PNG16, colorSpace: 'prophoto' }).then(
      () => true,
      () => false,
    );
    test.skip(!canPrint, 'this GPU renders in 8 bits: no working space, no print spaces');
    // A little of every pixel-wise stage, so the tiles carry an edit.
    await editHarnessRecipe(page, { tone: { exposure: 0.3, contrast: 20 }, color: { saturation: -10 } });
    const settings = [
      { ...JPEG, colorSpace: 'adobe-rgb' },
      { ...TIFF, colorSpace: 'prophoto' },
    ];
    const whole: Buffer[] = [];
    for (const s of settings) whole.push(await harnessExport(page, s));
    await openInHarness(page, file, '?texture-limit=640');
    await editHarnessRecipe(page, { tone: { exposure: 0.3, contrast: 20 }, color: { saturation: -10 } });
    const tiled: Buffer[] = [];
    for (const s of settings) {
      tiled.push(await harnessExport(page, s));
      expect(await page.evaluate(() => window.__photonamousTiles?.finished), `${s.format} was made in tiles`).toBe(true);
    }
    expect(iccDescription(jpegProfile(tiled[0] ?? Buffer.alloc(0)) ?? Buffer.alloc(0))).toBe('Adobe RGB (1998) compatible');
    expect(iccDescription(tiffProfile(tiled[1] ?? Buffer.alloc(0)))).toBe('ROMM RGB (ProPhoto compatible)');
    const jpeg = regionDifference(await decodeInPage(page, whole[0] ?? Buffer.alloc(0)), await decodeInPage(page, tiled[0] ?? Buffer.alloc(0)), null).outside;
    console.log(`Adobe RGB JPEG, tiles against whole: ${JSON.stringify(jpeg)}`);
    // export-tiles.spec.ts's limits for a JPEG and a 16-bit file on the suite's software GPU, but
    // the JPEG's mean: on a real GPU (an Apple GPU through WebGPU, 3 Dec) the tiles' JPEG is off
    // the whole's by up to 3 levels, 0.09 on average, against under 0.02 on SwiftShader; the sRGB
    // JPEG's tiles are the whole's there (export-tiles.spec.ts). The likely cause, not isolated: Adobe
    // RGB's curve has no linear toe, so light within a half-float step of 0 (HALF_STEP) lands a level
    // or three above 0 or at it by the GPU's rounding, which a tile's draw and the whole's need not
    // share, and the JPEG's quantisation spreads each such pixel over its 8 × 8 block. A tile drawn in
    // the wrong place moves the mean by whole levels and the max past 16.
    expect(jpeg.max).toBeLessThanOrEqual(16);
    expect(jpeg.mean).toBeLessThan(0.15);
    const tiff = regionDifference(decodeTiff(whole[1] ?? Buffer.alloc(0)), decodeTiff(tiled[1] ?? Buffer.alloc(0)), null).outside;
    console.log(`ProPhoto TIFF, tiles against whole: ${JSON.stringify(tiff)}`);
    expect(tiff.max).toBeLessThanOrEqual(2048);
    // Under 0.1 on SwiftShader. On a real GPU (an Apple GPU through WebGPU, 3 Dec) the tiles' TIFF is
    // off the whole's by up to 64 levels of 65,535, 10.2 on average, on main as on this branch: the
    // same near-black rounding as the JPEG's, through ROMM's steep linear toe. A tile in the wrong
    // place moves the mean by thousands of levels.
    expect(tiff.mean).toBeLessThan(16);
  });

  test('the preview’s gamut warning marks what Adobe RGB cannot hold, and ProPhoto has none', async ({ page }) => {
    await page.goto('/edit-harness.html');
    await openInHarness(page, await patches(page));
    const adobe = { ...JPEG, colorSpace: 'adobe-rgb' };
    const plain = await harnessPreview(page, adobe, WIDTH, { gamutWarning: true });
    test.skip(!plain.meta.showsGamutWarning, 'this GPU renders in 8 bits: no working space, no gamut warning');
    // An sRGB photo with no edit is inside Adobe RGB: nothing is marked.
    const unmarked = await decodeInPage(page, (await harnessPreview(page, adobe, WIDTH)).bytes);
    const shown = await decodeInPage(page, plain.bytes);
    expect(regionDifference(shown, unmarked, null).outside.max, 'nothing marked').toBeLessThanOrEqual(2);
    // Adobe RGB's red is sRGB's: more saturation takes the red past it, and the grey stays.
    await editHarnessRecipe(page, { color: { saturation: 60 } });
    const past = await decodeInPage(page, (await harnessPreview(page, adobe, WIDTH, { gamutWarning: true })).bytes);
    const redPatch = regionStats(past, middle(0));
    const greyPatch = regionStats(past, middle(3));
    console.log(`Adobe RGB warning at saturation 60: red ${JSON.stringify(redPatch)}, grey ${JSON.stringify(greyPatch)}`);
    expect(redPatch.mean.every((v) => Math.abs(v - 128) <= 2), 'past Adobe RGB, the red is marked in middle grey').toBe(true);
    expect(regionStats(past, middle(3)).mean.every((v) => Math.abs(v - 128) <= 2), 'the grey patch is grey').toBe(true);
    // ProPhoto holds every colour the editor works in.
    const romm = await harnessPreview(page, { ...PNG16, colorSpace: 'prophoto' }, WIDTH, { gamutWarning: true });
    expect(romm.meta.showsGamutWarning).toBe(false);
  });
});
