/**
 * A `<select>`'s value as one of the options it was given, or null for
 * anything else: the DOM's value is a string, and a cast would let a
 * value no option has (an extension, a test, a stale option) through.
 */
export function optionValue<T extends string>(value: string, options: readonly T[]): T | null {
  return (options as readonly string[]).includes(value) ? (value as T) : null;
}
