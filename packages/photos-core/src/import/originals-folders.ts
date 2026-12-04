import { localDateTimeParts, localDay } from './capture-time';

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

/**
 * The date folders under `Originals/` (spec 6.5): ['2026', '2026-11-14'].
 * Uses the capture date as the camera wrote it (its local day), else the
 * fallback's day in this device's time zone.
 */
export function originalsFolderSegments(capturedAt: string | null, fallback: Date): [string, string] {
  const parts = localDateTimeParts(capturedAt);
  if (parts) {
    const day = localDay(parts);
    return [day.slice(0, 4), day];
  }
  const date = Number.isNaN(fallback.getTime()) ? new Date(0) : fallback;
  const y = pad(date.getFullYear(), 4);
  return [y, `${y}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}`];
}
