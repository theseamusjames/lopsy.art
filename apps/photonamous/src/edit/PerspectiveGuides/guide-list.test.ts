import { describe, expect, it } from 'vitest';
import { GUIDES_START, MIN_GUIDE_PX, addGuide, canApply, guideCounts, guidesSentence, isLongEnough, removeLast } from './guide-list';
import type { DrawnGuide } from '../perspective-guides';

const up = (x: number): [{ x: number; y: number }, { x: number; y: number }] => [{ x, y: 0 }, { x: x + 5, y: 100 }];
const flat = (y: number): [{ x: number; y: number }, { x: number; y: number }] => [{ x: 0, y }, { x: 100, y: y + 5 }];

function draw(lines: [{ x: number; y: number }, { x: number; y: number }][]): readonly DrawnGuide[] {
  return lines.reduce<readonly DrawnGuide[]>((guides, [a, b]) => addGuide(guides, a, b), []);
}

describe('the guides’ lines', () => {
  it('classes each by how it lies', () => {
    const guides = draw([up(10), flat(20)]);
    expect(guides.map((g) => g.kind)).toEqual(['vertical', 'horizontal']);
  });

  it('keeps two of a kind: a third takes the older one’s place', () => {
    const guides = draw([up(10), flat(20), up(30), up(50)]);
    expect(guides.map((g) => [g.kind, g.a.x || g.a.y])).toEqual([
      ['horizontal', 20],
      ['vertical', 30],
      ['vertical', 50],
    ]);
    expect(guideCounts(draw([flat(1), flat(2), flat(3), up(4)]))).toEqual({ vertical: 1, horizontal: 2 });
  });

  it('leaves out a line shorter than about 20 px on screen', () => {
    expect(MIN_GUIDE_PX).toBe(20);
    expect(isLongEnough({ x: 0, y: 0 }, { x: 12, y: 15 })).toBe(false);
    expect(isLongEnough({ x: 0, y: 0 }, { x: 12, y: 16 })).toBe(true);
  });

  it('removes the last one drawn, and clears', () => {
    const guides = draw([up(10), flat(20), up(30)]);
    expect(removeLast(guides).map((g) => g.a.x || g.a.y)).toEqual([10, 20]);
    expect(removeLast([])).toEqual([]);
  });

  it('can be applied once a kind has two', () => {
    expect(canApply([])).toBe(false);
    expect(canApply(draw([up(1)]))).toBe(false);
    expect(canApply(draw([up(1), flat(2)]))).toBe(false);
    expect(canApply(draw([up(1), up(2)]))).toBe(true);
    expect(canApply(draw([flat(1), flat(2), up(3)]))).toBe(true);
  });
});

describe('what the bar says', () => {
  it('says what to do, and how many there are as lines are drawn', () => {
    expect(guidesSentence([])).toBe(GUIDES_START);
    expect(GUIDES_START).toBe('Draw two lines along things that should be upright, two along things that should be level, or both.');
    expect(guidesSentence(draw([up(1)]))).toBe('1 upright: draw another upright line.');
    expect(guidesSentence(draw([flat(1)]))).toBe('1 level: draw another level line.');
    expect(guidesSentence(draw([up(1), flat(2)]))).toBe('1 upright, 1 level: draw another upright or level line.');
    expect(guidesSentence(draw([up(1), up(2)]))).toBe('2 upright: Apply, or draw two level lines as well.');
    expect(guidesSentence(draw([flat(1), flat(2)]))).toBe('2 level: Apply, or draw two upright lines as well.');
    expect(guidesSentence(draw([up(1), up(2), flat(3)]))).toBe('2 upright, 1 level: draw another level line, or Apply without it.');
    expect(guidesSentence(draw([flat(1), flat(2), up(3)]))).toBe('1 upright, 2 level: draw another upright line, or Apply without it.');
    expect(guidesSentence(draw([up(1), up(2), flat(3), flat(4)]))).toBe('2 upright, 2 level: Apply. A new line takes the place of the older one of its kind.');
  });
});
