import { memo } from 'react';
import { useReadout, type ReadoutStore } from './use-pixel-readout';
import styles from './EditView.module.css';

/** The colour under the pointer, over the photo: its own component, so a new colour renders it alone. */
export const PixelReadout = memo(function PixelReadout({ store, photoKey }: { readonly store: ReadoutStore; readonly photoKey: string }) {
  const rgb = useReadout(store, photoKey);
  if (!rgb) return null;
  return (
    <span className={styles.pixelReadout} data-testid="pixel-readout">
      R {rgb[0]} G {rgb[1]} B {rgb[2]}
    </span>
  );
});
