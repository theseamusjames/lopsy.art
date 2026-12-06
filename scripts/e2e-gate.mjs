#!/usr/bin/env node
/**
 * The agent's local e2e gate: the specs a change can affect, run once,
 * fast, and stopped early when it fails or hangs.
 *
 *   pnpm run test:e2e:gate [spec ...] [options]          # Lopsy
 *   pnpm run test:e2e:gate:photos [spec ...] [options]   # Photonamous
 *   (node scripts/e2e-gate.mjs <lopsy|photonamous> …)
 *
 * With spec files, it runs exactly those (`e2e/white-balance.spec.ts` is
 * that file, not white-balance-raf too). With none, it asks the selector
 * (`scripts/e2e-select.mjs --local`) for the specs the change since
 * origin/main can affect, uncommitted files included.
 *
 * One Playwright invocation per renderer: 4 workers, no retries, stop
 * after 3 failures, a per-test timeout lower than the configs' (a spec's
 * own `test.setTimeout` still wins), a cap on the whole run, and the
 * quiet-run watchdog (scripts/e2e-quiet-watchdog.mjs). Tests tagged
 * @measure or @expensive are left out. Photonamous runs every spec on its
 * default renderer (WebGPU), and the specs that touch rendering (the map's
 * `rendering` and `renderer` sets) on WebGL too. On failure it prints the
 * command that reruns only what failed.
 *
 * Options:
 *   --base <ref>          what the selector compares with (origin/main)
 *   --both-renderers      Photonamous: every spec on both renderers
 *   --include-expensive   run @measure and @expensive tests too (named specs only)
 *   --last-failed         rerun only the tests that failed in the last gate run
 *   --workers <n>         4
 *   --timeout <s>         per test (Lopsy 90, Photonamous 120)
 *   --cap <min>           the whole run, per renderer (20)
 *   --dry-run             print what it would run, run nothing
 *   -- <args>             passed to Playwright as they are
 *
 * The full suites (pnpm run test:e2e, test:e2e:photos) are the nightly's.
 * Plain Node, no dependencies.
 */

import { spawn } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { changedSince, formatReport, listSpecs, loadRepo, selectSpecs, specKind } from './e2e-select.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** What each app's gate runs with. */
export const APPS = {
  lopsy: {
    dir: 'apps/lopsy-web',
    // As CI: the desktop project, and the mobile one for the specs it matches. Firefox is the nightly's.
    projects: ['chromium', 'mobile-chrome'],
    timeoutS: 90,
    packages: ['pkg'],
    script: 'test:e2e:gate',
  },
  photonamous: {
    dir: 'apps/photonamous',
    projects: [],
    timeoutS: 120,
    packages: ['pkg', 'pkg-wgpu'],
    script: 'test:e2e:gate:photos',
  },
};

const RENDERERS = { wgpu: 'WebGPU', webgl: 'WebGL' };
const SKIP_TAGS = '@measure|@expensive';

export function parseArgs(argv) {
  const args = { app: argv[0], specs: [], base: 'origin/main', both: false, expensive: false, lastFailed: false, workers: 4, timeoutS: null, capMin: 20, dryRun: false, extra: [] };
  if (!APPS[args.app]) throw new Error(`usage: e2e-gate.mjs <${Object.keys(APPS).join('|')}> [spec ...] [options]`);
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      args.extra = argv.slice(i + 1);
      break;
    } else if (a === '--base') args.base = argv[++i];
    else if (a === '--both-renderers') args.both = true;
    else if (a === '--include-expensive') args.expensive = true;
    else if (a === '--last-failed') args.lastFailed = true;
    else if (a === '--workers') args.workers = Number(argv[++i]);
    else if (a === '--timeout') args.timeoutS = Number(argv[++i]);
    else if (a === '--cap') args.capMin = Number(argv[++i]);
    else if (a === '--dry-run') args.dryRun = true;
    else if (a.startsWith('--')) throw new Error(`unknown option ${a} (Playwright's own go after --)`);
    else args.specs.push(a);
  }
  for (const [name, value] of [['--workers', args.workers], ['--cap', args.capMin]]) {
    if (!(value > 0)) throw new Error(`${name} needs a positive number`);
  }
  if (args.timeoutS !== null && !(args.timeoutS > 0)) throw new Error('--timeout needs a positive number of seconds');
  return args;
}

