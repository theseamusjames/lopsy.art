/**
 * A function that remembers its last answer: `compute` runs again only
 * when one of the values `keysOf` names is not the same (`===`) as last
 * time. For selectors over the library view, whose maps change identity
 * exactly when their contents change. Pure apart from the one remembered
 * answer.
 */
export function memoOne<A, R>(keysOf: (input: A) => readonly unknown[], compute: (input: A) => R): (input: A) => R {
  let last: { readonly keys: readonly unknown[]; readonly result: R } | null = null;
  return (input) => {
    const keys = keysOf(input);
    if (last && last.keys.length === keys.length && last.keys.every((key, i) => key === keys[i])) return last.result;
    const result = compute(input);
    last = { keys, result };
    return result;
  };
}
