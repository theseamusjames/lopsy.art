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
 * backs off. Previews rendered but waiting for storage (`isWaiting`, the
 * backend's upload queue) are not rendered again meanwhile.
 */

import { isCameraProfileId } from '@lopsy/photos-core/library/camera-profiles';
import { cameraProfileById } from '../engine/camera-profiles';
import { isDevelopable } from '../library/develop-source';
import { isKnownUndecodable } from '../engine/browser-decode';
import { isNewerPipeline, isPreviewCurrent } from '@lopsy/photos-core/library/pipeline';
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
}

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
  private readonly failed = new Map<VersionId, string>();
  /** Versions whose render failed for a reason that passes: the hash, how many times, and the timer that tries again. */
  private readonly retrying = new Map<VersionId, { readonly hash: string; readonly tries: number; cancel: (() => void) | null }>();
  /** Versions a tile on screen shows, with how many tiles do. */
  private readonly wanted = new Map<VersionId, number>();
  private current: { readonly target: PreviewTarget; readonly controller: AbortController } | null = null;
  private readonly listeners = new Set<() => void>();
  private progress: PreviewRefreshProgress = { pending: 0, paused: false, failed: 0 };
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
    this.queueScan();
  }

  stop(): void {
    this.stopped = true;
    for (const retry of this.retrying.values()) retry.cancel?.();
    this.retrying.clear();
    this.unsubscribe?.();
    this.unsubscribe = null;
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
   * A tile shows this version: render it ahead of the background, outside
   * the budget, until the returned function is called (the tile goes).
   */
  want(versionId: VersionId): () => void {
    this.wanted.set(versionId, (this.wanted.get(versionId) ?? 0) + 1);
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
    for (const [versionId, hash] of wanted) {
      if (this.failed.get(versionId) === hash) continue;
      if (this.options.isWaiting?.(versionId, hash)) continue;
      const retry = this.retrying.get(versionId);
      if (retry?.hash === hash && retry.cancel !== null) continue;
      if (this.current?.target.versionId === versionId && this.current.target.hash === hash) continue;
      this.pending.set(versionId, hash);
    }
    for (const versionId of [...this.failed.keys()]) {
      if (wanted.get(versionId) !== this.failed.get(versionId)) this.failed.delete(versionId);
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
    this.progress = {
      pending: this.pending.size + (this.current ? 1 : 0),
      paused: this.options.isPaused(),
      failed: this.failed.size,
    };
    for (const listener of this.listeners) listener();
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
    for (const versionId of this.wanted.keys()) {
      const hash = this.pending.get(versionId);
      if (hash !== undefined) return { versionId, hash, background: false };
    }
    if (this.pending.size === 0) return null;
    const now = this.now();
    const view = this.options.source.getView();
    let open: Pick | null = null;
    let here: Pick | null = null;
    let claimEnds = Number.POSITIVE_INFINITY;
    for (const [versionId, hash] of this.pending) {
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
    const pick = here ?? open;
    if (pick === null) {
      if (Number.isFinite(claimEnds)) this.wakeIn(claimEnds - now);
      return null;
    }
    this.refill(now);
    if (this.tokens < 1) {
      this.wakeIn((1 - this.tokens) * this.budget.everyMs);
      return null;
    }
    this.tokens -= 1;
    return pick;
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
        if (this.options.isTransient?.(error)) this.retryLater(target);
        else {
          this.retrying.delete(versionId);
          this.failed.set(versionId, hash);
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
  private retryLater(target: PreviewTarget): void {
    const before = this.retrying.get(target.versionId);
    const tries = before?.hash === target.hash ? before.tries + 1 : 1;
    const delays = this.options.retryMs ?? RETRY_MS;
    const ms = delays[Math.min(tries - 1, delays.length - 1)] ?? 60_000;
    const entry: { hash: string; tries: number; cancel: (() => void) | null } = { hash: target.hash, tries, cancel: null };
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
