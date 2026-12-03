// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Filmstrip, type FilmstripItem } from './Filmstrip';
import { OVERSCAN } from './strip-span';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

function mount(ui: React.ReactNode): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(ui));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

const items: FilmstripItem[] = Array.from({ length: 20_000 }, (_, i) => ({ id: `p${i}`, label: `Photo ${i}`, thumbnail: null }));

describe('Filmstrip', () => {
  it('puts only the items around the open photo in the page, marked by their place in the strip', () => {
    const host = mount(<Filmstrip items={items} currentId="p5000" onOpen={() => {}} />);
    const buttons = host.querySelectorAll('button');
    expect(buttons.length).toBe(2 * OVERSCAN + 1);
    expect(buttons[0]?.title).toBe(`Photo ${5000 - OVERSCAN}`);
    const current = host.querySelector('[aria-current="true"]');
    expect(current?.getAttribute('title')).toBe('Photo 5000');
    expect(current?.closest('li')?.getAttribute('aria-posinset')).toBe('5001');
    expect(current?.closest('li')?.getAttribute('aria-setsize')).toBe('20000');
    // A spacer either side stands in for the rest, hidden from assistive technology.
    expect(host.querySelectorAll('li[aria-hidden]').length).toBe(2);
  });

  it('brings the window to a photo opened outside it', () => {
    const onOpen = vi.fn();
    const host = mount(<Filmstrip items={items} currentId="p10" onOpen={onOpen} />);
    expect(host.querySelector('button[title="Photo 900"]')).toBeNull();
    act(() => root?.render(<Filmstrip items={items} currentId="p900" onOpen={onOpen} />));
    expect(host.querySelector('[aria-current="true"]')?.getAttribute('title')).toBe('Photo 900');
    act(() => host.querySelector<HTMLButtonElement>('button[title="Photo 905"]')?.click());
    expect(onOpen).toHaveBeenCalledWith('p905');
  });

  it('shows a short strip whole', () => {
    const host = mount(<Filmstrip items={items.slice(0, 12)} currentId="p3" onOpen={() => {}} />);
    expect(host.querySelectorAll('button').length).toBe(12);
    expect(host.querySelectorAll('li[aria-hidden]').length).toBe(0);
  });
});
