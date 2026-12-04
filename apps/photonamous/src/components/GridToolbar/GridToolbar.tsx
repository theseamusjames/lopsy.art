import { useMemo } from 'react';
import { CopyPlus, FileCode2, Info, Layers, Paintbrush, Trash2 } from 'lucide-react';
import { useUi } from '../../app/store';
import { newVersion, openFocusedInLopsy, reportFocusedLopsyRefusal, saveSidecars } from '../../app/commands';
import { useLopsyRefusal } from '../../app/hooks';
import { GridEdits } from '../GridEdits/GridEdits';
import { itemAssets, type ItemId } from '../../library/items';
import { plural } from '../../import/import-summary';
import { MoreMenu } from '../MoreMenu/MoreMenu';
import { formatChord, SHORTCUTS, type CommandId } from '../../shortcuts/registry';
import { isMac } from '../../app/hooks';
import { useIsMobile } from '../../app/mobile';
import { Button } from '@lopsy/ui/Button';
import { IconButton } from '@lopsy/ui/IconButton';
import { useCollectionTitle } from './collection-title';
import styles from './GridToolbar.module.css';

interface GridToolbarProps {
  orderedIds: readonly ItemId[];
}

export function GridToolbar({ orderedIds }: GridToolbarProps) {
  const title = useCollectionTitle();
  const groupBursts = useUi((s) => s.groupBursts);
  const setGroupBursts = useUi((s) => s.setGroupBursts);
  const collection = useUi((s) => s.collection);
  const selected = useUi((s) => s.selection.ids.size);
  const focus = useUi((s) => s.selection.focus);
  const single = selected === 1 || (selected === 0 && focus !== null);
  const infoOpen = useUi((s) => s.infoOpen);
  const toggleInfo = useUi((s) => s.toggleInfo);
  // On a phone the details are a drawer over the library, which this button opens.
  const isMobile = useIsMobile();
  const isDetailsDrawerOpen = useUi((s) => s.mobilePanel === 'details');
  const askDelete = useUi((s) => s.askDelete);
  const lopsyRefusal = useLopsyRefusal();

  // Photos, not tiles: an open stack's version tiles are versions of photos already counted.
  const photoCount = useMemo(() => itemAssets(orderedIds).length, [orderedIds]);

  return (
    <div className={styles.toolbar}>
      <div className={styles.heading}>
        <h1 className={styles.title} tabIndex={-1}>
          {title}
        </h1>
        {/* A status: the count is announced when a filter, a search or the selection changes it. */}
        <span className={styles.count} role="status">
          {plural(photoCount, 'photo')}
          {selected > 0 && ` · ${selected.toLocaleString()} selected`}
        </span>
        {collection.kind === 'set-aside' && orderedIds.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => askDelete(itemAssets(orderedIds))}>
            <Trash2 size={13} />
            Delete dropped photos
          </Button>
        )}
      </div>

      <div className={styles.controls}>
        {/* On a phone the edits are a bar of their own over the foot of the photos (LibraryScreen). */}
        {!isMobile && <GridEdits orderedIds={orderedIds} />}
        <span className={`${styles.views} ${styles.end}`}>
          {isMobile ? (
            <IconButton
              label="Details"
              icon={<Info size={16} />}
              active={isDetailsDrawerOpen}
              aria-haspopup="dialog"
              aria-expanded={isDetailsDrawerOpen}
              onClick={(e) => {
                // Safari does not focus a button it clicks: the drawer gives focus back here when it closes.
                e.currentTarget.focus();
                useUi.getState().setMobilePanel('details');
              }}
            />
          ) : (
            <IconButton
              label={`Details (${keyOf('toggle-info')})`}
              icon={<Info size={16} />}
              pressed={infoOpen}
              onClick={toggleInfo}
            />
          )}
          <MoreMenu
            items={[
              {
                label: 'New version',
                hint: single ? 'Another edit of this photo, the original untouched' : 'Select one photo first',
                icon: <CopyPlus size={14} />,
                disabled: !single,
                run: newVersion,
              },
              {
                label: 'Edit in Lopsy',
                hint: !single ? 'Select one photo first' : (lopsyRefusal ?? 'With layers, painting and text'),
                icon: <Paintbrush size={14} />,
                disabled: !single || lopsyRefusal !== null,
                ...(single && lopsyRefusal !== null ? { onDisabledPress: reportFocusedLopsyRefusal } : {}),
                run: openFocusedInLopsy,
              },
              {
                label: 'Save XMP sidecars',
                hint: selected > 0 || focus !== null ? 'Ratings, labels, keywords and basic edits, for other editors' : 'Select photos first',
                icon: <FileCode2 size={14} />,
                disabled: selected === 0 && focus === null,
                run: () => void saveSidecars(),
              },
              {
                label: 'Group bursts',
                hint: 'Shots taken in quick succession show as one',
                icon: <Layers size={14} />,
                checked: groupBursts,
                run: () => setGroupBursts(!groupBursts),
              },
            ]}
          />
        </span>
      </div>
    </div>
  );
}

/** A command's first key, as the shortcut help writes it. */
function keyOf(id: CommandId): string {
  const chord = SHORTCUTS.find((s) => s.id === id)?.chords[0];
  return chord ? formatChord(chord, isMac) : '';
}
