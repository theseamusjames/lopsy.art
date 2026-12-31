#!/usr/bin/env node
// Enforces the GPU-only pixel data policy documented in docs/pixel-data-debt.md.
//
// Rejects `new ImageData`, `new Uint8ClampedArray`, and `new Float32Array`
// under src/ except in files that appear in the allowlist below, and fails
// if an allowlisted file exceeds its recorded baseline count.
//
// Lopsy's src/ by default; `--app photonamous` checks apps/photonamous/src
// against its own allowlist (PHOTONAMOUS_ALLOWLIST, below), and
// `--package <name>` the src/ of a shared package, packages/<name>, which
// has no allowlist: the TypeScript both apps share allocates no pixels.
//
// When you legitimately need to add a new entry, update this allowlist
// AND update docs/pixel-data-debt.md in the same PR.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const LOPSY_ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const appArg = process.argv.indexOf('--app');
const packageArg = process.argv.indexOf('--package');
const PACKAGE = packageArg >= 0 ? process.argv[packageArg + 1] : null;
const APP = PACKAGE ? `packages/${PACKAGE}` : appArg >= 0 ? process.argv[appArg + 1] : 'lopsy-web';
if (!PACKAGE && APP !== 'lopsy-web' && APP !== 'photonamous') {
  console.error(`Pixel-debt check: unknown app ${APP} (lopsy-web or photonamous)`);
  process.exit(2);
}
const ROOT = PACKAGE
  ? join(LOPSY_ROOT, '..', '..', 'packages', PACKAGE)
  : APP === 'photonamous' ? join(LOPSY_ROOT, '..', 'photonamous') : LOPSY_ROOT;
const SRC = join(ROOT, 'src');

const PATTERN = /\bnew\s+(ImageData|Uint8ClampedArray|Float32Array)\b/g;

