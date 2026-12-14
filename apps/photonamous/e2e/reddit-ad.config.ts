import { defineConfig } from '@playwright/test';

/**
 * Records the Reddit ad: a timelapse of one edit in the public playground
 * on photonamous.com (reddit-ad.record.ts). Not a test. From apps/photonamous:
 *
 *   REDDIT_AD_OUT=<folder> pnpm exec playwright test -c e2e/reddit-ad.config.ts
 *
 * It records production, https://photonamous.com/playground, in a fresh
 * browser profile, so the photo opens as the set has it. Nothing is signed
 * in and nothing leaves the browser but the playground's own downloads;
 * the analytics are blocked. docs/photonamous-demo-reel.md, "The Reddit
 * ad", is the guide.
 *
 * - REDDIT_AD_FILM: the film, `oranges` (the default), `cocktail` or
 *   `statue` (DSCF9222, Seamus's History replayed step for step); each is
 *   a module, reddit-ad-oranges.ts, reddit-ad-cocktail.ts and
 *   reddit-ad-statue.ts. For the statue, REDDIT_AD_STATUE_PRESETS=click
 *   clicks his presets in the left column (files named `-presets`) instead
 *   of setting them by sliders.
 * - REDDIT_AD_ENDING: `hold` (a second on the finished edit) or `split`
 *   (before and after, then the finished edit); default the film's own,
 *   hold for the oranges, split for the cocktail. Another ending's files
 *   are named with it (`oranges-edit-split-4x3.mp4`).
 * - REDDIT_AD_FOLD_COLUMN: `1` folds the Edit column before the split
 *   ending, so the photo takes most of the frame; `0` keeps it open.
 *   Default the film's own: folded for the statue, open for the others.
 * - REDDIT_AD_OUT: where the MP4 and its stills go (default
 *   test-results/reddit-ad/out).
 * - REDDIT_AD_URL: another origin to record (a local build), default
 *   https://photonamous.com.
 * - REDDIT_AD_PROFILE: a browser profile folder to keep between takes, so
 *   the 86 MB original comes from its HTTP cache. The site's own storage
 *   in it is cleared at the start of every take, so the photo still opens
 *   unedited.
 * - REDDIT_AD_SECONDS: the length of the edit before the ending (default
 *   the film's own: 9 for the oranges, 8 for the cocktail, 8.4 for the
 *   statue, 8.5 with its presets clicked).
 * - REDDIT_AD_KEEP_FRAMES=1 keeps the captured frames.
 *
 * Needs ffmpeg with libx264 and Playwright's full Chromium (`pnpm exec
 * playwright install chromium`): its new headless mode draws with the
 * machine's GPU (on macOS through Metal), which the engine needs to edit
 * at speed and to look as it does for a visitor.
 */

/**
 * The window the app is laid out in, in CSS pixels. The film shows a part
 * of it (reddit-ad.record.ts `measureFrame`): right of the folded left
 * column (37 wide) and between the app's header (48) and the filmstrip
 * and status bar (100). At this size that part is 904 × 678, 4:3, with
 * the stage and the right column in the proportions of Seamus's
 * screenshot of the edit.
 */
export const AD_VIEWPORT = { width: 941, height: 826 } as const;
/** Captured at this many device pixels a CSS pixel, then scaled to the film's size. */
export const AD_SCALE = 2;
/** The film: 4:3, the size most often asked for a Reddit feed ad. */
export const AD_WIDTH = 1440;
export const AD_HEIGHT = 1080;

export default defineConfig({
  testDir: '.',
  testMatch: 'reddit-ad.record.ts',
  timeout: 30 * 60_000,
  expect: { timeout: 30_000 },
  workers: 1,
  retries: 0,
  reporter: 'list',
  // The browser is launched by the script itself (a persistent profile, the GPU's flags).
  use: { headless: true, actionTimeout: 30_000 },
});
