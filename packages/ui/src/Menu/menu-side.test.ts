// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { menuSide, visibleRoom } from './menu-side';

const WINDOW = { left: 0, right: 1280 };
const button = (left: number) => ({ left, right: left + 32 });

describe('menuSide', () => {
  it("lines a menu up with its button's left edge when it fits", () => {
    expect(menuSide(button(300), 240, WINDOW)).toBe('start');
    expect(menuSide(button(1032), 240, WINDOW)).toBe('start');
  });

  it("switches to the button's right edge when the menu would run off the window", () => {
    expect(menuSide(button(1033), 240, WINDOW)).toBe('end');
    expect(menuSide(button(1240), 240, WINDOW)).toBe('end');
  });

  it('opens to the left of a button beside the details panel, whose column ends at the panel', () => {
    // The grid's More button at 1280 px with the details panel open: the column it is in ends at 1000.
    expect(menuSide(button(956), 260, WINDOW)).toBe('start');
    expect(menuSide(button(956), 260, { left: 220, right: 1000 })).toBe('end');
  });

  it('takes the side that shows more of the menu when neither fits', () => {
    expect(menuSide(button(150), 260, { left: 100, right: 300 })).toBe('start');
    expect(menuSide(button(230), 260, { left: 100, right: 300 })).toBe('end');
  });
});

describe('visibleRoom', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  /** jsdom computes no style defaults: say what each element's overflow is, as a browser would. */
  function element(tag: string, overflowX: 'visible' | 'hidden'): HTMLElement {
    const el = document.createElement(tag);
    el.style.overflowX = overflowX;
    return el;
  }

  /** jsdom lays nothing out: give an element the box a browser would. */
  function box(el: HTMLElement, left: number, width: number): void {
    el.getBoundingClientRect = () => ({ left, right: left + width, top: 0, bottom: 0, width, height: 0, x: left, y: 0, toJSON: () => ({}) });
    Object.defineProperty(el, 'clientWidth', { value: width });
  }

  it('is the window where no ancestor clips', () => {
    const anchor = element('div', 'visible');
    document.body.append(anchor);
    expect(visibleRoom(anchor)).toEqual({ left: 0, right: document.documentElement.clientWidth });
  });

  it('ends where an ancestor that clips its overflow ends', () => {
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 1280, configurable: true });
    const column = element('main', 'hidden');
    const row = element('div', 'visible');
    const anchor = element('div', 'visible');
    row.append(anchor);
    column.append(row);
    document.body.append(column);
    box(column, 220, 780);
    // An ancestor that does not clip is not a limit, however narrow.
    box(row, 600, 100);
    expect(visibleRoom(anchor)).toEqual({ left: 220, right: 1000 });
  });
});
