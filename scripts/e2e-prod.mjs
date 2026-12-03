#!/usr/bin/env node
/**
 * Runs e2e specs against production, to tell whether a failure is already
 * there or new: lopsy.art for Lopsy, photonamous.com for Photonamous. This
 * stands in for building the base branch, as long as production runs the
 * base (main, deployed on merge). It cannot stand in for an unmerged branch
 * a PR is stacked on.
 *
 *   pnpm run test:e2e:prod blog.spec.ts            # Lopsy
 *   pnpm run test:e2e:prod:photos site.spec.ts     # Photonamous
 *   node scripts/e2e-prod.mjs lopsy                  # every spec that can run there
 *
 * Most specs cannot. Lopsy's drive the editor through the dev hooks
 * (`window.__editorStore` and the rest, `src/dev-hooks.ts`), which a
 * production build leaves out; Photonamous' open a library on this
 * computer ("This browser"), the Edit harness or the fake Drive, which
 * production does not offer. The ones that can are listed below, with the
 * tests in them that cannot; a spec that is not listed is refused before
 * anything starts, with the reason. A spec added to the list must need
 * nothing but the public site: no sign-in, no account, nothing sent but
 * what a visitor's browser sends. Page views from these runs reach the
 * sites' analytics like any visitor's.
 *
 * `E2E_PROD_FORCE=1` runs an unlisted spec anyway, to try whether it can
 * run there; add it to the list if it can.
 *
 * Each app's `playwright.prod.config.ts` reads this list: run without this
 * script, it still runs only the listed specs.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const production = {
  lopsy: {
    dir: 'apps/lopsy-web',
    url: 'https://lopsy.art',
    cannot: 'it drives the editor through the dev hooks (window.__editorStore and the rest, src/dev-hooks.ts), which production builds leave out',
    markers: /waitForStore|__editorStore|__uiStore|__toolSettingsStore|__lopsyCommands|__read[A-Z]\w*|__engineState|__wasmBridge/,
    specs: {
      'agent-docs.spec.ts': {},
      'blog.spec.ts': {
        skip: [
          {
            title: /the Atom feed and sitemap list the posts/,
            why: 'it expects the dev server\'s Content-Type for feed.xml (application/xml); Cloudflare serves application/atom+xml',
          },
        ],
      },
      'build-preview.spec.ts': {},
      'tutorials.spec.ts': {},
      'tutorial-swatches.spec.ts': {},
      'tutorial-open-project.spec.ts': {},
      'webgl2-warning.spec.ts': {},
    },
  },
  photonamous: {
    dir: 'apps/photonamous',
    url: 'https://photonamous.com',
    cannot: 'it opens a library on this computer ("This browser"), the Edit harness or the fake Drive, which production does not offer',
    markers: /This browser|openHarness|edit-harness|backend=fake|seeded-drive|importFiles|openFlatImage|openGeneratedImage/,
    specs: {
      'site.spec.ts': {
        skip: [
          { title: /Edit in Lopsy opens lopsy\.art|a TIFF is encoded in the built site/, why: 'opens "This browser"' },
          {
            title: /the app loads no analytics of its own|is a page of its own, readable without script/,
            why: 'checks the build, and Cloudflare adds its analytics scripts to every page it serves',
          },
          {
            title: /Photonamous loads with its CSP and no COOP|a deep link gets the app/,
            why: 'fails on any failed load, and Cloudflare\'s analytics beacon (static.cloudflareinsights.com) is blocked on some machines, this one included; pnpm run test:e2e:site checks the same headers on the build',
          },
        ],
      },
      'offline.spec.ts': {
        skip: [
          {
            title: /the app starts offline and keeps working|the engine build the page runs is kept for offline|the Edit view opens offline/,
            why: 'opens "This browser"',
          },
        ],
      },
    },
  },
};

/** `e2e/blog.spec.ts`, `blog.spec.ts` or `blog` → `blog.spec.ts`. */
export function specName(arg) {
  const name = arg.replace(/\\/g, '/').replace(/^(?:.*\/)?e2e\//, '');
  return name.endsWith('.spec.ts') ? name : `${name}.spec.ts`;
}

/**
 * What a run against production may run, for the app's
 * `playwright.prod.config.ts`: the listed specs (or `requested`, the
 * specs the script checked, comma-separated), and a grepInvert for the
 * tests in them that cannot run there.
 */
export function productionRun(appName, requested) {
  const app = production[appName];
  const names = requested ? requested.split(',').filter(Boolean) : Object.keys(app.specs);
  const skips = names.flatMap((name) => (app.specs[name]?.skip ?? []).map((s) => s.title.source));
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return {
    url: process.env.E2E_PROD_URL ?? app.url,
    testMatch: names.map((name) => new RegExp(`(^|/)e2e/${escape(name)}$`)),
    grepInvert: skips.length > 0 ? new RegExp(skips.join('|')) : undefined,
  };
}

/** Why `name` cannot run against production, or null if it is listed. */
export function refusal(appName, name, root) {
  const app = production[appName];
  if (app.specs[name]) return null;
  const file = join(root, app.dir, 'e2e', name);
  if (!existsSync(file)) return `${name}: no such spec in ${app.dir}/e2e`;
  if (name.endsWith('.drive.spec.ts')) {
    return `${name} cannot run against production: it runs against a dev build with a test Google client ID and photos-core's fake Drive, and production signs in to the real Google`;
  }
  const lines = readFileSync(file, 'utf8').split('\n');
  const at = lines.findIndex((line) => app.markers.test(line));
  if (at >= 0) return `${name} cannot run against production: ${app.cannot} (e2e/${name}:${at + 1}: ${lines[at].trim()})`;
  return `${name} has not been checked against production. If it needs nothing but the public site, try it with E2E_PROD_FORCE=1 and add it to scripts/e2e-prod.mjs`;
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const [appName, ...given] = process.argv.slice(2);
  // `pnpm run test:e2e:prod -- x.spec.ts` hands the script its `--` too.
  const rest = given[0] === '--' ? given.slice(1) : given;
  const app = production[appName];
  if (!app) {
    console.error('usage: e2e-prod.mjs <lopsy|photonamous> [spec...] [-- playwright options]');
    process.exit(2);
  }
  const dash = rest.indexOf('--');
  const specArgs = dash >= 0 ? rest.slice(0, dash) : rest.filter((a) => !a.startsWith('-'));
  const passThrough = dash >= 0 ? rest.slice(dash + 1) : rest.filter((a) => a.startsWith('-'));
  const names = specArgs.length > 0 ? specArgs.map(specName) : Object.keys(app.specs);

  const force = process.env.E2E_PROD_FORCE === '1';
  const refused = names.map((name) => refusal(appName, name, root)).filter(Boolean);
  if (refused.length > 0 && !force) {
    for (const why of refused) console.error(why);
    console.error(`\nRuns against ${app.url}: ${Object.keys(app.specs).join(', ')}`);
    process.exit(2);
  }
  for (const name of names) {
    for (const { title, why } of app.specs[name]?.skip ?? []) console.log(`${name}: left out, ${why}: ${title.source}`);
  }
  console.log(`Running ${names.join(', ')} against ${process.env.E2E_PROD_URL ?? app.url}`);

  const result = spawnSync('pnpm', ['exec', 'playwright', 'test', '-c', 'playwright.prod.config.ts', ...passThrough], {
    cwd: join(root, app.dir),
    stdio: 'inherit',
    env: { ...process.env, E2E_PROD_SPECS: names.join(',') },
  });
  process.exit(result.status ?? 1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
