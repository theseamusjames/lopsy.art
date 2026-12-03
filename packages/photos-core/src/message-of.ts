/**
 * An error's text, for a log line or a message that quotes it: the
 * Error's message, else the thrown value as a string. For what a person
 * is shown in an import's or export's list, see `shown-message.ts`.
 */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
