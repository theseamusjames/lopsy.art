/**
 * Calls each listener in turn, each on its own: a listener that throws is
 * logged and the rest still hear. Listeners are other people's code (a UI
 * re-rendering, a store), so what they throw is never the caller's own
 * failure: an import must not record it as a file's error, nor a sync as
 * its status.
 */
export function notifyAll<A extends unknown[]>(listeners: Iterable<(...args: A) => void>, what: string, ...args: A): void {
  for (const listener of [...listeners]) {
    try {
      listener(...args);
    } catch (error) {
      console.error(`A listener of ${what} threw; carrying on:`, error);
    }
  }
}
