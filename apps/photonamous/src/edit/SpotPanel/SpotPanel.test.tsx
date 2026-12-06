// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RECIPE, MAX_SPOTS, recipeFromPaths, spotValues, type Recipe, type SpotFields } from '@lopsy/photos-core/library/recipe';
import { DEFAULT_SPOT_SETTINGS } from '../spot-edit';
import { SpotPanel, type SpotPanelProps } from './SpotPanel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
  it('with no spot, says how to add one and nothing more', () => {
    const host = mount({});
    expect(host.textContent).toContain('Click the photo to add a spot.');
    expect(host.querySelector('[role="radio"]')).toBeNull();
    expect(host.querySelector('ol')).toBeNull();
  });

  it('is one list: a row a spot, folded, with its kind and a trash; the selected row says so', () => {
    const onDelete = vi.fn();
    const onSelect = vi.fn();
    const host = mount({ recipe: withSpots('a1', 'b2'), selectedId: 'a1', onDelete, onSelect });
    const rows = [...host.querySelectorAll<HTMLElement>('[data-spot-row]')];
    expect(rows.map((r) => r.querySelector('section')?.getAttribute('aria-label'))).toEqual(['Spot 1', 'Spot 2']);
    // The kind follows the name, as words of the heading's button, not a control; a hidden comma between them
    // makes the button's name "Spot 1, Heal" from the words it shows.
    expect(rows.map((r) => r.querySelector('[data-spot-id]')?.textContent)).toEqual(['Spot 1,Heal', 'Spot 2,Clone']);
    expect(rows.map((r) => r.querySelector('[data-spot-id]')?.hasAttribute('aria-label'))).toEqual([false, false]);
    expect(rows.map((r) => r.querySelector('header')?.textContent)).toEqual(['Spot 1,Heal, selected', 'Spot 2,Clone']);
    expect(rows[0]?.querySelector('section')?.hasAttribute('data-selected')).toBe(true);
    expect(rows[1]?.querySelector('section')?.hasAttribute('data-selected')).toBe(false);
    expect(host.querySelector('[role="radio"]')).toBeNull();
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Delete Spot 2"]')?.click());
    expect(onDelete).toHaveBeenCalledWith('b2');
    const heading = host.querySelector<HTMLButtonElement>('[data-spot-id="a1"]');
    act(() => heading?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })));
    expect(onDelete).toHaveBeenLastCalledWith('a1');
    act(() => heading?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it('unfolds a row to its spot’s form, selecting it; a change there is one step and carries to the next spot', () => {
    const onCommit = vi.fn();
    const onSelect = vi.fn();
    const onSettingsChange = vi.fn();
    const host = mount({ recipe: withSpots('a1', 'b2'), onCommit, onSelect, onSettingsChange });
    const unfold = host.querySelector<HTMLButtonElement>('[data-spot-id="b2"]');
    expect(unfold?.getAttribute('aria-expanded')).toBe('false');
    act(() => unfold?.click());
    expect(onSelect).toHaveBeenCalledWith('b2');
    const form = host.querySelector('[role="group"][aria-label="Spot 2"]');
    expect(form).not.toBeNull();
    act(() => radio(host, 'Heal').click());
    expect(onCommit).toHaveBeenCalledWith('b2', expect.objectContaining({ mode: 'heal' }), 'Spot 2: heal');
    expect(onSettingsChange).toHaveBeenCalledWith({ ...DEFAULT_SPOT_SETTINGS, mode: 'heal' }, false);
    for (const name of ['Size', 'Feather', 'Opacity']) expect(form?.textContent, name).toContain(name);
    // The spot and its source move by dragging on the photo: no place fields.
    for (const name of ['Across', 'Source down']) expect(form?.textContent, name).not.toContain(name);
    // Any number unfold at once.
    act(() => host.querySelector<HTMLButtonElement>('[data-spot-id="a1"]')?.click());
    expect(host.querySelectorAll('[role="group"][aria-label^="Spot "]')).toHaveLength(2);
  });

  it('folding the selected row selects none, as folding a mask does', () => {
    const onSelect = vi.fn();
    const host = mount({ recipe: withSpots('a1'), selectedId: 'a1', onSelect });
    const heading = host.querySelector<HTMLButtonElement>('[data-spot-id="a1"]');
    act(() => heading?.click());
    expect(onSelect).not.toHaveBeenCalled();
    act(() => heading?.click());
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it('keeps Delete in a form field to the field', () => {
    const onDelete = vi.fn();
    const host = mount({ recipe: withSpots('a1'), onDelete });
    act(() => host.querySelector<HTMLButtonElement>('[data-spot-id="a1"]')?.click());
    const field = host.querySelector<HTMLElement>('[data-spot-settings] input, [data-spot-settings] [role="radio"]');
    act(() => field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })));
    expect(onDelete).not.toHaveBeenCalled();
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
