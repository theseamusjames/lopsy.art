import { getEngine } from '../../engine-wasm/engine-state';
import { sampleRegion } from '../../engine-wasm/wasm-bridge';
import { useUIStore } from '../ui-store';
import { CURSOR_SAMPLE_SIZE } from './cursor-tone';
import type { Point, ToolId } from '../../types';

/** The tools whose cursor outline takes its tone from the pixels under it. */
const TONED_CURSOR_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>([
  'brush', 'pencil', 'eraser', 'stamp', 'healing', 'dodge', 'sponge',
]);

/** Whether `tool`'s cursor reads the pixels under the pointer. */
export function toolReadsUnderCursor(tool: ToolId): boolean {
  return tool === 'eyedropper' || TONED_CURSOR_TOOLS.has(tool);
}

let isReading = false;
let wanted: Point | null = null;

/**
 * Reads the pixels round `pixel` for the cursor (the Eyedropper's loupe, the
 * brush cursor's tone) and puts them in the UI store. One read at a time:
 * a pointer that moves on while one is out asks again for where it is when
 * that read answers, so reads never queue up behind the pointer. Not while a
 * paint stroke is under way: a read per frame would slow the stroke, and the
 * cursor keeps the tone it had.
 */
export function requestCursorSample(pixel: Point): void {
  const ui = useUIStore.getState();
  if (!toolReadsUnderCursor(ui.activeTool)) return;
  if (ui.isInteracting && ui.activeTool !== 'eyedropper') return;
  wanted = pixel;
  if (!isReading) readWanted();
}

function readWanted(): void {
  const engine = getEngine();
  const at = wanted;
  wanted = null;
  if (!engine || !at) return;
  isReading = true;
  sampleRegion(engine, at.x, at.y, CURSOR_SAMPLE_SIZE)
    .then((rgba) => {
      if (rgba.length !== CURSOR_SAMPLE_SIZE * CURSOR_SAMPLE_SIZE * 4) return;
      useUIStore.getState().setCursorSample({ x: at.x, y: at.y, size: CURSOR_SAMPLE_SIZE, rgba });
    })
    .catch(() => {})
    .finally(() => {
      isReading = false;
      if (wanted) readWanted();
    });
}
