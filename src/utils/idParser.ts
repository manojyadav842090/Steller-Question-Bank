/**
 * Flexible Question ID parser that accepts IDs pasted in ANY format:
 * comma-separated, space-separated, newline/Excel column paste, middots (·),
 * semicolons, pipes, bullets, slashes, or mixed punctuation.
 */
export function parseQuestionIds(raw: string): string[] {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return [];

  // Split on anything that is NOT a letter or number (commas, spaces, newlines, ·, ;, |, /, ↳, quotes, etc.)
  const tokens = trimmed
    .split(/[^A-Za-z0-9]+/)
    .map((token) => token.trim().toUpperCase())
    .filter(Boolean);

  if (tokens.length === 0) return [];

  // Preserve order while deduplicating case-insensitively
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const token of tokens) {
    if (!seen.has(token)) {
      seen.add(token);
      unique.push(token);
    }
  }
  return unique;
}

/**
 * Formats Question IDs in clean comma-separated style (e.g. "BNKQA0001, BNKQA0001Q1, BNKQA0001Q2").
 */
export function formatQuestionIdsComma(ids: string[]): string {
  return ids
    .map((id) => id.trim())
    .filter(Boolean)
    .join(', ');
}
