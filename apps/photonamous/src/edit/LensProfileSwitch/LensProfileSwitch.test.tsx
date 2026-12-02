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
  act(() => root?.render(<LensProfileSwitch state="on" corrects={{ distortion: true, fringes: true, falloff: false }} isDisabled={false} onChange={onChange} {...props} />));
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

  it('shows part of the data in use as mixed, says what the camera had on, and turns all of it on at a press', () => {
    const { box, onChange } = mount({ state: 'part', cameraHad: { distortion: false, fringes: true, falloff: false } });
    expect([box.checked, box.indeterminate]).toEqual([false, true]);
    expect(description(box)).toBe('Corrects distortion and colour fringes. Only colour fringes are in use, as the camera had it.');
    act(() => box.click());
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('is not mixed once all or none of the data is in use, and says when the camera had it all off', () => {
    const nothing = { distortion: false, fringes: false, falloff: false };
    const off = mount({ state: 'off', cameraHad: nothing });
    expect([off.box.checked, off.box.indeterminate]).toEqual([false, false]);
    expect(description(off.box)).toBe('Corrects distortion and colour fringes. Not in use, as the camera had it.');
    act(() => off.box.click());
    expect(off.onChange).toHaveBeenCalledWith(true);
    act(() => root?.unmount());
    // Set by hand: the line is only what the data corrects.
    const set = mount({ state: 'off', cameraHad: null });
    expect(description(set.box)).toBe('Corrects distortion and colour fringes.');
  });

  it('shows a photo without lens data off and unavailable, says why, and changes nothing', () => {
    const { box, onChange } = mount({ corrects: null, state: 'part' });
    expect([box.checked, box.indeterminate]).toEqual([false, false]);
    expect(box.getAttribute('aria-disabled')).toBe('true');
    // Still reachable, so the reason is heard.
    expect(box.disabled).toBe(false);
    expect(description(box)).toBe('This photo carries no lens data.');
    act(() => box.click());
    expect(onChange).not.toHaveBeenCalled();
    expect(box.checked).toBe(false);
  });

  it('shows the recipe’s value without a line while the photo is not read, disabled with the section', () => {
    const { host, box } = mount({ corrects: undefined, state: 'off', isDisabled: true });
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(true);
    expect(box.hasAttribute('aria-describedby')).toBe(false);
    expect(host.querySelector('p')).toBeNull();
  });
});
