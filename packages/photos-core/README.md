# @lopsy/photos-core

Photonamous without the UI: storage adapters, the synced library
database, import, export, caches, search and XMP. It is plain TypeScript
with no React, and it runs in the browser. Its unit tests run in Node.

This is a maintainer's guide. The design is in
[the spec](../../docs/photonamous-spec.md), and this file links to the spec
instead of repeating it. The app's rules are in
[`apps/photonamous/CLAUDE.md`](../../apps/photonamous/CLAUDE.md).

## Module map

The folders are layered: each imports only the folders below it, which
the ESLint config enforces (`no-restricted-imports`, `FOLDERS` and
`MAY_IMPORT` in `eslint.config.js`). Lowest first: `core`; `auth`;
`storage`; `cache`; `library` (and `export/settings.ts`, which the
library's export presets hold); `search`; `xmp`; `import`; `export`.
Tests and test support may import anything.

| Directory | What it is |
|---|---|
| `core/` | What every layer shares and nothing above it: the two error classes (`errors.ts`: `StorageError`, `LibraryError`), abort signals (`signals.ts`), `notifyAll` for listeners (`listeners.ts`), problems as codes (`problem.ts`), what a person is shown for an error (`shown-message.ts`, `message-of.ts`), the JSON guard `isRecord` (`json.ts`), loading a script tag (`load-script.ts`) and the ids (`id.ts`): `AssetId`, `VersionId`, `AlbumId`, `PresetId`, `ExportPresetId` and `FileId` are branded strings that only `newId` (library/ids.ts, a new UUIDv7) and `readId` (one read back from the journal, a store, a backend's answer, a URL or a message) make. |
| `storage/` | `StorageAdapter` (`types.ts`), the only door to files. Adapters: Google Drive (`google-drive/`), the only one that ships; a local folder (OPFS, "This browser", or a picked folder) and memory, which are test backends (decision D9: they run the e2e suites and do not scale). Every method takes a signal (`CallOptions`); `with-signal.ts` binds one signal to a whole adapter. `folders.ts` finds or creates a folder path once per job and chooses a free name (`TakenNames`); `content-hash.ts` and `sha256.ts` are the one SHA-256 (whole, by WebCrypto, and in pieces). `http-transport.ts` is the HTTP side a web-API adapter shares: pacing, the token, a time limit on every attempt, retries. Shared contract tests are in `test-support/adapter-contract.ts`. |
| `auth/` | Where Drive gets its token: the Google Identity Services client, or a fixed token in tests. |
| `library/` | The synced database ([spec 6.6](../../docs/photonamous-spec.md#66-the-library-database)). `session.ts` holds `openLibrary` and `LibrarySession`, which is the only way to change the library. `sync.ts` holds the sync engine. Data model: `types.ts`. Edit recipe: `recipe.ts`. File formats: `formats.ts`, the one definition every format, extension, MIME type, file-picker filter and format name is derived from (a new format is one entry there). |
| `import/` | The import job ([6.8](../../docs/photonamous-spec.md#68-import-and-upload)): hashing, EXIF/TIFF/RAF/HEIF/JPEG XL inspection, previews (with what is said when the browser cannot decode a format, `browser-decode.ts`), RAW+JPEG pairs, staging, resume, waiting for sign-in (`needsSignIn`), interrupted imports and re-picking them (`interrupted.ts`), and adding from storage. The two jobs (`importer.ts`, from the device; `from-storage.ts`, files already in storage) share their steps (`pipeline.ts`) and their items: a union on `state` with reasons and notes as codes, moved only by `item.ts`'s reducer. |
| `export/` | The export job ([6.11](../../docs/photonamous-spec.md#611-export)): to the library's Exports folder, as a download, or both, with several downloads zipped as they are made (`zip.ts`, a streaming store-only writer with ZIP64). Export settings (`settings.ts`: formats, colour spaces, the parser and the default; the job's types are `types.ts`) and presets, a frame's settings and its layout arithmetic (`frame.ts`: a fixed size, a border), output sharpening's table (`sharpen.ts`: the choices to the engine's numbers), a text watermark's settings and where it lies on the photo (`watermark.ts`, measuring passed in), the EXIF writer, the WebP container (`webp.ts`: the extended form, for an ICC profile and EXIF) and file names. Rendering is injected. |
| `cache/` | Originals and previews on the device ([6.7](../../docs/photonamous-spec.md#67-storage-on-the-device)): OPFS blob caches, checked downloads, and Keep originals. |
| `search/` | Saved-search rules, text search, facets, dates and bursts over a `LibraryView`. |
| `xmp/` | Reading and writing XMP sidecars, including the mapping of other editors' `crs:` develop settings (`crs-mapping.ts`, a commented table). |

## On storage

All of these files are in the user's storage and are reached only through
the adapter. Every folder and file carries the `appProperties`
`lp.lib` (the library ID) and `lp.role`. Some also carry `lp.device`
(journal folders, segments, device files), `lp.asset` (exports) or
`lp.sha` (originals). Files are found by role, never by name.
`layout.ts` creates the layout and repairs a partly created one; its `ROLES` lists every `lp.role`, and `storageTags` builds a file's properties.

```
Photonamous/                 role library
  README.txt                  readme
  Originals/2026/2026-11-14/… originals; each file has role original and lp.sha
  Lopsy documents/            documents (.lopsy)
  Exports/<folder>/…          exports; each file has role export and lp.asset
  Library data/               data
    library.json              library-json: { libraryId, schemaVersion, createdAt, folders{…} }
    settings.json             settings: a copy of the synced settings; the ops are the source and it is never read back
    journal/<deviceId>/       device-journal, one folder per device
      <first>-<last>.jsonl.gz segment: 12-digit seqs, gzipped JSON lines, one op envelope each
    snapshots/<hlc>-<device>.json.gz   snapshot
    previews/                 previews (thumb 512, screen 2048)
    print profiles/           print-profiles: ICC files added for the print preview, each role print-profile
                              (made when the first is added; the records are synced settings `printProfile.<id>`,
                              `library/print-profiles.ts`)
    devices/<deviceId>.json   device: { deviceId, name, appVersion, lastSeenAt }
    Camera profiles/          camera-profiles, made when the first is added
      <name>.dcp              camera-profile: a DNG camera profile the user added, as given; lp.profile, lp.camera, lp.name
```

- **Camera profiles** (`library/camera-profiles.ts`, through
  `LibrarySession.listCameraProfiles`, `addCameraProfile`,
  `readCameraProfile`, `removeCameraProfile`) are files only, never ops:
  each is found by its role, carries `lp.profile` (the first 16 hex digits
  of its SHA-256, so one file added on two devices is one profile, the
  lowest file ID kept), `lp.camera` (the camera it is for) and `lp.name`,
  each cut to Drive's 124 bytes. Removing one trashes its file. A recipe
  names it as `profile.id` `dcp:<16 hex>`; a recipe whose profile is gone
  renders with the camera's own look. The bytes are capped at 16 MB and
  read only by the engine (`lopsy_core::dcp`), which checks them every
  time it reads them. The app reaches them through its backend, which
  waits for sign-in (`withSignIn`) as for every Drive read. An import
  lists them once a job, at the first sidecar that names a profile
  (`xmp/sidecars.ts` `sidecarCameraProfiles`), through its own sign-in
  wait, so `readXmp` can map `crs:CameraProfile` to the profile's id.

- **Op envelope** (`types.ts` `OpEnvelope`):
  `{ id: "<device>:<seq>", device, seq, hlc, v, step?, op }`.
  - `v` is the op schema version (`OP_SCHEMA_VERSION`, 1). A device that
    reads a newer `v` asks the user to reload.
  - `step` (`{ id, label, undoes?, redoes? }`) groups ops into one
    recipe history step.
- **Op types**: there are only two.
  - `set { kind, id, fields }`: each field is last-writer-wins by HLC, with
    the op ID breaking ties.
  - `member { kind, id, set, member, present }`: last-writer-wins for each
    member.
  - Kinds are `asset`, `version`, `album`, `setting`, `preset` and
    `exportPreset`.
  - Album sets are `assets` (whole photos) and `versions`
    (`"<assetId>/<versionId>"`). Asset keywords are the set `keywords`.
  - Recipe leaves are version fields named `recipe.<path>`.
  - `recipe.pipeline` is the rendering pipeline the version was edited
    with (`PIPELINE_VERSION`). It is written once, in the op that creates
    the version, even at its default; edits, pastes and presets never
    write it (`editRecipe` and `sanitizeRecipeValues` drop it), and a
    whole-recipe write (`setRecipe`, a reset) writes the given recipe's.
    A version without it (written before it was recorded) reads as 1.
  - A version's `thumb` and `screen` fields point at its previews:
    `{ fileId, recipeHash, pipeline, width, height }`. `pipeline` is the
    pipeline that rendered the file, kept in the reference so every device
    sees it; one without it reads as 1. A preview is current when
    `isPreviewCurrent` (`library/pipeline.ts`) says so: the version's
    recipe hash, rendered by this build's pipeline. A stale one is
    rendered again in the background (the app's `preview-refresh.ts`).
    Every reader of a stored preview's `recipeHash` asks
    `isPreviewHashOf` there, never `===`: it also takes a pipeline-1
    preview under the hash the recipe had before 3 Dec 2026
    (`library/legacy-preview-hash.ts`, LEGACY, to delete once no library
    holds such a preview). A preview is always written under today's hash,
    and nothing rewrites a stored one.
- **Segments**:
  - Segments are written only by their own device, and never rewritten.
    Only the roll-up (`rollup.ts`) merges a device's own small segments.
  - At most 10,000 ops go in one segment. A decoded segment is capped at
    64 MB and a line at 256 KB.
- **Snapshots** (`snapshot.ts`):
  - Each holds the whole merged state with per-field stamps, plus the
    version vector (device → last seq included).
  - Caps: 256 MB of JSON and 64 MB compressed. Three are kept.
  - A new device loads the newest readable snapshot, then reads the
    journal past its vector.

On the device, IndexedDB (`local-store.ts`) holds the device ID, `nextSeq`,
the outbox, the merged state and the sync bookkeeping. The merged state is
one row per entity and per version history (`MergeStore.takeRows`): each
sync saves the rows of what changed, not the whole store. One Web Lock per
library (`lock.ts`) allows one writer per device.

## Invariants and what protects them

- **Seq.** Each device's seqs count up from 1 with no gaps, so an
  envelope ID is unique.
  - The outbox append and `nextSeq` are written in one IndexedDB write
    (`LocalStorePatch`).
  - `committedSeq` is the highest seq whose outbox write has committed.
  - Only committed ops are uploaded.
  - A snapshot waits until everything is committed, so a crash can never
    reissue a seq that storage has already seen.
  - When a write fails, `SyncEngine.salvage` writes the new ops and the
    seq on their own, so a state that keeps failing to save (a full disk)
    never stops ops from committing.
- **Vector and state.** The stored version vector and outbox trimming are
  saved together with the stored state, never ahead of it. Otherwise a
  reload would skip ops that the stored state lacks.
  - Rows may be saved ahead of the vector (a large state goes in
    transactions of 10,000 rows, the vector with the last): ops apply
    again idempotently, and the clock bound is taken from the rows.
  - A state rebuilt from storage clears the saved rows first and is not
    marked whole (`stateComplete`) until its last row lands; until then a
    reload builds it from storage again.
- **Durable before destructive.** Await `whenDurable()` before anything
  that cannot be undone. It resolves once every command so far is saved on
  this device, and rejects if that save failed.
  - Trashing originals waits on it (`apps/photonamous/src/app/real/trash-assets.ts`).
  - So does deleting an import's staged copy.
- **Large changes are several ops.** `emit` splits a `set` op whose fields
  pass `LIMITS.fieldsPerOp` or whose JSON passes `OP_SIZE_BUDGET` (half of
  `MAX_LINE_LENGTH`) into ops for the same entity with disjoint fields,
  all under one step and each with the same `editedAt` (a whole-recipe
  write with many masks, a brush of hundreds of strokes). History merges
  a step's writes, so it undoes and redoes as one, and the history fold
  never cuts a step's pieces apart. Seqs are taken only once every piece
  has passed validation. Tests: `split-ops.test.ts`.
- **Presets fit in one field.** A preset's values are one field, so
  `savePreset` throws `PresetTooLargeError` when `presetFits` says they
  pass `isBoundedJson` or `OP_SIZE_BUDGET`. Beside eight default masks,
  roughly 190 to 230 short strokes fit, or about 45 of 400 points.
- **Commands are written in full.** A user's command is written even when
  the local value already matches, so it beats an older remote change that
  has not arrived yet. Internal writes (previews, repair marks) drop
  no-ops instead (`emit`'s `internal` flag).
- **Recipe leaves and hashing** (`recipe.ts`, [spec 7](../../docs/photonamous-spec.md#7-data-model)).
  - `recipe.ts` is the public face; the parts are `recipe-schema.ts`
    (the types, and `SCHEMA`: every fixed leaf's kind, range, default,
    group and rules, described once), `recipe-paths.ts` (the parser and
    the flattening), `recipe-masks.ts`, `recipe-strokes.ts`,
    `recipe-spots.ts` and `recipe-groups.ts` (groups and the hash).
  - A control is one line in `RecipeFields` and one in `SCHEMA`; the
    compiler holds the two to each other, and `RecipePath`,
    `RECIPE_RANGES`, the default recipe, the parser, the flattening, the
    groups, an area's own effects (the leaves marked `fx`) and
    `sanitizeRecipeValues` are derived from them.
  - A `Recipe` is branded: only the parser makes one (`recipeFromPaths`,
    `recipeWithChanges`), so a spread or a literal does not compile as
    one. Code that only reads a recipe takes `RecipeFields` (or the part it
    reads); tests make recipes with `recipeOf` (`test-support/recipe.ts`).
  - Each control is one leaf. A curve (a point curve, or a colour curve
    keyed on hue or lightness), a crop, a mask component's
    geometry or range, and a brush stroke are each one object leaf.
  - An area's mask is a list of components (linear, radial, brush,
    brightness, colour) combined in order by `add`, `subtract` or
    `intersect`. The first is in the area's own leaves (`areas.<id>.kind`,
    `geometry`, `range`, `strokes.<strokeId>`; `kind: 'none'` when that
    slot is empty), the rest are parts (`areas.<id>.parts.<partId>.…`,
    each with its own `op`).
  - Part and stroke IDs are `newShortId()` (12 characters, time-ordered);
    `addComponent` and `strokeValues` refuse one longer than 16, so no
    path passes `LIMITS.fieldPathLength`.
  - Optional fields of an object leaf are stored only when set, so a leaf
    written before them reads, writes and hashes as it did: a range's
    `smooth` (Smoothness, only above 0) and a stroke's `g` (follows edges,
    only `1`).
  - A stroke leaf is `{ p, s, f, w, e?, r?, g? }` with the points and pressure
    as text (`encodeStrokeInts`: deltas, zig-zagged, base-32 varints in a
    URL-safe alphabet), a few kilobytes and five or six JSON nodes at most.
    `decodeStrokeInts` is bounded and never throws. In memory they are
    numbers. A stroke that reads unchanged keeps its stored leaf and its
    identity from one `recipeFromPaths` to the next (the app caches by it).
  - Spot fixes are `spots.<id>.…` (`newShortId()`, time-ordered: the
    order they are laid over the photo), each `mode` (`heal` or `clone`),
    `shape` (one object leaf: a circle's `{ cx, cy, r }`, or a brushed
    shape's `{ p, r }` with its points as a stroke's text), `source`
    (`{ dx, dy }`, one object leaf), `feather`, `opacity` and `deleted`.
    At most `MAX_SPOTS` (200) live ones are read, the oldest. Their own
    Copy edits group, Spot fixes, is not copied by default.
  - Defringe is `defringe.…`: each colour's amount (`purple`, `green`,
    0..100, 0 off) and its hue range's centre and width in OkLCh degrees
    (`purpleHue`, `purpleWidth`, `greenHue`, `greenWidth`). A centre and a
    width, not two ends, so leaves merged from two devices always make a
    range. It is part of the Lens group (copied, pasted and saved in
    presets with it).
  - `recipeFromPaths` validates and clamps every leaf, using the schema
    and `rangeForPath`, and ignores unknown paths. `clamp` throws for a
    path with no range: a caller's mistake, not data.
  - A recipe is a value: never changed once made. `recipeToPaths` and
    `liveAreas` are worked out once per recipe object (and `areas`
    record) and frozen; a caller copies before changing. An area's own
    effects are an `AreaEffects` (only the leaves an area can have); one
    whose effects are all at their defaults shares the frozen
    `DEFAULT_EFFECTS`. `recipeWithChanges` reads a recipe with some leaves changed
    as `recipeFromPaths` would, but keeps each area no change names (one
    a read made, so it reads back the same) as the same object, and the
    `areas` record when every area is kept: a draft costs the leaves it
    changes. `recipe-reuse.test.ts` holds it to the plain read over
    random edits of every kind of leaf.
  - New versions store only non-default leaves, and their pipeline.
  - Sharpen, Edges only, Denoise and Color denoise (`sharpness.amount`,
    `.edges`, `noise.luminance`, `.color`) are null until set: the
    photo's own default, which `library/detail-defaults.ts` `detailOf`
    resolves from the photo's format and ISO. The recipe and its hash
    never hold the resolved number, so copies and presets carry "unset".
  - A setting added from now on is marked `added` in `SCHEMA`
    (`recipe-schema.ts`): it counts in `recipeHash` only when set, so
    existing hashes are kept; otherwise every stored preview goes stale.
    None is marked: every setting known at launch (2 Dec 2026) counts
    always.
  - **A change to how existing recipes hash** ships with a reader for the
    previous hash (as `legacy-preview-hash.ts` is for the change of
    3 Dec 2026), or with a recorded decision that every stored preview is
    to be rendered again, saying what that costs a real library: each
    preview is rendered again from its original, downloaded in full (in
    Dec 2026, 1,823 photos and about 155 GB for one library, at about two
    a minute). The pinned hashes in `recipe.test.ts` and
    `legacy-preview-hash.test.ts` stop such a change going in unnoticed.
- **Newer pipelines are never written** (`library/pipeline.ts`). A
  version whose `recipe.pipeline` is newer than this build's
  `PIPELINE_VERSION` was edited on a newer build; this build reads only
  the leaves it knows, clamped to its ranges, so writing that reading
  back would lose the rest.
  - `editRecipe` and `setRecipe` throw `NewerPipelineError` for it, and
    `setRecipe`, `createVersion` and `addAsset` throw for a recipe from
    a newer pipeline.
  - `applyRecipeValues` (paste, presets) passes it by; `undo` and `redo`
    return false; `setPreviews` keeps the newer build's previews.
  - An XMP sidecar from a newer pipeline brings its marks, not its edits.
  - Its fields stay in the merge store, the snapshots and the journal
    exactly as written. Tests: `pipeline.test.ts`.
- **Tombstones.** Things that devices can delete while others edit them
  are deleted with a flag, not by removing them: `deleted` on assets,
  versions, albums and presets, `areas.<id>.deleted` on areas and
  `areas.<id>.parts.<partId>.deleted` on a mask's parts, `spots.<id>.deleted`
  on spot fixes. A brush stroke is
  removed by setting its leaf to null.
  - A whole-recipe write (`setRecipe`) tombstones every area the new recipe
    leaves out, and every part, and nulls every stroke, that an area it
    keeps no longer has, and every spot fix it leaves out (`removedAreaValues`).
- **At most 8 areas.**
  - `MAX_AREAS` live areas are kept, the oldest by ID (IDs are UUIDv7 and
    sort by creation time), so every device keeps the same ones.
  - An area whose `kind` is unknown is dropped, and so is one whose base
    is malformed and has no live part (a corrupt area must not become an
    empty mask that, inverted, covers the photo). Only a base `kind` of
    'none' (what Remove writes) is an empty live mask. A malformed part is
    left out of its mask.
  - A mask keeps its oldest `MAX_COMPONENTS` (8) components, of them at
    most `MAX_BRUSHES` (3) brushes; a brush its oldest `MAX_STROKES` (300)
    strokes, each cut to `MAX_STROKE_POINTS` (400) points.
  - `addArea` returns null when the recipe is full, `addComponent` when
    the mask is.
- **Built-in IDs.** Built-in presets live in code (`presets.ts`) under the
  prefix `builtin:`.
  - Stored records that claim such an ID are ignored by the view.
  - Rename and delete do nothing on a built-in.
  - `findPreset` looks up a `builtin:` ID only among the built-ins.
- **Duplicate roots.** Two devices that set up at the same moment each make
  a library root.
  - Every device picks the lowest ID, or keeps its stored root when that
    still resolves by ID.
  - Each device reads the other roots' journals, so nothing is lost.
  - Tests: `duplicate-roots.test.ts`.
  - Repair looks only at `lp.lib` of this library, so it does not see
    orphans in the other roots.
- **Originals.** Originals are never modified or permanently deleted.
  - Delete means the adapter's `trash`.
  - Repair's `leftovers` (originals of deleted photos that are still
    outside the trash) never include a file that a live photo uses.

## Undo

Both kinds of undo write the earlier values as new ops and never remove
history ([spec 6.6](../../docs/photonamous-spec.md#66-the-library-database)).

- **Recipe history** works per version, across devices (`undo`, `redo`,
  `history`).
  - A step is the ops that share an `OpStep`.
  - Undo writes back only the fields the step still holds (`heldFields`).
  - A field counts as no longer held when a later write touched it: another
    device's write, or this device's later step that has not been undone.
  - A write that leaves the value unchanged does not count as touching the
    field.
  - **Where history starts** (`historyState`, `revertToOriginal`,
    `compactHistory`). The version field `historyStart` (`{ id, from }`,
    last-writer-wins like any field) marks it: steps whose first write
    sorts before that write's stamp are no longer steps, on every device
    that has it (not listed, not undone, not redone), while their writes
    stay in the log for the values before later steps. The original is
    the version's writes outside any step, over the folded base and the
    defaults.
  - **Revert to original** writes the original recipe as a step, then the
    field, which leaves that step out: nothing to undo.
  - **Reset to current values** (`history-compact.ts`, `planCompaction`)
    keeps only the steps in effect: each path that differs from the
    original goes to the newest active step that wrote its current value
    (a mask, part or spot fix made in the history keeps its shape with
    the step that made it; its settings and strokes stay apart). In one
    batch heard once, it writes those paths back to the original as a
    step, then the field, then each kept step again under its label, so
    the recipe ends as it began and each kept step undoes to the
    original's value. It costs two writes per path in effect, whatever
    the history's length, and leaves `editedAt` as it was. The kept steps
    are the reducing device's.
  - Neither can be undone. A step another device made before the start,
    arriving later, stays out of the history while its values apply where
    nothing newer wrote them; the next reset lists them as "Earlier
    changes".
- **Library undo** works per session and per device (`undoLibrary`,
  `redoLibrary`, `libraryHistory`).
  - It covers marks, keywords, album membership, delete and restore,
    version create, rename and delete, and the shown version.
  - A multi-photo command is one step, and `libraryStep` groups several
    commands into one.
  - Undo reverts a field or member only while library history wrote it
    last and its value is unchanged. Anything another device or an import
    wrote since is left alone.
  - A step with nothing left to revert is dropped, and the step before it
    is undone instead.
  - Imports and sidecars run inside `withoutLibraryHistory`.
  - The stack starts empty on every load.

## Untrusted input

Anything that another device, another app or a hostile file could have
written is validated before use.

- **Journal lines** go through `validate.ts` `validateEnvelope`, with
  `LIMITS` on IDs, paths, fields, JSON depth and size.
  - Prototype-touching paths are refused.
  - Bad lines are skipped and reported; they do not throw.
- **Snapshots** must pass the size caps, the format check and
  `isVersionVector`. An unreadable snapshot falls back to an older one or
  to the journal.
- **`library.json`** is read by `readManifest`.
- **Records in the view** (`view.ts`) check the type of every field, and a
  bad value falls back to its default.
  - Recipe values are re-read through `recipeFromPaths` and
    `sanitizeRecipeValues`.
  - Export settings are re-read through `exportSettingsFromJson`, which
    accepts location-keeping presets; the UI shows them with
    `exportKeepsLocation`. A preset's watermark text is cut to
    `MAX_WATERMARK_TEXT` and made one line, and its other fields fall back
    to their defaults one by one (`exportWatermarkFromJson`); sharpening
    that is not one of the table's choices is off.
  - Saved searches are validated in `search/rules.ts`.
- **Imported files**: the EXIF, TIFF and RAF parsers, the HEIF box reader
  (`import/heif.ts`, for AVIF and HEIC) and the JPEG XL header reader
  (`import/jxl.ts`) bound every offset and count.
- **XMP**: sidecars are size-capped (`MAX_XMP_CHARS`), and the parser in
  `xmp/xml.ts` caps depth, elements and attributes.
- **Storage contents**: the importer and repair check checksums.
- **Browser-encoded exports**: the WebP rewrite (`export/webp.ts`) bounds
  every chunk size against the RIFF's end; a file it cannot read is passed
  through unchanged.

## Testing

```bash
pnpm --filter @lopsy/photos-core run test       # Vitest in Node
pnpm --filter @lopsy/photos-core run typecheck
pnpm --filter @lopsy/photos-core run lint
pnpm --filter @lopsy/photos-core run test:e2e   # Playwright: the browser-only parts
pnpm run test:photos                      # this package, then the app
```

- **Adapters.**
  - `library/test-support/test-adapter.ts` is a small in-memory adapter
    with the properties the library relies on. `failNext` makes chosen
    calls fail.
  - `storage/memory-adapter.ts` is the full memory backend.
  - Every adapter must pass `test-support/adapter-contract.ts`.
- **Test support outside `src/`.** `test-support/` at the package's top
  holds what tests and the e2e suites import and production never does:
  the adapter contract, a fixed `StaticTokenSource`, the fake Drive and
  its Playwright route, and fake file-system handles. The exports map
  serves it as `@lopsy/photos-core/test-support/*` and refuses
  `*.test` paths.
- **Fake Drive.**
  - `test-support/fake-drive.ts` fakes the Drive v3 endpoints that
    the real `GoogleDriveAdapter` uses, as a fetch function.
  - `test-support/playwright-fake-drive.ts` serves it to a browser page.
  - Tests never talk to Google.
- **Seeded convergence.** Devices make random commands with a seeded
  random source (`test-support/random.ts`), sync in shuffled orders, and
  must end with equal `canonicalView`s. Tests: `convergence.test.ts`,
  `presets.test.ts`, `areas.test.ts`.
  - The integrity tests (`integrity.test.ts`, `regressions.test.ts`,
    `import/integrity.test.ts`) each reproduce a bug that was found:
    crashes between writes, failing stores, and interrupted uploads.
- **Browser harness.** `e2e/harness/` is a Vite page that loads
  photos-core in Chromium, for the parts that need a real browser:
  IndexedDB, Web Locks, OPFS, the GIS token stub, resumable uploads
  across a reload, and two devices syncing on the fake Drive.
  `e2e/browser.spec.ts` drives it.
- **Benchmarks.** `library/scale.bench.test.ts` and `search/bench.test.ts`
  hold the 50,000-photo budgets of [spec 11](../../docs/photonamous-spec.md#11-performance-budgets).
