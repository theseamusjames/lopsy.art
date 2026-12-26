/**
 * The stroke that stands for each built-in preset, by the preset's id: what the
 * engine drew, kept by `scripts/preset-strokes.mjs`. Import this where a person
 * can see them, not at the start; the bundle has only the pictures' addresses.
 */
export const PRESET_STROKE_URLS: ReadonlyMap<string, string> = new Map(
  Object.entries(import.meta.glob<string>('./preset-strokes/*.webp', { eager: true, query: '?no-inline', import: 'default' }))
    .map(([path, url]) => [path.replace(/^.*\/|\.webp$/g, ''), url]),
);