// Allowlist keyed by POSIX-style path relative to repo root.
// Each entry is the number of matches the file may contain. New code must
// keep counts steady or drive them down — never up.
//
// When adding an entry, update docs/pixel-data-debt.md in the same PR if
// the file represents production code (not a test fixture or already-tracked
// engine plumbing). Comments below cross-reference the tracking issue when
// the debt has a GPU-port plan.
const LOPSY_ALLOWLIST = {
  // ──────────────────────────────────────────────────────────────────────
  // Test files — fixtures allocate pixel buffers to exercise real code
  // paths. These don't ship to users; they only need to round-trip.
  // ──────────────────────────────────────────────────────────────────────
  'src/app/editor-store.test.ts': 5,
  'src/app/store/document-slice.test.ts': 1,              // #1545 selection-mask fixture
  'src/app/tool-settings-store.test.ts': 6,                // +1: a preset's texture fixture
  'src/app/interactions/interaction-types.test.ts': 1,
  'src/app/interactions/move-handlers.test.ts': 1,
  'src/app/interactions/quick-mask-move.test.ts': 2,
  'src/app/interactions/transform-handlers.test.ts': 1,
  'src/app/interactions/live-float.test.ts': 2,       // selection-mask fixtures
  'src/app/interactions/mask-edit-move-guard.test.ts': 1, // selection-mask fixture
  'src/app/interactions/mesh-warp-history.test.ts': 1, // #2084 selection-mask fixture
  'src/app/interactions/path-stroke.test.ts': 1,      // #1292 stroke-patch fixture
  'src/app/interactions/prefloat.test.ts': 6,         // #1076 selection-mask fixtures
  'src/app/interactions/float-layer-selection.test.ts': 2, // #1605 selection-mask fixtures, +1: #1675 scaled-selection fixture
  'src/app/interactions/transform-lift-mask.test.ts': 2,   // #1675 selection-mask fixtures
  'src/app/interactions/selection-nudge.test.ts': 1,  // #1480 selection-mask fixture
  'src/app/interactions/whole-layer-float.test.ts': 2, // #1801 layer-alpha and selection-mask fixtures
  'src/app/store/actions/add-layer-mask.test.ts': 2,      // #1545 selection-mask fixtures
  'src/app/store/actions/align-layer.test.ts': 3,         // +1: #1517 marquee-over-multi-select fixture mask
  'src/app/store/actions/crop-canvas.test.ts': 1,
  'src/app/store/actions/duplicate-layer.test.ts': 1,
  'src/app/store/actions/flatten-image.test.ts': 1,
  'src/app/store/actions/layer-property-updates.test.ts': 2,
  'src/app/store/actions/merge-down.test.ts': 1,
  'src/app/store/actions/open-image.test.ts': 5,
  'src/app/store/actions/rasterize-style.test.ts': 1,
  'src/app/store/actions/remove-layer-mask.test.ts': 1,
  'src/app/store/actions/remove-layer.test.ts': 1,
  'src/app/store/actions/resize-canvas.test.ts': 1,
  'src/app/store/actions/resize-image.test.ts': 1,
  'src/app/store/clipboard-image-match.test.ts': 1,
  'src/app/store/history-metadata-mask-flush.test.ts': 1,  // #782/#780 mask-read-queue fixture
  'src/app/store/history-snapshot-release.test.ts': 1,  // #1005 layer-mask fixture
  'src/engine-wasm/engine-sync.test.ts': 7,            // +4: uploadLayerMaskIfChanged fixtures (#780)
  'src/engine-wasm/sync-layers.test.ts': 13,           // +3: #734 mask-readback seed tests, +2: #780 mask gate tests
  'src/engine-wasm/sync-selection.test.ts': 5,         // #763 seedSelectionMaskRef fixtures
  'src/engine-wasm/sync-state.test.ts': 11,            // +4: #781 preserveContentRefs fixtures
  'src/engine/pixel-data-manager.test.ts': 2,
  'src/engine/pixel-data.test.ts': 1,
  'src/filters/auto-enhance.test.ts': 1,
  'src/filters/curves.test.ts': 3,
  'src/filters/surface-blur.test.ts': 5,
  'src/io/project-save.test.ts': 1,
  'src/panels/AdjustmentsPanel/histogram-compute.test.ts': 2,
  'src/app/mask-read-queue.test.ts': 17,                     // +4: rAF quiescence tests for #760, +3: disowned-read fixtures
  'src/app/mask-data-sync.test.ts': 1,                       // #780 fixture mask
  'src/app/store/actions/mask-gpu-carry.test.ts': 1,         // fixture mask for the GPU copy and remap
  'src/app/store/mask-history.test.ts': 1,                   // #780 fixture mask
  'src/panels/LayerPanel/LayerPanel.test.ts': 1,             // replacement mask bytes for updateLayerMaskData
  'src/panels/LayerPanel/layer-selection.test.ts': 4,        // layer-alpha fixture for selectLayerAlpha, +3: late-read fixtures
  'src/panels/LayerPanel/thumbnail-read-queue.test.ts': 1,   // fixture buffer for mocked readback
  'src/panels/PathsPanel/path-to-selection.test.ts': 1,     // #2059 fake 2D-context ImageData fixture
  'src/layers/mask-remap.test.ts': 1,                  // #1357 fixture mask
  'src/selection/selection-to-path.test.ts': 2,
  'src/selection/selection.test.ts': 21,               // +2: #1038 grow/shrink circle and rect fixtures, +2: combine-mode fixtures
  'src/test-setup.ts': 1,
  'src/test/canvas-mock.ts': 3,
  'src/tools/brush/brush-from-selection.test.ts': 3,
  'src/tools/brush/brush-texture-settings.test.ts': 1,
  'src/tools/brush/media-brushes.test.ts': 1,              // 1x1 tip fixture
  'src/tools/brush/preset-io.test.ts': 1,                  // 2x2 texture fixture
  'src/tools/crop/perspective-crop-interaction.test.ts': 1,
  'src/tools/crop/perspective-crop.test.ts': 3,             // see #441 (delete with prod file)
  'src/tools/fill/fill-interaction.test.ts': 4,              // +1: #780 no-re-upload fixture
  'src/tools/gradient/gradient-interaction.test.ts': 1,        // #732 mask-mode fixture buffer
  'src/tools/magnetic-lasso/magnetic-lasso-strategy.test.ts': 5, // +1: unsnapped-trace fixture
  'src/tools/magnetic-lasso/magnetic-lasso.test.ts': 2,
  'src/tools/marquee/marquee-strategy.test.ts': 10,      // +1: add/subtract/intersect selection fixture, +1: #1188 move-clip fixture
  'src/tools/move/move.test.ts': 1,
  'src/tools/path/boolean-ops.test.ts': 1,
  'src/tools/quick-select/quick-select-interaction.test.ts': 3,
  'src/tools/quick-select/quick-select.test.ts': 3,
  'src/tools/text/text-interaction.test.ts': 3,               // #757 drops the JS RGBA fixtures
  'src/tools/transform/transform.test.ts': 5,         // +2: #818 off-canvas float growth fixtures, +1: mask resample fixture
  'src/tools/wand/wand-strategy.test.ts': 6,           // +2: intersect and feather-only-new-region fixtures
  'src/utils/bmp-encoder.test.ts': 2,

  // ──────────────────────────────────────────────────────────────────────
  // Tracked pixel-data debt — documented in docs/pixel-data-debt.md §1.
  // The pixelDataManager ImageData orchestration layer; collapses to a
  // thin upload-and-forget wrapper once every filter has a GPU shader.
  // ──────────────────────────────────────────────────────────────────────
  'src/engine/pixel-data.ts': 1,

  // ──────────────────────────────────────────────────────────────────────
  // Tracked mask debt — documented in docs/pixel-data-debt.md §3.
  // Layer-mask CPU paint path; migration to a mask paint dab shader pending.
  // ──────────────────────────────────────────────────────────────────────
  'src/app/interactions/move-handlers.ts': 4,
  'src/app/interactions/quick-mask-move.ts': 1,
  'src/app/store/actions/add-layer-mask.ts': 1,
  'src/app/useCanvasInteraction.ts': 1,                      // mask-buffer copies (nudge path)
  'src/app/mask-data-sync.ts': 1,                            // lazy mask readback wrap (#780)
  'src/tools/fill/fill-interaction.ts': 1,                   // bucket fill writes mask data

  // ──────────────────────────────────────────────────────────────────────
  // Selection mask — explicitly OK per the policy table.
  // ──────────────────────────────────────────────────────────────────────
  'src/app/interactions/selection-handlers.ts': 5,          // +1: wraps the Rust combine_selections result
  'src/app/MenuBar/MenuBar.tsx': 1,                          // GPU feather readback creates Uint8ClampedArray
  'src/tools/marquee/marquee-strategy.ts': 1,
  'src/tools/wand/wand-strategy.ts': 1,
  'src/panels/LayerPanel/layer-selection.ts': 3,             // +1: #1801 the layer's whole alpha, past the canvas edge
  'src/app/interactions/layer-alpha-selection.ts': 1,       // #1801 selection mask rebuilt from a moved layer's alpha
  'src/panels/PathsPanel/path-to-selection.ts': 1,
  'src/selection/selection.ts': 15,                          // see #442 — feather pass should move to existing GPU helper; +1: #1038 grow/shrink distance grid; +1: #1188 translateSelectionMask (moved from marquee-strategy.ts)
  'src/tools/lasso/lasso.ts': 1,
  'src/tools/transform/transform-mask.ts': 1,
  'src/app/interactions/transform-lift-mask.ts': 2,         // #1675 lift mask for a transformed selection

  // ──────────────────────────────────────────────────────────────────────
  // GPU readback — explicitly OK per the policy table.
  // ──────────────────────────────────────────────────────────────────────
  'src/engine-wasm/gpu-pixel-access.ts': 4,
  'src/app/store/history-worker.ts': 2,

  // Quick mask GPU readback — selection mask from GPU texture.
  'src/app/interactions/quick-mask-ops.ts': 1,

  // ──────────────────────────────────────────────────────────────────────
  // File I/O — produce raw buffers for encoders / parsers / loaders.
  // ──────────────────────────────────────────────────────────────────────
  'src/app/MenuBar/menus/file-menu.ts': 1,                   // Export dialog preview composite
  'src/io/export-image.ts': 1,                               // export composite (PNG/JPEG/WebP/BMP), moved from file-menu.ts
  'src/io/project-load.ts': 1,                               // .lopsy project unpack
  'src/io/psd.ts': 2,                                        // leaf + group mask unpack

  // ──────────────────────────────────────────────────────────────────────
  // Clipboard — paste-from-clipboard wraps decoded bytes into ImageData
  // for the existing upload pipeline. Aliased views, not new heap. See §1.
  // ──────────────────────────────────────────────────────────────────────
  'src/app/store/clipboard-slice.ts': 2,

  // ──────────────────────────────────────────────────────────────────────
  // Wide-gamut ImageData plumbing — engine infrastructure.
  // ──────────────────────────────────────────────────────────────────────
  'src/engine/canvas-ops.ts': 1,
  'src/engine/color-space.ts': 5,

  // ──────────────────────────────────────────────────────────────────────
  // Tracked GPU-port debt — each file has a dedicated tracking issue
  // for the shader port that will eliminate the CPU implementation.
  // ──────────────────────────────────────────────────────────────────────
  'src/panels/ChannelsPanel/ChannelsPanel.tsx': 1,           // GPU readback creates ImageData for thumbnail
  'src/tools/crop/perspective-crop.ts': 1,                   // #441 — port homography warp to GPU
  'src/tools/liquify/liquify.ts': 2,                         // #443 — port displacement map to GPU
  'src/tools/quick-select/quick-select-interaction.ts': 4,   // quick-select pixel readback, port pending
  'src/tools/quick-select/quick-select.ts': 2,               // quick-select mask build, port pending
  'src/tools/path/boolean-ops.ts': 3,                        // canvas-based boolean ops; see #465 (DOM-in-tools cleanup)

  // ──────────────────────────────────────────────────────────────────────
  // Pattern + thumbnail generation — UI previews / navigator tile copy.
  // ──────────────────────────────────────────────────────────────────────
  'src/app/pattern-store.ts': 2,
  'src/panels/NavigatorPanel/NavigatorPanel.tsx': 2,         // pixel readback + ImageData wrap for thumbnail render

  // ──────────────────────────────────────────────────────────────────────
  // Brush engine scaffolding — stamps, shape data, ABR / preset I/O.
  // ──────────────────────────────────────────────────────────────────────
  'src/app/tool-settings-store.ts': 0,                       // tip generators moved to builtin-presets
  'src/tools/brush/builtin-presets.ts': 7,                   // built-in brush tip generation
  'src/app/MenuBar/brush-actions.ts': 2,                     // brush-from-selection / brush-from-layer
  'src/components/BrushModal/BrushDabPreview.tsx': 2,        // brush preview blur kernel + output
  'src/components/BrushModal/BrushModal.tsx': 1,             // texture-image grayscale import
  'src/tools/brush/abr-parser.ts': 4,
  'src/tools/brush/brush-from-selection.ts': 4,
  'src/tools/brush/brush.ts': 1,
  'src/tools/brush/builtin-brushes.ts': 1,                   // PNG → grayscale tip decode
  'src/tools/brush/preset-io.ts': 1,                         // Base64 → bytes for preset import

  // ──────────────────────────────────────────────────────────────────────
  // Transform matrices — Float32Array is the WebGL matrix shape.
  // ──────────────────────────────────────────────────────────────────────
  'src/app/interactions/move-transform-buttons.ts': 4,       // the Move options' flip and quarter-turn matrices
  'src/app/interactions/transform-handlers.ts': 2,
  'src/tools/transform/transform.ts': 2,
};

