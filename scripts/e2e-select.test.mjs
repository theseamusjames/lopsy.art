import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import * as realMap from './e2e-map.mjs';
import {
  durationsFromReport,
  e2eDependents,
  formatReport,
  globToRegExp,
  isCommentOnlyChange,
  kebab,
  listSpecs,
  loadRepo,
  selectSpecs,
  specKind,
} from './e2e-select.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** A small map with the real one's shape, so the tests do not move when the real map does. */
const map = {
  caps: { lopsy: 4, photonamous: 3 },
  apps: {
    lopsy: {
      dir: 'apps/lopsy-web',
      ownConfig: ['build-preview.spec.ts'],
      sets: { smoke: ['tools.spec.ts', 'history.spec.ts'], rendering: ['rendering.spec.ts', 'composition-shapes.spec.ts'] },
    },
    photonamous: {
      dir: 'apps/photonamous',
      ownConfig: ['site.spec.ts'],
      sets: { smoke: ['renderer.spec.ts'], rendering: ['renderer.spec.ts', 'edit-view.spec.ts'] },
    },
  },
  expensive: { photonamous: ['raw-parity.spec.ts'] },
  ignore: ['**/*.test.ts', 'engine/tests/**'],
  docs: ['**/*.md', 'docs/**'],
  rules: [
    { name: 'engine', paths: ['engine/**'], exclude: ['engine/src/develop/**'], lopsy: ['@rendering'], photonamous: ['@rendering'] },
    { name: 'develop', paths: ['engine/src/develop/**'], photonamous: ['@rendering'] },
    { name: 'raw', paths: ['engine/core/src/raw/**'], photonamous: ['raw-parity.spec.ts'] },
    { name: 'photonamous e2e-ish', paths: ['apps/photonamous/src/engine/**'], photonamous: ['*.spec.ts'] },
    { name: 'ui', paths: ['packages/ui/**'], lopsy: ['@smoke'], photonamous: ['@smoke'] },
    { name: 'photos-core', paths: ['packages/photos-core/**'], photonamous: ['library-*.spec.ts'] },
    { name: 'tool', paths: ['apps/lopsy-web/src/tools/:tool/**'], lopsy: ['*:tool*.spec.ts'], fallback: { lopsy: ['tools.spec.ts'] } },
    { name: 'component', paths: ['apps/lopsy-web/src/components/:component/**'], lopsy: ['*:component*.spec.ts'] },
    { name: 'skill', paths: ['apps/lopsy-web/SKILL.md'], docsToo: true, lopsy: ['skill-recipes.spec.ts'] },
    { name: 'lopsy else', paths: ['apps/lopsy-web/**'], whenUnmatched: true, lopsy: ['@smoke'] },
  ],
};

const specsByApp = {
  lopsy: [
    'tools.spec.ts', 'history.spec.ts', 'rendering.spec.ts', 'composition-shapes.spec.ts', 'brush-system.spec.ts',
    'brush-fade.spec.ts', 'mask-brush.spec.ts', 'export-dialog.spec.ts', 'skill-recipes.spec.ts', 'text-a.spec.ts',
    'text-b.spec.ts', 'text-c.spec.ts', 'text-d.spec.ts', 'text-e.spec.ts', 'api/text.spec.ts',
  ],
  photonamous: ['renderer.spec.ts', 'edit-view.spec.ts', 'library-browser.spec.ts', 'library-sync.drive.spec.ts', 'raw-parity.spec.ts'],
};

const e2eFiles = {
  lopsy: { 'helpers.ts': specsByApp.lopsy.slice(0, 10), 'text-helpers.ts': ['text-a.spec.ts', 'text-b.spec.ts'], 'unused.ts': [], 'GUIDE.md': [] },
  photonamous: { 'harness.ts': ['edit-view.spec.ts', 'raw-parity.spec.ts'] },
};

const durations = { lopsy: { 'tools.spec.ts': 40, 'history.spec.ts': 75 } };
const select = (paths) => selectSpecs(paths, { map, specsByApp, e2eFiles, durations });
const specs = (result, app) => result.apps[app].specs.map((s) => s.spec);

