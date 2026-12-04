import type { Color } from '../../types';
import styles from './ColorSwatch.module.css';

interface ColorSwatchProps {
  color: Color;
  size?: 'sm' | 'md' | 'lg';
  onClick?: () => void;
  onDoubleClick?: () => void;
  isActive?: boolean;
  /** What the swatch is for ("Fill color", "Stroke color"). It starts the
   * accessible name, so two swatches side by side can be told apart. */
  label?: string;
}

function colorToCSS(c: Color): string {
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${c.a})`;
}

export function ColorSwatch({
  color,
  size = 'md',
  onClick,
  onDoubleClick,
  isActive = false,
  label = 'Color',
}: ColorSwatchProps) {
  const sizeClass = size === 'sm' ? styles.sm : size === 'lg' ? styles.lg : styles.md;
  const className = [styles.swatch, sizeClass, isActive ? styles.active : '']
    .filter(Boolean)
    .join(' ');

  return (
    <button
      className={className}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      type="button"
      aria-label={`${label}: rgb(${color.r}, ${color.g}, ${color.b})`}
    >
      <div className={styles.color} style={{ '--swatch-color': colorToCSS(color) } as React.CSSProperties} />
    </button>
  );
}
