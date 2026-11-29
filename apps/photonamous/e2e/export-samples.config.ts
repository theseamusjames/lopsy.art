import { defineConfig, devices } from '@playwright/test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gpuArgs, rendererEnv } from './gpu-args';

/**
 * Makes pictures of the Export dialog and sample exports with fixed sizes,
 * borders and the film edge, from photos of your choosing, for looking at.
 * Not a test. From apps/photonamous:
 *
 *   EXPORT_PHOTOS=<folder of JPEGs> VITE_PORT=5306 npx playwright test -c e2e/export-samples.config.ts
 *
 * export-samples.record.ts says what it makes. EXPORT_OUT is where the
 * pictures go (default test-results/export-samples).
 */

const here = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.VITE_PORT ?? 5306);

export default defineConfig({
  testDir: '.',
  testMatch: 'export-samples.record.ts',
  outputDir: join(here, '../test-results/export-samples-work'),
  timeout: 20 * 60_000,
  expect: { timeout: 60_000 },
  workers: 1,
  retries: 0,
  use: { baseURL: `http://localhost:${port}`, headless: true, actionTimeout: 60_000 },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, launchOptions: { args: gpuArgs } },
    },
  ],
  webServer: {
    command: `npx vite --port ${port} --strictPort`,
    cwd: join(here, '..'),
    port,
    env: rendererEnv,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
