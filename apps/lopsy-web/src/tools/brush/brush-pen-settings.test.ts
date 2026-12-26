import { describe, it, expect } from 'vitest';
import { brushPenSettings, clampBrushPenSetting, DEFAULT_BRUSH_PEN_SETTINGS, isChangedByPen, isMousePressing } from './brush-pen-settings';

describe('brush pen settings', () => {
  it('are nothing by default', () => {
    expect(brushPenSettings(undefined)).toEqual(DEFAULT_BRUSH_PEN_SETTINGS);
    expect(isChangedByPen(DEFAULT_BRUSH_PEN_SETTINGS)).toBe(false);
  });

  it('fill up what is left out and stay in range', () => {
    expect(brushPenSettings({ lightestSize: -4, flatSize: 900 })).toEqual({ lightestSize: 0, lightestOpacity: 100, flatSize: 500, isTurnedByPen: false, curve: 60, isPointed: false, mousePressure: 100, mouseSpeed: 0, mouseTaper: 0, mouseTaperLength: 150, mouseTurns: false, mouseAngle: 0 });
    expect(clampBrushPenSetting('lightestOpacity', Number.NaN)).toBe(100);
    expect(clampBrushPenSetting('flatSize', 20)).toBe(100);
  });

  it('tell what a mouse does from what a pen does', () => {
    expect(isMousePressing(DEFAULT_BRUSH_PEN_SETTINGS)).toBe(false);
    for (const one of [{ mousePressure: 40 }, { mouseSpeed: 1 }, { mouseTaper: 1 }]) {
      expect(isMousePressing(brushPenSettings(one))).toBe(true);
      expect(isChangedByPen(brushPenSettings(one))).toBe(false);
    }
  });

  it('are something as soon as one is', () => {
    for (const one of [{ lightestSize: 99 }, { lightestOpacity: 0 }, { flatSize: 101 }, { isTurnedByPen: true }]) {
      expect(isChangedByPen(brushPenSettings(one))).toBe(true);
    }
  });
});
