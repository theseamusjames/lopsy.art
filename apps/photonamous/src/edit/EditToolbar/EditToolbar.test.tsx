// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditToolbar, type EditTool, type EditToolbarAction } from './EditToolbar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

function mountAction(action: EditToolbarAction): HTMLButtonElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<EditToolbar blocks={[]} activeId={null} onSelect={() => undefined} actions={[action]} />));
  const button = host.querySelector('button');
  if (!button) throw new Error('no button');
  return button;
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

const REASON = 'This photo is 17504 × 3440 pixels, larger than Lopsy can open on this device (16382 on a side).';
const lopsy = (extra: Partial<EditToolbarAction>, onClick = vi.fn()): EditToolbarAction => ({
  id: 'lopsy',
  label: 'Edit in Lopsy',
  title: 'Edit in Lopsy, with layers, painting and text',
  icon: null,
  onClick,
  ...extra,
});

describe('EditToolbar actions', () => {
  it('run when pressed, titled by their title', () => {
    const onClick = vi.fn();
    const button = mountAction(lopsy({}, onClick));
    expect(button.title).toBe('Edit in Lopsy, with layers, painting and text');
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    act(() => button.click());
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('when unavailable, say why in the tooltip and description, stay focusable and do nothing', () => {
    const onClick = vi.fn();
    const button = mountAction(lopsy({ unavailable: REASON }, onClick));
    expect(button.getAttribute('aria-label')).toBe('Edit in Lopsy');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.disabled).toBe(false);
    expect(button.title).toBe(REASON);
    expect(document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent).toBe(REASON);
    button.focus();
    expect(document.activeElement).toBe(button);
    act(() => button.click());
    expect(onClick).not.toHaveBeenCalled();
  });

  it('when unavailable, tell onUnavailablePress of a press, and not onClick', () => {
    const onClick = vi.fn();
    const onUnavailablePress = vi.fn();
    const button = mountAction(lopsy({ unavailable: REASON, onUnavailablePress }, onClick));
    act(() => button.click());
    expect(onUnavailablePress).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });
});

function mountRail(blocks: readonly (readonly EditTool[])[], activeId: string | null, onSelect = vi.fn(), isHidden = false, onToggle = vi.fn()): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<EditToolbar blocks={blocks} activeId={activeId} onSelect={onSelect} column={{ isHidden, onToggle }} />));
  return host;
}

const light: EditTool = { id: 'light', label: 'Light', title: 'Light: Tone, Curves, Local contrast', icon: null };
const finish: EditTool = { id: 'finish', label: 'Finish', title: 'Finish: Vignette, Grain', icon: null, isInUse: true };
const mask: EditTool = { id: 'mask', label: 'Mask', icon: null };

describe('EditToolbar, the rail', () => {
  it('names each button, its view pressed while shown, and one in use says so with a dot', () => {
    const onSelect = vi.fn();
    const host = mountRail([[light, finish], [mask]], 'light', onSelect);
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('button[data-tool]')];
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Light', 'Finish, in use', 'Mask', 'Hide the right column']);
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', null]);
    expect(buttons[0]?.title).toBe('Light: Tone, Curves, Local contrast');
    expect(buttons[1]?.querySelector('[aria-hidden="true"]:not(svg)')).not.toBeNull();
    expect(buttons.every((b) => b.textContent === '')).toBe(true);
    // A rule between the blocks.
    expect(host.querySelectorAll('[role="toolbar"] > div')).toHaveLength(2);
    act(() => buttons[1]?.click());
    expect(onSelect).toHaveBeenCalledWith('finish');
  });

  it('has Hide at its foot, and Show once the column is hidden, with nothing pressed', () => {
    const onToggle = vi.fn();
    const host = mountRail([[light]], null, vi.fn(), true, onToggle);
    const show = host.querySelector<HTMLButtonElement>('button[data-tool="column"]');
    expect(show?.getAttribute('aria-label')).toBe('Show the right column');
    expect(show?.title).toBe('Show the histogram and tools (P)');
    expect(host.querySelector('[aria-pressed="true"]')).toBeNull();
    act(() => show?.click());
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});
