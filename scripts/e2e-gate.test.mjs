import { describe, expect, it } from 'vitest';
import * as realMap from './e2e-map.mjs';
import { exactFilter, parseArgs, plan, resolveSpec } from './e2e-gate.mjs';

const specs = ['white-balance.spec.ts', 'white-balance-raf.spec.ts', 'tools.spec.ts', 'surface-keys-tools.spec.ts', 'api/filter.spec.ts'];

describe('resolveSpec', () => {
  it('reads a spec however it is written, and keeps a line', () => {
    for (const arg of ['e2e/white-balance.spec.ts', 'apps/photonamous/e2e/white-balance.spec.ts', 'white-balance.spec.ts', 'e2e/white-balance', './e2e/white-balance.spec.ts']) {
      expect(resolveSpec(arg, 'apps/photonamous', specs)).toEqual({ spec: 'white-balance.spec.ts', line: '' });
    }
    expect(resolveSpec('e2e/tools.spec.ts:42', 'apps/lopsy-web', specs)).toEqual({ spec: 'tools.spec.ts', line: ':42' });
    expect(resolveSpec('api/filter', 'apps/lopsy-web', specs)).toEqual({ spec: 'api/filter.spec.ts', line: '' });
  });

  it('refuses a spec that does not exist, naming near ones', () => {
    expect(() => resolveSpec('e2e/white', 'apps/photonamous', specs)).toThrow(/did you mean e2e\/white-balance\.spec\.ts, e2e\/white-balance-raf\.spec\.ts/);
  });
});

describe('exactFilter', () => {
  it('matches the one file, not its prefixes or namesakes in other folders', () => {
    const re = new RegExp(exactFilter('white-balance.spec.ts'), 'i');
    expect(re.test('/x/apps/photonamous/e2e/white-balance.spec.ts')).toBe(true);
    expect(re.test('/x/apps/photonamous/e2e/white-balance-raf.spec.ts')).toBe(false);
    const tools = new RegExp(exactFilter('tools.spec.ts'), 'i');
    expect(tools.test('/x/e2e/surface-keys-tools.spec.ts')).toBe(false);
    expect(new RegExp(exactFilter('filter.spec.ts'), 'i').test('/x/e2e/api/filter.spec.ts')).toBe(false);
    expect(new RegExp(exactFilter('api/filter.spec.ts'), 'i').test('/x/e2e/api/filter.spec.ts')).toBe(true);
  });
});

describe('plan', () => {
  it('runs Lopsy once, and Photonamous on WebGL again only for the specs that touch rendering', () => {
    expect(plan('lopsy', ['tools.spec.ts'], { map: realMap })).toEqual([{ renderer: null, specs: ['tools.spec.ts'] }]);
    expect(plan('photonamous', ['edit-view.spec.ts', 'library-browser.spec.ts', 'status-bar.spec.ts'], { map: realMap })).toEqual([
      { renderer: 'wgpu', specs: ['edit-view.spec.ts', 'library-browser.spec.ts', 'status-bar.spec.ts'] },
      { renderer: 'webgl', specs: ['edit-view.spec.ts', 'status-bar.spec.ts'] },
    ]);
    expect(plan('photonamous', ['library-browser.spec.ts'], { map: realMap })).toHaveLength(1);
    expect(plan('photonamous', ['library-browser.spec.ts'], { map: realMap, both: true })[1]).toEqual({ renderer: 'webgl', specs: ['library-browser.spec.ts'] });
    expect(plan('photonamous', ['edit-view.spec.ts'], { map: realMap, defaultRenderer: 'webgl' })[1].renderer).toBe('wgpu');
  });
});

describe('parseArgs', () => {
  it('takes specs, options and Playwright’s own arguments after --', () => {
    const args = parseArgs(['photonamous', 'e2e/a.spec.ts', '--both-renderers', '--workers', '2', '--', '-g', 'x']);
    expect(args).toMatchObject({ app: 'photonamous', specs: ['e2e/a.spec.ts'], both: true, workers: 2, extra: ['-g', 'x'] });
    expect(() => parseArgs(['nope'])).toThrow(/usage/);
    expect(() => parseArgs(['lopsy', '--grep', 'x'])).toThrow(/after --/);
  });
});