/**
 * A spec argument as the spec's path in e2e/: `e2e/a.spec.ts`,
 * `apps/lopsy-web/e2e/a.spec.ts`, `a.spec.ts` and `a` are all `a.spec.ts`,
 * with a `:line` kept. Exactly one file, or an error naming near ones.
 */
export function resolveSpec(arg, appDir, specs) {
  const m = /^(.*?)(:\d+(?::\d+)?)?$/.exec(arg);
  let path = m[1].replace(/\\/g, '/').replace(/^\.\//, '');
  if (path.startsWith(`${appDir}/`)) path = path.slice(appDir.length + 1);
  if (path.startsWith('e2e/')) path = path.slice(4);
  if (!path.endsWith('.spec.ts')) path += '.spec.ts';
  if (specs.includes(path)) return { spec: path, line: m[2] ?? '' };
  const stem = path.replace(/\.spec\.ts$/, '').split('/').pop();
  const near = specs.filter((s) => s.includes(stem)).slice(0, 6);
  throw new Error(`no spec e2e/${path} in ${appDir}${near.length > 0 ? `; did you mean ${near.map((s) => `e2e/${s}`).join(', ')}?` : ''}`);
}

/** A Playwright file filter that matches `e2e/<spec>` and nothing else. */
export function exactFilter(spec, line = '') {
  return `[\\/]e2e[\\/]${spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\//g, '[\\/]')}$${line}`;
}

/** Which specs run on which renderer: one pass for Lopsy, one or two for Photonamous. */
export function plan(app, specs, { map, both = false, defaultRenderer = 'wgpu' }) {
  if (app === 'lopsy') return [{ renderer: null, specs }];
  const second = defaultRenderer === 'wgpu' ? 'webgl' : 'wgpu';
  const sets = map.apps.photonamous.sets;
  const touches = new Set([...sets.rendering, ...sets.renderer]);
  const again = both ? specs : specs.filter((spec) => touches.has(spec));
  const passes = [{ renderer: defaultRenderer, specs }];
  if (again.length > 0) passes.push({ renderer: second, specs: again });
  return passes;
}

function outputDir(app, renderer) {
  return join('test-results', renderer ? `gate-${renderer}` : 'gate');
}

/** The tests that failed in a pass's last run (Playwright's .last-run.json), or null without one. */
function lastFailures(appDir, renderer) {
  const file = join(root, appDir, outputDir(null, renderer), '.last-run.json');
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')).failedTests ?? [];
  } catch {
    return null;
  }
}

function playwrightArgs(args, app, pass, { lastFailed }) {
  const cfg = APPS[app];
  const out = ['exec', 'playwright', 'test'];
  if (lastFailed) out.push('--last-failed');
  else for (const { spec, line } of pass.specs) out.push(exactFilter(spec, line));
  for (const project of cfg.projects) out.push(`--project=${project}`);
  out.push(
    `--workers=${args.workers}`,
    '--retries=0',
    '--max-failures=3',
    `--timeout=${(args.timeoutS ?? cfg.timeoutS) * 1000}`,
    `--global-timeout=${args.capMin * 60_000}`,
    `--output=${outputDir(app, pass.renderer)}`,
    `--reporter=list,${join(root, 'scripts/e2e-quiet-watchdog.mjs')}`,
  );
  if (!args.expensive) out.push(`--grep-invert=${SKIP_TAGS}`);
  out.push(...args.extra);
  return out;
}

function quote(arg) {
  return /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, "'\\''")}'`;
}

