// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { usePhotoState, type PhotoStateUpdate } from './use-photo-state';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
const seen: number[] = [];
let set: ((next: PhotoStateUpdate<number>) => void) | null = null;

function Probe({ photoKey }: { photoKey: string }) {
  const [value, setValue] = usePhotoState(photoKey, 0);
  seen.push(value);
  set = setValue;
  return null;
}

function render(photoKey: string): void {
  root ??= createRoot(document.createElement('div'));
  act(() => root?.render(<Probe photoKey={photoKey} />));
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  seen.length = 0;
});

describe('usePhotoState', () => {
  it('reads the initial value for another photo from its first render', () => {
    render('a');
    act(() => set!(5));
    seen.length = 0;
    render('b');
    expect(seen).toEqual([0]);
  });

  it('applies an update to the photo on show, from its own initial value', () => {
    render('a');
    act(() => set!((n) => n + 2));
    render('b');
    act(() => set!((n) => n + 1));
    expect(seen.at(-1)).toBe(1);
    render('a');
    expect(seen.at(-1)).toBe(0);
  });
});
