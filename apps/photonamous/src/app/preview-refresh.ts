/**
 * Keeps every version's previews in step with its recipe (spec 6.9), for
 * edits made outside the Edit view: a preset or a paste from the grid, a
 * new version, a change synced from another device. A version is stale
 * when its thumb or screen preview is not current (`isPreviewCurrent`):
 * missing, rendered from another recipe (its `recipeHash`), or rendered by
 * an older pipeline than this build's.
 *
 * Stale versions are rendered one at a time, on demand (review 2.6): a
 * version a tile shows (`want`) goes first, at once; the rest in the
 * background on a small budget (a burst, then one every so often), so a
 * preset on 50,000 photos is not 50,000 downloads and renders on every
 * open device. In the background a device leaves a version another device
 * edited in the last few minutes to that device, which has its original
 * at hand, and takes the ones edited here first. The library is scanned
 * at most once every couple of seconds, not on every stored preview.
 *
 * Repeated changes to one version coalesce to its latest hash; a render
 * whose hash went out of date is cancelled; a version whose recipe matches
 * another version of the same photo that has current previews reuses
 * those files. Nothing runs while the Edit view is open (it owns the GPU).
 *
 * A render that failed for its recipe is not tried again until the recipe
 * changes, unless it failed for a reason that passes (`isTransient`: the
 * network, a busy storage): then it is tried again after a delay that
 * backs off. A render refused for sign-in (`signIn`: the backend reads
 * for it without waiting for Reconnect) is set aside, the queue goes on
 * with the versions that can be rendered (another version's files, an
 * original on this device), and the set-aside ones are tried again once
 * the person is signed in. Previews rendered but waiting for storage
 * (`isWaiting`, the backend's upload queue) are not rendered again
 * meanwhile.
 *
 * What is being done for each version is `stateOf` (and `reasonOf`),
 * which the grid's tiles show: only the version rendering and the one
 * next in line say they are updating; the rest of the queue is out of
 * date.
 */

