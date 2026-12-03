import { defineConfig, devices } from '@playwright/test';
import { chromiumExecutable, withEditSectionsOpen } from './playwright.config';
import { gpuArgs } from './e2e/gpu-args';
import { productionRun } from '../../scripts/e2e-prod.mjs';

/**
 * The specs that can run against production, against photonamous.com:
 * whether a failure is already there (`pnpm run test:e2e:prod:photos --
 * <spec>`, at the repository root). The list, the tests left out and why
 * the other specs cannot run there are in scripts/e2e-prod.mjs. No server
 * is started. The browser's renderer flags follow PHOTONAMOUS_RENDERER as
 * in the other configs; the site picks its own default (WebGPU where the
 * browser offers it).
 */
const run = productionRun('photonamous', process.env.E2E_PROD_SPECS);

export default defineConfig({
  testDir: './e2e',
  testMatch: run.testMatch,
  grepInvert: run.grepInvert,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  workers: 1,
  retries: 0,
  use: { baseURL: run.url, headless: true, storageState: withEditSectionsOpen(run.url) },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], launchOptions: { args: gpuArgs, executablePath: chromiumExecutable() } },
    },
  ],
});
