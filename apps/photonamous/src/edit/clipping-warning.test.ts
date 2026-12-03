import { describe, expect, it } from 'vitest';
import { matchShortcut, type KeyInput } from '../shortcuts/registry';
import { useClippingWarning } from './clipping-warning';

const key = (k: string, extra: Partial<KeyInput> = {}): KeyInput => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...extra,
});

describe('clipping warning', () => {
  it('toggles each side, and J turns both on, then both off', () => {
    const store = useClippingWarning.getState();
    store.reset();
    store.toggle('highlights');
    expect(useClippingWarning.getState()).toMatchObject({ shadows: false, highlights: true });
    useClippingWarning.getState().toggleBoth();
    expect(useClippingWarning.getState()).toMatchObject({ shadows: true, highlights: true });
    useClippingWarning.getState().toggleBoth();
    expect(useClippingWarning.getState()).toMatchObject({ shadows: false, highlights: false });
  });

  it('is the Edit view’s bare J', () => {
    expect(matchShortcut(key('j'), 'edit')).toBe('clipping');
    expect(matchShortcut(key('J', { shiftKey: false }), 'edit')).toBe('clipping');
    expect(matchShortcut(key('j', { metaKey: true }), 'edit')).toBeNull();
    expect(matchShortcut(key('j'), 'grid')).toBeNull();
  });
});
