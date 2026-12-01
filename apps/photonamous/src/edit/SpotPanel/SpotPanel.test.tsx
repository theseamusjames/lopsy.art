// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RECIPE, MAX_SPOTS, recipeFromPaths, spotValues, type Recipe, type SpotFields } from '@lopsy/photos-core/library/recipe';
import type { AreaFrame } from '../../engine/areas';
import { DEFAULT_SPOT_SETTINGS } from '../spot-edit';
import { SpotPanel, type SpotPanelProps } from './SpotPanel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FRAME: AreaFrame = { framing: { rotate: 0, flipH: false }, angle: 0, sourceWidth: 600, sourceHeight: 400, cropX: 0, cropY: 0 };
const SPOT: SpotFields = { mode: 'heal', shape: { kind: 'circle', cx: 0.5, cy: 0.5, r: 0.02 }, dx: 0.1, dy: 0, feather: 40, opacity: 100 };

let root: Root | null = null;

function mount(overrides: Partial<SpotPanelProps>): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const props: SpotPanelProps = {
    recipe: DEFAULT_RECIPE,
    selectedId: null,
    isDisabled: false,
    placeFrame: { frame: FRAME, doc: { width: 600, height: 400 } },
    settings: DEFAULT_SPOT_SETTINGS,
    onSettingsChange: vi.fn(),
    hide: { isHidden: false, isDisabled: false, onToggle: vi.fn() },
    onSelect: vi.fn(),
    onDraft: vi.fn(),
    onCommit: vi.fn(),
    onDelete: vi.fn(),
    onDeleteAll: vi.fn(),
    ...overrides,
  };
  act(() => root?.render(<SpotPanel {...props} />));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

function withSpots(...ids: string[]): Recipe {
  return recipeFromPaths(Object.assign({}, ...ids.map((id, i) => spotValues(id, { ...SPOT, mode: i % 2 === 0 ? 'heal' : 'clone' }))));
}

function radio(host: HTMLElement, name: string): HTMLButtonElement {
  const found = [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((b) => b.textContent === name);
  if (!found) throw new Error(`no ${name}`);
  return found;
}

describe('SpotPanel', () => {
  it('with no spot selected, sets the next spot’s mode', () => {
    const onSettingsChange = vi.fn();
    const host = mount({ onSettingsChange });
    expect(host.textContent).toContain('No spot fixes yet');
    expect(host.querySelector('[role="group"][aria-label="New spots"]')).not.toBeNull();
    expect(radio(host, 'Heal').getAttribute('aria-checked')).toBe('true');
    act(() => radio(host, 'Clone').click());
    expect(onSettingsChange).toHaveBeenCalledWith({ ...DEFAULT_SPOT_SETTINGS, mode: 'clone' }, false);
  });

  it('lists the spots, and selects one', () => {
    const onSelect = vi.fn();
    const host = mount({ recipe: withSpots('a1', 'b2'), onSelect });
    const items = [...host.querySelectorAll<HTMLButtonElement>('[data-spot-id]')];
    expect(items.map((b) => b.textContent)).toEqual(['Spot 1Heal', 'Spot 2Clone']);
    expect(host.textContent).toContain('2 spot fixes');
    act(() => items[1]?.click());
    expect(onSelect).toHaveBeenCalledWith('b2');
  });

  it('edits the selected spot: its mode as one step, its place by fields, and Delete', () => {
    const onCommit = vi.fn();
    const onDelete = vi.fn();
    const host = mount({ recipe: withSpots('a1'), selectedId: 'a1', onCommit, onDelete });
    expect(host.querySelector('[role="group"][aria-label="Spot 1"]')).not.toBeNull();
    act(() => radio(host, 'Clone').click());
    expect(onCommit).toHaveBeenCalledWith('a1', expect.objectContaining({ mode: 'clone' }), 'Spot 1: clone');
    const labels = [...host.querySelectorAll('label, [id]')].map((e) => e.textContent ?? '');
    for (const name of ['Across', 'Down', 'Source across', 'Source down']) expect(labels.some((t) => t.includes(name))).toBe(true);
    const item = host.querySelector<HTMLButtonElement>('[data-spot-id="a1"]');
    act(() => item?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })));
    expect(onDelete).toHaveBeenCalledWith('a1');
    const del = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Delete Spot 1');
    act(() => del?.click());
    expect(onDelete).toHaveBeenCalledTimes(2);
  });

  it('says when the photo holds the most spots', () => {
    const ids = Array.from({ length: MAX_SPOTS }, (_, i) => `s${String(i).padStart(4, '0')}`);
    const host = mount({ recipe: withSpots(...ids) });
    expect(host.querySelector('[role="status"]')?.textContent).toContain('the most a photo holds');
  });

  it('deletes every spot from the heading, and hides them with the eye', () => {
    const onDeleteAll = vi.fn();
    const onToggle = vi.fn();
    const host = mount({ recipe: withSpots('a1'), onDeleteAll, hide: { isHidden: false, isDisabled: false, onToggle } });
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Delete every spot fix"]')?.click());
    expect(onDeleteAll).toHaveBeenCalled();
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Hide Spot fixes"]')?.click());
    expect(onToggle).toHaveBeenCalled();
  });
});
