import type { CanonicalReportSnapshot } from '@/lib/reportExport';

interface StoredReportEntry {
  snapshot: CanonicalReportSnapshot;
  tempFileUri: string | null;
}

const MAX_STORED_SNAPSHOTS = 10;
const store = new Map<string, StoredReportEntry>();

async function safeDeleteTempUri(uri: string | null | undefined): Promise<void> {
  if (!uri) return;
  try {
    const { File } = await import('expo-file-system');
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Non-fatal temp file cleanup
  }
}

export function registerReportSnapshot(snapshot: CanonicalReportSnapshot): string {
  while (store.size >= MAX_STORED_SNAPSHOTS) {
    const oldestKey = store.keys().next().value;
    if (!oldestKey) break;
    const oldest = store.get(oldestKey);
    store.delete(oldestKey);
    if (oldest?.tempFileUri) {
      void safeDeleteTempUri(oldest.tempFileUri);
    }
  }

  store.set(snapshot.id, { snapshot, tempFileUri: null });
  return snapshot.id;
}

export function getReportSnapshot(id: string): CanonicalReportSnapshot | null {
  if (!id) return null;
  return store.get(id)?.snapshot ?? null;
}

export function getSnapshotTempFileUri(id: string): string | null {
  if (!id) return null;
  return store.get(id)?.tempFileUri ?? null;
}

export function setSnapshotTempFileUri(id: string, uri: string): void {
  const entry = store.get(id);
  if (!entry) return;
  if (entry.tempFileUri && entry.tempFileUri !== uri) {
    void safeDeleteTempUri(entry.tempFileUri);
  }
  entry.tempFileUri = uri;
}

export async function cleanupReportSnapshot(id: string): Promise<void> {
  if (!id) return;
  const entry = store.get(id);
  if (!entry) return;
  store.delete(id);
  await safeDeleteTempUri(entry.tempFileUri);
}
