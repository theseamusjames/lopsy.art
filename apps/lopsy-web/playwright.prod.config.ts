import { defineConfig, devices } from '@playwright/test';
import { gpuArgs } from './e2e/gpu-args';
import { productionRun } from '../../scripts/e2e-prod.mjs';

/**
 * The specs that can run against production, against lopsy.art: whether a
 * failure is already there (`npm run test:e2e:prod -- <spec>`, at the
 * repository root). The list, the tests left out and why the other specs
 * cannot run there are in scripts/e2e-prod.mjs. No server is started.
 */
const run = productionRun('lopsy', process.env.E2E_PROD_SPECS);

/**
 * The site loads Cloudflare's analytics beacon (static.cloudflareinsights.com),
 * which a blocker or a network can refuse; the browser then logs "Failed to
 * load resource", which e2e/fixtures.ts would count against every test. The
 * console gives no URL to tell the beacon apart, so any refused load is let
 * through here; the specs' own assertions still see what the page shows.
 */
const BLOCKED_LOADS = /^Failed to load resource: net::ERR_(CONNECTION_REFUSED|BLOCKED_BY_CLIENT|NAME_NOT_RESOLVED)$/;

export default defineConfig<{ allowConsoleErrors: RegExp[] }>({
  testDir: './e2e',
  testMatch: run.testMatch,
  grepInvert: run.grepInvert,
  timeout: 300_000,
  workers: 1,
  retries: 0,
  use: {
    baseURL: run.url,
    headless: true,
    viewport: { width: 1280, height: 720 },
    allowConsoleErrors: [BLOCKED_LOADS],
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { args: gpuArgs } } }],
});
