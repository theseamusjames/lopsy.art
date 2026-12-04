/**
 * Ids of one kind of thing: a photo's, a version's, an album's, a
 * preset's, a stored file's. Each is a string with a kind no other string
 * has, so a version's id cannot be passed where a photo's is asked for,
 * nor any string where an id is.
 *
 * An id is made in two places only: `newId` (library/ids.ts) makes a new
 * one; `readId` takes one read back from where it was kept (the journal,
 * a store on the device, a storage backend's answer, a URL, a message
 * between the apps). Tests make theirs with `readId` too.
 */

declare const ID_KIND: unique symbol;

export type Id<K extends string> = string & { readonly [ID_KIND]: K };

/** An id read back from where it was kept. The text is the id as it was written; nothing is checked. */
export function readId<I extends Id<string>>(text: string): I {
  return text as I;
}
