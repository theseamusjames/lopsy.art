import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MAX_CURVE_POINTS, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { Json } from '@lopsy/photos-core/library/types';
import type { DevelopEngine } from '../../engine/develop-engine';
import type { Point } from '../../engine/areas';
import { TargetedAdjust } from '../TargetedAdjust/TargetedAdjust';
import type { DocumentSize, StageBox } from '../stage-point';
import { usePhotoTask, type StillCurrent } from '../use-photo-task';
import {
  COLOR_UNITS_PER_PX,
  CURVE_PER_PX,
  colorDragChanges,
  colorTarget,
  curveDragChanges,
  curveTarget,
  dragAmount,
  type ColorTarget,
  type CurveTarget,
  type DragChanges,
  type HueField,
} from '../targeted-adjust';

/** The sections with an on-photo tool. */
export type TargetedSection = 'colorByHue' | 'curves';

/** Document pixels across the square a press reads (its mean): one stray pixel does not decide it. */
const SAMPLE_SIZE = 5;

const FIELD_OPTIONS: readonly { readonly id: HueField; readonly label: string }[] = [
  { id: 'hue', label: 'Hue' },
  { id: 'saturation', label: 'Saturation' },
  { id: 'luminance', label: 'Luminance' },
];

/** What the bar on the photo says while the tool is on and nothing is being dragged. */
export function targetedHint(section: TargetedSection, field: HueField): string {
  return section === 'colorByHue'
    ? `Drag up or down on a colour to change its ${field}; the sliders do it by keyboard · Esc to finish`
    : 'Drag up or down on a tone to lighten or darken it; the curve’s points do it by keyboard · Esc to finish';
}

/** The heading button's description: what the tool does, and what does it by keyboard. */
export function targetedButtonHint(section: TargetedSection): string {
  return section === 'colorByHue'
    ? 'Then press a colour in the photo and drag up or down to change its hue, saturation or luminance, as the open tab says; Escape finishes. The Color by hue sliders do the same by keyboard.'
    : 'Then press a tone in the photo and drag up or down to lighten or darken it on the luminance curve; Escape finishes. The curve’s points and Add point do the same by keyboard.';
}

const GREY_TEXT = 'That spot is almost grey: Color by hue changes colours. Press on a colour.';
const FULL_CURVE_TEXT = `The curve holds ${MAX_CURVE_POINTS} points: press nearer one of them, or remove one in Curves.`;
const UNREAD_TEXT = 'The photo could not be read there. Try again.';

interface Drag {
  readonly id: number;
  readonly section: TargetedSection;
  readonly field: HueField;
  /** The recipe as the press found it: the drag changes it from there. */
  readonly start: Recipe;
  /** Whether the photo pressed is still on show: a drag outlives it in nothing. */
  readonly isCurrent: StillCurrent;
  target: ColorTarget | CurveTarget | null;
  dyUp: number;
  isFine: boolean;
  isReleased: boolean;
}

export interface TargetedAdjustOptions {
  readonly engine: Pick<DevelopEngine, 'sampleAt'> | null;
  /** Names the photo on show: a press's read or drag that outlives its photo is dropped. */
  readonly photoKey: string;
  /** The section whose tool is on, or null. */
  readonly section: TargetedSection | null;
  /** Whether the photo can be pressed now (it is shown, nothing else is over it). */
  readonly isAvailable: boolean;
  readonly box: StageBox | null;
  readonly docSize: DocumentSize | null;
  /** Which of a band's controls Color by hue's tool moves (the section's open tab). */
  readonly field: HueField;
  readonly onFieldChange: (field: HueField) => void;
  /** The edit as saved: where a drag starts. */
  readonly saved: Recipe;
  /** What the screen is drawn with (the edit less hidden sections): what a press reads was drawn with it. */
  readonly shown: Recipe;
  /** The change a drag makes, live (`{}` while it changes nothing yet), or null to put the photo back once it is over. */
  readonly onDraft: (changes: Record<string, Json> | null) => void;
  /** Let go: one history step. */
  readonly onCommit: (changes: Record<string, Json>, label: string) => void;
  /** Escape with no drag under way. */
  readonly onClose: () => void;
  readonly announce: (text: string) => void;
}

/**
 * The on-photo tool of Color by hue and Curves: while one is on, a press
 * on the photo reads the colour there from the engine (the readout's
 * read, as the screen shows it) and a drag up or down from it changes
 * that colour's bands or that tone's point on the luminance curve, live,
 * as one history step when let go. The press's answer may come a frame
 * later (WebGPU): a drag made meanwhile is applied when it comes, and a
 * release made meanwhile commits then.
 */
