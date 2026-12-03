/**
 * Something that went wrong or was refused, as the layers above see it: a
 * code that code decides by, and the sentence a person is shown. Nothing
 * matches the sentence: rewording one changes only what is read.
 */
export interface Problem<C extends string> {
  readonly code: C;
  readonly message: string;
}

export function problem<C extends string>(code: C, message: string): Problem<C> {
  return { code, message };
}

/** Whether two problems say the same thing (status updates are skipped when nothing changed). */
export function sameProblem(a: Problem<string> | null | undefined, b: Problem<string> | null | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.code === b.code && a.message === b.message;
}
