import type { RecipeValues } from '@lopsy/photos-core/library/recipe';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { componentPath } from '@lopsy/photos-core/library/recipe';
import type { DevelopEngine } from '../../engine/develop-engine';
import type { Point } from '../../engine/areas';
import { RangePicker } from '../RangePicker/RangePicker';
import { pickStepLabel, pickedRange, type RangeComponent } from '../range-edit';
import type { DocumentSize, StageBox } from '../stage-point';
import { usePhotoTask } from '../use-photo-task';

/** Document pixels round the click that a pick reads: a small patch, so one stray pixel does not decide it. */
const PICK_RADIUS = 3;

/** The range a click on the photo picks for: the open mask's selected component, when it is a brightness or colour range. */
export interface RangeTarget {
  readonly areaId: string;
  readonly component: RangeComponent;
  /** The mask's name, for history steps ("Mask 1: pick brightness"). */
  readonly label: string;
}

export interface RangePickerOptions {
  readonly engine: Pick<DevelopEngine, 'sampleMaskReference'> | null;
  /** Names the photo on show: a sample that answers after another photo is shown is dropped. */
  readonly photoKey: string;
  /** Null while no range is selected in the open Mask panel; the picker ends when this changes. */
  readonly target: RangeTarget | null;
  /** Whether the photo can be clicked now (it is shown, nothing else is over it, the mask is not hidden). */
  readonly isAvailable: boolean;
  /** The document's size: the handles' own. Where it is on the stage is the stage's, given to `overlay`. */
  readonly docSize: DocumentSize | null;
  readonly onCommit: (changes: RecipeValues, label: string) => void;
  readonly announce: (text: string) => void;
}

export interface RangePickerState {
  /** Whether the selected range's picker is on (the panel's Pick from photo). */
  readonly isPicking: boolean;
  readonly setPicking: (isOn: boolean) => void;
  /** Turns the picker on for a range that is being added, before it is the target. */
  readonly startFor: (areaId: string, componentId: string) => void;
  /** The picker over the photo, where the document is on the stage (`box`); null when it is off. */
  readonly overlay: (box: StageBox | null) => ReactNode;
}

const keyOf = (areaId: string, componentId: string) => `${areaId}\u0000${componentId}`;

/**
 * Picking a range mask from the photo: on for one range, it covers the
 * photo until a click, Escape, or the range stops being the selected one
 * (another mask, another component, the panel closed). A click reads the
 * photo before any edit there and sets the range from it, as one step.
 */
export function useRangePicker({ engine, photoKey, target, isAvailable, docSize, onCommit, announce }: RangePickerOptions): RangePickerState {
  const [picking, setPickingKey] = useState<string | null>(null);
  // The sample answers later: what it commits through is the Edit view's as it is then, so a step made meanwhile is kept.
  const latest = useRef({ onCommit, announce });
  latest.current = { onCommit, announce };
  const beginTask = usePhotoTask(photoKey);
  const targetKey = target ? keyOf(target.areaId, target.component.id) : null;
  const isPicking = picking !== null && picking === targetKey;

  useEffect(() => {
    if (picking !== null && picking !== targetKey) setPickingKey(null);
  }, [picking, targetKey]);

  const isShown = isPicking && isAvailable && docSize !== null;
  useEffect(() => {
    if (isShown) announce('Click what the mask should cover in the photo, or press Escape. The range sliders set it by keyboard.');
  }, [isShown, announce]);

  const handlePick = async (point: Point) => {
    if (!target) return;
    const { areaId, component, label } = target;
    setPickingKey(null);
    const isCurrent = beginTask();
    const sample = await engine?.sampleMaskReference(point.x, point.y, PICK_RADIUS);
    if (!sample || !isCurrent()) return;
    latest.current.onCommit({ [`${componentPath(areaId, component.id)}range`]: { ...pickedRange(component, sample) } }, pickStepLabel(label, component.kind));
    latest.current.announce(`${label} set from the picked spot.`);
  };

  const overlay = (box: StageBox | null) =>
    isShown && box && docSize ? (
      <RangePicker imageBox={box} documentSize={docSize} onPick={(p) => void handlePick(p)} onCancel={() => setPickingKey(null)} />
    ) : null;

  return {
    isPicking,
    setPicking: (isOn) => setPickingKey(isOn ? targetKey : null),
    startFor: (areaId, componentId) => setPickingKey(keyOf(areaId, componentId)),
    overlay,
  };
}
