import { useEditorStore } from '../../editor-store';
import { useUIStore } from '../../ui-store';
import { IconButton } from '@lopsy/ui/IconButton';
import { FlipHorizontal2, FlipVertical2 } from 'lucide-react';
import type { TransformMode } from '../../../tools/transform/transform';
import type { TextTransformMode } from '../../ui-store';
import {
  flipFromMoveOptions,
  setTransformModeFromMoveOptions,
  wantsLayerTransform,
} from '../../interactions/move-transform-buttons';
import styles from './TransformControls.module.css';

const MODES: { id: TransformMode; label: string }[] = [
  { id: 'free', label: 'Free' },
  { id: 'skew', label: 'Skew' },
  { id: 'distort', label: 'Distort' },
  { id: 'perspective', label: 'Perspective' },
];

/** Whether the Move tool frames the selected layers (no marquee, several layers or a group). */
function useWantsLayerTransform(): boolean {
  const selectionActive = useEditorStore((s) => s.selection.active);
  const layers = useEditorStore((s) => s.document.layers);
  const selectedIds = useEditorStore((s) => s.document.selectedLayerIds);
  return wantsLayerTransform(selectionActive, layers, selectedIds ?? []);
}

const TEXT_MODES: { id: TextTransformMode; label: string }[] = [
  { id: 'free', label: 'Free' },
  { id: 'skew', label: 'Skew' },
];

export function TransformControls() {
  const selectionActive = useEditorStore((s) => s.selection.active);
  const isLiveTextActive = useEditorStore((s) => {
    const layer = s.document.layers.find((l) => l.id === s.document.activeLayerId);
    return layer?.type === 'text' && !layer.pathId;
  });
  const transform = useUIStore((s) => s.transform);
  const layerTransformMode = useUIStore((s) => s.layerTransformMode);
  const isLayerBox = useWantsLayerTransform();
  const textMode = useUIStore((s) => s.textTransformMode);
  const setTextMode = useUIStore((s) => s.setTextTransformMode);
  // Several selected layers get the shared box; one text layer gets its own.
  const showsTextModes = isLiveTextActive && !isLayerBox;

  if (!selectionActive && !isLayerBox && !isLiveTextActive) return null;

  const currentMode = isLayerBox ? layerTransformMode : (transform?.mode ?? 'free');

  const handleModeChange = (mode: TransformMode) => {
    setTransformModeFromMoveOptions(mode, isLayerBox);
  };

  const handleFlip = (axis: 'horizontal' | 'vertical') => {
    void flipFromMoveOptions(axis, isLayerBox);
  };

  return (
    <div className={styles.container}>
      <div className={styles.group}>
        <IconButton
          size={28}
          icon={<FlipHorizontal2 size={16} />}
          label="Flip Horizontal"
          onClick={() => handleFlip('horizontal')}
        />
        <IconButton
          size={28}
          icon={<FlipVertical2 size={16} />}
          label="Flip Vertical"
          onClick={() => handleFlip('vertical')}
        />
      </div>
      {showsTextModes && (
        <div className={styles.modeGroup}>
          {TEXT_MODES.map(({ id, label }) => (
            <button
              key={id}
              className={`${styles.modeButton} ${textMode === id ? styles.active : ''}`}
              onClick={() => setTextMode(id)}
              type="button"
              aria-pressed={textMode === id}
              aria-label={`Transform mode: ${label}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {(transform || isLayerBox) && !showsTextModes && (
        <div className={styles.modeGroup}>
          {MODES.map(({ id, label }) => (
            <button
              key={id}
              className={`${styles.modeButton} ${currentMode === id ? styles.active : ''}`}
              onClick={() => handleModeChange(id)}
              type="button"
              aria-pressed={currentMode === id}
              aria-label={`Transform mode: ${label}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
