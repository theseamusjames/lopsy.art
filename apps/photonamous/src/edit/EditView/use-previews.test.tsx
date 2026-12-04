// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RECIPE, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { Asset, Version } from '@lopsy/photos-core/library/types';
import type { EditRenderer } from '../../engine/export-renderer';
import { SETTLE_MS, usePreviews, type RenderedPreviews } from './use-previews';
import { recipeOf } from '@lopsy/photos-core/test-support/recipe';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A renderer that records the recipe each `renderPreviews` is asked for. */
function fakeRenderer() {
  const calls: Recipe[] = [];
  const renderer = {
    renderPreviews: (_asset: Asset, v: Version) => {
      calls.push(v.recipe);
      return Promise.resolve({ thumb: new Blob(['512']), screen: new Blob(['2048']) });
    },
    render: () => Promise.reject(new Error('not used')),
  } as unknown as EditRenderer;
  return { renderer, calls };
}

/** A version with no previews yet: every edit is stale. */
const asset = { id: 'a1' } as unknown as Asset;
const version = { id: 'v1', thumb: null, screen: null, recipe: DEFAULT_RECIPE } as unknown as Version;
const edited = (exposure: number): Recipe => recipeOf({ tone: { exposure } });

interface Props {
  readonly renderer: EditRenderer;
  readonly savedRecipe: Recipe;
  readonly isSettled: boolean;
}

let refresh: ((recipe: Recipe) => Promise<void>) | null = null;
const rendered: RenderedPreviews[] = [];
function Probe({ renderer, savedRecipe, isSettled }: Props) {
  refresh = usePreviews(renderer, asset, version, savedRecipe, isSettled, (previews) => rendered.push(previews)).refreshPreviews;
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
  it('renders a settled edit’s previews on the renderer, with that edit', async () => {
    const { renderer, calls } = fakeRenderer();
    render({ renderer, savedRecipe: edited(1), isSettled: true });
    await settle();
    expect(calls).toEqual([edited(1)]);
    expect(rendered).toHaveLength(1);
  });

  it('renders nothing for an edit not settled, and once for an edit refreshed twice', async () => {
    const { renderer, calls } = fakeRenderer();
    render({ renderer, savedRecipe: edited(1), isSettled: false });
    await settle();
    expect(calls).toEqual([]);
    await refreshNow(edited(2));
    await refreshNow(edited(2));
    expect(calls).toEqual([edited(2)]);
    expect(rendered.map((r) => r.thumb.size)).toEqual([3]);
  });

  it('renders once for a refresh asked while the same edit is being rendered (the settle timer, then a leave)', async () => {
    let finish: () => void = () => undefined;
    const calls: Recipe[] = [];
    const renderer = {
      renderPreviews: (_asset: Asset, v: Version) => {
        calls.push(v.recipe);
        return new Promise<{ thumb: Blob; screen: Blob }>((resolve) => {
          finish = () => resolve({ thumb: new Blob(['512']), screen: new Blob(['2048']) });
        });
      },
      render: () => Promise.reject(new Error('not used')),
    } as unknown as EditRenderer;
    render({ renderer, savedRecipe: edited(1), isSettled: true });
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
