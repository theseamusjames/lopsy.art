import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import { serviceWorkerPlugin } from './scripts/vite-plugin-service-worker';
import { playgroundFilesPlugin } from './scripts/vite-plugin-playground-files';
// By path, not by name: Vite's config loader leaves a package's import to
// Node, which cannot load its TypeScript, and bundles only relative ones.
import { ENGINE_WEB_ROOT, hasWgpuBuild, parseRenderer, rendererPlugin } from '../../packages/engine-web/vite/vite-plugin-renderer';

const repoRoot = resolve(__dirname, '../..');

/**
 * Which build of the engine a page load runs (src/engine/renderer-choice.ts):
 * `?renderer=`, else PHOTONAMOUS_RENDERER (`wgpu` or `webgl`) as the dev
 * server or build was started with, else WebGPU. Every import of the
 * engine's glue in the page goes through the selector (@lopsy/engine-web); the RAW workers
 * are built without it and load the build the page tells them to
 * (src/engine/raw/raw-decode.ts).
 */
const renderer = rendererPlugin({
  choice: resolve(__dirname, 'src/engine/renderer-choice.ts'),
  defaultRenderer: parseRenderer(process.env.PHOTONAMOUS_RENDERER) ?? 'wgpu',
  fallsBackInPage: true,
});

/**
 * Pages that are documents and not the app: `<name>.html` beside
 * index.html, served by Pages at `/<name>`. They are plain HTML with no
 * script, and the service worker leaves them to the network.
 */
const DOCUMENT_PAGES = ['privacy', 'terms'];

/**
 * Photonamous, served at `/` on its own origin (photonamous.com in
 * production, docs/photonamous-spec.md 6.3).
 *
 * The engine is the wasm package `pnpm run wasm:build` writes into
 * packages/engine-web (`@lopsy/engine-web/pkg`, `…/pkg-wgpu`). Its glue
 * loads the `.wasm` by URL, so the build needs no wasm or top-level-await
 * plugin. Do not add vite-plugin-top-level-await: it wraps every chunk with
 * a dynamic import (the renderer selector's) in an async function, and a
 * chunk it leaves alone that keeps one of that chunk's exports at load holds
 * `undefined` (wasm.ts's readbacks did, so the built site's exports failed
 * on WebGPU).
 */
export default defineConfig({
  plugins: [
    renderer,
    react(),
    serviceWorkerPlugin({ documentPages: DOCUMENT_PAGES }),
    // The playground's stand-in set, in development only (git-ignored; scripts/playground-set.mjs makes it).
    playgroundFilesPlugin({ dir: resolve(__dirname, 'playground-files'), path: '/playground-files' }),
  ],
  worker: {
    format: 'es',
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
      // Without the wgpu build the page never runs it, and its imports (the RAW workers') resolve to the WebGL build's files.
      ...(hasWgpuBuild() ? {} : { '@lopsy/engine-web/pkg-wgpu': resolve(ENGINE_WEB_ROOT, 'pkg') }),
    },
  },
  server: {
    port: 5174,
    fs: { allow: [repoRoot] },
  },
  preview: {
    port: 4174,
  },
  css: {
    modules: {
      localsConvention: 'camelCaseOnly',
    },
  },
  build: {
    chunkSizeWarningLimit: 750,
    rollupOptions: {
      input: {
        index: resolve(__dirname, 'index.html'),
        ...Object.fromEntries(DOCUMENT_PAGES.map((name) => [name, resolve(__dirname, `${name}.html`)])),
      },
    },
  },
});
