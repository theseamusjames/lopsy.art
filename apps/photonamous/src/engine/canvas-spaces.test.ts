import { describe, expect, it } from 'vitest';
import type { DisplayInfo } from '@lopsy/engine-wasm/display';
import { CanvasSpaces, type CanvasOutput, type CanvasSpacesOptions, type ScreenStatus } from './canvas-spaces';

interface Fake {
  output: CanvasOutput;
  calls: string[];
  /** What the browser lets the canvas be. */
  browser: { p3: boolean; hdr: boolean };
}

function fakeOutput(): Fake {
  const calls: string[] = [];
  const browser = { p3: true, hdr: true };
  let hdrNow = false;
  return {
    calls,
    browser,
    output: {
      setDrawingBufferSpace: (isP3) => {
        calls.push(`space ${isP3 ? 'p3' : 'srgb'}`);
        return isP3 && browser.p3;
      },
      setScreenOutput: (isP3, hdr) => {
        calls.push(`output ${isP3 ? 'p3' : 'srgb'}${hdr ? ' hdr' : ''}`);
        hdrNow = hdr && browser.hdr;
      },
      screenIsHdr: () => hdrNow,
      setDevelopHdr: (on) => calls.push(`hdr view ${on}`),
    },
  };
}

function fakeStatus(display: DisplayInfo, isHdrView = true) {
  const listeners = new Set<() => void>();
  const noted: boolean[] = [];
  const state = { display, isHdrView };
  const status: ScreenStatus = {
    current: () => state,
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    noteScreenHdr: (isHdr) => noted.push(isHdr),
  };
  return {
    status,
    noted,
    change(next: Partial<typeof state>) {
      Object.assign(state, next);
      for (const listener of listeners) listener();
    },
    listeners,
  };
}

function setup(display: DisplayInfo, options: Partial<CanvasSpacesOptions> = {}) {
  const fake = fakeOutput();
  const page = fakeStatus(display);
  let invalidations = 0;
  const spaces = new CanvasSpaces(fake.output, page.status, {
    isScreen: true,
    isWorkingSpace: true,
    isWgpu: true,
    isDisposed: () => false,
    invalidate: () => {
      invalidations += 1;
    },
    ...options,
  });
  spaces.start();
  return { spaces, fake, page, invalidations: () => invalidations };
}

const P3_HDR = { isDisplayP3: true, isHdr: true };
const SRGB_SDR = { isDisplayP3: false, isHdr: false };

describe('CanvasSpaces', () => {
  it('shows the Edit view in the display’s space, HDR where it reports it, and tells the status bar', () => {
    const { spaces, page, fake } = setup(P3_HDR);
    expect(spaces.current()).toBe('display-p3');
    expect(spaces.isHdr()).toBe(true);
    expect(page.noted).toEqual([true]);
    expect(fake.calls).toContain('hdr view true');
  });

  it('keeps a hidden engine sRGB and SDR, and tells the status bar nothing', () => {
    const { spaces, page, fake } = setup(P3_HDR, { isScreen: false });
    expect(spaces.current()).toBe('srgb');
    expect(spaces.isHdr()).toBe(false);
    expect(page.noted).toEqual([]);
    expect(fake.calls.some((c) => c.startsWith('hdr view'))).toBe(false);
  });

  it('asks for HDR only with the working space on the wgpu build', () => {
    expect(setup(P3_HDR, { isWgpu: false }).spaces.isHdr()).toBe(false);
    const legacy = setup(P3_HDR, { isWorkingSpace: false }).spaces;
    expect(legacy.isHdr()).toBe(false);
    expect(legacy.current()).toBe('srgb');
  });

  it('keeps the SDR canvas when the browser refuses an HDR one', () => {
    const fake = fakeOutput();
    fake.browser.hdr = false;
    const page = fakeStatus(P3_HDR);
    const spaces = new CanvasSpaces(fake.output, page.status, { isScreen: true, isWorkingSpace: true, isWgpu: true, isDisposed: () => false, invalidate: () => undefined });
    spaces.start();
    expect(spaces.isHdr()).toBe(false);
    expect(fake.calls.slice(-3, -1)).toEqual(['output p3 hdr', 'output p3']);
    expect(page.noted).toEqual([false]);
  });

  it('follows the window to another display, and the HDR switch, drawing again', () => {
    const { spaces, page, fake, invalidations } = setup(P3_HDR);
    // The switch is sent once at start.
    expect(invalidations()).toBe(1);
    page.change({ display: SRGB_SDR });
    expect(spaces.current()).toBe('srgb');
    expect(spaces.isHdr()).toBe(false);
    expect(page.noted).toEqual([true, false]);
    expect(invalidations()).toBe(2);
    page.change({ isHdrView: false });
    expect(fake.calls).toContain('hdr view false');
    expect(invalidations()).toBe(3);
    // Nothing changed: nothing sent.
    const before = fake.calls.length;
    page.change({});
    expect(fake.calls.length).toBe(before);
  });

  it('holds a file’s space in SDR for a copied draw and puts the screen’s back after', () => {
    const { spaces } = setup(P3_HDR);
    expect(spaces.holdFileSpace('srgb')).toBe(true);
    expect(spaces.current()).toBe('srgb');
    expect(spaces.isHdr()).toBe(false);
    spaces.restoreScreen();
    expect(spaces.current()).toBe('display-p3');
    expect(spaces.isHdr()).toBe(true);
  });

  it('says when the canvas cannot hold a file’s space', () => {
    const fake = fakeOutput();
    fake.browser.p3 = false;
    const spaces = new CanvasSpaces(fake.output, fakeStatus(SRGB_SDR).status, { isScreen: false, isWorkingSpace: true, isWgpu: false, isDisposed: () => false, invalidate: () => undefined });
    spaces.start();
    expect(spaces.holdFileSpace('display-p3')).toBe(false);
    expect(spaces.holdFileSpace('srgb')).toBe(true);
  });

  it('stops following the page once disposed, and says the canvas is no longer HDR', () => {
    const { spaces, page } = setup(P3_HDR);
    spaces.dispose();
    expect(page.noted.at(-1)).toBe(false);
    expect(page.listeners.size).toBe(0);
  });
});
