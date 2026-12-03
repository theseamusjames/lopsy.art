import { describe, expect, it } from 'vitest';
import { itemMessage } from './item';
import { addCameraProfile, cameraProfileId, type CameraProfileRef } from '../library/camera-profiles';
import { DEFAULT_RECIPE, recipeFromPaths, type Recipe } from '../library/recipe';
import type { LibraryView, Version } from '../library/types';
import { MemoryAdapter } from '../storage/memory-adapter';
import type { StorageAdapter } from '../storage/types';
import { exportSidecars } from '../xmp/export';
import { OTHER_EDITOR_XMP, REJECTED_CROPPED_XMP } from '../xmp/test-support/samples';
import { startImportFromStorage } from './from-storage';
import { startImport } from './importer';
import { buildJpeg, buildTiff } from './test-support/builders';
import { FakeLibrarySession } from './test-support/fake-session';
import type { PreviewRenderer } from './types';
import { readId } from '../core/id';

function jpegBytes(seed: number, orientation = 1): Uint8Array<ArrayBuffer> {
  const exif = buildTiff({
    entries: [
      { tag: 0x0112, type: 3, values: [orientation] },
      { tag: 0x8769, ifds: [{ entries: [{ tag: 0x9003, ascii: '2026:11:14 16:02:11' }, { tag: 0x8827, type: 3, values: [100 + seed] }] }] },
    ],
  });
  return buildJpeg({ width: 600 + seed, height: 400, exif });
}

const renderer: PreviewRenderer = {
  async render(_source, maxSize) {
    return { blob: new Blob(['p'], { type: 'image/jpeg' }), width: maxSize, height: maxSize };
  },
};

async function setup() {
  const adapter = new MemoryAdapter();
  const root = await adapter.getRoot();
  const originals = await adapter.createFolder(root.id, 'Originals');
  const previews = await adapter.createFolder(root.id, 'previews');
  const data = await adapter.createFolder(root.id, 'Library data');
  const session = new FakeLibrarySession(adapter as StorageAdapter, { rootId: root.id, originalsId: originals.id, previewsId: previews.id, dataId: data.id });
  const recipes = new Map<string, unknown>();
  const marks: unknown[] = [];
  let profileLists = 0;
  const listCameraProfiles = session.listCameraProfiles.bind(session);
  // The fake session leaves these unimplemented; record what the importer asks for.
  Object.assign(session, {
    setRecipe: (versionId: string, recipe: unknown) => recipes.set(versionId, recipe),
    setMarks: (ids: string[], m: unknown) => marks.push({ ids, m }),
    listCameraProfiles: () => {
      profileLists++;
      return listCameraProfiles();
    },
  });
  return { adapter, root, session, recipes, marks, profileLists: () => profileLists };
}

