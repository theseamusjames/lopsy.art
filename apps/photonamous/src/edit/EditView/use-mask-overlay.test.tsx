// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DevelopEngine } from '../../engine/develop-engine';
import { MASK_FLASH_MS } from '../mask-overlay';
import { useMaskOverlay, type MaskFlash } from './use-mask-overlay';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Props {
  readonly engine: DevelopEngine | null;
  readonly selectedId: string | null;
  readonly onShown: (areaId: string | null) => void;
}

let flash: MaskFlash | null = null;
function Probe({ engine, selectedId, onShown }: Props) {
  flash = useMaskOverlay(engine, selectedId, false, null, onShown);
  return null;
}

let root: Root;
let sent: (string | null)[];
let heard: (string | null)[];
let engine: DevelopEngine;
const onShown = (areaId: string | null) => heard.push(areaId);

function render(props: Partial<Props> = {}) {
  act(() => root.render(<Probe engine={engine} selectedId="m1" onShown={onShown} {...props} />));
}

beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  heard = [];
  engine = { setAreaOverlay: (id: string | null) => sent.push(id) } as unknown as DevelopEngine;
  root = createRoot(document.createElement('div'));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  flash = null;
});

describe('useMaskOverlay', () => {
  it('tells the engine and onShown alike: a mask chosen shows for a moment, then not', () => {
    render();
    // The first render has no moment yet: none, then the mask.
    expect(sent).toEqual([null, 'm1']);
    act(() => vi.advanceTimersByTime(MASK_FLASH_MS));
    expect(sent).toEqual([null, 'm1', null]);
    expect(heard).toEqual(sent);
  });

  it('a flash after a change of shape is heard as the mask shown, then not', () => {
    render();
    act(() => vi.advanceTimersByTime(MASK_FLASH_MS));
    heard = [];
    act(() => flash?.flash());
    act(() => vi.advanceTimersByTime(MASK_FLASH_MS - 1));
    expect(heard).toEqual(['m1']);
    act(() => vi.advanceTimersByTime(1));
    expect(heard).toEqual(['m1', null]);
  });

  it('hears nothing while there is no engine to tell', () => {
    render({ engine: null });
    act(() => vi.advanceTimersByTime(MASK_FLASH_MS));
    expect(heard).toEqual([]);
  });
});
