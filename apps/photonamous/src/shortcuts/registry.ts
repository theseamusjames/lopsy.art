/**
 * Every keyboard shortcut of the app, the library's views and the Edit
 * view's, in one place. The dispatcher (`dispatcher.ts`) looks commands up
 * here for the view in front, and each view's help lists them from here, so
 * the keys and their help never disagree.
 */

/** The library's views: the grid and what takes its place. */
export type LibraryContext = 'grid' | 'single' | 'compare' | 'cull';
export type ShortcutContext = LibraryContext | 'edit';

export const LIBRARY_CONTEXTS: readonly LibraryContext[] = ['grid', 'single', 'compare', 'cull'];

/** The library's commands (`app/commands.ts` runs them). */
export type LibraryCommandId =
  | 'rate-0'
  | 'rate-1'
  | 'rate-2'
  | 'rate-3'
  | 'rate-4'
  | 'rate-5'
  | 'set-aside'
  | 'label-red'
  | 'label-yellow'
  | 'label-green'
  | 'label-blue'
  | 'label-purple'
  | 'move-left'
  | 'move-right'
  | 'move-up'
  | 'move-down'
  | 'extend-left'
  | 'extend-right'
  | 'open-edit'
  | 'open-single'
  | 'open-compare'
  | 'open-cull'
  | 'back'
  | 'select-all'
  | 'select-none'
  | 'delete'
  | 'toggle-info'
  | 'undo-library'
  | 'redo-library'
  | 'copy-edits'
  | 'paste-edits'
  | 'save-sidecars'
  | 'help';

/** The Edit view's own commands; it also answers some of the library's (`EDIT` in their contexts). */
const EDIT_COMMANDS = [
  'undo',
  'redo',
  'fit',
  'actual-size',
  'zoom-in',
  'zoom-out',
  'pan',
  'before',
  'clipping',
  'crop',
  'linear-mask',
  'radial-mask',
  'brush-mask',
  'brush-smaller',
  'brush-larger',
  'show-mask',
  'spot-fixes',
  'delete-spot',
  'right-column',
] as const;
export type EditCommandId = (typeof EDIT_COMMANDS)[number];

export type CommandId = LibraryCommandId | EditCommandId;

const EDIT_ONLY: ReadonlySet<CommandId> = new Set(EDIT_COMMANDS);

export function isLibraryCommand(id: CommandId): id is LibraryCommandId {
  return !EDIT_ONLY.has(id);
}

export interface KeyChord {
  /** `KeyboardEvent.key`, compared case-insensitively for letters. */
  readonly key: string;
  /** Cmd on macOS, Ctrl elsewhere. */
  readonly mod?: boolean;
  /** Held or not, for a letter or a named key; a symbol (`?`, `[`, `+`) already says it. */
  readonly shift?: boolean;
}

export type ShortcutGroup = 'Marks' | 'Moving around' | 'Selection' | 'Views' | 'Edits' | 'Tools' | 'Zoom';

export interface Shortcut {
  readonly id: CommandId;
  readonly chords: readonly KeyChord[];
  readonly description: string;
  readonly group: ShortcutGroup;
  readonly contexts: readonly ShortcutContext[];
  /**
   * Keys the focused photo answers itself (its own key handler), which the
   * dispatcher leaves alone: listed in the help, never matched.
   */
  readonly answeredBy?: 'focused-photo';
  /**
   * Whether a held key's auto-repeats run it again: true in all its
   * contexts, or the contexts listed. Unset, only the first keydown of a
   * held key runs it, so a one-shot command (a mask added, a photo
   * opened, a label flipped) is not run 20–30 times a second (#2010).
   */
  readonly repeats?: true | readonly ShortcutContext[];
}

const ALL = LIBRARY_CONTEXTS;
const VIEWING: readonly ShortcutContext[] = ['grid', 'single', 'cull'];
const EDIT: readonly ShortcutContext[] = ['edit'];

