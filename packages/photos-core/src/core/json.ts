/**
 * Guards for values decoded from JSON (a stored record, a message, a file
 * another device wrote): nothing read back is trusted until it passes one.
 */

/** Whether `value` is a plain JSON object: not null, not an array. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
