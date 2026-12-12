import { useEffect, useRef } from 'react';
import { useUIStore } from '../../app/ui-store';
import { ColorPicker } from '../ColorPicker/ColorPicker';
import styles from './GuideColorPicker.module.css';

/**
 * Popover that edits the guide color — shown when the user clicks the ruler
 * corner swatch. Self-owning: reads its own open/closed state from the
 * ui-store modal slot so nothing in App.tsx has to wire up state, props, or
 * keydown effects for it.
 *
 * Rendered inside the canvas body rather than routed through ModalHost
 * because its positioning is canvas-container-relative, not a fixed
 * overlay.
 */
export function GuideColorPicker() {
  const open = useUIStore((s) => s.modal?.kind === 'guideColor');
  const showRulers = useUIStore((s) => s.showRulers);
  const guideColor = useUIStore((s) => s.guideColor);
  const setGuideColor = useUIStore((s) => s.setGuideColor);
  const closeModalOfKind = useUIStore((s) => s.closeModalOfKind);
  const rootRef = useRef<HTMLDivElement | null>(null);

  // ESC dismisses the picker. The modal slot lets us subscribe only while
  // open, so the keydown listener isn't attached to the document full-time.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeModalOfKind('guideColor');
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, closeModalOfKind]);

  // Stop pointerdowns that originate inside the picker from reaching the
  // window-level handler in useCanvasPointerHandlers that closes the modal.
  // Must be a native DOM listener: React's synthetic-event stopPropagation
  // doesn't stop native listeners attached to window.
  useEffect(() => {
    if (!open) return;
    const node = rootRef.current;
    if (!node) return;
    const stop = (e: PointerEvent) => e.stopPropagation();
    node.addEventListener('pointerdown', stop);
    return () => node.removeEventListener('pointerdown', stop);
  }, [open]);

  // The canvas handler only dismisses on pointerdowns inside the canvas, so
  // opening a menu-bar dropdown would otherwise leave the picker open.
  useEffect(() => {
    if (!open) return;
    const onMenuBarDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (target.closest('nav[aria-label="Application menu"]')) closeModalOfKind('guideColor');
    };
    document.addEventListener('pointerdown', onMenuBarDown, true);
    return () => document.removeEventListener('pointerdown', onMenuBarDown, true);
  }, [open, closeModalOfKind]);

  // The picker hangs off the ruler corner swatch, so it goes with the rulers.
  // It stays reachable with guides hidden: the guide color also draws the
  // rulers' cursor lines and the symmetry center.
  if (!open || !showRulers) return null;

  return (
    <div ref={rootRef} className={styles.guideColorPicker}>
      <ColorPicker color={guideColor} onChange={setGuideColor} />
    </div>
  );
}