/** Runs Playwright; resolves with its exit code. Kills it if it outlives the cap by two minutes. */
function run(cwd, argv, env) {
  return new Promise((resolveRun) => {
    const child = spawn('pnpm', argv, { cwd, env, stdio: 'inherit', detached: true });
    const capMs = Number(argv.find((a) => a.startsWith('--global-timeout='))?.split('=')[1] ?? 20 * 60_000) + 120_000;
    const timer = setTimeout(() => {
      console.error(`\n[gate] Playwright outlived its cap by two minutes: stopping it`);
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {}
    }, capMs);
    const stop = () => {
      try {
        process.kill(-child.pid, 'SIGINT');
      } catch {}
    };
    process.on('SIGINT', stop);
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      process.off('SIGINT', stop);
      resolveRun(code ?? (signal ? 1 : 0));
    });
  });
}

/** Lopsy's specs write screenshots into e2e/screenshots, some of them tracked: put back the tracked ones a run changed. */
function trackedScreenshotsChanged(appDir) {
  const dir = `${appDir}/e2e/screenshots`;
  try {
    return execFileSync('git', ['diff', '--name-only', '--', dir], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

function stamp() {
  return new Date().toTimeString().slice(0, 8);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cfg = APPS[args.app];
  const appDir = join(root, cfg.dir);
  const map = await import(pathToFileURL(join(root, 'scripts/e2e-map.mjs')).href);
  const appMap = map.apps[args.app];
  const allSpecs = listSpecs(join(appDir, 'e2e'), appMap.ownConfig);
  const defaultRenderer = process.env.PHOTONAMOUS_RENDERER === 'webgl' ? 'webgl' : 'wgpu';

  for (const pkg of cfg.packages) {
    if (!existsSync(join(root, 'packages/engine-web', pkg))) {
      console.error(`[gate] no engine build in packages/engine-web/${pkg}: run pnpm run ${pkg === 'pkg' ? 'wasm:build:e2e' : 'wasm:build:wgpu:e2e'} first`);
      process.exit(2);
    }
  }

  let passes;
  if (args.lastFailed) {
    const renderers = args.app === 'lopsy' ? [null] : [defaultRenderer, defaultRenderer === 'wgpu' ? 'webgl' : 'wgpu'];
    passes = renderers
      .map((renderer) => ({ renderer, specs: [], failed: lastFailures(cfg.dir, renderer) }))
      .filter((pass) => pass.failed && pass.failed.length > 0);
    if (passes.length === 0) {
      console.log('[gate] nothing failed in the last gate run');
      return;
    }
  } else {
    let specs;
    if (args.specs.length > 0) {
      specs = args.specs.map((arg) => resolveSpec(arg, cfg.dir, allSpecs));
      const kept = specs.filter(({ spec }) => specKind(map, args.app, spec) !== null);
      if (kept.length > 0 && !args.expensive) {
        console.log(`[gate] ${kept.map(({ spec }) => `e2e/${spec} (${specKind(map, args.app, spec)})`).join(', ')}: its tagged tests are left out; --include-expensive runs them`);
      }
    } else {
      const { changed, commentOnly } = changedSince(root, { base: args.base, workingTree: true });
      const result = selectSpecs(changed, { map, ...loadRepo(root, map), commentOnly, local: true });
      const only = { apps: { [args.app]: result.apps[args.app] }, paths: result.paths };
      console.log(`[gate] the selector, on ${changed.length} path${changed.length === 1 ? '' : 's'} changed since ${args.base}:\n${formatReport(only)}\n`);
      specs = result.apps[args.app].specs.map(({ spec }) => ({ spec: spec.slice(4), line: '' }));
      if (result.apps[args.app].dropped.length > 0) {
        console.log(`[gate] the selector's cap left out ${result.apps[args.app].dropped.length}; name them to run them`);
      }
    }
    if (specs.length === 0) {
      console.log(`[gate] no ${args.app} specs to run`);
      return;
    }
    passes = plan(
      args.app,
      specs.map((s) => s.spec),
      { map, both: args.both, defaultRenderer },
    ).map((pass) => ({ ...pass, specs: specs.filter((s) => pass.specs.includes(s.spec)) }));
  }

  const env = {
    ...process.env,
    E2E_QUIET_S: process.env.E2E_QUIET_S ?? '90',
    E2E_QUIET_STOP_S: process.env.E2E_QUIET_STOP_S ?? '300',
    // Photonamous' config reads it (30 s in the full suite). Its slowest expects without
    // a timeout of their own answer in just under 10 s on a loaded machine: 15 s leaves room.
    E2E_EXPECT_TIMEOUT: process.env.E2E_EXPECT_TIMEOUT ?? '15000',
  };
  const screenshotsBefore = new Set(args.app === 'lopsy' ? trackedScreenshotsChanged(cfg.dir) : []);
  const failed = [];
  const stopped = [];
  const timings = [];
  for (const pass of passes) {
    const passEnv = pass.renderer ? { ...env, PHOTONAMOUS_RENDERER: pass.renderer } : env;
    const argv = playwrightArgs(args, args.app, pass, { lastFailed: args.lastFailed });
    const label = pass.renderer ? `${args.app} on ${RENDERERS[pass.renderer]}` : args.app;
    const count = args.lastFailed ? `${pass.failed.length} failed test${pass.failed.length === 1 ? '' : 's'}` : `${pass.specs.length} spec${pass.specs.length === 1 ? '' : 's'}`;
    const shown = `${pass.renderer ? `PHOTONAMOUS_RENDERER=${pass.renderer} ` : ''}pnpm ${argv.map(quote).join(' ')}`;
    console.log(`[gate] ${stamp()} ${label}: ${count}\n[gate]   (cd ${cfg.dir} && ${shown})`);
    if (args.dryRun) continue;
    const started = Date.now();
    const code = await run(appDir, argv, passEnv);
    const seconds = Math.round((Date.now() - started) / 1000);
    timings.push(`${label} ${seconds} s`);
    console.log(`[gate] ${stamp()} ${label}: ${code === 0 ? 'passed' : `failed (exit ${code})`} in ${seconds} s`);
    if (code !== 0) failed.push(label);
    // Stopped by the watchdog, the cap or Ctrl-C: Playwright records no failures to rerun.
    if (code !== 0 && (lastFailures(cfg.dir, pass.renderer)?.length ?? 0) === 0) stopped.push(label);
  }

  if (args.app === 'lopsy' && !args.dryRun) {
    const changedNow = trackedScreenshotsChanged(cfg.dir).filter((p) => !screenshotsBefore.has(p));
    if (changedNow.length > 0) {
      execFileSync('git', ['checkout', '--', ...changedNow], { cwd: root });
      console.log(`[gate] put back ${changedNow.length} tracked screenshot${changedNow.length === 1 ? '' : 's'} the run rewrote`);
    }
  }

  if (failed.length === 0) {
    if (!args.dryRun) console.log(`[gate] passed: ${timings.join(', ')}`);
    return;
  }
  const again = `pnpm run ${cfg.script} ${process.argv.slice(3).filter((a) => a !== '--last-failed').map(quote).join(' ')}`.trim();
  if (stopped.length > 0) {
    console.log(`\n[gate] stopped before the end (the watchdog or the cap): ${stopped.join(', ')}. An interrupted test is not a failure Playwright records, so rerun the run itself, after finding what hung:\n\n  ${again}\n`);
  }
  if (failed.length > stopped.length) {
    console.log(`\n[gate] failed: ${failed.join(', ')}. Rerun only the tests that failed, with the same settings:\n\n  pnpm run ${cfg.script} --last-failed\n`);
    console.log(`[gate] Tests the stop after 3 failures left out run only in the whole run: ${again}`);
  }
  console.log('[gate] If a rerun fails again, stop and run the spec against production (pnpm run test:e2e:prod <spec>, or test:e2e:prod:photos), not a rebuilt base.');
  process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`[gate] ${err.message}`);
    process.exit(2);
  });
}
