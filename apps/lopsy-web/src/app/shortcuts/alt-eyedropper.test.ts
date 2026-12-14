import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToolId } from '../../types';

const h = vi.hoisted(() => ({
  ui: { activeTool: 'brush' as string, isInteracting: false },
  runKeyCommand: vi.fn(),
}));

vi.mock('../ui-store', () => ({ useUIStore: { getState: () => h.ui } }));
vi.mock('./key-bindings', () => ({
  runKeyCommand: (key: string, params: { tool: ToolId }) => {
    h.runKeyCommand(key, params);
    h.ui.activeTool = params.tool;
  },
}));

const { handleAltEyedropperDown, releaseAltEyedropper, isAltEyedropperHeld } = await import('./alt-eyedropper');

function key(over: Partial<KeyboardEvent> = {}): KeyboardEvent {
  return { key: 'Alt', metaKey: false, ctrlKey: false, shiftKey: false, preventDefault: vi.fn(), ...over } as unknown as KeyboardEvent;
}

describe('Option held with the Brush or Pencil (#2035)', () => {
  beforeEach(() => {
    releaseAltEyedropper();
    h.ui.activeTool = 'brush';
    h.ui.isInteracting = false;
    h.runKeyCommand.mockClear();
  });

  it.each(['brush', 'pencil'])('switches from the %s to the Eyedropper and back on release', (tool) => {
    h.ui.activeTool = tool;
    expect(handleAltEyedropperDown(key())).toBe(true);
    expect(h.ui.activeTool).toBe('eyedropper');
    expect(h.runKeyCommand).toHaveBeenCalledWith('altEyedropper', { tool: 'eyedropper' });

    // Auto-repeat while held does nothing more.
    expect(handleAltEyedropperDown(key({ repeat: true }))).toBe(true);
    expect(h.runKeyCommand).toHaveBeenCalledTimes(1);

    releaseAltEyedropper();
    expect(h.ui.activeTool).toBe(tool);
    expect(h.runKeyCommand).toHaveBeenLastCalledWith('altEyedropperRelease', { tool });
    expect(isAltEyedropperHeld()).toBe(false);
  });

  it('leaves other tools, other keys and combinations alone', () => {
    h.ui.activeTool = 'eraser';
    expect(handleAltEyedropperDown(key())).toBe(false);
    h.ui.activeTool = 'brush';
    expect(handleAltEyedropperDown(key({ key: 'a' }))).toBe(false);
    expect(handleAltEyedropperDown(key({ shiftKey: true }))).toBe(false);
    expect(handleAltEyedropperDown(key({ metaKey: true }))).toBe(false);
    expect(h.runKeyCommand).not.toHaveBeenCalled();
  });

  it('does not take the tool from a stroke under way', () => {
    h.ui.isInteracting = true;
    expect(handleAltEyedropperDown(key())).toBe(false);
    expect(h.ui.activeTool).toBe('brush');
  });

  it('keeps a tool chosen while Option was held', () => {
    handleAltEyedropperDown(key());
    h.ui.activeTool = 'marquee-rect';
    releaseAltEyedropper();
    expect(h.ui.activeTool).toBe('marquee-rect');
    expect(h.runKeyCommand).toHaveBeenCalledTimes(1);
  });
});
