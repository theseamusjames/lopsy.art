import { chromium, defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VISITED } from './e2e/visited';
import { firefoxUserPrefs, gpuArgs, hardwareGpuArgs, isHardwareGpu, rendererEnv, suiteBrowser } from './e2e/gpu-args';

/**
 * The Chromium to run. Playwright's own build when it is installed; else
 * PLAYWRIGHT_CHROMIUM_EXECUTABLE, or the `chromium_headless_shell` link a
 * preinstalled browsers directory provides (sandboxes whose browsers are a
 * different revision from this Playwright's).
 */
export function chromiumExecutable(): string | undefined {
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
 * E2E tests for Photonamous, against a Vite dev server on a port of this
 * checkout's own (or VITE_PORT). The server is always started here and
 * never adopted: a dev server left running in another worktree would
 * otherwise be tested in this one's place. The port is derived from the
 * checkout's path, as Lopsy's is, so a run never takes the dev server's
 * 5174 or another worktree's run's port.
 *
 * The suite runs on WebGPU, the app's default, or on WebGL with
 * PHOTONAMOUS_RENDERER=webgl: both dev servers are started with it, and the
 * browser with the flags for it (e2e/gpu-args.ts).
 *
 * The RAF test reads real camera files from LOPSY_RAF_SAMPLES and is
 * skipped when it is unset.
 *
 * PHOTONAMOUS_GPU=hardware runs the browser on the machine's GPU, in the
 * full Chromium binary, for the specs that measure speed (gpu-args.ts).
 *
 * PHOTONAMOUS_BROWSER=firefox or webkit runs the suite in Playwright's
 * Firefox or WebKit instead of Chromium (gpu-args.ts); the specs that need
 * Chromium's flags or CDP skip themselves there.
 */
// 43000–44998 in steps of two (the Drive server takes the next one); Lopsy's e2e uses 41000–42999.
const checkoutRoot = dirname(fileURLToPath(import.meta.url));
const portOffset = createHash('sha256').update(checkoutRoot).digest().readUInt16BE(0) % 1000;
const port = Number(process.env.VITE_PORT ?? 43000 + portOffset * 2);
/**
 * Specs named `*.drive.spec.ts` run against a second dev server built
 * with a Google client ID, so the start screen offers Google Drive (served
 * by photos-core's fake Drive through page routing). The other specs see
 * a build without one, as before.
 */
const drivePort = port + 1;
const DRIVE_SPECS = /\.drive\.spec\.ts$/;
/**
 * Specs with their own configs: site.spec.ts and offline.spec.ts
 * (playwright.site.config.ts, the production build) and roundtrip.spec.ts
 * (e2e/roundtrip.config.ts, Lopsy and Photonamous together). A project's
 * testIgnore replaces the top-level one, so each project lists these again.
 */
const OWN_CONFIG_SPECS = [/site\.spec\.ts$/, /roundtrip\.spec\.ts$/, /offline\.spec\.ts$/];

/**
 * The Edit panel's tools start folded but the first of each group, and
 * which ones are open is kept in the browser (`src/edit/open-sections.ts`).
 * The tests run as a user who has opened most of them, so a test of one
 * slider need not unfold its section first; the tests of the folding
 * itself start from empty storage.
 */
export const EDIT_SECTIONS = ['framing', 'whiteBalance', 'tone', 'curves', 'vibrance', 'colorByHue', 'bwMix', 'colorGrading', 'localContrast', 'sharpening', 'denoise', 'vignette', 'grain'];
/** The fold memory with each of `ids` open (`src/edit/open-sections.ts`). */
export function openTools(ids: readonly string[]): Record<string, boolean> {
  return Object.fromEntries(ids.map((id) => [id, true]));
}

export function withEditSectionsOpen(...origins: string[]) {
  return {
    cookies: [],
    origins: origins.map((origin) => ({ origin, localStorage: [VISITED, { name: 'photonamous.edit-tools-open', value: JSON.stringify(openTools(EDIT_SECTIONS)) }] })),
  };
}


/**
 * The suite in Chromium (the default): the app's specs, and the Drive
 * specs against the second server.
 */
const chromiumProjects = [
  {
    name: 'chromium',
    testIgnore: [DRIVE_SPECS, ...OWN_CONFIG_SPECS],
    use: {
      ...devices['Desktop Chrome'],
      viewport: { width: 1280, height: 800 },
      ...(isHardwareGpu
        ? { channel: 'chromium', launchOptions: { args: hardwareGpuArgs } }
        : { launchOptions: { args: gpuArgs, executablePath: chromiumExecutable() } }),
    },
  },
  {
    name: 'chromium-drive',
    testMatch: DRIVE_SPECS,
    use: {
      ...devices['Desktop Chrome'],
      baseURL: `http://localhost:${drivePort}`,
      viewport: { width: 1280, height: 800 },
      launchOptions: { args: gpuArgs, executablePath: chromiumExecutable() },
    },
  },
];

/**
 * The same two projects in Playwright's Firefox or WebKit
 * (PHOTONAMOUS_BROWSER, e2e/gpu-args.ts), with none of Chromium's flags.
 */
function otherEngineProjects(engine: 'firefox' | 'webkit') {
  const device = engine === 'firefox' ? devices['Desktop Firefox'] : devices['Desktop Safari'];
  const launchOptions = engine === 'firefox' ? { firefoxUserPrefs } : {};
  return [
    {
      name: engine,
      testIgnore: [DRIVE_SPECS, ...OWN_CONFIG_SPECS],
      use: { ...device, viewport: { width: 1280, height: 800 }, launchOptions },
    },
    {
      name: `${engine}-drive`,
      testMatch: DRIVE_SPECS,
      use: { ...device, baseURL: `http://localhost:${drivePort}`, viewport: { width: 1280, height: 800 }, launchOptions },
    },
  ];
}

export default defineConfig({
  testDir: './e2e',
  testIgnore: OWN_CONFIG_SPECS,
  timeout: 300_000,
  // The gate (scripts/e2e-gate.mjs) sets 15 s: every expect the suite makes without
  // a timeout of its own has answered in under 10 s. The full suite keeps 30.
  expect: { timeout: Number(process.env.E2E_EXPECT_TIMEOUT ?? 30_000) },
  // Four at once: the suite is long, and its specs keep their state per page, so
  // a file's tests spread over the workers too.
  workers: 4,
  fullyParallel: true,
  retries: 0,
  use: {
    baseURL: `http://localhost:${port}`,
    headless: true,
    viewport: { width: 1280, height: 800 },
    storageState: withEditSectionsOpen(`http://localhost:${port}`, `http://localhost:${drivePort}`),
  },
  projects: suiteBrowser === 'chromium' ? chromiumProjects : otherEngineProjects(suiteBrowser),
  webServer: [
    {
      command: `pnpm exec vite --port ${port} --strictPort`,
      port,
      reuseExistingServer: false,
      timeout: 120_000,
      env: rendererEnv,
    },
    {
      command: `pnpm exec vite --port ${drivePort} --strictPort`,
      port: drivePort,
      reuseExistingServer: false,
      timeout: 120_000,
      // A Picker key and app ID, so the build offers Google's Picker in the page as well as in a window.
      env: { ...rendererEnv, VITE_GOOGLE_CLIENT_ID: 'e2e-client.apps.googleusercontent.com', VITE_GOOGLE_API_KEY: 'e2e-picker-key', VITE_GOOGLE_APP_ID: '123456789012' },
    },
  ],
});
