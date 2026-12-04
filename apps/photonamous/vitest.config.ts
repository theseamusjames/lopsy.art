import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
      '@lopsy/engine-wasm': resolve(__dirname, '../lopsy-web/src/engine-wasm'),
      // The engine's WebGL build, as engine-for-tests.ts loads it: the frame geometry (perspective.ts, crop.ts) calls its pure exports.
      '@lopsy/engine-pkg': resolve(__dirname, '../lopsy-web/src/engine-wasm/pkg'),
      '@lopsy/image-metadata': resolve(__dirname, '../lopsy-web/src/utils/image-metadata.ts'),
    },
  },
  test: {
    globals: false,
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
