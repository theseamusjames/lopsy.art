/** UUIDv7 (spec 7): time-ordered, so IDs made on one device sort by creation. */

import { readId, type Id } from '../core/id';

const POOL_IDS = 256;
let pool = new Uint8Array(0);
let poolOffset = 0;

/** Random bytes drawn from a pool refilled 4 KiB at a time: one getRandomValues per 256 IDs. */
function randomBytes16(): Uint8Array {
  if (poolOffset + 16 > pool.length) {
    pool = new Uint8Array(16 * POOL_IDS);
    crypto.getRandomValues(pool);
    poolOffset = 0;
  }
  const bytes = pool.slice(poolOffset, poolOffset + 16);
  poolOffset += 16;
  return bytes;
}

/**
 * A new id: a UUIDv7, so ids made on one device sort by creation. Its kind
 * is the one asked for (`newId<AssetId>()`) or taken from where it goes.
 */
export function newId<I extends Id<string>>(now: number = Date.now()): I {
  const bytes = randomBytes16();
  let ms = Math.max(0, Math.floor(now));
  for (let i = 5; i >= 0; i--) {
    bytes[i] = ms % 256;
    ms = Math.floor(ms / 256);
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return readId<I>(`${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`);
}

/** The digits of a short ID's time: base 36 holds 36^9 ms (over 3,000 years) in nine. */
const SHORT_TIME_DIGITS = 9;
/** Three random base-36 digits: 46,656 values. */
const SHORT_RANDOM_RANGE = 36 ** 3;
let lastShortId = '';

/** The base-36 string one greater, carrying into the time digits when the random ones are all 'z'. */
function nextBase36(id: string): string {
  const digits = id.split('');
  for (let i = digits.length - 1; i >= 0; i--) {
    const d = parseInt(digits[i] ?? '0', 36);
    if (d < 35) {
      digits[i] = (d + 1).toString(36);
      return digits.join('');
    }
    digits[i] = '0';
  }
  return digits.join('');
}

/**
 * A 12-character ID from [0-9a-z]: the millisecond time in base 36 (nine
 * digits, zero-padded), then three random digits, so plain string order is
 * creation order. Two asked for in the same millisecond still sort in the
 * order they were made: the second is the first plus one. For keys inside
 * a recipe leaf's path (a mask's parts and strokes), where a UUID would
 * make the path too long for the journal.
 */
export function newShortId(now: number = Date.now()): string {
  const ms = Math.max(0, Math.floor(now));
  const time = ms.toString(36).padStart(SHORT_TIME_DIGITS, '0').slice(-SHORT_TIME_DIGITS);
  const bytes = randomBytes16();
  const random = (((bytes[0] ?? 0) << 16) | ((bytes[1] ?? 0) << 8) | (bytes[2] ?? 0)) % SHORT_RANDOM_RANGE;
  let id = time + random.toString(36).padStart(3, '0');
  // Only within the same millisecond (or one carried into the next): an ID asked for at an earlier time sorts earlier.
  const lastTime = lastShortId.slice(0, SHORT_TIME_DIGITS);
  if (id <= lastShortId && (lastTime === time || lastTime === nextBase36(time))) id = nextBase36(lastShortId);
  lastShortId = id;
  return id;
}

/** Device IDs end up in HLC stamps, op IDs and file names, so they are kept to a safe alphabet. */
export const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function isDeviceId(value: unknown): value is string {
  return typeof value === 'string' && DEVICE_ID_PATTERN.test(value);
}