// Photonamous (apps/photonamous/src), keyed relative to apps/photonamous.
// docs/pixel-data-debt.md, "Photonamous", says what each is. None holds a
// picture: they are settings the engine takes as floats.
const PHOTONAMOUS_ALLOWLIST = {
  // Test fixtures.
  'src/engine/color-curves.test.ts': 4,
  'src/engine/encode/encode-client.test.ts': 1,
  'src/engine/encode/encode-jobs.test.ts': 2,
  'src/engine/lens.test.ts': 1,
  'src/engine/perspective-auto.test.ts': 2,
  'src/engine/raw/decode-exports.test.ts': 1,
  'src/engine/raw/pixel-upload.test.ts': 2,
  'src/engine/scene-white-balance.test.ts': 6,

  // Settings as the engine's float layouts: curve tables, looks, masks, spots, lens gains.
  'src/engine/areas.ts': 3,
  'src/engine/color-curves.ts': 2,
  'src/engine/develop-engine.ts': 1,          // one spot's floats for the heal preview
  'src/engine/develop-stages.ts': 6,
  'src/engine/lens.ts': 1,
  'src/engine/spots.ts': 1,
  'src/engine/raw/raw-worker.ts': 1,          // an empty clip-levels array, never pixels

  // A 1 × 1 probe of whether the browser's canvas keeps Display P3.
  'src/engine/browser-decode.ts': 2,
};

