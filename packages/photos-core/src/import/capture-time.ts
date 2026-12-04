/**
 * A capture time as the camera wrote it: its local wall-clock time,
 * `YYYY-MM-DDTHH:mm:ss`, with the offset (`+HH:MM`) when the file has one.
 * The importer makes one only through `localDateTime`, which checks it,
 * and everything that reads one (date folders, pairing) goes through
 * `localDateTimeParts`: one format, parsed one way.
 */

declare const LOCAL_DATE_TIME: unique symbol;

export type LocalDateTime = string & { readonly [LOCAL_DATE_TIME]: true };

export interface LocalDateTimeParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  /** '+HH:MM' or '-HH:MM'; null when the file gave none. */
  readonly offset: string | null;
}

const FORMAT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})([+-]\d{2}:\d{2})?$/;
const OFFSET = /^[+-]\d{2}:\d{2}$/;

const pad = (n: number, width: number) => String(n).padStart(width, '0');

function valid(p: Omit<LocalDateTimeParts, 'offset'>): boolean {
  return (
    p.year > 0 && p.year <= 9999 && p.month >= 1 && p.month <= 12 && p.day >= 1 && p.day <= 31 && p.hour <= 23 && p.minute <= 59 && p.second <= 60
  );
}

/** The capture time of these fields; null when they are not a time (a camera that never had its clock set writes zeros). */
export function localDateTime(parts: Omit<LocalDateTimeParts, 'offset'> & { readonly offset?: string | null }): LocalDateTime | null {
  if (!valid(parts)) return null;
  const base = `${pad(parts.year, 4)}-${pad(parts.month, 2)}-${pad(parts.day, 2)}T${pad(parts.hour, 2)}:${pad(parts.minute, 2)}:${pad(parts.second, 2)}`;
  return (parts.offset && OFFSET.test(parts.offset) ? base + parts.offset : base) as LocalDateTime;
}

/** The fields of a capture time stored as text (an asset's `capturedAt`); null when it is not one. */
export function localDateTimeParts(text: string | null): LocalDateTimeParts | null {
  const m = text === null ? null : FORMAT.exec(text);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, offset] = m;
  const parts = { year: Number(y), month: Number(mo), day: Number(d), hour: Number(h), minute: Number(mi), second: Number(s) };
  return valid(parts) ? { ...parts, offset: offset ?? null } : null;
}

/** The capture's local day, 'YYYY-MM-DD'. */
export function localDay(parts: LocalDateTimeParts): string {
  return `${pad(parts.year, 4)}-${pad(parts.month, 2)}-${pad(parts.day, 2)}`;
}

/** The capture's wall-clock time as milliseconds, for comparing two times from one camera clock (the offset left out). */
export function wallClockMs(parts: LocalDateTimeParts): number {
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}
