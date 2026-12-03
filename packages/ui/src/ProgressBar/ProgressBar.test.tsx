// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { ProgressBar, progressPercent } from './ProgressBar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('progressPercent', () => {
  it('is a whole percent between 0 and 100', () => {
    expect(progressPercent(0)).toBe(0);
    expect(progressPercent(0.426)).toBe(43);
    expect(progressPercent(1)).toBe(100);
    expect(progressPercent(-0.2)).toBe(0);
    expect(progressPercent(1.5)).toBe(100);
  });

  it('is null when how far is not known', () => {
    expect(progressPercent(null)).toBeNull();
    expect(progressPercent(Number.NaN)).toBeNull();
  });
});

let root: Root | null = null;

function render(fraction: number | null): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<ProgressBar fraction={fraction} label="Loading" />));
  const bar = host.querySelector<HTMLElement>('[role="progressbar"]');
  if (!bar) throw new Error('no progress bar');
  return bar;
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

describe('ProgressBar', () => {
  it('says how far it has got, and scales its fill to match', () => {
    const bar = render(0.25);
    expect(bar.getAttribute('aria-label')).toBe('Loading');
    expect(bar.getAttribute('aria-valuenow')).toBe('25');
    expect(bar.hasAttribute('data-indeterminate')).toBe(false);
    expect(bar.style.getPropertyValue('--progress-scale')).toBe('0.25');
  });

  it('has no value and is marked indeterminate while how far is not known', () => {
    const bar = render(null);
    expect(bar.hasAttribute('aria-valuenow')).toBe(false);
    expect(bar.hasAttribute('data-indeterminate')).toBe(true);
  });
});