const ALLOWLIST = PACKAGE ? {} : APP === 'photonamous' ? PHOTONAMOUS_ALLOWLIST : LOPSY_ALLOWLIST;

function walk(dir) {
  const results = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const s = statSync(full);
    if (s.isDirectory()) {
      if (name === 'node_modules' || name === 'pkg') continue;
      results.push(...walk(full));
    } else if (/\.(ts|tsx)$/.test(name)) {
      results.push(full);
    }
  }
  return results;
}

function countMatches(file) {
  const text = readFileSync(file, 'utf8');
  const m = text.match(PATTERN);
  return m ? m.length : 0;
}

function toPosix(p) {
  return p.split(sep).join('/');
}

const files = walk(SRC);
const violations = [];
const regressions = [];
const cleaned = [];

for (const file of files) {
  const rel = toPosix(relative(ROOT, file));
  const count = countMatches(file);
  if (count === 0) continue;

  const budget = ALLOWLIST[rel];
  if (budget === undefined) {
    violations.push({ file: rel, count });
    continue;
  }
  if (count > budget) {
    regressions.push({ file: rel, count, budget });
  } else if (count < budget) {
    cleaned.push({ file: rel, count, budget });
  }
}

let exitCode = 0;

if (violations.length > 0) {
  exitCode = 1;
  console.error('Pixel-debt check failed: new files contain banned allocations.');
  console.error('See docs/pixel-data-debt.md for the policy.');
  console.error('');
  for (const v of violations) {
    console.error(`  ${v.file}: ${v.count} allocation(s) — not in allowlist`);
  }
  console.error('');
}

if (regressions.length > 0) {
  exitCode = 1;
  console.error('Pixel-debt check failed: allowlisted files exceeded their budget.');
  console.error('');
  for (const r of regressions) {
    console.error(`  ${r.file}: ${r.count} found, budget ${r.budget}`);
  }
  console.error('');
}

if (cleaned.length > 0) {
  console.error('Pixel-debt check: allowlist is stale — these files have fewer allocations than recorded.');
  console.error('Reduce the budget in scripts/check-pixel-debt.mjs to lock in the improvement.');
  console.error('');
  for (const c of cleaned) {
    console.error(`  ${c.file}: ${c.count} found, budget ${c.budget}`);
  }
  console.error('');
  exitCode = 1;
}

if (exitCode === 0) {
  console.log(`Pixel-debt check (${APP}): OK.`);
}

process.exit(exitCode);