describe('XMP sidecars at import', () => {
  it('applies a sidecar to its photo and skips the sidecar itself', async () => {
    const { session, recipes, marks } = await setup();
    const files = [
      new File([jpegBytes(1, 6)], 'DSCF1.JPG'),
      new File([OTHER_EDITOR_XMP], 'DSCF1.xmp'),
      new File([jpegBytes(2)], 'DSCF2.JPG'),
      new File([REJECTED_CROPPED_XMP], 'DSCF2.JPG.xmp'),
      new File([OTHER_EDITOR_XMP], 'orphan.xmp'),
    ];
    const result = await startImport(files, { session, previewRenderer: renderer }).finished;
    expect(result.items.map((i) => [i.state, i.state === 'done' ? null : itemMessage(i)])).toEqual([
      ['done', null],
      ['skipped', 'XMP sidecar, applied to DSCF1.JPG'],
      ['done', null],
      ['skipped', 'XMP sidecar, applied to DSCF2.JPG'],
      ['skipped', 'XMP sidecar with no matching photo'],
    ]);
    const view = session.getView();
    const first = view.assets.get(result.items[0]?.assetId ?? readId(''));
    const second = view.assets.get(result.items[2]?.assetId ?? readId(''));
    expect(first?.keywords).toEqual(['harbour', 'France', 'Boats']);
    // The two photos import concurrently, so their marks can arrive in either order.
    expect(marks).toHaveLength(2);
    expect(marks).toContainEqual({
      ids: [first?.id],
      m: { rating: 4, setAside: false, label: 'green', title: 'Harbour at dusk', caption: 'Boats & lights, Boulogne' },
    });
    expect(marks).toContainEqual({ ids: [second?.id], m: { rating: 0, setAside: true } });
    const recipe = recipes.get(first?.primaryVersionId ?? '') as { tone: { exposure: number }; framing: { rotate: number } };
    expect(recipe.tone.exposure).toBe(0.65);
    expect(recipe.framing.rotate).toBe(0);
    const cropped = recipes.get(second?.primaryVersionId ?? '') as { framing: { crop: { x: number } } };
    expect(cropped.framing.crop.x).toBeCloseTo(0.2);
  });

  it('leaves sidecars unapplied when asked, still never importing them', async () => {
    const { session, marks } = await setup();
    const files = [new File([jpegBytes(1)], 'A.JPG'), new File([OTHER_EDITOR_XMP], 'A.xmp')];
    const result = await startImport(files, { session, previewRenderer: renderer, options: { applySidecars: false } }).finished;
    expect(result.items.map((i) => [i.state, i.state === 'done' ? null : itemMessage(i)])).toEqual([
      ['done', null],
      ['skipped', 'XMP sidecar for A.JPG, not applied'],
    ]);
    expect(marks).toEqual([]);
  });

  it('applies sidecars picked from Drive', async () => {
    const { adapter, root, session, marks } = await setup();
    const photo = await adapter.createFile({ parentId: root.id, name: 'B.JPG', mimeType: 'image/jpeg' }, new Blob([jpegBytes(3)]));
    const xmp = await adapter.createFile({ parentId: root.id, name: 'B.xmp', mimeType: 'application/rdf+xml' }, new Blob([OTHER_EDITOR_XMP]));
    const result = await startImportFromStorage([photo.id, xmp.id], { session, previewRenderer: renderer }).finished;
    expect(result.items.map((i) => i.state)).toEqual(['done', 'skipped']);
    expect(session.getView().assets.get(result.items[0]?.assetId ?? readId(''))?.keywords).toContain('Boats');
    expect(marks).toHaveLength(1);
  });
});

/** A sidecar as another editor writes one, with these crs: settings. */
function crsSidecar(attributes: string): string {
  return `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/" crs:HasSettings="True" ${attributes}/></rdf:RDF></x:xmpmeta>`;
}

function profileBytes(seed: number): Uint8Array {
  return Uint8Array.from({ length: 300 }, (_, i) => (i * 7 + seed) & 0xff);
}

/** Keeps a camera profile in the test library, as Add profile… does. */
function keepProfile(session: FakeLibrarySession, name: string, seed = 1): Promise<CameraProfileRef> {
  return addCameraProfile(session.adapter, session.layout, profileBytes(seed), { name, cameraModel: 'Fujifilm X-T3' });
}

function recipeOf(recipes: Map<string, unknown>, versionId: string | undefined): Recipe {
  const recipe = recipes.get(versionId ?? '');
  if (!recipe) throw new Error('no recipe was set');
  return recipe as Recipe;
}

