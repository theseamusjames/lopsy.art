import { useEffect, useRef, useState } from 'react';
import type { LibrarySession, VersionId } from '@lopsy/photos-core/library/types';
import type { ExportSettings } from '@lopsy/photos-core/export/types';
import { getBackend } from '../../app/backend-registry';
import type { ExportPreview } from '../../engine/export-renderer';
import { previewLongEdge } from '../../library/export-form';

/** The preview's long edge: what its pane shows on a dense screen. The Fit view's, and the most the 100 % view asks for. */
export const PREVIEW_LONG_EDGE = 1200;

/** How long the settings stand before the preview is drawn again, so a number being typed draws once. */
const SETTLE_MS = 180;

export interface ExportPreviewState {
  /** An object URL of the drawing; null until the first comes. */
  readonly url: string | null;
  /** The size of the file the export would write, where the photo lies in it, and what the drawing shows (its view, crop, sharpening, gamut warning). */
  readonly drawn: Omit<ExportPreview, 'blob'> | null;
  readonly isDrawing: boolean;
  readonly error: string | null;
}

/** What the preview shows besides the settings: never part of `ExportSettings`, never remembered. */
export interface ExportPreviewViewOptions {
  /** Fit: the whole file scaled to the stage; actual: a centre crop at the file's own pixels (100 %). */
  readonly view: 'fit' | 'actual';
  /** The colours outside the file's space shown in grey. */
  readonly gamutWarning: boolean;
  /** The stage's long side in device pixels, once measured: what the 100 % view's crop may fill. */
  readonly stageLongEdge: number | null;
}

const NOTHING: ExportPreviewState = { url: null, drawn: null, isDrawing: false, error: null };

/**
 * The Export dialog's preview of one photo: asked of the engine (the
 * backend's `renderExportPreview`) whenever `key` changes, after it has
 * stood a moment. `key` is the part of the settings a preview shows (the
 * frame, the size, a watermark, the sharpening, the view and the gamut
 * warning), so a change of quality or file name draws nothing. The last
 * drawing stays up while the next is made; one for another photo does
 * not. Nothing is drawn while `isPaused` (an export is using the engine).
 * In the 100 % view a change of the stage's size draws again too, since
 * the crop fills it.
 */
export function useExportPreview(
  session: LibrarySession,
  versionId: VersionId | undefined,
  settings: ExportSettings,
  key: string,
  isPaused: boolean,
  options: ExportPreviewViewOptions,
): ExportPreviewState {
  const [state, setState] = useState<ExportPreviewState>(NOTHING);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const longEdge = previewLongEdge(options.view, options.stageLongEdge, PREVIEW_LONG_EDGE);
  const shownFor = useRef<VersionId | undefined>(undefined);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    if (versionId === undefined || isPaused) {
      // Nothing is on its way: a drawing given up for an export is asked for again when the export ends.
      setState((s) => (s.isDrawing ? { ...s, isDrawing: false } : s));
      return;
    }
    // Another photo: its stored preview shows until its own drawing comes.
    if (shownFor.current !== versionId) {
      shownFor.current = versionId;
      setState({ ...NOTHING, isDrawing: true });
    } else setState((s) => ({ ...s, isDrawing: true }));
    const abort = new AbortController();
    const timer = setTimeout(() => {
      const { view, gamutWarning } = optionsRef.current;
      getBackend()
        .renderExportPreview(session, versionId, settingsRef.current, longEdge, abort.signal, { view, gamutWarning })
        .then(({ blob, ...drawn }) => {
          if (abort.signal.aborted) return;
          const url = URL.createObjectURL(blob);
          const previous = urlRef.current;
          urlRef.current = url;
          setState({ url, drawn, isDrawing: false, error: null });
          if (previous) URL.revokeObjectURL(previous);
        })
        .catch((error: unknown) => {
          if (abort.signal.aborted) return;
          const message = error instanceof Error && error.message ? error.message : String(error);
          setState((s) => ({ ...s, isDrawing: false, error: `The preview could not be drawn: ${message}` }));
        });
    }, SETTLE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [session, versionId, key, isPaused, longEdge]);

  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );

  // A drawing of the last photo is never shown as this one's.
  return shownFor.current === versionId ? state : NOTHING;
}
