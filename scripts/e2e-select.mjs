#!/usr/bin/env node
/**
 * Picks the Playwright specs a change can affect, per app, for the PR job
 * "E2E (targeted)" (.github/workflows/pr.yml). The map is
 * `scripts/e2e-map.mjs`, which says how paths are matched.
 *
 *   node scripts/e2e-select.mjs --base origin/main          # git diff --name-only origin/main...HEAD
 *   node scripts/e2e-select.mjs --files a.ts b.rs           # these paths
 *   node scripts/e2e-select.mjs --files-from changed.txt    # one path a line ('-' for stdin)
 *   node scripts/e2e-select.mjs --record-durations photonamous report.json
 *
 * `--record-durations` adds each spec's time from a Playwright JSON report
 * (`--reporter=json`, PLAYWRIGHT_JSON_OUTPUT_NAME) to
 * `scripts/e2e-durations.json`, run from the app folder so the report's
 * paths are relative to e2e/. The selection prints those times beside the
 * specs, as a guide to what a run costs.
 *
 * It prints each chosen spec with why it was chosen, and the specs a cap
 * left out. `--github-output` also writes to $GITHUB_OUTPUT `lopsy` and
 * `photonamous` (the spec lists, space-separated, relative to the app
 * folder), `any`, and `matrix` (a job matrix with an entry for each app
 * that has specs); `--json` prints the result as JSON instead.
 *
 * Plain Node, no dependencies.
 */

import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PRIORITY = { changed: 0, helper: 1, rule: 2, smoke: 3 };

/** `ExportDialog` → `export-dialog`, `white_balance` → `white-balance`. */
export function kebab(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[_\s]+/g, '-')
    .toLowerCase();
}

/**
 * A glob as a RegExp: `**` any run of characters, `*` any but `/`, `?` one
 * but `/`, `{a,b}` either, `:name` a captured run of characters but `/`.
 */
