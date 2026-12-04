/**
 * Only the parser makes a `Recipe` (recipe-schema.ts): a type-level mark that
 * a spread or an object literal does not carry. A private name is the one
 * member a spread does not copy.
 *
 * It is a declaration file so no compiler ever transforms it: Playwright's
 * Babel refuses a private field in a `declare class` in a `.ts` file, and
 * the e2e specs that import the recipe in Node would not load.
 */
export declare class ParsedRecipe {
  // eslint-disable-next-line no-unused-private-class-members
  #parsed: true;
}