function rate(n: 0 | 1 | 2 | 3 | 4 | 5): Shortcut {
  return {
    id: `rate-${n}`,
    chords: [{ key: String(n) }],
    description: n === 0 ? 'Clear the rating' : `Rate ${n} star${n === 1 ? '' : 's'}`,
    group: 'Marks',
    contexts: ALL,
  };
}

function label(id: CommandId, key: string, colour: string): Shortcut {
  return { id, chords: [{ key }], description: `${colour} label (press again to remove)`, group: 'Marks', contexts: ALL };
}

export const SHORTCUTS: readonly Shortcut[] = [
  rate(0),
  rate(1),
  rate(2),
  rate(3),
  rate(4),
  rate(5),
  { id: 'set-aside', chords: [{ key: 'x' }], description: 'Drop, or bring back', group: 'Marks', contexts: ALL },
  label('label-red', 'r', 'Red'),
  label('label-yellow', 'y', 'Yellow'),
  label('label-green', 'g', 'Green'),
  label('label-blue', 'b', 'Blue'),
  label('label-purple', 'p', 'Purple'),
  // A held arrow moves on through the library's views, which show previews; in the Edit view each move loads a photo, so it moves once a press.
  {
    id: 'move-left',
    chords: [{ key: 'ArrowLeft' }],
    description: 'Previous photo',
    group: 'Moving around',
    contexts: [...VIEWING, 'edit'],
    repeats: VIEWING,
  },
  {
    id: 'move-right',
    chords: [{ key: 'ArrowRight' }],
    description: 'Next photo',
    group: 'Moving around',
    contexts: [...VIEWING, 'edit'],
    repeats: VIEWING,
  },
  { id: 'move-up', chords: [{ key: 'ArrowUp' }], description: 'Photo above', group: 'Moving around', contexts: ['grid'], repeats: true },
  { id: 'move-down', chords: [{ key: 'ArrowDown' }], description: 'Photo below', group: 'Moving around', contexts: ['grid'], repeats: true },
  {
    id: 'extend-left',
    chords: [{ key: 'ArrowLeft', shift: true }],
    description: 'Grow the selection left',
    group: 'Selection',
    contexts: ['grid'],
    repeats: true,
  },
  {
    id: 'extend-right',
    chords: [{ key: 'ArrowRight', shift: true }],
    description: 'Grow the selection right',
    group: 'Selection',
    contexts: ['grid'],
    repeats: true,
  },
  { id: 'open-edit', chords: [{ key: 'Enter' }], description: 'Edit the photo', group: 'Views', contexts: ['grid', 'single', 'cull'] },
  { id: 'open-single', chords: [{ key: ' ' }], description: 'Look at one photo large, and back', group: 'Views', contexts: ['grid', 'single'] },
  { id: 'open-compare', chords: [{ key: 'c' }], description: 'Compare the selected photos', group: 'Views', contexts: ['grid', 'single'] },
  { id: 'open-cull', chords: [{ key: 'f' }], description: 'Full screen (marking a photo moves on to the next)', group: 'Views', contexts: ['grid', 'single'] },
  { id: 'back', chords: [{ key: 'Escape' }], description: 'Go back (a tool or a dialog that is open takes it first)', group: 'Views', contexts: [...ALL, 'edit'] },
  { id: 'toggle-info', chords: [{ key: 'i' }], description: 'Show or hide details', group: 'Views', contexts: ['grid', 'single', 'compare'] },
  { id: 'select-all', chords: [{ key: 'a', mod: true }], description: 'Select every photo shown', group: 'Selection', contexts: ['grid'] },
  { id: 'select-none', chords: [{ key: 'd', mod: true }], description: 'Select none', group: 'Selection', contexts: ['grid'] },
  {
    id: 'delete',
    chords: [{ key: 'Delete' }, { key: 'Backspace' }],
    description: 'Move to the trash',
    group: 'Selection',
    contexts: ['grid', 'single'],
  },
  { id: 'undo-library', chords: [{ key: 'z', mod: true }], description: 'Undo the last change to the library', group: 'Marks', contexts: ALL, repeats: true },
  { id: 'redo-library', chords: [{ key: 'z', mod: true, shift: true }], description: 'Redo', group: 'Marks', contexts: ALL, repeats: true },
  {
    id: 'copy-edits',
    chords: [{ key: 'c', mod: true, shift: true }],
    description: 'Copy edits (choose which)',
    group: 'Edits',
    contexts: ['grid', 'single', 'compare', 'edit'],
  },
  {
    id: 'paste-edits',
    chords: [{ key: 'v', mod: true, shift: true }],
    description: 'Paste the copied edits',
    group: 'Edits',
    contexts: ['grid', 'single', 'compare', 'edit'],
  },
  {
    id: 'save-sidecars',
    chords: [{ key: 'x', mod: true, shift: true }],
    description: 'Save XMP sidecars, for other editors',
    group: 'Edits',
    contexts: ['grid', 'single'],
  },
  { id: 'help', chords: [{ key: '?' }], description: 'Show these shortcuts', group: 'Views', contexts: [...ALL, 'edit'] },

  // The Edit view.
  { id: 'undo', chords: [{ key: 'z', mod: true }], description: 'Undo', group: 'Edits', contexts: EDIT, repeats: true },
  {
    id: 'redo',
    chords: [{ key: 'z', mod: true, shift: true }, { key: 'y', mod: true }],
    description: 'Redo',
    group: 'Edits',
    contexts: EDIT,
    repeats: true,
  },
  { id: 'fit', chords: [{ key: '0', mod: true }], description: 'Fit', group: 'Zoom', contexts: EDIT },
  { id: 'actual-size', chords: [{ key: '1', mod: true }], description: 'Full size (100 %)', group: 'Zoom', contexts: EDIT },
  {
    id: 'zoom-in',
    chords: [{ key: '+' }, { key: '=' }],
    description: 'Zoom in, with the photo focused',
    group: 'Zoom',
    contexts: EDIT,
    answeredBy: 'focused-photo',
  },
  { id: 'zoom-out', chords: [{ key: '-' }], description: 'Zoom out, with the photo focused', group: 'Zoom', contexts: EDIT, answeredBy: 'focused-photo' },
  {
    id: 'pan',
    chords: [{ key: 'ArrowLeft' }, { key: 'ArrowRight' }, { key: 'ArrowUp' }, { key: 'ArrowDown' }],
    description: 'Move a zoomed photo, with the photo focused (Shift for more)',
    group: 'Zoom',
    contexts: EDIT,
    answeredBy: 'focused-photo',
  },
  { id: 'clipping', chords: [{ key: 'j' }], description: 'Clipping warnings', group: 'Views', contexts: EDIT },
  { id: 'before', chords: [{ key: '\\' }], description: 'Before, while held', group: 'Views', contexts: EDIT },
  { id: 'crop', chords: [{ key: 'r' }], description: 'Crop, and Done', group: 'Tools', contexts: EDIT },
  { id: 'linear-mask', chords: [{ key: 'm' }], description: 'Add a linear mask', group: 'Tools', contexts: EDIT },
  { id: 'radial-mask', chords: [{ key: 'm', shift: true }], description: 'Add a radial mask', group: 'Tools', contexts: EDIT },
  { id: 'brush-mask', chords: [{ key: 'b' }], description: 'Add a brush mask', group: 'Tools', contexts: EDIT },
  { id: 'spot-fixes', chords: [{ key: 'h' }], description: 'Spot fixes, and back', group: 'Tools', contexts: EDIT },
  { id: 'brush-smaller', chords: [{ key: '[' }], description: 'Smaller brush, with a brush mask or Spot fixes open', group: 'Tools', contexts: EDIT, repeats: true },
  { id: 'brush-larger', chords: [{ key: ']' }], description: 'Larger brush, with a brush mask or Spot fixes open', group: 'Tools', contexts: EDIT, repeats: true },
  { id: 'show-mask', chords: [{ key: 'o' }], description: 'Show or hide the selected mask, with Masks open', group: 'Tools', contexts: EDIT },
  { id: 'right-column', chords: [{ key: 'p' }], description: 'Hide or show the right column (the histogram and tools)', group: 'Views', contexts: EDIT },
  {
    id: 'delete-spot',
    chords: [{ key: 'Delete' }, { key: 'Backspace' }],
    description: 'Remove the selected spot, with Spot fixes open',
    group: 'Tools',
    contexts: EDIT,
  },
];

