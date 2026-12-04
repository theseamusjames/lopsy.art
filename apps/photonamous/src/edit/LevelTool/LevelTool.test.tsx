// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bindShortcuts } from '../../shortcuts/dispatcher';
import { LevelTool } from './LevelTool';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
const unbind: Array<() => void> = [];

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  for (const off of unbind.splice(0)) off();
  document.body.innerHTML = '';
});

function escape(on: Element): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  act(() => {
    on.dispatchEvent(event);
  });
  return event;
}

describe('LevelTool', () => {
  it('cancels on Escape before the Edit view goes back, but not on one typed in a value field', () => {
    const back = vi.fn();
    unbind.push(bindShortcuts(() => 'edit', (command) => (command === 'back' ? back() : false)));
    const angle = document.body.appendChild(document.createElement('input'));
    const slider = document.body.appendChild(Object.assign(document.createElement('input'), { type: 'range' }));
    const host = document.body.appendChild(document.createElement('div'));
    const onCancel = vi.fn();
    root = createRoot(host);
    act(() => root?.render(<LevelTool onLine={() => undefined} onCancel={onCancel} />));

    escape(angle);
    expect(onCancel).not.toHaveBeenCalled();
    expect(back).not.toHaveBeenCalled();

    escape(slider);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(back).not.toHaveBeenCalled();

    act(() => root?.render(null));
    escape(slider);
    expect(back).toHaveBeenCalledTimes(1);
  });
});
