// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RecipeValues } from '@lopsy/photos-core/library/recipe';
import { recipeOf } from '@lopsy/photos-core/test-support/recipe';
import { WhiteBalanceMenu } from './WhiteBalanceMenu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

function mount(mode: 'asShot' | 'custom', temperature: number, onCommit: (changes: RecipeValues, label: string) => void = () => {}): HTMLSelectElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const recipe = recipeOf({ whiteBalance: { mode, temperature, tint: 0 } });
  act(() =>
    root?.render(
      <WhiteBalanceMenu recipe={recipe} auto={null} presets={[]} isDisabled={false} onCommit={onCommit} isPicking={false} onTogglePicker={() => {}} />,
    ),
  );
  return host.querySelector<HTMLSelectElement>('select[aria-label="White balance mode"]')!;
}

function options(select: HTMLSelectElement): Array<[string, string, boolean]> {
  return [...select.options].map((o) => [o.value, o.textContent ?? '', o.disabled]);
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

// The menu half of e2e/white-balance.spec.ts's mode test; a slider turning the
// mode to Custom and the history labels are in ../edit-controls.test.ts and
// white-balance-mode.test.ts.
describe('WhiteBalanceMenu', () => {
  it('the mode menu shows As shot, then Custom, and As shot puts it back as one step', () => {
    const asShot = mount('asShot', 0);
    expect(asShot.value).toBe('asShot');
    // Custom is listed but can only be reached with the sliders.
    expect(options(asShot)).toEqual([['asShot', 'As shot', false], ['custom', 'Custom', true]]);
    act(() => root?.unmount());

    const onCommit = vi.fn();
    const custom = mount('custom', 40, onCommit);
    expect(custom.value).toBe('custom');
    expect(options(custom)).toEqual([['asShot', 'As shot', false], ['custom', 'Custom', false]]);

    act(() => {
      custom.value = 'asShot';
      custom.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(
      { 'whiteBalance.mode': 'asShot', 'whiteBalance.temperature': 0, 'whiteBalance.tint': 0 },
      'White balance: As shot',
    );
  });
});
