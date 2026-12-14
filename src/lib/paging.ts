// Cursor pagination with a fallback to the old offset RPCs.
//
// The feeds page through `*_page` RPCs that return { items, next_cursor } (migration 0020). Until
// that migration is deployed PostgREST answers PGRST202 ("function not found"); then we remember
// that for the session and page with the old offset RPC instead, so the app works either way.

/** Where the next page starts. `null` (no token) means "first page"; a null `next` means "no more pages". */
export type PageToken = { mode: 'cursor'; cursor: unknown } | { mode: 'offset'; offset: number };

export interface Page<T> {
  items: T[];
  /** Token for the following page, or null when this was the last one. */
  next: PageToken | null;
}

export interface PagedSource<T> {
  /** Stable name of the cursor RPC; the "not deployed yet" memo is kept per name. */
  name: string;
  pageSize: number;
  /** Calls the cursor RPC (cursor = null for the first page) and returns its raw `data`. */
  cursor: (cursor: unknown) => Promise<unknown>;
  /** Calls the old offset RPC and returns normalised items. */
  offset: (offset: number) => Promise<T[]>;
  /** Normalises the raw rows of a cursor page. */
  mapItems: (rows: unknown[]) => T[];
}

/** PostgREST's "function not found in the schema cache" (the new RPC is not deployed yet). */
export function isMissingFunction(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  if (e.code === 'PGRST202') return true;
  return typeof e.message === 'string' && /could not find the function/i.test(e.message);
}

function asObject(v: unknown): Record<string, unknown> | null {
  if (typeof v === 'string') {
    try {
      return asObject(JSON.parse(v) as unknown);
    } catch {
      return null;
    }
  }
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/**
 * Reads a `{ items, next_cursor }` payload. jsonb can arrive as an object, a JSON string, a one-element
 * array or wrapped in a single column named after the function. An empty / null cursor means "last page".
 */
export function parseCursorPage(data: unknown): { items: unknown[]; nextCursor: unknown | null } {
  let obj = asObject(Array.isArray(data) ? data[0] : data);
  if (obj && !('items' in obj)) {
    const values = Object.values(obj);
    if (values.length === 1) obj = asObject(values[0]);
  }
  const items = obj && Array.isArray(obj.items) ? (obj.items as unknown[]) : [];
  const raw = obj ? obj.next_cursor : null;
  const empty = raw == null || raw === '' || (typeof raw === 'object' && Object.keys(raw as object).length === 0);
  return { items, nextCursor: empty ? null : raw };
}

const cursorUnavailable = new Set<string>();

/** Forget which cursor RPCs were missing (tests; or after the user updates). */
export function resetPagingFallback(): void {
  cursorUnavailable.clear();
}

/** True once a cursor RPC answered "not found" in this session. */
export function usesOffsetFallback(name: string): boolean {
  return cursorUnavailable.has(name);
}

async function offsetPage<T>(src: PagedSource<T>, offset: number): Promise<Page<T>> {
  const items = await src.offset(offset);
  return { items, next: items.length >= src.pageSize ? { mode: 'offset', offset: offset + items.length } : null };
}

/** Loads the page at `token` (null = first page), falling back to offset paging when needed. */
export async function loadPage<T>(src: PagedSource<T>, token: PageToken | null): Promise<Page<T>> {
  if (token?.mode === 'offset') return offsetPage(src, token.offset);
  if (!token && cursorUnavailable.has(src.name)) return offsetPage(src, 0);
  try {
    const { items, nextCursor } = parseCursorPage(await src.cursor(token ? token.cursor : null));
    return { items: src.mapItems(items), next: nextCursor == null ? null : { mode: 'cursor', cursor: nextCursor } };
  } catch (e) {
    // Only the very first request can discover that the RPC is missing; it then restarts as offset paging.
    if (!token && isMissingFunction(e)) {
      cursorUnavailable.add(src.name);
      return offsetPage(src, 0);
    }
    throw e;
  }
}

/** A row's position in a newest-first list ordered by (created_at desc, id desc). */
export interface RowKey {
  created_at: string;
  id: string;
}

const KEY_VALUE_RE = /^[0-9A-Za-z:.+\-_]{1,64}$/;

/**
 * PostgREST `or` filter for "strictly older than `key`" in (created_at desc, id desc) order.
 * A plain `created_at < x` skips rows that share x's timestamp when x is the last row of a page.
 * Returns null for a malformed key (never splice unexpected characters into a filter).
 */
export function olderThanFilter(key: RowKey): string | null {
  if (!KEY_VALUE_RE.test(key.created_at) || !KEY_VALUE_RE.test(key.id)) return null;
  const ts = `"${key.created_at}"`;
  return `created_at.lt.${ts},and(created_at.eq.${ts},id.lt.${key.id})`;
}

/** Newest first by created_at, then id (the same order the keyset queries use). */
export function compareNewestFirst(a: RowKey, b: RowKey): number {
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? 1 : -1;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}
