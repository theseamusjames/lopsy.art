import { useCallback, useEffect, useRef } from 'react';
import type { PreviewRef, VersionId } from '@lopsy/photos-core/library/types';
import { handleRadioKeys, radioTabIndex } from '@lopsy/ui/a11y/radio-keys';
import { useAnnouncement } from '@lopsy/ui/a11y/use-announcement';
import { usePreviewUrl, useThumbnailStrip, type PreviewUrlOptions } from '../../app/hooks';
import { plural } from '../../import/import-summary';
import styles from './ExportPreview.module.css';

export interface ExportPreviewPhoto {
  readonly versionId: VersionId;
  /** The photo's file name, which names its thumbnail. */
  readonly name: string;
  readonly thumb: PreviewRef | null;
  readonly screen: PreviewRef | null;
}

interface ExportPreviewProps {
  /** The photos being exported, in order. */
  readonly photos: readonly ExportPreviewPhoto[];
  readonly selectedIndex: number;
  readonly onSelect: (index: number) => void;
  /** The export as the engine drew it; null until the first drawing comes (the photo's stored preview shows meanwhile). */
  readonly url: string | null;
  /** A drawing is on its way. */
  readonly isDrawing: boolean;
  /** Why the export could not be drawn, when it could not. */
  readonly error: string | null;
  /** The name the shown photo's file will have. */
  readonly fileName: string | null;
  /** The size of the shown photo's file, as the engine made it. */
  readonly fileSize: { readonly width: number; readonly height: number } | null;
  /** The sizes the exports will be, in a line ("1080 × 1350 | 1350 × 1080"), for the bar under the stage. */
  readonly sizes: string;
  /** Set while the choices cannot be exported: no picture is shown (none would be true), and the stage says so in these words. */
  readonly blocked?: string | null;
}

interface ThumbProps {
  readonly photo: ExportPreviewPhoto;
  readonly index: number;
  readonly isSelected: boolean;
  readonly tabIndex: 0 | -1;
  /** Its place in the strip and whether it is near enough to read (`useThumbnailStrip`). */
  readonly read: PreviewUrlOptions;
  readonly itemRef: (element: HTMLElement | null) => void;
  readonly onSelect: (index: number) => void;
}

function Thumb({ photo, index, isSelected, tabIndex, read, itemRef, onSelect }: ThumbProps) {
  const url = usePreviewUrl(photo.thumb, 'thumb', read);
  return (
    <button
      ref={itemRef}
      type="button"
      role="radio"
      aria-checked={isSelected}
      aria-label={photo.name}
      title={photo.name}
      tabIndex={tabIndex}
      data-index={index}
      className={styles.thumb}
      onClick={() => onSelect(index)}
    >
      {url && <img className={styles.thumbImage} src={url} alt="" draggable={false} />}
    </button>
  );
}

/**
 * What the export will look like: one photo drawn by the engine as the
 * export draws it, with its frame. With several photos a strip of
 * thumbnails along the foot of the stage chooses which is shown (a ring
 * round it, and no tick: every one of them is exported whichever is
 * shown, and a tick would say otherwise). The bar under the stage says how
 * many files the export makes and the sizes they will be.
 */
export function ExportPreview({ photos, selectedIndex, onSelect, url, isDrawing, error, fileName, fileSize, sizes, blocked = null }: ExportPreviewProps) {
  const shown = photos[selectedIndex];
  const stored = usePreviewUrl(shown?.screen ?? shown?.thumb ?? null, shown?.screen ? 'screen' : 'thumb');
  // Only the thumbnails in or near the strip's view are read, through the library's thumbnail queue, those in view first.
  const strip = useThumbnailStrip();
  const stripRef = useRef<HTMLDivElement | null>(null);
  const { scrollerRef } = strip;
  const setStrip = useCallback(
    (element: HTMLDivElement | null) => {
      stripRef.current = element;
      scrollerRef(element);
    },
    [scrollerRef],
  );
  // Said once the size has settled, not for every digit typed.
  const spoken = useAnnouncement(fileSize ? `This photo’s file will be ${fileSize.width} × ${fileSize.height} pixels.` : null, 900);
  const src = url ?? stored;

  // The shown photo's thumbnail stays in view as the keys move through the strip.
  useEffect(() => {
    const strip = stripRef.current;
    const thumb = strip?.children[selectedIndex];
    if (strip && thumb instanceof HTMLElement && typeof thumb.scrollIntoView === 'function') thumb.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selectedIndex]);

  return (
    <section className={styles.pane} aria-label="Preview">
      <div className={styles.stage}>
        <div className={styles.picture} aria-busy={isDrawing} data-pending={url === null}>
          {blocked !== null ? (
            <span className={styles.empty}>{blocked}</span>
          ) : src ? (
            <img
              className={styles.image}
              src={src}
              alt={fileName ? `Preview of ${fileName}` : 'Preview'}
              draggable={false}
              data-testid="export-preview-image"
              data-file-size={url !== null && fileSize ? `${fileSize.width}x${fileSize.height}` : undefined}
            />
          ) : (
            <span className={styles.empty}>{isDrawing ? 'Drawing the preview…' : ''}</span>
          )}
        </div>
        {photos.length > 1 && (
          <div
            ref={setStrip}
            className={styles.strip}
            role="radiogroup"
            aria-label={`Photo to preview. All ${photos.length} are exported.`}
            onKeyDown={(e) => handleRadioKeys(e, onSelect)}
          >
            {photos.map((photo, index) => (
              <Thumb
                key={photo.versionId}
                photo={photo}
                index={index}
                isSelected={index === selectedIndex}
                tabIndex={radioTabIndex(index, selectedIndex)}
                read={strip.read(index)}
                itemRef={strip.itemRef(index)}
                onSelect={onSelect}
              />
            ))}
          </div>
        )}
      </div>
      <div className={styles.bar}>
        <span data-testid="export-count">{plural(photos.length, 'export')}</span>
        <span className={styles.sizes} data-testid="export-file-size">
          {sizes}
        </span>
      </div>
      {error !== null && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <p className={styles.srOnly} role="status">
        {spoken}
      </p>
    </section>
  );
}
