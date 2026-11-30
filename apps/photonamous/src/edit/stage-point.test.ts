import { describe, expect, it } from 'vitest';
import { clientToDoc, docScale, isOnDocument } from './stage-point';

describe('clientToDoc', () => {
  const box = { left: 40, top: 20, width: 300, height: 200 };
  const doc = { width: 600, height: 400 };

  it('takes away the stage and the box, at the box’s scale', () => {
    expect(clientToDoc(110, 70, { left: 10, top: 10 }, box, doc)).toEqual({ x: 120, y: 80 });
    expect(clientToDoc(50, 30, { left: 10, top: 10 }, box, doc)).toEqual({ x: 0, y: 0 });
    expect(docScale(box, doc)).toBe(0.5);
  });

  it('tells a point on the photo from one off it', () => {
    expect(isOnDocument({ x: 0, y: 400 }, doc)).toBe(true);
    expect(isOnDocument({ x: -1, y: 10 }, doc)).toBe(false);
    expect(isOnDocument({ x: 10, y: 401 }, doc)).toBe(false);
  });
});
