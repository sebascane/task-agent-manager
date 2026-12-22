export const MAX_TITLE = 300;
export const MAX_LINES = 50;

/** Una tarea por línea. Acepta listas pegadas con viñetas, casilleros o números. */
export function splitTasks(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\s*(?:[-*•]\s+(?:\[[ xX]?\]\s+)?|\d+[.)]\s+)/, "")
        .trim(),
    )
    .filter(Boolean);
}
