import { memo, useMemo } from 'react';
import { gridLines, type GridLine } from './grid-lines';
import styles from './StraightenGrid.module.css';

export interface StraightenGridProps {
  /** The photo's rectangle on the stage, in CSS pixels from the stage's top-left. */
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** One path of the lines: an M and an L for each. */
function pathOf(vertical: readonly GridLine[], horizontal: readonly GridLine[], width: number, height: number): string {
  const v = vertical.map((l) => `M${l.at} 0V${height}`);
  const h = horizontal.map((l) => `M0 ${l.at}H${width}`);
  return [...v, ...h].join('');
}

/**
 * A grid of square cells over the photo while Straighten's angle changes
 * (straighten-grid.ts says when), level with the screen, so lines in the
 * picture can be judged against it. Drawn by the page over the canvas,
 * never by the engine: nothing of it reaches the picture, a preview, an
 * export, the histogram or the pixel readout. Each line is a light
 * hairline on a wider dark one, so it reads on light and dark photos
 * alike; the pair through the centre is a little stronger. It says
 * nothing to a screen reader and takes no pointer or focus.
 */
export const StraightenGrid = memo(function StraightenGrid({ left, top, width, height }: StraightenGridProps) {
  const paths = useMemo(() => {
    const { vertical, horizontal } = gridLines(width, height);
    const isCentre = (l: GridLine) => l.isCentre;
    const isOther = (l: GridLine) => !l.isCentre;
    return {
      all: pathOf(vertical, horizontal, width, height),
      other: pathOf(vertical.filter(isOther), horizontal.filter(isOther), width, height),
      centre: pathOf(vertical.filter(isCentre), horizontal.filter(isCentre), width, height),
    };
  }, [width, height]);
  if (!(width > 0) || !(height > 0)) return null;
  return (
    <svg
      className={styles.grid}
      style={{ left, top, width, height }}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      focusable="false"
      data-testid="straighten-grid"
    >
      <path className={styles.shade} d={paths.all} />
      <path className={styles.line} d={paths.other} />
      <path className={styles.centre} d={paths.centre} />
    </svg>
  );
});
