import { memo, useCallback, useEffect, useRef, type CSSProperties } from 'react';
import { Palette, ZoomIn } from 'lucide-react';
import type { PreviewRef, VersionId } from '@lopsy/photos-core/library/types';
import { handleRadioKeys, radioTabIndex } from '@lopsy/ui/a11y/radio-keys';
import { useAnnouncement } from '@lopsy/ui/a11y/use-announcement';
import { usePreviewUrl, useThumbnailStrip } from '../../app/hooks';
import { plural } from '../../import/import-summary';
import { IconButton } from '../IconButton/IconButton';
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
  /** What the engine's drawing shows: its view, and for 100 % the part of the photo it is; null until the first drawing comes. */
  readonly drawn?: DrawnView | null;
  /** The 100 % toggle: pressed shows a part of the photo at the file's own pixels. */
  readonly isActualSize?: boolean;
  readonly onActualSizeChange?: (isActualSize: boolean) => void;
  /** The gamut warning toggle; left out, there is none. */
  readonly gamut?: GamutToggle;
  /** The picture area's long side in device pixels, as it is laid out and whenever it changes: what the 100 % view's crop may fill. */
  readonly onStageSize?: (longEdge: number) => void;
}

/** What one engine drawing shows (`ExportPreview` from the renderer). */
export interface DrawnView {
  readonly view: 'fit' | 'actual';
  /** In the 100 % view, the part of the photo drawn, in the file's pixels. */
  readonly crop: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null;
  readonly showsGamutWarning: boolean;
}

export interface GamutToggle {
  /** Its name, for the colours chosen: "Show colours outside sRGB". */
  readonly label: string;
  /** Why it cannot be used for these choices, or null when it can. */
  readonly unavailable: string | null;
  readonly isPressed: boolean;
  readonly onChange: (isPressed: boolean) => void;
  /** Said once a drawing with the warning comes: the grey is colour alone ("Colours outside sRGB are shown in grey."). */
  readonly shownWords: string;
}

/**
 * The most thumbnails the strip holds: the first ones, then a line that
 * says how many more are exported. Every key and progress notice
 * re-renders the dialog, and a strip of thousands would be redrawn each
 * time on the thread the export runs on.
 */
export const MAX_STRIP_THUMBS = 200;

interface ThumbProps {
  readonly name: string;
  readonly thumb: PreviewRef | null;
  readonly index: number;
  readonly isSelected: boolean;
  readonly tabIndex: 0 | -1;
  /** Whether it is near enough the strip's view to read (`useThumbnailStrip`). */
  readonly load: boolean;
  /** The strip's own list of reads. */
  readonly list: string;
  readonly itemRef: (element: HTMLElement | null) => void;
  readonly onSelect: (index: number) => void;
}

/** One thumbnail; its props are values and stable callbacks, so a render of the dialog redraws only those that changed. */
const Thumb = memo(function Thumb({ name, thumb, index, isSelected, tabIndex, load, list, itemRef, onSelect }: ThumbProps) {
  const url = usePreviewUrl(thumb, 'thumb', { position: index, load, list });
  return (
    <button
      ref={itemRef}
      type="button"
      role="radio"
      aria-checked={isSelected}
      aria-label={name}
      title={name}
      tabIndex={tabIndex}
      data-index={index}
      className={styles.thumb}
      onClick={() => onSelect(index)}
    >
      {url && <img className={styles.thumbImage} src={url} alt="" draggable={false} />}
    </button>
  );
});

/** Tells `onStageSize` the element's content box's long side in device pixels, now and as it changes. */
function useStageSize(onStageSize: ((longEdge: number) => void) | undefined): (element: HTMLDivElement | null) => void {
  const report = useRef(onStageSize);
  report.current = onStageSize;
  const observer = useRef<ResizeObserver | null>(null);
  return useCallback((element: HTMLDivElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!element || typeof ResizeObserver === 'undefined') return;
    let last = 0;
    observer.current = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      const edge = Math.round(Math.max(width, height) * (window.devicePixelRatio || 1));
      if (edge === last || edge <= 0) return;
      last = edge;
      report.current?.(edge);
    });
    observer.current.observe(element);
  }, []);
}

