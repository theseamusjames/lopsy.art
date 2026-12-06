import { describe, expect, it } from 'vitest';
import { parseHexColor } from './screen-surround';

describe('parseHexColor', () => {
  it('reads #rrggbb and #rgb as RGB in 0..1', () => {
    expect(parseHexColor('#111111')).toEqual([17 / 255, 17 / 255, 17 / 255]);
    expect(parseHexColor(' #FF8000 ')).toEqual([1, 128 / 255, 0]);
    expect(parseHexColor('#0f0')).toEqual([0, 1, 0]);
  });

  it('gives null for anything else, so the engine keeps its own surround', () => {
    for (const text of ['', '111111', '#11111', '#1111111', 'rgb(17, 17, 17)', '#ggg']) expect(parseHexColor(text)).toBeNull();
  });
});