export function useTargetedAdjust(options: TargetedAdjustOptions): ReactNode {
  const { engine, photoKey, section, isAvailable, box, docSize, field, onFieldChange, announce } = options;
  const latest = useRef(options);
  latest.current = options;
  const beginTask = usePhotoTask(photoKey);
  const drag = useRef<Drag | null>(null);
  const seq = useRef(0);
  const [readout, setReadout] = useState<string | null>(null);

  const isShown = section !== null && isAvailable && box !== null && docSize !== null;

  // The tool went away (another tool, another photo, Before): a drag under way is put back.
  useEffect(() => {
    if (isShown || !drag.current) return;
    drag.current = null;
    latest.current.onDraft(null);
  }, [isShown]);

  useEffect(() => {
    setReadout(null);
  }, [section]);

  useEffect(() => {
    if (!isShown || !section) return;
    announce(
      section === 'colorByHue'
        ? `Press a colour in the photo and drag up or down to change its ${field}, or press Escape. The Color by hue sliders do the same by keyboard.`
        : 'Press a tone in the photo and drag up or down to lighten or darken it on the luminance curve, or press Escape. The curve’s points do the same by keyboard.',
    );
  }, [isShown, section, field, announce]);

  const changesOf = (d: Drag): DragChanges | null => {
    if (!d.target) return null;
    if (d.section === 'colorByHue' && 'shares' in d.target) {
      return colorDragChanges(d.target, d.field, d.start, dragAmount(d.dyUp, COLOR_UNITS_PER_PX, d.isFine));
    }
    if (d.section === 'curves' && 'input' in d.target) {
      return curveDragChanges(d.target, d.start, dragAmount(d.dyUp, CURVE_PER_PX, d.isFine));
    }
    return null;
  };

  const show = (d: Drag) => {
    const out = changesOf(d);
    // Mid-drag the draft stays a draft, empty or not, so the engine stays in its interactive mode until the release.
    if (!out) {
      setReadout(FULL_CURVE_TEXT);
      latest.current.onDraft({});
      return;
    }
    setReadout(out.label);
    latest.current.onDraft(out.changes);
  };

  const finish = (d: Drag) => {
    drag.current = null;
    const out = changesOf(d);
    setReadout(null);
    if (!out) {
      latest.current.onDraft(null);
      latest.current.announce(FULL_CURVE_TEXT);
      return;
    }
    if (Object.keys(out.changes).length === 0) {
      latest.current.onDraft(null);
      return;
    }
    latest.current.onCommit(out.changes, out.label);
    latest.current.announce(out.label);
  };

  const handlePress = (point: Point) => {
    if (!section) return;
    const id = ++seq.current;
    const now = latest.current;
    const d: Drag = { id, section, field: now.field, start: now.saved, isCurrent: beginTask(), target: null, dyUp: 0, isFine: false, isReleased: false };
    drag.current = d;
    const shown = now.shown;
    setReadout(null);
    const read = engine ? engine.sampleAt(point.x, point.y, SAMPLE_SIZE).catch(() => null) : Promise.resolve(null);
    void read.then((rgb) => {
      if (drag.current?.id !== id) return;
      if (!d.isCurrent()) {
        drag.current = null;
        return;
      }
      const refuse = (text: string) => {
        drag.current = null;
        setReadout(text);
        latest.current.announce(text);
      };
      if (!rgb) {
        refuse(UNREAD_TEXT);
        return;
      }
      const target = d.section === 'colorByHue' ? colorTarget(rgb, shown) : curveTarget(rgb, shown);
      if (!target) {
        refuse(GREY_TEXT);
        return;
      }
      d.target = target;
      if (d.isReleased) finish(d);
      else show(d);
    });
  };

  /** The drag under way, if its photo is still on show; one that outlived it is dropped (the new photo has no draft of it). */
  const currentDrag = (): Drag | null => {
    const d = drag.current;
    if (d && !d.isCurrent()) drag.current = null;
    return drag.current;
  };

  const handleDrag = (dyUp: number, isFine: boolean) => {
    const d = currentDrag();
    if (!d) return;
    d.dyUp = dyUp;
    d.isFine = isFine;
    if (d.target) show(d);
  };

  const handleRelease = () => {
    const d = currentDrag();
    if (!d) return;
    d.isReleased = true;
    // Still waiting for the read: it commits when it answers.
    if (d.target) finish(d);
  };

  const handleCancelDrag = () => {
    drag.current = null;
    setReadout(null);
    latest.current.onDraft(null);
    latest.current.announce('Drag cancelled');
  };

  if (!isShown || !section || !box || !docSize) return null;
  return (
    <TargetedAdjust<HueField>
      imageBox={box}
      documentSize={docSize}
      hint={targetedHint(section, field)}
      readout={readout}
      {...(section === 'colorByHue' ? { choice: { label: 'Color by hue adjusts', options: FIELD_OPTIONS, value: field, onChange: onFieldChange } } : {})}
      onPress={handlePress}
      onDrag={handleDrag}
      onRelease={handleRelease}
      onCancelDrag={handleCancelDrag}
      onClose={() => latest.current.onClose()}
    />
  );
}