describe('kebab', () => {
  it('turns component and file names into spec-name form', () => {
    expect(kebab('ExportDialog')).toBe('export-dialog');
    expect(kebab('brush')).toBe('brush');
    expect(kebab('white_balance')).toBe('white-balance');
    expect(kebab('LayerEffectsPanel')).toBe('layer-effects-panel');
  });
});

describe('globToRegExp', () => {
  it('matches * within a folder and ** across folders', () => {
    expect(globToRegExp('engine/**').test('engine/src/gpu/shaders/blur.wgsl')).toBe(true);
    expect(globToRegExp('**/*.md').test('README.md')).toBe(true);
    expect(globToRegExp('**/*.md').test('docs/a/b.md')).toBe(true);
    expect(globToRegExp('apps/*/e2e').test('apps/lopsy-web/x/e2e')).toBe(false);
  });

  it('matches braces and captures names', () => {
    expect(globToRegExp('src/{raf,dng}*.ts').test('src/dng.ts')).toBe(true);
    expect(globToRegExp('src/{raf,dng}*.ts').test('src/psd.ts')).toBe(false);
    expect(globToRegExp('tools/:tool/**').exec('tools/brush/brush-tool.ts')?.groups).toEqual({ tool: 'brush' });
    expect(globToRegExp('filters/:filter.ts').exec('filters/add-noise.ts')?.groups).toEqual({ filter: 'add-noise' });
  });

  it('takes dots and other characters literally', () => {
    expect(globToRegExp('a.spec.ts').test('aXspecXts')).toBe(false);
  });
});

