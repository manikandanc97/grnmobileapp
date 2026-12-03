/**
 * Escapes a user search term for safe literal substring matching inside a
 * PostgREST `ilike` pattern within `.or(...)` filter expressions.
 *
 * Two escaping layers are required because PostgREST's `.or(...)` parser
 * unescapes `\c` -> `c` inside double-quoted values (`pQuotedValue`) before
 * passing the pattern to `ilike` (which maps `*` -> `%`) and PostgreSQL `ILIKE`
 * (which uses `\` as its escape character for `%`, `_`, and `\`).
 *
 * 1. SQL / PostgREST `ilike` layer: escape `\`, `%`, `_`, and `*`.
 * 2. PostgREST quoted-value layer: escape `\` and `"`.
 */
export function escapePostgrestIlikeTerm(raw: string): string {
  const sqlEscaped = raw
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_')
    .replace(/\*/g, '\\*');

  return sqlEscaped
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
}

export function buildPostgrestIlikeOrFilter(columns: string[], query: string): string | null {
  const trimmed = query.trim();
  if (!trimmed || columns.length === 0) return null;
  const escaped = escapePostgrestIlikeTerm(trimmed);
  const pattern = `"%${escaped}%"`;
  return columns.map((col) => `${col}.ilike.${pattern}`).join(',');
}
