import { describe, expect, it } from 'vitest';
import { clientToDoc, clientToStage, docScale, docToStage, isOnDocument, stageToDoc } from './stage-point';

describe('stage geometry', () => {
  const g = { box: { left: 40, top: 20, width: 300, height: 200 }, doc: { width: 600, height: 400 } };

  it('takes away the stage and the box, at the box’s scale', () => {
    expect(clientToDoc(110, 70, { left: 10, top: 10 }, g)).toEqual({ x: 120, y: 80 });
    expect(clientToDoc(50, 30, { left: 10, top: 10 }, g)).toEqual({ x: 0, y: 0 });
    expect(clientToStage(110, 70, { left: 10, top: 10 })).toEqual({ x: 100, y: 60 });
    expect(docScale(g)).toBe(0.5);
  });

  it('goes back and forth between the stage and the document', () => {
    const p = { x: 123, y: 77 };
    const back = stageToDoc(docToStage(p, g), g);
    expect(back.x).toBeCloseTo(p.x, 9);
    expect(back.y).toBeCloseTo(p.y, 9);
    expect(docToStage({ x: 600, y: 400 }, g)).toEqual({ x: 340, y: 220 });
  });

  it('scales each way by its own side while the box catches up with a new photo', () => {
    const stretched = { box: { left: 0, top: 0, width: 300, height: 300 }, doc: { width: 600, height: 400 } };
    expect(stageToDoc({ x: 150, y: 150 }, stretched)).toEqual({ x: 300, y: 200 });
  });

  it('keeps to one scale when there is no photo yet', () => {
    const empty = { box: { left: 10, top: 10, width: 0, height: 0 }, doc: { width: 0, height: 0 } };
    expect(stageToDoc({ x: 20, y: 30 }, empty)).toEqual({ x: 10, y: 20 });
    expect(docScale(empty)).toBe(1);
  });

  it('tells a point on the photo from one off it', () => {
    expect(isOnDocument({ x: 0, y: 400 }, g.doc)).toBe(true);
    expect(isOnDocument({ x: -1, y: 10 }, g.doc)).toBe(false);
    expect(isOnDocument({ x: 10, y: 401 }, g.doc)).toBe(false);
  });
});
