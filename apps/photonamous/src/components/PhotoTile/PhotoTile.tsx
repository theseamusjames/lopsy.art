import { memo, type MouseEvent } from 'react';
import { Copy, History, ImageOff, Images, Layers, Paintbrush, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import type { AssetId } from '@lopsy/photos-core/library/types';
import { useFindResult, useLibrarySelector, usePreviewState, usePreviewUrl, usePairPartners } from '../../app/hooks';
import { showErrorToast } from '../../app/toasts';
import { useUi } from '../../app/store';
import { editItem } from '../../app/commands';
import { writeDraggedIds } from '../../app/drag';
import { type ItemId, parseItem, versionsByAsset } from '../../library/items';
import { isDefaultRecipe } from '@lopsy/photos-core/library/recipe';
import { LABEL_NAMES } from '../LabelPicker/LabelPicker';
import { Stars } from '../Stars/Stars';
import { ImageCheck } from '../../icons/ImageCheck';
import styles from './PhotoTile.module.css';

const ORIGINAL_STATUS_WORDS = {
  missing: 'Missing original',
  trashed: 'In the trash',
  changed: 'Changed',
} as const;

interface PhotoTileProps {
  itemId: ItemId;
  /** The tile's column in its row, from 1. */
  column: number;
  /** The tile's place among the grid's items, from 0: its thumbnail's turn goes by how near that is to the view. */
  index: number;
  /** False for a tile kept in the page far from the view (the focused photo's row): it shows a thumbnail already here but reads none. */
  loads: boolean;
  selected: boolean;
  focused: boolean;
  /** The grid's one tab stop: the focused photo, else the first in view. Its badges are reachable with Tab too. */
  tabbable: boolean;
  onPick: (id: ItemId, e: MouseEvent) => void;
  onOpen: (id: ItemId) => void;
}

/**
 * The shape of the picture a tile is waiting for, as CSS's aspect-ratio:
 * the thumbnail's own (it follows the crop), else the photo's, else 4:3.
 * The placeholder takes it, so nothing moves when the picture arrives.
 */
function pictureShape(thumb: { width: number; height: number } | null, asset: { width: number | null; height: number | null }): { ratio: string; tall: boolean } {
  const width = thumb?.width || asset.width || 4;
  const height = thumb?.height || asset.height || 3;
  return { ratio: `${width} / ${height}`, tall: height > width };
}

/** What a tile's preview mark is called, as its accessible name and the tile's own name say it. */
const PREVIEW_WORDS = { updating: 'Updating', 'out-of-date': 'Preview out of date', failed: 'Preview not updated' } as const;

/** The out-of-date mark's tooltip: why it waits, or that it waits its turn. */
function outOfDateTitle(reason: string | null): string {
  return `Out of date: ${reason ?? 'this picture waits its turn to be updated to show its edits.'}`;
}

function stars(n: number): string {
  return `${n} star${n === 1 ? '' : 's'}`;
}

export const PhotoTile = memo(function PhotoTile({ itemId, column, index, loads, selected, focused, tabbable, onPick, onOpen }: PhotoTileProps) {
  const { assetId, versionId: ownVersionId } = parseItem(itemId);
  // Each read is of this tile's own data, so a change elsewhere in the library (another photo's rating, an edit, a
  // preview) leaves the tile alone: only what it shows re-renders it.
  const found = useFindResult();
  const burst = found.bursts.get(assetId) ?? 0;
  const documents = found.documents.get(assetId) ?? 0;
  const burstOpen = useUi((s) => s.expandedBursts.has(assetId));
  // Everything in the Set aside list is set aside; dimming it all would hide nothing.
  const inSetAsideList = useUi((s) => s.collection.kind === 'set-aside');
  const asset = useLibrarySelector((v) => v.assets.get(assetId));
  const version = useLibrarySelector((v) => (asset ? v.versions.get(ownVersionId ?? asset.primaryVersionId) : undefined));
  const versions = useLibrarySelector((v) => versionsByAsset(v).get(assetId)?.length ?? 1);
  const partnerId = usePairPartners().get(assetId);
  // The camera's own picture beside the RAW: a JPEG, or a HEIF (Fujifilm's and Sony's RAW+HEIF).
  const partnerIsHeif = useLibrarySelector((v) => (partnerId === undefined ? false : v.assets.get(partnerId)?.format === 'heic'));
  const url = usePreviewUrl(version?.thumb ?? null, 'thumb', { position: index, load: loads });
  const preview = usePreviewState(version);
  if (!asset || !version) return null;
  const isVersionTile = ownVersionId !== null;
  // A photo tile shows the primary version, so for either tile this is whether the version shown has edits.
  const edited = !isDefaultRecipe(version.recipe);
  const paired = partnerId !== undefined;
  const pairedPicture = paired && (asset.format === 'heic' || partnerIsHeif) ? 'HEIF' : 'JPEG';
  const dimmed = asset.setAside && !inSetAsideList;
  const problem = asset.originalStatus !== undefined && asset.originalStatus !== 'ok' ? ORIGINAL_STATUS_WORDS[asset.originalStatus] : null;
  const labelWords = asset.label ? `${LABEL_NAMES[asset.label]} label` : null;
  const inner = tabbable ? 0 : -1;
  const shape = pictureShape(version.thumb, asset);
  const previewWords = preview.state === 'current' ? null : PREVIEW_WORDS[preview.state];
  const failedWhy = preview.reason ?? 'The photo could not be rendered.';

  // What a screen reader says when the tile gets focus. It reads the tile's visible text in the order it is drawn (the
  // picture's name, the label, the stars, then each badge as its button names it), so what is heard and what speech
  // input expects match what is shown (WCAG 2.5.3); what is not drawn as text comes last.
  const name = [
    asset.title || asset.fileName,
    labelWords,
    asset.rating > 0 ? stars(asset.rating) : null,
    problem,
    burst > 1 ? `Burst of ${burst} photos` : null,
    documents > 0 ? `${documents} Lopsy document${documents === 1 ? '' : 's'}` : null,
    paired ? `RAW+${pairedPicture}` : null,
    isVersionTile ? version.name : versions > 1 ? `${versions} versions` : null,
    edited ? 'Edited' : null,
    previewWords,
    asset.setAside ? 'Dropped' : null,
  ]
    .filter((part): part is string => part !== null)
    .join(', ');

  return (
    <div
      className={styles.tile}
      role="gridcell"
      aria-colindex={column}
      aria-selected={selected}
      aria-label={name}
      tabIndex={inner}
      data-focused={focused}
      data-aside={dimmed}
      data-asset-id={isVersionTile ? undefined : asset.id}
      data-version-id={isVersionTile ? version.id : undefined}
      data-item-id={itemId}
      data-rating={asset.rating}
      data-edited={edited}
      data-updating={preview.state === 'updating'}
      data-preview-state={preview.state}
      data-preview-hash={version?.thumb?.recipeHash ?? ''}
      title={isVersionTile ? `${asset.fileName} (${version.name})` : asset.fileName}
      draggable
      onDragStart={(e) => {
        const sel = useUi.getState().selection.ids;
        writeDraggedIds(e.dataTransfer, sel.has(itemId) ? [...sel] : [itemId]);
      }}
      onMouseDown={(e) => {
        if (e.shiftKey) e.preventDefault();
      }}
      onClick={(e) => onPick(itemId, e)}
      onDoubleClick={() => onOpen(itemId)}
    >
      <div className={styles.frame}>
        {url ? (
          <img className={styles.image} src={url} alt={asset.title || asset.fileName} draggable={false} decoding="async" />
        ) : (
          <div className={styles.placeholder} data-tall={shape.tall} style={{ '--picture-shape': shape.ratio } as React.CSSProperties} />
        )}
        {preview.state === 'updating' && (
          <span className={styles.updating} role="img" aria-label="Updating" title="Updating this picture to show its edits">
            <span className={styles.spinner} />
          </span>
        )}
      </div>
      {/* Under the pointer, or on the tile the keyboard is on: the Edit view in one click. */}
      <button type="button" className={styles.edit} tabIndex={inner} aria-label={`Edit ${asset.fileName}`} title="Edit (Enter)" {...press(() => editItem(itemId))}>
        <SlidersHorizontal size={14} />
      </button>
      <div className={styles.overlay}>
        <span className={styles.marks}>
          {asset.label && labelWords && (
            <span className={styles.label} data-label={asset.label} role="img" aria-label={labelWords} title={labelWords} />
          )}
          {asset.rating > 0 && (
            <span className={styles.rating} title={stars(asset.rating)}>
              <Stars rating={asset.rating} size={11} />
            </span>
          )}
        </span>
        <span className={styles.badges}>
          {problem && (
            <span className={`${styles.badge} ${styles.problem}`} title="Check library in Settings for what to do">
              <TriangleAlert size={11} />
              {problem}
            </span>
          )}
          {burst > 1 && (
            <button
              type="button"
              className={`${styles.badge} ${styles.burst}`}
              tabIndex={inner}
              title={burstOpen ? 'Fold this burst back into one photo' : `A burst of ${burst} photos: show them all`}
              aria-label={`Burst of ${burst} photos`}
              aria-expanded={burstOpen}
              {...stackToggle(assetId)}
            >
              <Images size={11} />
              {burst}
            </button>
          )}
          {documents > 0 && (
            <button
              type="button"
              className={`${styles.badge} ${styles.burst}`}
              tabIndex={inner}
              title={
                burstOpen
                  ? 'Fold the Lopsy documents back behind this photo'
                  : `${documents} Lopsy document${documents === 1 ? '' : 's'} made from this photo: show ${documents === 1 ? 'it' : 'them'}`
              }
              aria-label={`${documents} Lopsy document${documents === 1 ? '' : 's'}`}
              aria-expanded={burstOpen}
              {...stackToggle(assetId)}
            >
              <Paintbrush size={11} />
              {documents}
            </button>
          )}
          {paired && (
            <span className={styles.badge} title={`RAW and ${pairedPicture} shot together; the RAW is shown`}>
              <Layers size={11} />
              RAW+{pairedPicture}
            </span>
          )}
          {isVersionTile ? (
            <span className={`${styles.badge} ${styles.versionName}`} title={version.name}>
              {version.name}
            </span>
          ) : (
            versions > 1 && (
              <button
                type="button"
                className={`${styles.badge} ${styles.burst}`}
                tabIndex={inner}
                title={burstOpen ? 'Fold the versions back into one tile' : `${versions} versions: show them all`}
                aria-label={`${versions} versions`}
                aria-expanded={burstOpen}
                {...stackToggle(assetId)}
              >
                <Copy size={11} />
                {versions}
              </button>
            )
          )}
          {preview.state === 'out-of-date' && (
            <span className={`${styles.badge} ${styles.stale}`} role="img" aria-label={PREVIEW_WORDS['out-of-date']} title={outOfDateTitle(preview.reason)}>
              <History size={11} />
            </span>
          )}
          {preview.state === 'failed' && (
            <button
              type="button"
              className={`${styles.badge} ${styles.failed}`}
              tabIndex={inner}
              aria-label={`${PREVIEW_WORDS.failed}: ${failedWhy}`}
              title={`The preview could not be updated to show its edits. ${failedWhy}`}
              {...press(() => showErrorToast(`${asset.fileName}: its preview could not be updated to show its edits. ${failedWhy}`))}
            >
              <ImageOff size={11} />
              Not updated
            </button>
          )}
          {edited && (
            <span className={`${styles.badge} ${styles.edited}`} role="img" aria-label="Edited" title="Edited">
              <ImageCheck size={13} />
            </span>
          )}
        </span>
      </div>
    </div>
  );
});

/** A stack badge's handlers: it opens and folds its stack. */
function stackToggle(assetId: AssetId) {
  return press(() => useUi.getState().toggleBurst(assetId));
}

/**
 * The handlers of a button on a tile. The press is kept from the tile,
 * which is draggable and selects on click, so the button does its own
 * thing every time instead of now and then starting a drag or a selection.
 */
function press(run: () => void) {
  return {
    draggable: false,
    onMouseDown: (e: React.MouseEvent) => {
      e.stopPropagation();
      e.preventDefault();
    },
    onDragStart: (e: React.DragEvent) => {
      e.stopPropagation();
      e.preventDefault();
    },
    onDoubleClick: (e: React.MouseEvent) => e.stopPropagation(),
    onClick: (e: React.MouseEvent) => {
      e.stopPropagation();
      run();
    },
  };
}
