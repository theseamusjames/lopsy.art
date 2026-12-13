// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RECIPE, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { Asset, Version } from '@lopsy/photos-core/library/types';
import type { EditRenderer } from '../../engine/export-renderer';
import { AHEAD_DELAY_MS, useSplitBefore } from './use-split-before';
import { recipeOf } from '@lopsy/photos-core/test-support/recipe';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A renderer whose renders the test finishes by hand, each as a blob named in order. */
function fakeEngine() {
  const pending: ((blob: Blob) => void)[] = [];
  const recipes: Recipe[] = [];
  const engine = {
    render: (_asset: Asset, rendered: Version) => {
      recipes.push(rendered.recipe);
      return new Promise<Blob>((resolve) => pending.push(resolve));
    },
    renderPreviews: () => Promise.reject(new Error('not used')),
  } as unknown as EditRenderer;
  return { engine, pending, recipes };
}

const asset = { id: 'a1' } as unknown as Asset;
const version = { id: 'v1', recipe: DEFAULT_RECIPE } as unknown as Version;

interface Props {
  readonly engine: EditRenderer;
  readonly recipe: Recipe;
  readonly longEdge: number;
  readonly renderKey: string;
  readonly isShown?: boolean;
}

let shown: string | null = null;
function Probe({ engine, recipe, longEdge, renderKey, isShown = true }: Props) {
  shown = useSplitBefore(engine, asset, version, recipe, longEdge, renderKey, isShown).src;
  return null;
}

let root: Root;
let urls = 0;
const revoked: string[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  urls = 0;
  revoked.length = 0;
  shown = null;
  URL.createObjectURL = () => `blob:before-${++urls}`;
  URL.revokeObjectURL = (url: string) => void revoked.push(url);
  root = createRoot(document.createElement('div'));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

async function render(props: Props): Promise<void> {
  await act(async () => {
    root.render(<Probe {...props} />);
  });
}

/** Lets the render delay pass, then finishes the oldest export still waiting. */
async function finishRender(pending: ((blob: Blob) => void)[]): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(250);
  });
  await act(async () => {
    pending.shift()?.(new Blob(['x']));
  });
}

describe('useSplitBefore', () => {
  it('keeps the before side it has while the same photo is rendered at another size', async () => {
    const { engine, pending } = fakeEngine();
    const props = { engine, recipe: DEFAULT_RECIPE, longEdge: 800, renderKey: 'photo-1' };
    await render(props);
    expect(shown).toBeNull();
    await finishRender(pending);
    expect(shown).toBe('blob:before-1');

    // Zooming changes the size it is shown at: the old render stays until the new one is ready.
    await render({ ...props, longEdge: 1600 });
    expect(shown).toBe('blob:before-1');
    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    expect(shown).toBe('blob:before-1');
    expect(revoked).toEqual([]);
    await act(async () => {
      pending.shift()?.(new Blob(['x']));
    });
    expect(shown).toBe('blob:before-2');
    expect(revoked).toEqual(['blob:before-1']);
  });

  it('shows nothing of another photo, or another framing, while this one renders', async () => {
    const { engine, pending } = fakeEngine();
    const props = { engine, recipe: DEFAULT_RECIPE, longEdge: 800, renderKey: 'photo-1' };
    await render(props);
    await finishRender(pending);
    expect(shown).toBe('blob:before-1');

    await render({ ...props, renderKey: 'photo-2' });
    expect(shown).toBeNull();
    await finishRender(pending);
    expect(shown).toBe('blob:before-2');

    const rotated = recipeOf({ framing: { rotate: 90 } });
    await render({ ...props, renderKey: 'photo-2', recipe: rotated });
    expect(shown).toBeNull();
  });

  it('keeps its render while the split is off, and lets it go with the photo', async () => {
    const { engine, pending } = fakeEngine();
    const props = { engine, recipe: DEFAULT_RECIPE, longEdge: 800, renderKey: 'photo-1' };
    await render(props);
    await finishRender(pending);
    await render({ ...props, isShown: false });
    expect(shown).toBeNull();
    expect(revoked).toEqual([]);
    // On again: shown at once, nothing rendered again.
    await render(props);
    expect(shown).toBe('blob:before-1');
    expect(pending).toHaveLength(0);
    await render({ ...props, longEdge: 0 });
    expect(shown).toBeNull();
    expect(revoked).toEqual(['blob:before-1']);
  });

  // #2031: the before side of a photo with edits is ready before the split is turned on.
  it('renders the before side of an edited photo ahead of the split, so the split shows it at once', async () => {
    const { engine, pending, recipes } = fakeEngine();
    const edited = recipeOf({ tone: { exposure: 1.5 }, framing: { rotate: 90 } });
    const props = { engine, recipe: edited, longEdge: 800, renderKey: 'photo-1', isShown: false };
    await render(props);
    await act(async () => {
      vi.advanceTimersByTime(AHEAD_DELAY_MS - 1);
    });
    expect(pending).toHaveLength(0);
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(pending).toHaveLength(1);
    // The before: the framing kept, the edits left out.
    expect(recipes[0]?.framing.rotate).toBe(90);
    expect(recipes[0]?.tone.exposure).toBe(DEFAULT_RECIPE.tone.exposure);
    await act(async () => {
      pending.shift()?.(new Blob(['x']));
    });
    expect(shown).toBeNull();

    // A zoom while the split is off renders nothing again.
    await render({ ...props, longEdge: 1600 });
    await act(async () => {
      vi.advanceTimersByTime(AHEAD_DELAY_MS * 2);
    });
    expect(pending).toHaveLength(0);

    // Split on at the first size: the render made ahead, at once, with nothing more rendered.
    await render({ ...props, isShown: true });
    expect(shown).toBe('blob:before-1');
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(pending).toHaveLength(0);
  });

  it('starts an ahead render that is still waiting at once when the split turns on', async () => {
    const { engine, pending } = fakeEngine();
    const edited = recipeOf({ tone: { exposure: 1.5 } });
    const props = { engine, recipe: edited, longEdge: 800, renderKey: 'photo-1', isShown: false };
    await render(props);
    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    await render({ ...props, isShown: true });
    expect(pending).toHaveLength(1);
    await act(async () => {
      pending.shift()?.(new Blob(['x']));
    });
    expect(shown).toBe('blob:before-1');
    await act(async () => {
      vi.advanceTimersByTime(AHEAD_DELAY_MS * 2);
    });
    expect(pending).toHaveLength(0);
  });

  it('does not render the before side of a photo without edits until the split asks', async () => {
    const { engine, pending } = fakeEngine();
    const props = { engine, recipe: recipeOf({ framing: { rotate: 90 } }), longEdge: 800, renderKey: 'photo-1', isShown: false };
    await render(props);
    await act(async () => {
      vi.advanceTimersByTime(AHEAD_DELAY_MS * 4);
    });
    expect(pending).toHaveLength(0);
    await render({ ...props, isShown: true });
    await finishRender(pending);
    expect(shown).toBe('blob:before-1');
  });
});
