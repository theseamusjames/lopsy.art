/**
 * Lets one page load run either build of the engine.
 *
 *   ?renderer=wgpu    the wgpu build (pkg-wgpu)
 *   ?renderer=webgl   the WebGL build (pkg)
 *   neither           what the app's choice module decides (Lopsy: View >
 *                     Renderer, else LOPSY_RENDERER, else WebGL)
 *
 * The app imports the engine package statically
 * (`@lopsy/engine-web/pkg/lopsy_wasm`). Here that import resolves to a
 * generated module that holds the WebGL package and calls the wgpu one
 * instead when the page asks for it (src/renderer-selector.ts). A page
 * that runs WebGL fetches nothing of the wgpu build.
 *
 * `pnpm run wasm:build:wgpu` builds the wgpu package. Without it the
 * selector offers WebGL only.
 *
 * Both apps use it, each with its own choice module and default
 * (apps/lopsy-web/vite.config.ts, apps/photonamous/vite.config.ts). Workers
 * are built without it and import the build they are told to.
 */
import type { Plugin } from 'vite';
import { existsSync, readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { parseRenderer, type Renderer } from '../src/renderer-choice';
import { glueExports, renderSelectorModule } from '../src/renderer-selector';

export { parseRenderer, type Renderer };

const SELECTOR_ID = '\0lopsy-renderer-selector';
/** The engine's glue as an app imports it. */
const GLUE_IMPORTS = ['@lopsy/engine-web/pkg/lopsy_wasm', '@lopsy/engine-web/pkg/lopsy_wasm.js'];

const fromHere = (file: string) => fileURLToPath(new URL(file, import.meta.url)).replace(/\\/g, '/');
/** The WebGL build's JS glue. */
const WEBGL_GLUE = fromHere('../pkg/lopsy_wasm.js');
/** The wgpu build's JS glue; the selector offers WebGL only when it does not exist. */
const WGPU_GLUE = fromHere('../pkg-wgpu/lopsy_wasm.js');
/** Lopsy's rules for choosing (View > Renderer, else the default). */
const CHOICE = fromHere('../src/renderer-choice.ts');

/** The directory the two builds are written to (`pkg`, `pkg-wgpu`). */
export const ENGINE_WEB_ROOT = fromHere('..');
/** Whether `pnpm run wasm:build:wgpu` has written the wgpu build. */
export const hasWgpuBuild = (): boolean => existsSync(WGPU_GLUE);

export interface RendererPluginOptions {
  /**
   * The module that decides: it exports `requestedRenderer(fallback,
   * hasWgpuBuild)`, `canUseWebGpu()` and `noteRunningRenderer(renderer)`,
   * and `setWebglFallback` with `fallsBackInPage`. By default this
   * package's src/renderer-choice.ts, which Lopsy uses; Photonamous passes
   * its own (src/engine/renderer-choice.ts).
   */
  choice?: string;
  /** What a page that names no renderer gets. */
  defaultRenderer: Renderer;
  /** See `SelectorOptions.fallsBackInPage`. Lopsy reloads instead. */
  fallsBackInPage?: boolean;
}

/** Whether `source`, imported by `importer`, is the engine's glue imported by the app's page. */
function isEngineImport(source: string, importer: string): boolean {
  return GLUE_IMPORTS.includes(source) && !importer.includes('/node_modules/');
}

export function rendererPlugin(options: RendererPluginOptions): Plugin {
  const choice = options.choice?.replace(/\\/g, '/') ?? CHOICE;
  return {
    name: 'lopsy-renderer',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer) return null;
      const importerPath = importer.split('?')[0]?.replace(/\\/g, '/') ?? '';
      return isEngineImport(source, importerPath) ? SELECTOR_ID : null;
    },
    configureServer(server) {
      // The selector lists the package's exports, so a rebuilt package
      // needs a new one. Vite does not tie a generated module to the files
      // it was made from.
      const glue = [WEBGL_GLUE, WGPU_GLUE];
      const refresh = (file: string) => {
        if (!glue.includes(file.replace(/\\/g, '/'))) return;
        const selector = server.moduleGraph.getModuleById(SELECTOR_ID);
        if (selector) server.moduleGraph.invalidateModule(selector);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.add(glue);
      server.watcher.on('add', refresh);
      server.watcher.on('change', refresh);
    },
    load(id) {
      if (id !== SELECTOR_ID) return null;
      return renderSelectorModule({
        exports: glueExports(readFileSync(WEBGL_GLUE, 'utf8')),
        webglUrl: WEBGL_GLUE,
        wgpuUrl: hasWgpuBuild() ? WGPU_GLUE : null,
        choiceUrl: choice,
        defaultRenderer: options.defaultRenderer,
        fallsBackInPage: options.fallsBackInPage ?? false,
      });
    },
  };
}
