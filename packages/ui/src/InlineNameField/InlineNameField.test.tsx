// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InlineNameField, type InlineNameFieldProps } from './InlineNameField';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let onCommit = vi.fn();
let onCancel = vi.fn();

beforeEach(() => {
  onCommit = vi.fn();
  onCancel = vi.fn();
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

function mount(props: Partial<InlineNameFieldProps> = {}): HTMLInputElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<InlineNameField initial="Beach" label="Album name" onCommit={onCommit} onCancel={onCancel} {...props} />));
  const input = host.querySelector('input');
  if (!input) throw new Error('no field');
  return input;
}

function type(input: HTMLInputElement, text: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setValue?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function key(input: HTMLInputElement, name: string): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
  act(() => {
    input.dispatchEvent(e);
  });
  return e;
}

describe('InlineNameField', () => {
  it('takes focus, and keeps a new name, trimmed, on Enter', () => {
    const input = mount();
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('aria-label')).toBe('Album name');
    type(input, '  Coast  ');
    const e = key(input, 'Enter');
    expect(e.defaultPrevented).toBe(true);
    expect(onCommit).toHaveBeenCalledWith('Coast', true);
  });

  it('keeps a new name when focus leaves, and ends only once', () => {
    const input = mount();
    type(input, 'Coast');
    key(input, 'Enter');
    act(() => input.blur());
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('commits on blur, not from the keyboard', () => {
    const input = mount();
    type(input, 'Coast');
    act(() => input.blur());
    expect(onCommit).toHaveBeenCalledWith('Coast', false);
  });

  it('keeps the old name on Escape and goes no further', () => {
    const outer = vi.fn();
    document.addEventListener('keydown', outer);
    const input = mount();
    type(input, 'Coast');
    key(input, 'Escape');
    document.removeEventListener('keydown', outer);
    expect(onCancel).toHaveBeenCalledWith(true);
    expect(onCommit).not.toHaveBeenCalled();
    expect(outer).not.toHaveBeenCalled();
  });

  it('changes nothing for the same name or an empty one, unless empty is allowed', () => {
    let input = mount();
    type(input, ' Beach ');
    key(input, 'Enter');
    expect(onCancel).toHaveBeenCalledTimes(1);
    act(() => root?.unmount());
    input = mount();
    type(input, '   ');
    key(input, 'Enter');
    expect(onCancel).toHaveBeenCalledTimes(2);
    act(() => root?.unmount());
    input = mount({ isEmptyAllowed: true });
    type(input, '');
    key(input, 'Enter');
    expect(onCommit).toHaveBeenCalledWith('', true);
  });
});