describe('crs:CameraProfile at import', () => {
  it('a sidecar naming a profile the library has selects it, the library listed once for the job', async () => {
    const { session, recipes, profileLists } = await setup();
    await keepProfile(session, 'Another Look', 2);
    const studio = await keepProfile(session, 'Studio Look');
    const files = [
      new File([jpegBytes(1)], 'A.JPG'),
      new File([crsSidecar('crs:CameraProfile="Studio Look" crs:Exposure2012="+0.5"')], 'A.xmp'),
      new File([jpegBytes(2)], 'B.JPG'),
      new File([crsSidecar('crs:CameraProfile="Studio Look"')], 'B.xmp'),
    ];
    const result = await startImport(files, { session, previewRenderer: renderer }).finished;
    expect(result.items.map((i) => i.state)).toEqual(['done', 'skipped', 'done', 'skipped']);
    const view = session.getView();
    const a = recipeOf(recipes, view.assets.get(result.items[0]?.assetId ?? readId(''))?.primaryVersionId);
    const b = recipeOf(recipes, view.assets.get(result.items[2]?.assetId ?? readId(''))?.primaryVersionId);
    expect(a.profile.id).toBe(studio.id);
    expect(a.tone.exposure).toBe(0.5);
    expect(b.profile.id).toBe(studio.id);
    expect(profileLists()).toBe(1);
  });

  it('applies a known name from a sidecar picked from Drive', async () => {
    const { adapter, root, session, recipes } = await setup();
    const studio = await keepProfile(session, 'Studio Look');
    const photo = await adapter.createFile({ parentId: root.id, name: 'C.JPG', mimeType: 'image/jpeg' }, new Blob([jpegBytes(3)]));
    const xmp = await adapter.createFile(
      { parentId: root.id, name: 'C.xmp', mimeType: 'application/rdf+xml' },
      new Blob([crsSidecar('crs:CameraProfile="Studio Look"')]),
    );
    const result = await startImportFromStorage([photo.id, xmp.id], { session, previewRenderer: renderer }).finished;
    expect(result.items.map((i) => i.state)).toEqual(['done', 'skipped']);
    const versionId = session.getView().assets.get(result.items[0]?.assetId ?? readId(''))?.primaryVersionId;
    expect(recipeOf(recipes, versionId).profile.id).toBe(studio.id);
  });

  it('leaves a name the library does not have alone, and applies the rest of the sidecar', async () => {
    const { session, recipes } = await setup();
    await keepProfile(session, 'Studio Look');
    const files = [
      new File([jpegBytes(1)], 'D.JPG'),
      new File([crsSidecar('crs:CameraProfile="Adobe Standard" crs:Exposure2012="+0.75"')], 'D.xmp'),
      new File([jpegBytes(2)], 'E.JPG'),
      // Names compare exactly: another case is another name.
      new File([crsSidecar('crs:CameraProfile="studio look" crs:Exposure2012="-0.25"')], 'E.xmp'),
    ];
    const result = await startImport(files, { session, previewRenderer: renderer }).finished;
    expect(result.items.map((i) => [i.state, i.state === 'done' ? itemMessage(i) : null])).toEqual([
      ['done', null],
      ['skipped', null],
      ['done', null],
      ['skipped', null],
    ]);
    const view = session.getView();
    const d = recipeOf(recipes, view.assets.get(result.items[0]?.assetId ?? readId(''))?.primaryVersionId);
    const e = recipeOf(recipes, view.assets.get(result.items[2]?.assetId ?? readId(''))?.primaryVersionId);
    expect(d.profile.id).toBe(DEFAULT_RECIPE.profile.id);
    expect(d.tone.exposure).toBe(0.75);
    expect(e.profile.id).toBe(DEFAULT_RECIPE.profile.id);
    expect(e.tone.exposure).toBe(-0.25);
  });

  it('does not list the library for a sidecar that names no profile', async () => {
    const { session, profileLists } = await setup();
    await keepProfile(session, 'Studio Look');
    const files = [new File([jpegBytes(1)], 'F.JPG'), new File([OTHER_EDITOR_XMP], 'F.xmp')];
    await startImport(files, { session, previewRenderer: renderer }).finished;
    expect(profileLists()).toBe(0);
  });

  it('a list that fails leaves the profile out and still applies the sidecar', async () => {
    const { session, recipes } = await setup();
    await keepProfile(session, 'Studio Look');
    Object.assign(session, { listCameraProfiles: () => Promise.reject(new Error('offline')) });
    const files = [new File([jpegBytes(1)], 'G.JPG'), new File([crsSidecar('crs:CameraProfile="Studio Look" crs:Exposure2012="+0.5"')], 'G.xmp')];
    const result = await startImport(files, { session, previewRenderer: renderer }).finished;
    expect(result.items.map((i) => [i.state, i.state === 'done' ? itemMessage(i) : null])).toEqual([
      ['done', null],
      ['skipped', null],
    ]);
    const recipe = recipeOf(recipes, session.getView().assets.get(result.items[0]?.assetId ?? readId(''))?.primaryVersionId);
    expect(recipe.profile.id).toBe(DEFAULT_RECIPE.profile.id);
    expect(recipe.tone.exposure).toBe(0.5);
  });
});