describe('selectSpecs', () => {
  it('runs a changed spec, and says why', () => {
    const result = select(['apps/lopsy-web/e2e/brush-fade.spec.ts']);
    expect(result.apps.lopsy.specs).toEqual([{ spec: 'e2e/brush-fade.spec.ts', reasons: ['changed: apps/lopsy-web/e2e/brush-fade.spec.ts'], seconds: null }]);
    expect(specs(result, 'photonamous')).toEqual([]);
  });

  it('does not run a spec with a config of its own, or a deleted one', () => {
    const result = select(['apps/lopsy-web/e2e/build-preview.spec.ts', 'apps/photonamous/e2e/gone.spec.ts']);
    expect(specs(result, 'lopsy')).toEqual([]);
    expect(specs(result, 'photonamous')).toEqual([]);
    expect(result.paths.notRun).toHaveLength(2);
  });

  it('runs the specs that use a changed helper, or the smoke set when too many do', () => {
    expect(specs(select(['apps/lopsy-web/e2e/text-helpers.ts']), 'lopsy')).toEqual(['e2e/text-a.spec.ts', 'e2e/text-b.spec.ts']);
    expect(specs(select(['apps/lopsy-web/e2e/helpers.ts']), 'lopsy')).toEqual(['e2e/history.spec.ts', 'e2e/tools.spec.ts']);
    expect(select(['apps/lopsy-web/e2e/unused.ts']).paths.notRun).toEqual(['apps/lopsy-web/e2e/unused.ts (no spec uses it)']);
  });

  it('maps a source folder to its specs through a capture', () => {
    expect(specs(select(['apps/lopsy-web/src/tools/brush/brush-tool.ts']), 'lopsy')).toEqual([
      'e2e/brush-fade.spec.ts',
      'e2e/brush-system.spec.ts',
      'e2e/mask-brush.spec.ts',
    ]);
    expect(specs(select(['apps/lopsy-web/src/components/ExportDialog/ExportDialog.tsx']), 'lopsy')).toEqual(['e2e/export-dialog.spec.ts']);
  });

  it('uses a rule’s fallback when its specs match none', () => {
    expect(specs(select(['apps/lopsy-web/src/tools/sponge/sponge.ts']), 'lopsy')).toEqual(['e2e/tools.spec.ts']);
  });

  it('runs both apps’ rendering sets for the engine, and Photonamous’ alone for its develop chain', () => {
    const engine = select(['engine/src/gpu/shaders/composite.wgsl']);
    expect(specs(engine, 'lopsy')).toEqual(['e2e/composition-shapes.spec.ts', 'e2e/rendering.spec.ts']);
    expect(specs(engine, 'photonamous')).toEqual(['e2e/edit-view.spec.ts', 'e2e/renderer.spec.ts']);
    const develop = select(['engine/src/develop/tone.rs']);
    expect(specs(develop, 'lopsy')).toEqual([]);
    expect(specs(develop, 'photonamous')).toEqual(['e2e/edit-view.spec.ts', 'e2e/renderer.spec.ts']);
  });

  it('maps a shared package to the apps that use it', () => {
    expect(specs(select(['packages/photos-core/src/library/session.ts']), 'lopsy')).toEqual([]);
    expect(specs(select(['packages/photos-core/src/library/session.ts']), 'photonamous')).toEqual([
      'e2e/library-browser.spec.ts',
      'e2e/library-sync.drive.spec.ts',
    ]);
    const ui = select(['packages/ui/src/Slider/Slider.tsx']);
    expect(specs(ui, 'lopsy')).toEqual(['e2e/history.spec.ts', 'e2e/tools.spec.ts']);
    expect(specs(ui, 'photonamous')).toEqual(['e2e/renderer.spec.ts']);
  });

  it('runs both smoke sets for a path the map cannot place', () => {
    const result = select(['pnpm-lock.yaml']);
    expect(specs(result, 'lopsy')).toEqual(['e2e/history.spec.ts', 'e2e/tools.spec.ts']);
    expect(specs(result, 'photonamous')).toEqual(['e2e/renderer.spec.ts']);
    expect(result.paths.unplaced).toEqual(['pnpm-lock.yaml']);
  });

  it('runs nothing for documentation, ignored files or unit tests', () => {
    const result = select(['docs/plan.md', 'apps/photonamous/FEATURES.md', 'engine/tests/golden.rs', 'apps/lopsy-web/src/a.test.ts']);
    expect(specs(result, 'lopsy')).toEqual([]);
    expect(specs(result, 'photonamous')).toEqual([]);
    expect(result.paths.docs).toEqual(['docs/plan.md', 'apps/photonamous/FEATURES.md']);
    expect(result.paths.ignored).toHaveLength(2);
  });

  it('treats documentation under a mapped folder as documentation', () => {
    const result = select(['engine/CLAUDE.md', 'apps/lopsy-web/README.md', 'apps/lopsy-web/e2e/GUIDE.md']);
    expect(specs(result, 'lopsy')).toEqual([]);
    expect(specs(result, 'photonamous')).toEqual([]);
    expect(result.paths.docs).toHaveLength(3);
  });

  it('lets a rule place a Markdown file that is not documentation', () => {
    expect(specs(select(['apps/lopsy-web/SKILL.md']), 'lopsy')).toEqual(['e2e/skill-recipes.spec.ts']);
  });

  it('applies a whenUnmatched rule only to a path nothing else placed', () => {
    expect(specs(select(['apps/lopsy-web/src/main.tsx']), 'lopsy')).toEqual(['e2e/history.spec.ts', 'e2e/tools.spec.ts']);
    expect(specs(select(['apps/lopsy-web/src/tools/brush/x.ts']), 'lopsy')).not.toContain('e2e/tools.spec.ts');
  });

  it('caps each app, keeping changed specs first, and says what it left out', () => {
    const result = select(['apps/lopsy-web/e2e/text-e.spec.ts', 'apps/lopsy-web/src/tools/text/text-tool.ts']);
    expect(specs(result, 'lopsy')).toEqual(['e2e/text-e.spec.ts', 'e2e/text-a.spec.ts', 'e2e/text-b.spec.ts', 'e2e/text-c.spec.ts']);
    expect(result.apps.lopsy.dropped).toEqual(['e2e/text-d.spec.ts']);
  });

  it('picks an expensive spec only through a rule that names it', () => {
    expect(specs(select(['apps/photonamous/src/engine/lens.ts']), 'photonamous')).not.toContain('e2e/raw-parity.spec.ts');
    expect(specs(select(['apps/photonamous/e2e/harness.ts']), 'photonamous')).toEqual(['e2e/edit-view.spec.ts']);
    expect(specs(select(['engine/core/src/raw/raf.rs']), 'photonamous')).toContain('e2e/raw-parity.spec.ts');
  });

  it('does not pick an expensive spec for a change to its own file, but lists it', () => {
    const result = select(['apps/photonamous/e2e/raw-parity.spec.ts']);
    expect(specs(result, 'photonamous')).toEqual([]);
    expect(result.apps.photonamous.leftOut).toEqual([
      { spec: 'e2e/raw-parity.spec.ts', kind: 'expensive', reasons: ['changed: apps/photonamous/e2e/raw-parity.spec.ts'] },
    ]);
  });

  it('leaves expensive specs out altogether in the gate’s selection (local)', () => {
    const result = selectSpecs(['engine/core/src/raw/raf.rs'], { map, specsByApp, e2eFiles, local: true });
    expect(specs(result, 'photonamous')).toEqual(['e2e/edit-view.spec.ts', 'e2e/renderer.spec.ts']);
    expect(result.apps.photonamous.leftOut.map((s) => s.spec)).toEqual(['e2e/raw-parity.spec.ts']);
  });

  it('runs nothing for a path whose change is only to comments', () => {
    const result = selectSpecs(['engine/src/gpu/a.rs', 'apps/lopsy-web/e2e/brush-fade.spec.ts'], {
      map,
      specsByApp,
      e2eFiles,
      commentOnly: ['engine/src/gpu/a.rs'],
    });
    expect(specs(result, 'lopsy')).toEqual(['e2e/brush-fade.spec.ts']);
    expect(specs(result, 'photonamous')).toEqual([]);
    expect(result.paths.commentOnly).toEqual(['engine/src/gpu/a.rs']);
    expect(formatReport(result)).toContain('only comments changed, runs nothing (1): engine/src/gpu/a.rs');
  });

  it('gives each spec its recorded time', () => {
    const result = select(['pnpm-lock.yaml']);
    expect(result.apps.lopsy.specs.map((s) => s.seconds)).toEqual([75, 40]);
    expect(result.apps.photonamous.specs.map((s) => s.seconds)).toEqual([null]);
    expect(formatReport(result)).toContain('lopsy: 2 specs, 1.9 min of recorded test time');
  });

  it('puts a spec chosen for more reasons ahead of others of its kind', () => {
    const result = select(['apps/lopsy-web/src/tools/text/a.ts', 'apps/lopsy-web/e2e/text-helpers.ts']);
    expect(specs(result, 'lopsy').slice(0, 2)).toEqual(['e2e/text-a.spec.ts', 'e2e/text-b.spec.ts']);
  });
});