export interface KeyInput {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

const LETTER = /^[a-z]$/;

function chordMatches(chord: KeyChord, input: KeyInput): boolean {
  if (input.altKey) return false;
  const mod = input.metaKey || input.ctrlKey;
  if ((chord.mod ?? false) !== mod) return false;
  const key = input.key.length === 1 ? input.key.toLowerCase() : input.key;
  if (key !== chord.key) return false;
  // Shift matters for letters (M and Shift+M, Cmd+Z and Cmd+Shift+Z) and named keys; a symbol or a digit already
  // carries it, and on some layouts a digit needs Shift.
  if (chord.key.length > 1 || LETTER.test(chord.key)) return (chord.shift ?? false) === input.shiftKey;
  return true;
}

/** The command a key press runs in this context, or null. Keys the focused photo answers itself are never matched. */
export function matchShortcut(input: KeyInput, context: ShortcutContext): CommandId | null {
  for (const s of SHORTCUTS) {
    if (s.answeredBy !== undefined || !s.contexts.includes(context)) continue;
    if (s.chords.some((c) => chordMatches(c, input))) return s.id;
  }
  return null;
}

const BY_ID: ReadonlyMap<CommandId, Shortcut> = new Map(SHORTCUTS.map((s) => [s.id, s]));

/** Whether a held key's auto-repeats run this command again in this context (`Shortcut.repeats`). */
export function repeatsIn(id: CommandId, context: ShortcutContext): boolean {
  const repeats = BY_ID.get(id)?.repeats;
  return repeats === true || (repeats !== undefined && repeats.includes(context));
}

/** How a chord is written for people. */
export function formatChord(chord: KeyChord, isMac: boolean): string {
  const names: Record<string, string> = {
    ArrowLeft: '←',
    ArrowRight: '→',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ' ': 'Space',
    Escape: 'Esc',
    Backspace: '⌫',
    '-': '−',
  };
  const key = names[chord.key] ?? (chord.key.length === 1 ? chord.key.toUpperCase() : chord.key);
  const parts: string[] = [];
  if (chord.mod) parts.push(isMac ? '⌘' : 'Ctrl');
  // Shift is part of a letter or named key; for '?' and the like it is implied by the character.
  if (chord.shift && (chord.key.length > 1 || LETTER.test(chord.key))) parts.push(isMac ? '⇧' : 'Shift');
  parts.push(key);
  return parts.join(isMac ? '' : '+');
}

const GROUP_ORDER: readonly ShortcutGroup[] = ['Marks', 'Edits', 'Tools', 'Moving around', 'Selection', 'Zoom', 'Views'];

/** The shortcuts of these views, grouped for their help. */
export function shortcutGroups(
  contexts: readonly ShortcutContext[],
): ReadonlyArray<{ readonly group: ShortcutGroup; readonly items: readonly Shortcut[] }> {
  const shown = SHORTCUTS.filter((s) => s.contexts.some((c) => contexts.includes(c)));
  return GROUP_ORDER.map((group) => ({ group, items: shown.filter((s) => s.group === group) })).filter((g) => g.items.length > 0);
}
