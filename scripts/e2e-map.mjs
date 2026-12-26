/**
 * Which Playwright specs a change can affect: the map `scripts/e2e-select.mjs`
 * reads for the PR job "E2E (targeted)" (.github/workflows/pr.yml).
 *
 * Paths are from the repository root. Spec patterns are relative to the
 * app's `e2e/` folder. In both:
 *
 * - `*` is any run of characters but `/`, `**` any run including `/`,
 *   `{a,b}` either one;
 * - `:name` in a path captures one folder or file name, and the same
 *   `:name` in a spec pattern is replaced by it in kebab case
 *   (`src/components/:c/**` with ExportDialog gives `export-dialog`);
 * - `@smoke` and `@rendering` stand for the app's sets below.
 *
 * A path goes through `ignore`, then every rule that matches it (all of
 * them add specs). A path that `docs` matches runs nothing, unless a rule
 * with `docsToo` matches it. A rule's `fallback` is used when its specs
 * match none. A rule with `whenUnmatched` applies only to a path no other
 * rule placed. A path nothing places runs both apps' smoke sets. A path
 * whose change is only to comments and layout runs nothing (with `--base`).
 * Changed specs, and specs that import a changed e2e helper, are found
 * without the map. A spec in `measure` or `expensive` is chosen only by a
 * rule that names it, and never in the gate (`--local`).
 *
 * To extend it: add a rule near the ones for the same folder. The unit test
 * (`scripts/e2e-select.test.mjs`) fails when a spec named here without a
 * wildcard does not exist.
 */

/** At most this many specs per app; the selector says which it left out. */
export const caps = { lopsy: 30, photonamous: 30 };

export const apps = {
  lopsy: {
    dir: 'apps/lopsy-web',
    // Run under configs of their own (playwright.config.ts names them).
    ownConfig: ['build-preview.spec.ts', 'photos-handoff.spec.ts', 'photos-grade.spec.ts'],
    sets: {
      smoke: [
        'canvas-visible.spec.ts',
        'tools.spec.ts',
        'layer-panel.spec.ts',
        'history.spec.ts',
        'export-formats.spec.ts',
        'rendering.spec.ts',
      ],
      rendering: [
        'rendering.spec.ts',
        'canvas-visible.spec.ts',
        'brush-system.spec.ts',
        'pass-through-blend.spec.ts',
        'effect-cache-invalidation.spec.ts',
        'export-formats.spec.ts',
        'export-color-profile.spec.ts',
        'undo-redo-bit-exact-1741.spec.ts',
        'viewport-present-only.spec.ts',
        'text-tool.spec.ts',
        'bloom-filter.spec.ts',
        'curves.spec.ts',
      ],
    },
  },
  photonamous: {
    dir: 'apps/photonamous',
    // site and offline: playwright.site.config.ts; roundtrip: e2e/roundtrip.config.ts.
    ownConfig: ['site.spec.ts', 'offline.spec.ts', 'roundtrip.spec.ts'],
    sets: {
      smoke: [
        'renderer.spec.ts',
        'library-browser.spec.ts',
        'import-sheet.spec.ts',
        'edit-view.spec.ts',
        'export-output.spec.ts',
      ],
      rendering: [
        'renderer.spec.ts',
        'edit-view.spec.ts',
        'linear-tone.spec.ts',
        'edit-color-curves.spec.ts',
        'edit-detail.spec.ts',
        'edit-finish.spec.ts',
        'edit-bw-mix.spec.ts',
        'white-balance.spec.ts',
        'edit-perspective.spec.ts',
        'edit-lens.spec.ts',
        'edit-full-size.spec.ts',
        'export-output.spec.ts',
        'export-color.spec.ts',
        'display-p3.spec.ts',
        'grade-alpha.spec.ts',
      ],
      // Specs whose tests ask which renderer runs them (gpu-args.ts `suiteRenderer`).
      // The gate runs these and @rendering on the second renderer too; every other
      // spec behaves the same on both.
      renderer: ['edit-deferred-reads.spec.ts', 'gpu-lost-engines.spec.ts', 'hdr-display.spec.ts', 'screen-views.spec.ts', 'status-bar.spec.ts'],
    },
  },
};

