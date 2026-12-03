/**
 * What the app's sign-in adapter (apps/photonamous `sign-in-adapter.ts`)
 * does, for tests here: every call of the adapter that answers with a
 * promise runs through `withSignIn`, so one refused for sign-in waits for
 * the next token and runs again, ended by the call's own abort signal. The
 * import jobs leave sign-in to the adapter; their tests run them on this.
 */

import { withSignIn } from '../src/auth/sign-in-wait';
import type { SignInGate } from '../src/auth/types';

function signalOf(args: readonly unknown[]): AbortSignal | undefined {
  for (const arg of args) {
    if (typeof arg !== 'object' || arg === null || !('signal' in arg)) continue;
    const signal = (arg as { signal?: unknown }).signal;
    if (signal instanceof AbortSignal) return signal;
  }
  return undefined;
}

export function waitingForSignIn<A extends object>(adapter: A, gate: SignInGate): A {
  return new Proxy(adapter, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        let first: unknown = value.apply(target, args);
        if (!(first instanceof Promise)) return first;
        const signal = signalOf(args);
        return withSignIn(
          gate,
          () => {
            const run = (first ?? value.apply(target, args)) as Promise<unknown>;
            first = null;
            return run;
          },
          signal ? { signal } : {},
        );
      };
    },
  });
}
