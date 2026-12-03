/**
 * What a develop engine keeps between loads of one photo, and lets go of
 * when idle: the RAW file the photo's load prepared (review 6.5), which
 * its full size, the detail's tiles and an export's tiles render from,
 * and the detail's tile source. Each is a timer and a promise; neither
 * holds an engine, so both are tested in Node (`kept-sources.test.ts`).
 */

/** How long a tile source (a prepared RAW frame, a decode) is kept unused before it is closed. */
export const DETAIL_SOURCE_IDLE_MS = 60_000;
/**
 * How long a RAW file a load prepared is kept for its full size or detail
 * before either asks (review 6.5): the Edit view asks for the full size
 * 0.4 s after the photo is ready (use-full-size.ts); a phone-sized window
 * never does, and lets go of the plane this soon after.
 */
export const KEPT_RAW_AFTER_OPEN_MS = 5_000;
/** How long a kept RAW file's plane stays after its last render (the detail's, a tile's, the full size's). */
export const KEPT_RAW_IDLE_MS = DETAIL_SOURCE_IDLE_MS;
/** How long its band workers stay after its last render: the plane alone is kept beyond (review 6.10). */
export const KEPT_RAW_WORKERS_IDLE_MS = 3_000;

/** What `KeptRaw` asks of a prepared RAW file (raw-decode.ts `PreparedRaw`). */
export interface KeepableRaw {
  /** A render under way: the plane is not dropped under it. */
  readonly isBusy: boolean;
  /** Ends its band workers; the plane stays. */
  idle(): void;
  /** Ends its workers and drops its plane. */
  close(): void;
}

/**
 * The RAW file the photo's load prepared, kept for its full size, detail
 * and tiles, with the timers that end its workers and drop it; one file at
 * a time, dropped with the photo.
 */
export class KeptRaw<R extends KeepableRaw> {
  private kept: {
    readonly source: Blob;
    readonly raw: Promise<R>;
    plane: ReturnType<typeof setTimeout> | null;
    workers: ReturnType<typeof setTimeout> | null;
  } | null = null;

  /**
   * `prepare` makes a new prepare of a file that is not the one kept;
   * `aborted` is what a wait an abort ended rejects with (raw-decode.ts
   * `DecodeAbortedError`).
   */
  constructor(
    private readonly prepare: (source: Blob) => Promise<R>,
    private readonly aborted: () => Error,
  ) {}

  /**
   * The RAW file `source` prepared: the one kept, or a new prepare, kept in
   * turn. The prepare is shared and not tied to one caller's `signal`: an
   * abort ends that caller's wait only.
   */
  rawFor(source: Blob, signal?: AbortSignal): Promise<R> {
    let kept = this.kept;
    if (!kept || kept.source !== source) {
      this.keep(source, this.prepare(source), KEPT_RAW_IDLE_MS);
      kept = this.kept;
    } else {
      this.touch(source, KEPT_RAW_IDLE_MS);
    }
    const raw = kept?.raw ?? Promise.reject(this.aborted());
    if (!signal) return raw;
    if (signal.aborted) return Promise.reject(this.aborted());
    return new Promise<R>((resolve, reject) => {
      const onAbort = () => reject(this.aborted());
      signal.addEventListener('abort', onAbort, { once: true });
      raw.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
    });
  }

  /** Keeps `raw`, the prepare of `source`, in place of any other, for `ms` unless used. */
  keep(source: Blob, raw: Promise<R>, ms: number): void {
    this.drop();
    this.kept = { source, raw, plane: null, workers: null };
    // A prepare that failed is not kept: the next asks again.
    raw.catch(() => {
      if (this.kept?.raw === raw) this.drop();
    });
    this.touch(source, ms);
  }

  /** The kept file was used: its plane stays `ms` more, its workers `KEPT_RAW_WORKERS_IDLE_MS`. */
  touch(source: Blob, ms: number = KEPT_RAW_IDLE_MS): void {
    const kept = this.kept;
    if (!kept || kept.source !== source) return;
    if (kept.plane !== null) clearTimeout(kept.plane);
    if (kept.workers !== null) clearTimeout(kept.workers);
    // Never under a render that is still using it (a full size on a slow GPU, a tiled export): asked again after.
    kept.plane = setTimeout(() => {
      kept.plane = null;
      kept.raw.then(
        (raw) => {
          if (this.kept !== kept) return;
          if (raw.isBusy) this.touch(source, ms);
          else this.drop();
        },
        () => undefined,
      );
    }, ms);
    kept.workers = setTimeout(() => {
      kept.workers = null;
      kept.raw.then((raw) => raw.idle(), () => undefined);
    }, KEPT_RAW_WORKERS_IDLE_MS);
  }

  /** Lets go of the kept RAW file: its workers ended and its plane dropped. */
  drop(): void {
    const kept = this.kept;
    if (!kept) return;
    this.kept = null;
    if (kept.plane !== null) clearTimeout(kept.plane);
    if (kept.workers !== null) clearTimeout(kept.workers);
    kept.raw.then((raw) => raw.close(), () => undefined);
  }
}

/** Something that is opened once and closed when idle (a tile source). */
export interface Closable {
  close(): void;
}

/**
 * A source opened once and kept while it is used: closed `idleMs` after
 * its last use, or when the photo goes. One that failed to open is not
 * kept: the next use opens it again.
 */
export class IdleKept<T extends Closable> {
  private kept: { readonly value: Promise<T>; idle: ReturnType<typeof setTimeout> | null } | null = null;

  constructor(private readonly idleMs: number = DETAIL_SOURCE_IDLE_MS) {}

  /** The kept source, or one `open` makes now, kept in turn; used now. */
  get(open: () => Promise<T>): Promise<T> {
    if (!this.kept) {
      const value = open();
      this.kept = { value, idle: null };
      value.catch(() => {
        if (this.kept?.value === value) this.kept = null;
      });
    }
    const kept = this.kept;
    this.touch();
    return kept.value;
  }

  /** The source was used: it stays `idleMs` more. */
  touch(): void {
    const kept = this.kept;
    if (!kept) return;
    if (kept.idle !== null) clearTimeout(kept.idle);
    kept.idle = setTimeout(() => this.close(), this.idleMs);
  }

  /** Closes the kept source, once it has opened. */
  close(): void {
    const kept = this.kept;
    if (!kept) return;
    this.kept = null;
    if (kept.idle !== null) clearTimeout(kept.idle);
    kept.value.then((source) => source.close()).catch(() => undefined);
  }
}
