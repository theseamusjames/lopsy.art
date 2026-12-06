// @vitest-environment jsdom
import '../../test/canvas-mock';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Root } from 'react-dom/client';

type Modules = [
  typeof import('react'),
  typeof import('react-dom/client'),
  typeof import('../../app/editor-store'),
  typeof import('../../commands/registry'),
  typeof import('./PathsPanel'),
];
let mods: Modules;
let root: Root | null = null;
let container: HTMLElement;

beforeAll(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mods = await Promise.all([
    import('react'),
    import('react-dom/client'),
    import('../../app/editor-store'),
    import('../../commands/registry'),
    import('./PathsPanel'),
  ]);
  await import('../../commands/path/path');
}, 60_000);

afterEach(() => {
  mods[0].act(() => root?.unmount());
  root = null;
  container?.remove();
});

function rows(): string[] {
  return [...container.querySelectorAll('[role="listbox"][aria-label="Paths"] [role="option"]')].map((row) => row.textContent ?? '');
}

describe('PathsPanel', () => {
  // The panel half of e2e/api/path-guide.spec.ts's "path.rename renames with
  // "Rename Path"": the command itself is in src/commands/path/path.test.ts.
  it('lists the paths by name, and a path.rename shows at once', async () => {
    const [{ act, createElement }, { createRoot }, { useEditorStore }, { runCommand }, { PathsPanel }] = mods;
    useEditorStore.getState().createDocument(200, 150, false);
    useEditorStore.setState({ paths: [], selectedPathId: null });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root!.render(createElement(PathsPanel)));
    expect(rows()).toEqual([]);

    let id = '';
    await act(async () => {
      ({ id } = (await runCommand('path.add', { anchors: [{ point: { x: 10, y: 10 } }, { point: { x: 90, y: 60 } }] })) as { id: string });
    });
    expect(rows()).toEqual(['Path 1']);
    await act(async () => {
      await runCommand('path.rename', { path: id, name: 'Outline' });
    });
    expect(rows()).toEqual(['Outline']);
    expect(useEditorStore.getState().undoStack.map((e) => e.label)).toEqual(['Add Path', 'Rename Path']);
  });
});
