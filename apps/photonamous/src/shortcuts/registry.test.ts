import { describe, expect, it } from 'vitest';
import { blocksShortcut } from './character-keys';
import { formatChord, isLibraryCommand, LIBRARY_CONTEXTS, matchShortcut, repeatsIn, SHORTCUTS, shortcutGroups, type KeyInput } from './registry';

function key(k: string, mods: Partial<KeyInput> = {}): KeyInput {
  return { key: k, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods };
}

describe('shortcut registry', () => {
  it('maps number keys to ratings in every view', () => {
    expect(matchShortcut(key('0'), 'grid')).toBe('rate-0');
    expect(matchShortcut(key('5'), 'cull')).toBe('rate-5');
  });

  it('matches letters in either case', () => {
    expect(matchShortcut(key('X'), 'grid')).toBe('set-aside');
    expect(matchShortcut(key('r'), 'single')).toBe('label-red');
  });

  it('needs the modifier for select all, and not otherwise', () => {
    expect(matchShortcut(key('a', { metaKey: true }), 'grid')).toBe('select-all');
    expect(matchShortcut(key('a', { ctrlKey: true }), 'grid')).toBe('select-all');
    expect(matchShortcut(key('a'), 'grid')).toBeNull();
    expect(matchShortcut(key('r', { metaKey: true }), 'grid')).toBeNull();
  });

  it('tells arrows from shift-arrows', () => {
    expect(matchShortcut(key('ArrowRight'), 'grid')).toBe('move-right');
    expect(matchShortcut(key('ArrowRight', { shiftKey: true }), 'grid')).toBe('extend-right');
  });

  it('tells a letter from Shift and the letter', () => {
    expect(matchShortcut(key('z', { metaKey: true }), 'grid')).toBe('undo-library');
    expect(matchShortcut(key('Z', { metaKey: true, shiftKey: true }), 'grid')).toBe('redo-library');
    expect(matchShortcut(key('X', { shiftKey: true }), 'grid')).toBeNull();
  });

  it('lets only undo, redo, the brush size and moving through the library repeat (#2010)', () => {
    const repeating = SHORTCUTS.flatMap((s) => s.contexts.filter((c) => repeatsIn(s.id, c)).map((c) => `${s.id}@${c}`));
    expect(repeating.sort()).toEqual(
      [
        'undo@edit',
        'redo@edit',
        'brush-smaller@edit',
        'brush-larger@edit',
        ...LIBRARY_CONTEXTS.flatMap((c) => [`undo-library@${c}`, `redo-library@${c}`]),
        ...['grid', 'single', 'cull'].flatMap((c) => [`move-left@${c}`, `move-right@${c}`]),
        'move-up@grid',
        'move-down@grid',
        'extend-left@grid',
        'extend-right@grid',
      ].sort(),
    );
    // Each command that may repeat in a context is one of its own.
    for (const s of SHORTCUTS) {
      if (Array.isArray(s.repeats)) for (const c of s.repeats) expect(s.contexts).toContain(c);
    }
  });

  it('respects the context', () => {
    expect(matchShortcut(key('ArrowUp'), 'single')).toBeNull();
    expect(matchShortcut(key('a', { metaKey: true }), 'cull')).toBeNull();
    expect(matchShortcut(key('Escape'), 'compare')).toBe('back');
    expect(matchShortcut(key('r'), 'edit')).toBe('crop');
    expect(matchShortcut(key('r'), 'grid')).toBe('label-red');
  });

  it('ignores alt', () => {
    expect(matchShortcut(key('1', { altKey: true }), 'grid')).toBeNull();
  });

  it('matches ? with or without shift reported', () => {
    expect(matchShortcut(key('?', { shiftKey: true }), 'grid')).toBe('help');
    expect(matchShortcut(key('?'), 'edit')).toBe('help');
  });

  it('has no two shortcuts on the same chord in the same context', () => {
    const seen = new Set<string>();
    for (const s of SHORTCUTS) {
      if (s.answeredBy !== undefined) continue;
      for (const c of s.chords) {
        for (const ctx of s.contexts) {
          const k = `${ctx}|${c.key}|${c.mod ?? false}|${c.shift ?? false}`;
          expect(seen.has(k), k).toBe(false);
          seen.add(k);
        }
      }
    }
  });

  it('lists every shortcut in the help of a view it works in', () => {
    const listed = (contexts: Parameters<typeof shortcutGroups>[0]) => shortcutGroups(contexts).flatMap((g) => g.items);
    const library = listed(LIBRARY_CONTEXTS);
    const edit = listed(['edit']);
    for (const s of SHORTCUTS) expect(library.includes(s) || edit.includes(s), s.id).toBe(true);
    expect(library.some((s) => s.id === 'crop')).toBe(false);
    expect(edit.some((s) => s.id === 'set-aside')).toBe(false);
  });

  it('runs only the library’s commands in the library', () => {
    for (const s of SHORTCUTS) {
      if (s.contexts.some((c) => c !== 'edit')) expect(isLibraryCommand(s.id), s.id).toBe(true);
    }
    expect(isLibraryCommand('crop')).toBe(false);
  });

  it('formats chords for people', () => {
    expect(formatChord({ key: 'a', mod: true }, true)).toBe('⌘A');
    expect(formatChord({ key: 'a', mod: true }, false)).toBe('Ctrl+A');
    expect(formatChord({ key: 'ArrowLeft', shift: true }, false)).toBe('Shift+←');
    expect(formatChord({ key: 'c', mod: true, shift: true }, false)).toBe('Ctrl+Shift+C');
    expect(formatChord({ key: 'v', mod: true, shift: true }, true)).toBe('⌘⇧V');
    expect(formatChord({ key: '?', shift: true }, false)).toBe('?');
    expect(formatChord({ key: 'm', shift: true }, true)).toBe('⇧M');
  });
});

