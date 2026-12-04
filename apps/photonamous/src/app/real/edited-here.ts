/**
 * Which versions this page changed the recipe of lately, for the
 * background previews' claims (preview-refresh.ts, review 2.6): a version
 * another device edited is left to that device for a while, one edited
 * here is rendered here first. The library records when a recipe changed
 * (`editedAt`), not where, so the page notes its own edits as they are
 * made. In memory: after a reload, the page's earlier edits count as
 * another device's until their claim ends (a tile that shows one still
 * renders it at once).
 */

import type { LibrarySession, VersionId } from '@lopsy/photos-core/library/types';
import { CLAIM_MS } from '../preview-refresh';
import { readId } from '@lopsy/photos-core/core/id';

export class EditedHere {
  private readonly at = new Map<VersionId, number>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly keepMs: number = CLAIM_MS,
  ) {}

  note(versionIds: Iterable<VersionId>): void {
    const now = this.now();
    for (const id of versionIds) {
      // Re-inserted so the map stays oldest first, for pruning.
      this.at.delete(id);
      this.at.set(id, now);
    }
    this.prune(now);
  }

  has(versionId: VersionId): boolean {
    const at = this.at.get(versionId);
    return at !== undefined && this.now() - at < this.keepMs;
  }

  private prune(now: number): void {
    for (const [id, at] of this.at) {
      if (now - at < this.keepMs) return;
      this.at.delete(id);
    }
  }
}

const RECIPE_COMMANDS: ReadonlySet<string> = new Set(['editRecipe', 'setRecipe', 'undo', 'redo', 'applyRecipeValues', 'createVersion', 'addAsset']);

/** The versions a recipe-changing session command touches: by its arguments, or (a new version) by what it returns. */
function touched(method: string, args: readonly unknown[], result: unknown): VersionId[] {
  switch (method) {
    case 'editRecipe':
    case 'setRecipe':
    case 'undo':
    case 'redo':
      return typeof args[0] === 'string' ? [readId<VersionId>(args[0])] : [];
    case 'applyRecipeValues':
      return Array.isArray(args[0]) ? args[0].filter((id): id is string => typeof id === 'string').map((id) => readId<VersionId>(id)) : [];
    case 'createVersion':
      return typeof result === 'string' ? [readId<VersionId>(result)] : [];
    case 'addAsset': {
      const versionId: unknown = typeof result === 'object' && result !== null ? Reflect.get(result, 'versionId') : undefined;
      return typeof versionId === 'string' ? [readId<VersionId>(versionId)] : [];
    }
    default:
      return [];
  }
}

/** `session` noting in `edited` every version whose recipe a command through it changes. */
export function recordEdits<S extends LibrarySession>(session: S, edited: EditedHere): S {
  return new Proxy(session, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target);
      if (typeof value !== 'function') return value;
      const method = value as (...a: unknown[]) => unknown;
      if (typeof property !== 'string' || !RECIPE_COMMANDS.has(property)) return method.bind(target);
      return (...args: unknown[]) => {
        const result = method.apply(target, args);
        edited.note(touched(property, args, result));
        return result;
      };
    },
  });
}
