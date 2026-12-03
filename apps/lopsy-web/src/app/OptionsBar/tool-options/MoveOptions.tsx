import { useEditorStore } from '../../editor-store';
import { IconButton } from '@lopsy/ui/IconButton';
import {
  AlignHorizontalJustifyStart,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  RotateCw,
  RotateCcw,
  Maximize2,
} from 'lucide-react';
import type { AlignEdge } from '../../../tools/move/move';
import { TransformControls } from './TransformControls';
import { getLayerTransformBox } from '../../interactions/layer-transform';
import { rotateFromMoveOptions } from '../../interactions/move-transform-buttons';
import { MeshWarpControls } from './MeshWarpControls';
import { commitLiveFloat } from '../../interactions/live-float';
import styles from '../OptionsBar.module.css';

export function MoveOptions() {
  const alignLayer = useEditorStore((s) => s.alignLayer);
  const fitActiveLayerToCanvas = useEditorStore((s) => s.fitActiveLayerToCanvas);

  const handleRotate = (dir: 'cw' | 'ccw') => {
    void rotateFromMoveOptions(dir);
  };

  const handleAlign = (edge: AlignEdge) => {
    // A live multi-layer transform holds the selected layers' pixels; bake
    // it so the align measures and moves what the box shows.
    if (getLayerTransformBox()) commitLiveFloat();
    void alignLayer(edge);
  };

  return (
    <>
      <div className={styles.alignGroup}>
        {([
          ['left', AlignHorizontalJustifyStart, 'Align left'],
          ['center-h', AlignHorizontalJustifyCenter, 'Align center horizontally'],
          ['right', AlignHorizontalJustifyEnd, 'Align right'],
          ['top', AlignVerticalJustifyStart, 'Align top'],
          ['center-v', AlignVerticalJustifyCenter, 'Align center vertically'],
          ['bottom', AlignVerticalJustifyEnd, 'Align bottom'],
        ] as const).map(([edge, Icon, label]) => (
          <IconButton
            size={28}
            key={edge}
            icon={<Icon size={16} />}
            label={label}
            onClick={() => handleAlign(edge)}
          />
        ))}
      </div>
      <div className={styles.separator} />
      <div className={styles.alignGroup}>
        <IconButton
          size={28}
          icon={<RotateCcw size={16} />}
          label="Rotate 90° CCW"
          onClick={() => handleRotate('ccw')}
        />
        <IconButton
          size={28}
          icon={<RotateCw size={16} />}
          label="Rotate 90° CW"
          onClick={() => handleRotate('cw')}
        />
        <IconButton
          size={28}
          icon={<Maximize2 size={16} />}
          label="Fit layer to canvas"
          onClick={() => fitActiveLayerToCanvas()}
        />
      </div>
      <TransformControls />
      <div className={styles.separator} />
      <MeshWarpControls />
    </>
  );
}
