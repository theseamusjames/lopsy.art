// @vitest-environment jsdom
import '../../test/canvas-mock';
import { describe, it, expect, beforeEach, vi } from 'vitest';

if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = (query: string): MediaQueryList => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
}

vi.mock('../../engine-wasm/engine-state', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../engine-wasm/engine-state')>();
  return { ...actual, getEngine: () => null };
});

const { useEditorStore } = await import('../editor-store');

function get() {
  return useEditorStore.getState();
}

describe('the "New Document" baseline row does not mark the document dirty (#2005)', () => {
  beforeEach(() => {
    get().createDocument(400, 300, true);
  });

  it('a created document is clean after its baseline row is pushed', () => {
    expect(get().isDirty).toBe(false);
    get().pushBaselineHistory();
    expect(get().undoStack.map((s) => s.label)).toEqual(['New Document']);
    expect(get().isDirty).toBe(false);
  });

  it('the first edit after the baseline still marks it dirty', () => {
    get().pushBaselineHistory();
    get().pushHistory('Fill');
    expect(get().isDirty).toBe(true);
  });

  it('keeps a document that was already dirty dirty', () => {
    useEditorStore.setState({ isDirty: true });
    get().pushBaselineHistory();
    expect(get().isDirty).toBe(true);
  });
});
