import { isPlaygroundConnection, useUi } from '../store';

/** Whether the open library is the playground (app/playground). */
export function useIsPlayground(): boolean {
  return useUi((s) => isPlaygroundConnection(s.connection));
}