export function globToRegExp(glob) {
  let re = '';
  let depth = 0;
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      i++;
      if (glob[i + 1] === '/') {
        i++;
        re += '(?:.*/)?';
      } else {
        re += '.*';
      }
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else if (c === '{') {
      depth++;
      re += '(?:';
    } else if (c === '}' && depth > 0) {
      depth--;
      re += ')';
    } else if (c === ',' && depth > 0) re += '|';
    else if (c === ':' && /[A-Za-z]/.test(glob[i + 1] ?? '')) {
      const name = /^[A-Za-z]+/.exec(glob.slice(i + 1))[0];
      i += name.length;
      re += `(?<${name}>[^/]+?)`;
    } else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

function matchAny(globs, path) {
  for (const glob of globs ?? []) {
    const m = globToRegExp(glob).exec(path);
    if (m) return { glob, captures: m.groups ?? {} };
  }
  return null;
}

/**
 * Spec patterns (relative to e2e/) with `@set`s and `:captures` expanded,
 * against the app's specs. An expensive spec is matched only by its own
 * name, never by a wildcard or a set.
 */
function expandSpecs(patterns, app, specs, captures, expensive = []) {
  const out = new Set();
  for (const pattern of patterns ?? []) {
    if (pattern.startsWith('@')) {
      for (const spec of app.sets[pattern.slice(1)] ?? []) if (specs.includes(spec) && !expensive.includes(spec)) out.add(spec);
      continue;
    }
    let glob = pattern;
    for (const [name, value] of Object.entries(captures)) glob = glob.replaceAll(`:${name}`, kebab(value));
    if (expensive.includes(glob)) {
      if (specs.includes(glob)) out.add(glob);
      continue;
    }
    const re = globToRegExp(glob);
    for (const spec of specs) if (re.test(spec) && !expensive.includes(spec)) out.add(spec);
  }
  return [...out];
}

/**
 * The selection for a list of changed paths.
 *
 * `specsByApp`: every spec the app's main config runs, relative to its
 * e2e/ folder. `e2eFiles`: for each app, its e2e/ helpers and data files
 * (relative to e2e/) with the specs that use them, directly or through
 * another helper; see `e2eDependents`. `durations`: for each app, the
 * seconds each spec took when last recorded (`--record-durations`).
 */
export function selectSpecs(changed, { map, specsByApp, e2eFiles = {}, durations = {} }) {
  const chosen = {};
  for (const name of Object.keys(map.apps)) chosen[name] = new Map();
  const paths = { docs: [], ignored: [], unplaced: [], notRun: [] };

  const add = (appName, spec, kind, why) => {
    const entry = chosen[appName].get(spec) ?? { priority: PRIORITY[kind], reasons: [] };
    entry.priority = Math.min(entry.priority, PRIORITY[kind]);
    if (!entry.reasons.includes(why)) entry.reasons.push(why);
    chosen[appName].set(spec, entry);
  };
  const addSmoke = (appName, why) => {
    for (const spec of map.apps[appName].sets.smoke) if (specsByApp[appName].includes(spec)) add(appName, spec, 'smoke', why);
  };

  for (const path of changed) {
    if (matchAny(map.ignore, path)) {
      paths.ignored.push(path);
      continue;
    }

    let placed = false;

    // A spec or helper in an app's e2e folder: no map needed.
    for (const [appName, app] of Object.entries(map.apps)) {
      const prefix = `${app.dir}/e2e/`;
      if (!path.startsWith(prefix)) continue;
      const rel = path.slice(prefix.length);
      if (rel.endsWith('.spec.ts')) {
        placed = true;
        if (specsByApp[appName].includes(rel)) add(appName, rel, 'changed', `changed: ${path}`);
        else paths.notRun.push(`${path} (${app.ownConfig.includes(rel) ? 'runs under its own config' : 'deleted or not run by the main config'})`);
        continue;
      }
      const expensive = map.expensive?.[appName] ?? [];
      const users = e2eFiles[appName]?.[rel]?.filter((spec) => !expensive.includes(spec));
      if (users === undefined || matchAny(map.docs, path)) continue;
      placed = true;
      const cap = map.caps[appName];
      if (users.length === 0) paths.notRun.push(`${path} (no spec uses it)`);
      else if (users.length > cap) addSmoke(appName, `helper used by ${users.length} specs, more than the cap: ${path}`);
      else for (const spec of users) add(appName, spec, 'helper', `uses changed ${path}`);
    }

    // Documentation runs nothing, unless a rule says it covers it (`docsToo`).
    const isDocs = !placed && matchAny(map.docs, path) !== null;
    const applyRule = (rule) => {
      const hit = matchAny(rule.paths, path);
      if (!hit || matchAny(rule.exclude, path)) return;
      if (isDocs && !rule.docsToo) return;
      placed = true;
      for (const appName of Object.keys(map.apps)) {
        if (!rule[appName] && !rule.fallback?.[appName]) continue;
        const app = map.apps[appName];
        const expensive = map.expensive?.[appName] ?? [];
        let specs = expandSpecs(rule[appName], app, specsByApp[appName], hit.captures, expensive);
        if (specs.length === 0) specs = expandSpecs(rule.fallback?.[appName], app, specsByApp[appName], hit.captures, expensive);
        for (const spec of specs) {
          const inSmoke = app.sets.smoke.includes(spec) && (rule[appName] ?? []).includes('@smoke');
          add(appName, spec, inSmoke ? 'smoke' : 'rule', `${rule.name}: ${path}`);
        }
      }
    };
    for (const rule of map.rules) if (!rule.whenUnmatched) applyRule(rule);
    if (!placed && isDocs) {
      paths.docs.push(path);
      continue;
    }
    if (!placed) for (const rule of map.rules) if (rule.whenUnmatched && !placed) applyRule(rule);
    if (placed) continue;
    paths.unplaced.push(path);
    for (const appName of Object.keys(map.apps)) addSmoke(appName, `not in the map: ${path}`);
  }

  const apps = {};
  for (const [appName, picked] of Object.entries(chosen)) {
    const ordered = [...picked.entries()]
      .map(([spec, entry]) => ({ spec, ...entry }))
      .sort((a, b) => a.priority - b.priority || b.reasons.length - a.reasons.length || a.spec.localeCompare(b.spec));
    const cap = map.caps[appName];
    apps[appName] = {
      specs: ordered.slice(0, cap).map(({ spec, reasons }) => ({ spec: `e2e/${spec}`, reasons, seconds: durations[appName]?.[spec] ?? null })),
      dropped: ordered.slice(cap).map(({ spec }) => `e2e/${spec}`),
    };
  }
  return { apps, paths };
}

/** Every `*.spec.ts` under `e2eDir`, relative to it, but those with configs of their own. */
export function listSpecs(e2eDir, ownConfig) {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'screenshots' && entry.name !== 'node_modules') walk(full);
      } else if (entry.name.endsWith('.spec.ts')) {
        const rel = relative(e2eDir, full).split('\\').join('/');
        if (!ownConfig.includes(rel)) out.push(rel);
      }
    }
  };
  walk(e2eDir);
  return out.sort();
}

