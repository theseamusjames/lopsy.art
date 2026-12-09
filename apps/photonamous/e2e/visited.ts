/**
 * A browser that has been to the site before. Its first visit to the front
 * page would open the playground (`src/app/playground/first-visit.ts`), and
 * the specs expect the start screen: every config seeds this
 * (`playwright.config.ts` `withEditSectionsOpen`). Only the tests of that
 * first visit start without it.
 */
export const VISITED = { name: 'photonamous.visited', value: '1' } as const;

/** A browser that has been here, and nothing else kept: for specs that start from otherwise empty storage. */
export function visitedOnly(...origins: string[]) {
  return { cookies: [], origins: origins.map((origin) => ({ origin, localStorage: [VISITED] })) };
}
