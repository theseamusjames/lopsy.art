// @vitest-environment jsdom
import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CardDots } from './CardDots';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

function Demo({ names }: { readonly names: readonly string[] }) {
  const row = useRef<HTMLDivElement>(null);
  return (
    <>
      <div ref={row} data-testid="row">
        {names.map((name, i) => (i === 0 ? <div key={name} data-card-name={name} /> : <section key={name} aria-label={name} />))}
        <p>Not a card: it has no name.</p>
      </div>
      <CardDots scroller={row} label="Edit sections" />
    </>
  );
}

function mount(names: readonly string[]): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<Demo names={names} />));
  return host;
}

const dots = (host: HTMLElement) => [...host.querySelectorAll<HTMLButtonElement>('[role="group"] button')];

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('CardDots', () => {
  it('has a dot for each named card, named for it, and marks the one in view', () => {
    const host = mount(['Histogram', 'Tone', 'Color']);
    expect(host.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe('Edit sections');
    expect(dots(host).map((d) => d.getAttribute('aria-label'))).toEqual(['Histogram', 'Tone', 'Color']);
    expect(dots(host).map((d) => d.getAttribute('aria-current'))).toEqual(['true', null, null]);
  });

  it('is not there for a single card: there is nothing out of view', () => {
    expect(dots(mount(['Mask']))).toEqual([]);
  });

  it('follows the cards as they come and go', async () => {
    const host = mount(['Histogram', 'Tone']);
    await act(async () => {
      root?.render(<Demo names={['Histogram', 'Tone', 'Color', 'Finish']} />);
      // The observer reports after the change.
      await Promise.resolve();
    });
    expect(dots(host)).toHaveLength(4);
  });

  it('a press on a dot scrolls the row to its card, and nothing else', () => {
    const host = mount(['Histogram', 'Tone', 'Color']);
    const row = host.querySelector<HTMLElement>('[data-testid="row"]');
    if (!row) throw new Error('no row');
    const scrollTo = vi.fn();
    row.scrollTo = scrollTo;
    const into = vi.fn();
    Element.prototype.scrollIntoView = into;
    act(() => dots(host)[2]?.click());
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(into).not.toHaveBeenCalled();
  });
});
