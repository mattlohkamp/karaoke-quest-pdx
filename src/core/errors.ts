/** A caught value's message: catch gives `unknown`, and anything can be thrown. */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
