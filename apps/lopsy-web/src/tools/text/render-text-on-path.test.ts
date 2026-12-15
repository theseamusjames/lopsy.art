// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetScratchCanvasForTests, applyPathTextState, renderTextOnPath } from './render-text-on-path';
import { createTextLayer } from '../../layers/layer-model';
import type { PathAnchor } from '../path/path';

interface TextCall {
  kind: 'measure' | 'fill';
  font: string;
  textBaseline: CanvasTextBaseline;
  textRendering: CanvasTextRendering;
}

/**
 * A 2D context that records the text state each measureText and fillText
 * sees. Every getContext call returns a fresh one at the defaults, as a
 * browser's context is after its canvas is resized.
 */
class RecordingContext {
  font = '10px sans-serif';
  textBaseline: CanvasTextBaseline = 'alphabetic';
  textRendering: CanvasTextRendering = 'auto';
  fillStyle = '#000000';

  constructor(private readonly calls: TextCall[]) {}

  private record(kind: TextCall['kind']): void {
    this.calls.push({ kind, font: this.font, textBaseline: this.textBaseline, textRendering: this.textRendering });
  }

  measureText(text: string): Pick<TextMetrics, 'width' | 'actualBoundingBoxLeft' | 'actualBoundingBoxRight' | 'actualBoundingBoxAscent' | 'actualBoundingBoxDescent'> {
    this.record('measure');
    return { width: text.length * 60, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 58, actualBoundingBoxAscent: 70, actualBoundingBoxDescent: 0 };
  }

  fillText(): void {
    this.record('fill');
  }

  getImageData(_x: number, _y: number, w: number, h: number): Pick<ImageData, 'width' | 'height'> & { data: Uint8Array } {
    return { data: new Uint8Array(w * h * 4), width: w, height: h };
  }

  setTransform(): void {}
  clearRect(): void {}
  save(): void {}
  restore(): void {}
  translate(): void {}
  rotate(): void {}
}

const straightPath: PathAnchor[] = [
  { point: { x: 100, y: 200 }, handleIn: null, handleOut: null },
  { point: { x: 600, y: 200 }, handleIn: null, handleOut: null },
];

describe('renderTextOnPath text state', () => {
  let calls: TextCall[];

  beforeEach(() => {
    __resetScratchCanvasForTests();
    calls = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => new RecordingContext(calls) as unknown as CanvasRenderingContext2D,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    __resetScratchCanvasForTests();
  });

  it('measures and draws every glyph with geometricPrecision and the same font', () => {
    const layer = createTextLayer({ name: 'KUDU 1', text: 'KUDU 1', fontFamily: 'Bungee Inline', fontSize: 90 });

    const result = renderTextOnPath(layer, straightPath, false, 1400, 900);

    expect(result).not.toBeNull();
    const measures = calls.filter((c) => c.kind === 'measure');
    const fills = calls.filter((c) => c.kind === 'fill');
    expect(measures).toHaveLength(6);
    expect(fills).toHaveLength(6);
    // The draw runs on a context the resize to the glyphs' bounds reset, so
    // this also checks that the state is applied again before drawing.
    expect(HTMLCanvasElement.prototype.getContext).toHaveBeenCalledTimes(2);
    for (const call of calls) {
      expect(call.textRendering).toBe('geometricPrecision');
      expect(call.textBaseline).toBe('alphabetic');
      expect(call.font).toBe(measures[0]!.font);
    }
    expect(measures[0]!.font).toContain('90px');
    expect(measures[0]!.font).toContain('Bungee Inline');
  });
});

describe('applyPathTextState', () => {
  it('leaves a context without textRendering as it is, and still sets the font', () => {
    const ctx: { font: string; textBaseline: CanvasTextBaseline } = { font: '10px sans-serif', textBaseline: 'top' };

    applyPathTextState(ctx, '400 90px Bungee Inline');

    expect(ctx).toEqual({ font: '400 90px Bungee Inline', textBaseline: 'alphabetic' });
  });
});
