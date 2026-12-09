// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeLayer, openLayer } from '@lopsy/ui/a11y/layers';
import { bindShortcuts } from './dispatcher';
import type { ShortcutContext } from './registry';

function press(key: string, on: EventTarget = document.body, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  on.dispatchEvent(event);
  return event;
}

const unbind: Array<() => void> = [];
afterEach(() => {
  for (const off of unbind.splice(0)) off();
  document.body.innerHTML = '';
});

describe('the shortcut dispatcher', () => {
  it('runs the command of the view in front and prevents the key', () => {
    const library = vi.fn();
    const edit = vi.fn();
    let editing: ShortcutContext | null = null;
    unbind.push(bindShortcuts(() => 'grid', library));
    unbind.push(bindShortcuts(() => editing, edit));

    const pressed = press('r');
    expect(library).toHaveBeenCalledWith('label-red', pressed);
    expect(pressed.defaultPrevented).toBe(true);

    editing = 'edit';
    press('r');
    expect(edit).toHaveBeenCalledWith('crop', expect.anything());
    expect(library).toHaveBeenCalledTimes(1);
  });

  it('leaves a key its command did not take', () => {
    unbind.push(bindShortcuts(() => 'edit', () => false));
    expect(press('ArrowLeft').defaultPrevented).toBe(false);
  });

  it('leaves typing, a control’s own keys and a key already answered', () => {
    const run = vi.fn();
    unbind.push(bindShortcuts(() => 'grid', run));
    const field = document.body.appendChild(document.createElement('input'));
    const slider = document.body.appendChild(Object.assign(document.createElement('input'), { type: 'range' }));
    const button = document.body.appendChild(document.createElement('button'));
    press('r', field);
    press('ArrowRight', slider);
    press('Enter', button);
    const answered = new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true });
    answered.preventDefault();
    document.body.dispatchEvent(answered);
    expect(run).not.toHaveBeenCalled();

    press('x', slider);
    expect(run).toHaveBeenCalledWith('set-aside', expect.anything());
  });

  it('runs nothing while a modal is open, and Escape only when no layer took it', () => {
    const run = vi.fn();
    unbind.push(bindShortcuts(() => 'single', run));
    const dialog = openLayer(true);
    press('x');
    expect(run).not.toHaveBeenCalled();
    closeLayer(dialog);

    const close = vi.fn();
    const tool = openLayer(false, () => ({ root: null, onEscape: close }));
    press('Escape');
    expect(close).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
    closeLayer(tool);

    press('Escape');
    expect(run).toHaveBeenCalledWith('back', expect.anything());
  });

  it('runs a held key’s repeats only for a command that repeats (#2010)', () => {
    const run = vi.fn();
    unbind.push(bindShortcuts(() => 'edit', run));

    press('m');
    const repeat = press('m', document.body, { repeat: true });
    press('m', document.body, { repeat: true });
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith('linear-mask', expect.anything());
    // The repeat is still the shortcut's key: nothing else acts on it.
    expect(repeat.defaultPrevented).toBe(true);

    run.mockClear();
    press('z', document.body, { metaKey: true });
    press('z', document.body, { metaKey: true, repeat: true });
    press(']');
    press(']', document.body, { repeat: true });
    expect(run.mock.calls.map(([command]) => command)).toEqual(['undo', 'undo', 'brush-larger', 'brush-larger']);

    // An arrow opens one photo a press in the Edit view.
    run.mockClear();
    press('ArrowRight');
    press('ArrowRight', document.body, { repeat: true });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('lets a held arrow move on through the library, and not flip a mark', () => {
    const run = vi.fn();
    unbind.push(bindShortcuts(() => 'grid', run));
    press('ArrowRight');
    press('ArrowRight', document.body, { repeat: true });
    press('ArrowDown', document.body, { repeat: true });
    press('x');
    press('x', document.body, { repeat: true });
    press('r', document.body, { repeat: true });
    expect(run.mock.calls.map(([command]) => command)).toEqual(['move-right', 'move-right', 'move-down', 'set-aside']);
  });

  it('listens only while a view is bound', () => {
    const run = vi.fn();
    const off = bindShortcuts(() => 'grid', run);
    off();
    press('x');
    expect(run).not.toHaveBeenCalled();
  });
});
