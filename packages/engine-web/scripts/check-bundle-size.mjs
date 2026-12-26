#!/usr/bin/env node
// Size budget for the engine bundle, per docs/engine-migration-plan.md
// ("Budgets"). Run after `pnpm run wasm:build`.
//
// The migration reshapes most of the engine, so its download size is
// checked on every PR rather than discovered at the end. This script
// measures the wasm binary and its JS glue and fails if either has grown
// more than MARGIN past its recorded budget.
//
// To accept a size increase, raise the budget below in the same PR and
// say why. When a PR makes the bundle meaningfully smaller, lower the
// budget so the saving is kept.
//
// The margin absorbs toolchain drift: the same source builds to slightly
// different sizes as rustc, wasm-pack and wasm-opt versions move.

import { existsSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const PKG = join(ROOT, 'pkg');

const MARGIN = 0.03;

// Bytes, as built by CI, which is where this check is enforced. A local
// build can differ by a percent or two (a macOS build of the same source
// came out 1.8% larger). `gzip` is what a typical visitor downloads.
//
// Raised in Phase 6.6 by what that step measurably added to a local build
// (39.5 KB of wasm, 0.9%; 1.5 KB of glue): a readback became a future the
// backend completes, and each of the 26 read exports a task that can wait
// for one. The wgpu build needs both, and the two builds share the engine.
//
// Raised again to what CI measures for the engine as it stands: the glue
// had grown past the margin (3.2% raw, 5.0% gzip) through engine changes
// that did not raise the budget with them, so the check failed on every
// PR, whether or not it touched the engine. The wasm binary was inside
// the margin (1.8% raw, 0.6% gzip) and is re-based with it.
//
// The glue was raised for Photonamous' RAW develop exports (setRawDevelop,
// clearRawDevelop, rafRenderLinearBand, rafRenderBinnedLinear,
// rafDevelopDefaults, rafDevelopProfiles, readDevelopHistogram, autoTone,
// rafAutoWhiteBalance) by what they measurably added to the wasm-bindgen
// glue of a local release build: 7,596 B raw, 1,351 B gzip (+3.8 % and
// +6.4 %, past the margin on their own).
//
// The wasm was raised to what CI measured with those exports in (run
// 44283534311, commit 4c81d17: 4,366,533 B raw, 1,857,436 B gzip; +2.31 %
// and +0.89 % over the old budget): still inside the margin, but the
// colour controls that follow would otherwise eat the rest of it.
//
// The glue was raised again for Photonamous' colour, detail, areas and
// finish exports (setImageColorGrading, setImageColorMixer, setImageDetail,
// setImageLocalContrast, setImageAreas, setImageAreaOverlay,
// setImageFinish, setImageDetailMaskView, setClippingWarning, their
// clears, exportTiff16, sampleNeutralWhiteBalance, rafWhiteBalancePresets
// and rafWhiteBalanceKelvin), to what a local build measured with them in:
// 216,567 B raw, 24,208 B gzip. The glue is wasm-bindgen output, so CI
// measures the same bytes (it did for the previous raise).
//
// Both were then set to what CI measured with the whole Photos develop
// chain in (run 44313084566, commit d8018ba: wasm 4,459,984 B raw and
// 1,893,525 B gzip, +2.14 % and +1.94 %; glue 217,124 B and 24,392 B):
// the detail, local contrast, areas, finish and screen-only view passes,
// the white-balance picker and presets, TIFF, and the decode limits. Every
// develop pass compiles lazily, so Lopsy pays only the download.
//
// Raised for Photonamous' linear pipeline, to what a local release build
// measures with all of it in and main merged (wasm 4,846,059 B raw and
// 2,020,125 B gzip, +8.7 % and +6.7 %; glue 266,066 B and 34,038 B, +22.5 %
// and +39.6 %). The wasm grew by the working space, tone, look and output
// stages and their CPU references, highlight reconstruction, the linear
// local contrast, the HDR file encoders (PQ PNG, gain maps and their JPEG
// container), the ICC profiles built from primaries, and DNG as a RAW
// photo with the two-illuminant colour method. The glue grew by their
// exports: about sixty, most taking typed arrays, which is what
// wasm-bindgen spends bytes on. CI's wasm differs from a local build's by
// a fraction of a percent, inside the margin; re-base on its numbers when
// it has run.
//
// Raised for Sony ARW (the lossy, uncompressed and lossless decoders, the
// SR2 block's cipher, and decodeAndUploadArw, isSonyRaw, sonyRawInfo and
// the arw… linear exports), to what a local release build measures with
// them in. A build of the same tree without those exports measured wasm
// 4,848,472 B raw and 2,021,835 B gzip, glue 266,750 B and 34,297 B; with
// them, +55,320 B (+1.1 %) and +22,341 B of wasm, +9,335 B and +1,348 B
// of glue (+3.5 % and +3.9 %, past the margin on their own).
//
// Re-based after Sony ARW's colour and exposure, to what a local release
// build measures (wasm 5,005,552 B raw and 2,089,277 B gzip; glue 278,698 B
// and 36,044 B), because the two steps together had used two thirds of the
// margin: measured colour for eleven Sony bodies and its white-balance
// exports (+13.9 KB of wasm, +2.6 KB of glue), and the JPEG decoder that
// reads the camera's embedded preview so an ARW opens as bright as the
// camera rendered it (jpeg-decoder 0.3.2 without threads, with the exposure
// match: +88.9 KB raw, +38.6 KB gzip).
//
// Re-based for the format-neutral RAW interface (lopsy_core::raw and the
// raw… exports: rawFormatOf, rawPrepare and its RawPrepared, rawPlanBands,
// rawRenderLinearBand, rawRenderFinishedBand, rawWhiteBalance,
// rawTemperatureForKelvin, decodeAndUploadRawBaked), to what a local
// release build measures with them in: +93.7 KB of wasm raw (+1.9 %) and
// +24.1 KB gzip, +12.8 KB of glue raw and +1.5 KB gzip (+4.6 % and +4.3 %,
// past the margin on their own: wasm-bindgen spends glue on every export).
// The old raf…, dng… and arw… exports stayed for Lopsy then; all but
// rafPrepare, rafPlanBands, rafRenderBand and decodeAndUploadDng were
// deleted later as dead, with rawFormatOf (review 9.2, 2 Dec 2026).
//
// Re-based after the Standard look and the rest of the universal RAW path,
// to what a local release build measures (wasm 5,142,743 B raw and
// 2,126,718 B gzip, +0.85 % and +0.63 %; glue 295,881 B and 38,160 B,
// +1.49 % and +1.55 %), because together they had used half the margin:
// the parametric Standard curve and the opening look of DNG and ARW, the
// ProRAW preview match, profile roles, DNG's ProfileGainTableMap and its
// own tone curve, a RAF's white-balance presets read from the file (the
// per-camera table they replace was smaller than the reader), and three
// exports (rawAutoWhiteBalance, RawRenderedBand, rawRendersFinishedBands).
//
// The glue was re-based for tiles, to what a local release build measures
// with them in (306,199 B raw, 39,552 B gzip; +3.49 % and +3.65 % over the
// old budget): the document region, the apron and the window upload
// (setDocumentRegion, clearDocumentRegion, developApron,
// uploadLayerPixelsF32Window) had already taken it to +2.72 % gzip with
// their doc comments cut to a line; the whole-picture assembly the export
// encoders run on (beginExportAssembly, assembleExportTile, a readback,
// encodeExportAssembly, assembledGainMap, clearExportAssembly) and
// rawPlanWindowBands took it past the margin. The wasm stays inside it
// (+1.39 % raw, +1.38 % gzip) and keeps its budget.
//
// The wasm was re-based for Canon and Nikon RAW, to what a local release
// build measures with them in (5,335,626 B raw, 2,192,272 B gzip; +3.75 %
// and +3.08 % over the old budget): the CR2 decoder (lossless JPEG in
// slices, levels and colour filter measured from the data, Canon's colour
// data), the CR3 container reader that refuses its codec with a sentence,
// the uncompressed NEF decoder (five packings, Nikon's maker note), the
// matrices for three of those bodies, and the parsers' hardening that
// followed review. They add no exports: the RAW interface takes them, so
// the glue stays inside its margin and keeps its budget.
//
// Both were re-based for Photonamous' lens corrections, to what a local
// release build measures with them in (wasm 5,500,609 B raw, 2,255,746 B
// gzip; glue 313,018 B raw, 40,785 B gzip; +3.09 % and +2.90 %, +2.23 %
// and +3.12 % over the old budgets): the lens model and its CPU reference
// (lopsy_core::lens), a DNG's lens opcodes with their gain maps, the lens
// pass's shader in both translations, and three exports
// (compositeLayerTransformLens, lensSourceWindow, lensWindowBound) had
// taken the wasm to +2.74 % raw and the glue to +2.35 % gzip; the export's
// photo pass (output sharpening and the watermark), which merged beside
// them and kept the old budget, took both past the margin.
//
// The glue was re-based to what CI measures for main at b02ce0f3 (run
// 46546082934: 320,452 B raw, 42,065 B gzip; +2.37 % and +3.14 % over the
// old budget), past the margin since the export encoders moved into a
// worker: the 16-bit export's read and encode apart (readExportU16,
// exportU16Size, encodeTiff16, encodePng16) merged without raising it, so
// the check failed on every PR, whether or not it touched the engine. The
// wasm was inside the margin (-0.59 % raw, +0.71 % gzip) and keeps its
// budget.
//
// Both were re-based after Photonamous' editing tools, to what CI measured
// with all of them in and #1881's noise reduction merged (run 46588277948:
// wasm 5,664,130 B raw and 2,342,839 B gzip, +2.97 % and +3.86 % over the
// old budget; glue 326,265 B and 43,314 B, +1.81 % and +2.97 %), because
// together they had used the whole margin though each stayed inside it.
// The wasm grew by #1881's wavelet noise reduction and noise profiles
// (+0.46 % raw, +1.63 % gzip on its own, merged without a raise) and by
// the tools: Auto white balance's neutral (lopsy_core::scene_white,
// readSceneNeutral), the black & white mix (lopsy_core::bw_mix,
// setDevelopMonochrome, readAutoMonochromeMix), the colour curves in the
// look pass, masks that follow edges and smoothed ranges (three develop
// shaders), the perspective line finder (lopsy_core::perspective_lines,
// detectPerspectiveLines), and spot fixes (lopsy_core::spots, the spot
// shader, setDevelopSpots, findSpotSource); the glue by those exports.
// Every develop pass compiles lazily, so Lopsy pays only the download.
//
// Both were re-based again for the stack of Photonamous image-quality PRs,
// to what CI measured with camera profiles in (run 46996015856: wasm
// 5,817,651 B raw and 2,401,345 B gzip, +2.71 % and +2.50 % over the old
// budget; glue 338,573 B and 45,294 B, +3.77 % and +4.57 %). Each PR stayed
// inside the margin on its own, and together they used it up: the ARW lens
// tables (lopsy_core::arw::lens), the ICC reader and print preview
// (lopsy_core::icc, print_preview and its shader), edge fringing (four
// develop passes and lopsy_core::defringe), and camera profiles (the DCP
// reader lopsy_core::dcp, calibration, Amount and their setters). The
// print-space exports and the Bayer demosaic above them stay inside the
// margin of this budget (+0.07 % and +0.48 % raw).
//
// The wasm was re-based for the wave 2 stack of the 2 December review
// (PRs #1927–#1941), to what CI measured at its top: 6,085,919 B raw and
// 2,502,551 B gzip, +4.61 % and +4.21 % over the old budget. Per layer in
// CI: develop-state (one serde DevelopParams set whole, curve sampling in
// lopsy_core::curve) took it to +2.94 %, gpu-passes (texture generations
// and owners, one- and two-channel textures, incremental mask strokes,
// TypeScript off the GL context) past the margin to +4.15 %, the photo
// module and frame geometry, the off-page decode exports and the strip
// reads to +5.13 % at export-memory, and core-raw's one PreparedBayer
// and one colorimetry module back to +4.61 %. The glue shrank (-1.99 %
// raw) and keeps its budget.
//
// The wasm's raw budget was raised by 44 KB (+0.7 %), the least that lets a
// local release build of the brush work pass (6,313,391 B, +3.74 % over the old
// budget; gzip, what a visitor downloads, is +0.9 % and keeps its budget): a
// stroke's passes as a whole (rim, light on thick paint, washes that merge), and
// the dab shader's drying, streaks, build-up and fine lines. The dab shader is
// embedded once for each of its three tips, some 14 KB each; one program for all
// three would save about two of them, not enough to stay inside the old budget.
const BUDGET = {
  'lopsy_wasm_bg.wasm': { raw: 6_130_000, gzip: 2_502_551 },
  'lopsy_wasm.js': { raw: 338_573, gzip: 45_294 },
};

function format(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function percent(actual, budget) {
  const delta = ((actual - budget) / budget) * 100;
  return `${delta >= 0 ? '+' : ''}${delta.toFixed(2)}%`;
}

if (!existsSync(PKG)) {
  console.error(`No engine build at ${PKG}. Run: pnpm run wasm:build`);
  process.exit(2);
}

const errors = [];

for (const [file, budget] of Object.entries(BUDGET)) {
  const bytes = readFileSync(join(PKG, file));
  const actual = { raw: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length };
  for (const kind of ['raw', 'gzip']) {
    const line = `${file} ${kind}: ${actual[kind]} bytes (${format(actual[kind])}), budget ${budget[kind]} (${percent(actual[kind], budget[kind])})`;
    console.log(line);
    if (actual[kind] > budget[kind] * (1 + MARGIN)) {
      errors.push(line);
    }
  }
}

if (errors.length > 0) {
  console.error(`\nBundle size check failed: more than ${MARGIN * 100}% over budget.\n`);
  for (const error of errors) console.error(`  ${error}`);
  console.error('\nIf the growth is intended, raise the budget in packages/engine-web/scripts/check-bundle-size.mjs and explain why.');
  process.exit(1);
}

console.log('\nBundle size check: OK.');
