/**
 * The engine package is generated and not in git, so a page, a worker or a
 * test can load one built from other sources than this TypeScript. The
 * generated declarations catch a renamed export; they cannot catch a
 * reordered float layout, a new code or a changed JSON field. The engine
 * says which contract it was built with (`engineAbi`,
 * `engine/hosts/wasm/src/lib.rs` `ENGINE_ABI`) and every loader checks it
 * here before it uses the package.
 */

/** The contract this TypeScript speaks: bumped with `ENGINE_ABI` in the engine. */
export const ENGINE_ABI = 2;

/** Throws when the loaded engine package speaks another contract than this TypeScript. */
export function checkEngineAbi(engine: { engineAbi(): number }): void {
  const found = engine.engineAbi();
  if (found !== ENGINE_ABI) {
    throw new Error(`The engine package is version ${found} of the bridge and this app needs ${ENGINE_ABI}: rebuild the engine (pnpm run wasm:build)`);
  }
}