/**
 * Specs kept out of the gate (scripts/e2e-gate.mjs) and out of the
 * selector's wildcards, sets and helpers; the nightly runs them all. CI
 * runs one only when a rule names it, for a change to the code it covers,
 * never for a change to the spec itself. Each test in them carries the
 * Playwright tag `@measure` or `@expensive`, which the gate leaves out with
 * --grep-invert (the unit test holds the tags and these lists together).
 *
 * `measure`: they measure time, memory or GPU work, and most mean
 * something only on the machine's GPU (PHOTONAMOUS_GPU / LOPSY_GPU=hardware).
 */
export const measure = {
  lopsy: [
    'brush-perf.spec.ts',
    'brush-perf-1080.spec.ts',
    'brush-perf-6k.spec.ts',
    'effect-cache-perf.spec.ts',
    'group-adj-perf.spec.ts',
    'marching-ants-perf.spec.ts',
    'memory-profile.spec.ts',
    'memory-retouch-session.spec.ts',
    'layer-memory.spec.ts',
    'layer-memory-realistic.spec.ts',
  ],
  photonamous: ['edit-speed.spec.ts', 'edit-lens-cost.spec.ts', 'edit-render-budget.spec.ts', 'edit-texture-memory.spec.ts'],
};

/**
 * `expensive`: functional, but minutes a test. raw-parity renders every
 * sample RAW three ways (about 40 minutes on WebGL with the samples; it
 * skips itself without them, as in CI); export-tiles renders whole photos
 * and their tiles; the compositions build a picture step by step.
 */
export const expensive = {
  lopsy: ['composition-*.spec.ts'],
  photonamous: ['raw-parity.spec.ts', 'export-tiles.spec.ts'],
};

/** Paths that cannot change what an e2e spec sees. */
export const ignore = [
  '**/*.test.{ts,tsx,mjs}',
  '**/*.stories.tsx',
  '**/.storybook/**',
  '**/vitest.config.ts',
  '**/eslint.config.js',
  '**/test-setup.ts',
  '.githooks/**',
  '.gitignore',
  // The selector, its map and the gate choose specs; they cannot change one.
  'scripts/e2e-{select,map,gate,quiet-watchdog}.mjs',
  'scripts/e2e-durations.json',
  '.github/workflows/deploy.yml',
  'engine/tests/**',
  'engine/hosts/cli/**',
  'engine/test-output/**',
  'apps/lopsy-web/compositions/**',
  'apps/lopsy-web/scripts/check-*.mjs',
  'apps/lopsy-web/scripts/*.py',
  'apps/lopsy-web/scripts/{parity-compare,measure-load-time}.mjs',
  'apps/photonamous/e2e/*.{record,config}.ts',
  'apps/photonamous/e2e/demo-reel*',
];

/** Documentation: runs nothing, unless a rule above placed the path. */
export const docs = ['**/*.md', 'docs/**', 'LICENSE*', '.github/ISSUE_TEMPLATE/**'];

