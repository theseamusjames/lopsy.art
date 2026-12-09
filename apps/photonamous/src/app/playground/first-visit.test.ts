import { describe, expect, it } from 'vitest';
import { chooseFirstView, firstViewPath, hasPriorUse, VISITED_KEY, type PageAddress, type VisitHost, type VisitSigns } from './first-visit';

const FRONT: PageAddress = { pathname: '/', search: '', hash: '' };
const NEW: VisitSigns = { hasPlayground: true, canRemember: true, visited: false, saveData: false };

describe('firstViewPath', () => {
  it('sends a first visit to the bare front page to the playground', () => {
    expect(firstViewPath(FRONT, NEW)).toBe('/playground');
    expect(firstViewPath({ ...FRONT, hash: '#' }, NEW)).toBe('/playground');
  });

  it.each([
    ['the playground itself', { pathname: '/playground', search: '', hash: '' }],
    ['the Privacy Policy', { pathname: '/privacy', search: '', hash: '' }],
    ['the Terms', { pathname: '/terms', search: '', hash: '' }],
    ['the Edit harness', { pathname: '/edit-harness.html', search: '', hash: '' }],
    ['the playground’s Connect Google Drive', { pathname: '/', search: '?connect', hash: '' }],
    ['the Drive picker’s return', { pathname: '/drive-picked', search: '?state=x', hash: '' }],
    ['the Drive picker’s return with a fragment', { pathname: '/', search: '', hash: '#access_token=x' }],
    ['Lopsy’s hand-off', { pathname: '/', search: '?photos-receive=abc', hash: '' }],
    ['Grade in Photonamous', { pathname: '/', search: '?grade=abc', hash: '' }],
    ['a development backend', { pathname: '/', search: '?backend=fake', hash: '' }],
    ['/index.html', { pathname: '/index.html', search: '', hash: '' }],
  ])('leaves %s alone', (_name, address) => {
    expect(firstViewPath(address, NEW)).toBeNull();
  });

  it('shows the start screen once the browser has been here', () => {
    expect(firstViewPath(FRONT, { ...NEW, visited: true })).toBeNull();
  });

  it('never sends a browser that cannot remember, or one saving data', () => {
    expect(firstViewPath(FRONT, { ...NEW, canRemember: false })).toBeNull();
    expect(firstViewPath(FRONT, { ...NEW, saveData: true })).toBeNull();
  });

  it('never sends anyone where the build has no playground', () => {
    expect(firstViewPath(FRONT, { ...NEW, hasPlayground: false })).toBeNull();
  });
});

describe('hasPriorUse', () => {
  it.each([
    ['the visit flag', [VISITED_KEY], []],
    ['the last library', ['photonamous.last-connection'], []],
    ['any setting of the app', ['photonamous.edit-stars'], []],
    ['a setting with a colon', ['photonamous:renderer-failed'], []],
    ['a Drive library’s database', [], ['photonamous:google-drive:123']],
    ['the playground’s database', [], ['photonamous:playground:sample']],
    ['the trash job’s database', [], ['photonamous-file-moves']],
  ])('counts %s as a visit', (_name, keys, databases) => {
    expect(hasPriorUse(keys, databases)).toBe(true);
  });

  it('does not count another site’s data on the origin', () => {
    expect(hasPriorUse(['theme', 'lopsy.prefs'], ['other'])).toBe(false);
  });
});

/** A browser for `chooseFirstView`: localStorage as a map, or one that throws. */
function host(options: { address?: PageAddress; keys?: Record<string, string>; databases?: string[]; saveData?: boolean; blocked?: boolean } = {}) {
  const values = new Map(Object.entries(options.keys ?? {}));
  const replaced: string[] = [];
  const storage: VisitHost['storage'] = options.blocked
    ? {
        get length(): number {
          throw new Error('blocked');
        },
        key: () => {
          throw new Error('blocked');
        },
        getItem: () => {
          throw new Error('blocked');
        },
        setItem: () => {
          throw new Error('blocked');
        },
        removeItem: () => {
          throw new Error('blocked');
        },
      }
    : {
        get length() {
          return values.size;
        },
        key: (i) => [...values.keys()][i] ?? null,
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => void values.set(key, value),
        removeItem: (key) => void values.delete(key),
      };
  const visitHost: VisitHost = {
    location: options.address ?? FRONT,
    storage,
    databases: async () => options.databases ?? [],
    saveData: options.saveData ?? false,
    hasPlayground: true,
    replace: (path) => void replaced.push(path),
  };
  return { visitHost, replaced, values };
}

describe('chooseFirstView', () => {
  it('replaces the address on a first visit, and remembers the visit', async () => {
    const { visitHost, replaced, values } = host();
    await chooseFirstView(visitHost);
    expect(replaced).toEqual(['/playground']);
    expect(values.get(VISITED_KEY)).toBe('1');
    expect([...values.keys()]).toEqual([VISITED_KEY]);
  });

  it('a second visit stays on the front page', async () => {
    const { visitHost, replaced } = host({ keys: { [VISITED_KEY]: '1' } });
    await chooseFirstView(visitHost);
    expect(replaced).toEqual([]);
  });

  it('someone who used the app before this change is not sent: a database is enough', async () => {
    const { visitHost, replaced, values } = host({ databases: ['photonamous:google-drive:42'] });
    await chooseFirstView(visitHost);
    expect(replaced).toEqual([]);
    // From now on the flag answers without asking the databases.
    expect(values.get(VISITED_KEY)).toBe('1');
  });

  it('remembers a visit that starts elsewhere, so the front page is not a first visit after it', async () => {
    const { visitHost, replaced, values } = host({ address: { pathname: '/playground', search: '', hash: '' } });
    await chooseFirstView(visitHost);
    expect(replaced).toEqual([]);
    expect(values.get(VISITED_KEY)).toBe('1');
  });

  it('blocked storage: the start screen, and nothing thrown', async () => {
    const { visitHost, replaced } = host({ blocked: true });
    await expect(chooseFirstView(visitHost)).resolves.toBeUndefined();
    expect(replaced).toEqual([]);
  });

  it('save-data: the start screen', async () => {
    const { visitHost, replaced } = host({ saveData: true });
    await chooseFirstView(visitHost);
    expect(replaced).toEqual([]);
  });
});
