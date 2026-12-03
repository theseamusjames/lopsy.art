// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RECIPE, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { Version } from '@lopsy/photos-core/library/types';
import type { DevelopEngine, PreviewSource } from '../../engine/develop-engine';
import { SETTLE_MS, usePreviews, type RenderedPreviews } from './use-previews';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface PreviewCall {
  readonly maxSizes: readonly number[];
  readonly source: PreviewSource | undefined;
}

/** An engine that records what each `renderPreviews` is asked, and answers with a blob for each size. */
function fakeEngine() {
  const calls: PreviewCall[] = [];
  const engine = {
    renderPreviews: (maxSizes: readonly number[], _quality?: number, _recipe?: Recipe, source?: PreviewSource) => {
      calls.push({ maxSizes, source });
      return Promise.resolve(maxSizes.map((size) => new Blob([String(size)])));
    },
  } as unknown as DevelopEngine;
  return { engine, calls };
}

/** A `matchMedia` whose answer the test changes: whether the window is phone-sized. */
function fakeMatchMedia(initial: boolean) {
  let matches = initial;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return matches;
    },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }));
  return (next: boolean) => {
    matches = next;
    for (const listener of [...listeners]) listener();
  };
}

/** A version with no previews yet: every edit is stale. */
const version = { id: 'v1', thumb: null, screen: null } as unknown as Version;
const edited = (exposure: number): Recipe => ({ ...DEFAULT_RECIPE, tone: { ...DEFAULT_RECIPE.tone, exposure } });

interface Props {
  readonly engine: DevelopEngine;
  readonly savedRecipe: Recipe;
  readonly isSettled: boolean;
}

let refresh: ((recipe: Recipe) => Promise<void>) | null = null;
const rendered: RenderedPreviews[] = [];
function Probe({ engine, savedRecipe, isSettled }: Props) {
  refresh = usePreviews(engine, version, savedRecipe, isSettled, (previews) => rendered.push(previews)).refreshPreviews;
  return null;
}

let root: Root;
const render = (props: Props) => act(() => root.render(<Probe {...props} />));
const settle = () => act(() => vi.advanceTimersByTimeAsync(SETTLE_MS));
const refreshNow = (recipe: Recipe) => act(() => refresh?.(recipe) ?? Promise.resolve());

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  rendered.length = 0;
  refresh = null;
  root = createRoot(document.createElement('div'));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('usePreviews', () => {
  it('lets a desktop-sized window load the full size for the previews of a settled edit', async () => {
    fakeMatchMedia(false);
    const { engine, calls } = fakeEngine();
    render({ engine, savedRecipe: edited(1), isSettled: true });
    await settle();
    expect(calls).toEqual([{ maxSizes: [512, 2048], source: 'load' }]);
    expect(rendered).toHaveLength(1);
  });

  it('makes a phone-sized window’s previews of a settled edit from the image held', async () => {
    fakeMatchMedia(true);
    const { engine, calls } = fakeEngine();
    render({ engine, savedRecipe: edited(1), isSettled: true });
    await settle();
    expect(calls).toEqual([{ maxSizes: [512, 2048], source: 'held' }]);
    expect(rendered).toHaveLength(1);
  });

  it('follows the same rule for refreshPreviews (leaving the Edit view, moving along the filmstrip)', async () => {
    fakeMatchMedia(false);
    const desktop = fakeEngine();
    render({ engine: desktop.engine, savedRecipe: edited(1), isSettled: false });
    await refreshNow(edited(1));
    expect(desktop.calls.map((call) => call.source)).toEqual(['load']);

    act(() => root.unmount());
    root = createRoot(document.createElement('div'));
    fakeMatchMedia(true);
    const phone = fakeEngine();
    render({ engine: phone.engine, savedRecipe: edited(1), isSettled: false });
    await refreshNow(edited(1));
    expect(phone.calls.map((call) => call.source)).toEqual(['held']);
  });

  it('asks the window’s size when each render starts, with refreshPreviews unchanged', async () => {
    const setMobile = fakeMatchMedia(false);
    const { engine, calls } = fakeEngine();
    render({ engine, savedRecipe: edited(1), isSettled: false });
    const first = refresh;
    await refreshNow(edited(1));

    act(() => setMobile(true));
    expect(refresh).toBe(first);
    await refreshNow(edited(2));

    act(() => setMobile(false));
    await refreshNow(edited(3));
    expect(calls.map((call) => call.source)).toEqual(['load', 'held', 'load']);
  });

  it('renders once for a refresh asked while the same edit is being rendered (the settle timer, then a leave)', async () => {
    let finish: () => void = () => undefined;
    const calls: Recipe[] = [];
    const engine = {
      renderPreviews: (maxSizes: readonly number[], _quality?: number, recipe?: Recipe) => {
        calls.push(recipe ?? DEFAULT_RECIPE);
        return new Promise<Blob[]>((resolve) => {
          finish = () => resolve(maxSizes.map((size) => new Blob([String(size)])));
        });
      },
    } as unknown as DevelopEngine;
    render({ engine, savedRecipe: edited(1), isSettled: true });
    await settle();
    expect(calls).toHaveLength(1);
    // Leaving asks again before the first render is back: it waits for that one and renders nothing more.
    const leave = refresh?.(edited(1));
    await act(async () => {
      finish();
      await leave;
    });
    expect(calls).toEqual([edited(1)]);
    expect(rendered).toHaveLength(1);
  });
});
