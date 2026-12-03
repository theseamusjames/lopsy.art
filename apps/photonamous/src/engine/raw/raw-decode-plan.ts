/**
 * Sizing for the parallel RAW decode. Every worker holds its own WASM
 * instance whose memory grows to its largest band and never shrinks (about
 * 100 MB live each at 40 MP), so the pool is capped even on machines with
 * many cores, and kept smaller, with smaller bands, where memory is short
 * (review 6.10).
 */

export const MAX_RAW_WORKERS = 8;

/**
 * Bands per worker: more than one lets a worker that finishes early pick
 * up another band, and lets uploads overlap rendering. More than a few
 * mostly adds halo rows (rendered twice, then discarded).
 */
export const RAW_BANDS_PER_WORKER = 2;

/**
 * The fewest bands a frame is cut into, however few the workers: a small
 * pool renders bands no larger than a full one's, so each worker's memory
 * stays what it is with eight.
 */
export const MIN_RAW_BANDS = MAX_RAW_WORKERS * RAW_BANDS_PER_WORKER;

/** Workers where the device says it has this little memory (`navigator.deviceMemory`, in GB) or the window is phone-sized. */
export const SMALL_DEVICE_WORKERS = 2;
const SMALL_DEVICE_MEMORY_GB = 4;

export interface RawPoolDevice {
  /** `navigator.deviceMemory`, in GB, where the browser says (Chromium; rounded down, at most 8). */
  readonly deviceMemory?: number | undefined;
  /** A phone-sized window (the app's breakpoint): a phone, whatever it says of its memory. */
  readonly isSmallWindow?: boolean;
}

/** Whether the device is short of memory: a phone-sized window, or a `deviceMemory` of 4 GB or less. */
export function isSmallDevice(device: RawPoolDevice): boolean {
  const memory = device.deviceMemory;
  return device.isSmallWindow === true || (typeof memory === 'number' && Number.isFinite(memory) && memory > 0 && memory <= SMALL_DEVICE_MEMORY_GB);
}

export function rawWorkerCount(hardwareConcurrency: number | undefined, device: RawPoolDevice = {}): number {
  const cores = Number.isFinite(hardwareConcurrency) && hardwareConcurrency ? Math.floor(hardwareConcurrency) : 4;
  return Math.min(isSmallDevice(device) ? SMALL_DEVICE_WORKERS : MAX_RAW_WORKERS, Math.max(1, cores));
}

/**
 * How many bands a frame (or a window of it) is cut into for `workers`
 * workers: two each, and on a small device at least `MIN_RAW_BANDS`, so
 * each worker's band, and memory, is no larger than with a full pool.
 */
export function rawBandCount(workers: number, device: RawPoolDevice = {}): number {
  const count = workers * RAW_BANDS_PER_WORKER;
  return isSmallDevice(device) ? Math.max(MIN_RAW_BANDS, count) : count;
}
