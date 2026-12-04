import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE, recipeFromPaths, recipeWithChanges } from '../library/recipe';
import type { Recipe } from '../library/recipe';
import { asset } from '../search/test-support/fixtures';
import type { Version } from '../library/types';
import { exportSidecars } from './export';
import { MAX_XMP_BYTES, readXmp, readXmpText, recipeFromXmp } from './read';
import { matchSidecars } from './sidecars';
import { NESTED_DESCRIPTION_XMP, OTHER_EDITOR_XMP, REJECTED_CROPPED_XMP } from './test-support/samples';
import { escapeXml, writeXmp } from './write';
import { parseXml } from './xml';
import { MemoryAdapter } from '../storage/memory-adapter';
import { readId } from '../core/id';
import type { AssetId } from '../library/types';
import type { VersionId } from '../library/types';

describe('XML subset parser', () => {
  it('resolves namespaces by URI and decodes entities', () => {
    const root = parseXml('<a:x xmlns:a="urn:a" xmlns="urn:d" a:k="1 &lt; 2 &#x263A;" k="&quot;q&quot;"><y>t&amp;<![CDATA[<raw>]]></y></a:x>');
    expect(root?.name).toEqual({ uri: 'urn:a', local: 'x' });
    expect(root?.attributes.find((a) => a.local === 'k' && a.uri === 'urn:a')?.value).toBe('1 < 2 ☺');
    expect(root?.attributes.find((a) => a.local === 'k' && a.uri === '')?.value).toBe('"q"');
    expect(root?.children[0]?.name).toEqual({ uri: 'urn:d', local: 'y' });
    expect(root?.children[0]?.text).toBe('t&<raw>');
    expect(parseXml('<a k="x > y"/>')?.attributes[0]?.value).toBe('x > y');
  });

  it('refuses DOCTYPE, entities, malformed and oversized input', () => {
    const bad = [
      '<!DOCTYPE x [<!ENTITY e "boom">]><x>&e;</x>',
      '<x>&e;</x>',
      '<x><y></x></y>',
      '<x>',
      '<x/><y/>',
      '<p:x/>',
      '<x a="1" a="2"/>',
      '<x a=1/>',
      'text<x/>',
    ];
    for (const b of bad) expect(parseXml(b)).toBeNull();
    expect(parseXml('<x>' + '<y>'.repeat(100) + '</y>'.repeat(100) + '</x>')).toBeNull();
    expect(parseXml('<x/>', { maxChars: 3, maxDepth: 4, maxElements: 4, maxAttributes: 4 })).toBeNull();
  });

  it('does not resolve entities through the object prototype', () => {
    for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(parseXml(`<x>&${name};</x>`)).toBeNull();
      expect(parseXml(`<x a="&${name};"/>`)).toBeNull();
    }
    expect(readXmp(`<x:xmpmeta xmlns:x="adobe:ns:meta/">&constructor;</x:xmpmeta>`)).toBeNull();
  });

  it('caps attributes per element and checks duplicates in linear time', () => {
    const tag = (n: number) => `<x ${Array.from({ length: n }, (_, i) => `a${i}="1"`).join(' ')}/>`;
    expect(parseXml(tag(512))?.attributes).toHaveLength(512);
    expect(parseXml(tag(513))).toBeNull();
    // Nearly 4 MB of attributes in one start tag: refused quickly, not after an O(n^2) scan.
    const huge = tag(300_000);
    expect(huge.length).toBeLessThan(4 * 1024 * 1024);
    const start = performance.now();
    expect(parseXml(huge)).toBeNull();
    expect(performance.now() - start).toBeLessThan(1000);
    expect(parseXml(tag(500), { ...{ maxChars: 1e7, maxDepth: 8, maxElements: 8 }, maxAttributes: 100_000 })).not.toBeNull();
    let seed = 3;
    for (let n = 0; n < 300; n++) {
      const chars = [...OTHER_EDITOR_XMP];
      for (let k = 0; k < 4; k++) {
        seed = (seed * 1103515245 + 12345) >>> 0;
        chars[seed % chars.length] = '<>&"=/ x'[seed % 8] ?? 'x';
      }
      expect(() => readXmp(chars.join(''))).not.toThrow();
    }
  });
});