/**
 * What the export will look like: one photo drawn by the engine as the
 * export draws it, with its frame. With several photos a strip of
 * thumbnails along the foot of the stage chooses which is shown (a ring
 * round it, and no tick: every one of them is exported whichever is
 * shown, and a tick would say otherwise). The bar under the stage says how
 * many files the export makes and the sizes they will be, and holds two
 * toggles: 100 % (a part of the photo at the file's own pixels, one to a
 * device pixel, where sharpening shows) and the gamut warning (the
 * colours the file's space cannot hold, in grey). Neither is a setting of
 * the export.
 */
export function ExportPreview({
  photos,
  selectedIndex,
  onSelect,
  url,
  isDrawing,
  error,
  fileName,
  fileSize,
  sizes,
  blocked = null,
  drawn = null,
  isActualSize = false,
  onActualSizeChange,
  gamut,
  onStageSize,
}: ExportPreviewProps) {
  const shown = photos[selectedIndex];
  const setPicture = useStageSize(onStageSize);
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
  // Once for each drawing that turns the warning on (the grey is colour alone); empty for one without, so the next with it is said again.
  const gamutSpoken = useAnnouncement(url !== null && drawn !== null && gamut ? (drawn.showsGamutWarning ? gamut.shownWords : '') : null, 300);
  const src = url ?? stored;
  // The engine's 100 % drawing: laid out at its own pixels, one to a device pixel, never scaled up; the stage does not scroll.
  const crop = url !== null && drawn?.view === 'actual' ? drawn.crop : null;
  const scale = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  const actualStyle: CSSProperties | undefined = crop ? { width: `${crop.width / scale}px`, height: `${crop.height / scale}px` } : undefined;
  const name = fileName ?? 'the photo';

  // The shown photo's thumbnail stays in view as the keys move through the strip.
  useEffect(() => {
    const strip = stripRef.current;
    const thumb = strip?.children[selectedIndex];
    if (strip && thumb instanceof HTMLElement && typeof thumb.scrollIntoView === 'function') thumb.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selectedIndex]);

  return (
    <section className={styles.pane} aria-label="Preview">
      <div className={styles.stage}>
        <div ref={setPicture} className={styles.picture} aria-busy={isDrawing} data-pending={url === null}>
          {blocked !== null ? (
            <span className={styles.empty}>{blocked}</span>
          ) : src ? (
            <img
              className={crop ? `${styles.image} ${styles.actual}` : styles.image}
              style={actualStyle}
              src={src}
              alt={crop ? `Part of ${name} at full size, 100 %` : fileName ? `Preview of ${fileName}` : 'Preview'}
              draggable={false}
              data-testid="export-preview-image"
              data-file-size={url !== null && fileSize ? `${fileSize.width}x${fileSize.height}` : undefined}
              data-view={url !== null && drawn ? drawn.view : undefined}
              data-crop={crop ? `${crop.width}x${crop.height}` : undefined}
              data-gamut-warning={url !== null && drawn ? String(drawn.showsGamutWarning) : undefined}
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
            {photos.slice(0, MAX_STRIP_THUMBS).map((photo, index) => (
              <Thumb
                key={photo.versionId}
                name={photo.name}
                thumb={photo.thumb}
                index={index}
                isSelected={index === selectedIndex}
                tabIndex={radioTabIndex(index, selectedIndex)}
                load={strip.isNear(index)}
                list={strip.list}
                itemRef={strip.itemRef(index)}
                onSelect={onSelect}
              />
            ))}
            {photos.length > MAX_STRIP_THUMBS && (
              <span className={styles.more} data-testid="export-strip-more">
                and {(photos.length - MAX_STRIP_THUMBS).toLocaleString()} more
              </span>
            )}
          </div>
        )}
      </div>
      <div className={styles.bar}>
        <span data-testid="export-count">{plural(photos.length, 'export')}</span>
        <span className={styles.sizes} data-testid="export-file-size">
          {sizes}
        </span>
        <span className={styles.toggles}>
          {onActualSizeChange && (
            <IconButton
              size="sm"
              label="Show at 100 %"
              icon={<ZoomIn size={14} aria-hidden />}
              pressed={isActualSize}
              onClick={() => onActualSizeChange(!isActualSize)}
            />
          )}
          {gamut && (
            <IconButton
              size="sm"
              label={gamut.label}
              icon={<Palette size={14} aria-hidden />}
              pressed={gamut.unavailable === null && gamut.isPressed}
              {...(gamut.unavailable !== null ? { unavailable: gamut.unavailable } : {})}
              onClick={() => gamut.onChange(!gamut.isPressed)}
            />
          )}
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
      <p className={styles.srOnly} role="status">
        {gamutSpoken}
      </p>
    </section>
  );
}