import { isCameraProfileId } from '@lopsy/photos-core/library/camera-profiles';
import { cameraProfileById } from '../engine/camera-profiles';
import { isDevelopable } from '../library/develop-source';
import { isKnownUndecodable } from '../engine/browser-decode';
import { isNewerPipeline, isPreviewCurrent } from '@lopsy/photos-core/library/pipeline';
import { isSignInRefusal } from '@lopsy/photos-core/auth/sign-in-wait';
import { isStorageError } from '@lopsy/photos-core/core/errors';
import { recipeHash, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { Asset, LibraryView, PreviewRef, Version, VersionId } from '@lopsy/photos-core/library/types';
import type { EditPreviews } from './backend';

export interface PreviewTarget {
  readonly versionId: VersionId;
  readonly hash: string;
}

const hashes = new WeakMap<Recipe, string>();

/** recipeHash, remembered per recipe object (recipes are immutable values in the view). */
export function cachedRecipeHash(recipe: Recipe): string {
  let hash = hashes.get(recipe);
  if (hash === undefined) {
    hash = recipeHash(recipe);
    hashes.set(recipe, hash);
  }
  return hash;
}

function renderable(asset: Asset | undefined): asset is Asset {
  if (asset === undefined || asset.deleted) return false;
  // A Lopsy document renders from its flattened render (developSource).
  if (asset.kind === 'document') return isDevelopable(asset);
  // A format this browser has already failed to decode (a HEIC outside Safari): its original is not downloaded again.
  return asset.kind === 'original' && asset.originalStatus !== 'missing' && !isKnownUndecodable(asset.format);
}

export function isStale(version: Version, hash: string): boolean {
  return !isPreviewCurrent(version.thumb, version, hash) || !isPreviewCurrent(version.screen, version, hash);
}

/**
 * Whether a version's previews are behind its recipe and can be made
 * again. A version from a newer pipeline cannot be: this build would
 * render it wrong, so the newer build's previews stay.
 */
export function awaitsPreviews(view: LibraryView, version: Version, hashOf: (recipe: Recipe) => string = cachedRecipeHash): boolean {
  return (
    !version.deleted &&
    !isNewerPipeline(version.recipe) &&
    // A profile the user added that this page has not read would render as the camera's look: left for the Edit view.
    !(isCameraProfileId(version.recipe.profile.id) && !cameraProfileById(version.recipe.profile.id)) &&
    renderable(view.assets.get(version.assetId)) &&
    isStale(version, hashOf(version.recipe))
  );
}

/** Versions whose previews do not show their recipe. */
export function staleVersions(view: LibraryView, hashOf: (recipe: Recipe) => string = cachedRecipeHash): PreviewTarget[] {
  const targets: PreviewTarget[] = [];
  for (const version of view.versions.values()) {
    if (awaitsPreviews(view, version, hashOf)) targets.push({ versionId: version.id, hash: hashOf(version.recipe) });
  }
  return targets;
}

/** Current previews of another version of the same photo with the same recipe, to point at instead of rendering. */
export function reusablePreviews(
  view: LibraryView,
  target: PreviewTarget,
): { readonly thumb: PreviewRef; readonly screen: PreviewRef } | null {
  const version = view.versions.get(target.versionId);
  if (!version) return null;
  for (const other of view.versions.values()) {
    if (other.id === version.id || other.deleted || other.assetId !== version.assetId) continue;
    // Only previews current for this version: the same recipe, rendered by this build's pipeline.
    if (other.thumb && other.screen && isPreviewCurrent(other.thumb, version, target.hash) && isPreviewCurrent(other.screen, version, target.hash)) {
      return { thumb: other.thumb, screen: other.screen };
    }
  }
  return null;
}

export interface PreviewRefreshProgress {
  /** Versions waiting for new previews, the one rendering included (those left for later or for another device too). */
  readonly pending: number;
  readonly paused: boolean;
  /** Versions whose render failed for their current recipe; tried again when it changes. */
  readonly failed: number;
  /** Versions whose render failed for a reason that passes, waiting to be tried again. */
  readonly retrying: number;
  /** Versions set aside until the person signs in to the storage again. */
  readonly waitingSignIn: number;
  /** Versions whose new previews are made and wait on this device to be stored. */
  readonly waitingUpload: number;
}

/**
 * What the refresher is doing for one version whose previews are behind
 * its recipe: rendering it, about to (next in line), waiting its turn
 * (queued: in the background, or left to another device), set aside
 * (retrying after a failure that passes, waiting for sign-in, made and
 * waiting to be stored), or failed for this recipe.
 */
export type PreviewWork = 'rendering' | 'next' | 'queued' | 'retrying' | 'sign-in' | 'upload' | 'failed';

/** Whether the storage's sign-in waits for the person (the backend's token source). */
export interface SignInWatch {
  isNeeded(): boolean;
  subscribe(listener: () => void): () => void;
}

/** Why a render failed, as a sentence for the person on the photo's tile; never sent anywhere. */
export function failureReason(error: unknown): string {
  if (isSignInRefusal(error)) return SIGN_IN_REASON;
  if (error instanceof TypeError || (isStorageError(error) && error.code === 'network')) return 'Google Drive could not be reached.';
  if (isStorageError(error) && error.code === 'rate-limited') return 'Google Drive was busy.';
  if (isStorageError(error) && error.code === 'not-found') return 'Its original could not be found in storage.';
  const message = error instanceof Error ? error.message.trim() : '';
  if (message === '') return 'The photo could not be rendered.';
  return /[.!?]$/.test(message) ? message : `${message}.`;
}

/** When a version waiting `ms` after a failure that passes is tried again, as its tile says it. */
function retryWords(ms: number): string {
  if (ms < 60_000) return 'It is tried again in a moment.';
  const minutes = Math.round(ms / 60_000);
  return `It is tried again within ${minutes} minute${minutes === 1 ? '' : 's'}.`;
}

/** Why a version set aside for sign-in waits. */
export const SIGN_IN_REASON = 'Waiting for you to sign in to Google Drive again.';
/** Why a version whose previews are made waits. */
export const UPLOAD_REASON = 'Its new preview is made and waits on this device to be stored.';

/** Background renders: `burst` at once, then one every `everyMs`. */
export interface RenderBudget {
  readonly burst: number;
  readonly everyMs: number;
}

/** 50 at once, then one every 30 s: a preset on a few dozen photos catches up at once, one on thousands renders as they are shown. */
export const BACKGROUND_BUDGET: RenderBudget = { burst: 50, everyMs: 30_000 };
/** How long a version another device edited is left to it in the background. */
export const CLAIM_MS = 10 * 60_000;
/** The least time between two scans of the library: each stored preview changes it. */
export const MIN_SCAN_GAP_MS = 2_000;

export interface PreviewRefresherOptions {
  readonly source: { getView(): LibraryView; subscribe(listener: () => void): () => void };
  readonly render: (asset: Asset, version: Version, signal: AbortSignal) => Promise<{ readonly thumb: Blob; readonly screen: Blob }>;
  readonly store: (versionId: VersionId, previews: EditPreviews) => Promise<void>;
  readonly reuse: (versionId: VersionId, thumb: PreviewRef, screen: PreviewRef) => void;
  /** True while the Edit view is open; call `refresh()` when it changes. */
  readonly isPaused: () => boolean;
  readonly hashOf?: (recipe: Recipe) => string;
  /** Defers background work; by default to the next idle moment. */
  readonly schedule?: (task: () => void) => void;
  /** Whether a version's previews for this hash are rendered and wait for storage (they are not rendered again). */
  readonly isWaiting?: (versionId: VersionId, hash: string) => boolean;
  /** Whether a failed render may succeed later (the original could not be read for now); such a version is tried again. */
  readonly isTransient?: (error: unknown) => boolean;
  /**
   * The storage's sign-in. Given, a render refused for sign-in sets its
   * version aside (not failed, not retried on a timer) and the queue goes
   * on; the versions set aside are tried again once sign-in is no longer
   * needed. Without it a sign-in refusal is like any other failure.
   */
  readonly signIn?: SignInWatch;
  /** Delays before trying a transient failure again; the last repeats. */
  readonly retryMs?: readonly number[];
  readonly setTimer?: (task: () => void, ms: number) => () => void;
  /** Renders of versions no tile shows; `BACKGROUND_BUDGET` by default. */
  readonly budget?: RenderBudget;
  /** `MIN_SCAN_GAP_MS` by default. */
  readonly minScanGapMs?: number;
  /**
   * Whether this page changed the version's recipe lately. Given, a version
   * whose `editedAt` is under `CLAIM_MS` old and that this page did not edit
   * is left in the background to the device that did; without it no version
   * is left.
   */
  readonly editedHere?: (versionId: VersionId) => boolean;
  readonly now?: () => number;
}

const RETRY_MS = [30_000, 2 * 60_000, 10 * 60_000];

function defaultTimer(task: () => void, ms: number): () => void {
  const id = setTimeout(task, ms);
  return () => clearTimeout(id);
}

function defaultSchedule(task: () => void): void {
  const idle: unknown = Reflect.get(globalThis, 'requestIdleCallback');
  if (typeof idle === 'function') Reflect.apply(idle, globalThis, [task, { timeout: 1000 }]);
  else setTimeout(task, 0);
}

interface Pick extends PreviewTarget {
  /** Taken from the background budget (no tile asked for it). */
  readonly background: boolean;
}

type Outcome = 'rendered' | 'reused' | 'skipped';

export class PreviewRefresher {
  private readonly pending = new Map<VersionId, string>();
  /** Versions whose render failed for their recipe (its hash), with why. */
  private readonly failed = new Map<VersionId, { readonly hash: string; readonly reason: string }>();
  /** Versions whose render failed for a reason that passes: the hash, how many times, why, and the timer that tries again. */
  private readonly retrying = new Map<VersionId, { readonly hash: string; readonly tries: number; readonly reason: string; cancel: (() => void) | null }>();
  /** Versions whose render was refused for sign-in, by hash: tried again once signed in. */
  private readonly signInWait = new Map<VersionId, string>();
  /** Versions whose new previews wait to be stored (`isWaiting`), as of the last scan. */
  private readonly uploadWait = new Set<VersionId>();
  /**
   * The versions next in line (none while paused), whose tiles say they
   * are updating as the one rendering's does: while one renders, the one
   * after it; between renders, the next two. So a tile's mark changes when
   * a preview lands, never as a render starts: a change painted then waits
   * on the GPU behind the render, and the page's next frame waits with it
   * (a 40 to 80 ms frame each time).
   */
  private upNext: ReadonlySet<VersionId> = new Set();
  private unsubscribeSignIn: (() => void) | null = null;
  /** Versions a tile on screen shows, with how many tiles do. */
  private readonly wanted = new Map<VersionId, number>();
  private current: { readonly target: PreviewTarget; readonly controller: AbortController } | null = null;
  private readonly listeners = new Set<() => void>();
  private progress: PreviewRefreshProgress = { pending: 0, paused: false, failed: 0, retrying: 0, waitingSignIn: 0, waitingUpload: 0 };
  private unsubscribe: (() => void) | null = null;
  private scanQueued = false;
  private cancelScanTimer: (() => void) | null = null;
  private lastScanAt = Number.NEGATIVE_INFINITY;
  private pumpQueued = false;
  /** The timer that pumps again when the budget has a render or a claim runs out. */
  private cancelWake: (() => void) | null = null;
  private tokens: number;
  private tokensAt: number;
  private stopped = false;
  private readonly hashOf: (recipe: Recipe) => string;
  private readonly schedule: (task: () => void) => void;
  private readonly setTimer: (task: () => void, ms: number) => () => void;
  private readonly now: () => number;
  private readonly budget: RenderBudget;

  constructor(private readonly options: PreviewRefresherOptions) {
    this.hashOf = options.hashOf ?? cachedRecipeHash;
    this.schedule = options.schedule ?? defaultSchedule;
    this.setTimer = options.setTimer ?? defaultTimer;
    this.now = options.now ?? Date.now;
    this.budget = options.budget ?? BACKGROUND_BUDGET;
    this.tokens = this.budget.burst;
    this.tokensAt = this.now();
  }

  start(): void {
    this.stopped = false;
    this.unsubscribe ??= this.options.source.subscribe(() => this.queueScan());
    const signIn = this.options.signIn;
    if (signIn) this.unsubscribeSignIn ??= signIn.subscribe(() => this.onSignIn());
    this.queueScan();
  }

  /** Signed in again: the versions set aside for it are tried again. */
  private onSignIn(): void {
    if (this.stopped || this.signInWait.size === 0 || this.options.signIn?.isNeeded() !== false) return;
    this.signInWait.clear();
    this.update();
    this.queueScan();
  }

  stop(): void {
    this.stopped = true;
    for (const retry of this.retrying.values()) retry.cancel?.();
    this.retrying.clear();
    this.signInWait.clear();
    this.uploadWait.clear();
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.unsubscribeSignIn?.();
    this.unsubscribeSignIn = null;
    this.cancelScanTimer?.();
    this.cancelScanTimer = null;
    this.scanQueued = false;
    this.cancelWake?.();
    this.cancelWake = null;
    this.current?.controller.abort();
    this.pending.clear();
    this.update();
  }

  /** Re-reads the pause state and the library; call when the Edit view opens or closes. */
  refresh(): void {
    if (this.options.isPaused()) this.current?.controller.abort();
    this.queueScan();
  }

  getProgress(): PreviewRefreshProgress {
    return this.progress;
  }

  /** Whether the render of this version's previews failed for the recipe it has now (it is not tried again until that changes). */
  hasFailed(versionId: VersionId): boolean {
    return this.failed.has(versionId);
  }

  /**
   * What is being done for this version's previews, or null when nothing
   * is (they are current, or the library changed and no scan has seen it
   * yet). A few map reads: every tile on screen asks on every change.
   */
  stateOf(versionId: VersionId): PreviewWork | null {
    if (this.current?.target.versionId === versionId) return 'rendering';
    if (this.failed.has(versionId)) return 'failed';
    if (this.retrying.has(versionId)) return 'retrying';
    if (this.signInWait.has(versionId)) return 'sign-in';
    if (this.uploadWait.has(versionId)) return 'upload';
    if (this.upNext.has(versionId)) return 'next';
    return this.pending.has(versionId) ? 'queued' : null;
  }

  /** Why a version is set aside or failed, as a sentence for its tile; null otherwise. */
  reasonOf(versionId: VersionId): string | null {
    const failed = this.failed.get(versionId);
    if (failed) return failed.reason;
    const retry = this.retrying.get(versionId);
    if (retry) return retry.reason;
    if (this.signInWait.has(versionId)) return SIGN_IN_REASON;
    if (this.uploadWait.has(versionId)) return UPLOAD_REASON;
    return null;
  }

  /**
   * A tile shows this version: render it ahead of the background, outside
   * the budget, until the returned function is called (the tile goes).
   */
  want(versionId: VersionId): () => void {
    this.wanted.set(versionId, (this.wanted.get(versionId) ?? 0) + 1);
    // Its tile says it is next once a preview lands (`update`), not now: nothing is painted for it while a render may run.
    if (this.pending.has(versionId)) this.queuePump();
    else this.queueScan();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (this.wanted.get(versionId) ?? 1) - 1;
      if (left > 0) this.wanted.set(versionId, left);
      else this.wanted.delete(versionId);
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Runs a scan now (tests; the app scans on library changes, at most once every `minScanGapMs`). */
  scanNow(): void {
    this.scanQueued = false;
    this.cancelScanTimer = null;
    if (this.stopped) return;
    this.lastScanAt = this.now();
    const targets = staleVersions(this.options.source.getView(), this.hashOf);
    const wanted = new Map(targets.map((target) => [target.versionId, target.hash]));
    this.pending.clear();
    this.uploadWait.clear();
    for (const [versionId, hash] of wanted) {
      if (this.failed.get(versionId)?.hash === hash) continue;
      if (this.signInWait.get(versionId) === hash) continue;
      if (this.options.isWaiting?.(versionId, hash)) {
        this.uploadWait.add(versionId);
        continue;
      }
      const retry = this.retrying.get(versionId);
      if (retry?.hash === hash && retry.cancel !== null) continue;
      if (this.current?.target.versionId === versionId && this.current.target.hash === hash) continue;
      this.pending.set(versionId, hash);
    }
    for (const [versionId, failed] of [...this.failed]) {
      if (wanted.get(versionId) !== failed.hash) this.failed.delete(versionId);
    }
    for (const [versionId, hash] of [...this.signInWait]) {
      if (wanted.get(versionId) !== hash) this.signInWait.delete(versionId);
    }
    for (const [versionId, retry] of [...this.retrying]) {
      if (wanted.get(versionId) === retry.hash) continue;
      retry.cancel?.();
      this.retrying.delete(versionId);
    }
    // A render for a hash the version has moved on from is wasted work.
    if (this.current && wanted.get(this.current.target.versionId) !== this.current.target.hash) this.current.controller.abort();
    this.update();
    this.queuePump();
  }

  private queueScan(): void {
    if (this.scanQueued || this.stopped) return;
    this.scanQueued = true;
    const wait = this.lastScanAt + (this.options.minScanGapMs ?? MIN_SCAN_GAP_MS) - this.now();
    if (wait > 0) {
      this.cancelScanTimer = this.setTimer(() => this.schedule(() => this.scanNow()), wait);
    } else {
      this.schedule(() => this.scanNow());
    }
  }

  private queuePump(): void {
    if (this.pumpQueued || this.current || this.stopped) return;
    this.pumpQueued = true;
    this.schedule(() => {
      this.pumpQueued = false;
      void this.pump();
    });
  }

  /** Pumps again in `ms` (a budget render or a claim's end), unless a pump comes first. */
  private wakeIn(ms: number): void {
    this.cancelWake?.();
    this.cancelWake = this.setTimer(() => {
      this.cancelWake = null;
      this.queuePump();
    }, Math.max(0, Math.ceil(ms)));
  }

  private update(): void {
    const paused = this.options.isPaused();
    this.upNext = paused || this.stopped ? new Set() : this.nextInLine();
    const next: PreviewRefreshProgress = {
      pending: this.pending.size + (this.current ? 1 : 0),
      paused,
      failed: this.failed.size,
      retrying: this.retrying.size,
      waitingSignIn: this.signInWait.size,
      waitingUpload: this.uploadWait.size,
    };
    const was = this.progress;
    // The same object while nothing in it changed: the panel's useSyncExternalStore compares it.
    const same = (Object.keys(next) as (keyof PreviewRefreshProgress)[]).every((key) => was[key] === next[key]);
    if (!same) this.progress = next;
    for (const listener of this.listeners) listener();
  }

  /** The next in line: one while a render runs, two between renders (`upNext`). */
  private nextInLine(): ReadonlySet<VersionId> {
    const now = this.now();
    const first = this.choose(now).pick?.versionId;
    if (first === undefined) return new Set();
    if (this.current) return new Set([first]);
    const second = this.choose(now, first).pick?.versionId;
    return new Set(second === undefined ? [first] : [first, second]);
  }

  /** Refills the budget for the time gone by. */
  private refill(now: number): void {
    const { burst, everyMs } = this.budget;
    this.tokens = Math.min(burst, this.tokens + Math.max(0, now - this.tokensAt) / everyMs);
    this.tokensAt = now;
  }

  /**
   * When another device edited the version less than `CLAIM_MS` ago and
   * this page did not: the time its claim ends. 'here' when this page
   * edited it; null when nobody holds it.
   */
  private claimOf(version: Version, now: number): 'here' | number | null {
    const editedHere = this.options.editedHere;
    if (!editedHere) return null;
    if (editedHere(version.id)) return 'here';
    if (version.editedAt === undefined) return null;
    const at = Date.parse(version.editedAt);
    const age = now - at;
    // A stamp from a clock ahead of this one is not trusted to hold the version.
    return Number.isFinite(at) && age >= 0 && age < CLAIM_MS ? at + CLAIM_MS : null;
  }

  /** The next version to render: one a tile shows, else one the budget allows, edited here first. */
  private next(): Pick | null {
    const now = this.now();
    const { pick, claimEnds } = this.choose(now);
    if (pick === null) {
      if (Number.isFinite(claimEnds)) this.wakeIn(claimEnds - now);
      return null;
    }
    if (!pick.background) return pick;
    this.refill(now);
    if (this.tokens < 1) {
      this.wakeIn((1 - this.tokens) * this.budget.everyMs);
      return null;
    }
    this.tokens -= 1;
    return pick;
  }

  /**
   * The version next in line, budget aside: one a tile shows, else the
   * first nobody else holds, one edited here first; and, when another
   * device holds every one, when the soonest of those claims ends.
   */
  private choose(now: number, after?: VersionId): { readonly pick: Pick | null; readonly claimEnds: number } {
    for (const versionId of this.wanted.keys()) {
      if (versionId === after) continue;
      const hash = this.pending.get(versionId);
      if (hash !== undefined) return { pick: { versionId, hash, background: false }, claimEnds: Number.POSITIVE_INFINITY };
    }
    if (this.pending.size === 0) return { pick: null, claimEnds: Number.POSITIVE_INFINITY };
    const view = this.options.source.getView();
    let open: Pick | null = null;
    let here: Pick | null = null;
    let claimEnds = Number.POSITIVE_INFINITY;
    for (const [versionId, hash] of this.pending) {
      if (versionId === after) continue;
      const version = view.versions.get(versionId);
      if (!version) continue;
      const claim = this.claimOf(version, now);
      if (claim === 'here') {
        here = { versionId, hash, background: true };
        break;
      }
      if (claim !== null) {
        claimEnds = Math.min(claimEnds, claim);
        continue;
      }
      open ??= { versionId, hash, background: true };
      if (!this.options.editedHere) break;
    }
    return { pick: here ?? open, claimEnds };
  }

  /** Renders (or reuses) the next stale version, then schedules the one after. */
  async pump(): Promise<void> {
    if (this.current || this.stopped || this.options.isPaused()) {
      this.update();
      return;
    }
    const pick = this.next();
    if (pick === null) return;
    const { versionId, hash, background } = pick;
    this.pending.delete(versionId);
    const target: PreviewTarget = { versionId, hash };
    const controller = new AbortController();
    this.current = { target, controller };
    this.update();
    try {
      const outcome = await this.refreshOne(target, controller.signal);
      // Only a render costs the budget: pointing at another version's files, or finding nothing to do, is free.
      if (background && outcome !== 'rendered') this.tokens = Math.min(this.budget.burst, this.tokens + 1);
      this.retrying.delete(versionId);
    } catch (error) {
      if (!controller.signal.aborted) {
        const signIn = this.options.signIn;
        if (signIn && isSignInRefusal(error)) {
          // Set aside until signed in, and the queue goes on with versions that need no sign-in.
          this.retrying.get(versionId)?.cancel?.();
          this.retrying.delete(versionId);
          this.signInWait.set(versionId, hash);
          // Signed in again while it was refused (a click's renewal): tried again at once.
          if (!signIn.isNeeded()) queueMicrotask(() => this.onSignIn());
        } else if (this.options.isTransient?.(error)) {
          this.retryLater(target, failureReason(error));
        } else {
          this.retrying.delete(versionId);
          this.failed.set(versionId, { hash, reason: failureReason(error) });
        }
      }
    } finally {
      this.current = null;
      if (controller.signal.aborted && !this.stopped) this.queueScan();
      this.update();
      this.queuePump();
    }
  }

  /** Tries a version again after a delay that grows with each failure. */
  private retryLater(target: PreviewTarget, why: string): void {
    const before = this.retrying.get(target.versionId);
    const tries = before?.hash === target.hash ? before.tries + 1 : 1;
    const delays = this.options.retryMs ?? RETRY_MS;
    const ms = delays[Math.min(tries - 1, delays.length - 1)] ?? 60_000;
    const entry: { hash: string; tries: number; reason: string; cancel: (() => void) | null } = {
      hash: target.hash,
      tries,
      reason: `${why} ${retryWords(ms)}`,
      cancel: null,
    };
    entry.cancel = this.setTimer(() => {
      entry.cancel = null;
      this.queueScan();
    }, ms);
    this.retrying.set(target.versionId, entry);
  }

  private async refreshOne(target: PreviewTarget, signal: AbortSignal): Promise<Outcome> {
    const view = this.options.source.getView();
    const version = view.versions.get(target.versionId);
    const asset = version ? view.assets.get(version.assetId) : undefined;
    if (!version || !renderable(asset) || this.hashOf(version.recipe) !== target.hash || !isStale(version, target.hash)) return 'skipped';
    const shared = reusablePreviews(view, target);
    if (shared) {
      this.options.reuse(target.versionId, shared.thumb, shared.screen);
      return 'reused';
    }
    const rendered = await this.options.render(asset, version, signal);
    if (signal.aborted) return 'rendered';
    const now = this.options.source.getView().versions.get(target.versionId);
    if (!now || this.hashOf(now.recipe) !== target.hash) return 'rendered';
    await this.options.store(target.versionId, { thumb: rendered.thumb, screen: rendered.screen, recipeHash: target.hash });
    const after = this.options.source.getView().versions.get(target.versionId);
    if (this.options.isWaiting?.(target.versionId, target.hash)) return 'rendered';
    // Stored but still stale (the library refused the change): do not render it again in a loop.
    if (after && this.hashOf(after.recipe) === target.hash && isStale(after, target.hash)) throw new Error('The previews were not recorded');
    return 'rendered';
  }
}

/**
 * What a tile says about its picture: current; updating (its version is
 * rendering or next in line: the turning ring); out of date (behind its
 * edits and waiting: in the queue, for sign-in or to be stored, shown with
 * its stored preview and a quiet mark); failed (its render failed, for
 * now or for this edit: a mark that says so, with why).
 */
export type PreviewTileState = 'current' | 'updating' | 'out-of-date' | 'failed';

/** The tile's state from whether its version awaits previews (`awaitsPreviews`) and what the refresher does for it. */
export function previewTileState(stale: boolean, work: PreviewWork | null): PreviewTileState {
  if (!stale) return 'current';
  if (work === 'rendering' || work === 'next') return 'updating';
  if (work === 'failed' || work === 'retrying') return 'failed';
  return 'out-of-date';
}