describe('readXmpText', () => {
  const utf16 = (text: string, littleEndian: boolean, bom: boolean): Uint8Array<ArrayBuffer> => {
    const out = new Uint8Array((bom ? 2 : 0) + text.length * 2);
    const view = new DataView(out.buffer);
    if (bom) view.setUint16(0, 0xfeff, littleEndian);
    for (let i = 0; i < text.length; i++) view.setUint16((bom ? 2 : 0) + i * 2, text.charCodeAt(i), littleEndian);
    return out;
  };

  it('reads UTF-8 and UTF-16 sidecars, with or without a byte-order mark', async () => {
    const utf8 = new TextEncoder().encode(OTHER_EDITOR_XMP);
    expect(await readXmpText(new Blob([utf8]))).toBe(OTHER_EDITOR_XMP);
    expect(await readXmpText(new Blob([Uint8Array.of(0xef, 0xbb, 0xbf), utf8]))).toBe(OTHER_EDITOR_XMP);
    for (const littleEndian of [true, false]) {
      for (const bom of [true, false]) {
        const text = await readXmpText(new Blob([utf16(OTHER_EDITOR_XMP, littleEndian, bom)]));
        expect(text).toBe(OTHER_EDITOR_XMP);
        expect(readXmp(text ?? '')?.rating).toBe(4);
      }
    }
  });

  it('does not read a file too large to be a sidecar', async () => {
    expect(await readXmpText(new Blob([new Uint8Array(MAX_XMP_BYTES + 1)]))).toBeNull();
  });
});

describe('readXmp', () => {
  it("reads another editor's sidecar", () => {
    const x = readXmp(OTHER_EDITOR_XMP);
    expect(x).toMatchObject({
      rating: 4,
      setAside: false,
      label: 'green',
      title: 'Harbour at dusk',
      caption: 'Boats & lights, Boulogne',
      keywords: ['harbour', 'France', 'Boats'],
      recipe: null,
      crop: null,
      orientation: 6,
      edits: {
        'tone.exposure': 0.65,
        'tone.contrast': 12,
        'tone.highlights': -48,
        'tone.shadows': 35,
        'tone.whites': 5,
        'tone.blacks': -10,
        'color.vibrance': 15,
        'color.saturation': -5,
      },
    });
    const recipe = x ? recipeFromXmp(x, 6) : null;
    expect(recipe?.tone).toEqual({ exposure: 0.65, contrast: 12, highlights: -48, shadows: 35, whites: 5, blacks: -10 });
    // RAW Kelvin (Custom 5600 K) without the photo's Kelvin scale cannot be placed against as shot: left as shot.
    expect(recipe?.whiteBalance).toEqual(DEFAULT_RECIPE.whiteBalance);
    expect(recipe?.framing.rotate).toBe(0);
    expect(x ? recipeFromXmp(x, 1)?.framing.rotate : null).toBe(90);
  });

  it('reads a rejected photo, an unknown label and a plain crop, whatever the prefixes', () => {
    const x = readXmp(REJECTED_CROPPED_XMP);
    expect(x).toMatchObject({ rating: 0, setAside: true, label: null, keywords: [] });
    expect(x?.crop?.x).toBeCloseTo(0.2);
    expect(x?.crop?.width).toBeCloseTo(0.5);
    expect(x?.crop?.height).toBeCloseTo(0.8);
    expect(x ? recipeFromXmp(x, 1)?.framing.crop?.y : null).toBeCloseTo(0.1);
    expect(x ? recipeFromXmp(x, 6) : 'x').toBeNull();
  });

  it("reads only the photo's own description, keeps keyword case and title spaces", () => {
    const x = readXmp(NESTED_DESCRIPTION_XMP);
    expect(x).toMatchObject({ rating: 2, label: 'blue', keywords: ['Paris', 'paris'], title: '  Two spaces each side  ' });
    expect(x?.edits['tone.exposure']).toBeCloseTo(0.3);
  });

  it('returns null for what is not XML and nothing for an empty packet', () => {
    expect(readXmp('not xml')).toBeNull();
    const empty = readXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"/>');
    expect(empty).toMatchObject({ rating: null, label: null, keywords: [], recipe: null, edits: {} });
    expect(empty ? recipeFromXmp(empty, 1) : 'x').toBeNull();
  });
});