describe('the Edit view’s shortcuts', () => {
  it('maps undo and redo on both platforms, Ctrl+Y included', () => {
    expect(matchShortcut(key('z', { metaKey: true }), 'edit')).toBe('undo');
    expect(matchShortcut(key('Z', { metaKey: true, shiftKey: true }), 'edit')).toBe('redo');
    expect(matchShortcut(key('z', { ctrlKey: true }), 'edit')).toBe('undo');
    expect(matchShortcut(key('y', { ctrlKey: true }), 'edit')).toBe('redo');
    expect(matchShortcut(key('Y', { ctrlKey: true, shiftKey: true }), 'edit')).toBeNull();
    const redo = shortcutGroups(['edit'])
      .flatMap((g) => g.items)
      .find((s) => s.id === 'redo');
    expect(redo?.chords.map((c) => formatChord(c, false))).toEqual(['Ctrl+Shift+Z', 'Ctrl+Y']);
  });

  it('maps zoom, the before view, the filmstrip and the edits', () => {
    expect(matchShortcut(key('0', { metaKey: true }), 'edit')).toBe('fit');
    expect(matchShortcut(key('1', { ctrlKey: true }), 'edit')).toBe('actual-size');
    expect(matchShortcut(key('\\'), 'edit')).toBe('before');
    // P hides the right column in the Edit view; in the library it is still the purple label.
    expect(matchShortcut(key('p'), 'edit')).toBe('right-column');
    expect(matchShortcut(key('p'), 'grid')).toBe('label-purple');
    expect(matchShortcut(key('ArrowLeft'), 'edit')).toBe('move-left');
    expect(matchShortcut(key('ArrowRight'), 'edit')).toBe('move-right');
    expect(matchShortcut(key('ArrowRight', { shiftKey: true }), 'edit')).toBeNull();
    expect(matchShortcut(key('C', { metaKey: true, shiftKey: true }), 'edit')).toBe('copy-edits');
    expect(matchShortcut(key('v', { ctrlKey: true, shiftKey: true }), 'edit')).toBe('paste-edits');
    expect(matchShortcut(key('c', { metaKey: true }), 'edit')).toBeNull();
    expect(matchShortcut(key('Escape'), 'edit')).toBe('back');
    expect(matchShortcut(key('Escape', { shiftKey: true }), 'edit')).toBeNull();
  });

  it('maps the tools', () => {
    expect(matchShortcut(key('r'), 'edit')).toBe('crop');
    expect(matchShortcut(key('m'), 'edit')).toBe('linear-mask');
    expect(matchShortcut(key('M', { shiftKey: true }), 'edit')).toBe('radial-mask');
    expect(matchShortcut(key('o'), 'edit')).toBe('show-mask');
    expect(matchShortcut(key('O', { shiftKey: true }), 'edit')).toBeNull();
    expect(matchShortcut(key('o', { metaKey: true }), 'edit')).toBeNull();
    expect(matchShortcut(key('r', { altKey: true }), 'edit')).toBeNull();
    expect(matchShortcut(key('h'), 'edit')).toBe('spot-fixes');
    expect(matchShortcut(key('Backspace'), 'edit')).toBe('delete-spot');
  });

  it('maps the brush: B adds a brush mask, [ and ] change its size', () => {
    expect(matchShortcut(key('b'), 'edit')).toBe('brush-mask');
    expect(matchShortcut(key('['), 'edit')).toBe('brush-smaller');
    expect(matchShortcut(key(']'), 'edit')).toBe('brush-larger');
    expect(matchShortcut(key('B', { shiftKey: true }), 'edit')).toBeNull();
    expect(matchShortcut(key('b', { metaKey: true }), 'edit')).toBeNull();
    expect(matchShortcut(key('[', { altKey: true }), 'edit')).toBeNull();
    // Single-character keys: Settings' switch for them turns these off too.
    for (const k of ['b', '[', ']']) expect(blocksShortcut({ ...key(k), target: null }, false)).toBe(true);
  });

  it('lists the focused photo’s keys without running them', () => {
    expect(matchShortcut(key('+'), 'edit')).toBeNull();
    expect(matchShortcut(key('-'), 'edit')).toBeNull();
    const ids = shortcutGroups(['edit']).flatMap((g) => g.items.map((s) => s.id));
    expect(ids).toEqual(expect.arrayContaining(['zoom-in', 'zoom-out', 'pan', 'clipping', 'help', 'back']));
  });

  it('ignores everything else', () => {
    expect(matchShortcut(key('z'), 'edit')).toBeNull();
    expect(matchShortcut(key('z', { metaKey: true, altKey: true }), 'edit')).toBeNull();
    expect(matchShortcut(key('a', { metaKey: true }), 'edit')).toBeNull();
  });
});
