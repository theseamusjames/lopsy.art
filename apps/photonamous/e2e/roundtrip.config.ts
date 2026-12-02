import { chromium, defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withEditSectionsOpen } from '../playwright.config';
import { gpuArgs as photonamousGpuArgs, rendererEnv } from './gpu-args';

/**
 * The Photonamous ⇄ Lopsy round trip, with both apps running: Lopsy's dev
 * server on 5173 and Photonamous' on 5174, the URLs each side's dev defaults
 * point at. Each server is also told the other's URL (VITE_PHOTONAMOUS_URL,
 * VITE_LOPSY_URL), so other ports work too. Run from apps/photonamous:
 *
 *   pnpm exec playwright test -c e2e/roundtrip.config.ts
 *
 * Both servers are always started here and never adopted, so a server left
 * running from another worktree is never tested in this one's place.
 */

process.env.LOPSY_ROUNDTRIP = '1';

const here = dirname(fileURLToPath(import.meta.url));
/** Override both with ROUNDTRIP_LOPSY_PORT / ROUNDTRIP_PHOTOS_PORT when 5173 or 5174 is taken. */
const lopsyPort = Number(process.env.ROUNDTRIP_LOPSY_PORT ?? 5173);
const photosPort = Number(process.env.ROUNDTRIP_PHOTOS_PORT ?? 5174);
const lopsyUrl = `http://localhost:${lopsyPort}/`;
const photosUrl = `http://localhost:${photosPort}/`;
process.env.ROUNDTRIP_LOPSY_URL = lopsyUrl;

/** The same Chromium fallback as playwright.config.ts. */
function chromiumExecutable(): string | undefined {
  const own = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  if (own) return own;
  try {
    if (existsSync(chromium.executablePath())) return undefined;
  } catch {
    // No registry entry for this platform; fall through to the shared link.
  }
  const dir = process.env.PLAYWRIGHT_BROWSERS_PATH;
  const link = dir ? join(dir, 'chromium_headless_shell') : '';
  return link && existsSync(link) ? link : undefined;
}

/**
 * Photonamous runs on PHOTONAMOUS_RENDERER's build (WebGPU without it) and
 * Lopsy on LOPSY_RENDERER's (WebGL without it); the browser offers both.
 */
const gpuArgs = [...new Set([...photonamousGpuArgs, '--enable-unsafe-webgpu', '--enable-unsafe-swiftshader'])];

export default defineConfig({
  testDir: '.',
  testMatch: 'roundtrip.spec.ts',
  timeout: 300_000,
  expect: { timeout: 30_000 },
  workers: 1,
  retries: 0,
  use: {
    baseURL: photosUrl,
    headless: true,
    viewport: { width: 1280, height: 800 },
    storageState: withEditSectionsOpen(new URL(photosUrl).origin),
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions: { args: gpuArgs, executablePath: chromiumExecutable() },
      },
    },
  ],
  webServer: [
    {
      command: `pnpm exec vite --port ${lopsyPort} --strictPort`,
      cwd: join(here, '../../lopsy-web'),
      port: lopsyPort,
      env: { VITE_PHOTONAMOUS_URL: photosUrl },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `pnpm exec vite --port ${photosPort} --strictPort`,
      cwd: join(here, '..'),
      port: photosPort,
      env: { ...rendererEnv, VITE_LOPSY_URL: lopsyUrl },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
