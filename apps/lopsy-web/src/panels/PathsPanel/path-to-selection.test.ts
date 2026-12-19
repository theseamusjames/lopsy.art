// @vitest-environment jsdom
import '../../test/canvas-mock';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEditorStore } from '../../app/editor-store';
import { useUIStore } from '../../app/ui-store';
import { pathToSelection } from './path-to-selection';
import type { StoredPath } from '../../types/paths';

// jsdom has no rasterizer: this 2D context "fills" the box the path's points
// span, which is exactly what a straight-edged rectangle path covers.
function boxFillingContext(): CanvasRenderingContext2D {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const visit = (x: number, y: number) => {
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  };
  return {
    beginPath() {}, closePath() {}, fill() {}, fillStyle: '',
    moveTo: visit,
    bezierCurveTo(_a: number, _b: number, _c: number, _d: number, x: number, y: number) { visit(x, y); },
    getImageData(_x: number, _y: number, w: number, h: number) {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let y = minY; y < maxY; y++) {
        for (let x = minX; x < maxX; x++) data[(y * w + x) * 4 + 3] = 255;
      }
      return { data, width: w, height: h };
    },
  } as unknown as CanvasRenderingContext2D;
}

function rectPath(x0: number, y0: number, x1: number, y1: number): StoredPath {
  const corner = (x: number, y: number) => ({ point: { x, y }, handleIn: null, handleOut: null });
  return {
    id: 'p1',
    name: 'Path 1',
    closed: true,
    anchors: [corner(x0, y0), corner(x1, y0), corner(x1, y1), corner(x0, y1)],
  };
}

describe('pathToSelection', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(boxFillingContext as never);
    useEditorStore.getState().createDocument(80, 60, false);
    useUIStore.getState().setTransform(null);
  });
  afterEach(() => vi.restoreAllMocks());

  // #2059: the bounds were the whole canvas, so the Move tool drew no
  // transform handles for the selection.
  it('frames the selection bounds and the transform on the path, not the canvas', () => {
    pathToSelection(rectPath(20, 15, 60, 45));
    const sel = useEditorStore.getState().selection;
    expect(sel.active).toBe(true);
    expect(sel.bounds).toEqual({ x: 20, y: 15, width: 40, height: 30 });
    expect(useUIStore.getState().transform?.originalBounds).toEqual({ x: 20, y: 15, width: 40, height: 30 });
  });
});
