/** Types for scripts/e2e-prod.mjs, which the apps' playwright.prod.config.ts import. */
export interface ProductionRun {
  readonly url: string;
  readonly testMatch: RegExp[];
  readonly grepInvert: RegExp | undefined;
}

export function productionRun(appName: 'lopsy' | 'photonamous', requested: string | undefined): ProductionRun;
