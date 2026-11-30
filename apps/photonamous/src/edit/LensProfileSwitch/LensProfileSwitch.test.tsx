// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LensProfileSwitch, type LensProfileSwitchProps } from './LensProfileSwitch';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

function mount(props: Partial<LensProfileSwitchProps>): { host: HTMLElement; box: HTMLInputElement; onChange: ReturnType<typeof vi.fn> } {
  const onChange = vi.fn();
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<LensProfileSwitch isOn corrects={{ distortion: true, fringes: true, falloff: false }} isDisabled={false} onChange={onChange} {...props} />));
  const box = host.querySelector<HTMLInputElement>('input[type="checkbox"]');
  if (!box) throw new Error('no checkbox');
  return { host, box, onChange };
}

function description(box: HTMLInputElement): string {
  return (box.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
}

describe('LensProfileSwitch', () => {
  it('is a named checkbox, described by what the data corrects, that turns the data off and on', () => {
    const { box, onChange } = mount({});
    expect(box.labels?.[0]?.textContent).toBe('Use the photo’s lens data');
    expect(box.checked).toBe(true);
    expect(box.hasAttribute('aria-disabled')).toBe(false);
    expect(description(box)).toBe('Corrects distortion and colour fringes.');
    act(() => box.click());
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('shows a photo without lens data off and unavailable, says why, and changes nothing', () => {
    const { box, onChange } = mount({ corrects: null });
    expect(box.checked).toBe(false);
    expect(box.getAttribute('aria-disabled')).toBe('true');
    // Still reachable, so the reason is heard.
    expect(box.disabled).toBe(false);
    expect(description(box)).toBe('This photo carries no lens data.');
    act(() => box.click());
    expect(onChange).not.toHaveBeenCalled();
    expect(box.checked).toBe(false);
  });

  it('shows the recipe’s value without a line while the photo is not read, disabled with the section', () => {
    const { host, box } = mount({ corrects: undefined, isOn: false, isDisabled: true });
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(true);
    expect(box.hasAttribute('aria-describedby')).toBe(false);
    expect(host.querySelector('p')).toBeNull();
  });
});
