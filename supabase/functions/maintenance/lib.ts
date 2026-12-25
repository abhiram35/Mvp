// Pure helpers for the maintenance Edge Function (no I/O, easy to test).

export const DRAIN_BATCH = 100;

export interface PendingDeletion {
  id: string;
  bucket_id: string;
  path: string;
}

/** Only files we know how to own: one avatar bucket, a user-id folder, no traversal. */
export function isSafeObject(row: PendingDeletion): boolean {
  return (
    row.bucket_id === 'avatars' &&
    typeof row.path === 'string' &&
    row.path.length > 0 &&
    row.path.length <= 512 &&
    !row.path.startsWith('/') &&
    !row.path.split('/').some((seg) => seg === '' || seg === '.' || seg === '..') &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\//i.test(row.path)
  );
}

/** Groups the rows by bucket (Storage removes up to 1000 paths per call). */
export function groupByBucket(rows: readonly PendingDeletion[]): Map<string, PendingDeletion[]> {
  const out = new Map<string, PendingDeletion[]>();
  for (const r of rows) {
    if (!isSafeObject(r)) continue;
    const list = out.get(r.bucket_id) ?? [];
    list.push(r);
    out.set(r.bucket_id, list);
  }
  return out;
}

/** The sign-up purge runs only when explicitly switched on (after the app with the age step is live). */
export function purgeEnabled(flag: string | undefined): boolean {
  return flag === 'true';
}

/** Days an unfinished sign-up is kept before it is purged: 1..90, default 7. */
export function purgeDays(value: string | undefined): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 90 ? n : 7;
}
