/**
 * The WebGL build of the engine package, initialized for a unit test in
 * Node: only its pure exports (no engine, no GPU) can be called. CI's unit
 * tests have the package (`.github/workflows/pr.yml`).
 */

// eslint-disable-next-line no-restricted-imports -- tests call only pure exports, which both builds type the same
import * as glue from '@lopsy/engine-web/pkg/lopsy_wasm.js';

let ready = false;

/** Node's `fs`, imported by a name TypeScript does not resolve: the app's types have no Node. */
const NODE_FS = 'node:fs';

export async function loadEngineForTests(): Promise<typeof glue> {
  if (!ready) {
    const fs = (await import(/* @vite-ignore */ NODE_FS)) as { readFileSync(path: URL): Uint8Array };
    const wasm = fs.readFileSync(new URL('../../../../packages/engine-web/pkg/lopsy_wasm_bg.wasm', import.meta.url));
    glue.initSync({ module: wasm });
    ready = true;
  }
  return glue;
}
