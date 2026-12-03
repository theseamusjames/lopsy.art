// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { HANDLES_ARROW_KEYS_ATTR } from './arrow-keys';
import { isControlKey, isTypingTarget } from './control-keys';

function el(html: string): Element {
  const host = document.createElement('div');
  host.innerHTML = html;
  const first = host.firstElementChild;
  if (!first) throw new Error('no element');
  return first;
}

const press = (key: string, mods: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean } = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...mods,
});

describe('isControlKey', () => {
  it('leaves Enter and Space to buttons, links, checkboxes and menu items', () => {
    for (const html of [
      '<button>Drop</button>',
      '<a href="#photos">Skip</a>',
      '<input type="checkbox">',
      '<span role="button" tabindex="0"></span>',
      '<button role="menuitem">Edit</button>',
      '<button role="radio">3 stars</button>',
      '<summary>More</summary>',
    ]) {
      expect(isControlKey(press('Enter'), el(html))).toBe(true);
      expect(isControlKey(press(' '), el(html))).toBe(true);
    }
  });

  it('leaves the arrows to sliders, radios and menu items but not to buttons', () => {
    expect(isControlKey(press('ArrowRight'), el('<input type="range">'))).toBe(true);
    expect(isControlKey(press('Home'), el('<div role="slider" tabindex="0"></div>'))).toBe(true);
    expect(isControlKey(press('ArrowDown'), el('<button role="menuitem">Edit</button>'))).toBe(true);
    expect(isControlKey(press('ArrowLeft'), el('<input type="radio">'))).toBe(true);
    expect(isControlKey(press('ArrowRight'), el('<button>Compare</button>'))).toBe(false);
  });

  it('keeps every key a shortcut on a photo tile and on the page itself', () => {
    const tile = el('<div role="gridcell" tabindex="0"></div>');
    for (const key of ['Enter', ' ', 'ArrowRight', 'Home']) expect(isControlKey(press(key), tile)).toBe(false);
    expect(isControlKey(press('Enter'), document.body)).toBe(false);
    expect(isControlKey(press('Enter'), null)).toBe(false);
  });

  it('keeps letters, Escape and chords with Ctrl, Cmd or Alt as shortcuts', () => {
    const button = el('<button>Drop</button>');
    expect(isControlKey(press('x'), button)).toBe(false);
    expect(isControlKey(press('Escape'), button)).toBe(false);
    expect(isControlKey(press(' ', { ctrlKey: true }), button)).toBe(false);
    expect(isControlKey(press('Enter', { metaKey: true }), button)).toBe(false);
  });

  it('treats a link without href and an anchor-less span as nothing', () => {
    expect(isControlKey(press('Enter'), el('<a>plain</a>'))).toBe(false);
    expect(isControlKey(press(' '), el('<span>text</span>'))).toBe(false);
  });

  it('leaves the arrows to a control marked as handling them', () => {
    const wheel = el(`<div tabindex="0" ${HANDLES_ARROW_KEYS_ATTR}></div>`);
    expect(isControlKey(press('ArrowUp'), wheel)).toBe(true);
    expect(isControlKey(press('x'), wheel)).toBe(false);
  });
});

describe('isTypingTarget', () => {
  it('counts text fields, selects, text areas and editable text as typing', () => {
    for (const html of ['<input>', '<input type="number">', '<input type="search">', '<select></select>', '<textarea></textarea>']) {
      expect(isTypingTarget(el(html))).toBe(true);
    }
  });

  it('leaves sliders, checkboxes, radios, buttons and the page to the shortcuts', () => {
    for (const html of ['<input type="range">', '<input type="checkbox">', '<input type="radio">', '<input type="button">', '<button>Drop</button>', '<div tabindex="0"></div>']) {
      expect(isTypingTarget(el(html))).toBe(false);
    }
    expect(isTypingTarget(document.body)).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
