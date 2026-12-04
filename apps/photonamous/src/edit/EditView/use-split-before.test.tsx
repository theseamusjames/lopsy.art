// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RECIPE, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { Asset, Version } from '@lopsy/photos-core/library/types';
import type { EditRenderer } from '../../engine/export-renderer';
import { useSplitBefore } from './use-split-before';
import { recipeOf } from '@lopsy/photos-core/test-support/recipe';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A renderer whose renders the test finishes by hand, each as a blob named in order. */
function fakeEngine() {
  const pending: ((blob: Blob) => void)[] = [];
  const engine = {
    render: () => new Promise<Blob>((resolve) => pending.push(resolve)),
    renderPreviews: () => Promise.reject(new Error('not used')),
  } as unknown as EditRenderer;
  return { engine, pending };
}

const asset = { id: 'a1' } as unknown as Asset;
const version = { id: 'v1', recipe: DEFAULT_RECIPE } as unknown as Version;

interface Props {
  readonly engine: EditRenderer;
  readonly recipe: Recipe;
  readonly longEdge: number;
  readonly renderKey: string;
}

let shown: string | null = null;
function Probe({ engine, recipe, longEdge, renderKey }: Props) {
  shown = useSplitBefore(engine, asset, version, recipe, longEdge, renderKey);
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

  it('lets go of its render when the split closes', async () => {
    const { engine, pending } = fakeEngine();
    const props = { engine, recipe: DEFAULT_RECIPE, longEdge: 800, renderKey: 'photo-1' };
    await render(props);
    await finishRender(pending);
    await render({ ...props, longEdge: 0 });
    expect(shown).toBeNull();
    expect(revoked).toEqual(['blob:before-1']);
  });
});
