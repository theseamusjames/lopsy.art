// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { usePhotoTask, type StillCurrent } from './use-photo-task';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

let begin: (() => StillCurrent) | null = null;

function View({ photoKey }: { photoKey: string }) {
  begin = usePhotoTask(photoKey);
  return null;
}

function render(photoKey: string): void {
  if (!root) {
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  }
  act(() => root?.render(<View photoKey={photoKey} />));
}

describe('usePhotoTask', () => {
  it('keeps a result while its photo is on show', () => {
    render('a');
    const isCurrent = begin!();
    render('a');
    expect(isCurrent()).toBe(true);
  });

  it('drops a result once another photo is on show, even if it comes back', () => {
    render('a');
    const isCurrent = begin!();
    render('b');
    expect(isCurrent()).toBe(false);
    const forB = begin!();
    expect(forB()).toBe(true);
    render('a');
    expect(forB()).toBe(false);
    expect(isCurrent()).toBe(false);
  });

  it('drops a result once the view has gone', () => {
    render('a');
    const isCurrent = begin!();
    act(() => root?.unmount());
    root = null;
    expect(isCurrent()).toBe(false);
  });
});
