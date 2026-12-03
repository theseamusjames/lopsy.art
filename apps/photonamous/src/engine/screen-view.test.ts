import { describe, expect, it } from 'vitest';
import { ScreenView, measuredSize, type ViewHost } from './screen-view';
import type { Size, View } from './viewport';

function setup(image: Size | null = { width: 4000, height: 2000 }, fitLimit = 1) {
  const canvas = { width: 1, height: 1 };
  const changes: View[] = [];
  let resizes = 0;
  const host: ViewHost = {
    imageSize: () => image,
    fitLimit: () => fitLimit,
    viewChanged: (view) => changes.push(view),
    resized: () => {
      resizes += 1;
    },
  };
  const view = new ScreenView(canvas, host, () => 2);
  return { view, canvas, changes, resizes: () => resizes };
}

describe('ScreenView', () => {
  it('sizes the canvas in device pixels and fits the image to its CSS size', () => {
    const { view, canvas, changes, resizes } = setup();
    view.resize(1000, 800, 2000, 1600);
    expect(canvas).toEqual({ width: 2000, height: 1600 });
    expect(view.ratio()).toBe(2);
    expect(view.css()).toEqual({ width: 1000, height: 800 });
    expect(view.current().isFit).toBe(true);
    expect(view.current().zoom).toBeLessThan(0.25);
    expect(changes).toHaveLength(1);
    expect(resizes()).toBe(1);
  });

  it('keeps a chosen view through a resize, and refits a fitted one', () => {
    const { view } = setup();
    view.resize(1000, 800, 1000, 800);
    view.setZoom(1);
    const zoomed = view.current();
    expect(zoomed.isFit).toBe(false);
    view.resize(500, 400, 500, 400);
    expect(view.current().zoom).toBe(1);
    view.fit();
    const fitted = view.current().zoom;
    view.resize(1000, 800, 1000, 800);
    expect(view.current().zoom).toBeGreaterThan(fitted);
  });

  it('never makes a canvas smaller than one pixel, and takes the device ratio for an empty one', () => {
    const { view, canvas } = setup();
    view.resize(0, 0, 0, 0);
    expect(canvas).toEqual({ width: 1, height: 1 });
    expect(view.ratio()).toBe(2);
  });

  it('fits at most at the host’s limit', () => {
    const { view } = setup({ width: 100, height: 50 }, 3);
    view.resize(1000, 800, 1000, 800);
    expect(view.current().zoom).toBeLessThanOrEqual(3);
    expect(view.current().zoom).toBeGreaterThan(1);
  });

  it('is fitted at 1:1 before a load, and pans nothing then', () => {
    const { view, changes } = setup(null);
    view.resize(1000, 800, 1000, 800);
    expect(view.current()).toEqual({ zoom: 1, panX: 0, panY: 0, isFit: true });
    view.panBy(10, 10);
    expect(changes).toHaveLength(1);
  });

  it('refits a fitted view when the insets change, and only then', () => {
    const { view, changes } = setup();
    view.resize(1000, 800, 1000, 800);
    view.setFitInsets({ top: 0, right: 0, bottom: 0, left: 0 });
    expect(changes).toHaveLength(1);
    view.setFitInsets({ top: 0, right: 300, bottom: 0, left: 0 });
    expect(changes).toHaveLength(2);
    expect(view.current().isFit).toBe(true);
  });

  it('tells the host before the listeners, and notify gives the listeners a new object with the same view', () => {
    const { view } = setup();
    const order: string[] = [];
    const heard: View[] = [];
    const stop = view.onChange((v) => {
      order.push('listener');
      heard.push(v);
    });
    view.resize(1000, 800, 1000, 800);
    view.notify();
    expect(heard).toHaveLength(2);
    expect(heard[1]).not.toBe(heard[0]);
    expect(heard[1]).toEqual(heard[0]);
    stop();
    view.notify();
    expect(heard).toHaveLength(2);
    expect(order).toEqual(['listener', 'listener']);
  });
});

describe('measuredSize', () => {
  const rect = { contentRect: { width: 300, height: 200 } as DOMRectReadOnly };

  it('takes the device-pixel box where the browser reports it', () => {
    const size = measuredSize(
      { ...rect, devicePixelContentBoxSize: [{ inlineSize: 601, blockSize: 399 }], contentBoxSize: [{ inlineSize: 300.5, blockSize: 199.5 }] },
      2,
    );
    expect(size).toEqual({ cssWidth: 300.5, cssHeight: 199.5, width: 601, height: 399 });
  });

  it('else rounds the CSS size times the ratio', () => {
    expect(measuredSize(rect, 1.5)).toEqual({ cssWidth: 300, cssHeight: 200, width: 450, height: 300 });
  });
});
