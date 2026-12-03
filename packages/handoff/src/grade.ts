/**
 * Grade a layer (spec 6.12, L5): Lopsy sends one raster layer to Photonamous'
 * Edit view and gets it back graded. Lopsy opens Photonamous at `?grade=<id>`;
 * the Photonamous page says ready, receives the layer, and answers once with the
 * graded pixels and recipe (Done) or with nothing (Cancel).
 */

import {
  browserWindow,
  createHandoffId,
  HandoffError,
  listen,
  protocolMismatch,
  resolveAppUrl,
  waitForMessage,
  withParam,
  type HandoffPeer,
  type HandoffWindow,
} from './channel.ts';
import {
  GRADE_PARAM,
  GRADE_WINDOW_NAME,
  MAX_FILE_BYTES,
  MAX_RECIPE_JSON,
  PROTOCOL_VERSION,
  pngDimensions,
  isHandoffId,
  parseGradeRecipe,
  parseLopsyGrade,
  parsePhotosGraded,
  parsePhotosReady,
  type GradeLayer,
  type GradeRecipe,
  type LopsyGradeMessage,
  type PhotosGradedMessage,
  type PhotosReadyMessage,
} from './messages.ts';

// ---- Lopsy's side ------------------------------------------------------

export type GradeResult =
  | { readonly kind: 'graded'; readonly png: ArrayBuffer; readonly recipe: GradeRecipe }
  | { readonly kind: 'cancelled' };

export interface GradeInPhotosOptions {
  /** Photonamous' URL (`VITE_PHOTONAMOUS_URL`). Its origin is the only one trusted. */
  readonly photosUrl: string;
  /**
   * The layer, or a promise of it: Photonamous is opened at once, inside the
   * click that allows the popup. Its pixels are transferred.
   */
  readonly layer: GradeLayer | Promise<GradeLayer>;
  readonly timeouts?: {
    /** For Photonamous to load and say ready. Default 60 s. */
    readonly readyMs?: number;
    /** For the user to finish grading. Default 24 h. */
    readonly gradeMs?: number;
  };
  readonly window?: HandoffWindow;
}

/**
 * Opens Photonamous to grade a layer and resolves with the graded pixels and
 * recipe, or `cancelled` when the user pressed Cancel or closed the tab.
 * Rejects when Photonamous cannot be opened or does not load.
 */
export async function gradeInPhotos(options: GradeInPhotosOptions): Promise<GradeResult> {
  const win = options.window ?? browserWindow();
  const photosUrl = resolveAppUrl(options.photosUrl, win);
  const origin = photosUrl.origin;
  const id = createHandoffId();
  // A tab of its own per grade, so a second grade never navigates away an
  // open one (and the first never waits on a tab that is gone).
  const opened = win.open(withParam(photosUrl, GRADE_PARAM, id), `${GRADE_WINDOW_NAME}-${id}`);
  if (!opened) throw new HandoffError('popup-blocked', 'The browser blocked opening Photonamous.');
  const peer = opened;
  const layerPromise = Promise.resolve(options.layer);
  layerPromise.catch(() => {});

  const ready = waitForMessage(win, {
    origin,
    id,
    source: () => peer,
    parse: (data) => {
      const m = parsePhotosReady(data);
      return m && m.id === id ? m : null;
    },
    timeoutMs: options.timeouts?.readyMs ?? 60_000,
    timeoutMessage: 'Photonamous did not open in time.',
    isClosed: () => peer.closed,
  });
  ready.catch(() => {});
  const layer = await layerPromise;
  await ready;

  // A grade answer that fails the checks (too large, malformed) is
  // remembered, so the tab closing after it reads as a failure, not a cancel.
  let isRejected = false;
  const graded = waitForMessage(win, {
    origin,
    id,
    source: () => peer,
    parse: (data) => {
      const m = parsePhotosGraded(data);
      if (m && m.id === id) return m;
      if (isGradeAnswerFor(data, id)) isRejected = true;
      return null;
    },
    timeoutMs: options.timeouts?.gradeMs ?? 24 * 60 * 60 * 1000,
    timeoutMessage: 'Photonamous did not finish the grade.',
    isClosed: () => peer.closed,
  });
  const message: LopsyGradeMessage = { protocol: PROTOCOL_VERSION, type: 'lopsy:grade', id, layer };
  peer.postMessage(message, origin, [layer.pixels]);

  let answer: PhotosGradedMessage;
  try {
    ({ message: answer } = await graded);
  } catch (err) {
    // Closing the Photonamous tab is a cancel, not a failure.
    if (err instanceof HandoffError && err.code === 'closed') {
      if (isRejected) throw new Error('Photonamous sent a grade Lopsy could not accept (too large or malformed).');
      return { kind: 'cancelled' };
    }
    throw err;
  }
  if (answer.ok) return { kind: 'graded', png: answer.png, recipe: answer.recipe };
  if (answer.cancelled) return { kind: 'cancelled' };
  throw new Error(answer.error ?? 'Photonamous could not grade the layer.');
}

function isGradeAnswerFor(data: unknown, id: string): boolean {
  return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'photos:graded' && (data as { id?: unknown }).id === id;
}

// ---- Photonamous' side -------------------------------------------------

/** The `?grade=<id>` value of a Photonamous page Lopsy opened to grade a layer, or null. */
export function readGradeId(search: string): string | null {
  const value = new URLSearchParams(search).get(GRADE_PARAM);
  return isHandoffId(value) ? value : null;
}