describe('a camera profile out to a sidecar and back in', () => {
  /**
   * A photo in a library that keeps the profile `profileName`, whose
   * version develops with `recipe`, and its exported sidecar.
   */
  async function exported(recipe: Recipe, profileName: string) {
    const { session } = await setup();
    await keepProfile(session, profileName);
    const result = await startImport([new File([jpegBytes(1)], 'H.JPG')], { session, previewRenderer: renderer }).finished;
    const view = session.getView();
    const asset = view.assets.get(result.items[0]?.assetId ?? readId(''));
    const version = asset ? view.versions.get(asset.primaryVersionId) : undefined;
    if (!asset || !version) throw new Error('no photo');
    const edited: LibraryView = { ...view, versions: new Map([[version.id, { ...version, recipe } as Version]]) };
    const out = await exportSidecars({ getView: () => edited, adapter: session.adapter, libraryId: session.libraryId }, [asset.id], { kind: 'download' });
    const text = await out.files[0]?.blob?.text();
    if (!text) throw new Error('no sidecar');
    return { session, text };
  }

  /**
   * Imports the photo again with `sidecar` and returns its recipe: into a
   * library on `storage`'s storage (so with its profiles; the fake's
   * library id is fixed), or on storage of its own when null.
   */
  async function imported(storage: FakeLibrarySession | null, sidecar: string): Promise<Recipe> {
    const again = await setup();
    if (storage) Object.assign(again.session, { adapter: storage.adapter, layout: storage.layout });
    const files = [new File([jpegBytes(1)], 'H.JPG'), new File([sidecar], 'H.xmp')];
    const result = await startImport(files, { session: again.session, previewRenderer: renderer }).finished;
    expect(result.items.map((i) => i.state)).toEqual(['done', 'skipped']);
    return recipeOf(again.recipes, again.session.getView().assets.get(result.items[0]?.assetId ?? readId(''))?.primaryVersionId);
  }

  /** What another editor keeps: the crs: settings, without our namespace's. */
  function crsOnly(text: string): string {
    return text.replace(/\s+lpp:[\w.]+="[^"]*"/g, '');
  }

  it('our sidecar brings the profile and its Amount back exactly', async () => {
    const id = await cameraProfileId(profileBytes(1));
    const recipe = recipeFromPaths({ 'profile.id': id, 'profile.amount': 140, 'tone.exposure': 0.3 });
    const out = await exported(recipe, 'Studio Look');
    expect(out.text).toContain('crs:CameraProfile="Studio Look"');
    const back = await imported(out.session, out.text);
    expect(back.profile).toEqual(recipe.profile);
    expect(back.tone.exposure).toBe(0.3);
  });

  it('kept by another editor with only its crs: settings, the name still selects the profile', async () => {
    const id = await cameraProfileId(profileBytes(1));
    const out = await exported(recipeFromPaths({ 'profile.id': id, 'tone.exposure': 0.3 }), 'Studio Look');
    const text = crsOnly(out.text);
    expect(text).not.toContain('lpp:');
    expect(text).toContain('crs:CameraProfile="Studio Look"');
    const back = await imported(out.session, text);
    expect(back.profile.id).toBe(id);
    expect(back.tone.exposure).toBeCloseTo(0.3);
  });

  it('into a library that does not have the profile, the name is ignored', async () => {
    const id = await cameraProfileId(profileBytes(1));
    const out = await exported(recipeFromPaths({ 'profile.id': id, 'tone.exposure': 0.3 }), 'Studio Look');
    const back = await imported(null, crsOnly(out.text));
    expect(back.profile.id).toBe(DEFAULT_RECIPE.profile.id);
    expect(back.tone.exposure).toBeCloseTo(0.3);
  });
});
