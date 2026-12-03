import { useEffect, useRef, useState } from 'react';
import { clientToStage, type ClientOrigin } from '../stage-point';
import { usePointerDrag } from '../../components/use-pointer-drag';
import styles from './LevelTool.module.css';

export interface LevelToolProps {
  /** The line drawn, in stage pixels (y down). */
  readonly onLine: (a: { x: number; y: number }, b: { x: number; y: number }) => void;
  readonly onCancel: () => void;
}

interface Line {
  readonly a: { x: number; y: number };
  readonly b: { x: number; y: number };
}

/**
 * Straighten by drawing along something that should be level (or
 * upright). Esc cancels. A line the browser takes away before it is let
 * go (to scroll, a second finger) is dropped. It is for the pointer; the
 * Edit view says how to use it, and the Angle slider straightens by
 * keyboard.
 */
export function LevelTool({ onLine, onCancel }: LevelToolProps) {
  const [line, setLine] = useState<Line | null>(null);
  const cancel = useRef(onCancel);
  cancel.current = onCancel;

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancel.current();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  const drag = usePointerDrag<{ readonly origin: ClientOrigin; readonly a: Line['a'] }>({
    onMove: (d, at) => setLine({ a: d.a, b: clientToStage(at.clientX, at.clientY, d.origin) }),
    onEnd: (d, at) => {
      setLine(null);
      onLine(d.a, clientToStage(at.clientX, at.clientY, d.origin));
    },
    onCancel: () => setLine(null),
    coalesce: true,
  });

  return (
    <>
      <svg
        className={styles.levelTool}
        data-testid="level-tool"
        aria-hidden="true"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          const origin = e.currentTarget.getBoundingClientRect();
          const p = clientToStage(e.clientX, e.clientY, origin);
          if (drag.start(e, { origin, a: p })) setLine({ a: p, b: p });
        }}
        {...drag.handlers}
      >
        {line && <line className={styles.line} x1={line.a.x} y1={line.a.y} x2={line.b.x} y2={line.b.y} />}
      </svg>
      <span className={styles.hint}>Draw along something level · Esc to cancel</span>
    </>
  );
}