describe('writeXmp', () => {
  const recipe: Recipe = recipeWithChanges(DEFAULT_RECIPE, {
    'profile.id': 'vivid "quoted" <&>',
    'whiteBalance.mode': 'custom',
    'whiteBalance.temperature': 12,
    'whiteBalance.tint': -3,
    'tone.exposure': -1.25,
    'tone.shadows': 40,
    'color.vibrance': 10,
    'framing.crop': { x: 0.125, y: 0.25, width: 0.5, height: 0.5 },
    'sharpness.amount': 40,
    'sharpness.radius': 1.2,
    'sharpness.edges': 10,
    'noise.luminance': 20,
  });
  const version: Version = {
    id: readId('v1'),
    assetId: readId('w1'),
    name: 'Original',
    recipe,
    createdAt: '',
    thumb: null,
    screen: null,
    deleted: false,
  };
  const a = asset({
    id: readId<AssetId>('w1'),
    rating: 3,
    label: 'purple',
    keywords: ['été', 'a & b', '<tag>'],
    title: 'Title "q"',
    caption: 'line one\nline two',
    primaryVersionId: readId<VersionId>('v1'),
  });

  it('round-trips marks and the exact recipe', () => {
    const text = writeXmp(a, version);
    expect(parseXml(text)).not.toBeNull();
    const x = readXmp(text);
    expect(x).toMatchObject({
      rating: 3,
      setAside: false,
      label: 'purple',
      keywords: ['été', 'a & b', '<tag>'],
      title: 'Title "q"',
      caption: 'line one\nline two',
    });
    expect(x?.recipe).toEqual(recipe);
    expect(x ? recipeFromXmp(x, 6) : null).toEqual(recipe);
    expect(x?.edits).toMatchObject({ 'tone.exposure': -1.25, 'tone.shadows': 40, 'color.vibrance': 10 });
    expect(x?.crop).toEqual({ x: 0.125, y: 0.25, width: 0.5, height: 0.5 });
  });

  it('writes masks in our namespace, and they read back exactly', () => {
    const masked = recipeFromPaths({
      'tone.exposure': 0.5,
      'areas.a1.kind': 'radial',
      'areas.a1.geometry': { cx: 0.5, cy: 0.5, rx: 0.2, ry: 0.3, angle: 0, feather: 50 },
      'areas.a1.adjustments.exposure': 0.5,
    });
    const x = readXmp(writeXmp(a, { ...version, recipe: masked }));
    expect(x?.recipe).toEqual(masked);
    expect(Object.keys(x?.recipe?.areas ?? {})).toEqual(['a1']);
  });

  it('writes a crs: crop only for a file stored upright, as it reads one back', () => {
    expect(readXmp(writeXmp({ ...a, orientation: 6 }, version))?.crop).toBeNull();
    expect(readXmp(writeXmp(a, version))?.crop).toEqual({ x: 0.125, y: 0.25, width: 0.5, height: 0.5 });
  });

  it('writes a RAW custom white balance in Kelvin only with the photo\'s scale', () => {
    const scale = { asShotKelvin: 5000, miredAtZero: 200, miredPerUnit: 1 };
    const raw = { ...a, format: 'raf' as const };
    expect(writeXmp(raw, version)).not.toContain('crs:Temperature');
    expect(writeXmp(raw, version, { kelvinScale: scale })).toContain('crs:Temperature');
  });

  it('leaves the crop out of crs: under a perspective correction, and keeps both in our own namespace', () => {
    const squared = recipeWithChanges(recipe, { 'framing.perspective.vertical': 20, 'framing.perspective.horizontal': 0, 'framing.perspective.focal': 35 });
    const x = readXmp(writeXmp(a, { ...version, recipe: squared }));
    expect(x?.crop).toBeNull();
    expect(x?.recipe).toEqual(squared);
  });

  it('writes set-aside as a rejection, keeps its stars for us, and escapes everything', () => {
    const text = writeXmp(asset({ setAside: true, rating: 4 }), null);
    expect(text).toContain('xmp:Rating="-1"');
    expect(readXmp(text)).toMatchObject({ setAside: true, rating: 4, recipe: null });
    // Another editor's reject has no stars.
    expect(readXmp(text.replace(/lpm:[A-Za-z]+="[^"]*"/g, ''))).toMatchObject({ setAside: true, rating: 0 });
    expect(escapeXml('a<b>&"c"\u0001\n')).toBe('a&lt;b&gt;&amp;&quot;c&quot;&#10;');
  });
});

describe('sidecar matching', () => {
  it('pairs exact names first, then base names preferring the RAW', () => {
    const names = ['DSCF1.RAF', 'DSCF1.JPG', 'dscf1.xmp', 'DSCF2.JPG', 'DSCF2.JPG.xmp', 'DSCF2.xmp', 'lonely.xmp'];
    const m = matchSidecars(names);
    expect([...m.sidecarFor]).toEqual([
      [3, 4],
      [0, 2],
    ]);
    expect(m.imageFor.get(5)).toBeNull();
    expect(m.imageFor.get(6)).toBeNull();
  });
});

describe('exportSidecars', () => {
  it('writes one sidecar per photo, by base name, into a folder or for download', async () => {
    const adapter = new MemoryAdapter();
    const root = await adapter.getRoot();
    const folder = await adapter.createFolder(root.id, 'Sidecars');
    await adapter.createFile({ parentId: folder.id, name: 'DSCF7.xmp', mimeType: 'text/plain' }, new Blob(['old']));
    const raw = asset({ id: readId<AssetId>('x1'), fileName: 'DSCF7.RAF', rating: 2 });
    const jpg = asset({ id: readId<AssetId>('x2'), fileName: 'DSCF7.JPG' });
    const solo = asset({ id: readId<AssetId>('x3'), fileName: 'DSCF8.RAF', label: 'blue' });
    const view = {
      assets: new Map([raw, jpg, solo].map((a) => [a.id, a])),
      versions: new Map(),
      albums: new Map(),
      settings: new Map(),
      presets: new Map(),
      exportPresets: new Map(),
    };
    const session = { getView: () => view, adapter, libraryId: 'lib' };
    const toFolder = await exportSidecars(session, [readId('x1'), readId('x2'), readId('x3'), readId('missing')], { kind: 'folder', folderId: folder.id });
    expect(toFolder.files.map((f) => f.name)).toEqual(['DSCF7.RAF.xmp', 'DSCF7.JPG.xmp', 'DSCF8.xmp']);
    expect(toFolder.errors).toEqual([{ assetId: 'missing', error: { code: 'not-found', message: 'Photo not in the library' } }]);
    const stored = await adapter.getFile(toFolder.files[2]?.fileId ?? readId(''));
    expect(stored?.properties).toEqual({ 'lp.lib': 'lib', 'lp.role': 'sidecar', 'lp.asset': 'x3' });
    expect(readXmp(await (await adapter.readContent(stored?.id ?? readId(''))).text())?.label).toBe('blue');

    const download = await exportSidecars(session, [readId('x3')], { kind: 'download' });
    expect(download.files.map((f) => [f.name, f.fileId])).toEqual([['DSCF8.xmp', null]]);
    expect(download.zip).toBeNull();
  });

  it('zips a download of more than 20, naming duplicates against one set for the job', async () => {
    const adapter = new MemoryAdapter();
    const many = Array.from({ length: 450 }, (_, i) => asset({ id: readId<AssetId>(`p${i}`), fileName: `IMG_${i % 300}.JPG` }));
    const view = {
      assets: new Map(many.map((a) => [a.id, a])),
      versions: new Map(),
      albums: new Map(),
      settings: new Map(),
      presets: new Map(),
      exportPresets: new Map(),
    };
    const session = { getView: () => view, adapter, libraryId: 'lib' };
    const out = await exportSidecars(session, many.map((a) => a.id), { kind: 'download', zipName: 'Sidecars.zip' });
    expect(out.files).toEqual([]);
    expect(out.zipEntries).toBe(450);
    expect(out.zip?.name).toBe('Sidecars.zip');
    expect(out.zip?.blob.size).toBeGreaterThan(0);
  });
});
