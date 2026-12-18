/**
 * Extracts a [work_group:<key>] tag from notes and returns the cleaned notes text.
 */
export function extractWorkGroupFromNotes(notes?: string | null): {
  workGroup: string;
  cleanNotes: string;
} {
  const raw = String(notes ?? '');
  const match = raw.match(/\[work_group:([^\]]+)\]/i);
  const workGroup = match?.[1]?.trim().toLowerCase() || 'general';
  const cleanNotes = raw.replace(/\[work_group:[^\]]+\]\s*/gi, '').trim();
  return { workGroup, cleanNotes };
}

/**
 * Embeds a [work_group:<key>] tag in notes when recording a labour_advance for a specific trade.
 */
export function formatNotesWithWorkGroup(
  notes: string,
  entryKind: string,
  workGroup?: string,
): string | null {
  const clean = notes.replace(/\[work_group:[^\]]+\]\s*/gi, '').trim();
  const wg = (workGroup ?? '').trim().toLowerCase();
  if (entryKind === 'labour_advance' && wg && wg !== 'general') {
    return clean ? `[work_group:${wg}] ${clean}` : `[work_group:${wg}]`;
  }
  return clean || null;
}
