import { ClipboardCopy, ClipboardPaste, RotateCcw } from 'lucide-react';
import type { AssetId } from '@lopsy/photos-core/library/types';
import { useUi } from '../../app/store';
import { resetEdits, runCommand } from '../../app/commands';
import { isMac } from '../../app/hooks';
import { formatChord, SHORTCUTS, type CommandId } from '../../shortcuts/registry';
import { Button } from '../Button/Button';
import { PresetMenu } from '../PresetMenu/PresetMenu';
import styles from './GridEdits.module.css';

interface GridEditsProps {
  orderedIds: readonly AssetId[];
  /**
   * Where the group sits. In the gallery's toolbar (the default) it is a
   * row of small buttons. On a phone it is a bar of its own over the foot
   * of the photos, above the size bar: its buttons share the width, a
   * finger tall, and the Presets menu opens upwards.
   */
  placement?: 'toolbar' | 'foot';
}

/** What the gallery does to the selected photos' edits: Copy edits, Paste, Presets and Reset. */
export function GridEdits({ orderedIds, placement = 'toolbar' }: GridEditsProps) {
  const selected = useUi((s) => s.selection.ids.size);
  const focus = useUi((s) => s.selection.focus);
  const single = selected === 1 || (selected === 0 && focus !== null);
  const copied = useUi((s) => s.copiedEdits);
  const isFoot = placement === 'foot';

  return (
    <span className={isFoot ? `${styles.edits} ${styles.foot}` : styles.edits} role="group" aria-label="Edits">
      <Button
        size="sm"
        variant="ghost"
        title={`Copy edits from this photo (${keyOf('copy-edits')})`}
        disabled={!single}
        onClick={() => runCommand('copy-edits', orderedIds)}
      >
        <ClipboardCopy size={14} />
        Copy edits
      </Button>
      <Button
        size="sm"
        variant="ghost"
        title={copied ? `Paste edits from ${copied.sourceName} (${keyOf('paste-edits')})` : 'Paste edits: copy them from a photo first'}
        disabled={!copied || (selected === 0 && !single)}
        onClick={() => runCommand('paste-edits', orderedIds)}
      >
        <ClipboardPaste size={14} />
        Paste
      </Button>
      <PresetMenu disabled={selected === 0 && !single} opensUp={isFoot} />
      <Button
        size="sm"
        variant="ghost"
        title={selected === 0 && !single ? 'Reset to the original: select photos first' : 'Take the selected photos back to the original, every edit off'}
        disabled={selected === 0 && !single}
        onClick={resetEdits}
      >
        <RotateCcw size={14} />
        Reset
      </Button>
    </span>
  );
}

/** A command's first key, as the shortcut help writes it. */
function keyOf(id: CommandId): string {
  const chord = SHORTCUTS.find((s) => s.id === id)?.chords[0];
  return chord ? formatChord(chord, isMac) : '';
}
