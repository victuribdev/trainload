import type { StoredDay, SyncLog } from "../store/days.ts";

/**
 * Everything the app keeps, as JSON text the user can share or paste:
 * the stored days and the last sync with the watch's raw answers. It goes
 * wherever the user sends it; the app uploads nothing.
 */
export function exportText(
  days: readonly StoredDay[],
  last: SyncLog | null,
  now = new Date(),
): string {
  return JSON.stringify(
    { app: "trainload", exportedAt: now.toISOString(), lastSync: last, days },
    null,
    1,
  );
}
