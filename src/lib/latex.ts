/**
 * Preserve LaTeX source as stored. JSON parsing has already decoded transport
 * escapes, and `\\` is meaningful LaTeX syntax (for example, matrix row breaks).
 */
export function normalizeLatexSource(value: string): string {
    return value;
}