export const rules = [
  // ---- The engine: Rust and shaders, both apps' rendering ----
  {
    name: 'Photonamous develop chain',
    paths: ['engine/src/develop/**', 'engine/src/commands/{develop,spots}.rs'],
    photonamous: ['@rendering'],
  },
  {
    name: 'RAW decode and develop stages',
    paths: [
      'engine/core/src/{raw,raf,arw,cr2,cr3,dng,nef}/**',
      'engine/hosts/wasm/src/api/{raw,raf,arw,dng,develop}.rs',
      'engine/src/develop/**',
      'engine/src/commands/develop.rs',
      'apps/photonamous/src/engine/raw/**',
      'apps/photonamous/src/engine/{raw-develop,develop-stages}.ts',
    ],
    photonamous: ['raw-parity.spec.ts', 'edit-raw-defaults.spec.ts'],
  },
  {
    name: 'file encoders (shared by both apps)',
    paths: [
      'engine/core/src/{gain_map,gain_map_jpeg,jpeg_encode,hdr_png,tiff}.rs',
      'engine/hosts/wasm/src/api/{hdr_export,export_parts}.rs',
      'engine/src/commands/export.rs',
    ],
    lopsy: ['export-*.spec.ts'],
    photonamous: ['export-*.spec.ts'],
  },
  {
    name: 'engine',
    paths: ['engine/**'],
    exclude: [
      'engine/src/develop/**',
      'engine/src/commands/{develop,spots}.rs',
      'engine/core/src/{gain_map,gain_map_jpeg,jpeg_encode,hdr_png,tiff}.rs',
      'engine/hosts/wasm/src/api/{hdr_export,export_parts}.rs',
      'engine/src/commands/export.rs',
    ],
    // The compositions are expensive: only a rule that names them runs them.
    lopsy: ['@rendering', 'composition-shapes.spec.ts', 'composition-koi-fish.spec.ts'],
    photonamous: ['@rendering'],
  },
  {
    name: 'engine filter commands',
    paths: ['engine/src/commands/filter/**'],
    lopsy: ['*-filter.spec.ts', 'filter-*.spec.ts'],
  },
  {
    name: 'renderer selection (shared by both apps)',
    paths: ['packages/engine-web/vite/**', 'packages/engine-web/src/{renderer-*,readback-order}.ts'],
    lopsy: ['renderer-choice.spec.ts', '@smoke'],
    photonamous: ['renderer.spec.ts', '@smoke'],
  },
  {
    name: 'curves and colour grading (shared by both apps)',
    paths: ['packages/engine-web/src/{curves,color-grading}.ts'],
    lopsy: ['curves.spec.ts', 'color-grading.spec.ts'],
    photonamous: ['edit-view.spec.ts', 'linear-tone.spec.ts', 'edit-targeted-adjust.spec.ts', 'edit-color-curves.spec.ts'],
  },

  // ---- Shared packages ----
  {
    name: '@lopsy/ui',
    paths: ['packages/ui/**'],
    lopsy: ['@smoke', 'grid-slider.spec.ts', 'dock-panels.spec.ts', 'surface-menu-file.spec.ts'],
    photonamous: ['@smoke', 'accessibility.spec.ts', 'a11y-shared.spec.ts', 'sliders-150.spec.ts'],
  },
  {
    name: '@lopsy/handoff',
    paths: ['packages/handoff/**', 'apps/lopsy-web/src/io/photos-handoff/**', 'apps/lopsy-web/src/components/PhotosHandoffBar/**'],
    lopsy: ['photos-handoff-disabled.spec.ts'],
    photonamous: ['grade-alpha.spec.ts', 'lopsy-oversize.spec.ts', 'edit-in-app.spec.ts'],
  },
  {
    name: 'Brush media',
    paths: ['packages/brush-media/**'],
    lopsy: ['brush-system.spec.ts'],
  },
  {
    name: '@lopsy/tracking',
    paths: ['packages/tracking/**'],
    lopsy: ['file-error-tracking.spec.ts'],
    photonamous: ['file-error-tracking.spec.ts'],
  },
  {
    name: '@lopsy/image-metadata',
    paths: ['packages/image-metadata/**'],
    lopsy: ['export-formats.spec.ts', 'export-color-profile.spec.ts'],
    photonamous: ['export-color.spec.ts', 'export-color-fallback.spec.ts'],
  },
  {
    name: 'photos-core storage',
    paths: ['packages/photos-core/src/{storage,auth}/**'],
    photonamous: ['library-browser.spec.ts', 'library-sync.drive.spec.ts', 'add-from-drive.drive.spec.ts', 'token-renewal.drive.spec.ts', 'library-lock.spec.ts'],
  },
  {
    name: 'photos-core library',
    paths: ['packages/photos-core/src/library/**', 'packages/photos-core/src/*.ts'],
    photonamous: ['library-*.spec.ts', 'edit-library.spec.ts', 'delete-undo.spec.ts', 'set-aside-undo.spec.ts'],
  },
  {
    name: 'photos-core import',
    paths: ['packages/photos-core/src/import/**'],
    photonamous: ['import-*.spec.ts', 'raw-jpeg-pair.spec.ts'],
  },
  {
    name: 'photos-core export',
    paths: ['packages/photos-core/src/export/**'],
    photonamous: ['export-*.spec.ts'],
  },
  {
    name: 'photos-core caches, search and XMP',
    paths: ['packages/photos-core/src/{cache,search,xmp}/**'],
    photonamous: ['library-previews.spec.ts', 'library-finding.spec.ts', 'library-sync.drive.spec.ts', 'filmstrip-lazy.drive.spec.ts'],
  },
  {
    name: 'photos-core (anything else)',
    paths: ['packages/photos-core/**'],
    whenUnmatched: true,
    photonamous: ['@smoke'],
  },

  // ---- Lopsy ----
  {
    name: 'Lopsy tool',
    paths: ['apps/lopsy-web/src/tools/:tool/**'],
    lopsy: ['*:tool*.spec.ts'],
    fallback: { lopsy: ['tools.spec.ts'] },
  },
  { name: 'Lopsy magic wand', paths: ['apps/lopsy-web/src/tools/wand/**'], lopsy: ['magic-wand-*.spec.ts'] },
  { name: 'Lopsy quick select', paths: ['apps/lopsy-web/src/tools/quick-select/**'], lopsy: ['quick-selection.spec.ts'] },
  { name: 'Lopsy smooth line', paths: ['apps/lopsy-web/src/tools/smooth-line/**'], lopsy: ['hold-smooth-*.spec.ts'] },
  { name: 'Lopsy pen', paths: ['apps/lopsy-web/src/tools/path/**'], lopsy: ['pen-*.spec.ts'] },
  {
    name: 'Lopsy tool registry',
    paths: ['apps/lopsy-web/src/tools/*.ts', 'apps/lopsy-web/src/toolbox/**'],
    lopsy: ['tools.spec.ts', 'toolbox-shortcut-labels.spec.ts', 'toolbar-button-focus.spec.ts', 'surface-keys-tools.spec.ts'],
  },
  {
    name: 'Lopsy ASCII fill',
    paths: [
      'apps/lopsy-web/src/filters/ascii-fill.ts',
      'apps/lopsy-web/src/app/MenuBar/ascii-fill-actions.ts',
      'apps/lopsy-web/src/components/AsciiFillDialog/**',
    ],
    lopsy: ['ascii-fill.spec.ts', 'api/ascii-fill.spec.ts'],
  },
  {
    name: 'Lopsy filter',
    paths: ['apps/lopsy-web/src/filters/:filter.ts'],
    lopsy: ['*:filter*.spec.ts'],
    fallback: { lopsy: ['filter-selection.spec.ts', 'surface-menu-filter.spec.ts'] },
  },
  {
    name: 'Lopsy panel',
    paths: ['apps/lopsy-web/src/panels/:panel/**'],
    lopsy: ['*:panel*.spec.ts'],
    fallback: { lopsy: ['@smoke'] },
  },
  { name: 'Lopsy layers panel', paths: ['apps/lopsy-web/src/panels/LayerPanel/**'], lopsy: ['surface-panel-layers.spec.ts', 'layer-dnd-*.spec.ts', 'multi-select-layers.spec.ts'] },
  { name: 'Lopsy effects panel', paths: ['apps/lopsy-web/src/panels/LayerEffectsPanel/**'], lopsy: ['effects-*.spec.ts', 'stroke-effect-*.spec.ts'] },
  { name: 'Lopsy adjustments panel', paths: ['apps/lopsy-web/src/panels/AdjustmentsPanel/**'], lopsy: ['dynamic-adjustments.spec.ts', 'group-adj*.spec.ts'] },
  {
    name: 'Lopsy component',
    paths: ['apps/lopsy-web/src/components/:component/**'],
    lopsy: ['*:component*.spec.ts'],
    fallback: { lopsy: ['@smoke'] },
  },
  {
    name: 'Lopsy command API',
    paths: ['apps/lopsy-web/src/commands/**'],
    lopsy: ['skill-recipes.spec.ts', 'lopsy-api-editor.spec.ts'],
  },
  {
    name: 'Lopsy command',
    paths: ['apps/lopsy-web/src/commands/:command/**'],
    lopsy: ['api/:command*.spec.ts'],
  },
  {
    name: 'Lopsy menus',
    paths: ['apps/lopsy-web/src/app/MenuBar/**'],
    exclude: ['apps/lopsy-web/src/app/MenuBar/menus/*-menu.ts', 'apps/lopsy-web/src/app/MenuBar/{filter,view}-{actions,target}.ts'],
    lopsy: ['surface-menu-*.spec.ts'],
  },
  { name: 'Lopsy menu', paths: ['apps/lopsy-web/src/app/MenuBar/menus/:menu-menu.ts'], lopsy: ['surface-menu-:menu.spec.ts'], fallback: { lopsy: ['surface-menu-*.spec.ts'] } },
  { name: 'Lopsy Filter menu actions', paths: ['apps/lopsy-web/src/app/MenuBar/filter-{actions,target}.ts'], lopsy: ['surface-menu-filter.spec.ts', 'filter-selection.spec.ts'] },
  { name: 'Lopsy View menu actions', paths: ['apps/lopsy-web/src/app/MenuBar/view-actions.ts'], lopsy: ['surface-menu-view.spec.ts'] },
  {
    name: 'Lopsy keys',
    paths: ['apps/lopsy-web/src/app/shortcuts/**', 'apps/lopsy-web/src/app/useKeyboardShortcuts.ts', 'apps/lopsy-web/src/app/delete-key.ts'],
    lopsy: ['surface-keys-*.spec.ts', 'shortcut-customization.spec.ts', 'held-key-repeat-1823.spec.ts'],
  },
  {
    name: 'Lopsy store',
    paths: ['apps/lopsy-web/src/app/store/**', 'apps/lopsy-web/src/history/**'],
    lopsy: ['@smoke', 'undo-*.spec.ts', 'history-panel-fill.spec.ts', 'duplicate-layer.spec.ts', 'merge-down.spec.ts', 'layer-groups.spec.ts'],
  },
  {
    name: 'Lopsy canvas interaction',
    paths: ['apps/lopsy-web/src/app/interactions/**', 'apps/lopsy-web/src/app/useCanvas*.ts', 'apps/lopsy-web/src/app/CanvasRenderer.tsx'],
    lopsy: ['@smoke', 'move-layer.spec.ts', 'transform.spec.ts', 'zoom-scroll.spec.ts', 'brush-system.spec.ts'],
  },
  {
    name: 'Lopsy engine bridge',
    paths: ['apps/lopsy-web/src/engine-wasm/**', 'apps/lopsy-web/src/engine/**', 'apps/lopsy-web/src/app/rendering/**'],
    lopsy: ['@rendering', 'composition-shapes.spec.ts', 'composition-koi-fish.spec.ts'],
  },
  { name: 'Lopsy layers', paths: ['apps/lopsy-web/src/layers/:file.ts'], lopsy: ['*:file*.spec.ts'], fallback: { lopsy: ['layer-panel.spec.ts', 'layer-groups.spec.ts'] } },
  { name: 'Lopsy selection', paths: ['apps/lopsy-web/src/selection/**', 'apps/lopsy-web/src/app/selection-actions.ts'], lopsy: ['selection-*.spec.ts', 'select-*.spec.ts'] },
  { name: 'Lopsy files', paths: ['apps/lopsy-web/src/io/:file.ts'], lopsy: ['*:file*.spec.ts'], fallback: { lopsy: ['project-save-load.spec.ts', 'export-formats.spec.ts'] } },
  { name: 'Lopsy RAW import', paths: ['apps/lopsy-web/src/io/{raf,dng}*.ts'], lopsy: ['raf-*.spec.ts', 'dng-import.spec.ts'] },
  { name: 'Lopsy projects', paths: ['apps/lopsy-web/src/io/project-*.ts'], lopsy: ['project-*.spec.ts'] },
  { name: 'Lopsy PSD', paths: ['apps/lopsy-web/src/io/psd.ts'], lopsy: ['psd-*.spec.ts'] },
  { name: 'Lopsy export', paths: ['apps/lopsy-web/src/io/export-image.ts', 'apps/lopsy-web/src/components/ExportDialog/**'], lopsy: ['export-*.spec.ts'] },
  {
    name: 'Lopsy blog',
    docsToo: true,
    paths: ['apps/lopsy-web/blog/**', 'apps/lopsy-web/src/site/blog/**'],
    lopsy: ['blog.spec.ts'],
  },
  {
    name: 'Lopsy tutorials',
    docsToo: true,
    paths: ['apps/lopsy-web/tutorials/**', 'apps/lopsy-web/src/site/tutorials/**', 'apps/lopsy-web/scripts/tutorial-projects.ts'],
    lopsy: ['tutorial*.spec.ts'],
  },
  {
    name: 'Lopsy site pages',
    paths: ['apps/lopsy-web/src/site/*.ts', 'apps/lopsy-web/scripts/vite-plugin-site.ts'],
    lopsy: ['blog.spec.ts', 'tutorial*.spec.ts', 'site-dev-reload-1619.spec.ts'],
  },
  {
    name: 'Lopsy agent docs',
    docsToo: true,
    paths: ['apps/lopsy-web/SKILL.md', 'apps/lopsy-web/public/llms.txt', 'apps/lopsy-web/scripts/vite-plugin-agent-docs.ts'],
    lopsy: ['skill-recipes.spec.ts', 'agent-docs.spec.ts'],
  },
  {
    name: 'Lopsy fonts',
    paths: ['apps/lopsy-web/public/fonts/**', 'apps/lopsy-web/src/app/{load-document-fonts,local-fonts-store}.ts', 'apps/lopsy-web/scripts/generate-font-*.ts'],
    lopsy: ['woff2-font-rendering.spec.ts', 'web-font-engine-loading.spec.ts', 'text-google-font.spec.ts', 'project-open-loads-fonts.spec.ts'],
  },
  {
    name: 'Lopsy (anything else)',
    paths: ['apps/lopsy-web/**'],
    whenUnmatched: true,
    lopsy: ['@smoke'],
  },

  // ---- Photonamous ----
  {
    name: 'Photonamous Edit view',
    paths: ['apps/photonamous/src/edit/**', 'apps/photonamous/edit-harness.html'],
    photonamous: ['edit-view.spec.ts', 'edit-panels.spec.ts'],
  },
  { name: 'Photonamous edit file', paths: ['apps/photonamous/src/edit/:file.ts'], photonamous: ['*:file*.spec.ts'] },
  { name: 'Photonamous edit component', paths: ['apps/photonamous/src/edit/:component/**'], photonamous: ['*:component*.spec.ts'] },
  { name: 'Photonamous crop', paths: ['apps/photonamous/src/edit/{Crop*,crop-*,LevelTool,StraightenGrid,straighten-grid*}{,/**}'], photonamous: ['edit-crop-*.spec.ts', 'edit-framing.spec.ts'] },
  {
    name: 'Photonamous masks',
    paths: ['apps/photonamous/src/edit/{MaskPanel,RangePicker,AreaHandles,strokes}/**', 'apps/photonamous/src/edit/{mask-overlay,range-edit,area-*}.ts', 'apps/photonamous/src/engine/areas.ts'],
    photonamous: ['edit-*mask*.spec.ts', 'edit-areas.spec.ts'],
  },
  { name: 'Photonamous white balance', paths: ['apps/photonamous/src/edit/WhiteBalance*/**', 'apps/photonamous/src/engine/{scene-,}white-balance.ts'], photonamous: ['white-balance*.spec.ts'] },
  { name: 'Photonamous spots', paths: ['apps/photonamous/src/edit/Spot*/**', 'apps/photonamous/src/edit/spot-edit.ts'], photonamous: ['edit-spots.spec.ts'] },
  { name: 'Photonamous history', paths: ['apps/photonamous/src/edit/{HistoryPanel/**,history-nav.ts}'], photonamous: ['edit-history-branch.spec.ts', 'set-aside-undo.spec.ts'] },
  { name: 'Photonamous filmstrip', paths: ['apps/photonamous/src/edit/Filmstrip/**', 'apps/photonamous/src/library/filmstrip.ts'], photonamous: ['edit-switch-photo.spec.ts', 'filmstrip-lazy.drive.spec.ts'] },
  {
    name: 'Photonamous engine glue',
    paths: ['apps/photonamous/src/engine/**'],
    // The encoders and the files the engine makes: the export's and the previews' rules below.
    exclude: ['apps/photonamous/src/engine/{encode/**,photo-exports.ts}'],
    photonamous: ['@rendering'],
  },
  { name: 'Photonamous engine file', paths: ['apps/photonamous/src/engine/:file.ts'], photonamous: ['*:file*.spec.ts'] },
  {
    name: 'Photonamous export engine',
    paths: ['apps/photonamous/src/engine/{export-*,encode/**,photo-exports.ts,watermark-canvas.ts,tile-plan.ts}'],
    exclude: ['apps/photonamous/src/engine/encode/preview-*'],
    photonamous: ['export-*.spec.ts'],
  },
  { name: 'Photonamous export tiles', paths: ['apps/photonamous/src/engine/{tile-plan,photo-exports}.ts'], photonamous: ['export-tiles.spec.ts', 'edit-detail.spec.ts'] },
  {
    name: 'Photonamous preview encoder',
    paths: ['apps/photonamous/src/engine/encode/preview-*'],
    photonamous: ['library-previews.spec.ts', 'preview-refresh.drive.spec.ts', 'edit-view.spec.ts'],
  },
  { name: 'Photonamous RAW', paths: ['apps/photonamous/src/engine/raw/**', 'apps/photonamous/src/engine/raw-develop.ts'], photonamous: ['import-*.spec.ts', 'edit-raw-defaults.spec.ts', 'edit-dng.spec.ts', 'raw-jpeg-pair.spec.ts'] },
  { name: 'Photonamous slow pictures', paths: ['apps/photonamous/src/engine/{gpu-work,full-size,upgrade-slot}.ts'], photonamous: ['edit-slow-picture.spec.ts', 'edit-render-budget.spec.ts', 'edit-full-size.spec.ts', 'edit-full-resolution.spec.ts'] },
  {
    name: 'Photonamous library',
    paths: ['apps/photonamous/src/library/**'],
    photonamous: ['library-browser.spec.ts'],
  },
  { name: 'Photonamous library file', paths: ['apps/photonamous/src/library/:file.ts'], photonamous: ['*:file*.spec.ts'] },
  { name: 'Photonamous export form', paths: ['apps/photonamous/src/library/export-*.ts', 'apps/photonamous/src/components/Export*/**'], photonamous: ['export-*.spec.ts'] },
  {
    name: 'Photonamous component',
    paths: ['apps/photonamous/src/components/:component/**'],
    // The playground's own components: its rule below names its spec.
    exclude: ['apps/photonamous/src/components/{OwnPhotosDialog,StartOverDialog,PlaygroundPanel,PlaygroundEntry,PlaygroundWelcome,PlaygroundLink}/**'],
    photonamous: ['*:component*.spec.ts'],
    fallback: { photonamous: ['@smoke'] },
  },
  { name: 'Photonamous status bar', paths: ['apps/photonamous/src/components/AppStatusBar/**'], photonamous: ['status-bar.spec.ts'] },
  { name: 'Photonamous grid', paths: ['apps/photonamous/src/components/{PhotoGrid,PhotoTile,GridToolbar,GridEdits}/**'], photonamous: ['library-browser.spec.ts', 'library-previews.spec.ts'] },
  {
    name: 'Photonamous gallery filter, group and order',
    paths: [
      'apps/photonamous/src/components/{FilterBar,FilterButton,FilterPanel,FilterChoices,PickerButton,GroupMenu,GroupChoices,OrderMenu,OrderChoices,ChoiceList,SortArrow,GroupHeader,GroupTabs,GroupsAsSwitch,GalleryBar,GalleryDrawer,GroupChips,Popover}/**',
      'apps/photonamous/src/library/{grouping,filter-choices,filter-summary,tab-fit,grid-keys,grid-window}.ts',
    ],
    photonamous: ['library-groups.spec.ts', 'library-finding.spec.ts', 'library-browser.spec.ts', 'mobile-layout.spec.ts'],
  },
  { name: 'Photonamous start screen', paths: ['apps/photonamous/src/components/{StartScreen,GetStarted,DemoReel,Wordmark}/**'], photonamous: ['start-screen-phone.spec.ts', 'renderer.spec.ts', 'accessibility.spec.ts'] },
  { name: 'Photonamous settings', paths: ['apps/photonamous/src/components/{SettingsDialog,GeneralSettings,DataSettings,CharacterKeysToggle}/**', 'apps/photonamous/src/shortcuts/**'], photonamous: ['character-keys.spec.ts', 'accessibility.spec.ts'] },
  { name: 'Photonamous import', paths: ['apps/photonamous/src/import/**', 'apps/photonamous/src/components/{Import*,DropZone,InterruptedImport}/**'], photonamous: ['import-*.spec.ts', 'add-from-drive.drive.spec.ts'] },
  { name: 'Photonamous handoff', paths: ['apps/photonamous/src/handoff/**', 'apps/photonamous/src/app/lopsy-handoff.ts'], photonamous: ['grade-alpha.spec.ts', 'lopsy-oversize.spec.ts', 'edit-in-app.spec.ts'] },
  { name: 'Photonamous Google Drive', paths: ['apps/photonamous/src/app/{real,fake}/**', 'apps/photonamous/src/app/{reconnect,guard-session}.ts'], photonamous: ['*.drive.spec.ts'] },
  {
    name: 'Photonamous playground',
    paths: [
      'apps/photonamous/src/app/playground/**',
      'apps/photonamous/src/components/{OwnPhotosDialog,StartOverDialog,PlaygroundPanel,PlaygroundEntry,PlaygroundWelcome,PlaygroundLink}/**',
      'apps/photonamous/scripts/vite-plugin-playground-files.ts',
      'packages/photos-core/src/playground/**',
      'packages/photos-core/src/storage/playground-adapter.ts',
    ],
    photonamous: ['playground.spec.ts', 'playground-entry.drive.spec.ts', 'accessibility.spec.ts', 'accessibility.drive.spec.ts'],
  },
  {
    name: 'Photonamous previews',
    paths: ['apps/photonamous/src/app/{preview-refresh,preview-cache}.ts', 'apps/photonamous/src/app/real/{edit-previews,preview-source}.ts', 'apps/photonamous/src/components/SyncPanel/**'],
    photonamous: ['library-previews.spec.ts'],
  },
  { name: 'Photonamous file errors', paths: ['apps/photonamous/src/app/{file-error-events,track}.ts'], photonamous: ['file-error-tracking.spec.ts'] },
  { name: 'Photonamous mobile', paths: ['apps/photonamous/src/app/mobile.ts', 'apps/photonamous/src/edit/EditMobileMenu/**'], photonamous: ['mobile-layout.spec.ts', 'start-screen-phone.spec.ts', 'zoom-gestures.spec.ts'] },
  { name: 'Photonamous styles', paths: ['apps/photonamous/src/styles/**', 'apps/photonamous/src/App.module.css'], photonamous: ['@smoke', 'accessibility.spec.ts'] },
  {
    name: 'Photonamous (anything else)',
    paths: ['apps/photonamous/**'],
    whenUnmatched: true,
    photonamous: ['@smoke'],
  },
];