/**
 * Each helper and data file in `e2eDir` with the specs that use it: a
 * `.ts` helper through imports, followed through other helpers; any other
 * file by its name appearing in a spec or in a helper a spec imports.
 */
export function e2eDependents(e2eDir) {
  const sources = new Map();
  const others = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const rel = relative(e2eDir, full).split('\\').join('/');
      if (entry.isDirectory()) {
        if (entry.name !== 'screenshots' && entry.name !== 'node_modules') walk(full);
      } else if (entry.name.endsWith('.ts')) sources.set(rel, readFileSync(full, 'utf8'));
      else others.push(rel);
    }
  };
  walk(e2eDir);

  const importsOf = new Map();
  for (const [rel, text] of sources) {
    const deps = new Set();
    for (const m of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      let target = join(dirname(rel), m[1]).split('\\').join('/');
      if (!target.endsWith('.ts')) target += '.ts';
      if (sources.has(target)) deps.add(target);
    }
    importsOf.set(rel, deps);
  }
  const closure = (rel, seen = new Set()) => {
    for (const dep of importsOf.get(rel) ?? []) {
      if (seen.has(dep)) continue;
      seen.add(dep);
      closure(dep, seen);
    }
    return seen;
  };

  const specs = [...sources.keys()].filter((rel) => rel.endsWith('.spec.ts'));
  const result = {};
  for (const rel of sources.keys()) if (!rel.endsWith('.spec.ts')) result[rel] = [];
  for (const rel of others) result[rel] = [];
  for (const spec of specs) {
    const reach = closure(spec);
    for (const helper of reach) result[helper].push(spec);
    const texts = [spec, ...reach].map((r) => sources.get(r));
    for (const rel of others) {
      const base = rel.split('/').pop();
      const stem = base.replace(/\.[^.]+$/, '');
      if (texts.some((t) => t.includes(base) || (stem.length > 3 && t.includes(`'${stem}'`)))) result[rel].push(spec);
    }
  }
  return result;
}

/** The spec lists and dependents for the repository at `root`. */
export function loadRepo(root, map) {
  const specsByApp = {};
  const e2eFiles = {};
  for (const [appName, app] of Object.entries(map.apps)) {
    const e2eDir = join(root, app.dir, 'e2e');
    specsByApp[appName] = listSpecs(e2eDir, app.ownConfig);
    const deps = e2eDependents(e2eDir);
    for (const own of app.ownConfig) for (const users of Object.values(deps)) {
      const i = users.indexOf(own);
      if (i >= 0) users.splice(i, 1);
    }
    e2eFiles[appName] = deps;
  }
  return { specsByApp, e2eFiles };
}

function formatSeconds(seconds) {
  return seconds < 90 ? `${Math.round(seconds)} s` : `${Math.round(seconds / 6) / 10} min`;
}

/**
 * Seconds per spec file from a Playwright JSON report: every test's last
 * result, all projects, added up (a file's tests run one after another in
 * one worker).
 */
export function durationsFromReport(report) {
  const out = {};
  const walk = (suite, file) => {
    const here = suite.file ?? file;
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        const last = test.results?.at(-1);
        if (last && last.status !== 'skipped') out[here] = (out[here] ?? 0) + last.duration / 1000;
      }
    }
    for (const child of suite.suites ?? []) walk(child, here);
  };
  for (const suite of report.suites ?? []) walk(suite, suite.file);
  for (const file of Object.keys(out)) out[file] = Math.round(out[file]);
  return out;
}