export interface GradeSession {
  readonly id: string;
  /** The layer to grade, once Lopsy sends it. Rejects when Lopsy does not. */
  readonly layer: Promise<GradeLayer>;
  /**
   * Done: sends the graded 16-bit PNG and the recipe (the PNG is
   * transferred). The message is first read with Lopsy's own parser
   * (`parsePhotosGraded`), so what is sent is what Lopsy accepts. A PNG
   * Lopsy would refuse (not the layer's size, too large) is reported to
   * Lopsy as a failure (`isFinal`). Anything else Lopsy would refuse (a
   * recipe over `MAX_RECIPE_JSON`) sends nothing and keeps the PNG, so the
   * grade can be changed and Done pressed again.
   */
  done(png: ArrayBuffer, recipe: GradeRecipe): GradeSendOutcome;
  /** Cancel: tells Lopsy to keep the layer as it was. */
  cancel(): void;
  /** Reports a failure (for example a render that failed) instead of a result. */
  fail(error: string): void;
}

/** What `done` did: sent the grade, or why not, and whether Lopsy has been told (the grade is over). */
export type GradeSendOutcome = { readonly ok: true } | { readonly ok: false; readonly error: string; readonly isFinal: boolean };

export interface ReceiveGradeOptions {
  /** Lopsy's URL (`VITE_LOPSY_URL`). */
  readonly lopsyUrl: string;
  /** From `readGradeId`. */
  readonly id: string;
  /** For Lopsy to send the layer after Photonamous says ready. Default 60 s. */
  readonly timeoutMs?: number;
  readonly window?: HandoffWindow;
}

/** For a Photonamous page Lopsy opened with `?grade=<id>`: says ready and receives the layer. */
export function receiveGrade(options: ReceiveGradeOptions): GradeSession {
  const win = options.window ?? browserWindow();
  const origin = resolveAppUrl(options.lopsyUrl, win).origin;
  const { id } = options;
  const opener: HandoffPeer | null = win.opener;

  let isAnswered = false;
  /** Sends the one answer; false when one was sent already or Lopsy's tab is gone. */
  const answer = (message: PhotosGradedMessage, transfer: Transferable[] = []): boolean => {
    if (isAnswered || !opener || opener.closed) return false;
    isAnswered = true;
    opener.postMessage(message, origin, transfer);
    return true;
  };

  let received: GradeLayer | null = null;
  const layer = new Promise<GradeLayer>((resolve, reject) => {
    if (!opener || !isHandoffId(id)) {
      reject(new HandoffError('no-opener', 'This page was not opened by Lopsy.'));
      return;
    }
    const timer = win.setTimeout(() => {
      stop();
      reject(new HandoffError('timeout', 'Lopsy did not send the layer in time.'));
    }, options.timeoutMs ?? 60_000);
    const stop = listen(win, origin, () => opener, (data, event) => {
      const mismatch = protocolMismatch(data, event, origin, id);
      if (mismatch) {
        stop();
        win.clearTimeout(timer);
        reject(mismatch);
        return;
      }
      const m = parseLopsyGrade(data);
      if (!m || m.id !== id) return;
      stop();
      win.clearTimeout(timer);
      received = m.layer;
      resolve(m.layer);
    });
    const ready: PhotosReadyMessage = { protocol: PROTOCOL_VERSION, type: 'photos:ready', id };
    opener.postMessage(ready, origin);
  });
  layer.catch(() => {});

  return {
    id,
    layer,
    done: (png, recipe) => {
      const problem = gradedPngProblem(png, received);
      if (problem) {
        answer({ protocol: PROTOCOL_VERSION, type: 'photos:graded', id, ok: false, cancelled: false, error: problem });
        return { ok: false, error: problem, isFinal: true };
      }
      if (parseGradeRecipe(recipe) === null) {
        const kib = Math.round(MAX_RECIPE_JSON / 1024);
        return { ok: false, error: `The grade's settings are too large to send back to Lopsy (over ${kib} KB). Paint fewer mask strokes and press Done again.`, isFinal: false };
      }
      const message: PhotosGradedMessage = { protocol: PROTOCOL_VERSION, type: 'photos:graded', id, ok: true, png, recipe };
      // The receiver's own parser, run before the PNG is transferred: a message it would drop is never sent.
      if (parsePhotosGraded(message) === null) {
        return { ok: false, error: 'The graded layer is not one Lopsy would accept.', isFinal: false };
      }
      if (!answer(message, [png])) {
        return { ok: false, error: isAnswered ? 'This grade has already been answered.' : 'Lopsy is no longer open.', isFinal: true };
      }
      return { ok: true };
    },
    cancel: () => {
      answer({ protocol: PROTOCOL_VERSION, type: 'photos:graded', id, ok: false, cancelled: true });
    },
    fail: (error) => {
      answer({ protocol: PROTOCOL_VERSION, type: 'photos:graded', id, ok: false, cancelled: false, error });
    },
  };
}

/** Why Lopsy would refuse this graded PNG, or null when it would take it. */
function gradedPngProblem(png: ArrayBuffer, layer: GradeLayer | null): string | null {
  if (png.byteLength > MAX_FILE_BYTES) return 'The graded layer is too large to send back to Lopsy.';
  const size = pngDimensions(png);
  if (!size) return 'The graded layer is not a PNG.';
  if (layer && (size.width !== layer.width || size.height !== layer.height)) {
    return `The graded layer is ${size.width} \u00d7 ${size.height}, not ${layer.width} \u00d7 ${layer.height}.`;
  }
  return null;
}
