// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useMediaQuery } from './use-media-query';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

function Probe({ query }: { readonly query: string }) {
  return <p>{useMediaQuery(query) ? 'yes' : 'no'}</p>;
}

/** A `matchMedia` whose answer the test changes. */
function fakeMatchMedia(initial: boolean) {
  let matches = initial;
  const listeners = new Set<() => void>();
  const asked: string[] = [];
  vi.stubGlobal('matchMedia', (query: string) => {
    asked.push(query);
    return {
      get matches() {
        return matches;
      },
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    };
  });
  return {
    asked,
    listeners,
    set(next: boolean) {
      matches = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

function mount(query: string): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<Probe query={query} />));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('useMediaQuery', () => {
  it('answers for the query it is given, and follows the window', () => {
    const media = fakeMatchMedia(false);
    const host = mount('(max-width: 760px)');
    expect(media.asked).toContain('(max-width: 760px)');
    expect(host.textContent).toBe('no');
    act(() => media.set(true));
    expect(host.textContent).toBe('yes');
  });

  it('stops listening when it goes', () => {
    const media = fakeMatchMedia(true);
    mount('(max-width: 760px)');
    expect(media.listeners.size).toBe(1);
    act(() => root?.unmount());
    root = null;
    expect(media.listeners.size).toBe(0);
  });

  it('is false where the browser has no matchMedia', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(mount('(max-width: 760px)').textContent).toBe('no');
  });
});