export function formatReport(result) {
  const lines = [];
  for (const [appName, { specs, dropped }] of Object.entries(result.apps)) {
    const timed = specs.filter((s) => s.seconds !== null);
    const total = timed.reduce((sum, s) => sum + s.seconds, 0);
    const cost = timed.length === 0 ? '' : `, ${formatSeconds(total)} of recorded test time${timed.length < specs.length ? ` for ${timed.length} of them` : ''}`;
    lines.push(`${appName}: ${specs.length === 0 ? 'no specs' : `${specs.length} spec${specs.length === 1 ? '' : 's'}${cost}`}`);
    for (const { spec, reasons, seconds } of specs) {
      lines.push(`  ${spec}  ${seconds === null ? '(no recorded time)' : formatSeconds(seconds)}`);
      for (const why of reasons.slice(0, 3)) lines.push(`      ${why}`);
      if (reasons.length > 3) lines.push(`      and ${reasons.length - 3} more`);
    }
    if (dropped.length > 0) lines.push(`  left out by the cap (${dropped.length}): ${dropped.join(' ')}`);
  }
  const { docs, ignored, unplaced, notRun } = result.paths;
  if (docs.length > 0) lines.push(`documentation, runs nothing (${docs.length}): ${docs.join(' ')}`);
  if (ignored.length > 0) lines.push(`cannot change an e2e spec (${ignored.length}): ${ignored.join(' ')}`);
  if (notRun.length > 0) lines.push(`not run here: ${notRun.join('; ')}`);
  if (unplaced.length > 0) lines.push(`not in the map, smoke sets run (${unplaced.length}): ${unplaced.join(' ')}`);
  return lines.join('\n');
}

function parseArgs(argv) {
  const args = { files: [], base: null, filesFrom: null, githubOutput: false, json: false, record: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--base') args.base = argv[++i];
    else if (a === '--files-from') args.filesFrom = argv[++i];
    else if (a === '--github-output') args.githubOutput = true;
    else if (a === '--json') args.json = true;
    else if (a === '--record-durations') args.record = { app: argv[++i], report: argv[++i] };
    else if (a === '--files') {
      while (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) args.files.push(argv[++i]);
    } else throw new Error(`unknown argument ${a}`);
  }
  return args;
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const args = parseArgs(process.argv.slice(2));
  const durationsPath = join(root, 'scripts/e2e-durations.json');
  const durations = existsSync(durationsPath) ? JSON.parse(readFileSync(durationsPath, 'utf8')) : {};
  if (args.record) {
    const { app, report } = args.record;
    if (!['lopsy', 'photonamous'].includes(app ?? '') || !report) throw new Error('usage: --record-durations <lopsy|photonamous> <playwright-json-report>');
    const measured = durationsFromReport(JSON.parse(readFileSync(report, 'utf8')));
    durations[app] = Object.fromEntries(Object.entries({ ...durations[app], ...measured }).sort(([a], [b]) => a.localeCompare(b)));
    writeFileSync(durationsPath, `${JSON.stringify(durations, null, 2)}\n`);
    console.log(`recorded ${Object.keys(measured).length} spec times for ${app} in scripts/e2e-durations.json`);
    return;
  }
  let changed = args.files;
  if (args.base) {
    changed = execFileSync('git', ['diff', '--name-only', `${args.base}...HEAD`], { cwd: root, encoding: 'utf8' }).split('\n');
  } else if (args.filesFrom) {
    changed = readFileSync(args.filesFrom === '-' ? 0 : args.filesFrom, 'utf8').split('\n');
  }
  changed = changed.map((p) => p.trim()).filter(Boolean);
  if (!args.base && !args.filesFrom && changed.length === 0) {
    console.error('usage: e2e-select.mjs --base <ref> | --files <path>... | --files-from <file|->');
    process.exit(2);
  }

  const map = await import(pathToFileURL(join(root, 'scripts/e2e-map.mjs')).href);
  const result = selectSpecs(changed, { map, ...loadRepo(root, map), durations });

  if (args.json) console.log(JSON.stringify(result, null, 2));
  else console.log(`${changed.length} changed path${changed.length === 1 ? '' : 's'}\n${formatReport(result)}`);

  if (args.githubOutput) {
    const out = process.env.GITHUB_OUTPUT;
    if (!out) throw new Error('--github-output needs GITHUB_OUTPUT');
    const list = (name) => result.apps[name].specs.map((s) => s.spec).join(' ');
    const include = Object.keys(result.apps)
      .filter((name) => result.apps[name].specs.length > 0)
      .map((name) => ({ app: name, dir: map.apps[name].dir, specs: list(name) }));
    appendFileSync(
      out,
      `lopsy=${list('lopsy')}\nphotonamous=${list('photonamous')}\nany=${include.length > 0}\nmatrix=${JSON.stringify({ include })}\n`,
    );
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### E2E specs chosen\n\n\`\`\`\n${formatReport(result)}\n\`\`\`\n`);
    }
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(2);
  });
}
