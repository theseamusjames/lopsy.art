import { useEffect, useRef, useState } from 'react';
import { drawStrokeLook, type StrokeLook } from './draw-stroke-look';
import styles from './BrushStrokePreview.module.css';

export function BrushStrokePreview(props: StrokeLook) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [debouncedProps, setDebouncedProps] = useState(props);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedProps(props), 200);
    return () => clearTimeout(id);
  }, [props]);

  useEffect(() => {
    if (canvasRef.current) drawStrokeLook(canvasRef.current, debouncedProps, { margin: 30, largest: 0.6, slant: 0, bend: 0.25 });
  }, [debouncedProps]);

  return (
    <canvas ref={canvasRef} className={styles.canvas} />
  );
}
