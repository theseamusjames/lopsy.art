/**
 * An adapter whose every call also ends when one signal fires: how a
 * long-lived job (the sync engine) cancels whatever it has in flight at
 * once, without passing its signal at each call site. A call that brings
 * its own signal ends when either fires.
 */

import type { CallOptions, FileId, StorageAdapter } from './types';

export function withSignal(adapter: StorageAdapter, signal: AbortSignal): StorageAdapter {
  /** Runs `call` with a signal that fires when `signal` or the call's own does; the link lasts the call alone. */
  function run<T, O extends CallOptions>(options: O | undefined, call: (options: O) => Promise<T>): Promise<T> {
    const own = options?.signal;
    if (!own) return call({ ...options, signal } as O);
    const both = new AbortController();
    const abort = (): void => both.abort();
    if (signal.aborted || own.aborted) both.abort();
    signal.addEventListener('abort', abort, { once: true });
    own.addEventListener('abort', abort, { once: true });
    return call({ ...options, signal: both.signal }).finally(() => {
      signal.removeEventListener('abort', abort);
      own.removeEventListener('abort', abort);
    });
  }

  const wrapped: StorageAdapter = {
    kind: adapter.kind,
    label: adapter.label,
    getRoot: (options) => run(options, (o) => adapter.getRoot(o)),
    createFolder: (parentId, name, properties, options) => run(options, (o) => adapter.createFolder(parentId, name, properties, o)),
    createFile: (file, content, options) => run(options, (o) => adapter.createFile(file, content, o)),
    updateContent: (id, content, options) => run(options, (o) => adapter.updateContent(id, content, o)),
    updateProperties: (id, properties, options) => run(options, (o) => adapter.updateProperties(id, properties, o)),
    move: (id, newParentId, options) => run(options, (o) => adapter.move(id, newParentId, o)),
    getFile: (id, options) => run(options, (o) => adapter.getFile(id, o)),
    readContent: (id, options) => run(options, (o) => adapter.readContent(id, o)),
    listChildren: (parentId, options) => run(options, (o) => adapter.listChildren(parentId, o)),
    findByProperty: (key, value, options) => run(options, (o) => adapter.findByProperty(key, value, o)),
    trash: (id, options) => run(options, (o) => adapter.trash(id, o)),
    untrash: (id, options) => run(options, (o) => adapter.untrash(id, o)),
    deletePermanently: (id, options) => run(options, (o) => adapter.deletePermanently(id, o)),
    getChangeCursor: (options) => run(options, (o) => adapter.getChangeCursor(o)),
    listChanges: (cursor, options) => run(options, (o) => adapter.listChanges(cursor, o)),
    getQuota: (options) => run(options, (o) => adapter.getQuota(o)),
  };
  const { webLink, shareLink, unshare } = adapter;
  return {
    ...wrapped,
    ...(webLink ? { webLink: (id: FileId, options?: CallOptions) => run(options, (o) => webLink.call(adapter, id, o)) } : {}),
    ...(shareLink ? { shareLink: (id: FileId, options?: CallOptions) => run(options, (o) => shareLink.call(adapter, id, o)) } : {}),
    ...(unshare ? { unshare: (id: FileId, options?: CallOptions) => run(options, (o) => unshare.call(adapter, id, o)) } : {}),
  };
}