describe('isCommentOnlyChange', () => {
  // From 1d75b756a (#1981), ControlGroup.tsx: a doc comment renamed two sliders.
  const controlGroup = (names) => [
    'export interface ControlGroupProps {',
    '  readonly group: GroupDef;',
    `  /** The photo's facts (photos-core \`photoFacts\`): Sharpen, Edges only, ${names} show, mark and reset to its defaults. */`,
    '  readonly facts: PhotoFacts | null;',
    '}',
  ].join('\n');

  it('sees a change to a doc comment alone (1d75b756a, ControlGroup.tsx)', () => {
    expect(isCommentOnlyChange('a/ControlGroup.tsx', controlGroup('Noise and Color noise'), controlGroup('Denoise and Color denoise'))).toBe(true);
  });

  it('sees a change inside a string as code (4b523fe64, vite.config.ts)', () => {
    const vite = (cmd) => `      console.warn(\n          '\\x1b[33m⚠ WASM build output not found. Run: ${cmd} run wasm:build\\x1b[0m', // the hint\n      );`;
    expect(isCommentOnlyChange('apps/lopsy-web/vite.config.ts', vite('npm'), vite('pnpm'))).toBe(false);
  });

  it('reads line, block and trailing comments, and layout, as no change', () => {
    const before = 'const a = 1; // one\n/* two\n   lines */\nfunction f() {\n  return a;\n}\n';
    const after = 'const a = 1;\n\n/**\n * Two lines, reworded.\n */\nfunction f() {\n    return a; // a\n}\n';
    expect(isCommentOnlyChange('x.ts', before, after)).toBe(true);
    expect(isCommentOnlyChange('x.ts', before, before.replace('return a', 'return b'))).toBe(false);
  });

  it('keeps a URL, a `//` in a string and template text as code', () => {
    expect(isCommentOnlyChange('x.tsx', '<a>https://lopsy.art</a>', '<a>https://photonamous.com</a>')).toBe(false);
    expect(isCommentOnlyChange('x.ts', "const u = '//a';", "const u = '//b';")).toBe(false);
    expect(isCommentOnlyChange('x.ts', 'const t = `a ${b /* c */} // d`;', 'const t = `a ${b} // e`;')).toBe(false);
    expect(isCommentOnlyChange('x.ts', 'const t = `a ${b /* c */} d`;', 'const t = `a ${b} d`;')).toBe(true);
  });

  it('reads Rust (nested block comments, lifetimes, raw strings), WGSL and CSS', () => {
    expect(isCommentOnlyChange('a.rs', "/// Docs.\nfn f<'a>(x: &'a str) -> char { 'x' }", "/// Other docs. /* nested */\nfn f<'a>(x: &'a str) -> char { 'x' }")).toBe(true);
    expect(isCommentOnlyChange('a.rs', 'const S: &str = r#"// not a comment 1"#;', 'const S: &str = r#"// not a comment 2"#;')).toBe(false);
    expect(isCommentOnlyChange('a.rs', '/* a /* b */ c */ let x = 1;', '/* a /* b */ d */ let x = 1;')).toBe(true);
    expect(isCommentOnlyChange('a.wgsl', '// tone\nlet x = 1.0;', '// the tone\nlet x = 1.0;')).toBe(true);
    expect(isCommentOnlyChange('a.module.css', '/* a */ .b { color: red; }', '/* c */ .b { color: red; }')).toBe(true);
    expect(isCommentOnlyChange('a.module.css', '.b { color: red; }', '.b { color: blue; }')).toBe(false);
  });

  it('never calls a new, deleted or unread file comment-only', () => {
    expect(isCommentOnlyChange('x.ts', null, '// a')).toBe(false);
    expect(isCommentOnlyChange('x.ts', '// a', null)).toBe(false);
    expect(isCommentOnlyChange('x.json', '{"a": 1}', '{"a": 1}')).toBe(false);
    expect(isCommentOnlyChange('x.py', '# a\nx = 1', '# b\nx = 1')).toBe(false);
  });
});

