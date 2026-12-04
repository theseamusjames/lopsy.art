import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

/**
 * The folders of `src/` and the folders each may import, lowest first. A
 * folder never imports one above it, so there is no cycle between them:
 * `core` (errors, signals, listeners, JSON guards) imports nothing, the
 * storage adapters know nothing of the library, the library nothing of
 * import, export or XMP. The library keeps export presets, so it may read
 * `export/settings` (plain data, which imports nothing from the library);
 * XMP export packs sidecars with `export/zip`. Tests and test support may
 * wire anything together.
 */
const FOLDERS = ['core', 'auth', 'storage', 'cache', 'library', 'search', 'xmp', 'import', 'export'];
const MAY_IMPORT = {
  core: [],
  auth: ['core'],
  storage: ['core', 'auth'],
  cache: ['core', 'auth', 'storage'],
  library: ['core', 'storage'],
  search: ['core', 'library'],
  xmp: ['core', 'library', 'storage'],
  import: ['core', 'auth', 'storage', 'cache', 'library', 'xmp'],
  export: ['core', 'storage', 'library'],
};
/** Single files of a folder another may import. */
const MAY_IMPORT_FILES = {
  library: ['export/settings'],
  xmp: ['export/zip'],
};
/** The export settings and the parts they parse: what the library reads, so nothing of the library's. */
const EXPORT_SETTINGS_FILES = ['settings', 'size', 'frame', 'sharpen', 'watermark', 'webp'].map((f) => `src/export/${f}.ts`);

function boundary(folder) {
  const allowed = new Set([folder, ...MAY_IMPORT[folder]]);
  const denied = FOLDERS.filter((f) => !allowed.has(f));
  const files = MAY_IMPORT_FILES[folder] ?? [];
  const except = files.length === 0 ? '' : `(?!(${files.join('|')})$)`;
  return {
    files: [`src/${folder}/**/*.ts`],
    ignores: ['src/**/test-support/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: `^(\\.\\./)+${except}(${denied.join('|')})(/|$)`,
              message: `${folder}/ may import only ${[...MAY_IMPORT[folder], ...files].join(', ') || 'nothing outside it'} (eslint.config.js, FOLDERS).`,
            },
          ],
        },
      ],
    },
  };
}

export default tseslint.config(
  {
    ignores: ['node_modules/**', '**/*.test.ts', 'vitest.config.ts'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts', 'test-support/**/*.ts'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.worker,
      },
    },
    rules: {
      'no-var': 'error',
      'prefer-const': 'error',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'warn',
      '@typescript-eslint/no-unused-vars': 'off',
      '@typescript-eslint/no-empty-object-type': 'off',
    },
  },
  ...FOLDERS.map(boundary),
  {
    files: EXPORT_SETTINGS_FILES,
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(\\.\\./)+(?!core/)',
              message: 'The export settings are read by the library: they import only core and each other (eslint.config.js).',
            },
          ],
        },
      ],
    },
  },
);
