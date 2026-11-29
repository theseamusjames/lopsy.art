import { useEffect, useRef, type ReactNode } from 'react';
import type { PreviewUrlOptions } from '../../app/hooks';
import { useStripWindow, type StripViewListener } from '../../app/use-strip-window';
import styles from './Filmstrip.module.css';

export interface FilmstripItem {
  /** What the item opens (in the library, a grid tile's id), handed back to `onOpen`. */
  readonly id: string;
  readonly label: string;
  /** An image URL for the thumbnail; null shows the name. Not used when the strip has `thumbnails`. */
  readonly thumbnail: string | null;
}

/** A strip whose thumbnails are read as they come near the view (the library's), not handed over as URLs. */
export interface FilmstripThumbnails {
  /** Item `item`'s picture (a `FilmstripPicture`), read with `read`: its place in the strip, and whether it is near. */
  readonly render: (item: FilmstripItem, read: PreviewUrlOptions) => ReactNode;
  /** Told what is in view: `setThumbnailView`. */
  readonly onView: StripViewListener;
}

export interface FilmstripProps {
  readonly items: readonly FilmstripItem[];
  readonly currentId: string;
  readonly onOpen: (id: string) => void;
  readonly thumbnails?: FilmstripThumbnails | undefined;
}

interface FilmstripPictureProps {
  readonly url: string | null;
  readonly label: string;
}

/** An item's thumbnail once there is one, else its name, in the same box. */
export function FilmstripPicture({ url, label }: FilmstripPictureProps) {
  if (url) return <img className={styles.thumb} src={url} alt={label} draggable={false} decoding="async" />;
  return <span className={styles.name}>{label}</span>;
}

/**
 * The photos of the current view along the bottom of the Edit view (spec
 * 5.4); the open one is marked by a bar as well as its colour. With
 * `thumbnails`, only the items in view and near it read theirs
 * (`useStripWindow`).
 */
export function Filmstrip({ items, currentId, onOpen, thumbnails }: FilmstripProps) {
  const currentRef = useRef<HTMLButtonElement>(null);
  const strip = useStripWindow(thumbnails?.onView);

  useEffect(() => {
    currentRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [currentId]);

  return (
    <nav ref={strip.scrollerRef} className={styles.filmstrip} aria-label="Filmstrip">
      <ul className={styles.list}>
        {items.map((item, index) => {
          const isCurrent = item.id === currentId;
          return (
            <li key={item.id} ref={strip.itemRef(index)}>
              <button
                ref={isCurrent ? currentRef : undefined}
                type="button"
                className={styles.item}
                aria-current={isCurrent ? 'true' : undefined}
                title={item.label}
                onClick={() => onOpen(item.id)}
              >
                {thumbnails ? thumbnails.render(item, strip.read(index)) : <FilmstripPicture url={item.thumbnail} label={item.label} />}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