describe('durationsFromReport', () => {
  it('adds up each file’s tests, last attempt, skipped ones left out', () => {
    const report = {
      suites: [
        {
          file: 'a.spec.ts',
          specs: [{ tests: [{ results: [{ duration: 1000, status: 'failed' }, { duration: 2400, status: 'passed' }] }] }],
          suites: [{ specs: [{ tests: [{ results: [{ duration: 3000, status: 'passed' }] }, { results: [{ duration: 9000, status: 'skipped' }] }] }] }],
        },
        { file: 'api/b.spec.ts', specs: [{ tests: [{ results: [{ duration: 500, status: 'passed' }] }] }] },
      ],
    };
    expect(durationsFromReport(report)).toEqual({ 'a.spec.ts': 5, 'api/b.spec.ts': 1 });
  });
});

describe('the e2e folder scan', () => {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-select-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'api'));
  mkdirSync(join(dir, 'data'));
  writeFileSync(join(dir, 'helpers.ts'), "export const a = 1;\n");
  writeFileSync(join(dir, 'more.ts'), "import { a } from './helpers';\nexport const b = 'sample.png';\n");
  writeFileSync(join(dir, 'one.spec.ts'), "import { b } from './more';\n");
  writeFileSync(join(dir, 'own.spec.ts'), "import { a } from './helpers';\n");
  writeFileSync(join(dir, 'api', 'two.spec.ts'), "import { a } from '../helpers.ts';\n");
  writeFileSync(join(dir, 'data', 'sample.png'), '');

  it('lists the specs the main config runs', () => {
    expect(listSpecs(dir, ['own.spec.ts'])).toEqual(['api/two.spec.ts', 'one.spec.ts']);
  });

  it('follows imports through helpers, and finds data files by name', () => {
    const deps = e2eDependents(dir);
    expect(deps['helpers.ts'].sort()).toEqual(['api/two.spec.ts', 'one.spec.ts', 'own.spec.ts']);
    expect(deps['more.ts']).toEqual(['one.spec.ts']);
    expect(deps['data/sample.png']).toEqual(['one.spec.ts']);
  });
});

