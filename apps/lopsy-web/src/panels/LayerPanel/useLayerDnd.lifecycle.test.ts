// @vitest-environment jsdom
import '../../test/canvas-mock';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLayerDnd } from './useLayerDnd';
import { buildFlatDisplayList } from '../../layers/group-utils';
import { createGroupLayer, createRasterLayer } from '../../layers/layer-model';
import type { LayerDropTarget } from '../../app/store/actions/drop-layer';
import type { Layer } from '../../types';
import styles from './LayerPanel.module.css';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The drag's lifecycle (#1999): a drag ends exactly once, on its own
// pointer's release, and leaves nothing behind that could steer a later
// drag. The panel's slot logic itself is covered in useLayerDnd.test.ts.

const ROW_PX = 36;
const LIST_BOTTOM = 400;

const background = createRasterLayer({ name: 'Background', width: 10, height: 10 });
const water = createRasterLayer({ name: 'Harbor Water', width: 10, height: 10 });
const hull = createRasterLayer({ name: 'Hull', width: 10, height: 10 });
const pier = { ...createGroupLayer({ name: 'Pier', children: [] }), collapsed: false } as Layer;
const freighter = { ...createGroupLayer({ name: 'Freighter', children: [hull.id] }), collapsed: true } as Layer;
const root = { ...createGroupLayer({ name: 'Project', children: [background.id, water.id, pier.id, freighter.id] }), collapsed: false } as Layer;
const layers: Layer[] = [background, water, pier, hull, freighter, root];
const layerOrder = layers.map((l) => l.id);
// Rows top→bottom: Project, Freighter, Pier, Harbor Water, Background.
const displayList = buildFlatDisplayList(layers, layerOrder);
const PIER_ROW = displayList.findIndex((e) => e.layer.id === pier.id);

let host: HTMLElement;
let reactRoot: Root | null = null;
let dropped: Array<{ id: string; target: LayerDropTarget }> = [];

function Harness() {
  const { listRef, handleGripDown, dropGap } = useLayerDnd({
    displayList,
    layers,
    layerOrder,
    onDropLayer: (id, target) => dropped.push({ id, target }),
  });
  return createElement(
    'div',
    { ref: listRef, 'data-testid': 'list', 'data-drop-gap': dropGap ?? '' },
    displayList.map(({ layer }, i) => createElement(
      'div',
      { key: layer.id, className: styles.itemWrapper, 'data-row': i },
      createElement('span', { 'data-grip': i, onPointerDown: (e: React.PointerEvent) => handleGripDown(e, i) }),
    )),
  );
}

function pointer(type: string, y: number, pointerId = 1): MouseEvent {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 20, clientY: y });
  Object.defineProperty(ev, 'pointerId', { value: pointerId });
  return ev;
}

function grip(row: number): Element {
  return host.querySelector(`[data-grip="${row}"]`)!;
}

function press(row: number): void {
  act(() => { grip(row).dispatchEvent(pointer('pointerdown', row * ROW_PX + ROW_PX / 2)); });
}

function moveTo(y: number, pointerId = 1): void {
  act(() => { document.body.dispatchEvent(pointer('pointermove', y, pointerId)); });
}

function release(y: number, at: EventTarget = document.body, pointerId = 1): void {
  act(() => { at.dispatchEvent(pointer('pointerup', y, pointerId)); });
}

function dropGapShown(): string {
  return host.querySelector('[data-testid="list"]')!.getAttribute('data-drop-gap') ?? '';
}

/** Just inside the top of the first row under Project. */
const TOP_OF_FIRST_CHILD = ROW_PX + 4;
/** Below every row: the gap under Background. */
const BELOW_ALL_ROWS = LIST_BOTTOM - 10;

beforeEach(() => {
  dropped = [];
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const row = this.getAttribute('data-row');
    const top = row === null ? 0 : Number(row) * ROW_PX;
    const height = row === null ? LIST_BOTTOM : ROW_PX;
    return { top, bottom: top + height, left: 0, right: 200, width: 200, height, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  });
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0);
  host = document.createElement('div');
  document.body.append(host);
  reactRoot = createRoot(host);
  act(() => reactRoot?.render(createElement(Harness)));
});

afterEach(() => {
  act(() => reactRoot?.unmount());
  reactRoot = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('Layers panel drag lifecycle (#1999)', () => {
  it('drops the group at the top of Project when released over the first row', () => {
    press(PIER_ROW);
    moveTo(TOP_OF_FIRST_CHILD);
    expect(dropGapShown()).toBe('1');
    release(TOP_OF_FIRST_CHILD);
    expect(dropped).toEqual([{ id: pier.id, target: { parentId: root.id, belowId: null } }]);
    expect(dropGapShown()).toBe('');
  });

  it('a release over an element that stops its propagation still ends the drag', () => {
    const swallower = document.createElement('div');
    swallower.addEventListener('pointerup', (e) => e.stopPropagation());
    document.body.append(swallower);
    press(PIER_ROW);
    moveTo(TOP_OF_FIRST_CHILD);
    release(TOP_OF_FIRST_CHILD, swallower);
    expect(dropped).toHaveLength(1);

    // Nothing of that drag is left listening.
    moveTo(BELOW_ALL_ROWS);
    release(BELOW_ALL_ROWS);
    expect(dropped).toHaveLength(1);
    expect(dropGapShown()).toBe('');
  });

  it('a new press ends a drag whose release never came, and only the new drag drops', () => {
    press(PIER_ROW);
    moveTo(BELOW_ALL_ROWS);
    expect(dropGapShown()).toBe(String(displayList.length));
    // Another pointer's release is not this drag's.
    release(BELOW_ALL_ROWS, document.body, 7);
    expect(dropped).toHaveLength(0);

    press(PIER_ROW);
    moveTo(TOP_OF_FIRST_CHILD);
    expect(dropGapShown()).toBe('1');
    release(TOP_OF_FIRST_CHILD);
    expect(dropped).toEqual([{ id: pier.id, target: { parentId: root.id, belowId: null } }]);
  });

  it('Escape cancels the drag: nothing is dropped, wherever it is released', () => {
    press(PIER_ROW);
    moveTo(BELOW_ALL_ROWS);
    expect(dropGapShown()).toBe(String(displayList.length));
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(dropGapShown()).toBe('');
    release(BELOW_ALL_ROWS);
    expect(dropped).toHaveLength(0);
  });

  it('pointercancel cancels the drag', () => {
    press(PIER_ROW);
    moveTo(BELOW_ALL_ROWS);
    act(() => { document.body.dispatchEvent(pointer('pointercancel', BELOW_ALL_ROWS)); });
    release(BELOW_ALL_ROWS);
    expect(dropped).toHaveLength(0);
    expect(dropGapShown()).toBe('');
  });

  it('unmounting mid-drag leaves no listener that could drop later', () => {
    press(PIER_ROW);
    moveTo(BELOW_ALL_ROWS);
    act(() => reactRoot?.unmount());
    reactRoot = null;
    release(BELOW_ALL_ROWS);
    expect(dropped).toHaveLength(0);
  });
});