describe('the real map', () => {
  const repo = loadRepo(root, realMap);

  it('names only specs that exist', () => {
    const missing = [];
    for (const [appName, app] of Object.entries(realMap.apps)) {
      const literals = [
        ...Object.values(app.sets).flat(),
        ...realMap.rules.flatMap((rule) => [...(rule[appName] ?? []), ...(rule.fallback?.[appName] ?? [])]),
      ].filter((p) => !/[*?{:@]/.test(p));
      for (const spec of literals) if (!repo.specsByApp[appName].includes(spec)) missing.push(`${appName}: ${spec}`);
      for (const spec of app.ownConfig) if (repo.specsByApp[appName].includes(spec)) missing.push(`${appName}: ${spec} is listed`);
    }
    expect(missing).toEqual([]);
  });

  it('keeps the smoke sets under the cap', () => {
    for (const [appName, app] of Object.entries(realMap.apps)) {
      expect(app.sets.smoke.length).toBeLessThan(realMap.caps[appName]);
      expect(app.sets.rendering.length).toBeLessThanOrEqual(realMap.caps[appName]);
    }
  });

  it('runs a few specs for an engine change and none for a docs change', () => {
    const engine = selectSpecs(['engine/src/gpu/shaders/composite.wgsl'], { map: realMap, ...repo });
    expect(engine.apps.lopsy.specs.length).toBeGreaterThan(0);
    expect(engine.apps.photonamous.specs.length).toBeGreaterThan(0);
    const docs = selectSpecs(['docs/engine-migration-plan.md', 'apps/photonamous/CLAUDE.md'], { map: realMap, ...repo });
    expect(docs.apps.lopsy.specs).toEqual([]);
    expect(docs.apps.photonamous.specs).toEqual([]);
  });

  const real = (paths, options = {}) => selectSpecs(paths, { map: realMap, ...repo, ...options });
  const kept = (app) => repo.specsByApp[app].filter((spec) => specKind(realMap, app, spec) !== null);

  it('classifies the measurement and marathon specs', () => {
    expect(specKind(realMap, 'photonamous', 'edit-speed.spec.ts')).toBe('measure');
    expect(specKind(realMap, 'photonamous', 'edit-lens-cost.spec.ts')).toBe('measure');
    expect(specKind(realMap, 'photonamous', 'edit-lens.spec.ts')).toBe(null);
    expect(specKind(realMap, 'photonamous', 'export-tiles.spec.ts')).toBe('expensive');
    expect(specKind(realMap, 'lopsy', 'composition-koi-fish.spec.ts')).toBe('expensive');
    expect(specKind(realMap, 'lopsy', 'brush-perf-6k.spec.ts')).toBe('measure');
    expect(specKind(realMap, 'lopsy', 'tools.spec.ts')).toBe(null);
  });

  it('tags every top-level test and describe of a measure or expensive spec, and only those specs', () => {
    const problems = [];
    for (const [appName, app] of Object.entries(realMap.apps)) {
      const e2eDir = join(root, app.dir, 'e2e');
      for (const spec of repo.specsByApp[appName]) {
        const text = readFileSync(join(e2eDir, spec), 'utf8');
        const kind = specKind(realMap, appName, spec);
        const tag = `@${kind}`;
        if (!kind) {
          if (/tag:\s*\[?\s*'@(measure|expensive)'/.test(text)) problems.push(`${appName}: ${spec} is tagged but not listed`);
          continue;
        }
        // Each call at the top level, from its name to its body: the tag goes between.
        for (const m of text.matchAll(/^test(?:\.describe)?(?:\.(?:serial|parallel))?\(([\s\S]*?)(?:async\s*)?\(\{|^test(?:\.describe)?(?:\.(?:serial|parallel))?\(([\s\S]*?)\(\)\s*=>/gm)) {
          if (!(m[1] ?? m[2] ?? '').includes(tag)) problems.push(`${appName}: ${spec}: ${m[0].split('\n')[0].slice(0, 70)} lacks ${tag}`);
        }
        if (!text.includes(`'${tag}'`)) problems.push(`${appName}: ${spec} has no ${tag}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('chooses no measure or expensive spec for a change to its own file (1d75b756a)', () => {
    // #1981 touched four such specs among its 20 files.
    const result = real([
      'apps/photonamous/e2e/edit-detail.spec.ts',
      'apps/photonamous/e2e/edit-speed.spec.ts',
      'apps/photonamous/e2e/export-tiles.spec.ts',
      'apps/photonamous/e2e/raw-parity.spec.ts',
    ]);
    expect(result.apps.photonamous.specs.map((s) => s.spec)).toEqual(['e2e/edit-detail.spec.ts']);
    expect(result.apps.photonamous.leftOut.map((s) => s.spec)).toEqual(['e2e/edit-speed.spec.ts', 'e2e/export-tiles.spec.ts', 'e2e/raw-parity.spec.ts']);
  });

  it('keeps every measure and expensive spec out of the gate’s selection', () => {
    const everything = real(['engine/core/src/raf/decode.rs', 'apps/photonamous/src/engine/gpu-work.ts', 'apps/photonamous/src/engine/tile-plan.ts', 'engine/src/gpu/pool.rs'], { local: true });
    for (const app of ['lopsy', 'photonamous']) {
      const chosen = everything.apps[app].specs.map((s) => s.spec.slice(4));
      expect(chosen.filter((spec) => kept(app).includes(spec))).toEqual([]);
    }
    expect(everything.apps.photonamous.leftOut.map((s) => s.spec)).toEqual(
      expect.arrayContaining(['e2e/raw-parity.spec.ts', 'e2e/edit-render-budget.spec.ts', 'e2e/export-tiles.spec.ts']),
    );
    expect(everything.apps.lopsy.leftOut.map((s) => s.spec)).toEqual(['e2e/composition-koi-fish.spec.ts', 'e2e/composition-shapes.spec.ts']);
    // CI's selection still runs them where a rule names them.
    const ci = real(['engine/core/src/raf/decode.rs', 'engine/src/gpu/pool.rs']);
    expect(ci.apps.photonamous.specs.map((s) => s.spec)).toContain('e2e/raw-parity.spec.ts');
    expect(ci.apps.lopsy.specs.map((s) => s.spec)).toContain('e2e/composition-shapes.spec.ts');
  });

  it('runs the export specs, not the rendering set, for the export encoders (a836ca7d4, 4799d9ea9)', () => {
    const previews = real(['apps/photonamous/src/engine/encode/preview-encoder.ts', 'apps/photonamous/src/engine/encode/preview-encode-worker.ts']);
    expect(previews.apps.photonamous.specs.map((s) => s.spec).sort()).toEqual(['e2e/edit-view.spec.ts', 'e2e/library-previews.spec.ts', 'e2e/preview-refresh.drive.spec.ts']);
    const encoders = real(['apps/photonamous/src/engine/encode/encode-jobs.ts', 'engine/core/src/gain_map_jpeg.rs', 'engine/core/src/jpeg_encode.rs']);
    const photos = encoders.apps.photonamous.specs.map((s) => s.spec);
    expect(photos.every((spec) => spec.startsWith('e2e/export-'))).toBe(true);
    expect(photos).not.toContain('e2e/export-tiles.spec.ts');
    expect(encoders.apps.lopsy.specs.map((s) => s.spec).every((spec) => spec.startsWith('e2e/export-'))).toBe(true);
  });

  it('runs one menu’s surface spec for a change to that menu (559f1cf69)', () => {
    expect(real(['apps/lopsy-web/src/app/MenuBar/menus/edit-menu.ts']).apps.lopsy.specs.map((s) => s.spec)).toEqual(['e2e/surface-menu-edit.spec.ts']);
    expect(real(['apps/lopsy-web/src/app/MenuBar/MenuBar.tsx']).apps.lopsy.specs).toHaveLength(9);
  });

  it('names the renderer set’s specs, which exist', () => {
    for (const spec of realMap.apps.photonamous.sets.renderer) expect(existsSync(join(root, 'apps/photonamous/e2e', spec))).toBe(true);
  });
});
